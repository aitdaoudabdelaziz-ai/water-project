'use strict';
// التقارير – Rapports (structure commune pour PDF / Excel / CSV)
const ExcelJS = require('exceljs');
const F = require('./finance');
const dbm = require('./db');

const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'ماي', 'يونيو', 'يوليوز', 'غشت', 'شتنبر', 'أكتوبر', 'نونبر', 'دجنبر'];
const MONTHS_FR = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
const PM = { transfer: ['تحويل بنكي', 'Virement'], cash: ['نقداً', 'Espèces'], check: ['شيك', 'Chèque'], card: ['بطاقة بنكية', 'Carte'] };
const SCOPE = { company: ['الشركة', 'Entreprise'], personal: ['الشخصي', 'Personnel'] };
const KIND = { income: ['مدخول', 'Recette'], expense: ['مصروف', 'Dépense'] };
const MV = { deposit: ['إيداع', 'Dépôt'], withdrawal: ['سحب', 'Retrait'], transfer_in: ['تحويل وارد', 'Virement reçu'], transfer_out: ['تحويل صادر', 'Virement émis'], income: KIND.income, expense: KIND.expense };

const TX_COLS = [
  { key: 'ref', ar: 'الرقم', fr: 'N°' },
  { key: 'date', ar: 'التاريخ', fr: 'Date', type: 'date' },
  { key: 'category', ar: 'التصنيف', fr: 'Catégorie' },
  { key: 'party', ar: 'الجهة', fr: 'Tiers' },
  { key: 'description', ar: 'الوصف', fr: 'Description' },
  { key: 'method', ar: 'طريقة الأداء', fr: 'Paiement' },
  { key: 'invoice', ar: 'الفاتورة', fr: 'Facture' },
  { key: 'amount', ar: 'المبلغ', fr: 'Montant', type: 'money' },
];
function txRow(t, withKind = false, withScope = false) {
  return {
    ref: t.ref, date: t.date, category: t.category_ar ? `${t.category_ar} / ${t.category_fr}` : '—',
    party: t.party, description: t.description, method: PM[t.payment_method].join(' / '),
    invoice: t.invoice_number || '', amount: t.kind === 'expense' && withKind ? -t.amount : t.amount,
    kind: KIND[t.kind].join(' / '), scope: SCOPE[t.scope].join(' / '),
  };
}
const money = (key, ar, fr) => ({ key, ar, fr, type: 'money' });

function catSection(cats, kind) {
  const rows = cats.filter((c) => c.kind === kind).map((c) => ({ category: `${c.name_ar} / ${c.name_fr}`, count: c.count, total: c.total }));
  return {
    title_ar: kind === 'income' ? 'المداخيل حسب التصنيف' : 'المصاريف حسب التصنيف',
    title_fr: kind === 'income' ? 'Recettes par catégorie' : 'Dépenses par catégorie',
    columns: [{ key: 'category', ar: 'التصنيف', fr: 'Catégorie' }, { key: 'count', ar: 'العدد', fr: 'Nb', type: 'int' }, money('total', 'المجموع', 'Total')],
    rows, footer: { category: 'المجموع / Total', count: rows.reduce((a, r) => a + r.count, 0), total: rows.reduce((a, r) => a + r.total, 0) },
  };
}
function summary(s) {
  return [
    { ar: 'مجموع المداخيل', fr: 'Total recettes', value: s.income, tone: 'pos', count: s.income_count },
    { ar: 'مجموع المصاريف', fr: 'Total dépenses', value: s.expense, tone: 'neg', count: s.expense_count },
    { ar: 'النتيجة', fr: 'Résultat', value: s.result, tone: s.result >= 0 ? 'pos' : 'neg' },
  ];
}
function periodFrom(q) {
  if (q.from || q.to) {
    const from = q.from && F.isDate(q.from) ? q.from : `${q.year || new Date().getFullYear()}-01-01`;
    const to = q.to && F.isDate(q.to) ? q.to : `${q.year || new Date().getFullYear()}-12-31`;
    return [from, to];
  }
  if (q.month) return F.monthRange(q.year, q.month);
  return F.yearRange(q.year || F.todayMorocco().slice(0, 4));
}

const TYPES = {
  'company-income': ['company', 'income', 'تقرير مداخيل الشركة', 'Rapport des recettes – Entreprise'],
  'company-expense': ['company', 'expense', 'تقرير مصاريف الشركة', 'Rapport des dépenses – Entreprise'],
  'personal-income': ['personal', 'income', 'تقرير المداخيل الشخصية', 'Rapport des recettes personnelles'],
  'personal-expense': ['personal', 'expense', 'تقرير المصاريف الشخصية', 'Rapport des dépenses personnelles'],
};

function build(type, q) {
  const settings = F.getSettings();
  let r;
  if (TYPES[type]) {
    const [scope, kind, ar, fr] = TYPES[type];
    const [from, to] = periodFrom(q);
    const list = F.listTransactions({ scope, kind, from, to, limit: 10000 });
    const cats = F.byCategory(scope, from, to);
    const total = kind === 'income' ? list.totals.income : list.totals.expense;
    r = { title_ar: ar, title_fr: fr, from, to, scope,
      summary: [{ ar: 'المجموع', fr: 'Total', value: total, tone: kind === 'income' ? 'pos' : 'neg' },
        { ar: 'عدد العمليات', fr: 'Nombre d\'opérations', value: list.totals.count, type: 'int' }],
      sections: [catSection(cats, kind), { title_ar: 'تفاصيل العمليات', title_fr: 'Détail des opérations', columns: TX_COLS,
        rows: list.rows.slice().reverse().map((t) => txRow(t)), footer: { ref: 'المجموع / Total', amount: total } }] };
  } else if (type === 'company-monthly' || type === 'personal-monthly') {
    const scope = type.split('-')[0];
    const m = F.monthly(scope, q.year, q.month);
    r = { title_ar: scope === 'company' ? 'التقرير الشهري للشركة' : 'التقرير الشهري الشخصي',
      title_fr: scope === 'company' ? 'Bilan mensuel – Entreprise' : 'Bilan mensuel – Personnel',
      period_ar: `${MONTHS_AR[m.month - 1]} ${m.year}`, period_fr: `${MONTHS_FR[m.month - 1]} ${m.year}`,
      from: m.from, to: m.to, scope, summary: summary(m),
      sections: [catSection(m.categories, 'income'), catSection(m.categories, 'expense'),
        { title_ar: 'تفاصيل العمليات', title_fr: 'Détail des opérations',
          columns: [...TX_COLS.slice(0, 2), { key: 'kind', ar: 'النوع', fr: 'Type' }, ...TX_COLS.slice(2)],
          rows: m.transactions.slice().reverse().map((t) => txRow(t, true)), footer: { ref: 'النتيجة / Résultat', amount: m.result } }],
    };
    if (scope === 'company' && m.invoices.length) {
      r.sections.push({ title_ar: 'الفواتير المرتبطة', title_fr: 'Factures liées', columns: INV_COLS, rows: m.invoices.map(invRow) });
    }
  } else if (type === 'company-annual' || type === 'personal-annual') {
    const scope = type.split('-')[0];
    const a = F.annual(scope, q.year);
    r = { title_ar: scope === 'company' ? 'التقرير السنوي للشركة' : 'التقرير السنوي الشخصي',
      title_fr: scope === 'company' ? 'Bilan annuel – Entreprise' : 'Bilan annuel – Personnel',
      period_ar: `السنة المالية ${a.year}`, period_fr: `Exercice ${a.year}`, from: a.from, to: a.to, scope, summary: summary(a),
      chart: { labels: MONTHS_FR.map((m) => m.slice(0, 4)), income: a.months.map((m) => m.income), expense: a.months.map((m) => m.expense), result: a.months.map((m) => m.result) },
      sections: [{ title_ar: 'جدول الأشهر', title_fr: 'Tableau mensuel',
        columns: [{ key: 'month', ar: 'الشهر', fr: 'Mois' }, { key: 'nb', ar: 'عدد العمليات', fr: 'Nb op.', type: 'int' }, money('income', 'المداخيل', 'Recettes'), money('expense', 'المصاريف', 'Dépenses'), money('result', 'النتيجة', 'Résultat')],
        rows: a.months.map((m) => ({ month: `${MONTHS_AR[m.month - 1]} / ${MONTHS_FR[m.month - 1]}`, nb: m.income_count + m.expense_count, income: m.income, expense: m.expense, result: m.result })),
        footer: { month: 'المجموع / Total', nb: a.income_count + a.expense_count, income: a.income, expense: a.expense, result: a.result } },
      catSection(a.categories, 'income'), catSection(a.categories, 'expense')],
    };
  } else if (type === 'bank') {
    const [from, to] = periodFrom(q);
    const accounts = F.listBankAccounts();
    r = { title_ar: 'تقرير الحسابات البنكية', title_fr: 'Rapport des comptes bancaires', from, to,
      summary: [{ ar: 'رصيد حسابات الشركة', fr: 'Solde comptes entreprise', value: accounts.filter((a) => a.scope === 'company').reduce((s, a) => s + a.balance, 0), tone: 'pos' },
        { ar: 'رصيد الحسابات الشخصية', fr: 'Solde comptes personnels', value: accounts.filter((a) => a.scope === 'personal').reduce((s, a) => s + a.balance, 0), tone: 'pos' }],
      sections: [{ title_ar: 'الحسابات والأرصدة', title_fr: 'Comptes et soldes',
        columns: [{ key: 'name', ar: 'الحساب', fr: 'Compte' }, { key: 'bank', ar: 'البنك', fr: 'Banque' }, { key: 'scope', ar: 'النوع', fr: 'Type' }, { key: 'number', ar: 'الرقم', fr: 'N°' }, money('opening', 'الرصيد الافتتاحي', 'Solde initial'), money('balance', 'الرصيد الحالي', 'Solde actuel')],
        rows: accounts.map((a) => ({ name: a.name, bank: a.bank_name, scope: SCOPE[a.scope].join(' / '), number: a.account_number_masked, opening: a.opening_balance, balance: a.balance })) }],
    };
    for (const a of accounts) {
      const l = F.ledger(a.id, from, to);
      r.sections.push({ title_ar: `حركات: ${a.name}`, title_fr: `Mouvements : ${a.name}`,
        columns: [{ key: 'date', ar: 'التاريخ', fr: 'Date', type: 'date' }, { key: 'type', ar: 'النوع', fr: 'Type' }, { key: 'ref', ar: 'المرجع', fr: 'Réf.' }, { key: 'description', ar: 'الوصف', fr: 'Description' }, money('signed', 'المبلغ', 'Montant'), money('balance', 'الرصيد', 'Solde')],
        rows: [{ date: from, type: 'رصيد البداية / Solde début', balance: l.opening }, ...l.rows.slice().reverse().map((x) => ({ date: x.date, type: MV[x.type].join(' / '), ref: x.ref || '', description: x.description, signed: x.signed, balance: x.balance }))],
        footer: { date: to, type: 'رصيد النهاية / Solde fin', balance: l.closing } });
    }
  } else if (type === 'all') {
    const [from, to] = periodFrom(q);
    const c = F.sums('company', from, to), p = F.sums('personal', from, to);
    const list = F.listTransactions({ from, to, limit: 10000 });
    r = { title_ar: 'التقرير الشامل لجميع العمليات', title_fr: 'Rapport global des opérations', from, to,
      summary: [{ ar: 'نتيجة الشركة', fr: 'Résultat entreprise', value: c.result, tone: c.result >= 0 ? 'pos' : 'neg' },
        { ar: 'النتيجة الشخصية', fr: 'Résultat personnel', value: p.result, tone: p.result >= 0 ? 'pos' : 'neg' }],
      sections: [{ title_ar: 'الملخص (الحسابان منفصلان)', title_fr: 'Synthèse (comptes séparés)',
        columns: [{ key: 'scope', ar: 'الحساب', fr: 'Compte' }, money('income', 'المداخيل', 'Recettes'), money('expense', 'المصاريف', 'Dépenses'), money('result', 'النتيجة', 'Résultat')],
        rows: [{ scope: 'الشركة / Entreprise', ...c }, { scope: 'الشخصي / Personnel', ...p }] },
      ...['company', 'personal'].map((s) => ({ title_ar: `عمليات ${SCOPE[s][0]}`, title_fr: `Opérations – ${SCOPE[s][1]}`,
        columns: [...TX_COLS.slice(0, 2), { key: 'kind', ar: 'النوع', fr: 'Type' }, ...TX_COLS.slice(2)],
        rows: list.rows.filter((t) => t.scope === s).reverse().map((t) => txRow(t, true)),
        footer: { ref: 'النتيجة / Résultat', amount: (s === 'company' ? c : p).result } }))],
    };
  } else if (type === 'invoices') {
    const [from, to] = periodFrom(q);
    const inv = F.listInvoices({ from, to, direction: q.direction || undefined });
    r = { title_ar: 'تقرير الفواتير والضريبة على القيمة المضافة', title_fr: 'Rapport des factures et de la TVA', from, to,
      summary: [{ ar: 'مجموع الفواتير (TTC)', fr: 'Total factures TTC', value: inv.reduce((a, i) => a + i.total, 0) },
        { ar: 'المؤدى', fr: 'Payé', value: inv.reduce((a, i) => a + i.paid, 0), tone: 'pos' },
        { ar: 'المتبقي', fr: 'Reste à payer', value: inv.reduce((a, i) => a + i.remaining, 0), tone: 'neg' }],
      sections: [{ title_ar: 'الفواتير', title_fr: 'Factures', columns: INV_COLS, rows: inv.map(invRow),
        footer: { number: 'المجموع / Total', total_ht: inv.reduce((a, i) => a + i.total_ht, 0), total_tva: inv.reduce((a, i) => a + i.total_tva, 0), total: inv.reduce((a, i) => a + i.total, 0), paid: inv.reduce((a, i) => a + i.paid, 0) } },
        tvaSection(from, to)] };
    const tv = F.tvaSummary(from, to);
    r.summary.push({ ar: 'الضريبة المستحقة (المحصلة − القابلة للخصم)', fr: 'TVA due (collectée − déductible)', value: tv.due, tone: tv.due > 0 ? 'neg' : 'pos' });
  } else {
    throw new F.AppError('unknown_report', 404);
  }
  r.type = type;
  r.generated_at = new Date().toISOString();
  r.company = { trade_name: settings.trade_name, company_name: settings.company_name, owner_name: settings.owner_name,
    address: settings.address, phone: settings.phone, email: settings.email, ice: settings.ice, if_number: settings.if_number, rc: settings.rc };
  return r;
}
function tvaSection(from, to) {
  const t = F.tvaSummary(from, to);
  return { title_ar: 'ملخص الضريبة على القيمة المضافة', title_fr: 'Récapitulatif TVA',
    columns: [{ key: 'type', ar: 'النوع', fr: 'Type' }, { key: 'rate', ar: 'النسبة', fr: 'Taux' }, money('base', 'الأساس (HT)', 'Base HT'), money('tva', 'مبلغ الضريبة', 'Montant TVA')],
    rows: t.rows.map((r) => ({ type: r.direction === 'out' ? 'محصلة / Collectée' : 'قابلة للخصم / Déductible', rate: `${r.rate} %`, base: r.base, tva: r.tva })),
    footer: { type: 'المستحقة / TVA due', tva: t.due } };
}
const STATUS = { paid: 'مؤداة / Payée', partial: 'مؤداة جزئياً / Partielle', unpaid: 'غير مؤداة / Impayée' };
const INV_COLS = [{ key: 'number', ar: 'رقم الفاتورة', fr: 'N° facture' }, { key: 'date', ar: 'التاريخ', fr: 'Date', type: 'date' },
  { key: 'direction', ar: 'النوع', fr: 'Type' }, { key: 'party', ar: 'الزبون / المورد', fr: 'Client / Fournisseur' },
  money('total_ht', 'المبلغ دون رسوم', 'Total HT'), money('total_tva', 'الضريبة على القيمة المضافة', 'TVA'), money('total', 'المبلغ مع الرسوم', 'Total TTC'),
  money('paid', 'المؤدى', 'Payé'), { key: 'status', ar: 'الحالة', fr: 'Statut' }];
const invRow = (i) => ({ number: i.number, date: i.date, direction: i.direction === 'out' ? 'صادرة / Émise' : 'واردة / Reçue', party: i.party, total_ht: i.total_ht, total_tva: i.total_tva, total: i.total, paid: i.paid, status: STATUS[i.status] });

// ---------- Excel ----------
async function toXlsx(r) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'RACHID FINANCE';
  const ws = wb.addWorksheet('Rapport', { views: [{ rightToLeft: true }] });
  ws.addRow(['RACHID FINANCE']).font = { bold: true, size: 16, color: { argb: 'FF0B2545' } };
  ws.addRow([`${r.title_ar} — ${r.title_fr}`]).font = { bold: true, size: 13 };
  ws.addRow([`${r.period_ar || ''} ${r.period_fr ? '— ' + r.period_fr : ''}`.trim() || `${r.from} → ${r.to}`]);
  ws.addRow([]);
  for (const s of r.summary) {
    const row = ws.addRow([`${s.ar} / ${s.fr}`, s.type === 'int' ? s.value : s.value / 100]);
    if (s.type !== 'int') row.getCell(2).numFmt = '#,##0.00 "DH"';
    row.font = { bold: true };
  }
  for (const sec of r.sections) {
    ws.addRow([]);
    ws.addRow([`${sec.title_ar} — ${sec.title_fr}`]).font = { bold: true, size: 12, color: { argb: 'FF1D4ED8' } };
    const hr = ws.addRow(sec.columns.map((c) => `${c.ar} / ${c.fr}`));
    hr.eachCell((c) => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B2545' } }; });
    const add = (o, bold) => {
      const row = ws.addRow(sec.columns.map((c) => (o[c.key] == null ? '' : c.type === 'money' ? o[c.key] / 100 : o[c.key])));
      sec.columns.forEach((c, k) => { if (c.type === 'money') row.getCell(k + 1).numFmt = '#,##0.00'; });
      if (bold) row.font = { bold: true };
    };
    sec.rows.forEach((o) => add(o));
    if (sec.footer) add(sec.footer, true);
  }
  ws.columns.forEach((c) => { c.width = 22; });
  return wb.xlsx.writeBuffer();
}
function toCsv(r) {
  const esc = (v) => { const s = v == null ? '' : String(v); return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const lines = [['RACHID FINANCE'], [`${r.title_ar} / ${r.title_fr}`], [r.from, r.to], []];
  for (const s of r.summary) lines.push([`${s.ar} / ${s.fr}`, s.type === 'int' ? s.value : (s.value / 100).toFixed(2)]);
  for (const sec of r.sections) {
    lines.push([], [`${sec.title_ar} / ${sec.title_fr}`], sec.columns.map((c) => `${c.ar} / ${c.fr}`));
    for (const o of [...sec.rows, ...(sec.footer ? [sec.footer] : [])]) {
      lines.push(sec.columns.map((c) => (o[c.key] == null ? '' : c.type === 'money' ? (o[c.key] / 100).toFixed(2) : o[c.key])));
    }
  }
  return '﻿' + lines.map((l) => l.map(esc).join(';')).join('\r\n');
}

// Full data export (all tables) as Excel
async function exportAllXlsx() {
  const db = dbm.get();
  const wb = new ExcelJS.Workbook();
  const sheet = (name, rows) => {
    const ws = wb.addWorksheet(name);
    if (!rows.length) return;
    ws.columns = Object.keys(rows[0]).map((k) => ({ header: k, key: k, width: 18 }));
    rows.forEach((r) => ws.addRow(r));
    ws.getRow(1).font = { bold: true };
  };
  sheet('transactions', db.prepare(`SELECT t.ref, t.scope, t.kind, t.date, t.amount/100.0 amount, c.name_ar category_ar, c.name_fr category_fr,
    t.party, t.description, t.payment_method, t.invoice_number, b.name bank_account, t.notes FROM transactions t
    LEFT JOIN categories c ON c.id=t.category_id LEFT JOIN bank_accounts b ON b.id=t.bank_account_id ORDER BY t.date`).all());
  sheet('invoices', db.prepare('SELECT direction, number, date, due_date, party, total_ht/100.0 total_ht, total_tva/100.0 total_tva, total/100.0 total_ttc, payment_method, notes FROM invoices ORDER BY date').all());
  sheet('bank_accounts', F.listBankAccounts().map((a) => ({ scope: a.scope, name: a.name, bank: a.bank_name, number: a.account_number, opening: a.opening_balance / 100, opening_date: a.opening_date, balance: a.balance / 100 })));
  sheet('bank_movements', db.prepare('SELECT b.name account, m.type, m.date, m.amount/100.0 amount, m.description FROM bank_movements m JOIN bank_accounts b ON b.id=m.bank_account_id ORDER BY m.date').all());
  sheet('categories', db.prepare('SELECT scope, kind, name_ar, name_fr, archived FROM categories').all());
  return wb.xlsx.writeBuffer();
}

module.exports = { build, toXlsx, toCsv, exportAllXlsx, MONTHS_AR, MONTHS_FR };
