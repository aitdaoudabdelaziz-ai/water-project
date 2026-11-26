'use strict';
const path = require('path');

const dataDir = path.resolve(process.env.RF_DATA_DIR || path.join(__dirname, '..', 'data'));

module.exports = {
  port: Number(process.env.PORT || 3000),
  host: process.env.HOST || '0.0.0.0',
  dataDir,
  dbPath: path.join(dataDir, 'rachid-finance.sqlite'),
  docsDir: path.join(dataDir, 'documents'),
  backupsDir: path.join(dataDir, 'backups'),
  keyPath: path.join(dataDir, 'secret.key'),
  // Set RF_SECURE_COOKIE=1 when served over HTTPS (production)
  secureCookie: process.env.RF_SECURE_COOKIE === '1',
  sessionDays: Number(process.env.RF_SESSION_DAYS || 30),
  maxUploadMb: Number(process.env.RF_MAX_UPLOAD_MB || 15),
  timezone: 'Africa/Casablanca',
};
