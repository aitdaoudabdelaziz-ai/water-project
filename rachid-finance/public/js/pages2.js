// الصفحات: الفواتير، البنك، الوثائق، التقارير، الإعدادات
import {
  state, t, t2, L, LL, esc, money, moneyHtml, toCents, centsToInput, fdate, api, GET, qs, $, $$, on, icon, options,
  cats, catName, monthName, monthPair, yearOptions, monthOptions, pmOptions, PM, field, formData, modal, confirmBox,
  toast, errMsg, download, saveBlob, loadRefs, sizeFmt, setLang, MONTHS_AR, MONTHS_FR,
} from './core.js';
import { kpi, tone, pageHead, empty, txTable, txForm, newCategory, periodBar, barChart, colors, shortMonths, statusBadge } from './components.js';
import { reroute } from './app.js';

const go = (h) => { location.hash = h; };
const cy = () => Number(state.today.slice(0, 4));

// ======================= INVOICES =======================
export async function invoicesPage(el, q) {
  const dir = q.direction || '';
  const status = q.status || '';
  let list = await GET('/invoices' + qs({ direction: dir, q: q.q || '', status: status === 'open' ? '' : status }));
  if (status === 'open') list = list.filter((i) => i.status !== 'paid');
  const tvaYear = Number(q.tva_year) || cy();
  const tv = await GET('/tva' + qs({ year: tvaYear }));
  const sum = (d, k) => list.filter((i) => i.direction === d).reduce((a, i) => a + i[k], 0);
  const link = (o) => '#/company/invoices' + qs({ direction: dir, status, q: q.q || '', ...o });
  el.innerHTML = `
    ${pageHead('invoices', { crumbs: `<a href="#/">${esc(t('dashboard'))}</a> / <span>${esc(t('company'))}</span>`,
    actions: `<button class="btn primary" data-newinv="out">${icon('plus', 18)} ${esc(t('inv_out'))}</button><button class="btn ghost" data-newinv="in">${icon('plus', 18)} ${esc(t('inv_in'))}</button>` })}
    <p class="note">${icon('shield', 16)} ${esc(LL('inv_note'))}</p>
    <div class="kpis4">
      ${kpi('inv_out_pl', sum('out', 'total'), 'blue', `${esc(t('paid'))}: ${moneyHtml(sum('out', 'paid'))}`, 'up')}
      ${kpi('receivables', sum('out', 'remaining'), 'pos', '', 'invoice')}
      ${kpi('inv_in_pl', sum('in', 'total'), 'blue', `${esc(t('paid'))}: ${moneyHtml(sum('in', 'paid'))}`, 'down')}
      ${kpi('payables', sum('in', 'remaining'), 'neg', '', 'invoice')}
    </div>
    <div class="sum-strip tva-strip">
      <div><span>${L('tva_collected')} · ${tvaYear}</span><b class="num" dir="ltr">${money(tv.collected)}</b></div>
      <div><span>${L('tva_deductible')}</span><b class="num" dir="ltr">${money(tv.deductible)}</b></div>
      <div class="${tv.due > 0 ? 'neg' : 'pos'}"><span>${L(tv.due >= 0 ? 'tva_due' : 'tva_credit')}</span><b class="num" dir="ltr">${money(Math.abs(tv.due))}</b></div>
      <div><a class="btn ghost sm" href="#/reports?type=invoices&year=${tvaYear}">${icon('chart', 16)} ${esc(t('tva_report'))}</a></div>
    </div>
    <div class="toolbar card">
      <div class="seg sm">${[['', 'all'], ['out', 'inv_out'], ['in', 'inv_in']].map(([v, k]) => `<a class="${dir === v ? 'on' : ''}" href="${link({ direction: v })}">${esc(t(k))}</a>`).join('')}</div>
      <div class="seg sm">${[['', 'all'], ['open', 'remaining'], ['unpaid', 'st_unpaid'], ['partial', 'st_partial'], ['paid', 'st_paid']].map(([v, k]) => `<a class="${status === v ? 'on' : ''}" href="${link({ status: v })}">${esc(t(k))}</a>`).join('')}</div>
      <form class="tb-filters" id="flt"><input name="q" value="${esc(q.q || '')}" placeholder="${esc(t('invoice_number'))}, ${esc(t('client_or_supplier'))}…"><button class="btn ghost sm">${icon('search', 16)}</button></form>
    </div>
    <section class="card flush">${list.length ? `<div class="tbl-wrap"><table class="tbl inv-tbl"><thead><tr><th>${L('invoice_number')}</th><th>${L('issue_date')}</th><th>${L('type')}</th><th>${L('client_or_supplier')}</th>
      <th class="r hide-md">${L('ht_short')}</th><th class="r hide-md">${L('tva_short')}</th><th class="r">${L('ttc_short')}</th><th class="r hide-sm">${L('paid')}</th><th class="r hide-sm">${L('remaining')}</th><th>${L('status')}</th></tr></thead>
      <tbody>${list.map((i) => `<tr class="clickable" data-id="${i.id}"><td class="mono">${esc(i.number)}${i.doc_count ? ' ' + icon('clip', 13) : ''}</td><td class="nowrap">${fdate(i.date)}</td>
        <td><span class="chip ${i.direction === 'out' ? 'pos' : 'neg'}">${esc(t(i.direction === 'out' ? 'inv_out' : 'inv_in'))}</span></td><td>${esc(i.party)}</td>
        <td class="r hide-md">${moneyHtml(i.total_ht)}</td><td class="r hide-md">${moneyHtml(i.total_tva)}</td><td class="r">${moneyHtml(i.total)}</td><td class="r hide-sm">${moneyHtml(i.paid)}</td><td class="r hide-sm">${moneyHtml(i.remaining)}</td><td>${statusBadge(i.status)}</td></tr>`).join('')}</tbody></table></div>` : empty()}</section>`;
  on(el, 'click', '[data-newinv]', async (e, b) => { if (await invoiceForm({ direction: b.dataset.newinv })) reroute(); });
  on(el, 'click', 'tr[data-id]', (e, r) => invoiceView(Number(r.dataset.id)));
  $('#flt', el).addEventListener('submit', (e) => { e.preventDefault(); go(link({ q: e.target.q.value })); });
  if (q.new) setTimeout(async () => { history.replaceState(null, '', '#/company/invoices'); if (await invoiceForm({ direction: q.new === 'in' ? 'in' : 'out' })) reroute(); });
  if (q.open) setTimeout(() => { history.replaceState(null, '', '#/company/invoices'); invoiceView(Number(q.open)); });
}

async function suggestNumber(direction) {
  if (direction === 'in') return '';
  const all = await GET('/invoices?direction=out');
  const y = cy();
  const n = all.filter((i) => i.number.startsWith(`F-${y}-`)).map((i) => parseInt(i.number.split('-')[2], 10) || 0);
  return `F-${y}-${String((n.length ? Math.max(...n) : 0) + 1).padStart(3, '0')}`;
}

async function invoiceForm({ direction, inv = null }) {
  const kind = direction === 'out' ? 'income' : 'expense';
  const defTva = Number(state.settings.default_tva ?? 20);
  const v = inv || { direction, number: await suggestNumber(direction), date: state.today, items: [{ description: '', quantity: 1, unit_price: '', tva_rate: defTva }], payment_method: 'transfer' };
  const rates = [...new Set([0, 7, 10, 14, 20, defTva, ...v.items.map((it) => Number(it.tva_rate ?? defTva))])].sort((a, b) => a - b);
  const banks = state.banks.filter((b) => b.scope === 'company' && !b.archived);
  const form = document.createElement('form');
  form.className = 'grid2 inv-form';
  const itemRow = (it = {}) => `<tr class="it"><td><input name="it_desc" value="${esc(it.description || '')}" placeholder="${esc(t('item_desc'))}"></td>
    <td><input name="it_qty" inputmode="decimal" value="${esc(it.quantity ?? 1)}" dir="ltr" class="qty"></td>
    <td><input name="it_price" inputmode="decimal" value="${esc(it.unit_price === '' ? '' : centsToInput(it.unit_price))}" dir="ltr" placeholder="0,00"></td>
    <td><select name="it_tva" class="tva">${rates.map((r) => `<option value="${r}" ${Number(it.tva_rate ?? defTva) === r ? 'selected' : ''}>${String(r).replace('.', ',')} %</option>`).join('')}</select></td>
    <td class="r lt num" dir="ltr"></td><td><button type="button" class="icon-btn rm">${icon('x', 16)}</button></td></tr>`;
  form.innerHTML = `
    <div class="scope-banner sc-company full">${icon('invoice', 18)} ${L(direction === 'out' ? 'inv_out' : 'inv_in')}</div>
    ${field('invoice_number', `<input name="number" required maxlength="60" value="${esc(v.number)}" dir="ltr">`)}
    ${field(direction === 'out' ? 'client' : 'supplier', `<input name="party" maxlength="150" value="${esc(v.party || '')}">`)}
    ${field('issue_date', `<input type="date" name="date" required value="${esc(v.date)}">`)}
    ${field('due_date', `<input type="date" name="due_date" value="${esc(v.due_date || '')}">`)}
    ${field('category', `<select name="category_id">${options(cats('company', kind).map((c) => [c.id, catName(c)]), v.category_id, { empty: '— ' + t('uncategorized') + ' —' })}</select>`)}
    ${field('payment_method', `<select name="payment_method">${pmOptions(v.payment_method || 'transfer')}</select>`)}
    <div class="field full"><span class="flabel">${L('items')}</span>
      <div class="tbl-wrap"><table class="items"><thead><tr><th>${esc(t('item_desc'))}</th><th>${esc(t('qty'))}</th><th>${esc(t('unit_price'))} HT</th><th>TVA</th><th>${esc(t('line_total'))} HT</th><th></th></tr></thead>
      <tbody>${v.items.map(itemRow).join('')}</tbody></table></div>
      <div class="items-foot"><button type="button" class="btn ghost sm" id="addl">${icon('plus', 16)} ${esc(t('add_line'))}</button>
      <div class="inv-totals"><div><span>${L('total_ht')}</span><b id="tht" class="num" dir="ltr"></b></div>
        <div><span>${L('tva')}</span><b id="ttva" class="num" dir="ltr"></b></div>
        <div class="inv-total"><span>${L('total_ttc')}</span><b id="tot" class="num" dir="ltr"></b></div></div></div></div>
    ${field('notes', `<textarea name="notes" rows="2">${esc(v.notes || '')}</textarea>`, { full: true })}
    ${inv ? '' : `<label class="check full"><input type="checkbox" name="pay_now"> ${esc(LL('pay_now'))}</label>
      <div class="pay-now-box full grid2" hidden>${field('bank_account', `<select name="pay_bank">${options(banks.map((b) => [b.id, b.name]), '', { empty: '— ' + t('none') + ' —' })}</select>`)}
      ${field('date', `<input type="date" name="pay_date" value="${esc(state.today)}">`)}</div>`}
    <div class="field full"><span class="flabel">${L('attachments')}</span><label class="file-drop">${icon('upload', 18)} <span>${esc(LL('attach'))}</span><input type="file" multiple accept="application/pdf,image/*"></label><small class="hint file-names"></small></div>`;
  const recalc = () => {
    let ht = 0, tva = 0;
    $$('tr.it', form).forEach((r) => {
      const qn = Number(String($('[name=it_qty]', r).value).replace(',', '.')) || 0;
      const p = toCents($('[name=it_price]', r).value) || 0;
      const lt = Math.round(qn * p); ht += lt;
      tva += Math.round((lt * Number($('[name=it_tva]', r).value)) / 100);
      $('.lt', r).textContent = money(lt, { cur: false });
    });
    $('#tht', form).textContent = money(ht); $('#ttva', form).textContent = money(tva); $('#tot', form).textContent = money(ht + tva);
  };
  form.addEventListener('input', recalc);
  $('#addl', form).onclick = () => { $('tbody', form).insertAdjacentHTML('beforeend', itemRow()); recalc(); };
  on(form, 'click', '.rm', (e, b) => { if ($$('tr.it', form).length > 1) { b.closest('tr').remove(); recalc(); } });
  const pn = $('[name=pay_now]', form);
  if (pn) pn.onchange = () => { $('.pay-now-box', form).hidden = !pn.checked; };
  $('input[type=file]', form).onchange = (e) => { $('.file-names', form).textContent = [...e.target.files].map((f) => f.name).join(', '); };
  recalc();
  return modal({ title: L(inv ? 'edit' : 'new_invoice'), body: form, wide: true, actions: [
    { label: L('cancel'), cls: 'ghost', value: null },
    { label: L('save'), cls: 'primary', onClick: async () => {
      if (!form.reportValidity()) return false;
      const d = formData(form);
      const items = $$('tr.it', form).map((r) => ({ description: $('[name=it_desc]', r).value, quantity: Number(String($('[name=it_qty]', r).value).replace(',', '.')), unit_price: toCents($('[name=it_price]', r).value) || 0, tva_rate: Number($('[name=it_tva]', r).value) }))
        .filter((it) => it.description || it.unit_price);
      const body = { direction, number: d.number, party: d.party, date: d.date, due_date: d.due_date, category_id: d.category_id, payment_method: d.payment_method, notes: d.notes, items };
      if (d.pay_now) body.pay_now = { date: d.pay_date, bank_account_id: d.pay_bank || null, payment_method: d.payment_method };
      try {
        const saved = inv ? await api('PUT', '/invoices/' + inv.id, body) : await api('POST', '/invoices', body);
        const files = $('input[type=file]', form).files;
        if (files.length) {
          const fd = new FormData(); [...files].forEach((f) => fd.append('files', f));
          fd.append('invoice_id', saved.id); fd.append('doc_type', 'invoice'); fd.append('date', saved.date);
          await api('POST', '/documents', undefined, { form: fd }).catch((e) => toast(errMsg(e), 'error'));
        }
        toast(t('saved')); return saved;
      } catch (e) { toast(errMsg(e), 'error'); return false; }
    } }] });
}

async function invoiceView(id) {
  const i = await GET('/invoices/' + id);
  const body = document.createElement('div');
  body.className = 'inv-view';
  body.innerHTML = `
    <div class="iv-head"><div><span class="chip ${i.direction === 'out' ? 'pos' : 'neg'}">${esc(LL(i.direction === 'out' ? 'inv_out' : 'inv_in'))}</span>
      <h3 class="mono">${esc(i.number)}</h3><p>${esc(i.party)}</p></div>
      <div class="iv-st">${statusBadge(i.status)}<small>${esc(LL('invoice_status_hint'))}</small></div></div>
    <dl class="iv-meta"><div><dt>${L('issue_date')}</dt><dd>${fdate(i.date)}</dd></div><div><dt>${L('due_date')}</dt><dd>${fdate(i.due_date) || '—'}</dd></div>
      <div><dt>${L('category')}</dt><dd>${esc(i.category_ar ? (state.lang === 'ar' ? i.category_ar : i.category_fr) : '—')}</dd></div><div><dt>${L('payment_method')}</dt><dd>${i.payment_method ? esc(t('pm_' + i.payment_method)) : '—'}</dd></div></dl>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>${L('item_desc')}</th><th class="r">${L('qty')}</th><th class="r">${L('unit_price')}</th><th class="r">TVA</th><th class="r">${L('total_ht')}</th></tr></thead>
      <tbody>${i.items.map((it) => `<tr><td>${esc(it.description)}</td><td class="r">${it.quantity}</td><td class="r">${moneyHtml(it.unit_price)}</td><td class="r nowrap">${String(it.tva_rate).replace('.', ',')} %</td><td class="r">${moneyHtml(it.line_total)}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="4">${esc(LL('total_ht'))}</td><td class="r">${moneyHtml(i.total_ht)}</td></tr>
      ${i.tva_breakdown.filter((b) => b.tva > 0 || i.tva_breakdown.length > 1).map((b) => `<tr><td colspan="4">TVA ${String(b.rate).replace('.', ',')} % <small class="muted">(${esc(t('tva_base'))} ${moneyHtml(b.base)})</small></td><td class="r">${moneyHtml(b.tva)}</td></tr>`).join('')}
      <tr><td colspan="4">${esc(LL('total_ttc'))}</td><td class="r">${moneyHtml(i.total)}</td></tr></tfoot></table></div>
    <div class="iv-tot"><div><span>${L('total_ttc')}</span><b>${moneyHtml(i.total)}</b></div><div class="pos"><span>${L('paid')}</span><b>${moneyHtml(i.paid)}</b></div><div class="neg"><span>${L('remaining')}</span><b>${moneyHtml(i.remaining)}</b></div></div>
    ${i.notes ? `<p class="hint">${esc(i.notes)}</p>` : ''}
    <h4>${L('payments')}</h4><div id="pays"></div>
    ${i.documents.length ? `<h4>${L('attachments')}</h4><div class="att-list">${i.documents.map((d) => `<a class="att" href="/api/documents/${d.id}/file" target="_blank" rel="noopener">${icon('clip', 14)} ${esc(d.original_name)}</a>`).join('')}</div>` : ''}`;
  $('#pays', body).appendChild(i.payments.length ? txTable(i.payments, { compact: true }) : Object.assign(document.createElement('p'), { className: 'muted', textContent: '—' }));
  const actions = [
    { label: `${icon('trash', 16)}`, cls: 'danger-ghost', onClick: async () => {
      if (!(await confirmBox('confirm_delete_invoice'))) return false;
      await api('DELETE', '/invoices/' + id); toast(t('deleted')); reroute(); return true; } },
    { label: `${icon('print', 16)} ${esc(t('print'))}`, cls: 'ghost', onClick: () => { printInvoice(i); return false; } },
    { label: `${icon('edit', 16)} ${esc(t('edit'))}`, cls: 'ghost', onClick: async (close) => { close(); if (await invoiceForm({ direction: i.direction, inv: i })) reroute(); return false; } },
  ];
  if (i.remaining > 0) actions.push({ label: `${icon('check', 16)} ${esc(t('pay'))}`, cls: i.direction === 'out' ? 'success' : 'danger', onClick: async (close) => {
    close();
    const r = await txForm({ scope: 'company', kind: i.direction === 'out' ? 'income' : 'expense',
      preset: { invoice_id: i.id, invoice_number: i.number, amount: i.remaining, party: i.party, category_id: i.category_id, payment_method: i.payment_method || 'transfer', description: `${t('pay')} ${i.number}` } });
    if (r) reroute(); return false;
  } });
  modal({ title: L(i.direction === 'out' ? 'inv_out' : 'inv_in'), body, wide: true, actions });
}

function printInvoice(i) {
  const s = state.settings;
  printDoc(`<div class="pdoc invoice-doc">
    <header class="pd-head"><div><h1>${esc(s.trade_name || 'RACHID FINANCE')}</h1><p>${esc(s.company_name)}<br>${esc(s.address)}<br>${esc(s.phone)} ${esc(s.email)}</p></div>
      <div class="pd-title"><h2>${i.direction === 'out' ? 'فاتورة · FACTURE' : 'فاتورة مورد · FACTURE FOURNISSEUR'}</h2><p class="mono">N° ${esc(i.number)}</p><p>${fdate(i.date)}${i.due_date ? ` → ${fdate(i.due_date)}` : ''}</p></div></header>
    <div class="pd-party"><small>${i.direction === 'out' ? 'الزبون · Client' : 'المورد · Fournisseur'}</small><b>${esc(i.party)}</b></div>
    <table class="pd-tbl"><thead><tr><th>الوصف · Désignation</th><th class="r">الكمية · Qté</th><th class="r">ثمن الوحدة · P.U. HT</th><th class="r">TVA</th><th class="r">المجموع · Total HT</th></tr></thead>
    <tbody>${i.items.map((it) => `<tr><td>${esc(it.description)}</td><td class="r">${it.quantity}</td><td class="r">${moneyHtml(it.unit_price)}</td><td class="r">${String(it.tva_rate).replace('.', ',')} %</td><td class="r">${moneyHtml(it.line_total)}</td></tr>`).join('')}</tbody>
    <tfoot><tr><td colspan="4">المجموع دون احتساب الرسوم · Total HT</td><td class="r">${moneyHtml(i.total_ht)}</td></tr>
      ${i.tva_breakdown.map((b) => `<tr class="sub"><td colspan="4">الضريبة على القيمة المضافة · TVA ${String(b.rate).replace('.', ',')} % <small>(الأساس · base ${moneyHtml(b.base)})</small></td><td class="r">${moneyHtml(b.tva)}</td></tr>`).join('')}
      <tr class="ttc"><td colspan="4">المجموع مع احتساب الرسوم · Total TTC</td><td class="r">${moneyHtml(i.total)}</td></tr>
      <tr class="sub"><td colspan="4">المؤدى · Payé</td><td class="r">${moneyHtml(i.paid)}</td></tr><tr class="sub"><td colspan="4">المتبقي · Reste à payer (TTC)</td><td class="r">${moneyHtml(i.remaining)}</td></tr></tfoot></table>
    <p class="pd-status">${esc(LL('st_' + i.status))}${i.payment_method ? ` · ${esc(LL('pm_' + i.payment_method))}` : ''}</p>
    ${i.notes ? `<p>${esc(i.notes)}</p>` : ''}
    <footer class="pd-foot">${[s.ice && 'ICE: ' + s.ice, s.if_number && 'IF: ' + s.if_number, s.rc && 'RC: ' + s.rc].filter(Boolean).map(esc).join(' · ')}<br>RACHID FINANCE — ${esc(t('slogan'))}</footer></div>`);
}

// ======================= PRINT (PDF) =======================
export function printDoc(inner, after) {
  let root = $('#print-root');
  if (!root) { root = document.createElement('div'); root.id = 'print-root'; document.body.appendChild(root); }
  root.innerHTML = inner;
  document.body.classList.add('printing');
  const done = () => { document.body.classList.remove('printing'); root.innerHTML = ''; removeEventListener('afterprint', done); };
  addEventListener('afterprint', done);
  if (after) after(root);
  setTimeout(() => window.print(), 300);
}

// ======================= BANK =======================
export async function bankPage(el) {
  await loadRefs();
  const accs = state.banks;
  const total = (s) => accs.filter((a) => a.scope === s && !a.archived).reduce((x, a) => x + a.balance, 0);
  el.innerHTML = `
    ${pageHead('bank', { actions: `<button class="btn primary" id="newacc">${icon('plus', 18)} ${esc(t('new_account'))}</button>
      <button class="btn ghost" id="trf" ${accs.length < 2 ? 'disabled' : ''}>${icon('swap', 18)} ${esc(t('transfer'))}</button>` })}
    <div class="kpis2">${kpi('company', total('company'), 'blue', esc(t('balance')), 'building')}${kpi('personal', total('personal'), 'blue', esc(t('balance')), 'user')}</div>
    ${accs.length ? ['company', 'personal'].map((s) => `<h2 class="grp-title sc-${s}">${L(s)}</h2><div class="acc-grid">${accs.filter((a) => a.scope === s).map((a) => `
      <a class="acc-card sc-${s} ${a.archived ? 'archived' : ''}" href="#/bank/${a.id}"><div class="ac-top">${icon('bank', 22)}<div><b>${esc(a.name)}</b><small>${esc(a.bank_name)} ${esc(a.account_number_masked)}</small></div></div>
        <div class="ac-bal"><small>${esc(LL('balance'))}</small><b class="${tone(a.balance)}">${moneyHtml(a.balance)}</b></div>${a.archived ? `<span class="chip">${esc(t('archived'))}</span>` : ''}</a>`).join('') || `<p class="muted">—</p>`}</div>`).join('') : empty('no_accounts')}
    <p class="note">${icon('shield', 16)} ${esc(LL('separation_note'))}</p>`;
  $('#newacc', el).onclick = async () => { if (await accountForm()) reroute(); };
  $('#trf', el).onclick = async () => { if (await transferForm()) reroute(); };
}

async function accountForm(a = null) {
  const form = document.createElement('form');
  form.className = 'grid2';
  form.innerHTML = `
    ${a ? `<div class="scope-banner sc-${a.scope} full">${L(a.scope)}</div>` : field('account_type', `<select name="scope">${options([['company', LL('company')], ['personal', LL('personal')]], 'company')}</select>`, { full: true })}
    ${field('account_name', `<input name="name" required maxlength="100" value="${esc(a?.name || '')}">`)}
    ${field('bank_name', `<input name="bank_name" maxlength="100" value="${esc(a?.bank_name || '')}" list="banks-ma">`)}
    ${field('account_number', `<input name="account_number" maxlength="60" value="${esc(a?.account_number || '')}" dir="ltr" autocomplete="off">`, { full: true, hint: '🔒 ' + esc(t('files_hint').split('–')[1] || '') })}
    ${field('opening_balance', `<input name="opening_balance" inputmode="decimal" dir="ltr" value="${esc(a ? centsToInput(a.opening_balance) : '0')}">`)}
    ${field('opening_date', `<input type="date" name="opening_date" value="${esc(a?.opening_date || state.today)}">`)}
    ${field('notes', `<textarea name="notes" rows="2">${esc(a?.notes || '')}</textarea>`, { full: true })}
    ${a ? `<label class="check full"><input type="checkbox" name="archived" ${a.archived ? 'checked' : ''}> ${esc(LL('archived'))}</label>` : ''}
    <datalist id="banks-ma">${['Attijariwafa bank', 'Banque Populaire', 'BMCE / Bank of Africa', 'CIH Bank', 'Société Générale', 'BMCI', 'Crédit Agricole du Maroc', 'Crédit du Maroc', 'Al Barid Bank', 'CFG Bank', 'Umnia Bank'].map((b) => `<option value="${b}">`).join('')}</datalist>`;
  return modal({ title: L(a ? 'edit' : 'new_account'), body: form, actions: [{ label: L('cancel'), cls: 'ghost', value: null },
    { label: L('save'), cls: 'primary', onClick: async () => {
      if (!form.reportValidity()) return false;
      const d = formData(form);
      d.opening_balance = toCents(d.opening_balance || '0');
      if (Number.isNaN(d.opening_balance)) { toast(errMsg({ error: 'invalid_opening_balance' }), 'error'); return false; }
      try { const r = a ? await api('PUT', '/bank-accounts/' + a.id, d) : await api('POST', '/bank-accounts', d); await loadRefs(); toast(t('saved')); return r; } catch (e) { toast(errMsg(e), 'error'); return false; }
    } }] });
}
async function transferForm(fromId) {
  const accs = state.banks.filter((a) => !a.archived);
  const opts = (v) => options(accs.map((a) => [a.id, `${a.name} (${t(a.scope === 'company' ? 'company_short' : 'personal_short')}) · ${money(a.balance)}`]), v);
  const form = document.createElement('form'); form.className = 'grid2';
  form.innerHTML = `${field('from_account', `<select name="from_account_id">${opts(fromId || accs[0]?.id)}</select>`)}${field('to_account', `<select name="to_account_id">${opts(accs.find((a) => a.id !== (fromId || accs[0]?.id))?.id)}</select>`)}
    ${field('amount', `<input name="amount" inputmode="decimal" required dir="ltr" class="big-input">`)}${field('date', `<input type="date" name="date" value="${state.today}" required>`)}
    ${field('description', '<input name="description" maxlength="300">', { full: true })}
    <p class="hint full">${esc(state.lang === 'ar' ? 'التحويل بين الحسابات لا يُحتسب كمدخول أو مصروف.' : 'Un virement entre comptes n\'est ni une recette ni une dépense.')}</p>`;
  return modal({ title: L('transfer'), body: form, actions: [{ label: L('cancel'), cls: 'ghost', value: null }, { label: L('confirm'), cls: 'primary', onClick: async () => {
    if (!form.reportValidity()) return false;
    const d = formData(form); d.amount = toCents(d.amount);
    try { await api('POST', '/bank-transfer', d); await loadRefs(); toast(t('saved')); return true; } catch (e) { toast(errMsg(e), 'error'); return false; }
  } }] });
}
async function movementForm(acc, type) {
  const form = document.createElement('form'); form.className = 'grid2';
  form.innerHTML = `<div class="scope-banner sc-${acc.scope} full">${L(type)} · ${esc(acc.name)}</div>
    ${field('amount', '<input name="amount" inputmode="decimal" required dir="ltr" class="big-input">')}${field('date', `<input type="date" name="date" value="${state.today}" required>`)}
    ${field('payment_method', `<select name="payment_method">${pmOptions('cash')}</select>`)}${field('description', '<input name="description" maxlength="300">')}
    <p class="hint full">${esc(state.lang === 'ar' ? 'لتسجيل مدخول أو مصروف حقيقي استعمل أقسام المداخيل والمصاريف واختر هذا الحساب البنكي. الإيداع والسحب هنا حركات نقدية فقط.' : 'Pour une vraie recette/dépense, utilisez les sections Recettes/Dépenses avec ce compte. Dépôt et retrait ici sont de simples mouvements de trésorerie.')}</p>`;
  return modal({ title: L(type), body: form, actions: [{ label: L('cancel'), cls: 'ghost', value: null }, { label: L('save'), cls: 'primary', onClick: async () => {
    if (!form.reportValidity()) return false;
    const d = formData(form); d.amount = toCents(d.amount); d.type = type;
    try { await api('POST', `/bank-accounts/${acc.id}/movements`, d); toast(t('saved')); return true; } catch (e) { toast(errMsg(e), 'error'); return false; }
  } }] });
}

export async function bankDetail(el, id, q) {
  const l = await GET(`/bank-accounts/${id}` + qs({ from: q.from || '', to: q.to || '' }));
  const a = l.account;
  const TYPE = { income: 'income_one', expense: 'expense_one', deposit: 'deposit', withdrawal: 'withdrawal', transfer_in: 'transfer_in', transfer_out: 'transfer_out' };
  el.innerHTML = `
    ${pageHead(['', ''], { crumbs: `<a href="#/bank">${esc(t('bank'))}</a> / <span>${esc(t(a.scope))}</span>`,
    actions: `<button class="btn success sm" data-mv="deposit">${icon('up', 16)} ${esc(t('deposit'))}</button>
      <button class="btn danger sm" data-mv="withdrawal">${icon('down', 16)} ${esc(t('withdrawal'))}</button>
      <button class="btn ghost sm" id="trf">${icon('swap', 16)} ${esc(t('transfer'))}</button>
      <button class="btn ghost sm" id="imp">${icon('upload', 16)} ${esc(t('import_statement'))}</button>
      <button class="btn ghost sm" id="edit">${icon('edit', 16)}</button>` })}
    <div class="acc-hero sc-${a.scope}"><div>${icon('bank', 30)}<div><h1>${esc(a.name)}</h1><p>${esc(a.bank_name)} · <span dir="ltr">${esc(a.account_number || '')}</span></p></div></div>
      <div class="ah-bal"><small>${esc(LL('balance'))}</small><b>${moneyHtml(a.balance)}</b><small>${esc(t('opening_balance'))}: ${money(a.opening_balance)} (${fdate(a.opening_date)})</small></div></div>
    <form class="toolbar card" id="flt">${field('from', `<input type="date" name="from" value="${esc(q.from || '')}">`)}${field('to', `<input type="date" name="to" value="${esc(q.to || '')}">`)}
      <button class="btn ghost sm">${icon('filter', 16)}</button></form>
    <section class="card flush"><div class="card-h pad"><h2>${L('movements')}</h2><span class="muted small">${esc(t('balance_short'))}: ${money(l.opening)} → ${money(l.closing)}</span></div>
      ${l.rows.length ? `<table class="tbl"><thead><tr><th>${L('date')}</th><th>${L('type')}</th><th class="hide-sm">${L('ref')}</th><th>${L('description')}</th><th class="r">${L('amount_short')}</th><th class="r">${L('balance_short')}</th><th></th></tr></thead>
      <tbody>${l.rows.map((r) => `<tr><td class="nowrap">${fdate(r.date)}</td><td><span class="chip ${r.signed > 0 ? 'pos' : 'neg'}">${esc(t(TYPE[r.type]))}</span></td><td class="mono hide-sm">${esc(r.ref || '')}</td>
        <td>${esc(r.description || '')}</td><td class="r amt ${r.signed > 0 ? 'income' : 'expense'}">${moneyHtml(r.signed, { sign: true })}</td><td class="r">${moneyHtml(r.balance)}</td>
        <td>${r.src === 'mv' ? `<button class="icon-btn" data-delmv="${r.id}">${icon('trash', 16)}</button>` : `<button class="icon-btn" data-tx="${r.id}">${icon('edit', 16)}</button>`}</td></tr>`).join('')}</tbody></table>` : empty('no_data_period')}
    </section>`;
  on(el, 'click', '[data-mv]', async (e, b) => { if (await movementForm(a, b.dataset.mv)) reroute(); });
  on(el, 'click', '[data-delmv]', async (e, b) => { if (await confirmBox('confirm_delete')) { await api('DELETE', '/bank-movements/' + b.dataset.delmv); reroute(); } });
  on(el, 'click', '[data-tx]', async (e, b) => { const tx = await GET('/transactions/' + b.dataset.tx); if (await txForm({ scope: tx.scope, kind: tx.kind, tx })) reroute(); });
  $('#trf', el).onclick = async () => { if (await transferForm(a.id)) reroute(); };
  $('#edit', el).onclick = async () => {
    const r = await accountForm(a);
    if (r) reroute();
  };
  $('#imp', el).onclick = () => importFlow(a);
  $('#flt', el).addEventListener('submit', (e) => { e.preventDefault(); const d = Object.fromEntries(new FormData(e.target)); go(`#/bank/${id}` + qs(d)); });
  // delete account (from edit dialog area)
  const del = document.createElement('button');
  del.className = 'btn danger-ghost sm'; del.innerHTML = `${icon('trash', 16)} ${esc(t('delete'))}`;
  del.onclick = async () => { if (!(await confirmBox('confirm_delete_bank'))) return; try { await api('DELETE', '/bank-accounts/' + id); await loadRefs(); go('#/bank'); } catch (er) { toast(errMsg(er), 'error'); } };
  $('.ph-actions', el).appendChild(del);
}

async function importFlow(acc) {
  const body = document.createElement('div');
  body.innerHTML = `<p class="hint">${esc(LL('import_help'))}</p><label class="file-drop big">${icon('upload', 22)} <span>CSV / XLSX</span><input type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"></label><div id="pv"></div>`;
  let file = null, preview = null;
  const load = async (mapping) => {
    const fd = new FormData(); fd.append('file', file); if (mapping) fd.append('mapping', JSON.stringify(mapping));
    try { preview = await api('POST', `/bank-accounts/${acc.id}/import/preview`, undefined, { form: fd }); draw(); } catch (e) { toast(errMsg(e), 'error'); }
  };
  const draw = () => {
    const p = preview, kinds = { pos: cats(acc.scope, 'income'), neg: cats(acc.scope, 'expense') };
    const hdr = (k) => `<select data-map="${k}">${options(p.headers.map((h, i) => [i, h || `#${i + 1}`]), p.mapping[k], { empty: '—' })}</select>`;
    $('#pv', body).innerHTML = `<h4>${L('mapping')}</h4><div class="grid5">${['date', 'label', 'debit', 'credit', 'amount'].map((k) => `<label class="field"><span class="flabel">${L('col_' + k)}</span>${hdr(k)}</label>`).join('')}</div>
      <div class="sum-strip"><div><span>${L('st_new')}</span><b>${p.summary.new}</b></div><div class="pos"><span>${L('st_matched')}</span><b>${p.summary.matched}</b></div><div><span>${L('st_imported')}</span><b>${p.summary.imported}</b></div></div>
      <div class="grid2">${field('category', `<select id="defcat-in">${options(kinds.pos.map((c) => [c.id, catName(c)]), '', { empty: `${t('income')}: ${t('uncategorized')}` })}</select>`)}
        ${field('category', `<select id="defcat-out">${options(kinds.neg.map((c) => [c.id, catName(c)]), '', { empty: `${t('expense')}: ${t('uncategorized')}` })}</select>`)}</div>
      <div class="tbl-wrap"><table class="tbl imp"><thead><tr><th>#</th><th>${L('date')}</th><th>${L('description')}</th><th class="r">${L('amount_short')}</th><th>${L('status')}</th><th>${L('actions')}</th></tr></thead>
      <tbody>${p.lines.map((l, k) => !l.valid ? `<tr class="muted"><td>${l.line}</td><td colspan="5">${esc(l.raw.join(' | ').slice(0, 120))}</td></tr>` : `<tr data-k="${k}">
        <td>${l.line}</td><td class="nowrap">${fdate(l.date)}</td><td>${esc(l.label)}${l.match ? `<br><small class="muted">↔ ${esc(l.match.ref || '')} ${esc(l.match.party || l.match.description || '')} · ${fdate(l.match.date)}</small>` : ''}</td>
        <td class="r amt ${l.amount > 0 ? 'income' : 'expense'}">${moneyHtml(l.amount, { sign: true })}</td><td><span class="badge st-${l.status}">${esc(t('st_' + l.status))}</span></td>
        <td>${l.status === 'imported' ? '—' : `<select class="act">${options([...(l.match ? [['link', t('act_link')]] : []), ['transaction', t('act_tx')], ['movement', t('act_mv')], ['skip', t('act_skip')]], l.match ? 'link' : 'transaction')}</select>`}</td></tr>`).join('')}</tbody></table></div>`;
  };
  $('input[type=file]', body).onchange = (e) => { file = e.target.files[0]; if (file) load(); };
  on(body, 'change', '[data-map]', () => { const m = {}; $$('[data-map]', body).forEach((s) => { m[s.dataset.map] = s.value === '' ? null : Number(s.value); }); load(m); });
  const r = await modal({ title: L('import_statement'), body, wide: true, actions: [{ label: L('cancel'), cls: 'ghost', value: null }, { label: L('do_import'), cls: 'primary', onClick: async () => {
    if (!preview) { toast(errMsg({ error: 'file_required' }), 'error'); return false; }
    const ci = $('#defcat-in', body).value, co = $('#defcat-out', body).value;
    const decisions = $$('tr[data-k]', body).map((tr) => { const l = preview.lines[tr.dataset.k]; const s = $('.act', tr);
      return s ? { hash: l.hash, date: l.date, amount: l.amount, label: l.label, action: s.value, match_id: l.match?.id, match_type: l.match?.type, category_id: (l.amount > 0 ? ci : co) || null } : null; }).filter(Boolean);
    try { const out = await api('POST', `/bank-accounts/${acc.id}/import/commit`, { decisions });
      toast(`✓ ${t('act_link')}: ${out.linked} · ${t('act_tx')}: ${out.transactions} · ${t('act_mv')}: ${out.movements}`); return true; } catch (e) { toast(errMsg(e), 'error'); return false; }
  } }] });
  if (r) reroute();
}

// ======================= DOCUMENTS =======================
export async function documentsPage(el, m, q) {
  const docs = await GET('/documents' + qs({ q: q.q || '', doc_type: q.doc_type || '', scope: q.scope || '', from: q.from || '', to: q.to || '' }));
  const DT = ['invoice', 'receipt', 'bank', 'admin', 'other'];
  el.innerHTML = `
    ${pageHead('documents', { actions: `<button class="btn primary" id="up">${icon('upload', 18)} ${esc(t('upload'))}</button>` })}
    <form class="toolbar card" id="flt">
      <input name="q" value="${esc(q.q || '')}" placeholder="${esc(t('invoice_number'))}, ${esc(t('ref'))}, ${esc(t('file'))}…">
      <select name="doc_type">${options(DT.map((d) => [d, t('dt_' + d)]), q.doc_type, { empty: t('doc_type') + ': ' + t('all') })}</select>
      <select name="scope">${options([['company', t('company')], ['personal', t('personal')]], q.scope, { empty: t('account') + ': ' + t('all') })}</select>
      <input type="date" name="from" value="${esc(q.from || '')}" aria-label="${esc(t('from'))}"><input type="date" name="to" value="${esc(q.to || '')}" aria-label="${esc(t('to'))}">
      <button class="btn ghost sm">${icon('search', 16)}</button></form>
    ${docs.length ? `<div class="doc-grid">${docs.map((d) => `<div class="doc-card">
      <a class="dc-thumb" href="/api/documents/${d.id}/file" target="_blank" rel="noopener">${d.mime.startsWith('image/') ? `<img loading="lazy" src="/api/documents/${d.id}/file" alt="">` : `<span class="dc-ext">${esc((d.original_name.split('.').pop() || 'doc').toUpperCase())}</span>`}</a>
      <div class="dc-body"><b title="${esc(d.original_name)}">${esc(d.original_name)}</b>
        <small>${esc(t('dt_' + d.doc_type))} · ${fdate(d.date)} · ${sizeFmt(d.size)}</small>
        ${d.tx_ref ? `<small class="chip sc-${d.tx_scope}">${esc(d.tx_ref)}${d.tx_invoice_number ? ' · ' + esc(d.tx_invoice_number) : ''}</small>` : ''}
        ${d.invoice_number ? `<small class="chip">${icon('invoice', 12)} ${esc(d.invoice_number)}</small>` : ''}${d.description ? `<small>${esc(d.description)}</small>` : ''}</div>
      <div class="dc-act"><a class="icon-btn" href="/api/documents/${d.id}/file?download=1" aria-label="download">${icon('download', 16)}</a>
        ${d.transaction_id ? `<button class="icon-btn" data-tx="${d.transaction_id}">${icon('eye', 16)}</button>` : ''}<button class="icon-btn" data-del="${d.id}">${icon('trash', 16)}</button></div></div>`).join('')}</div>` : empty()}`;
  $('#flt', el).addEventListener('submit', (e) => { e.preventDefault(); go('#/documents' + qs(Object.fromEntries(new FormData(e.target)))); });
  on(el, 'click', '[data-del]', async (e, b) => { if (await confirmBox('confirm_delete_doc')) { await api('DELETE', '/documents/' + b.dataset.del); toast(t('deleted')); reroute(); } });
  on(el, 'click', '[data-tx]', async (e, b) => { const tx = await GET('/transactions/' + b.dataset.tx); if (await txForm({ scope: tx.scope, kind: tx.kind, tx })) reroute(); });
  $('#up', el).onclick = async () => {
    const form = document.createElement('form'); form.className = 'grid2';
    form.innerHTML = `<label class="file-drop big full">${icon('upload', 22)} <span>${esc(LL('files_hint'))}</span><input type="file" name="f" multiple required accept="application/pdf,image/*,.doc,.docx,.xls,.xlsx,.csv,.txt"></label><small class="hint full file-names"></small>
      ${field('doc_type', `<select name="doc_type">${options(DT.map((d) => [d, LL('dt_' + d)]), 'invoice')}</select>`)}${field('date', `<input type="date" name="date" value="${state.today}">`)}
      ${field('ref', '<input name="ref" placeholder="ER-2026-0001" dir="ltr">', { hint: esc(t('linked_to')) + '…' })}${field('description', '<input name="description" maxlength="300">')}`;
    $('input[type=file]', form).onchange = (e) => { $('.file-names', form).textContent = [...e.target.files].map((f) => f.name).join(', '); };
    const ok = await modal({ title: L('upload'), body: form, actions: [{ label: L('cancel'), cls: 'ghost', value: null }, { label: L('save'), cls: 'primary', onClick: async () => {
      if (!form.reportValidity()) return false;
      const d = formData(form);
      const fd = new FormData(); [...$('input[type=file]', form).files].forEach((f) => fd.append('files', f));
      fd.append('doc_type', d.doc_type); fd.append('date', d.date); fd.append('description', d.description);
      if (d.ref) {
        const r = await GET('/transactions' + qs({ q: d.ref.trim(), limit: 20 }));
        const tx = r.rows.find((x) => x.ref.toLowerCase() === d.ref.trim().toLowerCase());
        if (!tx) { toast(errMsg({ error: 'not_found' }) + ': ' + d.ref, 'error'); return false; }
        fd.append('transaction_id', tx.id); if (tx.invoice_id) fd.append('invoice_id', tx.invoice_id);
      }
      try { await api('POST', '/documents', undefined, { form: fd }); toast(t('saved')); return true; } catch (e) { toast(errMsg(e), 'error'); return false; }
    } }] });
    if (ok) reroute();
  };
}

// ======================= REPORTS =======================
const RTYPES = ['company-income', 'company-expense', 'company-monthly', 'company-annual', 'personal-income', 'personal-expense', 'personal-monthly', 'personal-annual', 'bank', 'all', 'invoices'];
export async function reportsPage(el, q) {
  const type = RTYPES.includes(q.type) ? q.type : 'company-monthly';
  const y = Number(q.year) || cy(), mo = Number(q.month) || Number(state.today.slice(5, 7));
  const isMonthly = type.endsWith('monthly'), isAnnual = type.endsWith('annual');
  const rangeType = !isMonthly && !isAnnual;
  const params = isMonthly ? { year: y, month: mo } : isAnnual ? { year: y } : { from: q.from || `${y}-01-01`, to: q.to || `${y}-12-31` };
  el.innerHTML = `${pageHead('reports')}
    <div class="rep-layout">
      <aside class="card rep-side"><h3>${L('report_type')}</h3><div class="rep-types">${RTYPES.map((r, i) => `<a class="${r === type ? 'on' : ''}" href="#/reports${qs({ type: r, year: y, month: mo })}"><span class="n">${i + 1}</span>${L('r_' + r.replace('-', '_'))}</a>`).join('')}</div></aside>
      <div class="rep-main">
        <form class="card toolbar" id="rp">
          ${isMonthly ? `<select name="month">${monthOptions(mo)}</select>` : ''}
          ${!rangeType ? `<select name="year">${yearOptions(y)}</select>` : `${field('from', `<input type="date" name="from" value="${params.from}">`)}${field('to', `<input type="date" name="to" value="${params.to}">`)}
            <div class="quick-per">${[['Q1', '01-01', '03-31'], ['Q2', '04-01', '06-30'], ['Q3', '07-01', '09-30'], ['Q4', '10-01', '12-31'], [String(y), '01-01', '12-31']].map(([l, f, tt]) => `<a class="chip" href="#/reports${qs({ type, year: y, from: `${y}-${f}`, to: `${y}-${tt}` })}">${l}</a>`).join('')}</div>`}
          <button class="btn primary sm">${esc(t('generate'))}</button>
          <span class="grow"></span>
          <button type="button" class="btn ghost sm" id="pdf">${icon('print', 16)} PDF</button>
          <button type="button" class="btn ghost sm" data-x="xlsx">${icon('download', 16)} Excel</button>
          <button type="button" class="btn ghost sm" data-x="csv">${icon('download', 16)} CSV</button>
        </form>
        <div class="paper" id="paper"><div class="loading"><span></span></div></div>
      </div></div>`;
  $('#rp', el).addEventListener('submit', (e) => { e.preventDefault(); go('#/reports' + qs({ type, year: y, month: mo, ...Object.fromEntries(new FormData(e.target)) })); });
  if (!rangeType) $('#rp', el).addEventListener('change', (e) => e.currentTarget.requestSubmit());
  on(el, 'click', '[data-x]', (e, b) => download(`/reports/${type}${qs({ ...params, format: b.dataset.x })}`, `rapport.${b.dataset.x}`));
  const r = await GET(`/reports/${type}` + qs(params));
  const paper = $('#paper', el);
  paper.innerHTML = reportHtml(r);
  if (r.chart) drawReportChart(paper, r.chart);
  const doPrint = () => printDoc(reportHtml(r), (root) => { if (r.chart) drawReportChart(root, r.chart, true); });
  $('#pdf', el).onclick = doPrint;
  if (q.show) { history.replaceState(null, '', '#/reports' + qs({ type, ...params })); setTimeout(doPrint, 400); }
}
function drawReportChart(root, ch, print = false) {
  const cv = $('canvas', root); if (!cv || !window.Chart) return;
  new window.Chart(cv, { type: 'bar', data: { labels: MONTHS_FR.map((m, i) => `${MONTHS_AR[i]}`), datasets: [
    { label: 'المداخيل · Recettes', data: ch.income, backgroundColor: '#16a34a' }, { label: 'المصاريف · Dépenses', data: ch.expense, backgroundColor: '#dc2626' },
    { label: 'النتيجة · Résultat', data: ch.result, type: 'line', borderColor: '#0b2545', backgroundColor: '#0b2545' }] },
  options: { animation: false, responsive: true, maintainAspectRatio: false, devicePixelRatio: print ? 2 : undefined,
    plugins: { legend: { labels: { color: '#334155', font: { family: 'Cairo' } } } }, scales: { x: { ticks: { color: '#334155', font: { family: 'Cairo', size: 10 } } }, y: { ticks: { color: '#334155', callback: (v) => (v / 100).toLocaleString('fr-FR') } } } } });
}
function reportHtml(r) {
  const c = r.company || {};
  const cell = (col, v) => (v == null || v === '' ? '' : col.type === 'money' ? `<span class="num ${v < 0 ? 'neg' : ''}" dir="ltr">${money(v)}</span>` : col.type === 'date' ? fdate(v) : esc(v));
  const period = r.period_ar ? `${esc(r.period_ar)} · ${esc(r.period_fr)}` : `${fdate(r.from)} → ${fdate(r.to)}`;
  return `<div class="pdoc">
    <header class="pd-head"><div class="pd-brand"><img src="/icons/icon.svg" width="44" height="44" alt=""><div><h1>RACHID FINANCE</h1><small>إدارة مالية ذكية · Gestion financière intelligente</small></div></div>
      <div class="pd-co">${esc(c.company_name || c.trade_name || '')}<br>${esc(c.owner_name || '')}<br>${esc(c.address || '')}${c.ice ? '<br>ICE: ' + esc(c.ice) : ''}</div></header>
    <div class="pd-title-band"><h2>${esc(r.title_ar)}</h2><h3>${esc(r.title_fr)}</h3><p>${period}</p></div>
    <div class="pd-summary">${r.summary.map((s) => `<div class="${s.tone || ''}"><small>${esc(s.ar)}<br>${esc(s.fr)}</small><b dir="ltr">${s.type === 'int' ? s.value : money(s.value)}</b></div>`).join('')}</div>
    ${r.chart ? '<div class="pd-chart"><canvas></canvas></div>' : ''}
    ${r.sections.map((s) => `<section class="pd-sec"><h4>${esc(s.title_ar)} <small>· ${esc(s.title_fr)}</small></h4>
      ${s.rows.length ? `<table class="pd-tbl"><thead><tr>${s.columns.map((col) => `<th class="${col.type === 'money' || col.type === 'int' ? 'r' : ''}">${esc(col.ar)}<br><small>${esc(col.fr)}</small></th>`).join('')}</tr></thead>
      <tbody>${s.rows.map((o) => `<tr>${s.columns.map((col) => `<td class="${col.type === 'money' || col.type === 'int' ? 'r' : ''}">${cell(col, o[col.key])}</td>`).join('')}</tr>`).join('')}</tbody>
      ${s.footer ? `<tfoot><tr>${s.columns.map((col) => `<td class="${col.type === 'money' || col.type === 'int' ? 'r' : ''}">${cell(col, s.footer[col.key])}</td>`).join('')}</tr></tfoot>` : ''}</table>` : '<p class="muted">— لا توجد عمليات · Aucune opération —</p>'}</section>`).join('')}
    <footer class="pd-foot">RACHID FINANCE · ${esc(t2('generated_on') && 'تاريخ الإنشاء · Généré le')} ${new Date(r.generated_at).toLocaleString('fr-FR', { timeZone: 'Africa/Casablanca' })}</footer></div>`;
}

// ======================= SETTINGS =======================
export async function settingsPage(el) {
  const [s, backups, sessions] = await Promise.all([GET('/settings'), GET('/backups'), GET('/auth/sessions')]);
  const inp = (k, attrs = '') => `<input name="${k}" value="${esc(s[k] || '')}" ${attrs}>`;
  el.innerHTML = `${pageHead('settings')}
    <div class="settings">
    <form class="card" id="info"><h2>${icon('user')} ${L('owner_info')}</h2><div class="grid2">
      ${field('owner_name', inp('owner_name'))}${field('email', inp('email', 'type="email" dir="ltr"'))}${field('phone', inp('phone', 'type="tel" dir="ltr"'))}</div>
      <h2>${icon('building')} ${L('company_info')}</h2><div class="grid2">
      ${field('company_name', inp('company_name'))}${field('trade_name', inp('trade_name'))}${field('address', inp('address'), { full: true })}
      ${field('ice', inp('ice', 'dir="ltr"'))}${field('if_number', inp('if_number', 'dir="ltr"'))}${field('rc', inp('rc', 'dir="ltr"'))}</div>
      <h2>${icon('gear')} ${L('preferences')}</h2><div class="grid2">
      ${field('language', `<select name="language">${options([['ar', 'العربية (+ Français)'], ['fr', 'Français (+ العربية)']], s.language)}</select>`)}
      ${field('default_tva', `<select name="default_tva">${options([0, 7, 10, 14, 20].map((r) => [r, r + ' %']), Number(s.default_tva ?? 20))}</select>`, { hint: esc(LL('default_tva_hint')) })}
      ${field('currency', `<select name="currency">${options([['DH', 'DH – درهم مغربي'], ['MAD', 'MAD']], s.currency)}</select>`)}
      ${field('date_format', `<input value="jj/mm/aaaa – يوم/شهر/سنة" readonly>`)}${field('timezone', '<input value="Africa/Casablanca (Maroc – المغرب)" readonly dir="ltr">')}</div>
      <div class="form-actions"><button class="btn primary">${L('save')}</button></div></form>

    <section class="card"><h2>${icon('filter')} ${L('manage_categories')}</h2><div class="cat-mgr">${['company', 'personal'].map((sc) => ['income', 'expense'].map((k) => `
      <div class="cm-col"><h3 class="sc-${sc}">${esc(t(`${sc}_${k}`))}</h3><ul>${cats(sc, k, true).map((c) => `<li class="${c.archived ? 'archived' : ''}" data-c="${c.id}"><span>${esc(c.name_ar)}<small>${esc(c.name_fr)}</small></span>
        <span><button class="icon-btn" data-ren="${c.id}">${icon('edit', 15)}</button><button class="icon-btn" data-arc="${c.id}" title="${esc(t('archived'))}">${icon(c.archived ? 'check' : 'trash', 15)}</button></span></li>`).join('')}</ul>
        <button class="btn ghost sm" data-addc="${sc}:${k}">${icon('plus', 15)} ${esc(t('new_category'))}</button></div>`).join('')).join('')}</div></section>

    <section class="card"><h2>${icon('shield')} ${L('security')}</h2>
      <form class="grid2" id="pw">${field('username', `<input name="username" value="${esc(s.username)}" dir="ltr" autocomplete="username">`)}${field('current_password', '<input type="password" name="current" required autocomplete="current-password" dir="ltr">')}
        ${field('new_password', '<input type="password" name="password" required minlength="8" autocomplete="new-password" dir="ltr">')}${field('confirm_password', '<input type="password" name="password2" required minlength="8" autocomplete="new-password" dir="ltr">')}
        <div class="form-actions full"><button class="btn primary">${L('change_password')}</button></div></form>
      <h3>${L('sessions')}</h3><ul class="sess">${sessions.map((x) => `<li>${x.current ? `<b>${esc(t('this_device'))}</b> · ` : ''}<small>${esc((x.user_agent || '').slice(0, 90))}</small><small>${fdate(x.created_at)}</small></li>`).join('')}</ul>
      <button class="btn ghost sm" id="lo">${L('logout_others')}</button></section>

    <section class="card"><h2>${icon('download')} ${L('backups')}</h2>
      <form class="grid2" id="bk"><label class="check"><input type="checkbox" name="backup_auto" ${s.backup_auto === '1' ? 'checked' : ''}> ${esc(LL('backup_auto'))}</label>
        ${field('backup_keep', `<input type="number" name="backup_keep" min="1" max="365" value="${esc(s.backup_keep)}" dir="ltr">`)}</form>
      <div class="btn-row"><button class="btn ghost" id="snap">${icon('check', 16)} ${esc(t('backup_now'))}</button></div>
      <details><summary>${L('local_backups')} (${backups.length})</summary><ul class="sess">${backups.map((b) => `<li><span class="mono">${esc(b.name)}</span><small>${sizeFmt(b.size)}</small></li>`).join('')}</ul></details>
      <div class="bk-box"><h3>${L('backup_download')}</h3><p class="hint">${esc(LL('backup_download_help'))}</p><button class="btn primary" id="dl">${icon('download', 16)} ${esc(t('backup_download'))}</button></div>
      <div class="bk-box warn"><h3>${L('backup_restore')}</h3><p class="hint">${esc(LL('backup_restore_warn'))}</p>
        <form id="rs" class="grid2"><input type="file" name="file" accept=".rfbackup" required>${field('backup_password', '<input type="password" name="password" required dir="ltr">')}
        <div class="form-actions full"><button class="btn danger">${icon('upload', 16)} ${esc(t('backup_restore'))}</button></div></form></div></section>

    <section class="card"><h2>${icon('swap')} ${L('data_io')}</h2>
      <div class="btn-row"><button class="btn ghost" id="xall">${icon('download', 16)} ${esc(t('export_all'))}</button></div>
      <h3>${L('import_tx')}</h3><p class="hint">${esc(LL('import_tx_help'))}</p>
      <form id="itx" class="btn-row"><input type="file" name="file" accept=".csv,.xlsx" required><button class="btn ghost">${icon('upload', 16)} ${esc(t('do_import'))}</button></form></section>
    <p class="center muted small">RACHID FINANCE v1.0 · ${esc(t('slogan'))}</p></div>`;

  $('#info', el).addEventListener('submit', async (e) => {
    e.preventDefault();
    try { state.settings = { ...state.settings, ...(await api('PUT', '/settings', formData(e.target))) };
      toast(t('saved')); if (document.documentElement.lang !== state.settings.language) { setLang(state.settings.language); location.reload(); } } catch (er) { toast(errMsg(er), 'error'); }
  });
  on(el, 'click', '[data-addc]', async (e, b) => { const [sc, k] = b.dataset.addc.split(':'); if (await newCategory(sc, k)) reroute(); });
  on(el, 'click', '[data-ren]', async (e, b) => {
    const c = state.categories.find((x) => x.id === Number(b.dataset.ren));
    const form = document.createElement('form'); form.className = 'grid2';
    form.innerHTML = `${field('name_ar', `<input name="name_ar" value="${esc(c.name_ar)}" required>`)}${field('name_fr', `<input name="name_fr" value="${esc(c.name_fr)}" dir="ltr">`)}`;
    const ok = await modal({ title: L('edit'), body: form, actions: [{ label: L('cancel'), cls: 'ghost', value: null }, { label: L('save'), cls: 'primary', onClick: async () => {
      await api('PUT', '/categories/' + c.id, { ...formData(form), archived: c.archived }); return true; } }] });
    if (ok) { await loadRefs(); reroute(); }
  });
  on(el, 'click', '[data-arc]', async (e, b) => {
    const c = state.categories.find((x) => x.id === Number(b.dataset.arc));
    if (c.archived) await api('PUT', '/categories/' + c.id, { archived: false }); else await api('DELETE', '/categories/' + c.id);
    await loadRefs(); reroute();
  });
  $('#pw', el).addEventListener('submit', async (e) => {
    e.preventDefault(); const d = formData(e.target);
    if (d.password !== d.password2) return toast(t('password_mismatch'), 'error');
    try { await api('POST', '/auth/password', d); toast(t('saved')); e.target.reset(); } catch (er) { toast(errMsg(er), 'error'); }
  });
  $('#lo', el).onclick = async () => { await api('POST', '/auth/logout-others'); toast(t('saved')); reroute(); };
  $('#bk', el).addEventListener('change', async (e) => { const d = formData(e.currentTarget); await api('PUT', '/settings', { backup_auto: d.backup_auto ? '1' : '0', backup_keep: d.backup_keep }); toast(t('saved')); });
  $('#snap', el).onclick = async () => { try { await api('POST', '/backups/snapshot'); toast(t('saved')); reroute(); } catch (er) { toast(errMsg(er), 'error'); } };
  $('#dl', el).onclick = async () => {
    const form = document.createElement('form');
    form.innerHTML = `<p class="hint">${esc(LL('backup_download_help'))}</p>${field('current_password', '<input type="password" name="password" required dir="ltr" autocomplete="current-password">')}`;
    await modal({ title: L('backup_download'), body: form, actions: [{ label: L('cancel'), cls: 'ghost', value: null }, { label: L('confirm'), cls: 'primary', onClick: async () => {
      if (!form.reportValidity()) return false;
      try {
        const r = await fetch('/api/backups/export', { method: 'POST', headers: { 'X-RF-Request': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(formData(form)) });
        if (!r.ok) throw await r.json();
        saveBlob(await r.blob(), `rachid-finance-backup-${state.today}.rfbackup`); return true;
      } catch (er) { toast(errMsg(er), 'error'); return false; }
    } }] });
  };
  $('#rs', el).addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!(await confirmBox('backup_restore_warn'))) return;
    try { await api('POST', '/backups/restore', undefined, { form: new FormData(e.target) }); toast(t('restored')); setTimeout(() => { location.hash = '#/login'; location.reload(); }, 1200); } catch (er) { toast(errMsg(er), 'error'); }
  });
  $('#xall', el).onclick = () => download('/export/all.xlsx', 'rachid-finance.xlsx');
  $('#itx', el).addEventListener('submit', async (e) => {
    e.preventDefault();
    try { const r = await api('POST', '/import/transactions', undefined, { form: new FormData(e.target) });
      toast(`${t('imported_n')}: ${r.imported}${r.errors.length ? ` · ✗ ${r.errors.length} (${r.errors.slice(0, 3).map((x) => x.line).join(', ')})` : ''}`, r.errors.length ? 'error' : 'ok'); e.target.reset(); } catch (er) { toast(errMsg(er), 'error'); }
  });
}
