// Isi URL dan anon key dari Project Settings > API di Supabase.
const SUPABASE_URL = 'https://vxhuxhefncanqjqkbzul.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_MTf4CL4pbO7Iu2icpfB5mA_gt6LZ_Bu';

const { createClient } = window.supabase;
const supabaseClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

function jakartaDateString(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

const state = {
  session: null,
  profile: null,
  view: 'dashboard',
  accounts: [],
  chartOfAccounts: [],
  categories: [],
  requests: [],
   transactions: [],
  cashCounts: [],
  monthlyClosings: [],
  users: [],
  editing: null,
  search: '',
  filter: 'all',
  showVoided: false,
  accountTab: 'accounts',
  reportMonth: new Date().toISOString().slice(0, 7),
  closingMonth: jakartaDateString().slice(0, 7),
  reportTab: 'summary',
  bukuKasMode: 'daily',
  reportData: null,
  reportFilters: { startDate: '', endDate: '', accountId: '', creatorId: '', categoryId: '' },
  exportIncludeVoided: false,
  exportProcessing: false,
  exportProcessingType: '',
  exportPreviewCount: null,
  exportPreviewLoading: false,
  exportPreviewError: '',
  exportPreviewRequest: 0
};

const $ = (selector, parent = document) => parent.querySelector(selector);
const money = (value) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(Number(value || 0));
const dateLabel = (value) => value ? new Intl.DateTimeFormat('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(`${value.slice(0, 10)}T00:00:00`)) : '-';
const dateShortID = (value) => value ? new Intl.DateTimeFormat('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(`${value.slice(0, 10)}T00:00:00`)) : '-';
const reportPeriodLabel = () => {
  const f = state.reportFilters;
  if (f.startDate && f.endDate) return `${f.startDate} – ${f.endDate}`;
  if (f.startDate) return `>= ${f.startDate}`;
  if (f.endDate) return `<= ${f.endDate}`;
  return 'Semua periode';
  };
const fileNameSafe = (s) => s.replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '') || 'report';
const escapeHtml = (value = '') => String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const isAdmin = () => state.profile?.role === 'ADMIN';
const userName = (id) => state.users.find((user) => user.id === id)?.full_name || 'Pengguna';
const accountName = (id) => state.accounts.find((account) => account.id === id)?.name || 'Akun dihapus';
const categoryName = (id) => state.categories.find((category) => category.id === id)?.name || 'Tanpa kategori';
const roleLabel = () => isAdmin() ? 'ADMIN' : 'MANAGER';
const transactionNumberLabel = (transaction) => transaction?.nomor_transaksi || '-';
const evidenceNumberLabel = (transaction) => transaction?.nomor_bukti || '-';
const dateTimeLabel = (value) => value
  ? new Intl.DateTimeFormat('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(value))
  : '-';

const navItems = [
  { id: 'dashboard', label: 'Ringkasan', icon: '⌂', roles: ['ADMIN', 'MANAGER'] },
  { id: 'requests', label: 'Pengajuan', icon: '▤', roles: ['ADMIN', 'MANAGER'] },
  { id: 'transactions', label: 'Transaksi', icon: '↕', roles: ['ADMIN', 'MANAGER'] },
  { id: 'accounts', label: 'Akun kas', icon: '▣', roles: ['ADMIN', 'MANAGER'] },
  { id: 'reports', label: 'Laporan', icon: '▥', roles: ['ADMIN', 'MANAGER'] },
  { id: 'cash-counts', label: 'Kas opname', icon: '▧', roles: ['ADMIN', 'MANAGER'] },
  { id: 'closing', label: 'Tutup buku', icon: '■', roles: ['ADMIN', 'MANAGER'] }
];

let reportFilterDebounceTimer;
let selectedEvidenceFile = null;
let evidencePreviewUrl = null;

const evidenceMimeByExtension = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  pdf: 'application/pdf'
};

async function validateEvidenceFile(file) {
  if (!file) return { error: 'Bukti transaksi wajib diunggah.' };
  if (file.size > 5 * 1024 * 1024) return { error: 'Ukuran file maksimal 5 MB.' };
  if (file.size < 1) return { error: 'File bukti kosong atau tidak valid.' };

  const extension = file.name.split('.').pop()?.toLowerCase();
  const expectedType = evidenceMimeByExtension[extension];
  if (!expectedType || (file.type && file.type !== expectedType)) {
    return { error: 'Format file harus JPG, PNG, atau PDF.' };
  }

  const signature = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  const isJpeg = signature[0] === 0xff && signature[1] === 0xd8 && signature[2] === 0xff;
  const isPng = signature.length >= 8
    && signature[0] === 0x89 && signature[1] === 0x50 && signature[2] === 0x4e
    && signature[3] === 0x47 && signature[4] === 0x0d && signature[5] === 0x0a
    && signature[6] === 0x1a && signature[7] === 0x0a;
  const isPdf = signature[0] === 0x25 && signature[1] === 0x50
    && signature[2] === 0x44 && signature[3] === 0x46 && signature[4] === 0x2d;
  if ((expectedType === 'image/jpeg' && !isJpeg)
    || (expectedType === 'image/png' && !isPng)
    || (expectedType === 'application/pdf' && !isPdf)) {
    return { error: 'Format file harus JPG, PNG, atau PDF.' };
  }

  return { type: expectedType, extension };
}

function clearEvidencePreview() {
  if (evidencePreviewUrl) URL.revokeObjectURL(evidencePreviewUrl);
  evidencePreviewUrl = null;
  selectedEvidenceFile = null;
}

async function selectEvidenceFile(input) {
  clearFieldError('evidence');
  clearEvidencePreview();
  const preview = $('#evidence-file-preview');
  preview.replaceChildren();
  const file = input.files?.[0];
  if (!file) return;

  const validation = await validateEvidenceFile(file);
  if (validation.error) {
    input.value = '';
    showFieldError('evidence', validation.error);
    return;
  }

  selectedEvidenceFile = file;
  evidencePreviewUrl = URL.createObjectURL(file);
  if (validation.type === 'application/pdf') {
    preview.innerHTML = `<span class="evidence-pdf-icon" aria-hidden="true">PDF</span><span class="evidence-file-name">${escapeHtml(file.name)}</span>`;
  } else {
    preview.innerHTML = `<img class="evidence-upload-thumbnail" src="${evidencePreviewUrl}" alt="Pratinjau bukti transaksi"><span class="evidence-file-name">${escapeHtml(file.name)}</span>`;
  }
  preview.insertAdjacentHTML('beforeend', '<button class="small-action danger" type="button" data-evidence-remove>Hapus</button>');
}

function showLoading(show, compact = false) {
  const loading = $('#loading');
  loading.classList.toggle('compact', compact);
  loading.hidden = !show;
}

function notify(message, type = 'success') {
  const toast = $('#toast');
  const toastIcon = $('.toast-icon', toast);
  const toastMessage = $('.toast-message', toast);
  toastMessage.textContent = message;
  toast.classList.toggle('error', type === 'error');
  toast.classList.toggle('warning', type === 'warning');
  toast.classList.toggle('info', type === 'info');
  toastIcon.textContent = type === 'error' ? '!' : type === 'warning' ? '!' : type === 'info' ? 'ⓘ' : '✓';
  toast.classList.add('show');
  window.clearTimeout(notify.timer);
  notify.timer = window.setTimeout(() => toast.classList.remove('show'), 5000);
}

function showFieldError(fieldName, message) {
  const field = $(`#field-${fieldName}`);
  const error = $(`#field-${fieldName}-error`);
  if (!field || !error) return;
  field.classList.add('field-invalid');
  error.textContent = message;
  field.scrollIntoView({ behavior: 'smooth', block: 'center' });
  field.focus({ preventScroll: true });
}

function clearFieldError(fieldName) {
  const field = $(`#field-${fieldName}`);
  const error = $(`#field-${fieldName}-error`);
  if (!field || !error) return;
  field.classList.remove('field-invalid');
  error.textContent = '';
}

function errorMessage(error) {
  const message = error?.message || 'Terjadi kesalahan. Silakan coba kembali.';
  if (/saldo akun tidak mencukupi/i.test(message)) return message;
  if (/row-level security|permission denied/i.test(message)) return 'Akses ditolak. Periksa role pengguna dan kebijakan RLS.';
  if (/fetch|network/i.test(message)) return 'Tidak dapat terhubung ke Supabase. Periksa koneksi dan konfigurasi.';
  return message;
}

function balanceErrorMessage(message) {
  const match = message.match(/Saldo akun tidak mencukupi\. Saldo saat ini Rp\s*([\d,]+(?:\.\d+)?)/i);
  if (!match) return message;
  const amount = Number(match[1].replace(/,/g, ''));
  const formattedBalance = money(amount).replace(/\u00a0/g, ' ');
  return `Saldo akun tidak mencukupi. Saldo saat ini ${formattedBalance}.`;
}

function renderNavigation() {
  $('#main-nav').innerHTML = navItems
    .filter((item) => item.roles.includes(state.profile.role))
    .map((item) => `<button class="nav-link ${state.view === item.id ? 'active' : ''}" type="button" data-view="${item.id}"><span class="nav-icon" aria-hidden="true">${item.icon}</span><span>${item.label}</span></button>`)
    .join('');
}

function showLogin(message = '') {
  $('#workspace').hidden = true;
  $('#login-screen').hidden = false;
  $('#login-error').textContent = message;
  showLoading(false);
}

async function loadProfile(session) {
  const { data, error } = await supabaseClient.from('users').select('id, full_name, role').eq('id', session.user.id).maybeSingle();
  if (error) throw error;
  if (!data || !['ADMIN', 'MANAGER'].includes(data.role)) {
    await supabaseClient.auth.signOut();
    throw new Error('Profil belum terdaftar. Hubungi administrator untuk mengaktifkan akun Anda.');
  }
  state.session = session;
  state.profile = data;
  state.view = 'dashboard';
  $('#login-screen').hidden = true;
  $('#workspace').hidden = false;
  $('#user-name').textContent = data.full_name;
  $('#user-role').textContent = data.role === 'ADMIN' ? 'Administrator' : 'Manager';
  $('#user-initials').textContent = data.full_name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
  $('#today-label').textContent = new Intl.DateTimeFormat('id-ID', { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date());
  renderNavigation();
  await refreshData();
}

async function refreshData() {
  showLoading(true, true);
  const [accounts, categories, requests, transactions, users, cashCounts, monthlyClosings] = await Promise.all([
    supabaseClient.from('petty_cash_accounts').select('*').order('name'),
    supabaseClient.from('expense_categories').select('*').order('name'),
    supabaseClient.from('petty_cash_requests').select('*').order('created_at', { ascending: false }),
    supabaseClient.from('petty_cash_transactions').select('*').order('transaction_date', { ascending: false }),
    supabaseClient.from('users').select('id, full_name, role'),
    supabaseClient.from('cash_counts').select('*').order('counted_at', { ascending: false }),
    supabaseClient.from('monthly_closings').select('*').order('closing_month', { ascending: false })
  ]);
  const failed = [accounts, requests, transactions, users].find((result) => result.error);
  showLoading(false);
  if (failed) {
    notify(errorMessage(failed.error), 'error');
    return;
  }
  state.accounts = accounts.data || [];
  state.categories = categories.error ? [] : categories.data || [];
  state.requests = requests.data || [];
  state.transactions = transactions.data || [];
  state.users = users.data || [];
  state.cashCounts = cashCounts.error ? [] : cashCounts.data || [];
  state.monthlyClosings = monthlyClosings.error ? [] : monthlyClosings.data || [];
  renderView();
}

async function loadReportData() {
  try {
    state.reportData = state.reportData || { loaded: false };
    if (state.reportData.loaded) return;
    showLoading(true);
    const [txResult, inflowResult] = await Promise.all([
      buildReportQuery().order('transaction_date', { ascending: false }),
      buildInflowQuery().order('reviewed_at', { ascending: false })
    ]);
    showLoading(false);
    if (txResult.error) throw txResult.error;
    if (inflowResult.error) throw inflowResult.error;
    const txData = txResult.data || [];
    const inflowData = inflowResult.data || [];
    state.reportData = {
      transactions: txData,
      inflows: inflowData,
      loaded: true
    };
    if (txData.length === 0 && inflowData.length === 0) {
      notify('Tidak ada transaksi atau pengisian pada rentang yang dipilih.', 'info');
    }
    renderView();
  } catch (error) {
    showLoading(false);
    notify(errorMessage(error), 'error');
    state.reportData = { loaded: true, transactions: [], inflows: [] };
  }
}

function buildInflowQuery() {
  const f = state.reportFilters;
  let q = supabaseClient
    .from('petty_cash_requests')
    .select('*')
    .eq('status', 'approved')
    .not('reviewed_at', 'is', null);
  if (f.startDate) q = q.gte('reviewed_at', f.startDate);
  if (f.endDate) q = q.lte('reviewed_at', f.endDate);
  if (f.accountId) q = q.eq('account_id', f.accountId);
  if (f.creatorId) q = q.eq('requester_id', f.creatorId);
  return q;
}

function reportTabsMarkup() {
  const tabs = [
    { id: 'summary', label: 'Ringkasan' },
    { id: 'buku-kas', label: 'Buku kas' },
    { id: 'rekap', label: 'Rekap' },
    { id: 'export', label: 'Ekspor' }
  ];
  return `<div class="report-tabs">${tabs.map((tab) => `<button class="report-tab ${state.reportTab === tab.id ? 'active' : ''}" data-report-tab="${tab.id}">${tab.label}</button>`).join('')}</div>`;
}

function reportFiltersMarkup() {
  const accounts = state.accounts.filter((a) => a.is_active);
  const creators = state.users.filter((u) => ['ADMIN', 'MANAGER'].includes(u.role));
  const categories = state.categories.filter((c) => c.is_active);
  const f = state.reportFilters;
  return `<div class="report-filters">
    <div><label for="report-start-date">Dari tanggal</label><input id="report-start-date" type="date" value="${f.startDate}"></div>
    <div><label for="report-end-date">Sampai</label><input id="report-end-date" type="date" value="${f.endDate}"></div>
    <div><label for="report-account">Akun kas</label><select id="report-account"><option value="">Semua akun</option>${accounts.map((a) => `<option value="${a.id}" ${a.id === f.accountId ? 'selected' : ''}>${escapeHtml(a.name)}</option>`).join('')}</select></div>
    <div><label for="report-creator">Pembuat</label><select id="report-creator"><option value="">Semua pembuat</option>${creators.map((u) => `<option value="${u.id}" ${u.id === f.creatorId ? 'selected' : ''}>${escapeHtml(u.full_name || '')}</option>`).join('')}</select></div>
    <div><label for="report-category">Kategori</label><select id="report-category"><option value="">Semua kategori</option>${categories.map((c) => `<option value="${c.id}" ${c.id === f.categoryId ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}</select></div>
  </div>`;
}

function rekapKategoriMarkup() {
  if (!state.reportData || !state.reportData.loaded) return tableEmpty(4, 'Klik tombol "Muat rekap" untuk memuat data', 'Data sedang dimuat...');
  const tx = state.reportData.transactions || [];
  const catMap = {};
  tx.forEach((t) => {
    if (t.status === 'void') return;
    const key = t.category_id || '__none__';
    if (!catMap[key]) catMap[key] = { name: t.category_name || 'Tanpa kategori', total: 0, count: 0 };
    catMap[key].total += Number(t.amount);
    catMap[key].count += 1;
  });
  const data = Object.values(catMap).sort((a, b) => b.total - a.total);
  if (!data.length) return `<div class="table-scroll"><table class="buku-kas-table"><thead><tr><th>Kategori</th><th>Total</th><th>Jumlah transaksi</th><th>Rata-rata</th></tr></thead><tbody></tbody></table></div>`;
  const totalCount = data.reduce((s, d) => s + d.count, 0);
  const totalAmount = data.reduce((s, d) => s + d.total, 0);
  return `<div class="rekap-grid"><div class="rekap-card"><div class="rekap-label">Total kategori</div><div class="rekap-value">${data.length}</div></div><div class="rekap-card"><div class="rekap-label">Total transaksi</div><div class="rekap-value">${totalCount}</div></div><div class="rekap-card"><div class="rekap-label">Total pengeluaran</div><div class="rekap-value">${money(totalAmount)}</div></div></div><div class="table-scroll"><table class="buku-kas-table"><thead><tr><th>Kategori</th><th>Total</th><th>Jumlah transaksi</th><th>Rata-rata</th></tr></thead><tbody>${data.map((item) => `<tr><td>${escapeHtml(item.name)}</td><td class="amount">${money(item.total)}</td><td>${item.count}</td><td class="amount">${money(item.total / item.count)}</td></tr>`).join('')}</tbody></table></div>`;
}

function rekapAkunMarkup() {
  if (!state.reportData || !state.reportData.loaded) return tableEmpty(4, 'Klik tombol "Muat rekap" untuk memuat data', 'Data sedang dimuat...');
  const tx = state.reportData.transactions || [];
  const inflows = state.reportData.inflows || [];
  const akunMap = {};
  state.accounts.filter((a) => a.is_active).forEach((a) => {
    akunMap[a.id] = { name: a.name, code: a.account_code, inflow: 0, outflow: 0, count: 0 };
  });
  tx.forEach((t) => {
    if (t.status === 'void') return;
    const key = t.account_id;
    if (!akunMap[key]) akunMap[key] = { name: accountName(key), code: '-', inflow: 0, outflow: 0, count: 0 };
    akunMap[key].outflow += Number(t.amount);
    akunMap[key].count += 1;
  });
  inflows.forEach((r) => {
    const key = r.account_id;
    if (!akunMap[key]) akunMap[key] = { name: accountName(key), code: '-', inflow: 0, outflow: 0, count: 0 };
    akunMap[key].inflow += Number(r.requested_amount);
  });
  const data = Object.values(akunMap).sort((a, b) => a.name.localeCompare(b.name));
  if (!data.length) return `<div class="table-scroll"><table class="buku-kas-table"><thead><tr><th>Akun kas</th><th>Kode</th><th>Total masuk</th><th>Total keluar</th><th>Saldo bersih</th><th>Jumlah transaksi</th></tr></thead><tbody></tbody></table></div>`;
  return `<div class="table-scroll"><table class="buku-kas-table"><thead><tr><th>Akun kas</th><th>Kode</th><th>Total masuk</th><th>Total keluar</th><th>Saldo bersih</th><th>Jumlah transaksi</th></tr></thead><tbody>${data.map((item) => { const net = item.inflow - item.outflow; return `<tr><td><strong>${escapeHtml(item.name)}</strong></td><td><span class="cell-sub">${escapeHtml(item.code)}</span></td><td class="amount diff-zero">${money(item.inflow)}</td><td class="amount diff-nonzero">${money(item.outflow)}</td><td class="amount ${net >= 0 ? 'diff-zero' : 'diff-nonzero'}"><strong>${money(net)}</strong></td><td>${item.count}</td></tr>`; }).join('')}</tbody></table></div>`;
}

function bukuKasMarkup() {
  if (!state.reportData || !state.reportData.loaded) return tableEmpty(1, 'Klik tombol di bawah untuk memuat buku kas', 'Data akan dimuat dari database.');
  const tx = state.reportData.transactions || [];
  const inflows = state.reportData.inflows || [];
  const entries = [
    ...inflows.map((r) => ({
      date: r.reviewed_at ? r.reviewed_at.slice(0, 10) : r.created_at.slice(0, 10),
      type: 'IN',
      description: `Pengisian kas: ${r.purpose}`,
      categoryName: '-',
      amount: Number(r.requested_amount),
      accountName: escapeHtml(accountName(r.account_id)),
      creatorName: escapeHtml(userName(r.requester_id)),
      status: 'approved'
    })),
    ...tx.map((t) => ({
      date: t.transaction_date,
      transactionNumber: t.nomor_transaksi || '-',
      evidenceNumber: t.nomor_bukti || '-',
      type: 'OUT',
      description: t.description,
      categoryName: t.category_name || 'Tanpa kategori',
      amount: Number(t.amount),
      accountName: escapeHtml(t.account_name || accountName(t.account_id)),
      creatorName: escapeHtml(t.creator_name || userName(t.created_by)),
      status: t.status,
      isVoid: t.status === 'void'
    }))
   ].sort((a, b) => a.date.localeCompare(b.date));
   let runningBalance = 0;
   if (state.bukuKasMode === 'monthly') {
      if (!entries.length) {
        return bukuKasHeader() + `<div class="table-scroll"><table class="buku-kas-table buku-kas-monthly-table"><thead><tr><th>Bulan</th><th>Debet</th><th>Kredit</th><th>Jumlah keluar</th><th>Saldo berjalan</th></tr></thead><tbody></tbody></table></div>`;
      }
      const months = {};
    entries.forEach((e) => {
      const m = e.date.slice(0, 7);
      if (!months[m]) months[m] = { in: 0, out: 0, count: 0 };
      if (e.type === 'IN') months[m].in += e.amount;
      else if (!e.isVoid) { months[m].out += e.amount; months[m].count += 1; }
    });
    const rows = Object.keys(months).sort().map((m) => {
      const d = months[m];
      runningBalance += d.in - d.out;
      return `<tr><td>${m}</td><td class="amount diff-zero">${money(d.in)}</td><td class="amount diff-nonzero">${money(d.out)}</td><td>${d.count}</td><td class="amount running-balance">${money(runningBalance)}</td></tr>`;
    });
    return bukuKasHeader() + `<div class="table-scroll"><table class="buku-kas-table buku-kas-monthly-table"><thead><tr><th>Bulan</th><th>Debet</th><th>Kredit</th><th>Jumlah keluar</th><th>Saldo berjalan</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
  }
  const rows = entries.map((e) => {
    const isVoid = e.isVoid;
    const masukDisplay = e.type === 'IN' ? money(e.amount) : '';
    const keluarDisplay = e.type === 'OUT' && !isVoid ? money(e.amount) : (isVoid ? money(e.amount) : '');
    if (e.type === 'IN') runningBalance += e.amount;
    else if (!isVoid) runningBalance -= e.amount;
    const rowClass = isVoid ? 'voided' : '';
    return `<tr class="${rowClass}"><td>${dateShortID(e.date)}${isVoid ? ' <span class="badge-void-small">VOID</span>' : ''}</td><td>${escapeHtml(e.description)}</td><td>${escapeHtml(e.categoryName)}</td><td class="amount">${masukDisplay}</td><td class="amount ${isVoid ? 'voided-cell' : ''}">${keluarDisplay}</td><td class="amount running-balance ${isVoid ? 'voided-cell' : ''}">${money(runningBalance)}</td></tr>`;
  });
  return bukuKasHeader() + `<div class="table-scroll"><table class="buku-kas-table buku-kas-daily-table"><thead><tr><th>Tanggal</th><th>Uraian</th><th>Kategori</th><th>Debet</th><th>Kredit</th><th>Saldo berjalan</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
}

function bukuKasHeader() {
  return `<div class="buku-kas-mode"><button class="buku-kas-mode-btn ${state.bukuKasMode === 'daily' ? 'active' : ''}" data-bukukas-mode="daily">Hari</button><button class="buku-kas-mode-btn ${state.bukuKasMode === 'monthly' ? 'active' : ''}" data-bukukas-mode="monthly">Bulan</button></div>${reportFiltersMarkup()}`;
}

function reportExportMarkup() {
  return `<div class="panel"><h3>Ekspor data laporan</h3><div class="report-filters">
    <div><label for="export-start-date">Dari</label><input id="export-start-date" type="date" value="${state.reportFilters.startDate}" ${state.exportProcessing ? 'disabled' : ''}></div>
    <div><label for="export-end-date">Sampai</label><input id="export-end-date" type="date" value="${state.reportFilters.endDate}" ${state.exportProcessing ? 'disabled' : ''}></div>
    <div><label for="export-account">Akun</label><select id="export-account" ${state.exportProcessing ? 'disabled' : ''}><option value="">Semua akun</option>${state.accounts.map((a) => `<option value="${a.id}" ${a.id === state.reportFilters.accountId ? 'selected' : ''}>${escapeHtml(a.name)}${a.is_active ? '' : ' (Nonaktif)'}</option>`).join('')}</select></div>
  </div>
  <label class="void-filter"><input id="export-include-voided" type="checkbox" ${state.exportIncludeVoided ? 'checked' : ''} ${state.exportProcessing ? 'disabled' : ''}> Sertakan transaksi dibatalkan</label>
  <p class="cell-sub" aria-live="polite">${state.exportPreviewLoading ? 'Menghitung data...' : state.exportPreviewError ? escapeHtml(state.exportPreviewError) : state.exportPreviewCount === null ? 'Pilih filter untuk melihat jumlah data.' : `${state.exportPreviewCount} transaksi akan diekspor`}</p>
  <div class="export-bar">
    <button class="button button-primary" data-action="export-excel" ${state.exportProcessing ? 'disabled' : ''}>${state.exportProcessing && state.exportProcessingType === 'excel' ? 'Memproses...' : '＼ Excel (.xlsx)'}</button>
    <button class="button button-ghost" data-action="export-pdf" ${state.exportProcessing ? 'disabled' : ''}>${state.exportProcessing && state.exportProcessingType === 'pdf' ? 'Memproses...' : '＼ PDF'}</button>
  </div>
  <p class="cell-sub">Data diambil langsung sesuai filter. Ekspor memerlukan koneksi internet untuk memuat pustaka dokumen.</p>
  </div>`;
}

function reportPageMarkup() {
  let tabContent = '';
  if (state.reportTab === 'summary') {
    tabContent = reportsMarkup();
  } else if (state.reportTab === 'buku-kas') {
    if (!state.reportData || !state.reportData.loaded) {
      tabContent = `<div class="panel"><p class="cell-sub">Klik tombol di bawah untuk memuat buku kas dari server.</p><button class="button button-primary" data-action="load-bukukas">Muat buku kas</button></div>`;
    } else {
      tabContent = bukuKasMarkup();
    }
  } else if (state.reportTab === 'rekap') {
    if (!state.reportData || !state.reportData.loaded) {
      tabContent = `<div class="panel"><p class="cell-sub">Klik "Muat rekap" untuk memuat data dari server.</p><button class="button button-primary" data-action="load-bukukas">Muat rekap</button></div>`;
    } else {
      tabContent = `<div class="panel"><h3>Rekap per kategori</h3>${rekapKategoriMarkup()}</div><div class="panel"><h3>Rekap per akun</h3>${rekapAkunMarkup()}</div>`;
    }
  } else if (state.reportTab === 'export') {
    tabContent = reportExportMarkup();
  }
  return `<div class="report-page">${reportTabsMarkup()}${tabContent}</div>`;
}

async function loadExportLib(url) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = url;
    script.onload = () => resolve(true);
    script.onerror = () => reject(new Error(`Gagal memuat pustaka: ${url}`));
    document.head.appendChild(script);
  });
}

function exportDateKey(value) {
  if (!value) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date(value));
  const part = (type) => parts.find((item) => item.type === type)?.value || '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function exportDateTimeBoundary(date, exclusiveNextDay = false) {
  const [year, month, day] = date.split('-').map(Number);
  const boundary = new Date(Date.UTC(year, month - 1, day + (exclusiveNextDay ? 1 : 0)));
  const nextDate = `${boundary.getUTCFullYear()}-${String(boundary.getUTCMonth() + 1).padStart(2, '0')}-${String(boundary.getUTCDate()).padStart(2, '0')}`;
  return `${nextDate}T00:00:00+07:00`;
}

function validateExportDateRange(filters = state.reportFilters) {
  const { startDate, endDate } = filters;
  if (startDate && endDate && startDate > endDate) {
    notify('Tanggal awal tidak boleh melebihi tanggal akhir', 'error');
    return false;
  }
  return true;
}

function buildExportTransactionQuery(countOnly = false, includeVoided = state.exportIncludeVoided, filters = state.reportFilters) {
  const f = filters;
  let query = supabaseClient
    .from('petty_cash_transactions')
    .select(
      countOnly ? 'id' : 'id, nomor_transaksi, nomor_bukti, transaction_date, description, amount, status, void_reason, account_id, category_id, coa_id',
      countOnly ? { count: 'exact', head: true } : undefined
    );
  if (!includeVoided) query = query.neq('status', 'void');
  if (f.startDate) query = query.gte('transaction_date', f.startDate);
  if (f.endDate) query = query.lte('transaction_date', f.endDate);
  if (f.accountId) query = query.eq('account_id', f.accountId);
  return query;
}

function buildExportInflowQuery(countOnly = false, filters = state.reportFilters) {
  const f = filters;
  let query = supabaseClient
    .from('petty_cash_requests')
    .select(
      countOnly ? 'id' : 'id, requester_id, account_id, purpose, requested_amount, status, reviewed_at',
      countOnly ? { count: 'exact', head: true } : undefined
    )
    .eq('status', 'approved')
    .not('reviewed_at', 'is', null);
  if (f.startDate) query = query.gte('reviewed_at', exportDateTimeBoundary(f.startDate));
  if (f.endDate) query = query.lt('reviewed_at', exportDateTimeBoundary(f.endDate, true));
  if (f.accountId) query = query.eq('account_id', f.accountId);
  return query;
}

async function loadExportPreview() {
  if (!validateExportDateRange()) return;
  const requestId = ++state.exportPreviewRequest;
  state.exportPreviewLoading = true;
  state.exportPreviewCount = null;
  state.exportPreviewError = '';
  renderView();
  try {
    const [transactions, inflows] = await Promise.all([
      buildExportTransactionQuery(true),
      buildExportInflowQuery(true)
    ]);
    if (transactions.error) throw transactions.error;
    if (inflows.error) throw inflows.error;
    if (requestId !== state.exportPreviewRequest) return;
    state.exportPreviewCount = Number(transactions.count || 0) + Number(inflows.count || 0);
  } catch (error) {
    if (requestId !== state.exportPreviewRequest) return;
    console.error('Pratinjau ekspor gagal dimuat:', error);
    state.exportPreviewError = 'Jumlah data tidak dapat dimuat. Coba ubah filter atau muat ulang.';
  } finally {
    if (requestId === state.exportPreviewRequest) {
      state.exportPreviewLoading = false;
      renderView();
    }
  }
}

function exportCoaLabel(coaId, fallbackCode, fallbackName) {
  const coa = (state.chartOfAccounts || []).find((item) => item.id === coaId);
  return coa ? `${coa.code} ${coa.name}` : [fallbackCode, fallbackName].filter(Boolean).join(' ');
}

function buildExportEntries(transactions, inflows) {
  const cashCoa = (state.chartOfAccounts || []).find((item) => item.code === '1-1001');
  const bankCoa = (state.chartOfAccounts || []).find((item) => item.code === '1-1002');
  const entries = [
    ...(inflows || []).map((request) => ({
      date: exportDateKey(request.reviewed_at),
      type: 'IN',
      transactionNumber: '-',
      evidenceNumber: '-',
      description: `Pengisian kas: ${request.purpose}`,
      categoryName: '-',
      accountName: accountName(request.account_id),
      debitCoa: exportCoaLabel(cashCoa?.id, '1-1001', 'Kas Kecil'),
      creditCoa: exportCoaLabel(bankCoa?.id, '1-1002', 'Kas Bank'),
      amount: Number(request.requested_amount),
      status: 'approved',
      voidReason: ''
    })),
    ...(transactions || []).map((transaction) => {
      const category = (state.categories || []).find((item) => item.id === transaction.category_id);
      const expenseCoaId = transaction.coa_id || category?.coa_id;
      return {
        date: transaction.transaction_date,
        type: 'OUT',
        transactionNumber: transaction.nomor_transaksi || '-',
        evidenceNumber: transaction.nomor_bukti || '-',
        description: transaction.description,
        categoryName: category?.name || 'Tanpa kategori',
        accountName: accountName(transaction.account_id),
        debitCoa: exportCoaLabel(expenseCoaId, '', 'Beban Operasional'),
        creditCoa: exportCoaLabel(cashCoa?.id, '1-1001', 'Kas Kecil'),
        amount: Number(transaction.amount),
        status: transaction.status,
        voidReason: transaction.void_reason || 'Alasan tidak tercatat'
      };
    })
  ];
  return entries.sort((a, b) => a.date.localeCompare(b.date) || a.transactionNumber.localeCompare(b.transactionNumber));
}

function exportReportSummary(entries, filters) {
  const inflows = entries.filter((entry) => entry.type === 'IN').reduce((sum, entry) => sum + entry.amount, 0);
  const outflows = entries
    .filter((entry) => entry.type === 'OUT' && entry.status !== 'void')
    .reduce((sum, entry) => sum + entry.amount, 0);
  const endDate = filters.endDate || exportDateKey(new Date().toISOString());
  const selectedAccounts = filters.accountId
    ? state.accounts.filter((account) => account.id === filters.accountId)
    : state.accounts;
  const balance = selectedAccounts.reduce((sum, account) => {
    const incoming = state.requests
      .filter((request) => request.account_id === account.id
        && request.status === 'approved'
        && request.reviewed_at
        && exportDateKey(request.reviewed_at) <= endDate)
      .reduce((total, request) => total + Number(request.requested_amount), 0);
    const outgoing = state.transactions
      .filter((transaction) => transaction.account_id === account.id
        && transaction.transaction_type === 'OUT'
        && transaction.status !== 'void'
        && transaction.transaction_date <= endDate)
      .reduce((total, transaction) => total + Number(transaction.amount), 0);
    return sum + Number(account.initial_balance || 0) + incoming - outgoing;
  }, 0);
  return { inflows, outflows, balance };
}

function getExportFileDateRange(entries, filters) {
  const dates = entries.map((entry) => entry.date).filter(Boolean).sort();
  const formatDate = (date) => date.replace(/-/g, '');
  const start = filters.startDate || dates[0];
  const end = filters.endDate || dates[dates.length - 1];
  return `${formatDate(start)}-${formatDate(end)}`;
}

function getExportMetadata(entries, filters) {
  const start = filters.startDate || entries[0].date;
  const end = filters.endDate || entries[entries.length - 1].date;
  return {
    period: start && end ? `${dateLabel(start)} s/d ${dateLabel(end)}` : 'Semua periode',
    account: filters.accountId ? accountName(filters.accountId) : 'Semua akun',
    printedAt: new Intl.DateTimeFormat('id-ID', {
      dateStyle: 'long',
      timeStyle: 'short',
      timeZone: 'Asia/Jakarta'
    }).format(new Date()),
    exporter: state.profile?.full_name || 'Pengguna',
    fileDateRange: getExportFileDateRange(entries, filters)
  };
}

async function loadExportData(filters, includeVoided) {
  if (!validateExportDateRange(filters)) return null;
  const [transactions, inflows] = await Promise.all([
    fetchAllExportRows(() => buildExportTransactionQuery(false, includeVoided, filters), 'transaction_date'),
    fetchAllExportRows(() => buildExportInflowQuery(false, filters), 'reviewed_at')
  ]);
  const entries = buildExportEntries(transactions, inflows);
  if (!entries.length) {
    notify('Tidak ada transaksi pada periode ini', 'info');
    return null;
  }
  return { entries, totals: exportReportSummary(entries, filters), metadata: getExportMetadata(entries, filters) };
}

async function fetchAllExportRows(buildQuery, orderColumn) {
  const pageSize = 1000;
  const rows = [];
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await buildQuery()
      .order(orderColumn, { ascending: true })
      .order('id', { ascending: true })
      .range(offset, offset + pageSize - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < pageSize) return rows;
  }
}

function getExportHeaders(includeReason = state.exportIncludeVoided) {
  const headers = [
    'No', 'Nomor Transaksi', 'Tanggal', 'Uraian', 'Kategori', 'Akun Kas',
    'Debit (CoA)', 'Kredit (CoA)', 'Jenis', 'Nominal', 'Nomor Bukti', 'Status'
  ];
  if (includeReason) headers.push('Alasan pembatalan');
  return headers;
}

function getExportRow(entry, index, includeReason = state.exportIncludeVoided) {
  const row = [
    index + 1,
    entry.transactionNumber,
    dateLabel(entry.date),
    entry.description,
    entry.categoryName,
    entry.accountName,
    entry.debitCoa,
    entry.creditCoa,
    entry.type === 'IN' ? 'Kas masuk' : 'Kas keluar',
    entry.amount,
    entry.evidenceNumber,
    entry.status === 'void' ? 'Dibatalkan' : entry.status === 'approved' ? 'Disetujui' : 'Aktif'
  ];
  if (includeReason) row.push(entry.status === 'void' ? entry.voidReason : '');
  return row;
}

async function loadExportLibrary(urls, isLoaded, name) {
  if (isLoaded()) return;
  let lastError;
  for (const url of urls) {
    try {
      await loadExportLib(url);
      if (isLoaded()) return;
      lastError = new Error(`${name} tidak tersedia setelah file pustaka dimuat.`);
    } catch (error) {
      lastError = error;
    }
  }
  throw new Error(`${name} gagal dimuat: ${lastError?.message || 'pustaka tidak tersedia.'}`);
}

function setExportButtonState(button, busy, type = '') {
  if (!button) return;
  state.exportProcessing = busy;
  state.exportProcessingType = busy ? type : '';
  ['#export-start-date', '#export-end-date', '#export-account', '#export-include-voided'].forEach((selector) => {
    const filter = $(selector);
    if (filter) filter.disabled = busy;
  });
  if (busy) {
    button.dataset.originalText = button.textContent;
    button.textContent = 'Memproses...';
    button.disabled = true;
  } else {
    button.textContent = button.dataset.originalText || button.textContent;
    button.disabled = false;
    delete button.dataset.originalText;
  }
}

function downloadExportFile(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function exportExcel() {
  const button = $('[data-action="export-excel"]');
  if (button?.disabled) return;
  const filters = { ...state.reportFilters };
  const includeVoided = state.exportIncludeVoided;
  setExportButtonState(button, true, 'excel');
  try {
    const report = await loadExportData(filters, includeVoided);
    if (!report) return;
    await loadExportLibrary([
      'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js',
      'https://unpkg.com/exceljs@4.4.0/dist/exceljs.min.js'
    ], () => typeof window.ExcelJS !== 'undefined', 'Library Excel');
    const workbook = new window.ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Laporan Kas Kecil', { views: [{ state: 'frozen', ySplit: 8 }] });
    const headers = getExportHeaders(includeVoided);
    const dataStartRow = 9;
    sheet.mergeCells(1, 1, 1, headers.length);
    sheet.getCell('A1').value = 'KJA Petty Cash';
    sheet.getCell('A1').font = { bold: true, size: 15, color: { argb: 'FF6B1826' } };
    sheet.mergeCells(2, 1, 2, headers.length);
    sheet.getCell('A2').value = 'LAPORAN KAS KECIL';
    sheet.getCell('A2').font = { bold: true, size: 13 };
    sheet.getCell('A3').value = 'Periode';
    sheet.getCell('B3').value = report.metadata.period;
    sheet.getCell('A4').value = 'Akun kas';
    sheet.getCell('B4').value = report.metadata.account;
    sheet.getCell('A5').value = 'Tanggal cetak';
    sheet.getCell('B5').value = report.metadata.printedAt;
    sheet.getCell('A6').value = 'Diekspor oleh';
    sheet.getCell('B6').value = report.metadata.exporter;
    const header = sheet.getRow(8);
    header.values = headers;
    header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF6B1826' } };
    header.alignment = { vertical: 'middle', wrapText: true };
    report.entries.forEach((entry, index) => {
      const row = sheet.getRow(dataStartRow + index);
      row.values = getExportRow(entry, index, includeVoided);
      row.getCell(10).numFmt = '"Rp" #,##0';
    });
    const totalsRowNumber = dataStartRow + report.entries.length;
    const totals = [
      ['Total kas masuk', report.totals.inflows],
      ['Total kas keluar', report.totals.outflows],
      ['Saldo akhir', report.totals.balance]
    ];
    totals.forEach(([label, amount], index) => {
      const row = sheet.getRow(totalsRowNumber + index);
      row.getCell(1).value = label;
      row.getCell(10).value = amount;
      row.getCell(10).numFmt = '"Rp" #,##0';
      row.font = { bold: true };
      row.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF4EDEF' } };
    });
    sheet.columns = headers.map((headerText, index) => {
      const values = [headerText, ...report.entries.map((entry, rowIndex) => String(getExportRow(entry, rowIndex, includeVoided)[index] ?? ''))];
      return { width: Math.min(42, Math.max(12, ...values.map((value) => value.length + 2))) };
    });
    const buffer = await workbook.xlsx.writeBuffer();
    const filename = `Laporan-KasKecil_${report.metadata.fileDateRange}.xlsx`;
    downloadExportFile(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), filename);
    notify('Laporan berhasil diekspor');
  } catch (error) {
    console.error('Ekspor Excel gagal:', error);
    const message = String(error?.message || '').includes('Library Excel')
      ? 'Library ekspor gagal dimuat. Periksa koneksi internet lalu muat ulang halaman.'
      : `Ekspor Excel gagal: ${errorMessage(error)}`;
    notify(message, 'error');
  } finally {
    setExportButtonState(button, false, 'excel');
  }
}

async function exportPDF() {
  const button = $('[data-action="export-pdf"]');
  if (button?.disabled) return;
  const filters = { ...state.reportFilters };
  const includeVoided = state.exportIncludeVoided;
  setExportButtonState(button, true, 'pdf');
  try {
    const report = await loadExportData(filters, includeVoided);
    if (!report) return;
    await loadExportLibrary([
      'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js',
      'https://unpkg.com/jspdf@2.5.1/dist/jspdf.umd.min.js'
    ], () => typeof window.jspdf?.jsPDF === 'function', 'Library PDF');
    await loadExportLibrary([
      'https://cdn.jsdelivr.net/npm/jspdf-autotable@3.8.4/dist/jspdf.plugin.autotable.min.js',
      'https://unpkg.com/jspdf-autotable@3.8.4/dist/jspdf.plugin.autotable.min.js'
    ], () => typeof window.jspdf?.jsPDF?.API?.autoTable === 'function', 'Plugin tabel PDF');
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const headers = getExportHeaders(includeVoided);
    const head = [headers];
    const pdfMoney = (value) => {
      const amount = Math.round(Math.abs(Number(value || 0))).toLocaleString('id-ID');
      return `${Number(value) < 0 ? '-' : ''}Rp ${amount}`;
    };
    const body = report.entries.map((entry, index) => {
      const row = getExportRow(entry, index, includeVoided);
      row[9] = pdfMoney(entry.amount);
      return row;
    });
    const totalsRows = [
      ['Total kas masuk', '', '', '', '', '', '', '', '', pdfMoney(report.totals.inflows), '', ''],
      ['Total kas keluar', '', '', '', '', '', '', '', '', pdfMoney(report.totals.outflows), '', ''],
      ['Saldo akhir', '', '', '', '', '', '', '', '', pdfMoney(report.totals.balance), '', '']
    ];
    const reportHeader = (page) => {
      doc.setFontSize(11);
      doc.setTextColor(107, 24, 38);
      doc.text('KJA Petty Cash - Laporan Kas Kecil', 10, 9);
      doc.setFontSize(7);
      doc.setTextColor(70, 70, 70);
      doc.text(`Periode: ${report.metadata.period} | Akun: ${report.metadata.account}`, 10, 14);
      doc.text(`Tanggal cetak: ${report.metadata.printedAt} | Diekspor oleh: ${report.metadata.exporter}`, 10, 18);
      doc.setTextColor(0, 0, 0);
      doc.setFontSize(7);
      doc.text(`Halaman ${page} dari ${doc.getNumberOfPages()}`, doc.internal.pageSize.getWidth() - 10, doc.internal.pageSize.getHeight() - 5, { align: 'right' });
    };
    doc.autoTable({
      startY: 23,
      head,
      body: [...body, ...totalsRows],
      showHead: 'everyPage',
      styles: { fontSize: 5, cellPadding: 1.2, overflow: 'linebreak' },
      headStyles: { fillColor: [107, 24, 38], fontSize: 5 },
      margin: { top: 23, bottom: 13, left: 8, right: 8 },
      didDrawPage: (data) => reportHeader(data.pageNumber),
      didParseCell: (data) => {
        if (data.row.index >= body.length) data.cell.styles.fontStyle = 'bold';
      }
    });
    for (let page = 1; page <= doc.getNumberOfPages(); page += 1) {
      doc.setPage(page);
      reportHeader(page);
    }
    const filename = `Laporan-KasKecil_${report.metadata.fileDateRange}.pdf`;
    downloadExportFile(doc.output('blob'), filename);
    notify('Laporan berhasil diekspor');
  } catch (error) {
    console.error('Ekspor PDF gagal:', error);
    const message = String(error?.message || '').includes('Library')
      || String(error?.message || '').includes('Plugin')
      ? 'Library ekspor gagal dimuat. Periksa koneksi internet lalu muat ulang halaman.'
      : `Ekspor PDF gagal: ${errorMessage(error)}`;
    notify(message, 'error');
  }
  finally {
    setExportButtonState(button, false, 'pdf');
  }
}

function buildReportQuery() {
  const f = state.reportFilters;
  let q = supabaseClient
    .from('transaction_details')
    .select('*', { count: 'exact' })
    .neq('status', 'void');
  if (f.startDate) q = q.gte('transaction_date', f.startDate);
  if (f.endDate) q = q.lte('transaction_date', f.endDate);
  if (f.accountId) q = q.eq('account_id', f.accountId);
  if (f.creatorId) q = q.eq('created_by', f.creatorId);
  if (f.categoryId) q = q.eq('category_id', f.categoryId);
  return q;
}

async function loadFilteredTransactions() {
  const q = buildReportQuery();
  const { data, error, count } = await q.order('transaction_date', { ascending: false });
  if (error) throw error;
  return { data: data || [], count: count || 0 };
}

function setView(view) {
  state.view = view;
  state.search = '';
  state.filter = 'all';
  state.showVoided = false;
  if (view === 'reports' || view === 'closing') state.reportMonth = new Date().toISOString().slice(0, 7);
  if (view === 'reports') {
    state.reportTab = 'summary';
    state.reportData = null;
    state.exportPreviewRequest += 1;
    state.exportPreviewCount = null;
    state.exportPreviewLoading = false;
    state.exportPreviewError = '';
    state.reportFilters = { startDate: '', endDate: '', accountId: '', creatorId: '', categoryId: '' };
  }
  renderNavigation();
  renderView();
}

function renderView() {
  const labels = { dashboard: 'Ringkasan', requests: 'Pengajuan petty cash', transactions: 'Riwayat transaksi', accounts: 'Akun kas kecil', reports: 'Laporan', 'cash-counts': 'Kas opname', closing: 'Tutup buku' };
  $('#page-title').textContent = labels[state.view] || 'Ringkasan';
  $('#page-kicker').textContent = isAdmin() ? 'ADMINISTRASI KAS KECIL' : 'PEMANTAUAN & PERSETUJUAN';
  const content = $('#content');
  if (state.view === 'dashboard') content.innerHTML = dashboardMarkup();
  if (state.view === 'requests') content.innerHTML = requestsMarkup();
  if (state.view === 'transactions') content.innerHTML = transactionsMarkup();
  if (state.view === 'accounts') content.innerHTML = accountsMarkup();
  if (state.view === 'reports') content.innerHTML = reportPageMarkup();
  if (state.view === 'cash-counts') content.innerHTML = cashCountsMarkup();
  if (state.view === 'closing') content.innerHTML = monthlyClosingMarkup();
}

function accountBalance(accountId) {
  const account = state.accounts.find((item) => item.id === accountId);
  const approvedInflow = state.requests
    .filter((request) => request.account_id === accountId && request.status === 'approved')
    .reduce((total, request) => total + Number(request.requested_amount), 0);
  const cashOut = state.transactions
    .filter((item) => item.account_id === accountId && item.transaction_type === 'OUT' && item.status !== 'void')
    .reduce((total, item) => total + Number(item.amount), 0);
  return Number(account?.initial_balance || 0) + approvedInflow - cashOut;
}

function getLastDayOfMonth(monthStr) {
  const [year, month] = monthStr.split('-').map(Number);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function getPreviousMonth(monthStr) {
  const [year, month] = monthStr.split('-').map(Number);
  const prevMonth = month === 1 ? 12 : month - 1;
  const prevYear = month === 1 ? year - 1 : year;
  return `${String(prevYear).padStart(4, '0')}-${String(prevMonth).padStart(2, '0')}`;
}

function monthActivityExists(accountId, monthStr) {
  return state.transactions.some((item) =>
    item.account_id === accountId && item.transaction_date.slice(0, 7) === monthStr
  ) || state.requests.some((request) =>
    request.account_id === accountId &&
    request.status === 'approved' &&
    request.reviewed_at &&
    jakartaDateString(new Date(request.reviewed_at)).slice(0, 7) === monthStr
  );
}

function firstUnclosedActivityMonth(accountId, monthStr) {
  const activityMonths = [
    ...state.transactions
      .filter((item) => item.account_id === accountId)
      .map((item) => item.transaction_date.slice(0, 7)),
    ...state.requests
      .filter((request) => request.account_id === accountId && request.status === 'approved' && request.reviewed_at)
      .map((request) => jakartaDateString(new Date(request.reviewed_at)).slice(0, 7))
  ].filter((month) => month < monthStr);
  if (!activityMonths.length) return null;

  let candidate = activityMonths.sort()[0];
  while (candidate < monthStr) {
    const isClosed = state.monthlyClosings.some((closing) =>
      closing.account_id === accountId && closing.closing_month.slice(0, 7) === candidate
    );
    if (monthActivityExists(accountId, candidate) && !isClosed) return candidate;
    const [year, month] = candidate.split('-').map(Number);
    const next = new Date(Date.UTC(year, month, 1));
    candidate = `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}`;
  }
  return null;
}

function closingEligibility(accountId, monthStr) {
  if (!monthStr) return { valid: false, message: 'Pilih bulan tutup buku.' };
  const endDate = `${monthStr}-${String(getLastDayOfMonth(monthStr)).padStart(2, '0')}`;
  if (endDate > jakartaDateString()) {
    return {
      valid: false,
      message: `Tutup buku hanya bisa dilakukan pada akhir bulan (mulai tanggal ${closingMonthEndLabel(monthStr)})`
    };
  }
  if (!accountId) return { valid: false, message: 'Pilih akun kas sebelum menyimpan.' };
  const alreadyClosed = state.monthlyClosings.some((closing) =>
    closing.account_id === accountId && closing.closing_month.slice(0, 7) === monthStr
  );
  if (alreadyClosed) {
    return { valid: false, message: 'Buku bulan ini untuk akun tersebut sudah ditutup' };
  }
  const missingMonth = firstUnclosedActivityMonth(accountId, monthStr);
  if (missingMonth) {
    const [year, month] = missingMonth.split('-').map(Number);
    const monthLabel = new Intl.DateTimeFormat('id-ID', {
      month: 'long',
      year: 'numeric',
      timeZone: 'Asia/Jakarta'
    }).format(new Date(Date.UTC(year, month - 1, 15)));
    return { valid: false, message: `Tutup buku bulan ${monthLabel} terlebih dahulu.` };
  }
  return { valid: true, message: '' };
}

function closingMonthEndLabel(monthStr) {
  const endDate = `${monthStr}-${String(getLastDayOfMonth(monthStr)).padStart(2, '0')}`;
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  }).format(new Date(`${endDate}T00:00:00+07:00`));
}

function accountBalanceAsOf(accountId, dateStr) {
  const account = state.accounts.find((item) => item.id === accountId);
  const latestClosing = state.monthlyClosings
    .filter((closing) => closing.account_id === accountId && closing.closing_month.slice(0, 7) <= dateStr.slice(0, 7))
    .sort((a, b) => b.closing_month.localeCompare(a.closing_month))[0];
  const closingMonthEnd = latestClosing
    ? `${latestClosing.closing_month.slice(0, 7)}-${String(getLastDayOfMonth(latestClosing.closing_month.slice(0, 7))).padStart(2, '0')}`
    : null;
  const approvedInflow = state.requests
    .filter((request) => {
      if (request.account_id !== accountId || request.status !== 'approved' || !request.reviewed_at) return false;
      const reviewedDate = jakartaDateString(new Date(request.reviewed_at));
      return reviewedDate <= dateStr && (!closingMonthEnd || reviewedDate > closingMonthEnd);
    })
    .reduce((total, request) => total + Number(request.requested_amount), 0);
  const cashOut = state.transactions
    .filter((item) => item.account_id === accountId && item.transaction_type === 'OUT' && item.status !== 'void' && item.transaction_date.slice(0, 10) <= dateStr && (!closingMonthEnd || item.transaction_date.slice(0, 10) > closingMonthEnd))
    .reduce((total, item) => total + Number(item.amount), 0);
  return latestClosing
    ? Number(latestClosing.ending_balance) + approvedInflow - cashOut
    : Number(account?.initial_balance || 0) + approvedInflow - cashOut;
}

function monthlySummary(accountId, monthStr) {
  const existing = state.monthlyClosings.find((item) => item.account_id === accountId && item.closing_month.slice(0, 7) === monthStr);
  if (existing) {
    return {
      startingBalance: Number(existing.starting_balance),
      inflows: Number(existing.total_inflows),
      outflows: Number(existing.total_outflows),
      adjustment: Number(existing.adjustment || 0),
      endingBalance: Number(existing.ending_balance),
      closed: true,
      closedAt: existing.closed_at
    };
  }
  const prevMonth = getPreviousMonth(monthStr);
  const prevLastDay = `${prevMonth}-${String(getLastDayOfMonth(prevMonth)).padStart(2, '0')}`;
  const startingBalance = accountBalanceAsOf(accountId, prevLastDay);
  const inflows = state.requests
    .filter((r) => r.account_id === accountId && r.status === 'approved' && r.reviewed_at && jakartaDateString(new Date(r.reviewed_at)).slice(0, 7) === monthStr)
    .reduce((total, r) => total + Number(r.requested_amount), 0);
  const outflows = state.transactions
    .filter((t) => t.account_id === accountId && t.transaction_type === 'OUT' && t.status !== 'void' && t.transaction_date.slice(0, 7) === monthStr)
    .reduce((total, t) => total + Number(t.amount), 0);
  const endingBalance = startingBalance + inflows - outflows;
  return { startingBalance, inflows, outflows, adjustment: 0, endingBalance, closed: false };
}

function totals(transactions = state.transactions) {
  return {
    IN: state.requests
      .filter((request) => request.status === 'approved' && request.account_id)
      .reduce((sum, request) => sum + Number(request.requested_amount), 0),
    OUT: transactions
      .filter((item) => item.transaction_type === 'OUT' && item.status !== 'void')
      .reduce((sum, item) => sum + Number(item.amount), 0)
  };
}

function statusBadge(status) {
  const labels = { pending: 'Menunggu', approved: 'Disetujui', rejected: 'Ditolak' };
  return `<span class="badge badge-${status}">${labels[status] || escapeHtml(status)}</span>`;
}

function tableEmpty(columns, title, description) {
  return `<tr><td colspan="${columns}" class="empty-state"><strong>${title}</strong>${description}</td></tr>`;
}

function requestRows(list, compact = false) {
  if (!list.length) return tableEmpty(compact ? 3 : 5, 'Belum ada pengajuan', 'Pengajuan petty cash akan tampil di sini.');
  return list.map((item) => {
    const ownPending = isAdmin() && item.requester_id === state.profile.id && item.status === 'pending';
    const actions = isAdmin()
      ? (ownPending ? `<button class="small-action" data-action="edit" data-entity="request" data-id="${item.id}">Ubah</button><button class="small-action danger" data-action="delete" data-entity="request" data-id="${item.id}">Hapus</button>` : '—')
      : (item.status === 'pending' ? `<button class="small-action" data-action="approve" data-id="${item.id}">Setujui</button><button class="small-action danger" data-action="reject" data-id="${item.id}">Tolak</button>` : '—');
    const requestAccount = item.account_id ? accountName(item.account_id) : 'Akun belum dipilih';
    return `<tr><td><strong>${escapeHtml(item.purpose)}</strong><span class="cell-sub">${escapeHtml(requestAccount)} · ${dateLabel(item.created_at.slice(0, 10))}</span></td>${compact ? '' : `<td>${escapeHtml(userName(item.requester_id))}</td>`}<td class="amount">${money(item.requested_amount)}</td><td>${statusBadge(item.status)}${item.status === 'rejected' && item.rejection_reason ? `<span class="cell-sub">${escapeHtml(item.rejection_reason)}</span>` : ''}</td>${compact ? '' : `<td><div class="row-actions">${actions}</div></td>`}</tr>`;
  }).join('');
}

function transactionRows(list, compact = false) {
  if (!list.length) return tableEmpty(compact ? 3 : 8, 'Belum ada transaksi', 'Transaksi kas kecil akan tampil di sini.');
  return list.map((item) => {
    let journalLines = '';
    if (!compact) {
      try {
        const chart = Array.isArray(state.chartOfAccounts) ? state.chartOfAccounts : [];
        const category = (state.categories || []).find((entry) => entry.id === item.category_id);
        const cashAccount = chart.find((entry) => entry.code === '1-1001');
        const bankAccount = chart.find((entry) => entry.code === '1-1002');
        const expenseAccount = item.category_id
          ? chart.find((entry) => entry.id === item.coa_id && entry.type === 'EXPENSE')
            || chart.find((entry) => entry.id === category?.coa_id && entry.type === 'EXPENSE')
          : null;
        const isCashIn = item.transaction_type === 'IN';
        const debit = isCashIn
          ? (cashAccount ? `${cashAccount.code} ${cashAccount.name}` : 'Kas Kecil')
          : (expenseAccount ? `${expenseAccount.code} ${expenseAccount.name}` : 'Beban Operasional');
        const credit = isCashIn
          ? (bankAccount ? `${bankAccount.code} ${bankAccount.name}` : 'Kas Bank')
          : (expenseAccount && cashAccount ? `${cashAccount.code} ${cashAccount.name}` : 'Kas Kecil');
        journalLines = `<span class="cell-sub journal-entry-lines"><span>(D) ${escapeHtml(debit)}</span><br><span>(K) ${escapeHtml(credit)}</span></span>`;
      } catch {
        journalLines = '<span class="cell-sub journal-entry-lines"><span>(D) Beban Operasional</span><br><span>(K) Kas Kecil</span></span>';
      }
    }
    const isVoided = item.status === 'void';
    const voidBadge = isVoided ? '<span class="badge badge-void">Dibatalkan</span>' : '';
    const transactionTypeLabel = item.transaction_type === 'IN' ? 'Kas masuk' : 'Kas keluar';
    const rowClass = isVoided ? 'voided' : '';
    const actions = isAdmin()
      ? isVoided
        ? '—'
        : `<button class="small-action danger" data-action="void" data-entity="transaction" data-id="${item.id}">Batalkan</button>`
      : '—';
    const evidenceCell = item.evidence_path
      ? `<button class="evidence-link" type="button" data-evidence-id="${item.id}"><span aria-hidden="true">▧</span> Lihat bukti</button>`
      : '<span class="cell-sub no-evidence">Tidak ada bukti</span>';
    const voidReason = isVoided
      ? (item.void_reason?.trim()
        ? `<span class="void-row-reason" title="${escapeHtml(item.void_reason)}">${escapeHtml(item.void_reason)}</span>`
        : '<span class="void-row-reason missing">Alasan tidak tercatat</span>')
      : '';
    const rowAttributes = compact
      ? ''
      : ` tabindex="0" role="button" aria-label="Buka detail transaksi ${escapeHtml(item.description)}" data-detail-transaction-id="${item.id}"`;
    return `<tr class="${rowClass}"${rowAttributes}><td><strong>${escapeHtml(item.description)}</strong><span class="cell-sub">${dateLabel(item.transaction_date)} · ${escapeHtml(transactionNumberLabel(item))}</span></td>${compact ? '' : `<td class="journal-entry-cell">${journalLines}</td><td>${escapeHtml(accountName(item.account_id))}</td>`}<td><span class="badge ${item.transaction_type === 'IN' ? 'badge-approved' : 'badge-pending'}">${transactionTypeLabel}</span>${voidBadge}${voidReason}</td>${compact ? '' : `<td><span class="cell-sub">${escapeHtml(categoryName(item.category_id))}</span></td>`}<td class="amount">${money(item.amount)}</td>${compact ? '' : `<td>${evidenceCell}</td><td><div class="row-actions">${actions}</div></td>`}</tr>`;
  }).join('');
}

async function openEvidencePreview(transaction) {
  const dialog = $('#evidence-dialog');
  const preview = $('#evidence-dialog-preview');
  const metadata = $('#evidence-dialog-meta');
  preview.innerHTML = '<p class="cell-sub">Memuat bukti transaksi...</p>';
  $('#evidence-download').hidden = true;
  $('#evidence-new-tab').hidden = true;
  $('#evidence-dialog-title').textContent = transaction.description;
  metadata.textContent = `${transaction.nomor_bukti ? `NOMOR BUKTI: ${evidenceNumberLabel(transaction)} · ` : ''}${dateLabel(transaction.transaction_date)} · ${money(transaction.amount)}`;
  dialog.showModal();

  try {
    const bucket = supabaseClient.storage.from('transaction-evidence');
    const [previewResult, downloadResult] = await Promise.all([
      bucket.createSignedUrl(transaction.evidence_path, 300),
      bucket.createSignedUrl(transaction.evidence_path, 300, { download: transaction.evidence_name })
    ]);
    if (previewResult.error) throw previewResult.error;
    if (downloadResult.error) throw downloadResult.error;

    const previewUrl = previewResult.data.signedUrl;
    const downloadLink = $('#evidence-download');
    const newTabLink = $('#evidence-new-tab');
    downloadLink.href = downloadResult.data.signedUrl;
    downloadLink.download = transaction.evidence_name;
    newTabLink.href = previewUrl;
    downloadLink.hidden = false;
    newTabLink.hidden = false;

    if (transaction.evidence_type === 'application/pdf') {
      preview.innerHTML = `<iframe class="evidence-pdf-preview" src="${previewUrl}" title="Bukti transaksi PDF"></iframe>`;
    } else {
      preview.innerHTML = `<img class="evidence-large-image" src="${previewUrl}" alt="Bukti transaksi ${escapeHtml(transaction.evidence_name)}" title="Klik untuk memperbesar atau memperkecil">`;
    }
  } catch (error) {
    preview.innerHTML = '<p class="inline-error">Bukti transaksi tidak dapat dimuat. Coba kembali beberapa saat lagi.</p>';
    notify(`Bukti transaksi tidak dapat dibuka: ${errorMessage(error)}`, 'error');
  }
}

async function loadTransactionJournal(transactionId) {
  const { data: entries, error: entriesError } = await supabaseClient
    .from('journal_entries')
    .select('id, source_type, source_sequence, entry_date, description')
    .eq('source_id', transactionId)
    .order('source_sequence', { ascending: true });
  if (entriesError) throw entriesError;

  const list = entries || [];
  if (!list.length) return { entries: [], reversal: null };
  const ids = list.map((entry) => entry.id);
  const { data: details, error: detailsError } = await supabaseClient
    .from('journal_details')
    .select('journal_entry_id, line_number, debit, credit, chart_of_accounts(code,name)')
    .in('journal_entry_id', ids)
    .order('line_number', { ascending: true });
  if (detailsError) throw detailsError;

  const enriched = list.map((entry) => ({
    ...entry,
    lines: (details || [])
      .filter((detail) => detail.journal_entry_id === entry.id)
      .map((detail) => ({
        line_number: detail.line_number,
        debit: Number(detail.debit || 0),
        credit: Number(detail.credit || 0),
        code: detail.chart_of_accounts?.code || '',
        name: detail.chart_of_accounts?.name || ''
      }))
  }));
  return {
    entries: enriched,
    reversal: enriched.find((entry) => entry.source_type === 'PETTY_CASH_VOID') || null
  };
}

function transactionJournalMarkup(journal) {
  if (!journal.entries.length) {
    return '<span class="cell-sub">Jurnal belum tersedia.</span>';
  }
  return journal.entries.map((entry) => {
    const isReverse = entry.source_type === 'PETTY_CASH_VOID';
    const lines = entry.lines.map((line) => {
      const side = line.debit > 0 ? 'Debit' : 'Kredit';
      const amount = line.debit > 0 ? line.debit : line.credit;
      return `<div class="detail-journal-line"><span>${side}</span><strong>${escapeHtml(line.code)} ${escapeHtml(line.name)}</strong><strong class="amount">${money(amount)}</strong></div>`;
    }).join('');
    return `<div class="detail-journal-entry ${isReverse ? 'reversal' : ''}"><div class="detail-journal-heading"><strong>${isReverse ? 'Jurnal pembalik' : 'Jurnal transaksi'}</strong><span class="cell-sub">${escapeHtml(entry.description)}</span></div>${lines}</div>`;
  }).join('');
}

async function openTransactionDetail(transactionId) {
  const transaction = state.transactions.find((item) => item.id === transactionId);
  if (!transaction) return;
  const dialog = $('#transaction-detail-dialog');
  const body = $('#transaction-detail-body');
  body.innerHTML = '<p class="cell-sub">Memuat detail transaksi...</p>';
  dialog.showModal();

  const chart = Array.isArray(state.chartOfAccounts) ? state.chartOfAccounts : [];
  const category = (state.categories || []).find((item) => item.id === transaction.category_id);
  const expenseCoa = chart.find((item) => item.id === transaction.coa_id && item.type === 'EXPENSE')
    || chart.find((item) => item.id === category?.coa_id && item.type === 'EXPENSE');
  const cashCoa = chart.find((item) => item.code === '1-1001');
  let journal;
  try {
    journal = await loadTransactionJournal(transaction.id);
  } catch (error) {
    journal = { entries: [], reversal: null };
    notify(`Jurnal transaksi tidak dapat dimuat: ${errorMessage(error)}`, 'error');
  }

  if (!journal.entries.length && transaction.transaction_type !== 'IN') {
    journal = {
      entries: [{
        id: 'fallback',
        source_type: 'PETTY_CASH_OUT',
        description: 'Jurnal kas keluar',
        lines: [
          { line_number: 1, debit: Number(transaction.amount), credit: 0, code: expenseCoa?.code || '', name: expenseCoa?.name || 'Beban Operasional' },
          { line_number: 2, debit: 0, credit: Number(transaction.amount), code: cashCoa?.code || '1-1001', name: cashCoa?.name || 'Kas Kecil' }
        ]
      }],
      reversal: null
    };
  }

  const creator = state.users.find((item) => item.id === transaction.created_by);
  const creatorRole = creator?.role === 'ADMIN' ? 'Administrator' : creator?.role === 'MANAGER' ? 'Manager' : '';
  const voider = state.users.find((item) => item.id === transaction.voided_by);
  const voiderRole = voider?.role === 'ADMIN' ? 'Administrator' : voider?.role === 'MANAGER' ? 'Manager' : '';
  const isVoided = transaction.status === 'void';
  const voidBanner = isVoided ? '<div class="detail-void-banner"><span class="badge badge-void">Dibatalkan</span></div>' : '';
  const voidReason = transaction.void_reason?.trim()
    ? escapeHtml(transaction.void_reason)
    : '<span class="detail-muted">Alasan tidak tercatat</span>';
  const voidSection = isVoided
    ? `<section class="detail-section detail-void-section"><h3>Informasi pembatalan</h3><dl class="detail-grid"><div><dt>Alasan pembatalan</dt><dd>${voidReason}</dd></div><div><dt>Dibatalkan oleh</dt><dd>${escapeHtml(voider?.full_name || 'Tidak diketahui')}${voiderRole ? ` · ${escapeHtml(voiderRole)}` : ''}</dd></div><div><dt>Waktu pembatalan</dt><dd>${escapeHtml(dateTimeLabel(transaction.voided_at))}</dd></div></dl></section>`
    : '';
  const evidence = transaction.evidence_path
    ? `<div class="detail-evidence-actions"><button class="evidence-link" type="button" data-detail-evidence-id="${escapeHtml(transaction.id)}"><span aria-hidden="true">▧</span> Lihat bukti</button><span class="detail-evidence-number">NOMOR BUKTI: ${escapeHtml(evidenceNumberLabel(transaction))}</span></div>`
    : '<span class="detail-muted">Tidak ada bukti</span>';
  const reversalNote = journal.reversal
    ? '<p class="cell-sub">Jurnal pembalik tersedia pada bagian Jurnal lengkap.</p>'
    : (isVoided ? '<p class="cell-sub">Informasi jurnal pembalik belum tersedia.</p>' : '');

  body.innerHTML = `${voidBanner}<dl class="detail-grid detail-primary-grid">
    <div><dt>Uraian</dt><dd>${escapeHtml(transaction.description)}</dd></div>
    <div><dt>Tanggal transaksi</dt><dd>${escapeHtml(dateLabel(transaction.transaction_date))}</dd></div>
    <div><dt>Nominal</dt><dd class="amount">${money(transaction.amount)}</dd></div>
    <div><dt>Jenis</dt><dd><span class="badge ${transaction.transaction_type === 'IN' ? 'badge-approved' : 'badge-pending'}">${transaction.transaction_type === 'IN' ? 'Kas masuk' : 'Kas keluar'}</span></dd></div>
    <div><dt>Akun kas</dt><dd>${escapeHtml(accountName(transaction.account_id))}</dd></div>
    <div><dt>Kategori</dt><dd>${escapeHtml(categoryName(transaction.category_id))}</dd></div>
    <div><dt>NOMOR TRANSAKSI</dt><dd class="detail-id detail-transaction-number"><span>${escapeHtml(transactionNumberLabel(transaction))}</span><button class="copy-number-button" type="button" data-copy-number="${escapeHtml(transactionNumberLabel(transaction))}" ${transaction.nomor_transaksi ? '' : 'disabled'}>Salin</button></dd></div>
    <div><dt>Dicatat oleh</dt><dd>${escapeHtml(creator?.full_name || 'Tidak diketahui')}${creatorRole ? ` · ${escapeHtml(creatorRole)}` : ''}</dd></div>
    <div><dt>Waktu pencatatan</dt><dd>${escapeHtml(dateTimeLabel(transaction.created_at))}</dd></div>
    <div><dt>Bukti transaksi</dt><dd>${evidence}</dd></div>
  </dl>
  <section class="detail-section"><h3>Jurnal lengkap</h3>${transactionJournalMarkup(journal)}${reversalNote}</section>
  ${voidSection}`;

  const evidenceButton = body.querySelector('[data-detail-evidence-id]');
  evidenceButton?.addEventListener('click', (event) => {
    event.stopPropagation();
    openEvidencePreview(transaction);
  });
  const copyButton = body.querySelector('[data-copy-number]');
  copyButton?.addEventListener('click', async (event) => {
    event.stopPropagation();
    const number = copyButton.dataset.copyNumber;
    if (!number || number === '-') return;
    try {
      await navigator.clipboard.writeText(number);
      copyButton.textContent = 'Tersalin';
      window.setTimeout(() => { copyButton.textContent = 'Salin'; }, 1200);
    } catch {
      notify('Nomor transaksi tidak dapat disalin.', 'error');
    }
  });
}

function dashboardMarkup() {
  const sums = totals();
  const pendingCount = state.requests.filter((item) => item.status === 'pending').length;
  const balance = state.accounts.reduce((sum, account) => sum + accountBalance(account.id), 0);
  const lowBalanceAccounts = state.accounts.filter((account) => {
    const minimum = Number(account.min_balance || 0);
    return minimum > 0 && accountBalance(account.id) < minimum;
  });
  const balanceWarnings = lowBalanceAccounts.length
    ? `<section class="balance-alerts" aria-label="Peringatan batas saldo">${lowBalanceAccounts.map((account) => `<div class="balance-alert"><strong>${escapeHtml(account.name)}</strong><span>Saldo ${money(accountBalance(account.id))} · Batas minimum ${money(account.min_balance)}</span><span>Segera ajukan pengisian</span></div>`).join('')}</section>`
    : '';
  const metrics = [
    ['Saldo kas kecil', money(balance), `${state.accounts.length} akun terdaftar`],
    ['Pengajuan menunggu', pendingCount, isAdmin() ? 'Menunggu keputusan manager' : 'Perlu ditinjau'],
    ['Total kas masuk', money(sums.IN), 'Akumulasi seluruh akun'],
    ['Total kas keluar', money(sums.OUT), 'Akumulasi seluruh akun']
  ];
  const recentRequests = state.requests.slice(0, 5);
  const recentTransactions = state.transactions.filter((item) => item.transaction_type === 'OUT').slice(0, 5);
  return `<div class="welcome-line"><div><h2>${isAdmin() ? 'Ringkasan operasional' : 'Pemantauan kas kecil'}</h2><p>Halo, ${escapeHtml(state.profile.full_name)}. Berikut kondisi kas terkini.</p></div>${isAdmin() ? '<button class="button button-primary" data-action="new" data-entity="request">＋ Buat pengajuan</button>' : ''}</div>
    ${balanceWarnings}
    <div class="metric-grid">${metrics.map(([label, value, note]) => `<article class="metric"><div class="metric-label">${label}</div><div class="metric-value">${value}</div><div class="metric-note">${note}</div></article>`).join('')}</div>
    <div class="dashboard-lower"><section class="panel"><div class="panel-heading"><div><h3>Pengajuan terbaru</h3><p>Pengajuan petty cash terkini</p></div><button class="small-action" data-view="requests">Lihat semua →</button></div><div class="table-wrap"><table><thead><tr><th>Keperluan</th><th>Nominal</th><th>Status</th></tr></thead><tbody>${requestRows(recentRequests, true)}</tbody></table></div></section>
    <section class="panel"><div class="panel-heading"><div><h3>Transaksi terakhir</h3><p>Pergerakan kas terbaru</p></div><button class="small-action" data-view="transactions">Riwayat →</button></div><div class="table-wrap"><table><thead><tr><th>Transaksi</th><th>Jenis</th><th>Nominal</th></tr></thead><tbody>${transactionRows(recentTransactions, true)}</tbody></table></div></section></div>`;
}

function filteredRequests() {
  return state.requests.filter((item) => {
    const text = `${item.purpose} ${userName(item.requester_id)}`.toLowerCase();
    return text.includes(state.search.toLowerCase()) && (state.filter === 'all' || item.status === state.filter);
  });
}

function requestsMarkup() {
  const addButton = isAdmin() ? '<button class="button button-primary" data-action="new" data-entity="request">＋ Buat pengajuan</button>' : '';
  return `<div class="toolbar"><h2>Daftar pengajuan <span class="cell-sub">${filteredRequests().length} data</span></h2><div class="toolbar-controls"><input class="search-field" data-search placeholder="Cari keperluan atau nama..." value="${escapeHtml(state.search)}" aria-label="Cari pengajuan"><select data-filter aria-label="Filter status"><option value="all">Semua status</option><option value="pending" ${state.filter === 'pending' ? 'selected' : ''}>Menunggu</option><option value="approved" ${state.filter === 'approved' ? 'selected' : ''}>Disetujui</option><option value="rejected" ${state.filter === 'rejected' ? 'selected' : ''}>Ditolak</option></select>${addButton}</div></div>
    <section class="panel"><div class="table-wrap"><table><thead><tr><th>Keperluan</th><th>Pengaju</th><th>Nominal</th><th>Status</th><th>Tindakan</th></tr></thead><tbody>${requestRows(filteredRequests())}</tbody></table></div></section>`;
}

function filteredTransactions() {
  return state.transactions.filter((item) => item.transaction_type === 'OUT').filter((item) => {
    const text = `${item.description} ${accountName(item.account_id)} ${userName(item.created_by)} ${item.nomor_transaksi || ''} ${item.nomor_bukti || ''}`.toLowerCase();
    return text.includes(state.search.toLowerCase()) && (state.filter === 'all' || item.transaction_type === state.filter) && (state.showVoided || item.status !== 'void');
  });
}

function transactionsMarkup() {
  const addButton = isAdmin() ? '<button class="button button-primary" data-action="new" data-entity="transaction">＋ Catat transaksi</button>' : '';
  return `<div class="toolbar"><h2>Riwayat transaksi <span class="cell-sub">${filteredTransactions().length} data</span></h2><div class="toolbar-controls"><input class="search-field" data-search placeholder="Cari uraian, akun, atau nomor..." value="${escapeHtml(state.search)}" aria-label="Cari transaksi"><label class="void-filter"><input type="checkbox" data-show-void ${state.showVoided ? 'checked' : ''}> Tampilkan yang dibatalkan</label>${addButton}</div></div><p class="transaction-click-hint">Klik baris untuk melihat detail</p>
    <section class="panel"><div class="table-wrap"><table class="transactions-table"><thead><tr><th>Uraian</th><th>Jurnal</th><th>Akun kas</th><th>Jenis</th><th>Kategori</th><th>Nominal</th><th>Bukti</th><th>Tindakan</th></tr></thead><tbody>${transactionRows(filteredTransactions())}</tbody></table></div></section>`;
}

function accountsMarkup() {
  const tabs = [
    { id: 'accounts', label: 'Akun' },
    { id: 'categories', label: 'Kategori' },
    { id: 'coa', label: 'CoA' },
    { id: 'mapping', label: 'Mapping Kategori' }
  ];
  const activeTab = tabs.some((tab) => tab.id === state.accountTab) ? state.accountTab : 'accounts';
  const tabContent = activeTab === 'accounts'
    ? accountListMarkup()
    : '<section id="coa-journal-panel" class="panel category-panel" aria-live="polite"></section>';
  return `<div class="account-settings"><div class="account-tabs" role="tablist" aria-label="Pengaturan akun kas">${tabs.map((tab) => `<button class="account-tab ${activeTab === tab.id ? 'active' : ''}" type="button" role="tab" aria-selected="${activeTab === tab.id}" data-account-tab="${tab.id}">${tab.label}</button>`).join('')}</div><div class="account-tab-content">${tabContent}</div></div>`;
}

function accountListMarkup() {
  const balance = (account) => money(accountBalance(account.id));
  const rows = state.accounts.length ? state.accounts.map((account) => `<tr><td><strong>${escapeHtml(account.name)}</strong><span class="cell-sub">${escapeHtml(account.account_code)}</span></td><td>${money(account.initial_balance)}</td><td class="amount">${balance(account)}</td><td><span class="badge ${account.is_active ? 'badge-active' : 'badge-inactive'}">${account.is_active ? 'Aktif' : 'Nonaktif'}</span></td><td>${isAdmin() ? `<div class="row-actions"><button class="small-action" data-action="edit" data-entity="account" data-id="${account.id}">Ubah</button><button class="small-action danger" data-action="delete" data-entity="account" data-id="${account.id}">Hapus</button></div>` : `<button class="small-action" data-action="manager-min-balance" data-id="${account.id}">Ubah batas</button>`}</td></tr>`).join('') : tableEmpty(5, 'Belum ada akun kas kecil', 'Tambahkan akun untuk mulai mencatat saldo kas.');
  return `<div class="toolbar"><h2>Daftar akun <span class="cell-sub">${state.accounts.length} akun</span></h2>${isAdmin() ? '<button class="button button-primary" data-action="new" data-entity="account">＋ Tambah akun</button>' : ''}</div><section class="panel"><div class="table-wrap"><table><thead><tr><th>Akun</th><th>Saldo awal</th><th>Saldo saat ini</th><th>Status</th><th>Tindakan</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}

function cashCountsMarkup() {
  const counts = state.cashCounts.slice().sort((a, b) => new Date(b.counted_at) - new Date(a.counted_at));
  return `<div class="toolbar"><h2>Kas opname <span class="cell-sub">${counts.length} pencatatan</span></h2>${isAdmin() ? '<button class="button button-primary" data-action="new" data-entity="cash-count">＋ Catat kas opname</button>' : ''}</div><section class="panel"><div class="table-wrap"><table><thead><tr><th>Akun kas</th><th>Saldo sistem</th><th>Uang fisik</th><th>Selisih</th><th>Dicatat oleh</th><th>Tanggal</th><th>Keterangan</th></tr></thead><tbody>${counts.length ? counts.map((item) => `<tr><td><strong>${escapeHtml(accountName(item.account_id))}</strong></td><td class="amount">${money(item.system_balance)}</td><td class="amount">${money(item.physical_amount)}</td><td class="amount ${Number(item.difference) === 0 ? 'diff-zero' : 'diff-nonzero'}">${money(item.difference)}</td><td><span class="cell-sub">${escapeHtml(userName(item.created_by))}</span></td><td><span class="cell-sub">${dateLabel(item.counted_at)}</span></td><td>${escapeHtml(item.notes || '')}</td></tr>`).join('') : tableEmpty(7, 'Belum ada pencatatan kas opname', 'Catat hasil pemeriksaan kas fisik.')}</tbody></table></div></section>`;
}

function reportsMarkup() {
  const monthlyOutflows = state.transactions.filter((item) => item.transaction_type === 'OUT' && item.status !== 'void' && item.transaction_date.slice(0, 7) === state.reportMonth);
  const monthlyInflows = state.requests.filter((request) => request.status === 'approved' && request.account_id && request.reviewed_at?.slice(0, 7) === state.reportMonth);
  const sum = {
    IN: monthlyInflows.reduce((total, request) => total + Number(request.requested_amount), 0),
    OUT: monthlyOutflows.reduce((total, item) => total + Number(item.amount), 0)
  };
  const balance = state.accounts.reduce((total, account) => total + accountBalance(account.id), 0);
  const entries = [
    ...monthlyInflows.map((request) => ({ date: request.reviewed_at.slice(0, 10), description: `Pengisian kas: ${request.purpose}`, account_id: request.account_id, type: 'IN', amount: request.requested_amount })),
    ...monthlyOutflows.map((item) => ({ date: item.transaction_date, description: item.description, account_id: item.account_id, type: 'OUT', amount: item.amount }))
  ].sort((left, right) => right.date.localeCompare(left.date));
  const rows = entries.length ? entries.map((item) => `<tr><td>${dateLabel(item.date)}</td><td><strong>${escapeHtml(item.description)}</strong></td><td>${escapeHtml(accountName(item.account_id))}</td><td><span class="badge ${item.type === 'IN' ? 'badge-approved' : 'badge-pending'}">${item.type === 'IN' ? 'Kas masuk' : 'Kas keluar'}</span></td><td class="amount">${money(item.amount)}</td></tr>`).join('') : tableEmpty(5, 'Tidak ada aktivitas pada periode ini', 'Pilih bulan lain untuk melihat laporan.');
  return `<div class="toolbar"><div><h2>Laporan kas kecil</h2><span class="cell-sub">Ringkasan transaksi berdasarkan bulan</span></div><div class="report-filter"><label for="report-month">Periode</label><input id="report-month" type="month" value="${state.reportMonth}"></div></div><div class="report-grid"><div class="report-total"><span>Kas masuk bulan ini</span><strong>${money(sum.IN)}</strong></div><div class="report-total"><span>Kas keluar bulan ini</span><strong>${money(sum.OUT)}</strong></div><div class="report-total"><span>Saldo seluruh akun</span><strong>${money(balance)}</strong></div></div><section class="panel"><div class="panel-heading"><div><h3>Rincian aktivitas kas</h3><p>${entries.length} aktivitas pada ${escapeHtml(state.reportMonth)}</p></div></div><div class="table-wrap"><table><thead><tr><th>Tanggal</th><th>Uraian</th><th>Akun</th><th>Jenis</th><th>Nominal</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}

function field(label, name, value = '', type = 'text', required = true, extra = '') {
  const safeValue = escapeHtml(value ?? '');
  return `<label for="field-${name}">${label}</label><input id="field-${name}" name="${name}" type="${type}" value="${safeValue}" ${required ? 'required' : ''} ${extra}>`;
}

function requestForm(item = {}) {
  const activeAccounts = state.accounts.filter((account) => account.is_active);
  const accountOptions = activeAccounts.map((account) => `<option value="${account.id}" ${item.account_id === account.id ? 'selected' : ''}>${escapeHtml(account.name)}</option>`).join('');
  return `<label for="field-account_id">Akun kas kecil</label><select id="field-account_id" name="account_id" required><option value="">Pilih akun tujuan</option>${accountOptions}</select>${field('Keperluan pengisian', 'purpose', item.purpose, 'text', true, 'maxlength="180" placeholder="Contoh: pengisian awal atau replenishment"')}<label for="field-requested_amount">Nominal pengisian (Rp)</label><input id="field-requested_amount" name="requested_amount" type="number" min="1" step="1" value="${escapeHtml(item.requested_amount ?? '')}" required><p class="cell-sub">Saldo bertambah hanya setelah manager menyetujui pengajuan.</p>`;
}

function transactionForm() {
  const activeAccounts = state.accounts.filter((account) => account.is_active);
  const accountOptions = activeAccounts.map((account) => `<option value="${account.id}">${escapeHtml(account.name)} (${money(accountBalance(account.id))})</option>`).join('');
  const activeCategories = state.categories.filter((category) => category.is_active && (
    !state.chartOfAccounts.length
    || state.chartOfAccounts.some((coa) => coa.id === category.coa_id && coa.is_active)
  ));
  const categoryOptions = activeCategories.map((category) => `<option value="${category.id}">${escapeHtml(category.name)}</option>`).join('');
  const categoryField = state.categories.length
    ? `<label for="field-category_id">Kategori pengeluaran</label><select id="field-category_id" name="category_id" required><option value="">Pilih kategori</option>${categoryOptions}</select>`
    : '<p class="cell-sub">Kategori belum tersedia. Jalankan blok kategori pada schema SQL terlebih dahulu.</p>';
  return `<label for="field-account_id">Akun kas kecil</label><select id="field-account_id" name="account_id" required><option value="">Pilih akun</option>${accountOptions}</select>${field('Tanggal transaksi', 'transaction_date', new Date().toISOString().slice(0, 10), 'date')}${categoryField}<label for="field-description">Uraian pengeluaran</label><textarea id="field-description" name="description" maxlength="240" required placeholder="Contoh: pembelian ATK"></textarea><label for="field-amount">Nominal pengeluaran (Rp)</label><input id="field-amount" name="amount" type="number" min="1" step="1" required><p id="field-amount-error" class="inline-field-error" aria-live="polite"></p><label for="field-evidence">Bukti transaksi <span class="required-mark">*</span></label><input id="field-evidence" name="evidence" type="file" accept="image/*,application/pdf" capture="environment" aria-required="true" aria-describedby="field-evidence-error evidence-file-preview"><p id="field-evidence-error" class="inline-field-error" aria-live="polite"></p><div id="evidence-file-preview" class="evidence-upload-preview"></div><p class="cell-sub">Format JPG, JPEG, PNG, atau PDF. Ukuran maksimal 5 MB.</p><p class="cell-sub">Pengisian saldo dilakukan melalui pengajuan dan persetujuan manager.</p>`;
}

function accountForm(item = {}) {
  return `${field('Kode akun', 'account_code', item.account_code, 'text', true, 'maxlength="24" placeholder="Contoh: PK-001"')}<label for="field-name">Nama akun</label><input id="field-name" name="name" type="text" value="${escapeHtml(item.name || '')}" maxlength="80" required placeholder="Contoh: Kas kecil kantor">${field('Batas saldo minimum (Rp)', 'min_balance', item.min_balance ?? 0, 'number', true, 'min="0" step="1"')}${item.id ? `<p class="cell-sub">Saldo awal: ${money(item.initial_balance)} (tetap)</p><label class="check-field"><input name="is_active" type="checkbox" ${item.is_active ? 'checked' : ''}> Akun aktif</label>` : '<p class="cell-sub">Saldo awal akun baru Rp0. Pengisian dana diajukan melalui menu pengajuan.</p>'}`;
}

function cashCountForm() {
  const activeAccounts = state.accounts.filter((account) => account.is_active);
  const accountOptions = activeAccounts.map((account) =>
    `<option value="${account.id}">${escapeHtml(account.name)} (${money(accountBalance(account.id))})</option>`
  ).join('');
  return `<label for="field-account_id">Akun kas</label><select id="field-account_id" name="account_id" required><option value="">Pilih akun kas</option>${accountOptions}</select><label for="field-system-balance">Saldo sistem (otomatis)</label><div id="field-system-balance" class="amount" aria-live="polite">${money(0)}</div><label for="field-physical-amount">Uang fisik (Rp)</label><input id="field-physical-amount" name="physical_amount" type="number" min="0" step="1" value="0" required><label for="field-difference">Selisih</label><div id="field-difference" class="amount diff-zero" aria-live="polite">${money(0)}</div><label for="field-notes">Keterangan</label><textarea id="field-notes" name="notes" maxlength="240" placeholder="Wajib diisi jika selisih tidak nol"></textarea><p id="field-notes-error" class="inline-field-error" aria-live="polite"></p><p class="cell-sub">Kas opname hanya mencatat perbedaan fisik vs sistem; tidak mengubah saldo.</p>`;
}

function updateCashCountDifference() {
  const form = $('#record-form');
  if (form.dataset.entity !== 'cash-count') return;
  const accountId = $('#field-account_id').value;
  const physical = Number($('#field-physical-amount').value) || 0;
  const systemBal = accountBalance(accountId || null);
  const diff = physical - systemBal;
  const sysEl = $('#field-system-balance');
  const diffEl = $('#field-difference');
  if (sysEl) sysEl.textContent = money(systemBal);
  if (diffEl) {
    diffEl.textContent = money(diff);
    diffEl.className = 'amount ' + (diff === 0 ? 'diff-zero' : 'diff-nonzero');
  }
}

function updateMonthlyClosingSummary() {
  const form = $('#record-form');
  if (form.dataset.entity !== 'closing') return;
  const accountId = $('#field-account_id')?.value || '';
  const monthStr = $('#field-closing_month')?.value || '';
  const adjustmentInput = $('#field-adjustment');
  const adjustmentValue = adjustmentInput.value;
  const adjustment = adjustmentValue.trim() === '' ? 0 : Number(adjustmentValue);
  const adjustmentValid = adjustmentInput.validity.valid && Number.isFinite(adjustment);
  if (!adjustmentValid) {
    adjustmentInput.classList.add('field-invalid');
    $('#field-adjustment-error').textContent = 'Penyesuaian harus berupa angka yang valid.';
  } else {
    clearFieldError('adjustment');
  }

  const notesRequired = adjustmentValid && adjustment !== 0;
  const notesLabel = $('#field-notes-label');
  const notesInput = $('#field-notes');
  notesLabel.textContent = notesRequired ? 'Keterangan *' : 'Keterangan';
  notesInput.placeholder = notesRequired
    ? 'Wajib: jelaskan alasan penyesuaian'
    : 'Opsional: catatan penutupan buku bulan ini';
  notesInput.required = false;
  notesInput.minLength = 0;
  notesInput.setAttribute('aria-required', String(notesRequired));
  if (!notesRequired) clearFieldError('notes');
  else if (notesInput.value.trim().length >= 10) clearFieldError('notes');

  const eligibility = closingEligibility(accountId, monthStr);
  const monthInput = $('#field-closing_month');
  const monthError = $('#field-closing_month-error');
  $('#field-closing_month-info').textContent = monthStr
    ? `Bisa ditutup mulai ${closingMonthEndLabel(monthStr)}`
    : '';
  monthError.textContent = eligibility.valid ? '' : eligibility.message;
  monthInput.classList.toggle('field-invalid', !eligibility.valid && Boolean(monthStr));

  const summary = accountId && monthStr
    ? monthlySummary(accountId, monthStr)
    : { startingBalance: 0, inflows: 0, outflows: 0, endingBalance: 0, closed: false };
  $('#field-summary-starting').textContent = money(summary.startingBalance);
  $('#field-summary-inflows').textContent = money(summary.inflows);
  $('#field-summary-outflows').textContent = money(summary.outflows);
  if (summary.closed) {
    $('#field-summary-ending').textContent = money(summary.endingBalance);
    $('#field-summary-ending').className = 'amount';
  } else {
    const diff = summary.startingBalance + summary.inflows - summary.outflows + (adjustmentValid ? adjustment : 0);
    $('#field-summary-ending').textContent = money(diff);
    $('#field-summary-ending').className = 'amount ' + (diff === 0 ? 'diff-zero' : 'diff-nonzero');
  }
  $('#save-record').disabled = !eligibility.valid || !adjustmentValid;
}

function monthlyClosingMarkup() {
  const closings = state.monthlyClosings.slice().sort((a, b) => new Date(b.closing_month) - new Date(a.closing_month));
  const closedMonths = new Set(closings.map((item) => `${item.account_id}|${item.closing_month.slice(0, 7)}`));
  const rows = state.accounts
    .filter((account) => account.is_active)
    .map((account) => {
      const summary = monthlySummary(account.id, state.closingMonth);
      const isClosed = closedMonths.has(`${account.id}|${state.closingMonth}`);
      return `<tr><td><strong>${escapeHtml(account.name)}</strong><span class="cell-sub">${escapeHtml(account.account_code || '')}</span></td><td class="amount">${money(summary.startingBalance)}</td><td class="amount">${money(summary.inflows)}</td><td class="amount">${money(summary.outflows)}</td><td class="amount ${Number(summary.endingBalance) === 0 ? 'diff-zero' : 'diff-nonzero'}"><strong>${money(summary.endingBalance)}</strong></td><td>${isClosed ? '<span class="badge badge-closed">Tertutup</span>' : '<span class="badge badge-open">Terbuka</span>'}</td></tr>`;
    });
  return `<div class="toolbar"><h2>Tutup buku <span class="cell-sub">${state.closingMonth}</span></h2>${isAdmin() ? '<button class="button button-primary" data-action="new" data-entity="closing">＋ Tutup buku bulan ini</button>' : ''}</div><div class="toolbar-controls"><label for="closing-month-nav">Periode</label><input id="closing-month-nav" type="month" value="${state.closingMonth}"></div><section class="panel"><div class="panel-heading"><div><h3>Ringkasan akun — ${escapeHtml(state.closingMonth)}</h3><p>${rows.length} akun kas aktif</p></div></div><div class="table-wrap"><table><thead><tr><th>Akun kas</th><th>Saldo awal</th><th>Total masuk</th><th>Total keluar</th><th>Saldo akhir</th><th>Status</th></tr></thead><tbody>${rows.length ? rows.join('') : tableEmpty(6, 'Tidak ada akun kas aktif', 'Aktifkan akun kas untuk melihat ringkasan bulanan.')}</tbody></table></div></section><section class="panel"><h3>Riwayat tutup buku</h3><div class="table-wrap"><table><thead><tr><th>Akun</th><th>Bulan</th><th>Saldo akhir</th><th>Diclose oleh</th><th>Tanggal</th></tr></thead><tbody>${closings.length ? closings.map((item) => `<tr><td>${escapeHtml(accountName(item.account_id))}</td><td><span class="cell-sub">${item.closing_month}</span></td><td class="amount">${money(item.ending_balance)}</td><td>${escapeHtml(userName(item.closed_by))}</td><td><span class="cell-sub">${dateLabel(item.closed_at)}</span></td></tr>`).join('') : tableEmpty(5, 'Belum ada rekaman tutup buku', 'Tutup buku untuk mencatat rekaman bulanan.')}</tbody></table></div></section>`;
}

function monthlyClosingForm(item = {}) {
  const activeAccounts = state.accounts.filter((account) => account.is_active);
  const accountOptions = activeAccounts.map((account) => `<option value="${account.id}">${escapeHtml(account.name)}</option>`).join('');
  const monthValue = item.closing_month?.slice(0, 7) || state.closingMonth;
  const existing = item.id ? state.monthlyClosings.find((c) => c.id === item.id) : null;
  const summary = existing ? { endingBalance: Number(existing.ending_balance) } : { endingBalance: 0 };
  return `<label for="field-account_id">Akun kas</label><select id="field-account_id" name="account_id" required><option value="">Pilih akun kas</option>${accountOptions}</select><label for="field-closing_month">Bulan tutup buku</label><input id="field-closing_month" name="closing_month" type="month" value="${monthValue}" required aria-describedby="field-closing_month-info field-closing_month-error"><p id="field-closing_month-info" class="cell-sub" aria-live="polite"></p><p id="field-closing_month-error" class="inline-field-error" aria-live="polite"></p><fieldset class="summary-grid"><legend>Ringkasan otomatis</legend><div class="summary-item"><span class="summary-label">Saldo awal</span><span id="field-summary-starting" class="amount">${money(0)}</span></div><div class="summary-item"><span class="summary-label">Total masuk</span><span id="field-summary-inflows" class="amount">${money(0)}</span></div><div class="summary-item"><span class="summary-label">Total keluar</span><span class="amount" id="field-summary-outflows">${money(0)}</span></div><div class="summary-item"><span class="summary-label">Penyesuaian</span><input id="field-adjustment" name="adjustment" type="number" step="any" value="0" aria-describedby="field-adjustment-error"><p id="field-adjustment-error" class="inline-field-error" aria-live="polite"></p></div><div class="summary-item summary-end"><span class="summary-label">Saldo akhir</span><span id="field-summary-ending" class="amount diff-zero">${money(0)}</span></div></fieldset><label id="field-notes-label" for="field-notes">Keterangan</label><textarea id="field-notes" name="notes" maxlength="240" placeholder="Opsional: catatan penutupan buku bulan ini">${escapeHtml(item.notes || '')}</textarea><p id="field-notes-error" class="inline-field-error" aria-live="polite"></p>`;
}

function openEditor(entity, item = null) {
  if (!isAdmin()) return;
  if (entity === 'transaction' && item) return notify('Transaksi yang sudah dicatat tidak dapat diubah. Gunakan Batalkan untuk koreksi.', 'error');
  if (entity === 'closing' && item) return;
  if (entity === 'request' && !state.accounts.some((account) => account.is_active)) return notify('Tambahkan akun kas aktif sebelum membuat pengajuan.', 'error');
  if (entity === 'transaction' && !state.accounts.some((account) => account.is_active)) return notify('Tambahkan akun kas aktif sebelum mencatat transaksi.', 'error');
  if (entity === 'cash-count' && !state.accounts.some((account) => account.is_active)) return notify('Tambahkan akun kas aktif sebelum mencatat kas opname.', 'error');
  if (entity === 'closing' && !state.accounts.some((account) => account.is_active)) return notify('Tambahkan akun kas aktif sebelum menutup buku.', 'error');
  clearEvidencePreview();
  state.editing = { entity, id: item?.id || null };
  const names = { request: 'pengajuan', transaction: 'transaksi', account: 'akun kas', 'cash-count': 'kas opname', closing: 'tutup buku' };
  $('#dialog-kicker').textContent = item ? 'UBAH DATA' : 'DATA BARU';
  $('#dialog-title').textContent = `${item ? 'Ubah' : 'Tambah'} ${names[entity]}`;
  $('#record-fields').innerHTML = entity === 'request' ? requestForm(item || {}) : entity === 'transaction' ? transactionForm() : entity === 'cash-count' ? cashCountForm() : entity === 'closing' ? monthlyClosingForm(item || {}) : accountForm(item || {});
  $('#record-form').dataset.entity = entity;
  $('#record-dialog').showModal();
  if (entity === 'cash-count') updateCashCountDifference();
  if (entity === 'closing') updateMonthlyClosingSummary();
}

async function insertTransactionWithEvidence(payload, file) {
  const transactionId = crypto.randomUUID();
  const extension = file.name.split('.').pop()?.toLowerCase();
  const storagePath = `${transactionId}/${Date.now()}-${crypto.randomUUID()}.${extension}`;
  let uploadedPath = null;
  try {
    const validation = await validateEvidenceFile(file);
    if (validation.error) throw new Error(validation.error);
    const { error: uploadError } = await supabaseClient.storage
      .from('transaction-evidence')
      .upload(storagePath, file, {
        contentType: validation.type,
        cacheControl: '3600',
        upsert: false
      });
    if (uploadError) {
      const detail = String(uploadError.message || '');
      if (/row-level security|permission denied|policy/i.test(detail)) {
        throw new Error('Bukti gagal diunggah: akses penyimpanan belum aktif. Terapkan migrasi backend/schema.sql di Supabase SQL Editor.');
      }
      if (/bucket.*not found|not found.*bucket/i.test(detail)) {
        throw new Error('Bukti gagal diunggah: bucket transaction-evidence belum dibuat. Terapkan migrasi backend/schema.sql.');
      }
      throw new Error(`Bukti gagal diunggah: ${errorMessage(uploadError)}`);
    }
    uploadedPath = storagePath;

    const result = await supabaseClient.from('petty_cash_transactions').insert({
      ...payload,
      id: transactionId,
      evidence_path: storagePath,
      evidence_name: file.name,
      evidence_type: validation.type,
      evidence_size: file.size
    });
    if (result.error) {
      const { error: cleanupError } = await supabaseClient.storage
        .from('transaction-evidence')
        .remove([storagePath]);
      uploadedPath = null;
      if (cleanupError) {
        throw new Error(`${errorMessage(result.error)} File sementara juga gagal dibersihkan: ${errorMessage(cleanupError)}`);
      }
      return result;
    }
    return result;
  } catch (error) {
    if (uploadedPath) {
      const { error: cleanupError } = await supabaseClient.storage
        .from('transaction-evidence')
        .remove([uploadedPath]);
      if (cleanupError) {
        return { error: new Error(`${errorMessage(error)} File sementara juga gagal dibersihkan: ${errorMessage(cleanupError)}`) };
      }
    }
    return { error };
  }
}

async function saveRecord(event) {
  event.preventDefault();
  const form = event.currentTarget;
  if (!state.editing) return;
  const { entity, id } = state.editing;
  if (entity === 'transaction' && id) {
    notify('Transaksi yang sudah dicatat tidak dapat diubah. Gunakan Batalkan untuk koreksi.', 'error');
    return;
  }
  let evidenceValidation = null;
  let evidenceFile = null;
  if (entity === 'transaction') {
    evidenceFile = $('#field-evidence')?.files?.[0] || selectedEvidenceFile;
    evidenceValidation = await validateEvidenceFile(evidenceFile);
    if (evidenceValidation.error) {
      showFieldError('evidence', evidenceValidation.error);
      return;
    }
  }
  const formData = new FormData(form);
  const values = Object.fromEntries(formData.entries());
  let table;
  let payload;

  if (entity === 'request') {
    table = 'petty_cash_requests';
    payload = { account_id: values.account_id, purpose: values.purpose.trim(), requested_amount: Number(values.requested_amount) };
    if (!id) Object.assign(payload, { requester_id: state.profile.id, status: 'pending' });
  } else if (entity === 'account') {
    table = 'petty_cash_accounts';
    payload = { account_code: values.account_code.trim().toUpperCase(), name: values.name.trim(), min_balance: Number(values.min_balance) };
    if (id) payload.is_active = formData.has('is_active');
    else Object.assign(payload, { initial_balance: 0, created_by: state.profile.id });
  } else if (entity === 'cash-count') {
    table = 'cash_counts';
    const systemBal = accountBalance(values.account_id);
    const physical = Number(values.physical_amount) || 0;
    const difference = physical - systemBal;
    if (difference !== 0 && !values.notes?.trim()) {
      showFieldError('notes', 'Keterangan wajib diisi ketika selisih tidak nol.');
      return;
    }
    payload = {
      account_id: values.account_id,
      system_balance: systemBal,
      physical_amount: physical,
      difference,
      notes: values.notes?.trim() || null,
      counted_at: new Date().toISOString()
    };
    if (!id) payload.created_by = state.profile.id;
  } else if (entity === 'closing') {
    const eligibility = closingEligibility(values.account_id, values.closing_month);
    if (!eligibility.valid) {
      updateMonthlyClosingSummary();
      showFieldError('closing_month', eligibility.message);
      return;
    }
    const adjustmentInput = $('#field-adjustment');
    const adjustment = values.adjustment?.trim() === '' ? 0 : Number(values.adjustment);
    if (!adjustmentInput.validity.valid || !Number.isFinite(adjustment)) {
      showFieldError('adjustment', 'Penyesuaian harus berupa angka yang valid.');
      return;
    }
    const notes = values.notes?.trim() || '';
    if (adjustment !== 0 && notes.length < 10) {
      showFieldError('notes', 'Keterangan wajib diisi karena ada penyesuaian (minimal 10 karakter).');
      return;
    }
    table = 'monthly_closings';
    const summary = monthlySummary(values.account_id, values.closing_month);
    const endingBalance = summary.startingBalance + summary.inflows - summary.outflows + adjustment;
    payload = {
      account_id: values.account_id,
      closing_month: values.closing_month + '-01',
      starting_balance: summary.startingBalance,
      total_inflows: summary.inflows,
      total_outflows: summary.outflows,
      adjustment,
      ending_balance: endingBalance,
      closed_by: state.profile.id,
      notes: notes || null
    };
  } else {
    table = 'petty_cash_transactions';
    payload = {
      account_id: values.account_id,
      category_id: values.category_id || null,
      request_id: null,
      transaction_type: 'OUT',
      transaction_date: values.transaction_date,
      description: values.description.trim(),
      amount: Number(values.amount)
    };
    if (!id) payload.created_by = state.profile.id;
  }

  const button = $('#save-record');
  button.disabled = true;
  button.textContent = 'Menyimpan...';
  let result;
  if (entity === 'closing') {
    try {
      result = await supabaseClient.from(table).insert(payload);
    } catch (error) {
      button.textContent = 'Simpan';
      button.disabled = !closingEligibility(values.account_id, values.closing_month).valid;
      showFieldError('closing_month', errorMessage(error));
      return;
    }
  } else {
    result = entity === 'transaction'
      ? await insertTransactionWithEvidence(payload, evidenceFile)
      : id
        ? await supabaseClient.from(table).update(payload).eq('id', id)
        : await supabaseClient.from(table).insert(payload);
  }
  button.disabled = entity === 'closing' ? !closingEligibility(values.account_id, values.closing_month).valid : false;
  button.textContent = 'Simpan';
  if (result.error) {
    const displayedError = errorMessage(result.error);
    const isInsufficientBalance = entity === 'transaction' && /saldo akun tidak mencukupi/i.test(displayedError);
    if (isInsufficientBalance) {
      $('#record-dialog').close();
      window.setTimeout(() => notify(balanceErrorMessage(displayedError), 'error'), 220);
      return;
    }
    if (entity === 'closing') {
      const lowerError = displayedError.toLowerCase();
      if (/sudah ditutup|duplicate key|unique constraint/.test(lowerError)) {
        showFieldError('closing_month', 'Buku bulan ini untuk akun tersebut sudah ditutup');
      } else if (/keterangan|notes/.test(lowerError)) {
        showFieldError('notes', 'Keterangan wajib diisi karena ada penyesuaian (minimal 10 karakter).');
      } else if (/akhir bulan/.test(lowerError)) {
        updateMonthlyClosingSummary();
        showFieldError('closing_month', closingEligibility(values.account_id, values.closing_month).message || displayedError);
      } else if (/bulan sebelumnya|harus ditutup|urutan/.test(lowerError)) {
        updateMonthlyClosingSummary();
        showFieldError('closing_month', closingEligibility(values.account_id, values.closing_month).message || displayedError);
      } else {
        showFieldError('closing_month', displayedError);
      }
      return;
    }
    if (entity === 'transaction') {
      if (/bukti|file|format|ukuran/i.test(displayedError)) showFieldError('evidence', displayedError);
      else showFieldError('amount', displayedError);
    }
    notify(displayedError, 'error');
    return;
  }
  $('#record-dialog').close();
  state.editing = null;
  notify(id ? 'Perubahan berhasil disimpan.' : 'Data berhasil ditambahkan.');
  await refreshData();
}

async function deleteRecord(entity, id) {
  const config = {
    request: { table: 'petty_cash_requests', label: 'pengajuan' },
    account: { table: 'petty_cash_accounts', label: 'akun kas' }
  }[entity];
  if (!config || !window.confirm(`Hapus ${config.label} ini? Tindakan ini tidak dapat dibatalkan.`)) return;
  const { error } = await supabaseClient.from(config.table).delete().eq('id', id);
  if (error) return notify(errorMessage(error), 'error');
  notify(`${config.label[0].toUpperCase()}${config.label.slice(1)} berhasil dihapus.`);
  await refreshData();
}

async function reviewRequest(id, decision) {
  const reason = decision === 'rejected' ? window.prompt('Masukkan alasan penolakan:') : null;
  if (decision === 'rejected' && !reason?.trim()) {
    if (reason !== null) notify('Alasan penolakan wajib diisi.', 'error');
    return;
  }
  const { error } = await supabaseClient.rpc('review_petty_cash_request', {
    p_request_id: id,
    p_decision: decision,
    p_rejection_reason: reason?.trim() || null
  });
  if (error) return notify(errorMessage(error), 'error');
  notify(decision === 'approved' ? 'Pengajuan disetujui.' : 'Pengajuan ditolak.');
  await refreshData();
}

$('#login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const formData = new FormData(event.currentTarget);
  const button = $('.login-submit', event.currentTarget);
  button.disabled = true;
  $('#login-error').textContent = '';
  const { data, error } = await supabaseClient.auth.signInWithPassword({ email: formData.get('email'), password: formData.get('password') });
  button.disabled = false;
  if (error) return $('#login-error').textContent = errorMessage(error);
  showLoading(true);
  try {
    await loadProfile(data.session);
  } catch (profileError) {
    showLogin(errorMessage(profileError));
  }
});

$('#logout-button').addEventListener('click', async () => {
  const { error } = await supabaseClient.auth.signOut();
  if (error) return notify(errorMessage(error), 'error');
  state.session = null;
  state.profile = null;
  state.accounts = [];
  state.requests = [];
  state.transactions = [];
  state.users = [];
  showLogin();
});

$('#main-nav').addEventListener('click', (event) => {
  const button = event.target.closest('[data-view]');
  if (button) setView(button.dataset.view);
});

$('#content').addEventListener('click', async (event) => {
  const evidenceButton = event.target.closest('[data-evidence-id]');
  if (evidenceButton) {
    event.stopPropagation();
    const transaction = state.transactions.find((item) => item.id === evidenceButton.dataset.evidenceId);
    if (transaction?.evidence_path) await openEvidencePreview(transaction);
    return;
  }
  const actionButton = event.target.closest('[data-action]');
  if (actionButton) {
    event.stopPropagation();
  }
  const detailRow = event.target.closest('[data-detail-transaction-id]');
  if (detailRow && !actionButton) {
    await openTransactionDetail(detailRow.dataset.detailTransactionId);
    return;
  }
  const viewButton = event.target.closest('[data-view]');
  if (viewButton) return setView(viewButton.dataset.view);
  const accountTab = event.target.closest('[data-account-tab]');
  if (accountTab) {
    state.accountTab = accountTab.dataset.accountTab;
    renderView();
    return;
  }
  const reportTab = event.target.closest('[data-report-tab]');
  if (reportTab) {
    state.reportTab = reportTab.dataset.reportTab;
    if ((state.reportTab === 'buku-kas' || state.reportTab === 'rekap') && !state.reportData?.loaded) {
      await loadReportData();
    } else {
      renderView();
    }
    if (state.reportTab === 'export') await loadExportPreview();
    return;
  }
  const modeBtn = event.target.closest('[data-bukukas-mode]');
  if (modeBtn) {
    state.bukuKasMode = modeBtn.dataset.bukukasMode;
    renderView();
    return;
  }
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const { action, entity, id } = button.dataset;
  if (action === 'new') return openEditor(entity);
  if (action === 'edit') {
    const source = { request: state.requests, account: state.accounts }[entity];
    if (source) return openEditor(entity, source.find((item) => item.id === id));
    if (entity === 'transaction') notify('Transaksi yang sudah dicatat tidak dapat diubah. Gunakan Batalkan untuk koreksi.', 'error');
    return;
  }
  if (action === 'delete') return deleteRecord(entity, id);
  if (action === 'approve') return reviewRequest(id, 'approved');
  if (action === 'reject') return reviewRequest(id, 'rejected');
  if (action === 'add-category') return addCategory();
  if (action === 'toggle-category') return toggleCategory(id, button.dataset.active === 'true');
  if (action === 'void') return voidTransaction(id);
  if (action === 'load-bukukas') return loadReportData();
  if (action === 'export-excel') return exportExcel();
  if (action === 'export-pdf') return exportPDF();
});

async function addCategory() {
  if (!isAdmin()) return;
  const name = window.prompt('Nama kategori pengeluaran:');
  if (!name?.trim()) return;
  try {
    const { error } = await supabaseClient.from('expense_categories').insert({
      name: name.trim(),
      coa_code: null,
      is_active: true
    });
    if (error) throw error;
    notify('Kategori pengeluaran berhasil ditambahkan.');
    await refreshData();
  } catch (categoryError) {
    notify(errorMessage(categoryError), 'error');
  }
}

async function toggleCategory(id, wasActive) {
  if (!isAdmin()) return;
  try {
    const { error } = await supabaseClient.from('expense_categories').update({ is_active: !wasActive }).eq('id', id);
    if (error) throw error;
    notify(wasActive ? 'Kategori dinonaktifkan.' : 'Kategori diaktifkan.');
    await refreshData();
  } catch (categoryError) {
    notify(errorMessage(categoryError), 'error');
  }
}

async function voidTransaction(id) {
  if (!isAdmin()) return;
  const reason = window.prompt('Masukkan alasan pembatalan (minimal 10 karakter):');
  if (reason !== null && (!reason.trim() || reason.trim().length < 10)) {
    notify('Alasan pembatalan wajib diisi minimal 10 karakter.', 'error');
    return;
  }
  if (!reason) return;
  try {
    const { error } = await supabaseClient.rpc('void_petty_cash_transaction', {
      p_transaction_id: id,
      p_reason: reason.trim()
    });
    if (error) throw error;
    notify('Transaksi berhasil dibatalkan.');
    await refreshData();
  } catch (voidError) {
    notify(errorMessage(voidError), 'error');
  }
}

document.addEventListener('input', (event) => {
  if (event.target.matches('[data-search]')) {
    state.search = event.target.value;
    const position = event.target.selectionStart;
    renderView();
    const search = $('[data-search]');
    search.focus();
    search.setSelectionRange(position, position);
  if (event.target.matches('#field-amount')) clearFieldError('amount');
  }
  if (event.target.matches('#report-month')) {
    state.reportMonth = event.target.value;
    renderView();
  }
  if (event.target.matches('#field-physical-amount') && $('#record-form').dataset.entity === 'cash-count') {
    updateCashCountDifference();
  }
  if (event.target.matches('#field-notes')) {
    const isClosing = $('#record-form')?.dataset.entity === 'closing';
    const adjustment = Number($('#field-adjustment')?.value || 0);
    if (!isClosing || adjustment === 0 || event.target.value.trim().length >= 10) clearFieldError('notes');
  }
  if ($('#record-form') && $('#record-form').dataset.entity === 'closing' && event.target.matches('#field-adjustment')) {
    updateMonthlyClosingSummary();
  }
});

document.addEventListener('change', async (event) => {
  if (event.target.matches('#field-evidence')) {
    await selectEvidenceFile(event.target);
  }
  if (event.target.matches('[data-filter]')) {
    state.filter = event.target.value;
    renderView();
  }
  if (event.target.matches('[data-show-void]')) {
    state.showVoided = event.target.checked;
    renderView();
  }
  if (event.target.matches('#field-account_id') && $('#record-form').dataset.entity === 'cash-count') {
    updateCashCountDifference();
  }
  if (event.target.matches('#field-account_id') && $('#record-form').dataset.entity === 'closing') {
    updateMonthlyClosingSummary();
  }
  if (event.target.matches('#field-closing_month') && $('#record-form').dataset.entity === 'closing') {
    state.closingMonth = event.target.value;
    updateMonthlyClosingSummary();
  }
  if (event.target.matches('#closing-month-nav')) {
    state.closingMonth = event.target.value;
    renderView();
  }
  const isExportIncludeVoided = event.target.matches('#export-include-voided');
  const isReportFilter = event.target.matches('#report-start-date, #report-end-date, #report-account, #report-creator, #report-category, #export-start-date, #export-end-date, #export-account');
  if (isExportIncludeVoided || isReportFilter) {
    if (isExportIncludeVoided) {
      state.exportIncludeVoided = event.target.checked;
    } else {
      state.reportFilters.startDate = ($('#report-start-date') || $('#export-start-date'))?.value || '';
      state.reportFilters.endDate = ($('#report-end-date') || $('#export-end-date'))?.value || '';
      state.reportFilters.accountId = ($('#report-account') || $('#export-account'))?.value || '';
      state.reportFilters.creatorId = $('#report-creator')?.value || '';
      state.reportFilters.categoryId = $('#report-category')?.value || '';
    }
    if (!validateExportDateRange()) {
      return;
    }
    state.reportData = null;
    clearTimeout(reportFilterDebounceTimer);
    reportFilterDebounceTimer = setTimeout(async () => {
      if (state.view === 'reports' && (state.reportTab === 'buku-kas' || state.reportTab === 'rekap')) {
        await loadReportData();
      } else if (state.view === 'reports' && state.reportTab === 'export') {
        await loadExportPreview();
      } else if (state.view === 'reports') {
        renderView();
      }
    }, 300);
  }
});

$('#record-form').addEventListener('submit', saveRecord);
$('#record-dialog').addEventListener('click', (event) => {
  if (event.target.closest('[data-evidence-remove]')) {
    clearEvidencePreview();
    const input = $('#field-evidence');
    if (input) input.value = '';
    $('#evidence-file-preview')?.replaceChildren();
    clearFieldError('evidence');
    return;
  }
  if (event.target.matches('[data-close-dialog]')) $('#record-dialog').close();
});
$('#toast').addEventListener('click', (event) => {
  if (event.target.closest('.toast-close')) $('#toast').classList.remove('show');
});
$('#record-dialog').addEventListener('close', () => {
  state.editing = null;
  clearEvidencePreview();
});
$('#evidence-dialog').addEventListener('click', (event) => {
  if (event.target === event.currentTarget || event.target.closest('[data-evidence-close]')) {
    event.currentTarget.close();
    return;
  }
  if (event.target.matches('.evidence-large-image')) {
    event.target.classList.toggle('zoomed');
  }
});
$('#evidence-dialog').addEventListener('cancel', (event) => {
  event.preventDefault();
  event.currentTarget.close();
});
$('#transaction-detail-dialog').addEventListener('click', (event) => {
  if (event.target === event.currentTarget || event.target.closest('[data-detail-close]')) {
    event.currentTarget.close();
  }
});
$('#transaction-detail-dialog').addEventListener('cancel', (event) => {
  event.preventDefault();
  event.currentTarget.close();
});
document.addEventListener('keydown', (event) => {
  const dialog = $('#evidence-dialog');
  if (event.key === 'Escape' && dialog.open) {
    event.preventDefault();
    dialog.close();
    return;
  }
  const detailDialog = $('#transaction-detail-dialog');
  if (event.key === 'Escape' && detailDialog.open) {
    event.preventDefault();
    detailDialog.close();
    return;
  }
  const detailRow = event.target.closest('[data-detail-transaction-id]');
  if (detailRow && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault();
    openTransactionDetail(detailRow.dataset.detailTransactionId);
  }
});

async function initialize() {
  showLoading(true);
  const { data, error } = await supabaseClient.auth.getSession();
  if (error) {
    showLogin(errorMessage(error));
    return;
  }
  if (!data.session) {
    showLogin();
    return;
  }
  try {
    await loadProfile(data.session);
  } catch (profileError) {
    showLogin(errorMessage(profileError));
  }
}

supabaseClient.auth.onAuthStateChange((event, session) => {
  if (event === 'SIGNED_OUT' && !session) showLogin();
});

initialize();