// يولد أيقونات Android وشاشة البداية من public/icons/icon.svg – génère icônes et splash Android
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const out = path.join(__dirname, 'android-res');
const svg = fs.readFileSync(path.join(__dirname, '..', 'public', 'icons', 'icon.svg'), 'utf8');
const inner = svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
const logo = (s) => `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 64 64">${inner}</svg>`;
const marks = (s) => `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 64 64">${inner.replace(/<rect width="64"[^>]*\/>/, '')}</svg>`;
const D = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
const SPL = { mdpi: [320, 480], hdpi: [480, 800], xhdpi: [720, 1280], xxhdpi: [960, 1600], xxxhdpi: [1280, 1920] };
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  const shot = async (file, w, h, body, transparent = false) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    await p.setViewportSize({ width: w, height: h });
    await p.setContent(`<html><body style="margin:0;width:${w}px;height:${h}px;display:grid;place-items:center;background:${transparent ? 'transparent' : '#0b2545'};font-family:sans-serif">${body}</body></html>`);
    await p.screenshot({ path: file, omitBackground: transparent });
  };
  for (const [d, s] of Object.entries(D)) {
    const dir = path.join(out, 'mipmap-' + d);
    await shot(path.join(dir, 'ic_launcher.png'), s, s, logo(s), true);
    await shot(path.join(dir, 'ic_launcher_round.png'), s, s, `<div style="width:${s}px;height:${s}px;border-radius:50%;overflow:hidden;background:#0b2545;display:grid;place-items:center">${marks(Math.round(s * 0.92))}</div>`, true);
    const f = Math.round(s * 108 / 48); // adaptive icon foreground: 108dp canvas, logo inside the 66dp safe zone
    await shot(path.join(dir, 'ic_launcher_foreground.png'), f, f, marks(Math.round(f * 0.62)), true);
  }
  const splash = (w, h) => { const l = Math.round(Math.min(w, h) * 0.28); return `<div style="display:grid;justify-items:center;gap:${Math.round(l * 0.18)}px;color:#fff">${logo(l)}<b style="font-size:${Math.round(l * 0.2)}px;letter-spacing:.08em">RACHID FINANCE</b></div>`; };
  for (const [d, [w, h]] of Object.entries(SPL)) {
    await shot(path.join(out, 'drawable-port-' + d, 'splash.png'), w, h, splash(w, h));
    await shot(path.join(out, 'drawable-land-' + d, 'splash.png'), h, w, splash(h, w));
  }
  await shot(path.join(out, 'drawable', 'splash.png'), 480, 800, splash(480, 800));
  fs.mkdirSync(path.join(out, 'values'), { recursive: true });
  fs.writeFileSync(path.join(out, 'values', 'ic_launcher_background.xml'), '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#0B2545</color>\n</resources>\n');
  await b.close();
  console.log('android-res ok');
})();
