// D1-faithful SQLite adapter for tests only (never imported by production code).
// Mirrors D1: statements return {results, meta:{changes}}; batch is one transaction.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
export class TestD1 {
  constructor(path = ':memory:', {migrate = true} = {}) {
    this.sqlite = new DatabaseSync(path);
    this.sqlite.exec('PRAGMA foreign_keys=ON;');
    if (migrate) for (const m of readdirSync(new URL('../drizzle/', import.meta.url)).filter(n => n.endsWith('.sql')).sort()) this.sqlite.exec(readFileSync(new URL(`../drizzle/${m}`, import.meta.url), 'utf8'));
  }
  exec(sql, values) {
    const st = this.sqlite.prepare(sql);
    if (st.columns().length) return {results: st.all(...values), success: true, meta: {changes: 0}};
    const r = st.run(...values); return {results: [], success: true, meta: {changes: Number(r.changes)}};
  }
  prepare(sql) {
    const db = this;
    const make = values => ({sql, values, bind: (...v) => make(v),
      async first() { return db.exec(sql, values).results[0] ?? null; },
      async all() { return db.exec(sql, values); },
      async run() { return db.exec(sql, values); }});
    return make([]);
  }
  async batch(statements) {
    this.sqlite.exec('BEGIN');
    try { const out = statements.map(s => this.exec(s.sql, s.values)); this.sqlite.exec('COMMIT'); return out; }
    catch (error) { this.sqlite.exec('ROLLBACK'); throw error; }
  }
}
