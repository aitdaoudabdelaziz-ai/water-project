'use strict';
// استيراد كشوفات الحساب البنكي – Import des relevés bancaires (CSV / Excel)
const crypto = require('crypto');
const ExcelJS = require('exceljs');
const dbm = require('./db');
const F = require('./finance');

function parseCsv(text) {
  text = text.replace(/^﻿/, '');
  const firstLine = text.split(/\r?\n/)[0] || '';
  const delim = [';', ',', '\t'].map((d) => [d, firstLine.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === delim) { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cur); rows.push(row); row = []; cur = '';
    } else cur += ch;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows.filter((r) => r.some((c) => String(c).trim() !== ''));
}

async function parseXlsx(buf) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const ws = wb.worksheets[0];
  const rows = [];
  ws.eachRow({ includeEmpty: false }, (r) => {
    const vals = [];
    for (let c = 1; c <= ws.columnCount; c++) {
      let v = r.getCell(c).value;
      if (v && typeof v === 'object') {
        if (v instanceof Date) v = v.toISOString().slice(0, 10);
        else if ('result' in v) v = v.result;
        else if ('text' in v) v = v.text;
        else if (v.richText) v = v.richText.map((x) => x.text).join('');
      }
      vals.push(v == null ? '' : v);
    }
    rows.push(vals);
  });
  return rows;
}

function parseAmount(v) {
  if (typeof v === 'number') return Math.round(v * 100);
  let s = String(v || '').replace(/[\s ]/g, '').replace(/(DH|MAD|DHS|درهم)/gi, '');
  if (!s) return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (s.endsWith('-')) { neg = true; s = s.slice(0, -1); }
  const lc = s.lastIndexOf(','), ld = s.lastIndexOf('.');
  if (lc > ld) s = s.replace(/\./g, '').replace(',', '.'); else s = s.replace(/,/g, '');
  const n = Number(s);
  if (!isFinite(n)) return null;
  return Math.round((neg ? -n : n) * 100);
}
function parseDate(v) {
  if (typeof v === 'number' && v > 20000 && v < 80000) { // Excel serial
    return new Date(Date.UTC(1899, 11, 30) + v * 86400000).toISOString().slice(0, 10);
  }
  const s = String(v || '').trim();
  let m;
  if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/))) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/))) {
    const y = m[3].length === 2 ? '20' + m[3] : m[3];
    return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  return null;
}

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
function guessMapping(headers) {
  const h = headers.map(norm);
  const find = (re) => { const i = h.findIndex((x) => re.test(x)); return i >= 0 ? i : null; };
  return {
    date: find(/date|تاريخ|jour/),
    label: find(/libel|description|label|operation|البيان|الوصف|designation|motif|details/),
    debit: find(/debit|مدين|sortie|retrait/),
    credit: find(/credit|دائن|entree|versement/),
    amount: find(/montant|amount|المبلغ|somme/),
  };
}

async function readFile(file) {
  const name = (file.originalname || '').toLowerCase();
  if (name.endsWith('.xlsx') || file.mimetype.includes('spreadsheetml')) return parseXlsx(file.buffer);
  if (name.endsWith('.xls')) throw new F.AppError('xls_not_supported');
  return parseCsv(file.buffer.toString('utf8'));
}

function rowHash(accountId, r) {
  return crypto.createHash('sha256').update(`${accountId}|${r.date}|${r.amount}|${r.label}`).digest('hex').slice(0, 32);
}

// Build preview: parsed lines + match status against existing records
function buildPreview(accountId, table, mapping) {
  const acc = F.getBankAccount(accountId);
  const headers = (table[0] || []).map((x) => String(x));
  const map = mapping && Object.keys(mapping).length ? mapping : guessMapping(headers);
  const idx = (k) => (map[k] === '' || map[k] == null ? null : Number(map[k]));
  const used = new Set();
  const db = dbm.get();
  const lines = [];
  table.slice(1).forEach((r, i) => {
    const date = idx('date') != null ? parseDate(r[idx('date')]) : null;
    let amount = null;
    if (idx('amount') != null) amount = parseAmount(r[idx('amount')]);
    else {
      const d = idx('debit') != null ? parseAmount(r[idx('debit')]) : null;
      const c = idx('credit') != null ? parseAmount(r[idx('credit')]) : null;
      if (c) amount = Math.abs(c); else if (d) amount = -Math.abs(d);
    }
    const label = idx('label') != null ? String(r[idx('label')] || '').trim().slice(0, 300) : '';
    if (!date || !amount) { lines.push({ line: i + 2, valid: false, raw: r.map(String) }); return; }
    const line = { line: i + 2, valid: true, date, amount, label };
    line.hash = rowHash(accountId, line);
    const dupe = db.prepare('SELECT 1 FROM transactions WHERE import_hash = ? UNION SELECT 1 FROM bank_movements WHERE import_hash = ?').get(line.hash, line.hash);
    if (dupe) { line.status = 'imported'; lines.push(line); return; }
    // match: same scope, same direction, same amount, ±3 days, either on this account or with no account yet
    const kind = amount > 0 ? 'income' : 'expense';
    const cands = db.prepare(`SELECT id, ref, date, amount, party, description, bank_account_id FROM transactions
      WHERE scope = ? AND kind = ? AND amount = ? AND (bank_account_id = ? OR bank_account_id IS NULL)
      AND import_hash IS NULL AND ABS(julianday(date) - julianday(?)) <= 3 ORDER BY ABS(julianday(date) - julianday(?))`)
      .all(acc.scope, kind, Math.abs(amount), accountId, date, date).filter((c) => !used.has('t' + c.id));
    const mvType = amount > 0 ? ['deposit', 'transfer_in'] : ['withdrawal', 'transfer_out'];
    const mvs = cands.length ? [] : db.prepare(`SELECT id, date, amount, description, type FROM bank_movements
      WHERE bank_account_id = ? AND amount = ? AND type IN (?,?) AND import_hash IS NULL AND ABS(julianday(date) - julianday(?)) <= 3`)
      .all(accountId, Math.abs(amount), ...mvType, date).filter((c) => !used.has('m' + c.id));
    if (cands[0]) { used.add('t' + cands[0].id); line.status = 'matched'; line.match = { type: 'tx', ...cands[0] }; }
    else if (mvs[0]) { used.add('m' + mvs[0].id); line.status = 'matched'; line.match = { type: 'mv', ...mvs[0] }; }
    else line.status = 'new';
    lines.push(line);
  });
  return { account: acc, headers, mapping: map, lines, summary: {
    total: lines.length, valid: lines.filter((l) => l.valid).length,
    new: lines.filter((l) => l.status === 'new').length, matched: lines.filter((l) => l.status === 'matched').length,
    imported: lines.filter((l) => l.status === 'imported').length,
  } };
}

// decisions: [{hash, date, amount, label, action: 'skip'|'link'|'transaction'|'movement', match_id, match_type, category_id}]
function commit(accountId, decisions) {
  const acc = F.getBankAccount(accountId);
  const db = dbm.get();
  const out = { linked: 0, transactions: 0, movements: 0, skipped: 0 };
  db.transaction(() => {
    for (const d of decisions || []) {
      if (!d || !d.hash || d.action === 'skip') { out.skipped++; continue; }
      const exists = db.prepare('SELECT 1 FROM transactions WHERE import_hash = ? UNION SELECT 1 FROM bank_movements WHERE import_hash = ?').get(d.hash, d.hash);
      if (exists) { out.skipped++; continue; }
      const amount = Number(d.amount);
      if (!Number.isInteger(amount) || amount === 0 || !F.isDate(d.date)) { out.skipped++; continue; }
      if (d.action === 'link') {
        if (d.match_type === 'mv') db.prepare('UPDATE bank_movements SET import_hash = ? WHERE id = ? AND bank_account_id = ?').run(d.hash, d.match_id, accountId);
        else db.prepare('UPDATE transactions SET import_hash = ?, bank_account_id = ? WHERE id = ? AND scope = ?').run(d.hash, accountId, d.match_id, acc.scope);
        out.linked++;
      } else if (d.action === 'transaction') {
        F.createTransaction({
          scope: acc.scope, kind: amount > 0 ? 'income' : 'expense', date: d.date, amount: Math.abs(amount),
          category_id: d.category_id || null, description: F.str(d.label, 300), payment_method: 'transfer',
          bank_account_id: accountId, notes: 'مستورد من كشف الحساب – Importé du relevé',
        }, { allowDuplicate: true, import_hash: d.hash });
        out.transactions++;
      } else if (d.action === 'movement') {
        F.addMovement(accountId, { type: amount > 0 ? 'deposit' : 'withdrawal', amount: Math.abs(amount), date: d.date,
          description: d.label, payment_method: 'transfer' }, d.hash);
        out.movements++;
      } else out.skipped++;
    }
  })();
  return out;
}

module.exports = { readFile, buildPreview, commit, parseCsv, parseAmount, parseDate, guessMapping };
