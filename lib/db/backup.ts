import Database from "better-sqlite3";
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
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

export interface BackupFile {
  name: string;
  file: string;
  /** Türkçe tür etiketi: günlük, elle, sıfırlama öncesi… */
  kind: string;
  at: Date;
  size: number;
}

const KINDS: [RegExp, string][] = [
  [BACKUP_RE, "Günlük"],
  [/^elle-/, "Elle"],
  [/^sifirlama-oncesi-/, "Sıfırlama öncesi"],
  [/^ice-aktarma-oncesi-/, "İçe aktarma öncesi"],
  [/^geri-yukleme-oncesi-/, "Geri yükleme öncesi"],
];

/** Yedek klasöründeki tüm .db dosyaları, en yeni önce. */
export function listBackups(dir: string): BackupFile[] {
  let names: string[] = [];
  try {
    names = readdirSync(dir).filter((f) => f.endsWith(".db"));
  } catch {
    return [];
  }
  return names
    .map((name) => {
      const file = path.join(dir, name);
      const st = statSync(file);
      return { name, file, kind: KINDS.find(([re]) => re.test(name))?.[1] ?? "Diğer", at: st.mtime, size: st.size };
    })
    .sort((a, b) => b.at.getTime() - a.at.getTime());
}

const stamp = (d = new Date()) => d.toLocaleString("sv-SE", { timeZone: "Europe/Istanbul" }).replace(" ", "T").replace(/:/g, "-");

/** Şimdi yedek al (adında saat olur, günlük yedeklerin 30 gün temizliğine takılmaz) ve doğrula. */
export function snapshotBackup(sqlite: Database.Database, dir: string, prefix = "elle"): BackupFile {
  mkdirSync(dir, { recursive: true });
  const name = `${prefix}-${stamp()}.db`;
  const file = path.join(dir, name);
  rmSync(file, { force: true });
  sqlite.prepare("VACUUM INTO ?").run(file);
  if (!verifyBackup(file).ok) throw new Error(`Yedek bütünlük denetiminden geçmedi: ${file}`);
  return listBackups(dir).find((b) => b.name === name)!;
}

/** Yalnız yedek klasöründeki bir dosya adını kabul eder (yol dışına çıkılamaz). */
export function resolveBackup(dir: string, name: string): string {
  if (!/^[\w.-]+\.db$/.test(name)) throw new Error("Geçersiz yedek adı");
  const file = path.join(dir, name);
  if (!existsSync(file)) throw new Error(`Yedek bulunamadı: ${name}`);
  return file;
}

/**
 * Yedekten geri yükler: önce yedeğin bütünlüğü denetlenir, sonra mevcut veritabanının
 * "geri-yukleme-oncesi" yedeği alınır, ardından SQLite yedekleme API'siyle yedek canlı
 * dosyanın üstüne yazılır (uygulama açıkken de tutarlı). Geri dönmek için o ara yedek kullanılır.
 */
export async function restoreBackup(live: Database.Database, livePath: string, dir: string, name: string) {
  const file = resolveBackup(dir, name);
  const check = verifyBackup(file);
  if (!check.ok) throw new Error(`Yedek bozuk görünüyor, geri yüklenmedi: ${name}`);
  const safety = snapshotBackup(live, dir, "geri-yukleme-oncesi");
  const src = new Database(file, { readonly: true });
  try {
    await src.backup(livePath);
  } finally {
    src.close();
  }
  return { restored: name, safety: safety.name };
}
