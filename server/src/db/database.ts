import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';

// Resolve the `node:sqlite` builtin at runtime. Importing it statically trips up
// bundler-based test runners (their bundled Vite doesn't yet know this builtin),
// so we go through createRequire — Node loads the real module, the bundler never
// sees it. The minimal surface we use is typed locally below.
const require = createRequire(import.meta.url);
interface RawStatement {
  run(...p: any[]): { changes: number | bigint; lastInsertRowid: number | bigint };
  get(...p: any[]): any;
  all(...p: any[]): any[];
}
interface RawDatabase {
  prepare(sql: string): RawStatement;
  exec(sql: string): void;
  close(): void;
}
const { DatabaseSync } = require('node:sqlite') as {
  DatabaseSync: new (path: string) => RawDatabase;
};

const __dirname = dirname(fileURLToPath(import.meta.url));

/**
 * A prepared statement with better-sqlite3-style ergonomics. node:sqlite's own
 * types are very strict (every bind value must be a SQLInputValue and every row
 * is a Record<string, SQLOutputValue>); we re-type to the loose shape the repos
 * expect and keep all the casting confined to this adapter.
 */
export interface Stmt {
  run(...params: any[]): { changes: number | bigint; lastInsertRowid: number | bigint };
  get<T = any>(...params: any[]): T | undefined;
  all<T = any>(...params: any[]): T[];
}

/**
 * Thin adapter over Node's built-in `node:sqlite` (no native build step, so the
 * project installs with zero system dependencies). It exposes the small slice of
 * the better-sqlite3 surface the repositories use: prepare/exec/pragma/transaction.
 * Swapping to better-sqlite3 or Postgres later means re-implementing this one file.
 */
export class DB {
  constructor(private raw: RawDatabase) {}

  prepare(sql: string): Stmt {
    return this.raw.prepare(sql) as unknown as Stmt;
  }

  exec(sql: string): void {
    this.raw.exec(sql);
  }

  pragma(p: string): void {
    this.raw.exec(`PRAGMA ${p}`);
  }

  /** Returns a function that runs `fn` inside a BEGIN/COMMIT, rolling back on throw. */
  transaction<T extends (...args: any[]) => any>(fn: T): T {
    const raw = this.raw;
    return ((...args: unknown[]) => {
      raw.exec('BEGIN');
      try {
        const result = fn(...args);
        raw.exec('COMMIT');
        return result;
      } catch (err) {
        raw.exec('ROLLBACK');
        throw err;
      }
    }) as T;
  }

  close(): void {
    this.raw.close();
  }
}

let singleton: DB | null = null;

/** Open (and migrate) a database. Pass ':memory:' for tests. */
export function openDb(path?: string): DB {
  const file = path ?? process.env.DB_PATH ?? join(__dirname, '../../data.sqlite');
  const db = new DB(new DatabaseSync(file));
  db.pragma('foreign_keys = ON');
  const schema = readFileSync(join(__dirname, 'schema.sql'), 'utf-8');
  db.exec(schema);
  return db;
}

/** Process-wide DB used by the running server. Tests create their own. */
export function getDb(): DB {
  if (!singleton) singleton = openDb();
  return singleton;
}

// JSON columns are stored as TEXT; these helpers keep (de)serialization in one place.
export function toJson(value: unknown): string | null {
  return value == null ? null : JSON.stringify(value);
}

export function fromJson<T>(value: string | null): T | null {
  if (value == null) return null;
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}

export function nowIso(): string {
  return new Date().toISOString();
}
