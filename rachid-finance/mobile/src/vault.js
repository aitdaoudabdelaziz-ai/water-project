// الخزنة: كلمة المرور، المفاتيح، والحفظ المشفر على الهاتف
// Coffre : mot de passe, clés, stockage chiffré (Capacitor Filesystem, dossier privé de l'application)
//
//  rf/keys.json        sel PBKDF2 + clé de données (DEK) chiffrée par la clé dérivée du mot de passe
//  rf/db.bin           base SQLite chiffrée (AES-256-GCM, format iv|tag|données – identique au serveur)
//  rf/documents/*.bin  pièces jointes chiffrées avec la même DEK
//  rf/backups/*.bin    copies automatiques de la base (chiffrées)
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';

const D = Directory.Data;
const ITER = 310000;
const enc = new TextEncoder();
export const b64 = {
  from(u8) { let s = ''; const c = 0x8000; for (let i = 0; i < u8.length; i += c) s += String.fromCharCode.apply(null, u8.subarray(i, i + c)); return btoa(s); },
  to(s) { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; },
};

// ---------- files ----------
export async function readB64(path) {
  try { return (await Filesystem.readFile({ path, directory: D })).data; } catch { return null; }
}
export async function writeB64(path, data) {
  await Filesystem.writeFile({ path, directory: D, data, recursive: true });
}
export async function readBytes(path) { const d = await readB64(path); return d == null ? null : b64.to(typeof d === 'string' ? d : await blobToB64(d)); }
export async function writeBytes(path, bytes) { await writeB64(path, b64.from(bytes)); }
export async function remove(path) { try { await Filesystem.deleteFile({ path, directory: D }); } catch { /* absent */ } }
export async function list(dir) {
  try { return (await Filesystem.readdir({ path: dir, directory: D })).files; } catch { return []; }
}
async function blobToB64(blob) { return b64.from(new Uint8Array(await blob.arrayBuffer())); }
async function readText(path) {
  try { return (await Filesystem.readFile({ path, directory: D, encoding: Encoding.UTF8 })).data; } catch { return null; }
}
async function writeText(path, s) { await Filesystem.writeFile({ path, directory: D, data: s, encoding: Encoding.UTF8, recursive: true }); }

// ---------- AES-256-GCM in the server format: iv(12) | tag(16) | ciphertext ----------
async function importKey(raw) { return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']); }
export async function seal(raw, data) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await importKey(raw), data));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv); out.set(ct.subarray(ct.length - 16), 12); out.set(ct.subarray(0, ct.length - 16), 28);
  return out;
}
export async function open(raw, buf) {
  const iv = buf.subarray(0, 12), tag = buf.subarray(12, 28), data = buf.subarray(28);
  const joined = new Uint8Array(data.length + 16); joined.set(data); joined.set(tag, data.length);
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await importKey(raw), joined));
}
async function kek(password, salt, iter = ITER) {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, 256));
}

// ---------- vault state ----------
let DEK = null;
export const unlocked = () => !!DEK;
export const dek = () => { if (!DEK) throw Object.assign(new Error('locked'), { status: 401, code: 'unauthorized' }); return DEK; };

export async function keysFile() { const t = await readText('rf/keys.json'); return t ? JSON.parse(t) : null; }
export async function exists() { return !!(await keysFile()); }

export async function create(password, username, dataKey = null) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = dataKey || crypto.getRandomValues(new Uint8Array(32));
  const wrapped = await seal(await kek(password, salt), key);
  await writeText('rf/keys.json', JSON.stringify({ v: 1, kdf: 'pbkdf2-sha256', iter: ITER, salt: b64.from(salt), wrapped: b64.from(wrapped), username }));
  DEK = key;
  remember();
}
/** returns true when the password is right */
export async function unlock(password) {
  const k = await keysFile();
  if (!k) return false;
  try {
    DEK = await open(await kek(password, b64.to(k.salt), k.iter), b64.to(k.wrapped));
    remember();
    return true;
  } catch { return false; }
}
export async function rewrap(newPassword, username) {
  const k = await keysFile();
  await create(newPassword, username ?? k.username, dek());
}
export function lock() { DEK = null; try { sessionStorage.removeItem('rf_k'); } catch { /* ignore */ } }
// keep the key across a WebView reload (language change…) – memory only, wiped when the app is closed
function remember() { try { sessionStorage.setItem('rf_k', b64.from(DEK)); } catch { /* ignore */ } }
export function resume() {
  try { const s = sessionStorage.getItem('rf_k'); if (s) { DEK = b64.to(s); return true; } } catch { /* ignore */ }
  return false;
}

// ---------- database file ----------
export async function loadDb() { const b = await readBytes('rf/db.bin'); return b ? open(dek(), b) : null; }
let chain = Promise.resolve();
/** encrypted, atomic write (tmp + rename); writes are serialized */
export function saveDb(bytes) {
  chain = chain.then(async () => {
    const sealed = await seal(dek(), bytes);
    await writeBytes('rf/db.tmp', sealed);
    await remove('rf/db.bin');
    await Filesystem.rename({ from: 'rf/db.tmp', to: 'rf/db.bin', directory: D, toDirectory: D });
  }).catch((e) => console.error('save failed', e));
  return chain;
}
export const flushed = () => chain;
