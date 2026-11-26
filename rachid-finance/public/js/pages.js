// الصفحات: الرئيسية، العمليات، الحساب الشهري والسنوي، البحث
import {
  state, t, L, LL, esc, money, moneyHtml, toCents, fdate, GET, qs, $, on, icon, options, cats, catName, monthName,
  monthPair, yearOptions, monthOptions, PM, field, download, saveBlob, today,
} from './core.js';
import { kpi, tone, pageHead, empty, txTable, txForm, periodBar, barChart, lineChart, shortMonths, colors, catBreakdown, statusBadge } from './components.js';
import { reroute } from './app.js';

const cur = () => { const d = state.today || today(); return { y: Number(d.slice(0, 4)), m: Number(d.slice(5, 7)) }; };
const go = (hash) => { location.hash = hash; };

// ======================= Dashboard =======================
export async function dashboard(el, m, q) {
  const c = cur();
  const year = Number(q.year) || c.y, month = Number(q.month) || c.m;
  const mode = q.view === 'year' ? 'year' : 'month';
  const d = await GET('/dashboard' + qs({ year, month }));
  const P = (s) => d[s][mode];
  const [mAr, mFr] = monthPair(month);
  const periodLabel = mode === 'month' ? (state.lang === 'ar' ? `${mAr} ${year}` : `${mFr} ${year}`) : String(year);
  el.innerHTML = `
    ${pageHead('dashboard', { sub: `${esc(t('slogan'))}` , actions: `
      <div class="seg" role="tablist">
        <a class="${mode === 'month' ? 'on' : ''}" href="#/?view=month&year=${year}&month=${month}">${L('view_month')}</a>
        <a class="${mode === 'year' ? 'on' : ''}" href="#/?view=year&year=${year}&month=${month}">${L('view_year')}</a></div>
      <div class="pb-slot"></div>` })}
    <div class="kpis4">
      ${kpi('company_total_income', P('company').income, 'pos', `${esc(periodLabel)} · ${P('company').income_count} ${esc(t('ops'))}`, 'building')}
      ${kpi('company_total_expense', P('company').expense, 'neg', `${esc(periodLabel)} · ${P('company').expense_count} ${esc(t('ops'))}`, 'building')}
      ${kpi('personal_total_income', P('personal').income, 'pos', `${esc(periodLabel)} · ${P('personal').income_count} ${esc(t('ops'))}`, 'user')}
      ${kpi('personal_total_expense', P('personal').expense, 'neg', `${esc(periodLabel)} · ${P('personal').expense_count} ${esc(t('ops'))}`, 'user')}
    </div>
    <div class="two">
      ${['company', 'personal'].map((s) => `<section class="card sec sc-${s}">
        <div class="sec-h">${icon(s === 'company' ? 'building' : 'user', 22)}<div>${L(s)}</div>
          <a class="btn ghost sm" href="#/${s}/${mode === 'month' ? 'monthly' : 'annual'}?year=${year}&month=${month}">${L('open_bilan')}</a></div>
        <div class="sec-res"><span>${L(mode === 'month' ? 'monthly_result' : 'annual_result')}</span><b class="${tone(P(s).result)}">${moneyHtml(P(s).result, { sign: true })}</b></div>
        <div class="sec-split"><div><small>${esc(LL('income'))}</small>${moneyHtml(P(s).income)}</div><div><small>${esc(LL('expense'))}</small>${moneyHtml(P(s).expense)}</div></div>
        <div class="sec-links">${(s === 'company' ? [['income', 'company_income'], ['expense', 'company_expense'], ['invoices', 'invoices_short'], ['monthly', 'monthly'], ['annual', 'annual']]
    : [['income', 'personal_income'], ['expense', 'personal_expense'], ['monthly', 'monthly'], ['annual', 'annual']]).map(([p, k]) => `<a href="#/${s}/${p}">${esc(t(k))}</a>`).join('')}</div>
      </section>`).join('')}
    </div>
    <div class="two wide-first">
      <section class="card"><div class="card-h"><h2>${L('evolution')} · ${year}</h2>
        <div class="seg sm" id="chartSeg"><button class="on" data-s="company">${esc(t('company_short'))}</button><button data-s="personal">${esc(t('personal_short'))}</button></div></div>
        <div class="chart-box"><canvas id="evo"></canvas></div></section>
      <section class="card"><div class="card-h"><h2>${L('bank_balances')}</h2><a class="link" href="#/bank">${esc(t('see_all'))}</a></div>
        ${d.banks.filter((b) => !b.archived).length ? `<ul class="bank-mini">${d.banks.filter((b) => !b.archived).map((b) => `<li><a href="#/bank/${b.id}">
          <span class="chip sc-${b.scope}">${esc(t(b.scope === 'company' ? 'company_short' : 'personal_short'))}</span>
          <span class="bm-name">${esc(b.name)}<small>${esc(b.bank_name)}</small></span><b class="${tone(b.balance)}">${moneyHtml(b.balance)}</b></a></li>`).join('')}</ul>`
    : `<p class="muted">${L('no_accounts')}</p><a class="btn ghost sm" href="#/bank">${icon('plus', 16)} ${esc(t('new_account'))}</a>`}
        <div class="inv-alerts">
          <a href="#/company/invoices?direction=out&status=open" class="ia pos"><span>${L('receivables')}</span><b>${d.receivables.count} · ${moneyHtml(d.receivables.amount)}</b></a>
          <a href="#/company/invoices?direction=in&status=open" class="ia neg"><span>${L('payables')}</span><b>${d.payables.count} · ${moneyHtml(d.payables.amount)}</b></a>
        </div></section>
    </div>
    <section class="card"><div class="card-h"><h2>${L('recent_ops')}</h2><a class="link" href="#/search">${esc(t('see_all'))}</a></div><div id="recent"></div></section>`;
  $('.pb-slot', el).appendChild(periodBar({ year, month: mode === 'month' ? month : null,
    onChange: (y, mo) => go(`#/?view=${mode}&year=${y}&month=${mo || month}`) }));
  $('#recent', el).appendChild(d.recent.length ? txTable(d.recent, { showScope: true, compact: true, onChange: reroute }) : Object.assign(document.createElement('div'), { innerHTML: empty() }));
  const draw = (s) => {
    const col = colors();
    barChart($('#evo', el), { labels: shortMonths(), datasets: [
      { label: t('income'), data: d[s].months.map((x) => x.income), backgroundColor: col.inc },
      { label: t('expense'), data: d[s].months.map((x) => x.expense), backgroundColor: col.exp }] });
  };
  requestAnimationFrame(() => draw('company'));
  on(el, 'click', '#chartSeg button', (e, b) => { $('#chartSeg .on', el).classList.remove('on'); b.classList.add('on'); draw(b.dataset.s); });
}

// ======================= Income / expense list =======================
export async function opsPage(el, scope, kind, q) {
  const c = cur();
  const per = q.per || 'month';
  const year = Number(q.year) || c.y, month = Number(q.month) || c.m;
  const f = { scope, kind, q: q.q || '', category_id: q.category_id || '', payment_method: q.payment_method || '' };
  if (per === 'month') Object.assign(f, { year, month }); else if (per === 'year') f.year = year;
  const res = await GET('/transactions' + qs(f));
  const total = kind === 'income' ? res.totals.income : res.totals.expense;
  const base = `#/${scope}/${kind}`;
  const link = (o) => base + qs({ per, year, month, q: f.q, category_id: f.category_id, payment_method: f.payment_method, ...o });
  el.innerHTML = `
    ${pageHead(`${scope}_${kind}`, { crumbs: `<a href="#/">${esc(t('dashboard'))}</a> / <span>${esc(t(scope))}</span>`,
    actions: `<button class="btn ${kind === 'income' ? 'success' : 'danger'}" id="new">${icon('plus', 18)} ${esc(t(kind === 'income' ? 'new_income' : 'new_expense'))}</button>` })}
    <div class="toolbar card">
      <div class="seg sm">${['month', 'year', 'all'].map((p) => `<a class="${per === p ? 'on' : ''}" href="${link({ per: p })}">${esc(t(p === 'month' ? 'view_month' : p === 'year' ? 'view_year' : 'all'))}</a>`).join('')}</div>
      <div class="pb-slot"></div>
      <form class="tb-filters" id="flt">
        <input name="q" placeholder="${esc(t('keyword'))}…" value="${esc(f.q)}">
        <select name="category_id">${options(cats(scope, kind, true).map((x) => [x.id, catName(x)]), f.category_id, { empty: t('category') + ': ' + t('all') })}</select>
        <select name="payment_method">${options(PM.map((p) => [p, t('pm_' + p)]), f.payment_method, { empty: t('payment_method') + ': ' + t('all') })}</select>
        <button class="btn ghost sm" type="submit">${icon('filter', 16)}</button>
      </form>
    </div>
    <div class="sum-strip ${kind === 'income' ? 'pos' : 'neg'}">
      <div><span>${L(kind === 'income' ? 'total_income' : 'total_expense')}</span><b>${moneyHtml(total)}</b></div>
      <div><span>${L('ops_count')}</span><b>${res.totals.count}</b></div>
      <div class="hide-sm"><a class="btn ghost sm" href="#/${scope}/monthly?year=${year}&month=${month}">${icon('calendar', 16)} ${esc(t('monthly'))}</a></div>
    </div>
    <section class="card flush" id="list"></section>`;
  if (per !== 'all') $('.pb-slot', el).appendChild(periodBar({ year, month: per === 'month' ? month : null, onChange: (y, mo) => go(link({ year: y, month: mo || month })) }));
  $('#list', el).appendChild(txTable(res.rows, { onChange: reroute }));
  $('#new', el).onclick = async () => { if (await txForm({ scope, kind })) reroute(); };
  $('#flt', el).addEventListener('submit', (e) => { e.preventDefault(); const d = Object.fromEntries(new FormData(e.target)); go(link(d)); });
  $('#flt', el).addEventListener('change', (e) => { if (e.target.tagName === 'SELECT') e.target.form.requestSubmit(); });
}

// export buttons used by bilan pages
function exportBtns(type, params) {
  return `<div class="exp-btns">
    <a class="btn ghost sm" href="#/reports${qs({ type, ...params, show: 1 })}">${icon('print', 16)} ${esc(t('export_pdf'))}</a>
    <button class="btn ghost sm" data-x="xlsx">${icon('download', 16)} Excel</button>
    <button class="btn ghost sm" data-x="csv">${icon('download', 16)} CSV</button></div>`;
}
function bindExport(el, type, params) {
  on(el, 'click', '[data-x]', (e, b) => download(`/reports/${type}${qs({ ...params, format: b.dataset.x })}`, `rapport.${b.dataset.x}`));
}

// ======================= Monthly bilan =======================
export async function monthlyPage(el, scope, q) {
  const c = cur();
  const year = Number(q.year) || c.y, month = Number(q.month) || c.m;
  const d = await GET('/bilan/monthly' + qs({ scope, year, month }));
  el.innerHTML = `
    ${pageHead(`${scope}_monthly`, { crumbs: `<a href="#/">${esc(t('dashboard'))}</a> / <span>${esc(t(scope))}</span>`, actions: exportBtns(`${scope}-monthly`, { year, month }) })}
    <div class="bilan-bar"><div class="pb-slot"></div>
      <form class="pick" id="pick"><select name="month">${monthOptions(month)}</select><select name="year">${yearOptions(year)}</select></form></div>
    <div class="kpis3">
      ${kpi('total_income', d.income, 'pos', `${d.income_count} ${esc(t('income_count'))}`, 'up')}
      ${kpi('total_expense', d.expense, 'neg', `${d.expense_count} ${esc(t('expense_count'))}`, 'down')}
      ${kpi('monthly_result', d.result, tone(d.result) + ' strong', esc(LL('formula_month')), 'wallet')}
    </div>
    <div class="two">
      <section class="card"><h2>${L('by_category')} · ${esc(t('income'))}</h2>${catBreakdown(d.categories, 'income')}</section>
      <section class="card"><h2>${L('by_category')} · ${esc(t('expense'))}</h2>${catBreakdown(d.categories, 'expense')}</section>
    </div>
    <section class="card flush"><div class="card-h pad"><h2>${L('details')} <span class="count">${d.transactions.length}</span></h2>
      <div class="btn-row"><button class="btn success sm" data-new="income">${icon('plus', 16)} ${esc(t('income_one'))}</button>
      <button class="btn danger sm" data-new="expense">${icon('plus', 16)} ${esc(t('expense_one'))}</button></div></div><div id="list"></div></section>
    ${scope === 'company' ? `<section class="card flush"><div class="card-h pad"><h2>${L('related_invoices')}</h2><a class="link" href="#/company/invoices">${esc(t('see_all'))}</a></div>
      ${d.invoices.length ? `<table class="tbl"><thead><tr><th>${L('invoice_number')}</th><th>${L('date')}</th><th>${L('type')}</th><th>${L('client_or_supplier')}</th><th class="r">${L('total')}</th><th class="r hide-sm">${L('paid')}</th><th>${L('status')}</th></tr></thead>
      <tbody>${d.invoices.map((i) => `<tr class="clickable" data-inv="${i.id}"><td class="mono">${esc(i.number)}</td><td>${fdate(i.date)}</td><td>${esc(t(i.direction === 'out' ? 'inv_out' : 'inv_in'))}</td><td>${esc(i.party)}</td>
        <td class="r">${moneyHtml(i.total)}</td><td class="r hide-sm">${moneyHtml(i.paid)}</td><td>${statusBadge(i.status)}</td></tr>`).join('')}</tbody></table>` : `<p class="muted pad">${L('no_data_period')}</p>`}</section>` : ''}`;
  $('.pb-slot', el).appendChild(periodBar({ year, month, onChange: (y, mo) => go(`#/${scope}/monthly?year=${y}&month=${mo}`) }));
  $('#pick', el).addEventListener('change', (e) => { const f = Object.fromEntries(new FormData(e.currentTarget)); go(`#/${scope}/monthly?year=${f.year}&month=${f.month}`); });
  $('#list', el).appendChild(txTable(d.transactions, { onChange: reroute }));
  on(el, 'click', '[data-new]', async (e, b) => {
    const mm = String(month).padStart(2, '0');
    const inMonth = state.today.startsWith(`${year}-${mm}`) ? state.today : `${year}-${mm}-01`;
    if (await txForm({ scope, kind: b.dataset.new, preset: { date: inMonth } })) reroute();
  });
  on(el, 'click', '[data-inv]', (e, r) => go(`#/company/invoices?open=${r.dataset.inv}`));
  bindExport(el, `${scope}-monthly`, { year, month });
}

// ======================= Annual bilan =======================
export async function annualPage(el, scope, q) {
  const year = Number(q.year) || cur().y;
  const d = await GET('/bilan/annual' + qs({ scope, year }));
  const pct = (a, b) => (b ? `${a >= b ? '▲' : '▼'} ${Math.abs(((a - b) / Math.abs(b)) * 100).toFixed(0)}%` : '—');
  const best = d.months.reduce((a, m) => (m.income > a.income ? m : a), d.months[0]);
  const worst = d.months.reduce((a, m) => (m.expense > a.expense ? m : a), d.months[0]);
  el.innerHTML = `
    ${pageHead(`${scope}_annual`, { crumbs: `<a href="#/">${esc(t('dashboard'))}</a> / <span>${esc(t(scope))}</span>`, actions: exportBtns(`${scope}-annual`, { year }) })}
    <div class="bilan-bar"><div class="pb-slot"></div><form class="pick" id="pick"><select name="year">${yearOptions(year)}</select></form></div>
    <div class="kpis3">
      ${kpi('total_income', d.income, 'pos', `${esc(t('vs_prev_year'))} (${year - 1}): ${pct(d.income, d.previous.income)}`, 'up')}
      ${kpi('total_expense', d.expense, 'neg', `${esc(t('vs_prev_year'))} (${year - 1}): ${pct(d.expense, d.previous.expense)}`, 'down')}
      ${kpi('annual_result', d.result, tone(d.result) + ' strong', `${d.income_count + d.expense_count} ${esc(t('ops_count'))}`, 'wallet')}
    </div>
    <section class="card"><div class="card-h"><h2>${L('evolution')}</h2></div><div class="chart-box tall"><canvas id="c1"></canvas></div></section>
    <section class="card flush"><div class="card-h pad"><h2>${L('months_table')}</h2></div>
      <table class="tbl months"><thead><tr><th>${L('month')}</th><th class="r">${L('income')}</th><th class="r">${L('expense')}</th><th class="r">${L('result')}</th><th class="r hide-sm">${L('ops_count')}</th></tr></thead>
      <tbody>${d.months.map((m) => `<tr class="clickable" data-m="${m.month}"><td><b>${esc(monthName(m.month))}</b> <small class="muted">${esc(monthPair(m.month)[state.lang === 'ar' ? 1 : 0])}</small></td>
        <td class="r amt income">${moneyHtml(m.income)}</td><td class="r amt expense">${moneyHtml(m.expense)}</td>
        <td class="r"><b class="${tone(m.result)}">${moneyHtml(m.result, { sign: true })}</b></td><td class="r hide-sm">${m.income_count + m.expense_count}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td>${L('total')}</td><td class="r">${moneyHtml(d.income)}</td><td class="r">${moneyHtml(d.expense)}</td><td class="r"><b class="${tone(d.result)}">${moneyHtml(d.result, { sign: true })}</b></td><td class="r hide-sm">${d.income_count + d.expense_count}</td></tr></tfoot></table></section>
    <div class="two">
      <section class="card"><h2>${L('compare_income')}</h2><div class="chart-box"><canvas id="c2"></canvas></div>
        ${best.income ? `<p class="hint">▲ ${esc(monthName(best.month))}: ${moneyHtml(best.income)}</p>` : ''}</section>
      <section class="card"><h2>${L('compare_expense')}</h2><div class="chart-box"><canvas id="c3"></canvas></div>
        ${worst.expense ? `<p class="hint">▲ ${esc(monthName(worst.month))}: ${moneyHtml(worst.expense)}</p>` : ''}</section>
    </div>
    <div class="two">
      <section class="card"><h2>${L('by_category')} · ${esc(t('income'))}</h2>${catBreakdown(d.categories, 'income')}</section>
      <section class="card"><h2>${L('by_category')} · ${esc(t('expense'))}</h2>${catBreakdown(d.categories, 'expense')}</section>
    </div>`;
  $('.pb-slot', el).appendChild(periodBar({ year, onChange: (y) => go(`#/${scope}/annual?year=${y}`) }));
  $('#pick', el).addEventListener('change', (e) => go(`#/${scope}/annual?year=${e.target.value}`));
  on(el, 'click', '[data-m]', (e, r) => go(`#/${scope}/monthly?year=${year}&month=${r.dataset.m}`));
  bindExport(el, `${scope}-annual`, { year });
  requestAnimationFrame(() => {
    const col = colors();
    barChart($('#c1', el), { labels: shortMonths(), datasets: [
      { label: t('income'), data: d.months.map((m) => m.income), backgroundColor: col.inc, order: 2 },
      { label: t('expense'), data: d.months.map((m) => m.expense), backgroundColor: col.exp, order: 2 },
      { label: t('result'), data: d.months.map((m) => m.result), type: 'line', borderColor: col.navy, backgroundColor: col.navy, tension: 0.3, order: 1 }] });
    barChart($('#c2', el), { labels: shortMonths(), datasets: [{ label: t('income'), data: d.months.map((m) => m.income), backgroundColor: col.inc }] });
    barChart($('#c3', el), { labels: shortMonths(), datasets: [{ label: t('expense'), data: d.months.map((m) => m.expense), backgroundColor: col.exp }] });
  });
}

// ======================= Search =======================
export async function searchPage(el, q) {
  const hasQuery = Object.keys(q).some((k) => q[k] && k !== 'keep');
  const f = { ...q };
  // month / year shortcuts → date range
  if (f.year && f.month && !f.from && !f.to) { /* server handles year+month */ }
  for (const k of ['min', 'max']) if (f[k]) f[k] = toCents(f[k]);
  const res = hasQuery ? await GET('/transactions' + qs({ ...f, limit: 5000 })) : null;
  const allCats = state.categories;
  el.innerHTML = `
    ${pageHead('search')}
    <form class="card grid4 search-form" id="sf">
      ${field('keyword', `<input name="q" value="${esc(q.q || '')}" placeholder="${esc(t('description'))}, ${esc(t('ref'))}…">`)}
      ${field('account', `<select name="scope">${options([['company', t('company')], ['personal', t('personal')]], q.scope, { empty: t('all') })}</select>`)}
      ${field('op_type', `<select name="kind">${options([['income', t('income')], ['expense', t('expense')]], q.kind, { empty: t('all') })}</select>`)}
      ${field('category', `<select name="category_id">${options(allCats.map((c) => [c.id, `${catName(c)} (${t(c.scope === 'company' ? 'company_short' : 'personal_short')} · ${t(c.kind === 'income' ? 'income_one' : 'expense_one')})`]), q.category_id, { empty: t('all') })}</select>`)}
      ${field('from', `<input type="date" name="from" value="${esc(q.from || '')}">`)}
      ${field('to', `<input type="date" name="to" value="${esc(q.to || '')}">`)}
      ${field('month', `<select name="month">${options(Array.from({ length: 12 }, (_, i) => [i + 1, monthName(i + 1)]), q.month, { empty: '—' })}</select>`)}
      ${field('year', `<select name="year"><option value="">—</option>${yearOptions(q.year || '').replace(/selected/, q.year ? 'selected' : '')}</select>`)}
      ${field('party', `<input name="party" value="${esc(q.party || '')}" placeholder="${esc(t('client_or_supplier'))}">`)}
      ${field('invoice_number', `<input name="invoice_number" value="${esc(q.invoice_number || '')}" dir="ltr">`)}
      ${field('payment_method', `<select name="payment_method">${options(PM.map((p) => [p, t('pm_' + p)]), q.payment_method, { empty: t('all') })}</select>`)}
      <div class="field minmax"><span class="flabel">${L('amount_short')}</span><div class="row2"><input name="min" inputmode="decimal" placeholder="${esc(t('min_amount'))}" value="${esc(q.min || '')}" dir="ltr"><input name="max" inputmode="decimal" placeholder="${esc(t('max_amount'))}" value="${esc(q.max || '')}" dir="ltr"></div></div>
      <div class="form-actions full"><a class="btn ghost" href="#/search">${L('reset')}</a><button class="btn primary" type="submit">${icon('search', 18)} ${L('apply')}</button></div>
    </form>
    <div id="res"></div>`;
  if (!q.year) $('[name=year]', el).value = '';
  $('#sf', el).addEventListener('submit', (e) => {
    e.preventDefault();
    const d = Object.fromEntries([...new FormData(e.target)].filter(([, v]) => v !== ''));
    go('#/search' + qs(d));
  });
  if (!res) return;
  const r = $('#res', el);
  const both = !q.scope;
  r.innerHTML = `<div class="sum-strip">
      <div><span>${L('results')}</span><b>${res.totals.count}</b></div>
      <div class="pos"><span>${L('income')}</span><b>${moneyHtml(res.totals.income)}</b></div>
      <div class="neg"><span>${L('expense')}</span><b>${moneyHtml(res.totals.expense)}</b></div>
      ${both ? '' : `<div><span>${L('result')}</span><b class="${tone(res.totals.result)}">${moneyHtml(res.totals.result, { sign: true })}</b></div>`}
      <div><button class="btn ghost sm" id="csv">${icon('download', 16)} CSV</button></div></div>
    ${both && res.totals.count ? `<p class="hint">${L('separation_note')}</p>` : ''}
    <section class="card flush" id="list"></section>`;
  $('#list', r).appendChild(txTable(res.rows, { showScope: true, onChange: reroute }));
  $('#csv', r).onclick = () => {
    const head = ['ref', 'scope', 'kind', 'date', 'amount', 'category_ar', 'category_fr', 'party', 'description', 'payment_method', 'invoice_number', 'bank_account', 'notes'];
    const e2 = (v) => { const s = String(v ?? ''); return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const lines = [head.join(';'), ...res.rows.map((x) => [x.ref, x.scope, x.kind, x.date, (x.amount / 100).toFixed(2), x.category_ar, x.category_fr, x.party, x.description, x.payment_method, x.invoice_number, x.bank_name, x.notes].map(e2).join(';'))];
    saveBlob(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv' }), `rachid-finance-recherche-${state.today}.csv`);
  };
}
