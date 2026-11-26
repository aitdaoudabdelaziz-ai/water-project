'use strict';
const express = require('express');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('./config');
const dbm = require('./db');
const sec = require('./security');
const F = require('./finance');
const R = require('./reports');
const IMP = require('./importer');
const BK = require('./backup');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.maxUploadMb * 1024 * 1024, files: 10 } });
const db = () => dbm.get();
const id = (req) => { const n = Number(req.params.id); if (!Number.isInteger(n) || n <= 0) throw new F.AppError('invalid_id'); return n; };
const h = (fn) => (req, res, next) => { try { const r = fn(req, res); if (r && r.then) r.catch(next); } catch (e) { next(e); } };

// ---------------- Auth ----------------
router.get('/auth/status', h((req, res) => {
  const hasUser = db().prepare('SELECT COUNT(*) c FROM users').get().c > 0;
  const u = sec.currentUser(req);
  const s = F.getSettings();
  res.json({ setup_required: !hasUser, authenticated: !!u, username: u ? u.username : null,
    language: s.language, trade_name: s.trade_name });
}));
router.post('/auth/setup', h((req, res) => {
  if (db().prepare('SELECT COUNT(*) c FROM users').get().c > 0) throw new F.AppError('already_setup', 409);
  const username = F.str(req.body.username, 50) || 'rachid';
  const p = sec.passwordProblem(req.body.password);
  if (p) throw new F.AppError(p);
  const r = db().prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)').run(username, sec.hashPassword(req.body.password));
  if (req.body.owner_name || req.body.company_name) F.saveSettings({ owner_name: req.body.owner_name, company_name: req.body.company_name });
  sec.createSession(res, r.lastInsertRowid, req.get('user-agent'));
  res.json({ ok: true });
}));
router.post('/auth/login', h((req, res) => {
  const ip = req.ip;
  const wait = sec.loginBlocked(ip);
  if (wait) throw new F.AppError('too_many_attempts', 429, { wait });
  const u = db().prepare('SELECT * FROM users WHERE username = ?').get(F.str(req.body.username, 50))
    || db().prepare('SELECT * FROM users ORDER BY id LIMIT 1').get(); // single-owner app: username is optional
  if (!u || !sec.verifyPassword(String(req.body.password || ''), u.password_hash)) {
    sec.loginFailed(ip);
    throw new F.AppError('invalid_credentials', 401);
  }
  sec.loginOk(ip);
  sec.createSession(res, u.id, req.get('user-agent'));
  res.json({ ok: true });
}));
router.post('/auth/logout', h((req, res) => { sec.destroySession(req, res); res.json({ ok: true }); }));

// everything below requires a session
router.use(sec.requireAuth);

router.post('/auth/password', h((req, res) => {
  const u = db().prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!sec.verifyPassword(String(req.body.current || ''), u.password_hash)) throw new F.AppError('wrong_current_password', 400);
  const p = sec.passwordProblem(req.body.password);
  if (p) throw new F.AppError(p);
  db().prepare("UPDATE users SET password_hash = ?, password_changed_at = datetime('now') WHERE id = ?").run(sec.hashPassword(req.body.password), u.id);
  if (req.body.username) db().prepare('UPDATE users SET username = ? WHERE id = ?').run(F.str(req.body.username, 50), u.id);
  // sign out every other device
  db().prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(u.id, req.user.token_hash);
  res.json({ ok: true });
}));
router.get('/auth/sessions', h((req, res) => {
  res.json(db().prepare('SELECT created_at, expires_at, user_agent, token_hash = ? AS current FROM sessions WHERE user_id = ? ORDER BY created_at DESC')
    .all(req.user.token_hash, req.user.id));
}));
router.post('/auth/logout-others', h((req, res) => {
  db().prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(req.user.id, req.user.token_hash);
  res.json({ ok: true });
}));

// ---------------- Settings & categories ----------------
router.get('/settings', h((req, res) => res.json({ ...F.getSettings(), username: req.user.username })));
router.put('/settings', h((req, res) => res.json(F.saveSettings(req.body))));
router.get('/categories', h((req, res) => res.json(F.listCategories())));
router.post('/categories', h((req, res) => res.json(F.createCategory(req.body))));
router.put('/categories/:id', h((req, res) => res.json(F.updateCategory(id(req), req.body))));
router.delete('/categories/:id', h((req, res) => res.json(F.deleteCategory(id(req)))));

// ---------------- Dashboard & bilans ----------------
const now = () => { const t = F.todayMorocco(); return { y: Number(t.slice(0, 4)), m: Number(t.slice(5, 7)) }; };
router.get('/years', h((req, res) => res.json({ years: F.years(), today: F.todayMorocco() })));
router.get('/dashboard', h((req, res) => { const n = now(); res.json(F.dashboard(req.query.year || n.y, req.query.month || n.m)); }));
router.get('/bilan/monthly', h((req, res) => { const n = now(); res.json(F.monthly(req.query.scope, req.query.year || n.y, req.query.month || n.m)); }));
router.get('/bilan/annual', h((req, res) => res.json(F.annual(req.query.scope, req.query.year || now().y))));

// ---------------- Transactions ----------------
router.get('/transactions', h((req, res) => res.json(F.listTransactions(req.query))));
router.get('/transactions/:id', h((req, res) => {
  const t = F.getTransaction(id(req));
  t.documents = db().prepare('SELECT id, original_name, mime, size, doc_type, date FROM documents WHERE transaction_id = ?').all(t.id);
  res.json(t);
}));
router.post('/transactions', h((req, res) => res.json(F.createTransaction(req.body))));
router.put('/transactions/:id', h((req, res) => res.json(F.updateTransaction(id(req), req.body))));
router.delete('/transactions/:id', h((req, res) => res.json(F.deleteTransaction(id(req)))));

// ---------------- Invoices ----------------
router.get('/tva', h((req, res) => {
  const y = req.query.year || F.todayMorocco().slice(0, 4);
  const [from, to] = req.query.from && req.query.to ? [req.query.from, req.query.to] : F.yearRange(y);
  if (!F.isDate(from) || !F.isDate(to)) throw new F.AppError('invalid_period');
  res.json({ from, to, ...F.tvaSummary(from, to) });
}));
router.get('/invoices', h((req, res) => res.json(F.listInvoices(req.query))));
router.get('/invoices/:id', h((req, res) => res.json(F.getInvoice(id(req)))));
router.post('/invoices', h((req, res) => res.json(F.saveInvoice(req.body))));
router.put('/invoices/:id', h((req, res) => res.json(F.saveInvoice(req.body, id(req)))));
router.delete('/invoices/:id', h((req, res) => res.json(F.deleteInvoice(id(req)))));
router.post('/invoices/:id/pay', h((req, res) => res.json(F.payInvoice(id(req), req.body))));

// ---------------- Bank ----------------
router.get('/bank-accounts', h((req, res) => res.json(F.listBankAccounts())));
router.get('/bank-accounts/:id', h((req, res) => res.json(F.ledger(id(req), req.query.from || null, req.query.to || null))));
router.post('/bank-accounts', h((req, res) => res.json(F.saveBankAccount(req.body))));
router.put('/bank-accounts/:id', h((req, res) => res.json(F.saveBankAccount(req.body, id(req)))));
router.delete('/bank-accounts/:id', h((req, res) => res.json(F.deleteBankAccount(id(req)))));
router.post('/bank-accounts/:id/movements', h((req, res) => res.json(F.addMovement(id(req), req.body))));
router.delete('/bank-movements/:id', h((req, res) => res.json(F.deleteMovement(id(req)))));
router.post('/bank-transfer', h((req, res) => res.json(F.transfer(req.body))));
router.post('/bank-accounts/:id/import/preview', upload.single('file'), h(async (req, res) => {
  if (!req.file) throw new F.AppError('file_required');
  const table = await IMP.readFile(req.file);
  let mapping = null;
  try { mapping = req.body.mapping ? JSON.parse(req.body.mapping) : null; } catch { mapping = null; }
  res.json(IMP.buildPreview(id(req), table, mapping));
}));
router.post('/bank-accounts/:id/import/commit', h((req, res) => res.json(IMP.commit(id(req), req.body.decisions))));

// ---------------- Documents (encrypted at rest) ----------------
const ALLOWED = /^(application\/pdf|image\/(png|jpe?g|webp|gif|heic|heif)|application\/(msword|vnd\.openxmlformats-officedocument\.[a-z.]+|vnd\.ms-excel)|text\/csv|text\/plain)$/;
router.get('/documents', h((req, res) => {
  const w = [], p = {};
  if (req.query.doc_type) { w.push('d.doc_type = @dt'); p.dt = req.query.doc_type; }
  if (req.query.from) { w.push('COALESCE(d.date, substr(d.created_at,1,10)) >= @f'); p.f = req.query.from; }
  if (req.query.to) { w.push('COALESCE(d.date, substr(d.created_at,1,10)) <= @t'); p.t = req.query.to; }
  if (req.query.scope) { w.push('t.scope = @sc'); p.sc = req.query.scope; }
  if (req.query.q) { w.push('(d.original_name LIKE @q OR d.description LIKE @q OR t.ref LIKE @q OR t.invoice_number LIKE @q OR i.number LIKE @q OR t.party LIKE @q OR i.party LIKE @q)'); p.q = `%${F.str(req.query.q, 100)}%`; }
  res.json(db().prepare(`SELECT d.*, t.ref tx_ref, t.scope tx_scope, t.kind tx_kind, t.invoice_number tx_invoice_number, i.number invoice_number, i.direction invoice_direction, b.name bank_name
    FROM documents d LEFT JOIN transactions t ON t.id = d.transaction_id LEFT JOIN invoices i ON i.id = d.invoice_id
    LEFT JOIN bank_accounts b ON b.id = d.bank_account_id ${w.length ? 'WHERE ' + w.join(' AND ') : ''}
    ORDER BY COALESCE(d.date, d.created_at) DESC, d.id DESC LIMIT 2000`).all(p));
}));
router.post('/documents', upload.array('files', 10), h((req, res) => {
  if (!req.files || !req.files.length) throw new F.AppError('file_required');
  fs.mkdirSync(config.docsDir, { recursive: true });
  const b = req.body;
  const txId = F.optId(b.transaction_id), invId = F.optId(b.invoice_id), bankId = F.optId(b.bank_account_id);
  if (txId) F.getTransaction(txId);
  if (invId) F.getInvoice(invId);
  const docType = ['invoice', 'receipt', 'bank', 'admin', 'other'].includes(b.doc_type) ? b.doc_type : 'other';
  const date = F.isDate(b.date) ? b.date : F.todayMorocco();
  const out = [];
  for (const f of req.files) {
    if (!ALLOWED.test(f.mimetype)) throw new F.AppError('file_type_not_allowed');
    const stored = `${crypto.randomUUID()}.bin`;
    fs.writeFileSync(path.join(config.docsDir, stored), sec.encryptBuffer(f.buffer), { mode: 0o600 });
    const name = Buffer.from(f.originalname, 'latin1').toString('utf8').slice(0, 200);
    const r = db().prepare(`INSERT INTO documents (original_name, mime, size, stored_name, doc_type, transaction_id, invoice_id, bank_account_id, date, description)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).run(name, f.mimetype, f.size, stored, docType, txId, invId, bankId, date, F.str(b.description, 300));
    out.push(db().prepare('SELECT * FROM documents WHERE id = ?').get(r.lastInsertRowid));
  }
  res.json(out);
}));
router.get('/documents/:id/file', h((req, res) => {
  const d = db().prepare('SELECT * FROM documents WHERE id = ?').get(id(req));
  if (!d) throw new F.AppError('not_found', 404);
  const buf = sec.decryptBuffer(fs.readFileSync(path.join(config.docsDir, d.stored_name)));
  res.set('Content-Type', d.mime);
  res.set('Cache-Control', 'private, no-store');
  res.set('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(d.original_name)}`);
  res.send(buf);
}));
router.put('/documents/:id', h((req, res) => {
  const d = db().prepare('SELECT * FROM documents WHERE id = ?').get(id(req));
  if (!d) throw new F.AppError('not_found', 404);
  const b = req.body;
  db().prepare('UPDATE documents SET description = ?, doc_type = ?, date = ? WHERE id = ?').run(F.str(b.description ?? d.description, 300),
    ['invoice', 'receipt', 'bank', 'admin', 'other'].includes(b.doc_type) ? b.doc_type : d.doc_type, F.isDate(b.date) ? b.date : d.date, d.id);
  res.json({ ok: true });
}));
router.delete('/documents/:id', h((req, res) => {
  const d = db().prepare('SELECT * FROM documents WHERE id = ?').get(id(req));
  if (!d) throw new F.AppError('not_found', 404);
  fs.rmSync(path.join(config.docsDir, d.stored_name), { force: true });
  db().prepare('DELETE FROM documents WHERE id = ?').run(d.id);
  res.json({ ok: true });
}));

// ---------------- Reports ----------------
router.get('/reports/:type', h(async (req, res) => {
  const r = R.build(req.params.type, req.query);
  const fname = `rachid-finance-${req.params.type}-${r.from}_${r.to}`;
  if (req.query.format === 'xlsx') {
    res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.set('Content-Disposition', `attachment; filename="${fname}.xlsx"`);
    return res.send(Buffer.from(await R.toXlsx(r)));
  }
  if (req.query.format === 'csv') {
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', `attachment; filename="${fname}.csv"`);
    return res.send(R.toCsv(r));
  }
  res.json(r);
}));

// ---------------- Data import / export ----------------
router.get('/export/all.xlsx', h(async (req, res) => {
  res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.set('Content-Disposition', `attachment; filename="rachid-finance-data-${F.todayMorocco()}.xlsx"`);
  res.send(Buffer.from(await R.exportAllXlsx()));
}));
// Import transactions from a sheet with the same columns as the export (sheet "transactions")
router.post('/import/transactions', upload.single('file'), h(async (req, res) => {
  if (!req.file) throw new F.AppError('file_required');
  const table = await IMP.readFile(req.file);
  const head = (table[0] || []).map((x) => String(x).trim().toLowerCase());
  const col = (k) => head.indexOf(k);
  for (const k of ['scope', 'kind', 'date', 'amount']) if (col(k) < 0) throw new F.AppError('missing_column', 400, { column: k });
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
  res.json(result);
}));

// ---------------- Backups ----------------
router.get('/backups', h((req, res) => res.json(BK.listSnapshots())));
router.post('/backups/snapshot', h(async (req, res) => res.json({ name: await BK.snapshot('manual') })));
router.post('/backups/export', h(async (req, res) => {
  const u = db().prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!sec.verifyPassword(String(req.body.password || ''), u.password_hash)) throw new F.AppError('wrong_current_password');
  const buf = await BK.exportFull(String(req.body.password));
  res.set('Content-Type', 'application/octet-stream');
  res.set('Content-Disposition', `attachment; filename="rachid-finance-backup-${F.todayMorocco()}.rfbackup"`);
  res.send(buf);
}));
router.post('/backups/restore', upload.single('file'), h(async (req, res) => {
  if (!req.file) throw new F.AppError('file_required');
  await BK.restoreFull(req.file.buffer, req.body.password);
  res.clearCookie('rf_session', { path: '/' });
  res.json({ ok: true, relogin: true });
}));

// ---------------- Errors ----------------
router.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  if (err instanceof F.AppError) return res.status(err.status).json({ error: err.code, ...err.extra });
  if (err instanceof multer.MulterError) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'file_too_large' : 'upload_error' });
  if (err.status && err.message) return res.status(err.status).json({ error: err.message });
  if (err.code === 'SQLITE_CONSTRAINT_FOREIGNKEY' || /FOREIGN KEY/.test(err.message)) return res.status(400).json({ error: 'invalid_reference' });
  console.error(err);
  res.status(500).json({ error: 'server_error' });
});

module.exports = router;
