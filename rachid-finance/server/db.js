'use strict';
// قاعدة البيانات المركزية – Base de données centrale (SQLite)
const fs = require('fs');
const Database = require('better-sqlite3');
const config = require('./config');
const { initSchema, DEFAULT_SETTINGS } = require('./schema');

let db = null;

function open() {
  fs.mkdirSync(config.dataDir, { recursive: true });
  db = new Database(config.dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  initSchema(db);
  return db;
}

function get() {
  if (!db) open();
  return db;
}

function close() {
  if (db) { db.close(); db = null; }
}

module.exports = { open, get, close, DEFAULT_SETTINGS };
