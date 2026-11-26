// قاعدة البيانات على الهاتف – remplace server/db.js dans l'application Android
import { initSchema, DEFAULT_SETTINGS } from '../../server/schema.js';
import { Database } from './sqlite-adapter.js';

let SQL = null;
let db = null;

export function setEngine(sql) { SQL = sql; }
export const SQL_ENGINE = () => SQL;
export function openBytes(bytes) {
  if (db) db.close();
  db = new Database(SQL, bytes || undefined);
  initSchema(db);
  return db;
}
export function get() {
  if (!db) { const e = new Error('locked'); e.status = 401; e.code = 'unauthorized'; throw e; }
  return db;
}
export function isOpen() { return !!db; }
export function close() { if (db) { db.close(); db = null; } }
export function open() { return get(); }
export { DEFAULT_SETTINGS };
export default { open, get, close, DEFAULT_SETTINGS };
