// مكونات مشتركة – Composants partagés
import {
  state, t, L, LL, esc, money, moneyHtml, toCents, centsToInput, fdate, api, GET, qs, toast, modal, confirmBox,
  formData, field, options, pmOptions, cats, catName, txCat, icon, errMsg, $, $$, on, sizeFmt, loadRefs, cssVar, monthName, monthPair,
} from './core.js';

// ---------- KPI card ----------
export function kpi(labelKey, value, tone, sub = '', iconName = '', change = '', { plain = false } = {}) {
  return `<div class="kpi ${tone}">
    <div class="kpi-top">${iconName ? `<span class="kpi-ic">${icon(iconName, 18)}</span>` : ''}${L(labelKey)}${change}</div>
    <div class="kpi-val">${plain ? `<span class="num" dir="ltr">${esc(value)}</span>` : moneyHtml(value)}</div>${sub ? `<div class="kpi-sub">${sub}</div>` : ''}</div>`;
}
/** change badge vs previous period, e.g. "+20%". upIsGood=false for expenses (a rise is shown in red) */
export function delta(cur, prev, upIsGood = true, title = '') {
  if (!cur && !prev) return '';
  const t = title ? ` title="${esc(title)}"` : '';
  if (!prev) return `<span class="delta new"${t}>${esc(LL(['جديد', 'nouveau']))}</span>`;
  const p = Math.round(((cur - prev) / Math.abs(prev)) * 100);
  const cls = p === 0 ? 'flat' : (p > 0) === upIsGood ? 'good' : 'bad';
  return `<span class="delta ${cls}"${t} dir="ltr">${p > 0 ? '▲ +' : p < 0 ? '▼ −' : ''}${Math.abs(p)}%</span>`;
}
export const tone = (v) => (v >= 0 ? 'pos' : 'neg');

export function pageHead(titleKey, { sub = '', actions = '', crumbs = '' } = {}) {
  return `<div class="page-head">${crumbs ? `<div class="crumbs">${crumbs}</div>` : ''}
    <div class="ph-row"><h1>${L(titleKey)}</h1><div class="ph-actions">${actions}</div></div>${sub ? `<p class="ph-sub">${sub}</p>` : ''}</div>`;
}
export function empty(key = 'no_data') { return `<div class="empty">${icon('wallet', 36)}${L(key)}</div>`; }

export function statusBadge(s) { return `<span class="badge st-${s}">${esc(LL('st_' + s))}</span>`; }

// ---------- Transactions list (table on desktop, cards on mobile) ----------
export function txTable(rows, { showScope = false, showKind = true, onChange, compact = false } = {}) {
  const el = document.createElement('div');
  el.className = 'tx-list';
  if (!rows.length) { el.innerHTML = empty('no_data_period'); return el; }
  el.innerHTML = `<div class="tbl-wrap"><table class="tbl">
    <thead><tr><th>${L('ref')}</th><th>${L('date')}</th>${showScope ? `<th>${L('account')}</th>` : ''}<th>${L('category')}</th>
      <th>${L('party')}</th><th class="hide-md">${L('description')}</th><th class="hide-md">${L('payment_method')}</th>
      <th class="hide-md">${L('invoice_number')}</th><th class="r">${L('amount_short')}</th>${compact ? '' : '<th></th>'}</tr></thead>
    <tbody>${rows.map((r) => `<tr data-id="${r.id}" class="k-${r.kind}">
      <td class="mono">${esc(r.ref)}</td><td class="nowrap">${fdate(r.date)}</td>
      ${showScope ? `<td><span class="chip sc-${r.scope}">${esc(t(r.scope === 'company' ? 'company_short' : 'personal_short'))}</span></td>` : ''}
      <td>${esc(txCat(r))}</td><td>${esc(r.party)}</td><td class="hide-md desc">${esc(r.description)}</td>
      <td class="hide-md">${esc(t('pm_' + r.payment_method))}</td>
      <td class="hide-md">${r.invoice_number ? `<span class="chip">${esc(r.invoice_number)}</span>` : ''}</td>
      <td class="r amt ${r.kind}">${showKind ? moneyHtml(r.kind === 'income' ? r.amount : -r.amount, { sign: true }) : moneyHtml(r.amount)}${r.doc_count ? ` <span class="clip" title="${r.doc_count}">${icon('clip', 14)}</span>` : ''}</td>
      ${compact ? '' : `<td class="row-act"><button class="icon-btn edit" aria-label="${t('edit')}">${icon('edit', 17)}</button><button class="icon-btn del" aria-label="${t('delete')}">${icon('trash', 17)}</button></td>`}
    </tr>`).join('')}</tbody></table></div>
    <div class="cards">${rows.map((r) => `<div class="tx-card k-${r.kind}" data-id="${r.id}">
      <div class="tc-main"><div class="tc-title">${esc(r.party || r.description || txCat(r))}</div>
      <div class="tc-meta">${fdate(r.date)} · ${esc(txCat(r))}${showScope ? ` · ${esc(t(r.scope === 'company' ? 'company_short' : 'personal_short'))}` : ''} · ${esc(t('pm_' + r.payment_method))}${r.invoice_number ? ` · ${esc(r.invoice_number)}` : ''}</div>
      <div class="tc-ref mono">${esc(r.ref)}${r.doc_count ? ` ${icon('clip', 12)}` : ''}</div></div>
      <div class="tc-amt amt ${r.kind}">${moneyHtml(r.kind === 'income' ? r.amount : -r.amount, { sign: true })}</div></div>`).join('')}</div>`;
  const open = async (id) => { const tx = await GET('/transactions/' + id); if (await txForm({ scope: tx.scope, kind: tx.kind, tx }) && onChange) onChange(); };
  on(el, 'click', '.edit', (e, b) => { e.stopPropagation(); open(b.closest('[data-id]').dataset.id); });
  on(el, 'click', '.del', async (e, b) => {
    e.stopPropagation();
    if (!(await confirmBox('confirm_delete'))) return;
    try { await api('DELETE', '/transactions/' + b.closest('[data-id]').dataset.id); toast(t('deleted')); onChange && onChange(); } catch (er) { toast(errMsg(er), 'error'); }
  });
  on(el, 'click', 'tbody tr, .tx-card', (e, row) => { if (!e.target.closest('button')) open(row.dataset.id); });
  return el;
}

// ---------- category select with inline "new category" ----------
function catSelect(scope, kind, value) {
  return `<div class="inline-add"><select name="category_id">${options(cats(scope, kind).map((c) => [c.id, catName(c)]), value, { empty: '— ' + t('uncategorized') + ' —' })}</select>
    <button type="button" class="icon-btn add-cat" title="${esc(t('new_category'))}">${icon('plus', 18)}</button></div>`;
}
export async function newCategory(scope, kind) {
  const body = `<form class="grid2">${field('name_ar', '<input name="name_ar" required maxlength="80">')}${field('name_fr', '<input name="name_fr" maxlength="80" dir="ltr">')}</form>`;
  return modal({ title: L('new_category'), body, actions: [{ label: L('cancel'), cls: 'ghost', value: null },
    { label: L('save'), cls: 'primary', onClick: async (close, w) => {
      const d = formData($('form', w));
      try { const c = await api('POST', '/categories', { scope, kind, ...d }); await loadRefs(); return c; } catch (e) { toast(errMsg(e), 'error'); return false; }
    } }] });
}

// ---------- transaction form ----------
export async function txForm({ scope, kind, tx = null, preset = {} }) {
  const v = tx || { date: state.today || new Date().toISOString().slice(0, 10), payment_method: kind === 'income' && scope === 'company' ? 'transfer' : 'cash', ...preset };
  const banks = state.banks.filter((b) => b.scope === scope && (!b.archived || b.id === v.bank_account_id));
  let invoices = [];
  if (scope === 'company') {
    invoices = (await GET('/invoices' + qs({ direction: kind === 'income' ? 'out' : 'in' })))
      .filter((i) => i.remaining > 0 || i.id === v.invoice_id);
  }
  const titleKey = `${scope}_${kind}`;
  const partyKey = kind === 'income' ? (scope === 'company' ? 'client' : 'source') : 'supplier';
  const form = document.createElement('form');
  form.className = 'grid2 tx-form';
  form.innerHTML = `
    <div class="scope-banner sc-${scope} full">${icon(scope === 'company' ? 'building' : 'user', 18)} ${L(titleKey)}${tx ? ` <span class="mono">${esc(tx.ref)}</span>` : ''}</div>
    ${field('amount', `<input name="amount" inputmode="decimal" required autocomplete="off" class="big-input" dir="ltr" value="${esc(centsToInput(v.amount))}" placeholder="0,00">`)}
    ${field('date', `<input type="date" name="date" required value="${esc(v.date)}">`)}
    ${field('category', catSelect(scope, kind, v.category_id))}
    ${field('payment_method', `<select name="payment_method">${pmOptions(v.payment_method)}</select>`)}
    ${field(partyKey, `<input name="party" maxlength="150" value="${esc(v.party)}" list="party-list" autocomplete="off">`)}
    ${field('bank_account', `<select name="bank_account_id">${options(banks.map((b) => [b.id, `${b.name}${b.bank_name ? ' – ' + b.bank_name : ''}`]), v.bank_account_id, { empty: '— ' + t('none') + ' —' })}</select>`)}
    ${field(scope === 'company' && kind === 'income' ? 'service_desc' : 'description', `<input name="description" maxlength="500" value="${esc(v.description)}">`, { full: true })}
    ${scope === 'company' ? field('linked_invoice', `<select name="invoice_id">${options(invoices.map((i) => [i.id, `${i.number} · ${i.party} · ${t('remaining')}: ${money(i.remaining)}`]), v.invoice_id, { empty: '— ' + t('none') + ' —' })}</select>`) : ''}
    ${field('invoice_number', `<input name="invoice_number" maxlength="60" value="${esc(v.invoice_number)}" dir="ltr">`)}
    ${field('notes', `<textarea name="notes" rows="2" maxlength="2000">${esc(v.notes)}</textarea>`, { full: true })}
    <div class="field full"><span class="flabel">${L('attachments')}</span>
      <div class="att-list">${(tx && tx.documents || []).map((d) => `<a class="att" href="/api/documents/${d.id}/file" target="_blank" rel="noopener">${icon('clip', 14)} ${esc(d.original_name)}</a>`).join('')}</div>
      <label class="file-drop">${icon('upload', 18)} <span>${esc(LL('attach'))}</span><input type="file" name="files" multiple accept="application/pdf,image/*" capture="environment"></label>
      <small class="hint file-names"></small></div>`;
  // party suggestions from past operations
  const dl = document.createElement('datalist'); dl.id = 'party-list'; form.appendChild(dl);
  GET('/transactions' + qs({ scope, kind, limit: 300 })).then((r) => { dl.innerHTML = [...new Set(r.rows.map((x) => x.party).filter(Boolean))].slice(0, 80).map((p) => `<option value="${esc(p)}">`).join(''); }).catch(() => {});
  $('input[type=file]', form).addEventListener('change', (e) => { $('.file-names', form).textContent = [...e.target.files].map((f) => f.name).join(', '); });
  $('.add-cat', form).addEventListener('click', async () => {
    const c = await newCategory(scope, kind);
    if (c) { $('[name=category_id]', form).outerHTML = `<select name="category_id">${options(cats(scope, kind).map((x) => [x.id, catName(x)]), c.id, { empty: '— ' + t('uncategorized') + ' —' })}</select>`; }
  });
  const invSel = $('[name=invoice_id]', form);
  if (invSel) invSel.addEventListener('change', () => {
    const inv = invoices.find((i) => String(i.id) === invSel.value);
    if (!inv) return;
    const f = (n) => $(`[name=${n}]`, form);
    if (!f('amount').value) f('amount').value = centsToInput(inv.remaining);
    if (!f('party').value) f('party').value = inv.party;
    f('invoice_number').value = inv.number;
    if (inv.category_id && !f('category_id').value) f('category_id').value = inv.category_id;
  });

  const save = async (close, allowDup = false) => {
    if (!form.reportValidity()) return false;
    const d = formData(form);
    d.amount = toCents(d.amount);
    if (!(d.amount > 0)) { toast(errMsg({ error: 'invalid_amount' }), 'error'); return false; }
    Object.assign(d, { scope, kind, allow_duplicate: allowDup });
    try {
      const saved = tx ? await api('PUT', '/transactions/' + tx.id, d) : await api('POST', '/transactions', d);
      const files = $('input[type=file]', form).files;
      if (files.length) {
        const fd = new FormData();
        [...files].forEach((f) => fd.append('files', f));
        fd.append('transaction_id', saved.id); fd.append('doc_type', d.invoice_number ? 'invoice' : 'receipt'); fd.append('date', saved.date);
        if (d.invoice_id) fd.append('invoice_id', d.invoice_id);
        await api('POST', '/documents', undefined, { form: fd }).catch((e) => toast(errMsg(e), 'error'));
      }
      toast(`${t('saved')} · ${saved.ref}`);
      return saved;
    } catch (e) {
      if (e.error === 'duplicate_invoice_number') {
        const ok = await confirmBox(`${t('duplicate_q')} ${e.ref}. ${t('duplicate_q2')}`, { danger: false, okKey: 'record_anyway' });
        return ok ? save(close, true) : false;
      }
      toast(errMsg(e), 'error'); return false;
    }
  };
  const actions = [{ label: L('cancel'), cls: 'ghost', value: null }];
  if (tx) actions.unshift({ label: `${icon('trash', 16)} ${esc(t('delete'))}`, cls: 'danger-ghost', onClick: async () => {
    if (!(await confirmBox('confirm_delete'))) return false;
    await api('DELETE', '/transactions/' + tx.id); toast(t('deleted')); return { deleted: true };
  } });
  actions.push({ label: L('save'), cls: kind === 'income' ? 'success' : 'danger', onClick: (close) => save(close) });
  form.addEventListener('submit', (e) => e.preventDefault());
  return modal({ title: L(tx ? 'edit' : kind === 'income' ? 'new_income' : 'new_expense'), body: form, actions, wide: true });
}

// ---------- quick add chooser ----------
export async function quickAdd(onDone) {
  const body = `<div class="qa-grid">
    <button class="qa sc-company k-income" data-s="company" data-k="income">${icon('up')}${L('company_income')}</button>
    <button class="qa sc-company k-expense" data-s="company" data-k="expense">${icon('down')}${L('company_expense')}</button>
    <button class="qa sc-personal k-income" data-s="personal" data-k="income">${icon('up')}${L('personal_income')}</button>
    <button class="qa sc-personal k-expense" data-s="personal" data-k="expense">${icon('down')}${L('personal_expense')}</button>
    <a class="qa sc-company inv" href="#/company/invoices?new=out">${icon('invoice')}${L('new_invoice')}</a></div>
    <p class="hint center">${L('separation_note')}</p>`;
  return modal({ title: L('add'), body, onOpen: (w, close) => {
    on(w, 'click', '[data-s]', async (e, b) => { close(); const r = await txForm({ scope: b.dataset.s, kind: b.dataset.k }); if (r && onDone) onDone(); });
    on(w, 'click', 'a.qa', () => close());
  } });
}

// ---------- period bar (month/year selectors with arrows) ----------
export function periodBar({ year, month = null, onChange }) {
  const el = document.createElement('div');
  el.className = 'period-bar';
  const draw = () => {
    const [ar, fr] = month ? monthPair(month) : [null, null];
    const [p1, p2] = state.lang === 'ar' ? [ar, fr] : [fr, ar];
    el.innerHTML = `<button class="icon-btn prev flip" aria-label="${t('prev')}">${icon('chevl', 18)}</button>
      <div class="pb-label">${month ? `<strong>${esc(p1)} ${year}</strong><small>${esc(p2)} ${year}</small>` : `<strong>${year}</strong><small>${esc(LL('fiscal_year'))}</small>`}</div>
      <button class="icon-btn next flip" aria-label="${t('next')}">${icon('chevr', 18)}</button>`;
  };
  draw();
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.classList.contains('prev') ? -1 : 1;
    if (month) { month += d; if (month < 1) { month = 12; year--; } if (month > 12) { month = 1; year++; } } else year += d;
    draw(); onChange(year, month);
  });
  return el;
}

// ---------- charts ----------
const charts = new WeakMap();
export function barChart(canvas, { labels, datasets, stacked = false, horizontal = false }) {
  if (!window.Chart) return;
  const old = charts.get(canvas); if (old) old.destroy();
  const grid = cssVar('--line'), txt = cssVar('--muted');
  const c = new window.Chart(canvas, {
    type: 'bar',
    data: { labels, datasets: datasets.map((d) => ({ borderRadius: 4, maxBarThickness: 26, ...d })) },
    options: {
      indexAxis: horizontal ? 'y' : 'x', responsive: true, maintainAspectRatio: false, animation: { duration: 250 },
      plugins: { legend: { labels: { color: txt, boxWidth: 12, font: { family: 'Cairo' } } },
        tooltip: { rtl: document.dir === 'rtl', callbacks: { label: (ctx) => `${ctx.dataset.label}: ${money(ctx.raw)}` } } },
      scales: { x: { stacked, grid: { display: horizontal, color: grid }, ticks: { color: txt, font: { family: 'Cairo' }, ...(horizontal ? { callback: (v) => compact(v) } : {}) } },
        y: { stacked, grid: { color: grid, display: !horizontal }, ticks: { color: txt, font: { family: 'Cairo' }, ...(horizontal ? {} : { callback: (v) => compact(v) }) } } },
    },
  });
  charts.set(canvas, c);
}
export function lineChart(canvas, { labels, datasets }) {
  if (!window.Chart) return;
  const old = charts.get(canvas); if (old) old.destroy();
  const txt = cssVar('--muted');
  charts.set(canvas, new window.Chart(canvas, {
    type: 'line', data: { labels, datasets: datasets.map((d) => ({ tension: 0.3, pointRadius: 3, borderWidth: 2, ...d })) },
    options: { responsive: true, maintainAspectRatio: false, animation: { duration: 250 },
      plugins: { legend: { labels: { color: txt, boxWidth: 12, font: { family: 'Cairo' } } }, tooltip: { callbacks: { label: (ctx) => `${ctx.dataset.label}: ${money(ctx.raw)}` } } },
      scales: { x: { grid: { display: false }, ticks: { color: txt } }, y: { grid: { color: cssVar('--line') }, ticks: { color: txt, callback: (v) => compact(v) } } } },
  }));
}
function compact(c) { const v = c / 100; return Math.abs(v) >= 1000 ? (v / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + 'k' : v.toLocaleString('fr-FR'); }
export const shortMonths = () => Array.from({ length: 12 }, (_, i) => monthName(i + 1).slice(0, document.documentElement.lang === 'ar' ? 6 : 4));
export const colors = () => ({ inc: cssVar('--green'), exp: cssVar('--red'), blue: cssVar('--blue'), navy: cssVar('--navy') });

// category breakdown list with bars
export function catBreakdown(list, kind) {
  const rows = list.filter((c) => c.kind === kind);
  if (!rows.length) return `<p class="muted small">${L('no_data_period')}</p>`;
  const max = Math.max(...rows.map((r) => r.total));
  return `<ul class="catbars">${rows.map((r) => `<li><div class="cb-row"><span>${esc(document.documentElement.lang === 'ar' ? r.name_ar : r.name_fr || r.name_ar)}</span>${moneyHtml(r.total)}</div>
    <div class="cb-bar"><i class="${kind}" style="width:${Math.max(2, (r.total / max) * 100).toFixed(1)}%"></i></div></li>`).join('')}</ul>`;
}

export { sizeFmt };
