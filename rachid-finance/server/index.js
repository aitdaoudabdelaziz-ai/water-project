'use strict';
// RACHID FINANCE – serveur
const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const config = require('./config');
const dbm = require('./db');
const sec = require('./security');
const backup = require('./backup');

function createApp() {
  dbm.open();
  sec.getKey();
  const app = express();
  app.disable('x-powered-by');
  if (process.env.RF_TRUST_PROXY) app.set('trust proxy', process.env.RF_TRUST_PROXY);
  app.use(sec.securityHeaders);
  app.use(cookieParser());
  app.use('/api', express.json({ limit: '5mb' }), sec.csrfGuard, (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }, require('./routes'));
  app.use('/api', (req, res) => res.status(404).json({ error: 'not_found' }));

  const pub = path.join(__dirname, '..', 'public');
  const nm = path.join(__dirname, '..', 'node_modules');
  app.use('/vendor/chart.umd.min.js', express.static(path.join(nm, 'chart.js', 'dist', 'chart.umd.min.js')));
  app.use('/vendor/fonts', express.static(path.join(nm, '@fontsource-variable', 'cairo', 'files'), { maxAge: '30d', immutable: true }));
  app.use(express.static(pub, {
    setHeaders(res, p) { if (p.endsWith('sw.js') || p.endsWith('.html')) res.set('Cache-Control', 'no-cache'); },
  }));
  app.get(/^\/(?!api\/).*/, (req, res) => res.sendFile(path.join(pub, 'index.html')));
  return app;
}

if (require.main === module) {
  const app = createApp();
  backup.startAuto();
  app.listen(config.port, config.host, () => {
    console.log(`RACHID FINANCE → http://localhost:${config.port}  (data: ${config.dataDir})`);
  });
}

module.exports = { createApp };
