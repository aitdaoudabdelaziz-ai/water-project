// واجهة API محلية داخل الهاتف: نفس المسارات التي يقدمها الخادم، ونفس منطق الحساب (server/*.js)
// API locale : mêmes routes que server/routes.js, exécutées dans l'application avec la même logique métier.
import F from '../../server/finance.js';
import R from '../../server/reports.js';
import IMP from '../../server/importer.js';
import * as dbm from './db-mobile.js';
import * as V from './vault.js';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { scrypt } from 'scrypt-js';
import { Database } from './sqlite-adapter.js';

const db = () => dbm.get();
const MAX = 15 * 1024 * 1024;
class HttpError extends Error { constructor(status, body) { super(body.error); this.status = status; this.body = body; } }
const fail = (code, status = 400, extra = {}) => { throw new HttpError(status, { error: code, ...extra }); };
const pid = (v) => { const n = Number(v); if (!Number.isInteger(n) || n <= 0) fail('invalid_id'); return n; };
const now = () => { const t = F.todayMorocco(); return { y: Number(t.slice(0, 4)), m: Number(t.slice(5, 7)) }; };

// ---------- persistence ----------
let saveTimer = null;
export function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { if (dbm.isOpen() && V.unlocked()) V.saveDb(db().export()); }, 250);
}
export async function flush() {
  clearTimeout(saveTimer);
  if (dbm.isOpen() && V.unlocked()) await V.saveDb(db().export());
  await V.flushed();
}

// ---------- auto snapshots (encrypted database copies on the phone) ----------
const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
async function snapshots() {
  const files = (await V.list('rf/backups')).filter((f) => f.name.endsWith('.bin'));
  return files.map((f) => ({ name: f.name, size: f.size || 0, date: new Date(Number(f.mtime) || Date.now()).toISOString() })).sort((a, b) => b.name.localeCompare(a.name));
}
async function snapshot(reason) {
  const name = `rf-${stamp()}-${reason}.bin`;
  await V.writeBytes('rf/backups/' + name, await V.seal(V.dek(), db().export()));
  const keep = Number(F.getSettings().backup_keep || 30);
  for (const f of (await snapshots()).slice(keep)) await V.remove('rf/backups/' + f.name);
  return name;
}
export async function autoSnapshot() {
  try {
    if (F.getSettings().backup_auto !== '1') return;
    const last = (await snapshots()).find((s) => s.name.includes('-auto'));
    if (!last || Date.now() - new Date(last.date).getTime() > 24 * 3600 * 1000) await snapshot('auto');
  } catch (e) { console.warn('snapshot', e); }
}

// ---------- open / unlock ----------
let failures = 0, blockedUntil = 0;
async function openDatabase() {
  const bytes = await V.loadDb();
  dbm.openBytes(bytes);
  if (!bytes) scheduleSave();
  autoSnapshot();
}
export async function resumeSession() {
  if (V.unlocked() || !V.resume()) return V.unlocked() && dbm.isOpen();
  try { await openDatabase(); return true; } catch { V.lock(); return false; }
}

// ---------- server-compatible encrypted backup (RFBK1: scrypt + AES-256-GCM over a zip) ----------
const MAGIC = strToU8('RFBK1');
const scryptKey = (pass, salt) => scrypt(strToU8(pass), salt, 16384, 8, 1, 32);
async function exportFull(password) {
  const files = {
    'rachid-finance.sqlite': db().export(),
    'secret.key': strToU8(V.b64.from(V.dek())),
    'manifest.json': strToU8(JSON.stringify({ app: 'RACHID FINANCE', source: 'android', version: 1, created: new Date().toISOString() })),
  };
  for (const d of db().prepare('SELECT stored_name FROM documents').all()) {
    const b = await V.readBytes('rf/documents/' + d.stored_name);
    if (b) files['documents/' + d.stored_name] = b;
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const sealed = await V.seal(await scryptKey(password, salt), zipSync(files, { level: 1 }));
  const out = new Uint8Array(5 + 16 + sealed.length);
  out.set(MAGIC); out.set(salt, 5); out.set(sealed, 21);
  return out;
}
async function restoreFull(buf, password) {
  if (buf.length < 50 || strFromU8(buf.subarray(0, 5)) !== 'RFBK1') fail('invalid_backup_file');
  let files;
  try { files = unzipSync(await V.open(await scryptKey(String(password || ''), buf.subarray(5, 21)), buf.subarray(21))); } catch { fail('wrong_backup_password'); }
  const dbBytes = files['rachid-finance.sqlite'], key = files['secret.key'];
  if (!dbBytes || !key) fail('invalid_backup_file');
  // validate before replacing anything
  try { const t = new Database(dbm.SQL_ENGINE(), dbBytes); t.prepare('SELECT COUNT(*) FROM transactions').get(); t.prepare('SELECT COUNT(*) FROM users').get(); t.close(); } catch { fail('invalid_backup_file'); }
  if (dbm.isOpen()) { await snapshot('before-restore'); }
  const dataKey = V.b64.to(strFromU8(key).trim());
  for (const [name, data] of Object.entries(files)) {
    if (name.startsWith('documents/') && /^[a-f0-9-]+\.bin$/.test(name.slice(10))) await V.writeBytes('rf/documents/' + name.slice(10), data);
  }
  const username = ((await V.keysFile()) || {}).username || 'rachid';
  await V.create(String(password), username, dataKey); // the backup password becomes the app password
  const d = dbm.openBytes(dbBytes);
  // bank numbers encrypted by a server: decrypt them with the backup key (the phone database is encrypted as a whole)
  for (const a of d.prepare("SELECT id, account_number_enc v FROM bank_accounts WHERE account_number_enc IS NOT NULL AND account_number_enc NOT LIKE 'plain:%'").all()) {
    let plain = '';
    try { plain = new TextDecoder().decode(await V.open(dataKey, V.b64.to(a.v))); } catch { /* unreadable */ }
    d.prepare('UPDATE bank_accounts SET account_number_enc = ? WHERE id = ?').run(plain ? 'plain:' + plain : null, a.id);
  }
  await flush();
  V.lock(); dbm.close();
}

// ---------- helpers ----------
const fileOf = async (f) => ({ originalname: f.name || 'file', mimetype: f.type || guessMime(f.name), size: f.size, buffer: Buffer.from(new Uint8Array(await f.arrayBuffer())) });
function guessMime(n = '') {
  const e = n.toLowerCase().split('.').pop();
  return { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', csv: 'text/csv', txt: 'text/plain',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', doc: 'application/msword', xls: 'application/vnd.ms-excel' }[e] || 'application/octet-stream';
}
const ALLOWED = /^(application\/pdf|image\/(png|jpe?g|webp|gif|heic|heif)|application\/(msword|vnd\.openxmlformats-officedocument\.[a-z.]+|vnd\.ms-excel)|text\/csv|text\/plain)$/;
const fileResp = (data, type, name, inline = false) => ({ blob: new Blob([data], { type }), headers: {
  'content-type': type, 'content-disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(name)}` } });

// ---------- routes ----------
const routes = [];
const on = (m, re, fn, open = false) => routes.push({ m, re: new RegExp('^' + re + '$'), fn, open });

on('GET', '/auth/status', async () => {
  const s = dbm.isOpen() ? F.getSettings() : {};
  const k = await V.keysFile();
  return { setup_required: !k, authenticated: V.unlocked() && dbm.isOpen(), username: k ? k.username : null, language: s.language || 'ar', trade_name: s.trade_name || 'RACHID FINANCE', mobile: true };
}, true);
on('POST', '/auth/setup', async ({ body }) => {
  if (await V.exists()) fail('already_setup', 409);
  if (typeof body.password !== 'string' || body.password.length < 8) fail('password_too_short');
  const username = F.str(body.username, 50) || 'rachid';
  await V.create(body.password, username);
  dbm.openBytes(null);
  db().prepare("INSERT INTO users (username, password_hash) VALUES (?, 'device-vault')").run(username);
  if (body.owner_name || body.company_name) F.saveSettings({ owner_name: body.owner_name, company_name: body.company_name });
  await flush();
  return { ok: true };
}, true);
on('POST', '/auth/login', async ({ body }) => {
  if (Date.now() < blockedUntil) fail('too_many_attempts', 429, { wait: Math.ceil((blockedUntil - Date.now()) / 1000) });
  if (!(await V.unlock(String(body.password || '')))) {
    if (++failures >= 5) { failures = 0; blockedUntil = Date.now() + 5 * 60000; }
    fail('invalid_credentials', 401);
  }
  failures = 0;
  await openDatabase();
  return { ok: true };
}, true);
on('POST', '/auth/logout', async () => { await flush(); V.lock(); dbm.close(); return { ok: true }; }, true);
on('POST', '/auth/password', async ({ body }) => {
  const k = await V.keysFile();
  const current = V.dek();
  if (!(await V.unlock(String(body.current || '')))) { fail('wrong_current_password'); }
  if (typeof body.password !== 'string' || body.password.length < 8) fail('password_too_short');
  const username = F.str(body.username, 50) || k.username;
  await V.create(body.password, username, current);
  db().prepare('UPDATE users SET username = ?, password_changed_at = datetime(\'now\')').run(username);
  return { ok: true };
});
on('GET', '/auth/sessions', () => [{ current: 1, user_agent: 'هذا الهاتف · Ce téléphone', created_at: F.todayMorocco(), expires_at: '' }]);
on('POST', '/auth/logout-others', () => ({ ok: true }));

on('GET', '/settings', async () => ({ ...F.getSettings(), username: (await V.keysFile()).username }));
on('PUT', '/settings', ({ body }) => F.saveSettings(body));
on('GET', '/categories', () => F.listCategories());
on('POST', '/categories', ({ body }) => F.createCategory(body));
on('PUT', '/categories/(\\d+)', ({ p, body }) => F.updateCategory(pid(p[1]), body));
on('DELETE', '/categories/(\\d+)', ({ p }) => F.deleteCategory(pid(p[1])));

on('GET', '/years', () => ({ years: F.years(), today: F.todayMorocco() }));
on('GET', '/dashboard', ({ q }) => { const n = now(); return F.dashboard(q.year || n.y, q.month || n.m); });
on('GET', '/bilan/monthly', ({ q }) => { const n = now(); return F.monthly(q.scope, q.year || n.y, q.month || n.m); });
on('GET', '/bilan/annual', ({ q }) => F.annual(q.scope, q.year || now().y));

on('GET', '/transactions', ({ q }) => F.listTransactions(q));
on('GET', '/transactions/(\\d+)', ({ p }) => {
  const t = F.getTransaction(pid(p[1]));
  t.documents = db().prepare('SELECT id, original_name, mime, size, doc_type, date FROM documents WHERE transaction_id = ?').all(t.id);
  return t;
});
on('POST', '/transactions', ({ body }) => F.createTransaction(body));
on('PUT', '/transactions/(\\d+)', ({ p, body }) => F.updateTransaction(pid(p[1]), body));
on('DELETE', '/transactions/(\\d+)', ({ p }) => F.deleteTransaction(pid(p[1])));

on('GET', '/tva', ({ q }) => {
  const [from, to] = q.from && q.to ? [q.from, q.to] : F.yearRange(q.year || F.todayMorocco().slice(0, 4));
  if (!F.isDate(from) || !F.isDate(to)) fail('invalid_period');
  return { from, to, ...F.tvaSummary(from, to) };
});
on('GET', '/invoices', ({ q }) => F.listInvoices(q));
on('GET', '/invoices/(\\d+)', ({ p }) => F.getInvoice(pid(p[1])));
on('POST', '/invoices', ({ body }) => F.saveInvoice(body));
on('PUT', '/invoices/(\\d+)', ({ p, body }) => F.saveInvoice(body, pid(p[1])));
on('DELETE', '/invoices/(\\d+)', ({ p }) => F.deleteInvoice(pid(p[1])));
on('POST', '/invoices/(\\d+)/pay', ({ p, body }) => F.payInvoice(pid(p[1]), body));

on('GET', '/bank-accounts', () => F.listBankAccounts());
on('GET', '/bank-accounts/(\\d+)', ({ p, q }) => F.ledger(pid(p[1]), q.from || null, q.to || null));
on('POST', '/bank-accounts', ({ body }) => F.saveBankAccount(body));
on('PUT', '/bank-accounts/(\\d+)', ({ p, body }) => F.saveBankAccount(body, pid(p[1])));
on('DELETE', '/bank-accounts/(\\d+)', ({ p }) => F.deleteBankAccount(pid(p[1])));
on('POST', '/bank-accounts/(\\d+)/movements', ({ p, body }) => F.addMovement(pid(p[1]), body));
on('DELETE', '/bank-movements/(\\d+)', ({ p }) => F.deleteMovement(pid(p[1])));
on('POST', '/bank-transfer', ({ body }) => F.transfer(body));
on('POST', '/bank-accounts/(\\d+)/import/preview', async ({ p, form }) => {
  const f = form && form.get('file');
  if (!f || typeof f === 'string') fail('file_required');
  const table = await IMP.readFile(await fileOf(f));
  let mapping = null;
  try { mapping = form.get('mapping') ? JSON.parse(form.get('mapping')) : null; } catch { mapping = null; }
  return IMP.buildPreview(pid(p[1]), table, mapping);
});
on('POST', '/bank-accounts/(\\d+)/import/commit', ({ p, body }) => IMP.commit(pid(p[1]), body.decisions));

on('GET', '/documents', ({ q }) => {
  const w = [], a = {};
  if (q.doc_type) { w.push('d.doc_type = @dt'); a.dt = q.doc_type; }
  if (q.from) { w.push('COALESCE(d.date, substr(d.created_at,1,10)) >= @f'); a.f = q.from; }
  if (q.to) { w.push('COALESCE(d.date, substr(d.created_at,1,10)) <= @t'); a.t = q.to; }
  if (q.scope) { w.push('t.scope = @sc'); a.sc = q.scope; }
  if (q.q) { w.push('(d.original_name LIKE @q OR d.description LIKE @q OR t.ref LIKE @q OR t.invoice_number LIKE @q OR i.number LIKE @q OR t.party LIKE @q OR i.party LIKE @q)'); a.q = `%${F.str(q.q, 100)}%`; }
  return db().prepare(`SELECT d.*, t.ref tx_ref, t.scope tx_scope, t.kind tx_kind, t.invoice_number tx_invoice_number, i.number invoice_number, i.direction invoice_direction, b.name bank_name
    FROM documents d LEFT JOIN transactions t ON t.id = d.transaction_id LEFT JOIN invoices i ON i.id = d.invoice_id
    LEFT JOIN bank_accounts b ON b.id = d.bank_account_id ${w.length ? 'WHERE ' + w.join(' AND ') : ''}
    ORDER BY COALESCE(d.date, d.created_at) DESC, d.id DESC LIMIT 2000`).all(a);
});
on('POST', '/documents', async ({ form }) => {
  const files = form ? form.getAll('files').filter((f) => typeof f !== 'string') : [];
  if (!files.length) fail('file_required');
  const g = (k) => form.get(k);
  const txId = F.optId(g('transaction_id')), invId = F.optId(g('invoice_id')), bankId = F.optId(g('bank_account_id'));
  if (txId) F.getTransaction(txId);
  if (invId) F.getInvoice(invId);
  const docType = ['invoice', 'receipt', 'bank', 'admin', 'other'].includes(g('doc_type')) ? g('doc_type') : 'other';
  const date = F.isDate(g('date')) ? g('date') : F.todayMorocco();
  const out = [];
  for (const f of files) {
    const mime = f.type || guessMime(f.name);
    if (!ALLOWED.test(mime)) fail('file_type_not_allowed');
    if (f.size > MAX) fail('file_too_large');
    const stored = `${crypto.randomUUID()}.bin`;
    await V.writeBytes('rf/documents/' + stored, await V.seal(V.dek(), new Uint8Array(await f.arrayBuffer())));
    const r = db().prepare(`INSERT INTO documents (original_name, mime, size, stored_name, doc_type, transaction_id, invoice_id, bank_account_id, date, description)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).run(String(f.name || 'document').slice(0, 200), mime, f.size, stored, docType, txId, invId, bankId, date, F.str(g('description'), 300));
    out.push(db().prepare('SELECT * FROM documents WHERE id = ?').get(r.lastInsertRowid));
  }
  return out;
});
on('GET', '/documents/(\\d+)/file', async ({ p, q }) => {
  const d = db().prepare('SELECT * FROM documents WHERE id = ?').get(pid(p[1]));
  if (!d) fail('not_found', 404);
  const raw = await V.readBytes('rf/documents/' + d.stored_name);
  if (!raw) fail('not_found', 404);
  return fileResp(await V.open(V.dek(), raw), d.mime, d.original_name, !q.download);
});
on('PUT', '/documents/(\\d+)', ({ p, body }) => {
  const d = db().prepare('SELECT * FROM documents WHERE id = ?').get(pid(p[1]));
  if (!d) fail('not_found', 404);
  db().prepare('UPDATE documents SET description = ?, doc_type = ?, date = ? WHERE id = ?').run(F.str(body.description ?? d.description, 300),
    ['invoice', 'receipt', 'bank', 'admin', 'other'].includes(body.doc_type) ? body.doc_type : d.doc_type, F.isDate(body.date) ? body.date : d.date, d.id);
  return { ok: true };
});
on('DELETE', '/documents/(\\d+)', async ({ p }) => {
  const d = db().prepare('SELECT * FROM documents WHERE id = ?').get(pid(p[1]));
  if (!d) fail('not_found', 404);
  await V.remove('rf/documents/' + d.stored_name);
  db().prepare('DELETE FROM documents WHERE id = ?').run(d.id);
  return { ok: true };
});

on('GET', '/reports/([a-z-]+)', async ({ p, q }) => {
  const r = R.build(p[1], q);
  const fname = `rachid-finance-${p[1]}-${r.from}_${r.to}`;
  if (q.format === 'xlsx') return fileResp(await R.toXlsx(r), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', fname + '.xlsx');
  if (q.format === 'csv') return fileResp(R.toCsv(r), 'text/csv;charset=utf-8', fname + '.csv');
  return r;
});
on('GET', '/export/all.xlsx', async () => fileResp(await R.exportAllXlsx(), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', `rachid-finance-data-${F.todayMorocco()}.xlsx`));
on('POST', '/import/transactions', async ({ form }) => {
  const f = form && form.get('file');
  if (!f || typeof f === 'string') fail('file_required');
  const table = await IMP.readFile(await fileOf(f));
  const head = (table[0] || []).map((x) => String(x).trim().toLowerCase());
  const col = (k) => head.indexOf(k);
  for (const k of ['scope', 'kind', 'date', 'amount']) if (col(k) < 0) fail('missing_column', 400, { column: k });
  const cats = F.listCategories();
  const result = { imported: 0, errors: [] };
  db().transaction(() => {
    table.slice(1).forEach((r, i) => {
      try {
        const g = (k) => (col(k) >= 0 ? r[col(k)] : '');
        const scope = String(g('scope')).trim(), kind = String(g('kind')).trim();
        const cat = cats.find((c) => c.scope === scope && c.kind === kind && (c.name_ar === String(g('category_ar')).trim() || (c.name_fr && c.name_fr === String(g('category_fr')).trim())));
        F.createTransaction({ scope, kind, date: IMP.parseDate(g('date')), amount: Math.abs(IMP.parseAmount(g('amount')) || 0),
          category_id: cat ? cat.id : null, party: g('party'), description: g('description'),
          payment_method: F.METHODS.includes(String(g('payment_method'))) ? String(g('payment_method')) : 'cash',
          invoice_number: g('invoice_number'), notes: g('notes') }, { allowDuplicate: true });
        result.imported++;
      } catch (e) { result.errors.push({ line: i + 2, error: e.code || e.message }); }
    });
  })();
  return result;
});

on('GET', '/backups', () => snapshots());
on('POST', '/backups/snapshot', async () => ({ name: await snapshot('manual') }));
on('POST', '/backups/export', async ({ body }) => {
  const cur = V.dek();
  const ok = await V.unlock(String(body.password || ''));
  if (!ok) { fail('wrong_current_password'); }
  if (V.dek().join() !== cur.join()) fail('wrong_current_password');
  return fileResp(await exportFull(String(body.password)), 'application/octet-stream', `rachid-finance-backup-${F.todayMorocco()}.rfbackup`);
});
on('POST', '/backups/restore', async ({ form }) => {
  const f = form && form.get('file');
  if (!f || typeof f === 'string') fail('file_required');
  await restoreFull(new Uint8Array(await f.arrayBuffer()), form.get('password'));
  return { ok: true, relogin: true };
}, true);

const MUTATING = new Set(['POST', 'PUT', 'DELETE']);
/** handle one API call → { status, json } or { status, blob, headers } */
export async function handle(method, url, body) {
  const u = new URL(url, 'https://local');
  const path = u.pathname.replace(/^\/api/, '');
  const q = Object.fromEntries(u.searchParams);
  const r = routes.find((x) => x.m === method && x.re.test(path));
  if (!r) return { status: 404, json: { error: 'not_found' } };
  if (!r.open && !(V.unlocked() && dbm.isOpen())) return { status: 401, json: { error: 'unauthorized' } };
  const form = typeof FormData !== 'undefined' && body instanceof FormData ? body : null;
  let json = {};
  if (!form && typeof body === 'string' && body) { try { json = JSON.parse(body); } catch { return { status: 400, json: { error: 'invalid_json' } }; } }
  try {
    const out = await r.fn({ p: path.match(r.re), q, body: json, form });
    if (MUTATING.has(method) && dbm.isOpen() && !/^\/auth\/(logout|login)$/.test(path)) scheduleSave();
    if (out && out.blob) return { status: 200, blob: out.blob, headers: out.headers };
    return { status: 200, json: out };
  } catch (e) {
    if (e instanceof HttpError) return { status: e.status, json: e.body };
    if (e instanceof F.AppError) return { status: e.status, json: { error: e.code, ...e.extra } };
    if (e && e.code === 'unauthorized') return { status: 401, json: { error: 'unauthorized' } };
    if (e && /FOREIGN KEY/.test(e.message || '')) return { status: 400, json: { error: 'invalid_reference' } };
    if (e && e.status && e.message) return { status: e.status, json: { error: e.message } };
    console.error(e);
    return { status: 500, json: { error: 'server_error' } };
  }
}
