import Database from "better-sqlite3";
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";

export const BACKUP_RE = /^portfolio-(\d{4}-\d{2}-\d{2})\.db$/;

/**
 * Tutarlı yedek: dosya kopyası değil, `VACUUM INTO` (WAL açıkken bile güvenli).
 * Aynı gün ikinci kez çalışırsa o günün yedeğini yeniler.
 */
export function backupDb(sqlite: Database.Database, dir: string, date: string): string {
  mkdirSync(dir, { recursive: true });
  const target = path.join(dir, `portfolio-${date}.db`);
  rmSync(target, { force: true });
  sqlite.prepare("VACUUM INTO ?").run(target);
  return target;
}

/** En yeni `keep` günlük yedeği tutar, gerisini siler (§11: 30 gün). */
export function pruneBackups(dir: string, keep = 30): string[] {
  const files = readdirSync(dir).filter((f) => BACKUP_RE.test(f)).sort();
  const remove = files.slice(0, Math.max(0, files.length - keep));
  for (const f of remove) rmSync(path.join(dir, f));
  return remove;
}

/** Yedeğin açılabildiğini ve bütünlük denetiminden geçtiğini doğrular. */
export function verifyBackup(file: string): { ok: boolean; tables: number } {
  const db = new Database(file, { readonly: true });
  try {
    const ok = (db.pragma("integrity_check", { simple: true }) as string) === "ok";
    const tables = (db.prepare("select count(*) n from sqlite_master where type='table'").get() as { n: number }).n;
    return { ok, tables };
  } finally {
    db.close();
  }
}
