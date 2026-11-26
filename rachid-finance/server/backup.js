'use strict';
// النسخ الاحتياطي والاسترجاع – Sauvegarde & restauration
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const AdmZip = require('adm-zip');
const config = require('./config');
const dbm = require('./db');
const sec = require('./security');

const MAGIC = Buffer.from('RFBK1');
const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);

// Local automatic snapshot (database only – documents are already on disk, encrypted)
async function snapshot(reason = 'auto') {
  fs.mkdirSync(config.backupsDir, { recursive: true });
  const file = path.join(config.backupsDir, `rf-${stamp()}-${reason}.sqlite`);
  await dbm.get().backup(file);
  prune();
  return path.basename(file);
}
function prune() {
  const keep = Number((dbm.get().prepare("SELECT value FROM settings WHERE key='backup_keep'").get() || {}).value || 30);
  const files = listSnapshots();
  for (const f of files.slice(keep)) fs.rmSync(path.join(config.backupsDir, f.name), { force: true });
}
function listSnapshots() {
  if (!fs.existsSync(config.backupsDir)) return [];
  return fs.readdirSync(config.backupsDir).filter((f) => f.endsWith('.sqlite'))
    .map((name) => { const st = fs.statSync(path.join(config.backupsDir, name)); return { name, size: st.size, date: st.mtime.toISOString() }; })
    .sort((a, b) => b.date.localeCompare(a.date));
}

// Full portable backup: DB + documents + key, zipped then encrypted with a passphrase (scrypt + AES-256-GCM)
async function exportFull(passphrase) {
  if (!passphrase || passphrase.length < 8) throw Object.assign(new Error('password_too_short'), { status: 400 });
  const tmp = path.join(config.dataDir, `.tmp-${crypto.randomUUID()}.sqlite`);
  await dbm.get().backup(tmp);
  const zip = new AdmZip();
  zip.addFile('rachid-finance.sqlite', fs.readFileSync(tmp));
  fs.rmSync(tmp, { force: true });
  zip.addFile('secret.key', Buffer.from(sec.getKey().toString('base64')));
  if (fs.existsSync(config.docsDir)) {
    for (const f of fs.readdirSync(config.docsDir)) zip.addFile('documents/' + f, fs.readFileSync(path.join(config.docsDir, f)));
  }
  zip.addFile('manifest.json', Buffer.from(JSON.stringify({ app: 'RACHID FINANCE', version: 1, created: new Date().toISOString() })));
  const plain = zip.toBuffer();
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(passphrase, salt, 32, { N: 16384, r: 8, p: 1 });
  return Buffer.concat([MAGIC, salt, sec.encryptBuffer(plain, key)]);
}

async function restoreFull(buf, passphrase) {
  if (!buf || buf.subarray(0, 5).compare(MAGIC) !== 0) throw Object.assign(new Error('invalid_backup_file'), { status: 400 });
  const salt = buf.subarray(5, 21);
  const key = crypto.scryptSync(String(passphrase || ''), salt, 32, { N: 16384, r: 8, p: 1 });
  let plain;
  try { plain = sec.decryptBuffer(buf.subarray(21), key); } catch { throw Object.assign(new Error('wrong_backup_password'), { status: 400 }); }
  const zip = new AdmZip(plain);
  const dbEntry = zip.getEntry('rachid-finance.sqlite');
  const keyEntry = zip.getEntry('secret.key');
  if (!dbEntry || !keyEntry) throw Object.assign(new Error('invalid_backup_file'), { status: 400 });
  // validate DB before touching anything
  const testPath = path.join(config.dataDir, `.restore-${crypto.randomUUID()}.sqlite`);
  fs.writeFileSync(testPath, dbEntry.getData());
  try {
    const Database = require('better-sqlite3');
    const t = new Database(testPath, { readonly: true });
    t.prepare('SELECT COUNT(*) FROM transactions').get(); t.prepare('SELECT COUNT(*) FROM users').get();
    t.close();
  } catch { fs.rmSync(testPath, { force: true }); throw Object.assign(new Error('invalid_backup_file'), { status: 400 }); }

  await snapshot('before-restore');
  dbm.close();
  for (const ext of ['', '-wal', '-shm']) fs.rmSync(config.dbPath + ext, { force: true });
  fs.renameSync(testPath, config.dbPath);
  if (!process.env.RF_SECRET) {
    fs.writeFileSync(config.keyPath, keyEntry.getData().toString('utf8'), { mode: 0o600 });
  }
  sec.resetKeyCache();
  fs.mkdirSync(config.docsDir, { recursive: true });
  for (const e of zip.getEntries()) {
    if (e.entryName.startsWith('documents/') && !e.isDirectory) {
      const name = path.basename(e.entryName);
      if (/^[a-f0-9-]+\.bin$/.test(name)) fs.writeFileSync(path.join(config.docsDir, name), e.getData());
    }
  }
  dbm.open();
  return { ok: true };
}

let timer = null;
function startAuto() {
  const run = async () => {
    try {
      const s = dbm.get().prepare("SELECT value FROM settings WHERE key='backup_auto'").get();
      if (s && s.value === '1') await snapshot('auto');
    } catch (e) { console.error('auto backup failed', e.message); }
  };
  setTimeout(run, 5000).unref();
  timer = setInterval(run, 24 * 3600 * 1000); timer.unref();
}

module.exports = { snapshot, listSnapshots, exportFull, restoreFull, startAuto };
