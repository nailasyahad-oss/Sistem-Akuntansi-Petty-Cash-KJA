import { createClient } from 'npm:@supabase/supabase-js@2';

const allowedOrigins = new Set([
  'https://nailasyahad-oss.github.io',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
  'null'
]);
const mimeByExtension: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  pdf: 'application/pdf'
};
const maxFileSize = 5 * 1024 * 1024;

function responseHeaders(origin: string) {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin'
  };
}

function jsonResponse(body: Record<string, unknown>, status: number, headers: HeadersInit) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...Object.fromEntries(new Headers(headers)), 'Content-Type': 'application/json' }
  });
}

Deno.serve(async (request) => {
  const origin = request.headers.get('origin') || '';
  if (!allowedOrigins.has(origin)) {
    return new Response('Origin tidak diizinkan.', { status: 403 });
  }
  const headers = responseHeaders(origin);
  if (request.method === 'OPTIONS') return new Response('ok', { headers });
  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Metode permintaan tidak diizinkan.' }, 405, headers);
  }
  const contentLength = Number(request.headers.get('content-length') || 0);
  if (contentLength > maxFileSize + 64 * 1024) {
    return jsonResponse({ error: 'Ukuran file maksimal 5 MB.' }, 413, headers);
  }

  try {
    const authorization = request.headers.get('authorization');
    const token = authorization?.replace(/^Bearer\s+/i, '');
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!token || !supabaseUrl || !anonKey || !serviceRoleKey) {
      return jsonResponse({ error: 'Autentikasi atau konfigurasi penyimpanan tidak tersedia.' }, 401, headers);
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } }
    });
    const { data: userResult, error: userError } = await userClient.auth.getUser(token);
    if (userError || !userResult.user) {
      return jsonResponse({ error: 'Sesi pengguna tidak valid. Silakan masuk kembali.' }, 401, headers);
    }
    const { data: profile, error: profileError } = await userClient
      .from('users')
      .select('role')
      .eq('id', userResult.user.id)
      .maybeSingle();
    if (profileError) throw profileError;
    if (profile?.role !== 'ADMIN') {
      return jsonResponse({ error: 'Hanya Administrator yang dapat mengunggah bukti transaksi.' }, 403, headers);
    }

    const formData = await request.formData();
    const transactionId = String(formData.get('transaction_id') || '');
    const file = formData.get('file');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(transactionId)
      || !(file instanceof File)) {
      return jsonResponse({ error: 'Data bukti transaksi tidak valid.' }, 400, headers);
    }
    if (file.size < 1) {
      return jsonResponse({ error: 'File bukti kosong atau tidak valid.' }, 400, headers);
    }
    if (file.size > maxFileSize) {
      return jsonResponse({ error: 'Ukuran file maksimal 5 MB.' }, 413, headers);
    }

    const extension = file.name.split('.').pop()?.toLowerCase() || '';
    const mimeType = mimeByExtension[extension];
    if (!mimeType || (file.type && file.type !== mimeType)) {
      return jsonResponse({ error: 'Format file harus JPG, PNG, atau PDF.' }, 415, headers);
    }

    const signature = new Uint8Array(await file.slice(0, 8).arrayBuffer());
    const isJpeg = signature[0] === 0xff && signature[1] === 0xd8 && signature[2] === 0xff;
    const isPng = signature.length >= 8
      && signature[0] === 0x89 && signature[1] === 0x50 && signature[2] === 0x4e
      && signature[3] === 0x47 && signature[4] === 0x0d && signature[5] === 0x0a
      && signature[6] === 0x1a && signature[7] === 0x0a;
    const isPdf = signature[0] === 0x25 && signature[1] === 0x50
      && signature[2] === 0x44 && signature[3] === 0x46 && signature[4] === 0x2d;
    if ((mimeType === 'image/jpeg' && !isJpeg)
      || (mimeType === 'image/png' && !isPng)
      || (mimeType === 'application/pdf' && !isPdf)) {
      return jsonResponse({ error: 'Format file harus JPG, PNG, atau PDF.' }, 415, headers);
    }

    const path = `${transactionId}/${Date.now()}-${crypto.randomUUID()}.${extension}`;
    const storageClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false }
    });
    const { error: uploadError } = await storageClient.storage
      .from('transaction-evidence')
      .upload(path, file, { contentType: mimeType, upsert: false });
    if (uploadError) throw uploadError;

    return jsonResponse({
      path,
      name: file.name,
      type: mimeType,
      size: file.size
    }, 200, headers);
  } catch (error) {
    console.error('Gagal mengunggah bukti transaksi:', error);
    const message = error instanceof Error ? error.message : 'Kesalahan penyimpanan bukti.';
    return jsonResponse({ error: `Bukti gagal diunggah: ${message}` }, 500, headers);
  }
});
