'use strict';
// المنطق المالي والحسابات التلقائية – Logique financière & calculs automatiques
// كل المبالغ بالسنتيم (عدد صحيح) لتفادي أخطاء الفاصلة – montants en centimes (entiers)
const dbm = require('./db');
const sec = require('./security');

const SCOPES = ['company', 'personal'];
const KINDS = ['income', 'expense'];
const METHODS = ['transfer', 'cash', 'check', 'card'];
const MV_TYPES = ['deposit', 'withdrawal', 'transfer_in', 'transfer_out'];

class AppError extends Error {
  constructor(code, status = 400, extra = {}) { super(code); this.code = code; this.status = status; this.extra = extra; }
}
const db = () => dbm.get();

// ---------- helpers ----------
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + 'T00:00:00Z'));
function needDate(s, field = 'date') { if (!isDate(s)) throw new AppError('invalid_' + field); return s; }
function cents(v, field = 'amount', allowZero = false) {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isInteger(n) || n < 0 || (!allowZero && n === 0)) throw new AppError('invalid_' + field);
  return n;
}
function signedCents(v, field) {
  const n = Number(v);
  if (!Number.isInteger(n)) throw new AppError('invalid_' + field);
  return n;
}
const str = (v, max = 500) => (v == null ? '' : String(v)).trim().slice(0, max);
function oneOf(v, list, field) { if (!list.includes(v)) throw new AppError('invalid_' + field); return v; }
function optId(v) { if (v === '' || v == null) return null; const n = Number(v); if (!Number.isInteger(n) || n <= 0) throw new AppError('invalid_id'); return n; }

function todayMorocco() {
  // YYYY-MM-DD in Africa/Casablanca
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Casablanca', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
function monthRange(year, month) {
  const y = Number(year), m = Number(month);
  if (!(y >= 1900 && y <= 2200 && m >= 1 && m <= 12)) throw new AppError('invalid_period');
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, '0');
  return [`${y}-${mm}-01`, `${y}-${mm}-${String(last).padStart(2, '0')}`];
}
function yearRange(year) {
  const y = Number(year);
  if (!(y >= 1900 && y <= 2200)) throw new AppError('invalid_period');
  return [`${y}-01-01`, `${y}-12-31`];
}

// ---------- settings ----------
function getSettings() {
  const o = {};
  for (const r of db().prepare('SELECT key, value FROM settings').all()) o[r.key] = r.value;
  return o;
}
function saveSettings(input) {
  const allowed = Object.keys(dbm.DEFAULT_SETTINGS);
  const up = db().prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  db().transaction(() => {
    for (const k of allowed) if (k in input) {
      let v = str(input[k], 300);
      if (k === 'language' && !['ar', 'fr'].includes(v)) continue;
      if (k === 'default_tva') { const r = Number(String(v).replace(',', '.')); if (!(r >= 0 && r <= 100)) continue; v = String(r); }
      if (k === 'backup_keep') v = String(Math.min(365, Math.max(1, parseInt(v, 10) || 30)));
      up.run(k, v);
    }
  })();
  return getSettings();
}

// ---------- categories ----------
function listCategories() {
  return db().prepare('SELECT * FROM categories ORDER BY scope, kind, archived, sort, id').all();
}
function createCategory(b) {
  const scope = oneOf(b.scope, SCOPES, 'scope'), kind = oneOf(b.kind, KINDS, 'kind');
  const name_ar = str(b.name_ar, 80), name_fr = str(b.name_fr, 80);
  if (!name_ar && !name_fr) throw new AppError('invalid_name');
  const r = db().prepare('INSERT INTO categories (scope, kind, name_ar, name_fr) VALUES (?,?,?,?)')
    .run(scope, kind, name_ar || name_fr, name_fr);
  return db().prepare('SELECT * FROM categories WHERE id = ?').get(r.lastInsertRowid);
}
function updateCategory(id, b) {
  const c = db().prepare('SELECT * FROM categories WHERE id = ?').get(id);
  if (!c) throw new AppError('not_found', 404);
  db().prepare('UPDATE categories SET name_ar = ?, name_fr = ?, archived = ? WHERE id = ?')
    .run(str(b.name_ar ?? c.name_ar, 80) || c.name_ar, str(b.name_fr ?? c.name_fr, 80), b.archived ? 1 : 0, id);
  return db().prepare('SELECT * FROM categories WHERE id = ?').get(id);
}
function deleteCategory(id) {
  const used = db().prepare('SELECT COUNT(*) c FROM transactions WHERE category_id = ?').get(id).c;
  if (used) { db().prepare('UPDATE categories SET archived = 1 WHERE id = ?').run(id); return { archived: true }; }
  db().prepare('DELETE FROM categories WHERE id = ?').run(id);
  return { deleted: true };
}
function checkCategory(id, scope, kind) {
  if (id == null) return null;
  const c = db().prepare('SELECT * FROM categories WHERE id = ?').get(id);
  if (!c || c.scope !== scope || c.kind !== kind) throw new AppError('category_mismatch');
  return id;
}

// ---------- bank accounts ----------
function checkBank(id, scope) {
  if (id == null) return null;
  const b = db().prepare('SELECT * FROM bank_accounts WHERE id = ?').get(id);
  if (!b) throw new AppError('bank_not_found');
  if (b.scope !== scope) throw new AppError('bank_scope_mismatch'); // separation company/personal
  return id;
}

// ---------- reference numbers ----------
function nextRef(scope, kind, date) {
  const year = date.slice(0, 4);
  const name = `${scope}:${kind}:${year}`;
  db().prepare('INSERT INTO counters (name, value) VALUES (?, 1) ON CONFLICT(name) DO UPDATE SET value = value + 1').run(name);
  const v = db().prepare('SELECT value FROM counters WHERE name = ?').get(name).value;
  return `${scope === 'company' ? 'E' : 'P'}${kind === 'income' ? 'R' : 'D'}-${year}-${String(v).padStart(4, '0')}`;
}

// ---------- invoices ----------
function invoicePaid(id, excludeTxId = null) {
  return db().prepare('SELECT COALESCE(SUM(amount),0) s FROM transactions WHERE invoice_id = ? AND id IS NOT ?').get(id, excludeTxId).s;
}
function invoiceStatus(total, paid) {
  if (paid <= 0) return 'unpaid';
  if (paid >= total) return 'paid';
  return 'partial';
}
// Invoice "out" (صادرة) => company income; "in" (واردة) => company expense
const dirKind = (d) => (d === 'out' ? 'income' : 'expense');

function checkInvoiceLink(invoiceId, scope, kind, amount, excludeTxId) {
  if (invoiceId == null) return null;
  const inv = db().prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId);
  if (!inv) throw new AppError('invoice_not_found');
  if (scope !== 'company' || dirKind(inv.direction) !== kind) throw new AppError('invoice_kind_mismatch');
  const paid = invoicePaid(invoiceId, excludeTxId);
  if (paid + amount > inv.total) {
    throw new AppError('invoice_overpaid', 400, { remaining: Math.max(0, inv.total - paid) });
  }
  return inv;
}

// ---------- transactions ----------
const TX_SELECT = `SELECT t.*, c.name_ar AS category_ar, c.name_fr AS category_fr,
  b.name AS bank_name, i.number AS invoice_ref, i.direction AS invoice_direction,
  (SELECT COUNT(*) FROM documents d WHERE d.transaction_id = t.id) AS doc_count
  FROM transactions t
  LEFT JOIN categories c ON c.id = t.category_id
  LEFT JOIN bank_accounts b ON b.id = t.bank_account_id
  LEFT JOIN invoices i ON i.id = t.invoice_id`;

function getTransaction(id) {
  const t = db().prepare(TX_SELECT + ' WHERE t.id = ?').get(id);
  if (!t) throw new AppError('not_found', 404);
  return t;
}

function normalizeTx(b, existing) {
  const scope = oneOf(existing ? existing.scope : b.scope, SCOPES, 'scope'); // scope can never change => strict separation
  const kind = oneOf(existing ? existing.kind : b.kind, KINDS, 'kind');
  const date = needDate(b.date);
  const amount = cents(b.amount);
  const category_id = checkCategory(optId(b.category_id), scope, kind);
  const bank_account_id = checkBank(optId(b.bank_account_id), scope);
  const payment_method = oneOf(b.payment_method || 'cash', METHODS, 'payment_method');
  const invoice_id = optId(b.invoice_id);
  const inv = checkInvoiceLink(invoice_id, scope, kind, amount, existing ? existing.id : null);
  let invoice_number = str(b.invoice_number, 60);
  if (inv && !invoice_number) invoice_number = inv.number;
  return {
    scope, kind, date, amount, category_id, bank_account_id, payment_method, invoice_id, invoice_number,
    party: str(b.party, 150), description: str(b.description, 500), notes: str(b.notes, 2000),
  };
}

// Guard against double counting: an invoice number already paid by another tx
function duplicateWarning(t, excludeId) {
  if (!t.invoice_number) return null;
  const dup = db().prepare(`SELECT id, ref FROM transactions WHERE scope = ? AND kind = ? AND invoice_number = ? AND id IS NOT ? LIMIT 1`)
    .get(t.scope, t.kind, t.invoice_number, excludeId ?? null);
  return dup || null;
}

function createTransaction(b, opts = {}) {
  const t = normalizeTx(b);
  if (!opts.allowDuplicate && !b.allow_duplicate) {
    const dup = duplicateWarning(t);
    if (dup && !t.invoice_id) throw new AppError('duplicate_invoice_number', 409, { ref: dup.ref, id: dup.id });
  }
  const ref = nextRef(t.scope, t.kind, t.date);
  const r = db().prepare(`INSERT INTO transactions (ref, scope, kind, date, amount, category_id, party, description,
    payment_method, invoice_number, invoice_id, bank_account_id, notes, import_hash)
    VALUES (@ref,@scope,@kind,@date,@amount,@category_id,@party,@description,@payment_method,@invoice_number,@invoice_id,@bank_account_id,@notes,@import_hash)`)
    .run({ ...t, ref, import_hash: opts.import_hash || null });
  return getTransaction(r.lastInsertRowid);
}
function updateTransaction(id, b) {
  const ex = getTransaction(id);
  const t = normalizeTx(b, ex);
  db().prepare(`UPDATE transactions SET date=@date, amount=@amount, category_id=@category_id, party=@party,
    description=@description, payment_method=@payment_method, invoice_number=@invoice_number, invoice_id=@invoice_id,
    bank_account_id=@bank_account_id, notes=@notes, updated_at=datetime('now') WHERE id=@id`).run({ ...t, id });
  return getTransaction(id);
}
function deleteTransaction(id) {
  getTransaction(id);
  db().prepare('DELETE FROM transactions WHERE id = ?').run(id);
  return { ok: true };
}

function buildFilter(q) {
  const w = [], p = {};
  if (q.scope) { w.push('t.scope = @scope'); p.scope = oneOf(q.scope, SCOPES, 'scope'); }
  if (q.kind) { w.push('t.kind = @kind'); p.kind = oneOf(q.kind, KINDS, 'kind'); }
  if (q.year && q.month) { [p.from, p.to] = monthRange(q.year, q.month); w.push('t.date BETWEEN @from AND @to'); }
  else if (q.year) { [p.from, p.to] = yearRange(q.year); w.push('t.date BETWEEN @from AND @to'); }
  if (q.from) { w.push('t.date >= @dfrom'); p.dfrom = needDate(q.from, 'from'); }
  if (q.to) { w.push('t.date <= @dto'); p.dto = needDate(q.to, 'to'); }
  if (q.category_id) { w.push('t.category_id = @cat'); p.cat = optId(q.category_id); }
  if (q.payment_method) { w.push('t.payment_method = @pm'); p.pm = oneOf(q.payment_method, METHODS, 'payment_method'); }
  if (q.bank_account_id) { w.push('t.bank_account_id = @bank'); p.bank = optId(q.bank_account_id); }
  if (q.invoice_id) { w.push('t.invoice_id = @inv'); p.inv = optId(q.invoice_id); }
  if (q.min) { w.push('t.amount >= @min'); p.min = cents(q.min, 'min', true); }
  if (q.max) { w.push('t.amount <= @max'); p.max = cents(q.max, 'max', true); }
  if (q.party) { w.push('t.party LIKE @party'); p.party = `%${str(q.party, 100)}%`; }
  if (q.invoice_number) { w.push('(t.invoice_number LIKE @invn OR i.number LIKE @invn)'); p.invn = `%${str(q.invoice_number, 60)}%`; }
  if (q.q) {
    w.push(`(t.ref LIKE @q OR t.party LIKE @q OR t.description LIKE @q OR t.notes LIKE @q OR t.invoice_number LIKE @q
      OR c.name_ar LIKE @q OR c.name_fr LIKE @q)`);
    p.q = `%${str(q.q, 100)}%`;
  }
  return { where: w.length ? ' WHERE ' + w.join(' AND ') : '', params: p };
}

function listTransactions(q = {}) {
  const { where, params } = buildFilter(q);
  const limit = Math.min(Number(q.limit) || 1000, 10000);
  const rows = db().prepare(`${TX_SELECT}${where} ORDER BY t.date DESC, t.id DESC LIMIT ${limit}`).all(params);
  const tot = db().prepare(`SELECT
      COALESCE(SUM(CASE WHEN t.kind='income' THEN t.amount END),0) income,
      COALESCE(SUM(CASE WHEN t.kind='expense' THEN t.amount END),0) expense,
      SUM(t.kind='income') income_count, SUM(t.kind='expense') expense_count, COUNT(*) count
    FROM transactions t LEFT JOIN categories c ON c.id = t.category_id LEFT JOIN invoices i ON i.id = t.invoice_id${where}`).get(params);
  return {
    rows,
    totals: { income: tot.income, expense: tot.expense, result: tot.income - tot.expense,
      income_count: tot.income_count || 0, expense_count: tot.expense_count || 0, count: tot.count },
  };
}

// ---------- aggregates (always computed from the transactions themselves) ----------
function sums(scope, from, to) {
  const r = db().prepare(`SELECT
      COALESCE(SUM(CASE WHEN kind='income' THEN amount END),0) income,
      COALESCE(SUM(CASE WHEN kind='expense' THEN amount END),0) expense,
      COALESCE(SUM(kind='income'),0) income_count, COALESCE(SUM(kind='expense'),0) expense_count
    FROM transactions WHERE scope = ? AND date BETWEEN ? AND ?`).get(scope, from, to);
  return { ...r, result: r.income - r.expense };
}
function byCategory(scope, from, to) {
  return db().prepare(`SELECT t.kind, t.category_id, COALESCE(c.name_ar,'غير مصنف') name_ar, COALESCE(c.name_fr,'Non classé') name_fr,
      SUM(t.amount) total, COUNT(*) count
    FROM transactions t LEFT JOIN categories c ON c.id = t.category_id
    WHERE t.scope = ? AND t.date BETWEEN ? AND ? GROUP BY t.kind, t.category_id ORDER BY total DESC`).all(scope, from, to);
}

function monthly(scope, year, month) {
  oneOf(scope, SCOPES, 'scope');
  const [from, to] = monthRange(year, month);
  const s = sums(scope, from, to);
  const list = listTransactions({ scope, from, to, limit: 10000 });
  const invoices = scope === 'company' ? db().prepare(`SELECT DISTINCT i.id, i.number, i.direction, i.party, i.total, i.total_ht, i.total_tva, i.date
      FROM invoices i JOIN transactions t ON t.invoice_id = i.id WHERE t.date BETWEEN ? AND ?
      UNION SELECT i.id, i.number, i.direction, i.party, i.total, i.total_ht, i.total_tva, i.date FROM invoices i WHERE i.date BETWEEN ? AND ?
      ORDER BY 8`).all(from, to, from, to).map(decorateInvoice) : [];
  return { scope, year: Number(year), month: Number(month), from, to, ...s, categories: byCategory(scope, from, to), transactions: list.rows, invoices };
}

function annual(scope, year) {
  oneOf(scope, SCOPES, 'scope');
  const [from, to] = yearRange(year);
  const rows = db().prepare(`SELECT CAST(substr(date,6,2) AS INTEGER) m,
      COALESCE(SUM(CASE WHEN kind='income' THEN amount END),0) income,
      COALESCE(SUM(CASE WHEN kind='expense' THEN amount END),0) expense,
      COALESCE(SUM(kind='income'),0) income_count, COALESCE(SUM(kind='expense'),0) expense_count
    FROM transactions WHERE scope = ? AND date BETWEEN ? AND ? GROUP BY m`).all(scope, from, to);
  const months = Array.from({ length: 12 }, (_, i) => {
    const r = rows.find((x) => x.m === i + 1) || { income: 0, expense: 0, income_count: 0, expense_count: 0 };
    return { month: i + 1, income: r.income, expense: r.expense, result: r.income - r.expense, income_count: r.income_count, expense_count: r.expense_count };
  });
  const total = months.reduce((a, m) => ({ income: a.income + m.income, expense: a.expense + m.expense,
    income_count: a.income_count + m.income_count, expense_count: a.expense_count + m.expense_count }),
  { income: 0, expense: 0, income_count: 0, expense_count: 0 });
  total.result = total.income - total.expense;
  const prev = sums(scope, ...yearRange(Number(year) - 1));
  return { scope, year: Number(year), from, to, months, ...total, previous: prev, categories: byCategory(scope, from, to) };
}

function years() {
  const ys = db().prepare(`SELECT DISTINCT substr(date,1,4) y FROM transactions UNION SELECT substr(date,1,4) FROM invoices
     UNION SELECT substr(date,1,4) FROM bank_movements ORDER BY y DESC`).all().map((r) => Number(r.y));
  const cur = Number(todayMorocco().slice(0, 4));
  if (!ys.includes(cur)) ys.unshift(cur);
  return ys.sort((a, b) => b - a);
}

function dashboard(year, month) {
  const [mf, mt] = monthRange(year, month);
  const [yf, yt] = yearRange(year);
  // previous periods, for the "change %" shown on each card
  const pm = Number(month) === 1 ? [Number(year) - 1, 12] : [Number(year), Number(month) - 1];
  const [pmf, pmt] = monthRange(...pm);
  const [pyf, pyt] = yearRange(Number(year) - 1);
  const comp = annual('company', year), pers = annual('personal', year);
  const unpaid = db().prepare(`SELECT i.*, (SELECT COALESCE(SUM(amount),0) FROM transactions t WHERE t.invoice_id = i.id) paid FROM invoices i`).all()
    .map((i) => ({ ...i, remaining: i.total - i.paid })).filter((i) => i.remaining > 0);
  return {
    today: todayMorocco(), year: Number(year), month: Number(month),
    company: { month: sums('company', mf, mt), year: sums('company', yf, yt), prev_month: sums('company', pmf, pmt), prev_year: sums('company', pyf, pyt), months: comp.months },
    personal: { month: sums('personal', mf, mt), year: sums('personal', yf, yt), prev_month: sums('personal', pmf, pmt), prev_year: sums('personal', pyf, pyt), months: pers.months },
    prev_month: { year: pm[0], month: pm[1] },
    tva: tvaSummary(yf, yt),
    banks: listBankAccounts(),
    receivables: { count: unpaid.filter((i) => i.direction === 'out').length, amount: unpaid.filter((i) => i.direction === 'out').reduce((a, i) => a + i.remaining, 0) },
    payables: { count: unpaid.filter((i) => i.direction === 'in').length, amount: unpaid.filter((i) => i.direction === 'in').reduce((a, i) => a + i.remaining, 0) },
    recent: db().prepare(TX_SELECT + ' ORDER BY t.date DESC, t.id DESC LIMIT 8').all(),
  };
}

// ---------- invoices CRUD ----------
function decorateInvoice(i) {
  const paid = invoicePaid(i.id);
  return { ...i, paid, remaining: Math.max(0, i.total - paid), status: invoiceStatus(i.total, paid) };
}
function getInvoice(id) {
  const i = db().prepare(`SELECT i.*, c.name_ar category_ar, c.name_fr category_fr FROM invoices i
    LEFT JOIN categories c ON c.id = i.category_id WHERE i.id = ?`).get(id);
  if (!i) throw new AppError('not_found', 404);
  const out = decorateInvoice(i);
  out.items = db().prepare('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY sort, id').all(id);
  out.tva_breakdown = db().prepare(`SELECT tva_rate rate, SUM(line_total) base, SUM(line_tva) tva FROM invoice_items
    WHERE invoice_id = ? GROUP BY tva_rate ORDER BY tva_rate`).all(id);
  out.payments = db().prepare(TX_SELECT + ' WHERE t.invoice_id = ? ORDER BY t.date').all(id);
  out.documents = db().prepare('SELECT id, original_name, mime, size, doc_type, date FROM documents WHERE invoice_id = ?').all(id);
  return out;
}
function listInvoices(q = {}) {
  const w = [], p = {};
  if (q.direction) { w.push('i.direction = @d'); p.d = oneOf(q.direction, ['out', 'in'], 'direction'); }
  if (q.from) { w.push('i.date >= @f'); p.f = needDate(q.from, 'from'); }
  if (q.to) { w.push('i.date <= @t'); p.t = needDate(q.to, 'to'); }
  if (q.q) { w.push('(i.number LIKE @q OR i.party LIKE @q OR i.notes LIKE @q)'); p.q = `%${str(q.q, 100)}%`; }
  const rows = db().prepare(`SELECT i.*, c.name_ar category_ar, c.name_fr category_fr,
      (SELECT COUNT(*) FROM documents d WHERE d.invoice_id = i.id) doc_count
      FROM invoices i LEFT JOIN categories c ON c.id = i.category_id
      ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY i.date DESC, i.id DESC`).all(p).map(decorateInvoice);
  return q.status ? rows.filter((r) => r.status === q.status) : rows;
}
function normItems(items) {
  if (!Array.isArray(items) || !items.length) throw new AppError('invoice_items_required');
  return items.slice(0, 200).map((it, k) => {
    const quantity = Number(it.quantity);
    if (!(quantity > 0) || quantity > 1e7) throw new AppError('invalid_quantity');
    const unit_price = cents(it.unit_price, 'unit_price', true);
    const tva_rate = it.tva_rate == null || it.tva_rate === '' ? 0 : Number(String(it.tva_rate).replace(',', '.'));
    if (!(tva_rate >= 0 && tva_rate <= 100)) throw new AppError('invalid_tva_rate');
    const line_total = Math.round(quantity * unit_price); // HT
    return { description: str(it.description, 300), quantity, unit_price, line_total, tva_rate, line_tva: Math.round((line_total * tva_rate) / 100), sort: k };
  });
}
function saveInvoice(b, id = null) {
  const direction = oneOf(id ? getInvoice(id).direction : b.direction, ['out', 'in'], 'direction');
  const number = str(b.number, 60);
  if (!number) throw new AppError('invalid_number');
  const items = normItems(b.items);
  const total_ht = items.reduce((a, it) => a + it.line_total, 0);
  const total_tva = items.reduce((a, it) => a + it.line_tva, 0);
  const total = total_ht + total_tva; // TTC: amount actually paid
  if (total <= 0) throw new AppError('invalid_total');
  if (id && invoicePaid(id) > total) throw new AppError('invoice_total_below_paid');
  const row = {
    direction, number, date: needDate(b.date), due_date: b.due_date ? needDate(b.due_date, 'due_date') : null,
    party: str(b.party, 150), category_id: checkCategory(optId(b.category_id), 'company', dirKind(direction)),
    payment_method: b.payment_method ? oneOf(b.payment_method, METHODS, 'payment_method') : null,
    total, total_ht, total_tva, notes: str(b.notes, 2000),
  };
  const run = db().transaction(() => {
    const dup = db().prepare('SELECT id FROM invoices WHERE direction = ? AND number = ? AND id IS NOT ?').get(direction, number, id);
    if (dup) throw new AppError('invoice_number_exists', 409);
    if (id) {
      db().prepare(`UPDATE invoices SET number=@number, date=@date, due_date=@due_date, party=@party, category_id=@category_id,
        payment_method=@payment_method, total=@total, total_ht=@total_ht, total_tva=@total_tva, notes=@notes, updated_at=datetime('now') WHERE id=@id`).run({ ...row, id });
      db().prepare('DELETE FROM invoice_items WHERE invoice_id = ?').run(id);
      // keep the invoice number in linked payments in sync
      db().prepare('UPDATE transactions SET invoice_number = ? WHERE invoice_id = ?').run(number, id);
    } else {
      id = db().prepare(`INSERT INTO invoices (direction, number, date, due_date, party, category_id, payment_method, total, total_ht, total_tva, notes)
        VALUES (@direction,@number,@date,@due_date,@party,@category_id,@payment_method,@total,@total_ht,@total_tva,@notes)`).run(row).lastInsertRowid;
    }
    const ins = db().prepare('INSERT INTO invoice_items (invoice_id, description, quantity, unit_price, line_total, tva_rate, line_tva, sort) VALUES (?,?,?,?,?,?,?,?)');
    for (const it of items) ins.run(id, it.description, it.quantity, it.unit_price, it.line_total, it.tva_rate, it.line_tva, it.sort);
    // optional immediate payment
    if (b.pay_now) {
      const remaining = total - invoicePaid(id);
      if (remaining > 0) payInvoiceInner(id, { amount: remaining, date: b.pay_now.date || row.date, payment_method: b.pay_now.payment_method || row.payment_method || 'transfer', bank_account_id: b.pay_now.bank_account_id });
    }
    return id;
  });
  return getInvoice(run());
}
function payInvoiceInner(id, b) {
  const inv = db().prepare('SELECT * FROM invoices WHERE id = ?').get(id);
  if (!inv) throw new AppError('not_found', 404);
  return createTransaction({
    scope: 'company', kind: dirKind(inv.direction), date: b.date || todayMorocco(), amount: b.amount,
    category_id: b.category_id || inv.category_id, party: inv.party,
    description: str(b.description) || `${inv.direction === 'out' ? 'أداء الفاتورة' : 'أداء فاتورة المورد'} ${inv.number}`,
    payment_method: b.payment_method || inv.payment_method || 'transfer', invoice_id: id, invoice_number: inv.number,
    bank_account_id: b.bank_account_id, notes: b.notes,
  }, { allowDuplicate: true });
}
function payInvoice(id, b) {
  return db().transaction(() => payInvoiceInner(id, b))();
}
function deleteInvoice(id) {
  getInvoice(id);
  // payments remain as real cash movements but are unlinked (ON DELETE SET NULL)
  db().prepare('DELETE FROM invoices WHERE id = ?').run(id);
  return { ok: true };
}

// TVA collectée (factures émises) / déductible (factures reçues) sur une période, selon la date de facture
function tvaSummary(from, to) {
  const rows = db().prepare(`SELECT i.direction, it.tva_rate rate, SUM(it.line_total) base, SUM(it.line_tva) tva
    FROM invoice_items it JOIN invoices i ON i.id = it.invoice_id WHERE i.date BETWEEN ? AND ?
    GROUP BY i.direction, it.tva_rate ORDER BY i.direction DESC, it.tva_rate`).all(from, to);
  const sum = (d) => rows.filter((r) => r.direction === d).reduce((a, r) => a + r.tva, 0);
  const collected = sum('out'), deductible = sum('in');
  return { rows, collected, deductible, due: collected - deductible };
}

// ---------- bank ----------
function accountBalance(id, until = null) {
  const a = db().prepare('SELECT opening_balance FROM bank_accounts WHERE id = ?').get(id);
  const u = until || '9999-12-31';
  const tx = db().prepare(`SELECT COALESCE(SUM(CASE WHEN kind='income' THEN amount ELSE -amount END),0) s
    FROM transactions WHERE bank_account_id = ? AND date <= ?`).get(id, u).s;
  const mv = db().prepare(`SELECT COALESCE(SUM(CASE WHEN type IN ('deposit','transfer_in') THEN amount ELSE -amount END),0) s
    FROM bank_movements WHERE bank_account_id = ? AND date <= ?`).get(id, u).s;
  return a.opening_balance + tx + mv;
}
function decorateBank(a) {
  const { account_number_enc, ...rest } = a;
  const num = sec.decryptText(account_number_enc);
  return { ...rest, account_number: num, account_number_masked: num ? '•••• ' + num.slice(-4) : '', balance: accountBalance(a.id) };
}
function listBankAccounts() {
  return db().prepare('SELECT * FROM bank_accounts ORDER BY archived, scope, name').all().map(decorateBank);
}
function getBankAccount(id) {
  const a = db().prepare('SELECT * FROM bank_accounts WHERE id = ?').get(id);
  if (!a) throw new AppError('not_found', 404);
  return decorateBank(a);
}
function saveBankAccount(b, id = null) {
  const row = {
    name: str(b.name, 100), bank_name: str(b.bank_name, 100),
    account_number_enc: sec.encryptText(str(b.account_number, 60)),
    opening_balance: signedCents(b.opening_balance ?? 0, 'opening_balance'),
    opening_date: needDate(b.opening_date || todayMorocco(), 'opening_date'),
    notes: str(b.notes, 1000), archived: b.archived ? 1 : 0,
  };
  if (!row.name) throw new AppError('invalid_name');
  if (id) {
    getBankAccount(id);
    db().prepare(`UPDATE bank_accounts SET name=@name, bank_name=@bank_name, account_number_enc=@account_number_enc,
      opening_balance=@opening_balance, opening_date=@opening_date, notes=@notes, archived=@archived WHERE id=@id`).run({ ...row, id });
  } else {
    row.scope = oneOf(b.scope, SCOPES, 'scope');
    id = db().prepare(`INSERT INTO bank_accounts (scope, name, bank_name, account_number_enc, opening_balance, opening_date, notes, archived)
      VALUES (@scope,@name,@bank_name,@account_number_enc,@opening_balance,@opening_date,@notes,@archived)`).run(row).lastInsertRowid;
  }
  return getBankAccount(id);
}
function deleteBankAccount(id) {
  getBankAccount(id);
  const used = db().prepare('SELECT COUNT(*) c FROM transactions WHERE bank_account_id = ?').get(id).c;
  if (used) throw new AppError('bank_in_use', 409, { count: used });
  db().prepare('DELETE FROM bank_accounts WHERE id = ?').run(id);
  return { ok: true };
}
function addMovement(accountId, b, importHash = null) {
  getBankAccount(accountId);
  const type = oneOf(b.type, ['deposit', 'withdrawal'], 'type');
  const r = db().prepare(`INSERT INTO bank_movements (bank_account_id, type, amount, date, description, payment_method, import_hash)
    VALUES (?,?,?,?,?,?,?)`).run(accountId, type, cents(b.amount), needDate(b.date), str(b.description, 300),
    oneOf(b.payment_method || (type === 'deposit' ? 'cash' : 'cash'), METHODS, 'payment_method'), importHash);
  return db().prepare('SELECT * FROM bank_movements WHERE id = ?').get(r.lastInsertRowid);
}
function transfer(b) {
  const from = optId(b.from_account_id), to = optId(b.to_account_id);
  if (!from || !to || from === to) throw new AppError('invalid_transfer');
  getBankAccount(from); getBankAccount(to);
  const amount = cents(b.amount), date = needDate(b.date), desc = str(b.description, 300);
  const group = require('crypto').randomUUID();
  db().transaction(() => {
    const ins = db().prepare(`INSERT INTO bank_movements (bank_account_id, type, amount, date, description, payment_method, transfer_group)
      VALUES (?,?,?,?,?,'transfer',?)`);
    ins.run(from, 'transfer_out', amount, date, desc, group);
    ins.run(to, 'transfer_in', amount, date, desc, group);
  })();
  return { ok: true, transfer_group: group };
}
function deleteMovement(id) {
  const m = db().prepare('SELECT * FROM bank_movements WHERE id = ?').get(id);
  if (!m) throw new AppError('not_found', 404);
  if (m.transfer_group) db().prepare('DELETE FROM bank_movements WHERE transfer_group = ?').run(m.transfer_group);
  else db().prepare('DELETE FROM bank_movements WHERE id = ?').run(id);
  return { ok: true };
}
// unified ledger with running balance
function ledger(accountId, from = null, to = null) {
  const a = getBankAccount(accountId);
  const f = from || '0000-01-01', t = to || '9999-12-31';
  const rows = db().prepare(`
    SELECT 'tx' src, id, date, ref, kind AS type, amount, (CASE WHEN kind='income' THEN amount ELSE -amount END) signed,
      COALESCE(NULLIF(description,''), party) description, payment_method, created_at FROM transactions WHERE bank_account_id = @id AND date BETWEEN @f AND @t
    UNION ALL
    SELECT 'mv', id, date, NULL, type, amount, (CASE WHEN type IN ('deposit','transfer_in') THEN amount ELSE -amount END),
      description, payment_method, created_at FROM bank_movements WHERE bank_account_id = @id AND date BETWEEN @f AND @t
    ORDER BY date, created_at, id`).all({ id: accountId, f, t });
  const prevDay = from ? new Date(Date.parse(from + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10) : null;
  const opening = from ? accountBalance(accountId, prevDay) : a.opening_balance;
  let bal = opening;
  for (const r of rows) { bal += r.signed; r.balance = bal; }
  return { account: a, opening, closing: bal, rows: rows.reverse() };
}

module.exports = {
  AppError, SCOPES, KINDS, METHODS, MV_TYPES, todayMorocco, monthRange, yearRange, isDate, str, optId, cents,
  getSettings, saveSettings,
  listCategories, createCategory, updateCategory, deleteCategory,
  getTransaction, createTransaction, updateTransaction, deleteTransaction, listTransactions,
  monthly, annual, years, dashboard, sums, byCategory,
  listInvoices, getInvoice, saveInvoice, tvaSummary, payInvoice, deleteInvoice, invoiceStatus,
  listBankAccounts, getBankAccount, saveBankAccount, deleteBankAccount, addMovement, transfer, deleteMovement, ledger, accountBalance,
};
