// RACHID FINANCE – النواة: API، الترجمة، التنسيق، النوافذ
// Core: API client, i18n, formatting, UI helpers
import { T, ERR } from './i18n.js';

export const state = { lang: 'ar', settings: {}, categories: [], banks: [], years: [], today: '' };

// ---------------- i18n ----------------
export function setLang(lang) {
  state.lang = lang === 'fr' ? 'fr' : 'ar';
  document.documentElement.lang = state.lang;
  document.documentElement.dir = state.lang === 'ar' ? 'rtl' : 'ltr';
}
const pair = (k) => (Array.isArray(k) ? k : T[k] || [k, k]);
/** plain text in the primary language */
export function t(k) { const p = pair(k); return state.lang === 'ar' ? p[0] : p[1]; }
/** secondary language text */
export function t2(k) { const p = pair(k); return state.lang === 'ar' ? p[1] : p[0]; }
/** bilingual label: primary + translation underneath */
export function L(k, cls = '') {
  const p = pair(k);
  const [a, b] = state.lang === 'ar' ? p : [p[1], p[0]];
  return `<span class="bi ${cls}"><span class="l1">${esc(a)}</span><span class="l2" dir="${state.lang === 'ar' ? 'ltr' : 'rtl'}">${esc(b)}</span></span>`;
}
/** inline bilingual "ar / fr" */
export function LL(k) { const p = pair(k); return state.lang === 'ar' ? `${p[0]} · ${p[1]}` : `${p[1]} · ${p[0]}`; }
export const catName = (c) => (c ? (state.lang === 'ar' ? c.name_ar || c.name_fr : c.name_fr || c.name_ar) : t('uncategorized'));
export const txCat = (tx) => (tx.category_ar ? (state.lang === 'ar' ? tx.category_ar : tx.category_fr || tx.category_ar) : t('uncategorized'));
export function errMsg(e) {
  const code = e && e.error;
  const p = ERR[code] || ERR.server_error;
  return (state.lang === 'ar' ? p[0] : p[1]) + (e && e.remaining != null ? ` (${money(e.remaining)})` : '') + (e && e.wait ? ` (${Math.ceil(e.wait / 60)} min)` : '');
}

// ---------------- format ----------------
const nf = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export function money(c, { sign = false, cur = true } = {}) {
  const v = (Number(c) || 0) / 100;
  let s = nf.format(Math.abs(v)).replace(/ | /g, ' ');
  if (v < 0) s = '−' + s; else if (sign && v > 0) s = '+' + s;
  return cur ? `${s} ${state.settings.currency || 'DH'}` : s;
}
export function moneyHtml(c, opts) { return `<span class="num" dir="ltr">${money(c, opts)}</span>`; }
export function toCents(s) {
  if (s == null) return NaN;
  let v = String(s).replace(/[\s  ]/g, '').replace(/dh|mad/gi, '');
  const lc = v.lastIndexOf(','), ld = v.lastIndexOf('.');
  if (lc > ld) v = v.replace(/\./g, '').replace(',', '.'); else v = v.replace(/,/g, '');
  if (!/^-?\d*(\.\d{0,2})?$/.test(v) || v === '' || v === '-') return NaN;
  return Math.round(Number(v) * 100);
}
export const centsToInput = (c) => (c == null ? '' : (c / 100).toFixed(2).replace(/\.00$/, ''));
export function fdate(iso) { if (!iso) return ''; const [y, m, d] = iso.slice(0, 10).split('-'); return `${d}/${m}/${y}`; }
export const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'ماي', 'يونيو', 'يوليوز', 'غشت', 'شتنبر', 'أكتوبر', 'نونبر', 'دجنبر'];
export const MONTHS_FR = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
export const monthName = (m) => (state.lang === 'ar' ? MONTHS_AR[m - 1] : MONTHS_FR[m - 1]);
export const monthPair = (m) => [MONTHS_AR[m - 1], MONTHS_FR[m - 1]];
export function today() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Casablanca', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
export const sizeFmt = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + ' Mo' : Math.max(1, Math.round(b / 1024)) + ' Ko');

// ---------------- API ----------------
export async function api(method, url, body, { form, blob } = {}) {
  const headers = { 'X-RF-Request': '1' };
  let payload;
  if (form) payload = form;
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  let r;
  try {
    r = await fetch('/api' + url, { method, headers, body: payload, credentials: 'same-origin' });
  } catch {
    throw { error: 'offline' };
  }
  if (r.status === 401 && !url.startsWith('/auth/')) { location.hash = '#/login'; throw { error: 'unauthorized' }; }
  if (blob && r.ok) return r;
  const j = await r.json().catch(() => ({ error: 'server_error' }));
  if (!r.ok) throw { status: r.status, ...j };
  return j;
}
export const GET = (u) => api('GET', u);
export const qs = (o) => '?' + new URLSearchParams(Object.entries(o).filter(([, v]) => v !== '' && v != null)).toString();

export async function download(url, fallbackName) {
  try {
    const r = await api('GET', url, undefined, { blob: true });
    const cd = r.headers.get('content-disposition') || '';
    const m = cd.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
    const name = m ? decodeURIComponent(m[1]) : fallbackName;
    saveBlob(await r.blob(), name);
  } catch (e) { toast(errMsg(e), 'error'); }
}
export function saveBlob(blob, name) {
  if (window.RFSave) return window.RFSave(blob, name); // Android app: save + share sheet
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// shared reference data
export async function loadRefs() {
  const [cats, banks, ys] = await Promise.all([GET('/categories'), GET('/bank-accounts'), GET('/years')]);
  state.categories = cats; state.banks = banks; state.years = ys.years; state.today = ys.today || today();
}
export const cats = (scope, kind, withArchived = false) => state.categories.filter((c) => c.scope === scope && c.kind === kind && (withArchived || !c.archived));

// ---------------- DOM helpers ----------------
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export function html(strings, ...vals) { return strings.reduce((a, s, i) => a + s + (i < vals.length ? vals[i] ?? '' : ''), ''); }
export function on(el, ev, sel, fn) { el.addEventListener(ev, (e) => { const t2 = e.target.closest(sel); if (t2 && el.contains(t2)) fn(e, t2); }); }

export function toast(msg, type = 'ok') {
  let box = $('#toasts');
  const d = document.createElement('div');
  d.className = `toast ${type}`; d.textContent = msg; d.setAttribute('role', 'status');
  box.appendChild(d);
  setTimeout(() => d.classList.add('out'), 3200);
  setTimeout(() => d.remove(), 3700);
}

export function modal({ title, body, actions = [], wide = false, onOpen }) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'modal-wrap';
    wrap.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">
      <header class="modal-h"><h2>${title}</h2><button class="icon-btn close" aria-label="${t('close')}">${icon('x')}</button></header>
      <div class="modal-b"></div>
      <footer class="modal-f"></footer></div>`;
    const b = $('.modal-b', wrap);
    if (typeof body === 'string') b.innerHTML = body; else b.appendChild(body);
    const f = $('.modal-f', wrap);
    const close = (v) => { wrap.classList.add('out'); setTimeout(() => wrap.remove(), 150); document.removeEventListener('keydown', key); resolve(v); };
    const key = (e) => { if (e.key === 'Escape') close(null); };
    document.addEventListener('keydown', key);
    for (const a of actions) {
      const btn = document.createElement('button');
      btn.className = `btn ${a.cls || ''}`; btn.innerHTML = a.label; btn.type = a.submit ? 'submit' : 'button';
      btn.addEventListener('click', async () => {
        if (!a.onClick) return close(a.value);
        btn.disabled = true;
        try { const r = await a.onClick(close, wrap); if (r !== false && r !== undefined) close(r); } finally { btn.disabled = false; }
      });
      f.appendChild(btn);
    }
    if (!actions.length) f.remove();
    $('.close', wrap).addEventListener('click', () => close(null));
    wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) close(null); });
    document.body.appendChild(wrap);
    const first = $('input:not([type=hidden]):not([readonly]),select,textarea', b);
    if (first && matchMedia('(pointer:fine)').matches) first.focus();
    if (onOpen) onOpen(wrap, close);
  });
}
export function confirmBox(msgKey, { danger = true, okKey = 'confirm' } = {}) {
  return modal({ title: L('confirm_title'), body: `<p class="confirm-msg">${typeof msgKey === 'string' && T[msgKey] ? L(msgKey) : esc(msgKey)}</p>`,
    actions: [{ label: L('cancel'), value: false, cls: 'ghost' }, { label: L(okKey), value: true, cls: danger ? 'danger' : 'primary' }] });
}

// form helpers
export function formData(form) {
  const o = {};
  for (const el of form.elements) {
    if (!el.name || el.disabled) continue;
    if (el.type === 'checkbox') o[el.name] = el.checked;
    else if (el.type !== 'file') o[el.name] = el.value;
  }
  return o;
}
export function field(labelKey, inner, { full = false, hint = '' } = {}) {
  return `<label class="field ${full ? 'full' : ''}"><span class="flabel">${L(labelKey)}</span>${inner}${hint ? `<small class="hint">${hint}</small>` : ''}</label>`;
}
export function options(list, value, { empty } = {}) {
  return (empty ? `<option value="">${esc(empty)}</option>` : '') + list.map(([v, label]) => `<option value="${esc(v)}" ${String(v) === String(value ?? '') ? 'selected' : ''}>${esc(label)}</option>`).join('');
}
export const PM = ['transfer', 'cash', 'check', 'card'];
export const pmOptions = (v) => options(PM.map((k) => [k, LL('pm_' + k)]), v || 'cash');

export function yearOptions(sel) {
  const ys = new Set(state.years);
  for (let y = Number(state.today.slice(0, 4)) + 1; y >= Number(state.today.slice(0, 4)) - 5; y--) ys.add(y);
  return options([...ys].sort((a, b) => b - a).map((y) => [y, y]), sel);
}
export const monthOptions = (sel) => options(Array.from({ length: 12 }, (_, i) => [i + 1, `${monthPair(i + 1)[state.lang === 'ar' ? 0 : 1]} · ${monthPair(i + 1)[state.lang === 'ar' ? 1 : 0]}`]), sel);

// ---------------- icons (inline SVG, stroke) ----------------
const P = {
  home: 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10',
  building: 'M4 21V5a2 2 0 012-2h8a2 2 0 012 2v16M16 9h2a2 2 0 012 2v10M8 7h4M8 11h4M8 15h4M3 21h18',
  user: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0',
  bank: 'M3 10l9-6 9 6M5 10v8M9 10v8M15 10v8M19 10v8M3 21h18',
  doc: 'M14 3H6a2 2 0 00-2 2v14a2 2 0 002 2h12a2 2 0 002-2V9zM14 3v6h6M8 13h8M8 17h6',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  search: 'M11 18a7 7 0 100-14 7 7 0 000 14zM21 21l-5-5',
  gear: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z',
  plus: 'M12 5v14M5 12h14',
  x: 'M6 6l12 12M18 6L6 18',
  edit: 'M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  up: 'M12 19V5M5 12l7-7 7 7',
  down: 'M12 5v14M19 12l-7 7-7-7',
  invoice: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6M9 16h3',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  year: 'M4 20V10M9 20V6M14 20v-8M19 20V4',
  clip: 'M21 11l-8.5 8.5a5 5 0 01-7-7L14 4a3.5 3.5 0 015 5l-8.5 8.5a2 2 0 01-3-3L15 7',
  download: 'M12 3v12M7 10l5 5 5-5M4 21h16',
  upload: 'M12 21V9M7 14l5-5 5 5M4 3h16',
  print: 'M6 9V3h12v6M6 18H4v-7h16v7h-2M8 14h8v7H8z',
  logout: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10',
  menu: 'M4 6h16M4 12h16M4 18h16',
  swap: 'M7 4l-4 4 4 4M3 8h14M17 20l4-4-4-4M21 16H7',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  check: 'M5 12l5 5 9-10',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 100-6 3 3 0 000 6z',
  wallet: 'M3 7h16a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V7zM3 7l12-4v4M16 13h2',
  filter: 'M3 5h18l-7 8v6l-4 2v-8z',
  trend: 'M3 17l6-6 4 4 8-8M15 7h6v6',
  chevl: 'M15 6l-6 6 6 6',
  chevr: 'M9 6l6 6-6 6',
  link: 'M10 14a4 4 0 006 0l3-3a4 4 0 00-6-6l-1 1M14 10a4 4 0 00-6 0l-3 3a4 4 0 006 6l1-1',
};
export function icon(name, size = 20) {
  return `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${P[name] || ''}"/></svg>`;
}

// Chart.js colours from CSS tokens
export function cssVar(n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }
