// RACHID FINANCE – الهيكل والتوجيه / Shell & routing
import { state, setLang, t, L, LL, esc, api, GET, loadRefs, icon, $, $$, toast, errMsg } from './core.js';
import { quickAdd } from './components.js';
import * as P from './pages.js';
import * as P2 from './pages2.js';

const NAV = [
  { group: null, items: [['#/', 'home', 'dashboard']] },
  { group: 'company', items: [['#/company/income', 'up', 'company_income'], ['#/company/expense', 'down', 'company_expense'], ['#/company/invoices', 'invoice', 'invoices_short'], ['#/company/monthly', 'calendar', 'monthly'], ['#/company/annual', 'year', 'annual']] },
  { group: 'personal', items: [['#/personal/income', 'up', 'personal_income'], ['#/personal/expense', 'down', 'personal_expense'], ['#/personal/monthly', 'calendar', 'monthly'], ['#/personal/annual', 'year', 'annual']] },
  { group: 'more', items: [['#/bank', 'bank', 'bank'], ['#/documents', 'doc', 'documents_short'], ['#/reports', 'chart', 'reports_short'], ['#/search', 'search', 'search_short'], ['#/settings', 'gear', 'settings']] },
];

const ROUTES = [
  [/^\/$/, P.dashboard],
  [/^\/(company|personal)\/(income|expense)$/, (el, m, q) => P.opsPage(el, m[1], m[2], q)],
  [/^\/(company|personal)\/monthly$/, (el, m, q) => P.monthlyPage(el, m[1], q)],
  [/^\/(company|personal)\/annual$/, (el, m, q) => P.annualPage(el, m[1], q)],
  [/^\/company\/invoices$/, (el, m, q) => P2.invoicesPage(el, q)],
  [/^\/bank$/, P2.bankPage],
  [/^\/bank\/(\d+)$/, (el, m, q) => P2.bankDetail(el, Number(m[1]), q)],
  [/^\/documents$/, P2.documentsPage],
  [/^\/reports$/, (el, m, q) => P2.reportsPage(el, q)],
  [/^\/search$/, (el, m, q) => P.searchPage(el, q)],
  [/^\/settings$/, P2.settingsPage],
];

function shell() {
  const nav = NAV.map((g) => `${g.group ? `<div class="nav-group sc-${g.group}">${L(g.group === 'more' ? 'more' : g.group)}</div>` : ''}
    ${g.items.map(([href, ic, key]) => `<a href="${href}" class="nav-link" data-href="${href}">${icon(ic, 19)}${L(key)}</a>`).join('')}`).join('');
  document.body.innerHTML = `
  <div class="app">
    <aside class="sidebar" id="sidebar">
      <a class="brand" href="#/"><img src="/icons/icon.svg" alt="" width="40" height="40"><span><b>RACHID FINANCE</b><small>${esc(t('tagline'))}</small></span></a>
      <nav>${nav}</nav>
      <button class="nav-link logout" id="logout">${icon('logout', 19)}${L('logout')}</button>
    </aside>
    <div class="scrim" id="scrim"></div>
    <div class="main">
      <header class="topbar">
        <button class="icon-btn menu-btn" id="menu" aria-label="menu">${icon('menu')}</button>
        <a class="brand-mini" href="#/"><img src="/icons/icon.svg" alt="" width="28" height="28"><b>RACHID FINANCE</b></a>
        <div class="tb-actions">
          <span class="offline-pill" id="offline" hidden>${esc(t('offline'))}</span>
          <button class="btn ghost sm" id="install" hidden>${icon('download', 16)} ${esc(t('install_app'))}</button>
          <button class="btn ghost sm lang-btn" id="lang">${state.lang === 'ar' ? 'FR' : 'ع'}</button>
          <a class="icon-btn" href="#/search" aria-label="${esc(t('search_short'))}">${icon('search')}</a>
          <button class="btn primary add-btn" id="add">${icon('plus', 18)}<span>${esc(t('add'))}</span></button>
        </div>
      </header>
      <main id="view" tabindex="-1"></main>
    </div>
    <nav class="bottom-nav">
      <a href="#/" data-href="#/">${icon('home')}<span>${esc(t('home'))}</span></a>
      <a href="#/company/monthly" data-href="#/company">${icon('building')}<span>${esc(t('company_short'))}</span></a>
      <button id="fab" class="fab" aria-label="${esc(t('add'))}">${icon('plus', 26)}</button>
      <a href="#/personal/monthly" data-href="#/personal">${icon('user')}<span>${esc(t('personal_short'))}</span></a>
      <button id="more">${icon('menu')}<span>${esc(t('more'))}</span></button>
    </nav>
  </div>
  <div id="toasts" aria-live="polite"></div>`;
  const openSide = (o) => document.body.classList.toggle('side-open', o);
  $('#menu').onclick = () => openSide(true);
  $('#more').onclick = () => openSide(true);
  $('#scrim').onclick = () => openSide(false);
  $('#sidebar').addEventListener('click', (e) => { if (e.target.closest('a')) openSide(false); });
  const add = () => quickAdd(() => route());
  $('#add').onclick = add; $('#fab').onclick = add;
  $('#logout').onclick = async () => { await api('POST', '/auth/logout').catch(() => {}); location.hash = '#/login'; location.reload(); };
  $('#lang').onclick = async () => {
    const lang = state.lang === 'ar' ? 'fr' : 'ar';
    await api('PUT', '/settings', { language: lang }).catch(() => {});
    state.settings.language = lang; setLang(lang); shell(); route();
  };
  const net = () => { $('#offline').hidden = navigator.onLine; };
  addEventListener('online', net); addEventListener('offline', net); net();
  if (deferredInstall) $('#install').hidden = false;
  $('#install').onclick = async () => { if (!deferredInstall) return; deferredInstall.prompt(); deferredInstall = null; $('#install').hidden = true; };
}

let deferredInstall = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; const b = $('#install'); if (b) b.hidden = false; });

let routeToken = 0;
async function route() {
  const raw = location.hash.slice(1) || '/';
  const [path, query] = raw.split('?');
  const q = Object.fromEntries(new URLSearchParams(query || ''));
  if (path === '/login') return authPage();
  if (!$('#view')) shell();
  const view = $('#view');
  // active nav
  $$('[data-href]').forEach((a) => {
    const h = a.dataset.href.slice(1);
    a.classList.toggle('active', h === '/' ? path === '/' : (path === h || path.startsWith(h + '/')));
  });
  const my = ++routeToken;
  const found = ROUTES.find(([re]) => re.test(path));
  view.innerHTML = '<div class="loading"><span></span></div>';
  try {
    const el = document.createElement('div');
    el.className = 'page';
    if (!found) { el.innerHTML = `<div class="empty">404</div>`; }
    else await found[1](el, path.match(found[0]), q);
    if (my !== routeToken) return;
    view.replaceChildren(el);
    if (!q.keep) window.scrollTo(0, 0);
  } catch (e) {
    if (e && e.error === 'unauthorized') return;
    console.error(e);
    view.innerHTML = `<div class="empty error">${esc(errMsg(e))}</div>`;
  }
}
export const reroute = route;

// ---------- login / first setup ----------
async function authPage() {
  const st = await GET('/auth/status').catch(() => ({ setup_required: false }));
  if (st.authenticated) { location.hash = '#/'; return; }
  setLang(st.language || 'ar');
  const setup = st.setup_required;
  document.body.innerHTML = `<div class="auth">
    <form class="auth-card" id="auth">
      <img src="/icons/icon.svg" alt="" width="72" height="72">
      <h1>RACHID FINANCE</h1>
      <p class="auth-tag">${esc(t('tagline'))}<br><small>${esc(state.lang === 'ar' ? 'Gestion financière intelligente' : 'إدارة مالية ذكية')}</small></p>
      <h2>${L(setup ? 'setup_title' : 'login')}</h2>
      ${setup ? `<p class="hint">${esc(LL('setup_help'))}</p>
        <label class="field"><span class="flabel">${L('owner_name')}</span><input name="owner_name" value="Rachid" autocomplete="name"></label>
        <label class="field"><span class="flabel">${L('company_name')}</span><input name="company_name" autocomplete="organization"></label>` : ''}
      <label class="field"><span class="flabel">${L('username')}</span><input name="username" value="rachid" autocomplete="username" dir="ltr" required></label>
      <label class="field"><span class="flabel">${L('password')}</span><input name="password" type="password" autocomplete="${setup ? 'new-password' : 'current-password'}" required minlength="${setup ? 8 : 1}" dir="ltr"></label>
      ${setup ? `<label class="field"><span class="flabel">${L('confirm_password')}</span><input name="password2" type="password" autocomplete="new-password" required minlength="8" dir="ltr"></label>` : ''}
      <button class="btn primary block" type="submit">${L(setup ? 'start' : 'login')}</button>
      <p class="auth-err" id="err" role="alert"></p>
      <p class="auth-slogan">${esc(t('slogan'))}</p>
      ${setup && st.mobile ? `<details class="auth-restore"><summary>${L('restore_first')}</summary>
        <p class="hint">${esc(LL('restore_first_help'))}</p>
        <input type="file" id="rs-file" accept=".rfbackup,application/octet-stream">
        <input type="password" id="rs-pass" placeholder="${esc(t('backup_password'))}" dir="ltr">
        <button type="button" class="btn ghost block" id="rs-go">${L('backup_restore')}</button></details>` : ''}
    </form><div id="toasts"></div></div>`;
  const rs = $('#rs-go');
  if (rs) rs.onclick = async () => {
    const f = $('#rs-file').files[0];
    if (!f) { $('#err').textContent = errMsg({ error: 'file_required' }); return; }
    const fd = new FormData(); fd.append('file', f); fd.append('password', $('#rs-pass').value);
    rs.disabled = true; $('#err').textContent = '…';
    try {
      await api('POST', '/backups/restore', undefined, { form: fd });
      await api('POST', '/auth/login', { password: $('#rs-pass').value });
      history.replaceState(null, '', '#/'); await boot();
    } catch (er) { $('#err').textContent = errMsg(er); rs.disabled = false; }
  };
  $('#auth').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    if (setup && f.password !== f.password2) { $('#err').textContent = t('password_mismatch'); return; }
    try {
      await api('POST', setup ? '/auth/setup' : '/auth/login', f);
      history.replaceState(null, '', '#/'); await boot();
    } catch (er) { $('#err').textContent = errMsg(er); }
  });
}

async function boot() {
  const st = await GET('/auth/status').catch(() => null);
  if (!st || !st.authenticated) { location.hash = '#/login'; return authPage(); }
  state.settings = await GET('/settings');
  setLang(state.settings.language);
  await loadRefs();
  shell();
  route();
}

addEventListener('hashchange', () => { if (location.hash === '#/login') authPage(); else route(); });
if ('serviceWorker' in navigator && !window.RF_MOBILE) navigator.serviceWorker.register('/sw.js').catch(() => {});
if (location.hash === '#/login') authPage(); else boot();
