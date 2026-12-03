import path from "node:path";
import { openDb } from "../lib/db/client";
import { backupDb, pruneBackups, verifyBackup } from "../lib/db/backup";

/** Günlük yedek (§11). launchd/systemd ile her gece çalıştırılır. */
const dir = process.env.BACKUP_DIR ?? path.join(process.cwd(), "data", "backups");
const date = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
const db = openDb();
const file = backupDb(db.$client, dir, date);
db.$client.close();
const check = verifyBackup(file);
if (!check.ok) {
  console.error(`Yedek bütünlük denetiminden geçmedi: ${file}`);
  process.exit(1);
}
const removed = pruneBackups(dir, Number(process.env.BACKUP_KEEP_DAYS ?? 30));
console.log(`Yedek: ${file} (${check.tables} tablo)${removed.length ? `, silinen eski yedek: ${removed.length}` : ""}`);
