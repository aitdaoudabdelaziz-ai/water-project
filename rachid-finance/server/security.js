'use strict';
// الحماية والتشفير – Sécurité, chiffrement, sessions
const crypto = require('crypto');
const fs = require('fs');
const config = require('./config');
const dbm = require('./db');

// ---------- Master key (AES-256-GCM for sensitive fields & documents) ----------
let masterKey = null;
function getKey() {
  if (masterKey) return masterKey;
  if (process.env.RF_SECRET) {
    masterKey = crypto.createHash('sha256').update(process.env.RF_SECRET).digest();
  } else {
    fs.mkdirSync(config.dataDir, { recursive: true });
    if (!fs.existsSync(config.keyPath)) {
      fs.writeFileSync(config.keyPath, crypto.randomBytes(32).toString('base64'), { mode: 0o600 });
    }
    masterKey = Buffer.from(fs.readFileSync(config.keyPath, 'utf8').trim(), 'base64');
  }
  return masterKey;
}
function resetKeyCache() { masterKey = null; }

function encryptBuffer(buf, key = getKey()) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([c.update(buf), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]);
}
function decryptBuffer(buf, key = getKey()) {
  const iv = buf.subarray(0, 12), tag = buf.subarray(12, 28), data = buf.subarray(28);
  const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(data), d.final()]);
}
function encryptText(s) {
  if (s == null || s === '') return null;
  return encryptBuffer(Buffer.from(String(s), 'utf8')).toString('base64');
}
function decryptText(s) {
  if (!s) return '';
  if (s.startsWith('plain:')) return s.slice(6); // written by the Android app
  try { return decryptBuffer(Buffer.from(s, 'base64')).toString('utf8'); } catch { return ''; }
}

// ---------- Passwords (scrypt) ----------
function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}
function verifyPassword(pw, stored) {
  const [alg, s, h] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const hash = crypto.scryptSync(pw, Buffer.from(s, 'base64'), 64, { N: 16384, r: 8, p: 1 });
  const exp = Buffer.from(h, 'base64');
  return exp.length === hash.length && crypto.timingSafeEqual(exp, hash);
}
function passwordProblem(pw) {
  if (typeof pw !== 'string' || pw.length < 8) return 'password_too_short';
  return null;
}

// ---------- Sessions ----------
const COOKIE = 'rf_session';
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');

function createSession(res, userId, ua) {
  const token = crypto.randomBytes(32).toString('base64url');
  const exp = new Date(Date.now() + config.sessionDays * 86400000);
  dbm.get().prepare('INSERT INTO sessions (token_hash, user_id, expires_at, user_agent) VALUES (?,?,?,?)')
    .run(sha(token), userId, exp.toISOString(), String(ua || '').slice(0, 200));
  res.cookie(COOKIE, token, {
    httpOnly: true, sameSite: 'strict', secure: config.secureCookie, expires: exp, path: '/',
  });
}
function destroySession(req, res) {
  const t = req.cookies && req.cookies[COOKIE];
  if (t) dbm.get().prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha(t));
  res.clearCookie(COOKIE, { path: '/' });
}
function currentUser(req) {
  const t = req.cookies && req.cookies[COOKIE];
  if (!t) return null;
  const row = dbm.get().prepare(`SELECT u.id, u.username, s.expires_at, s.token_hash FROM sessions s
    JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`).get(sha(t));
  if (!row) return null;
  if (new Date(row.expires_at) < new Date()) {
    dbm.get().prepare('DELETE FROM sessions WHERE token_hash = ?').run(row.token_hash);
    return null;
  }
  return row;
}

// ---------- Login throttling (per IP) ----------
const attempts = new Map();
function loginBlocked(ip) {
  const a = attempts.get(ip);
  return a && a.until && a.until > Date.now() ? Math.ceil((a.until - Date.now()) / 1000) : 0;
}
function loginFailed(ip) {
  const a = attempts.get(ip) || { n: 0, until: 0 };
  a.n += 1;
  if (a.n >= 5) { a.until = Date.now() + 15 * 60000; a.n = 0; }
  attempts.set(ip, a);
}
function loginOk(ip) { attempts.delete(ip); }

// ---------- Middlewares ----------
function securityHeaders(req, res, next) {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; font-src 'self'; object-src 'none'; frame-src 'self' blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  });
  next();
}
// Mutating API calls must carry a custom header (blocks cross-site form posts / CSRF)
function csrfGuard(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('X-RF-Request') !== '1') return res.status(403).json({ error: 'csrf' });
  next();
}
function requireAuth(req, res, next) {
  const u = currentUser(req);
  if (!u) return res.status(401).json({ error: 'unauthorized' });
  req.user = u;
  next();
}

module.exports = {
  getKey, resetKeyCache, encryptBuffer, decryptBuffer, encryptText, decryptText,
  hashPassword, verifyPassword, passwordProblem,
  createSession, destroySession, currentUser, sha,
  loginBlocked, loginFailed, loginOk,
  securityHeaders, csrfGuard, requireAuth,
};
