'use strict';
// اختبار الحسابات – Tests des calculs et de la logique (node --test)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-test-'));
process.env.RF_DATA_DIR = dir;
const { createApp } = require('../server/index');

let base, server, cookie = '';
async function api(method, url, body, { form, raw } = {}) {
  const headers = { 'X-RF-Request': '1', cookie };
  let payload;
  if (form) payload = form; else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const r = await fetch(base + '/api' + url, { method, headers, body: payload });
  const sc = r.headers.get('set-cookie');
  if (sc) cookie = sc.split(';')[0];
  if (raw) return r;
  const j = await r.json();
  return { status: r.status, body: j };
}
const cat = async (scope, kind) => (await api('GET', '/categories')).body.find((c) => c.scope === scope && c.kind === kind).id;

test.before(async () => {
  const app = createApp();
  await new Promise((res) => { server = app.listen(0, res); });
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('auth: setup, protection, login, csrf', async () => {
  assert.equal((await api('GET', '/dashboard')).status, 401);
  assert.equal((await api('POST', '/auth/setup', { password: 'short' })).status, 400);
  assert.equal((await api('POST', '/auth/setup', { username: 'rachid', password: 'secret-pass-1' })).status, 200);
  assert.equal((await api('POST', '/auth/setup', { username: 'x', password: 'secret-pass-1' })).status, 409);
  // CSRF: missing header refused
  const r = await fetch(base + '/api/transactions', { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(r.status, 403);
  await api('POST', '/auth/logout');
  cookie = '';
  assert.equal((await api('POST', '/auth/login', { username: 'rachid', password: 'wrong-password' })).status, 401);
  assert.equal((await api('POST', '/auth/login', { username: 'rachid', password: 'secret-pass-1' })).status, 200);
  assert.equal((await api('GET', '/dashboard')).status, 200);
});

test('example from the spec: 30,000 income − 12,000 expense = 18,000 (January 2026)', async () => {
  const ci = await cat('company', 'income'), ce = await cat('company', 'expense');
  let r = await api('POST', '/transactions', { scope: 'company', kind: 'income', date: '2026-01-10', amount: 2000000, category_id: ci, party: 'Client A', payment_method: 'transfer' });
  assert.equal(r.status, 200); assert.equal(r.body.ref, 'ER-2026-0001');
  await api('POST', '/transactions', { scope: 'company', kind: 'income', date: '2026-01-20', amount: 1000000, category_id: ci, payment_method: 'check' });
  await api('POST', '/transactions', { scope: 'company', kind: 'expense', date: '2026-01-15', amount: 1000000, category_id: ce, payment_method: 'cash' });
  const e2 = await api('POST', '/transactions', { scope: 'company', kind: 'expense', date: '2026-01-31', amount: 200000, category_id: ce, payment_method: 'card' });
  const m = (await api('GET', '/bilan/monthly?scope=company&year=2026&month=1')).body;
  assert.equal(m.income, 3000000); assert.equal(m.expense, 1200000); assert.equal(m.result, 1800000);
  assert.equal(m.income_count, 2); assert.equal(m.expense_count, 2);
  // edit -> automatic update
  await api('PUT', `/transactions/${e2.body.id}`, { date: '2026-02-01', amount: 300000, category_id: ce, payment_method: 'card' });
  const m1 = (await api('GET', '/bilan/monthly?scope=company&year=2026&month=1')).body;
  assert.equal(m1.expense, 1000000); assert.equal(m1.result, 2000000);
  const a = (await api('GET', '/bilan/annual?scope=company&year=2026')).body;
  assert.equal(a.months[0].result, 2000000); assert.equal(a.months[1].expense, 300000);
  assert.equal(a.income, 3000000); assert.equal(a.expense, 1300000); assert.equal(a.result, 1700000);
  // delete -> automatic update
  await api('DELETE', `/transactions/${e2.body.id}`);
  assert.equal((await api('GET', '/bilan/annual?scope=company&year=2026')).body.expense, 1000000);
});

test('strict separation company / personal', async () => {
  const pe = await cat('personal', 'expense'), ce = await cat('company', 'expense');
  await api('POST', '/transactions', { scope: 'personal', kind: 'expense', date: '2026-01-05', amount: 50000, category_id: pe });
  // a company category cannot be used for a personal operation
  assert.equal((await api('POST', '/transactions', { scope: 'personal', kind: 'expense', date: '2026-01-05', amount: 100, category_id: ce })).body.error, 'category_mismatch');
  const c = (await api('GET', '/bilan/monthly?scope=company&year=2026&month=1')).body;
  const p = (await api('GET', '/bilan/monthly?scope=personal&year=2026&month=1')).body;
  assert.equal(c.expense, 1000000); assert.equal(p.expense, 50000);
  const d = (await api('GET', '/dashboard?year=2026&month=1')).body;
  assert.equal(d.company.month.expense, 1000000); assert.equal(d.personal.month.expense, 50000);
  // a personal bank account cannot be used for a company operation
  const pb = (await api('POST', '/bank-accounts', { scope: 'personal', name: 'CIH perso', opening_balance: 0, opening_date: '2026-01-01' })).body;
  assert.equal((await api('POST', '/transactions', { scope: 'company', kind: 'expense', date: '2026-01-05', amount: 100, bank_account_id: pb.id })).body.error, 'bank_scope_mismatch');
  // scope cannot be changed by an update
  const t = (await api('POST', '/transactions', { scope: 'personal', kind: 'income', date: '2026-01-05', amount: 100 })).body;
  const u = (await api('PUT', `/transactions/${t.id}`, { scope: 'company', date: '2026-01-05', amount: 100 })).body;
  assert.equal(u.scope, 'personal');
  await api('DELETE', `/transactions/${t.id}`);
});

test('invoices: status, partial payment, no double counting', async () => {
  const inv = (await api('POST', '/invoices', { direction: 'out', number: 'F-2026-001', date: '2026-03-01', party: 'Client B',
    items: [{ description: 'Tournage', quantity: 2, unit_price: 500000 }, { description: 'Montage', quantity: 1, unit_price: 200000 }] })).body;
  assert.equal(inv.total, 1200000); assert.equal(inv.status, 'unpaid');
  // creating an invoice does NOT create income
  assert.equal((await api('GET', '/bilan/monthly?scope=company&year=2026&month=3')).body.income, 0);
  const p1 = await api('POST', `/invoices/${inv.id}/pay`, { amount: 700000, date: '2026-03-10', payment_method: 'transfer' });
  assert.equal(p1.status, 200); assert.equal(p1.body.kind, 'income'); assert.equal(p1.body.invoice_number, 'F-2026-001');
  assert.equal((await api('GET', `/invoices/${inv.id}`)).body.status, 'partial');
  // overpay refused
  const over = await api('POST', `/invoices/${inv.id}/pay`, { amount: 600000, date: '2026-03-11' });
  assert.equal(over.body.error, 'invoice_overpaid'); assert.equal(over.body.remaining, 500000);
  await api('POST', `/invoices/${inv.id}/pay`, { amount: 500000, date: '2026-03-12' });
  const done = (await api('GET', `/invoices/${inv.id}`)).body;
  assert.equal(done.status, 'paid'); assert.equal(done.payments.length, 2);
  assert.equal((await api('GET', '/bilan/monthly?scope=company&year=2026&month=3')).body.income, 1200000);
  // manual tx with same invoice number -> duplicate warning (409)
  const dup = await api('POST', '/transactions', { scope: 'company', kind: 'income', date: '2026-03-15', amount: 1200000, invoice_number: 'F-2026-001' });
  assert.equal(dup.status, 409); assert.equal(dup.body.error, 'duplicate_invoice_number');
  // supplier invoice paid immediately -> expense
  const sup = (await api('POST', '/invoices', { direction: 'in', number: 'FR-77', date: '2026-03-05', party: 'Fournisseur',
    items: [{ description: 'Location caméra', quantity: 3, unit_price: 100000 }], pay_now: { payment_method: 'cash' } })).body;
  assert.equal(sup.status, 'paid');
  const m = (await api('GET', '/bilan/monthly?scope=company&year=2026&month=3')).body;
  assert.equal(m.expense, 300000); assert.equal(m.result, 900000);
  // an incoming invoice cannot be linked to an income
  assert.equal((await api('POST', '/transactions', { scope: 'company', kind: 'income', date: '2026-03-15', amount: 1, invoice_id: sup.id })).body.error, 'invoice_kind_mismatch');
  // duplicate invoice number refused
  assert.equal((await api('POST', '/invoices', { direction: 'out', number: 'F-2026-001', date: '2026-03-01', items: [{ quantity: 1, unit_price: 1 }] })).status, 409);
});

test('TVA: HT / TVA / TTC per line, payments on TTC, TVA summary', async () => {
  const inv = (await api('POST', '/invoices', { direction: 'out', number: 'F-TVA-1', date: '2026-06-10', party: 'Client TVA',
    items: [{ description: 'Tournage', quantity: 2, unit_price: 500000, tva_rate: 20 }, { description: 'Transport', quantity: 1, unit_price: 100000, tva_rate: 10 }] })).body;
  assert.equal(inv.total_ht, 1100000); assert.equal(inv.total_tva, 210000); assert.equal(inv.total, 1310000);
  assert.deepEqual(inv.tva_breakdown.map((r) => [r.rate, r.base, r.tva]), [[10, 100000, 10000], [20, 1000000, 200000]]);
  // paying the HT amount leaves the TVA outstanding
  await api('POST', `/invoices/${inv.id}/pay`, { amount: 1100000, date: '2026-06-15' });
  const p = (await api('GET', `/invoices/${inv.id}`)).body;
  assert.equal(p.status, 'partial'); assert.equal(p.remaining, 210000);
  await api('POST', `/invoices/${inv.id}/pay`, { amount: 210000, date: '2026-06-16' });
  assert.equal((await api('GET', `/invoices/${inv.id}`)).body.status, 'paid');
  assert.equal((await api('GET', '/bilan/monthly?scope=company&year=2026&month=6')).body.income, 1310000);
  // supplier invoice: deductible TVA
  await api('POST', '/invoices', { direction: 'in', number: 'FR-TVA', date: '2026-06-12', items: [{ quantity: 1, unit_price: 300000, tva_rate: 20 }] });
  const tv = (await api('GET', '/tva?from=2026-06-01&to=2026-06-30')).body;
  assert.equal(tv.collected, 210000); assert.equal(tv.deductible, 60000); assert.equal(tv.due, 150000);
  // invalid rate refused; no rate = 0 %
  assert.equal((await api('POST', '/invoices', { direction: 'out', number: 'F-TVA-X', date: '2026-06-10', items: [{ quantity: 1, unit_price: 100, tva_rate: 150 }] })).body.error, 'invalid_tva_rate');
  const r = (await api('GET', '/reports/invoices?from=2026-06-01&to=2026-06-30')).body;
  assert.equal(r.sections[1].footer.tva, 150000);
});

test('bank accounts: balances, deposits, withdrawals, transfers, ledger', async () => {
  const cb = (await api('POST', '/bank-accounts', { scope: 'company', name: 'Attijari Pro', bank_name: 'Attijariwafa', account_number: '007780000123456789012345', opening_balance: 1000000, opening_date: '2026-01-01' })).body;
  assert.equal(cb.balance, 1000000); assert.equal(cb.account_number_masked, '•••• 2345');
  await api('POST', '/transactions', { scope: 'company', kind: 'income', date: '2026-04-01', amount: 500000, bank_account_id: cb.id, payment_method: 'transfer' });
  await api('POST', '/transactions', { scope: 'company', kind: 'expense', date: '2026-04-02', amount: 200000, bank_account_id: cb.id, payment_method: 'card' });
  await api('POST', `/bank-accounts/${cb.id}/movements`, { type: 'deposit', amount: 100000, date: '2026-04-03' });
  await api('POST', `/bank-accounts/${cb.id}/movements`, { type: 'withdrawal', amount: 50000, date: '2026-04-04' });
  const pb = (await api('GET', '/bank-accounts')).body.find((a) => a.scope === 'personal');
  await api('POST', '/bank-transfer', { from_account_id: cb.id, to_account_id: pb.id, amount: 300000, date: '2026-04-05' });
  const accs = (await api('GET', '/bank-accounts')).body;
  assert.equal(accs.find((a) => a.id === cb.id).balance, 1000000 + 500000 - 200000 + 100000 - 50000 - 300000);
  assert.equal(accs.find((a) => a.id === pb.id).balance, 300000);
  // a transfer is not income / expense
  assert.equal((await api('GET', '/bilan/monthly?scope=personal&year=2026&month=4')).body.income, 0);
  const l = (await api('GET', `/bank-accounts/${cb.id}?from=2026-04-02&to=2026-04-30`)).body;
  assert.equal(l.opening, 1500000); assert.equal(l.closing, 1050000); assert.equal(l.rows.length, 4);
  // account number is stored encrypted
  const Database = require('better-sqlite3');
  const raw = new Database(path.join(dir, 'rachid-finance.sqlite'), { readonly: true }).prepare('SELECT account_number_enc FROM bank_accounts WHERE id = ?').get(cb.id);
  assert.ok(!raw.account_number_enc.includes('0077800'));
});

test('bank statement import: matching avoids duplicates', async () => {
  const cb = (await api('GET', '/bank-accounts')).body.find((a) => a.name === 'Attijari Pro');
  const csv = 'Date;Libellé;Débit;Crédit\n01/04/2026;VIR CLIENT;;5 000,00\n02/04/2026;CB ACHAT;2 000,00;\n06/04/2026;FRAIS TENUE;45,50;\n07/04/2026;VERSEMENT;;1 234,56\n';
  const fd = new FormData(); fd.append('file', new Blob([csv], { type: 'text/csv' }), 'releve.csv');
  const pv = (await api('POST', `/bank-accounts/${cb.id}/import/preview`, undefined, { form: fd })).body;
  assert.equal(pv.summary.valid, 4); assert.equal(pv.summary.matched, 2); assert.equal(pv.summary.new, 2);
  const decisions = pv.lines.map((l) => ({ ...l, action: l.status === 'matched' ? 'link' : (l.amount < 0 ? 'transaction' : 'movement'), match_id: l.match && l.match.id, match_type: l.match && l.match.type }));
  const c = (await api('POST', `/bank-accounts/${cb.id}/import/commit`, { decisions })).body;
  assert.deepEqual(c, { linked: 2, transactions: 1, movements: 1, skipped: 0 });
  // importing the same file again: everything recognised as already imported
  const fd2 = new FormData(); fd2.append('file', new Blob([csv], { type: 'text/csv' }), 'releve.csv');
  const pv2 = (await api('POST', `/bank-accounts/${cb.id}/import/preview`, undefined, { form: fd2 })).body;
  assert.equal(pv2.summary.imported, 4);
  const c2 = (await api('POST', `/bank-accounts/${cb.id}/import/commit`, { decisions })).body;
  assert.equal(c2.skipped, 4);
});

test('documents are encrypted at rest and linked to operations', async () => {
  const t = (await api('GET', '/transactions?scope=company&kind=income&limit=1')).body.rows[0];
  const fd = new FormData();
  fd.append('files', new Blob(['%PDF-1.4 facture test'], { type: 'application/pdf' }), 'facture.pdf');
  fd.append('transaction_id', t.id); fd.append('doc_type', 'invoice');
  const up = (await api('POST', '/documents', undefined, { form: fd })).body;
  assert.equal(up.length, 1);
  const disk = fs.readFileSync(path.join(dir, 'documents', up[0].stored_name));
  assert.ok(!disk.toString().includes('facture test'));
  const r = await api('GET', `/documents/${up[0].id}/file`, undefined, { raw: true });
  assert.equal(await r.text(), '%PDF-1.4 facture test');
  assert.equal((await api('GET', `/transactions/${t.id}`)).body.documents.length, 1);
  assert.equal((await api('GET', `/documents?q=${encodeURIComponent(t.ref)}`)).body.length, 1);
  const bad = new FormData(); bad.append('files', new Blob(['x'], { type: 'application/x-msdownload' }), 'a.exe');
  assert.equal((await api('POST', '/documents', undefined, { form: bad })).body.error, 'file_type_not_allowed');
});

test('search & filters', async () => {
  const r = (await api('GET', '/transactions?from=2026-01-01&to=2026-03-31&scope=company')).body;
  assert.ok(r.rows.every((t) => t.scope === 'company' && t.date >= '2026-01-01' && t.date <= '2026-03-31'));
  assert.equal((await api('GET', '/transactions?invoice_number=F-2026-001')).body.rows.length, 2);
  assert.ok((await api('GET', '/transactions?party=Client%20A')).body.rows.length >= 1);
  assert.equal((await api('GET', '/transactions?payment_method=check&scope=company')).body.totals.income, 1000000);
  assert.ok((await api('GET', '/transactions?min=1000000&max=2000000')).body.rows.every((t) => t.amount >= 1000000 && t.amount <= 2000000));
});

test('reports: json, xlsx, csv for every type', async () => {
  const types = ['company-income', 'company-expense', 'company-monthly', 'company-annual', 'personal-income', 'personal-expense', 'personal-monthly', 'personal-annual', 'bank', 'all', 'invoices'];
  for (const t of types) {
    const j = await api('GET', `/reports/${t}?year=2026&month=1`);
    assert.equal(j.status, 200, t); assert.ok(j.body.sections.length, t);
    const x = await api('GET', `/reports/${t}?year=2026&month=1&format=xlsx`, undefined, { raw: true });
    assert.equal(x.status, 200); assert.equal((await x.arrayBuffer()).byteLength > 1000, true);
    const c = await api('GET', `/reports/${t}?year=2026&month=1&format=csv`, undefined, { raw: true });
    assert.match(await c.text(), /RACHID FINANCE/);
  }
  const a = (await api('GET', '/reports/company-annual?year=2026')).body;
  assert.equal(a.summary[2].value, (await api('GET', '/bilan/annual?scope=company&year=2026')).body.result);
});

test('encrypted backup export + restore, password change', async () => {
  assert.equal((await api('POST', '/backups/export', { password: 'bad-password' })).body.error, 'wrong_current_password');
  const r = await api('POST', '/backups/export', { password: 'secret-pass-1' }, { raw: true });
  const buf = Buffer.from(await r.arrayBuffer());
  assert.equal(buf.subarray(0, 5).toString(), 'RFBK1');
  const before = (await api('GET', '/bilan/annual?scope=company&year=2026')).body.result;
  await api('POST', '/transactions', { scope: 'company', kind: 'expense', date: '2026-05-01', amount: 99999 });
  const fd = new FormData(); fd.append('file', new Blob([buf]), 'b.rfbackup'); fd.append('password', 'nope-nope');
  assert.equal((await api('POST', '/backups/restore', undefined, { form: fd })).body.error, 'wrong_backup_password');
  const fd2 = new FormData(); fd2.append('file', new Blob([buf]), 'b.rfbackup'); fd2.append('password', 'secret-pass-1');
  assert.equal((await api('POST', '/backups/restore', undefined, { form: fd2 })).body.ok, true);
  await api('POST', '/auth/login', { username: 'rachid', password: 'secret-pass-1' });
  assert.equal((await api('GET', '/bilan/annual?scope=company&year=2026')).body.result, before);
  // documents still readable after restore
  const docs = (await api('GET', '/documents')).body;
  assert.equal(await (await api('GET', `/documents/${docs[0].id}/file`, undefined, { raw: true })).text(), '%PDF-1.4 facture test');
  assert.ok((await api('GET', '/backups')).body.length >= 1);
  // password change
  assert.equal((await api('POST', '/auth/password', { current: 'x', password: 'new-password-2' })).body.error, 'wrong_current_password');
  assert.equal((await api('POST', '/auth/password', { current: 'secret-pass-1', password: 'new-password-2' })).body.ok, true);
  await api('POST', '/auth/logout'); cookie = '';
  assert.equal((await api('POST', '/auth/login', { password: 'secret-pass-1' })).status, 401);
  assert.equal((await api('POST', '/auth/login', { password: 'new-password-2' })).status, 200);
});

test('dashboard: previous periods for change %', async () => {
  const d = (await api('GET', '/dashboard?year=2026&month=2')).body;
  assert.deepEqual(d.prev_month, { year: 2026, month: 1 });
  assert.equal(d.company.prev_month.income, (await api('GET', '/bilan/monthly?scope=company&year=2026&month=1')).body.income);
  assert.equal(d.company.prev_year.income, 0);
  assert.equal(typeof d.tva.due, 'number');
  assert.deepEqual((await api('GET', '/dashboard?year=2026&month=1')).body.prev_month, { year: 2025, month: 12 });
});
