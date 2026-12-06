import Database from "better-sqlite3";
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import os from "node:os";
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

/**
 * Yedek döndürme: en yeni `keep` günlük yedeği tutar; ayrıca son `months` ayın her birinden
 * ayın son yedeğini saklar (uzun dönem geri dönüş için). Gerisini siler.
 */
export function pruneBackups(dir: string, keep = 30, months = 12): string[] {
  const files = readdirSync(dir).filter((f) => BACKUP_RE.test(f)).sort();
  const keepSet = new Set(files.slice(Math.max(0, files.length - keep)));
  const lastOfMonth = new Map<string, string>();
  for (const f of files) lastOfMonth.set(BACKUP_RE.exec(f)![1].slice(0, 7), f);
  for (const f of [...lastOfMonth.values()].slice(-months)) keepSet.add(f);
  const remove = files.filter((f) => !keepSet.has(f));
  for (const f of remove) rmSync(path.join(dir, f));
  return remove;
}

/** Ortam değişkenleri (testte düz nesne verilebilir). */
export type Env = Record<string, string | undefined>;

const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) ? Number(v) : d);

/** Bu bilgisayardaki yedek klasörü ve saklama süreleri (.env.local: BACKUP_DIR, BACKUP_KEEP_DAYS, BACKUP_KEEP_MONTHS). */
export function backupConfig(env: Env = process.env) {
  return {
    dir: env.BACKUP_DIR || path.join(process.cwd(), "data", "backups"),
    keepDays: num(env.BACKUP_KEEP_DAYS, 30),
    keepMonths: num(env.BACKUP_KEEP_MONTHS, 12),
  };
}

/** macOS'ta iCloud Drive'ın yerel klasörü. */
export const ICLOUD_DRIVE = path.join(os.homedir(), "Library", "Mobile Documents", "com~apple~CloudDocs");
export const OFFSITE_FOLDER = "Yatırım Defterim Yedekleri";

/**
 * Makine dışı (ikinci) kopya ayarı. BACKUP_COPY_DIR verilmişse orası; "kapali" ise kapalı.
 * Verilmemişse macOS'ta iCloud Drive varsa "iCloud Drive/Yatırım Defterim Yedekleri".
 */
export function offsiteConfig(env: Env = process.env, icloud = ICLOUD_DRIVE, platform = process.platform) {
  const raw = env.BACKUP_COPY_DIR?.trim();
  const keepDays = num(env.BACKUP_COPY_KEEP_DAYS, 14);
  const keepMonths = num(env.BACKUP_COPY_KEEP_MONTHS, 12);
  if (raw && /^(kapali|kapalı|off|0|false)$/i.test(raw)) return { dir: null, reason: "kapalı (BACKUP_COPY_DIR=kapali)", keepDays, keepMonths };
  if (raw) return { dir: raw.replace(/^~(?=\/|$)/, os.homedir()), reason: "BACKUP_COPY_DIR", keepDays, keepMonths };
  if (platform === "darwin" && existsSync(icloud)) return { dir: path.join(icloud, OFFSITE_FOLDER), reason: "iCloud Drive", keepDays, keepMonths };
  return { dir: null, reason: "iCloud Drive bulunamadı; BACKUP_COPY_DIR ile bir klasör ver", keepDays, keepMonths };
}

/**
 * Doğrulanmış bir yedeği ikinci klasöre kopyalar: önce geçici adla yazar, kopyayı doğrular,
 * sonra asıl adına taşır (iCloud yarım dosya eşitlemesin). Ardından o klasörü döndürür.
 */
export function copyOffsite(file: string, dir: string, keepDays = 14, keepMonths = 12) {
  mkdirSync(dir, { recursive: true });
  const name = path.basename(file);
  const tmp = path.join(dir, `.${name}.yaziliyor`);
  const target = path.join(dir, name);
  try {
    copyFileSync(file, tmp);
    if (!verifyBackup(tmp).ok) throw new Error(`Kopya bütünlük denetiminden geçmedi: ${tmp}`);
    renameSync(tmp, target);
  } finally {
    rmSync(tmp, { force: true });
  }
  return { file: target, removed: pruneBackups(dir, keepDays, keepMonths) };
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
