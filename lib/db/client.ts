import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { mkdirSync } from "node:fs";
import path from "node:path";
import * as schema from "./schema";

export type DB = BetterSQLite3Database<typeof schema> & { $client: Database.Database };

export const DEFAULT_DB_PATH = process.env.DATABASE_PATH ?? path.join(process.cwd(), "data", "portfolio.db");
const MIGRATIONS = path.join(process.cwd(), "drizzle");

/** Veritabanını açar: WAL modu, yabancı anahtarlar açık, göçler uygulanmış. */
export function openDb(file: string = DEFAULT_DB_PATH): DB {
  if (file !== ":memory:") mkdirSync(path.dirname(file), { recursive: true });
  const sqlite = new Database(file);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  const db = drizzle(sqlite, { schema }) as DB;
  applyMigrations(db);
  return db;
}

/** Eksik göçleri uygular. Açılışta ve eski bir yedek geri yüklendikten sonra (yedekte yeni tablolar yoktur). */
export const applyMigrations = (db: DB) => migrate(db, { migrationsFolder: MIGRATIONS });

let shared: DB | undefined;
/** Uygulama içi tek bağlantı. */
export function getDb(): DB {
  shared ??= openDb();
  return shared;
}
