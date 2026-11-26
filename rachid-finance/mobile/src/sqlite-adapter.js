// محوّل يجعل sql.js (SQLite داخل الهاتف) يتصرف مثل better-sqlite3 الذي يستعمله الخادم،
// حتى يعمل نفس الكود المحاسبي (finance.js, reports.js, importer.js) على الهاتف بدون تغيير.
// Adaptateur sql.js → API better-sqlite3 (prepare/get/all/run, transaction, pragma, exec).

function norm(v) {
  if (v === undefined) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  return v;
}
function bindArgs(args) {
  if (args.length === 1 && args[0] && typeof args[0] === 'object' && !Array.isArray(args[0]) && !(args[0] instanceof Uint8Array)) {
    const o = {};
    for (const [k, v] of Object.entries(args[0])) { o['@' + k] = norm(v); o[':' + k] = norm(v); o['$' + k] = norm(v); }
    return o;
  }
  const flat = args.length === 1 && Array.isArray(args[0]) ? args[0] : args;
  return flat.map(norm);
}

class Statement {
  constructor(owner, sql) { this.owner = owner; this.sql = sql; }
  _stmt(args) {
    const st = this.owner.raw.prepare(this.sql);
    const b = bindArgs(args);
    if (Array.isArray(b) ? b.length : Object.keys(b).length) st.bind(b);
    return st;
  }
  get(...args) {
    const st = this._stmt(args);
    try { return st.step() ? st.getAsObject() : undefined; } finally { st.free(); }
  }
  all(...args) {
    const st = this._stmt(args);
    const out = [];
    try { while (st.step()) out.push(st.getAsObject()); } finally { st.free(); }
    return out;
  }
  run(...args) {
    const st = this._stmt(args);
    try { st.step(); } finally { st.free(); }
    this.owner.dirty = true;
    const changes = this.owner.raw.getRowsModified();
    const id = this.owner.raw.exec('SELECT last_insert_rowid()')[0].values[0][0];
    return { changes, lastInsertRowid: id };
  }
}

export class Database {
  constructor(SQL, bytes) {
    this.SQL = SQL;
    this.raw = bytes ? new SQL.Database(bytes) : new SQL.Database();
    this.depth = 0;
    this.dirty = false;
    this.raw.exec('PRAGMA foreign_keys = ON');
  }
  prepare(sql) { return new Statement(this, sql); }
  exec(sql) { this.raw.exec(sql); this.dirty = true; return this; }
  pragma(p) {
    if (/journal_mode|busy_timeout/i.test(p)) return []; // not relevant in memory
    const r = this.raw.exec('PRAGMA ' + p);
    return r.length ? r[0].values.map((v) => Object.fromEntries(r[0].columns.map((c, i) => [c, v[i]]))) : [];
  }
  transaction(fn) {
    return (...a) => {
      const sp = 'rf_sp' + this.depth++;
      this.raw.exec(`SAVEPOINT ${sp}`);
      try {
        const r = fn(...a);
        this.raw.exec(`RELEASE ${sp}`);
        return r;
      } catch (e) {
        this.raw.exec(`ROLLBACK TO ${sp}`); this.raw.exec(`RELEASE ${sp}`);
        throw e;
      } finally { this.depth--; }
    };
  }
  /** raw bytes of the database file (re-enables foreign keys: sql.js re-opens the db on export) */
  export() {
    const b = this.raw.export();
    this.raw.exec('PRAGMA foreign_keys = ON');
    return b;
  }
  close() { this.raw.close(); }
}
