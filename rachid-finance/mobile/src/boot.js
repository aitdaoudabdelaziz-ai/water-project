// إقلاع تطبيق Android: تشغيل الخادم المحلي داخل التطبيق قبل تحميل الواجهة
// Démarrage Android : la même interface (public/js) dialogue avec une API locale au lieu du serveur.
import { Buffer } from 'buffer';
globalThis.Buffer = Buffer;
import initSqlJs from 'sql.js';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { FileOpener } from '@capacitor-community/file-opener';
import * as dbm from './db-mobile.js';
import * as V from './vault.js';
import { handle, flush, resumeSession } from './api.js';

window.RF_MOBILE = true;
// older Android WebViews (Chrome < 92) have no crypto.randomUUID
if (!crypto.randomUUID) {
  crypto.randomUUID = () => { const b = crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join(''); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`; };
}
const native = Capacitor.isNativePlatform();
const AppPrint = registerPlugin('AppPrint');

const ready = (async () => {
  dbm.setEngine(await initSqlJs({ locateFile: () => '/vendor/sql-wasm-browser.wasm' }));
  await resumeSession();
})();

// ---------- every /api call is answered inside the app ----------
const realFetch = window.fetch.bind(window);
window.fetch = async (input, init = {}) => {
  const url = typeof input === 'string' ? input : input.url;
  const u = new URL(url, location.href);
  if (u.origin !== location.origin || !u.pathname.startsWith('/api/')) return realFetch(input, init);
  await ready;
  const r = await handle((init.method || 'GET').toUpperCase(), u.pathname + u.search, init.body);
  if (r.blob) return new Response(r.blob, { status: r.status, headers: r.headers });
  return new Response(JSON.stringify(r.json), { status: r.status, headers: { 'content-type': 'application/json' } });
};

// ---------- files: save / share / open ----------
const toB64 = async (blob) => V.b64.from(new Uint8Array(await blob.arrayBuffer()));
async function cacheFile(blob, name) {
  const path = 'rf-share/' + name.replace(/[\\/:*?"<>|]/g, '_');
  const w = await Filesystem.writeFile({ path, directory: Directory.Cache, data: await toB64(blob), recursive: true });
  return w.uri;
}
window.RFSave = async (blob, name) => {
  if (!native) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); return; }
  let saved = false;
  try { // a copy in the phone's Documents/RachidFinance folder
    await Filesystem.writeFile({ path: 'RachidFinance/' + name, directory: Directory.Documents, data: await toB64(blob), recursive: true });
    saved = true;
  } catch { /* not allowed on some Android versions – the share sheet still works */ }
  try { await Share.share({ title: name, files: [await cacheFile(blob, name)] }); } catch { /* cancelled */ }
  if (saved) toast(`Documents/RachidFinance/${name}`);
};
function toast(msg) {
  const box = document.getElementById('toasts'); if (!box) return;
  const d = document.createElement('div'); d.className = 'toast'; d.textContent = '✓ ' + msg; box.appendChild(d);
  setTimeout(() => d.remove(), 3500);
}
async function apiBlob(href) {
  const r = await window.fetch(href);
  if (!r.ok) throw new Error('not found');
  return r.blob();
}
async function openDocument(href) {
  const blob = await apiBlob(href.replace(/[?&]download=1/, ''));
  if (blob.type.startsWith('image/')) return showImage(URL.createObjectURL(blob));
  if (!native) return window.open(URL.createObjectURL(blob));
  const name = 'document.' + ((blob.type.split('/')[1] || 'bin').replace('vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx').replace('vnd.openxmlformats-officedocument.wordprocessingml.document', 'docx'));
  const uri = await cacheFile(blob, name);
  try { await FileOpener.open({ filePath: uri, contentType: blob.type }); } catch { await Share.share({ files: [uri] }); }
}
function showImage(src) {
  const w = document.createElement('div');
  w.className = 'img-viewer';
  w.innerHTML = `<img src="${src}" alt=""><button aria-label="close">✕</button>`;
  w.onclick = () => w.remove();
  document.body.appendChild(w);
}
// links to documents: open / download inside the app
document.addEventListener('click', async (e) => {
  const a = e.target.closest('a[href^="/api/documents/"]');
  if (!a) return;
  e.preventDefault();
  try {
    if (/download=1/.test(a.getAttribute('href'))) {
      const r = await window.fetch(a.getAttribute('href'));
      const cd = r.headers.get('content-disposition') || '';
      const m = cd.match(/filename\*=UTF-8''([^;]+)/);
      await window.RFSave(await r.blob(), m ? decodeURIComponent(m[1]) : 'document');
    } else await openDocument(a.getAttribute('href'));
  } catch (er) { console.error(er); }
}, true);
// thumbnails <img src="/api/documents/…">
const thumbs = new MutationObserver((muts) => {
  for (const m of muts) for (const n of m.addedNodes) {
    if (!(n instanceof Element)) continue;
    for (const img of n.matches('img[src^="/api/"]') ? [n] : n.querySelectorAll('img[src^="/api/"]')) {
      const src = img.getAttribute('src'); img.removeAttribute('src');
      apiBlob(src).then((b) => { img.src = URL.createObjectURL(b); }).catch(() => {});
    }
  }
});
thumbs.observe(document.documentElement, { childList: true, subtree: true });

// ---------- printing (PDF) through Android's print service ----------
if (native) {
  window.print = async () => {
    try {
      const sub = await App.addListener('resume', () => { sub.remove(); setTimeout(() => dispatchEvent(new Event('afterprint')), 300); });
      await AppPrint.print({ name: 'RACHID FINANCE' });
    } catch (e) { console.error(e); dispatchEvent(new Event('afterprint')); }
  };
}

// ---------- Android back button, saving and auto-lock ----------
if (native) {
  App.addListener('backButton', () => {
    const close = document.querySelector('.img-viewer') || document.querySelector('.modal-wrap .close');
    if (close) return close.click();
    if (document.body.classList.contains('side-open')) return document.body.classList.remove('side-open');
    if (location.hash && location.hash !== '#/' && location.hash !== '#/login') return history.back();
    App.minimizeApp();
  });
}
let pausedAt = 0;
const LOCK_AFTER = 5 * 60 * 1000;
App.addListener('pause', () => { pausedAt = Date.now(); flush(); });
App.addListener('resume', async () => {
  if (pausedAt && Date.now() - pausedAt > LOCK_AFTER && V.unlocked()) {
    await flush(); V.lock(); dbm.close();
    location.hash = '#/login'; location.reload();
  }
});
addEventListener('beforeunload', () => { flush(); });
