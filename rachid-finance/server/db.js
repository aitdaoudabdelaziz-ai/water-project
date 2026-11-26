'use strict';
// قاعدة البيانات المركزية – Base de données centrale (SQLite)
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');
const config = require('./config');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  password_changed_at TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  user_agent TEXT
);

CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY,
  scope TEXT NOT NULL CHECK (scope IN ('company','personal')),
  kind TEXT NOT NULL CHECK (kind IN ('income','expense')),
  name_ar TEXT NOT NULL,
  name_fr TEXT NOT NULL DEFAULT '',
  builtin INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 100
);

CREATE TABLE IF NOT EXISTS bank_accounts (
  id INTEGER PRIMARY KEY,
  scope TEXT NOT NULL CHECK (scope IN ('company','personal')),
  name TEXT NOT NULL,
  bank_name TEXT NOT NULL DEFAULT '',
  account_number_enc TEXT,
  opening_balance INTEGER NOT NULL DEFAULT 0,
  opening_date TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS invoices (
  id INTEGER PRIMARY KEY,
  direction TEXT NOT NULL CHECK (direction IN ('out','in')),
  number TEXT NOT NULL,
  date TEXT NOT NULL,
  due_date TEXT,
  party TEXT NOT NULL DEFAULT '',
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  payment_method TEXT,
  total INTEGER NOT NULL DEFAULT 0, -- TTC
  total_ht INTEGER NOT NULL DEFAULT 0,
  total_tva INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (direction, number)
);

CREATE TABLE IF NOT EXISTS invoice_items (
  id INTEGER PRIMARY KEY,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  description TEXT NOT NULL DEFAULT '',
  quantity REAL NOT NULL DEFAULT 1,
  unit_price INTEGER NOT NULL DEFAULT 0,
  line_total INTEGER NOT NULL DEFAULT 0, -- HT
  tva_rate REAL NOT NULL DEFAULT 0,
  line_tva INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY,
  ref TEXT NOT NULL UNIQUE,
  scope TEXT NOT NULL CHECK (scope IN ('company','personal')),
  kind TEXT NOT NULL CHECK (kind IN ('income','expense')),
  date TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  party TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  payment_method TEXT NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('transfer','cash','check','card')),
  invoice_number TEXT NOT NULL DEFAULT '',
  invoice_id INTEGER REFERENCES invoices(id) ON DELETE SET NULL,
  bank_account_id INTEGER REFERENCES bank_accounts(id) ON DELETE SET NULL,
  notes TEXT NOT NULL DEFAULT '',
  import_hash TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_tx_scope_date ON transactions(scope, kind, date);
CREATE INDEX IF NOT EXISTS idx_tx_invoice ON transactions(invoice_id);
CREATE INDEX IF NOT EXISTS idx_tx_bank ON transactions(bank_account_id, date);
CREATE INDEX IF NOT EXISTS idx_tx_import ON transactions(import_hash);

CREATE TABLE IF NOT EXISTS bank_movements (
  id INTEGER PRIMARY KEY,
  bank_account_id INTEGER NOT NULL REFERENCES bank_accounts(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('deposit','withdrawal','transfer_in','transfer_out')),
  amount INTEGER NOT NULL CHECK (amount > 0),
  date TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  payment_method TEXT NOT NULL DEFAULT 'transfer',
  transfer_group TEXT,
  import_hash TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_mv_account ON bank_movements(bank_account_id, date);
CREATE INDEX IF NOT EXISTS idx_mv_import ON bank_movements(import_hash);

CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY,
  original_name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  stored_name TEXT NOT NULL UNIQUE,
  doc_type TEXT NOT NULL DEFAULT 'other' CHECK (doc_type IN ('invoice','receipt','bank','admin','other')),
  transaction_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
  invoice_id INTEGER REFERENCES invoices(id) ON DELETE SET NULL,
  bank_account_id INTEGER REFERENCES bank_accounts(id) ON DELETE SET NULL,
  date TEXT,
  description TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS counters (name TEXT PRIMARY KEY, value INTEGER NOT NULL);
`;

const DEFAULT_CATEGORIES = [
  // company income
  ['company', 'income', 'خدمات', 'Prestations de services'],
  ['company', 'income', 'مبيعات', 'Ventes'],
  ['company', 'income', 'تصوير وإنتاج', 'Tournage & production'],
  ['company', 'income', 'مداخيل أخرى', 'Autres recettes'],
  // company expenses (from the spec)
  ['company', 'expense', 'شراء المعدات والأجهزة', 'Achat de matériel et équipements'],
  ['company', 'expense', 'كراء المعدات', 'Location de matériel'],
  ['company', 'expense', 'مصاريف التصوير والإنتاج', 'Frais de tournage et production'],
  ['company', 'expense', 'التنقل والوقود', 'Déplacements et carburant'],
  ['company', 'expense', 'الصيانة', 'Maintenance'],
  ['company', 'expense', 'الطباعة', 'Impression'],
  ['company', 'expense', 'الكراء', 'Loyer'],
  ['company', 'expense', 'الموظفون', 'Personnel'],
  ['company', 'expense', 'مصاريف إدارية', 'Frais administratifs'],
  ['company', 'expense', 'مصاريف أخرى', 'Autres dépenses'],
  // personal income
  ['personal', 'income', 'الراتب الشهري', 'Salaire mensuel'],
  ['personal', 'income', 'مداخيل إضافية', 'Revenus complémentaires'],
  ['personal', 'income', 'أعمال حرة', 'Travail indépendant'],
  ['personal', 'income', 'تحويلات شخصية', 'Virements personnels'],
  ['personal', 'income', 'مداخيل أخرى', 'Autres revenus'],
  // personal expenses
  ['personal', 'expense', 'المنزل', 'Maison'],
  ['personal', 'expense', 'الأكل والشرب', 'Alimentation'],
  ['personal', 'expense', 'التنقل', 'Transport'],
  ['personal', 'expense', 'السيارة', 'Voiture'],
  ['personal', 'expense', 'العائلة', 'Famille'],
  ['personal', 'expense', 'الصحة', 'Santé'],
  ['personal', 'expense', 'التسوق', 'Shopping'],
  ['personal', 'expense', 'الهاتف والإنترنت', 'Téléphone et Internet'],
  ['personal', 'expense', 'مصاريف أخرى', 'Autres dépenses'],
];

const DEFAULT_SETTINGS = {
  owner_name: 'Rachid',
  company_name: '',
  trade_name: 'RACHID FINANCE',
  address: '',
  phone: '',
  email: '',
  ice: '',
  if_number: '',
  rc: '',
  currency: 'DH',
  language: 'ar',
  date_format: 'dd/mm/yyyy',
  timezone: 'Africa/Casablanca',
  backup_auto: '1',
  backup_keep: '30',
  default_tva: '20',
};

let db = null;

function open() {
  fs.mkdirSync(config.dataDir, { recursive: true });
  db = new Database(config.dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  db.exec(SCHEMA);
  migrate();
  seed();
  return db;
}

// ترقية قواعد البيانات القديمة – migration des bases existantes
function migrate() {
  const cols = (t) => db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
  db.transaction(() => {
    const inv = cols('invoices');
    if (!inv.includes('total_ht')) {
      db.exec('ALTER TABLE invoices ADD COLUMN total_ht INTEGER NOT NULL DEFAULT 0');
      db.exec('ALTER TABLE invoices ADD COLUMN total_tva INTEGER NOT NULL DEFAULT 0');
      db.exec('UPDATE invoices SET total_ht = total'); // old invoices: no TVA (HT = TTC)
    }
    const it = cols('invoice_items');
    if (!it.includes('tva_rate')) {
      db.exec('ALTER TABLE invoice_items ADD COLUMN tva_rate REAL NOT NULL DEFAULT 0');
      db.exec('ALTER TABLE invoice_items ADD COLUMN line_tva INTEGER NOT NULL DEFAULT 0');
    }
  })();
}

function seed() {
  const n = db.prepare('SELECT COUNT(*) c FROM categories').get().c;
  if (n === 0) {
    const ins = db.prepare('INSERT INTO categories (scope, kind, name_ar, name_fr, builtin, sort) VALUES (?,?,?,?,1,?)');
    db.transaction(() => DEFAULT_CATEGORIES.forEach((c, i) => ins.run(...c, i)))();
  }
  const insS = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) insS.run(k, v);
  db.prepare("INSERT OR IGNORE INTO meta (key, value) VALUES ('schema_version', '1')").run();
}

function get() {
  if (!db) open();
  return db;
}

function close() {
  if (db) { db.close(); db = null; }
}

module.exports = { open, get, close, DEFAULT_SETTINGS };
