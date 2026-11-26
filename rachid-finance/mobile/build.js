// بناء ملفات تطبيق Android في www/ – Construit www/ pour Capacitor
// - copie l'interface (../public) telle quelle
// - regroupe l'API locale + la logique du serveur (../server) dans www/js/local.js
'use strict';
const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');

const root = path.resolve(__dirname, '..');
const www = path.join(__dirname, 'www');
// path of a package folder (works even when "exports" hides internal files)
const pkg = (name) => { for (const d of [path.join(__dirname, 'node_modules', name), path.join(root, 'node_modules', name)]) if (fs.existsSync(d)) return d; throw new Error('missing package ' + name + ' – run npm ci'); };

fs.rmSync(www, { recursive: true, force: true });
fs.cpSync(path.join(root, 'public'), www, { recursive: true });
fs.rmSync(path.join(www, 'sw.js'), { force: true });

// vendor files that the server normally serves from node_modules
const vendor = path.join(www, 'vendor');
fs.mkdirSync(path.join(vendor, 'fonts'), { recursive: true });
fs.copyFileSync(path.join(pkg('chart.js'), 'dist', 'chart.umd.min.js'), path.join(vendor, 'chart.umd.min.js'));
const fontDir = path.join(pkg('@fontsource-variable/cairo'), 'files');
for (const f of fs.readdirSync(fontDir)) if (/wght-normal\.woff2$/.test(f)) fs.copyFileSync(path.join(fontDir, f), path.join(vendor, 'fonts', f));
fs.copyFileSync(path.join(pkg('sql.js'), 'dist', 'sql-wasm-browser.wasm'), path.join(vendor, 'sql-wasm-browser.wasm'));

// server modules → phone replacements
const serverDir = path.join(root, 'server');
const swap = { './db': 'src/db-mobile.js', './security': 'src/security-shim.js', crypto: 'src/crypto-shim.js' };
const mobilePlugin = {
  name: 'rf-mobile',
  setup(b) {
    b.onResolve({ filter: /^(\.\/db|\.\/security|crypto)$/ }, (a) => {
      if (a.path === 'crypto' || a.resolveDir === serverDir) return { path: path.join(__dirname, swap[a.path]) };
      return undefined;
    });
    // Node built-ins that some packages reference but never use in the browser
    b.onResolve({ filter: /^(fs|path|stream|os|zlib|util)$/ }, () => ({ path: 'empty', namespace: 'rf-empty' }));
    b.onLoad({ filter: /.*/, namespace: 'rf-empty' }, () => ({ contents: 'module.exports = {};' }));
  },
};

esbuild.build({
  entryPoints: [path.join(__dirname, 'src', 'boot.js')],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['chrome89'],
  outfile: path.join(www, 'js', 'local.js'),
  minify: true,
  sourcemap: false,
  mainFields: ['browser', 'module', 'main'],
  conditions: ['browser'],
  define: { 'process.env.NODE_ENV': '"production"', global: 'globalThis' },
  plugins: [mobilePlugin],
  nodePaths: [path.join(__dirname, 'node_modules'), path.join(root, 'node_modules')],
  logLevel: 'warning',
}).then(() => {
  // load the local API before the interface module
  const idx = path.join(www, 'index.html');
  let html = fs.readFileSync(idx, 'utf8');
  html = html.replace('<script type="module" src="/js/app.js"></script>', '<script src="/js/local.js"></script>\n  <script type="module" src="/js/app.js"></script>');
  html = html.replace('<link rel="manifest" href="/manifest.webmanifest">\n', '');
  fs.writeFileSync(idx, html);
  const kb = (f) => Math.round(fs.statSync(f).size / 1024) + ' KB';
  console.log('www ready — local.js', kb(path.join(www, 'js', 'local.js')));
}).catch((e) => { console.error(e); process.exit(1); });
