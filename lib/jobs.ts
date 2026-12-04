import path from "node:path";
import type { DB } from "./db/client";
import { backupDb, pruneBackups, verifyBackup } from "./db/backup";
import { getProvider, type PriceProvider } from "./data";
import { syncPrices } from "./data/sync";
import { addDays } from "./engine";
import { catchUpSnapshots, ledgerStart } from "./snapshots";

/** Fiyatları eşitler ve eksik değer kayıtlarını yazar. Worker ve elle çalıştırma aynı yolu kullanır. */
export async function dailyJob(db: DB, provider: PriceProvider = getProvider(), now = new Date()) {
  // Kayıt başlangıcından bir gün önceden: ilk işlem gününün önceki kapanışı da lazım.
  const sync = await syncPrices(db, provider, { from: addDays(ledgerStart(db), -3) });
  const snaps = catchUpSnapshots(db, now);
  return { sync, snaps };
}

export function backupJob(db: DB, now = new Date()) {
  const dir = process.env.BACKUP_DIR ?? path.join(process.cwd(), "data", "backups");
  const date = now.toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
  const file = backupDb(db.$client, dir, date);
  const check = verifyBackup(file);
  if (!check.ok) throw new Error(`Yedek bütünlük denetiminden geçmedi: ${file}`);
  return { file, tables: check.tables, removed: pruneBackups(dir, Number(process.env.BACKUP_KEEP_DAYS ?? 30)) };
}
