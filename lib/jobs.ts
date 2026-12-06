import path from "node:path";
import type { DB } from "./db/client";
import { backupDb, pruneBackups, verifyBackup } from "./db/backup";
import { getProvider, type PriceProvider } from "./data";
import { fillProfiles, syncPrices } from "./data/sync";
import { addDays } from "./engine";
import { writeMonthNotification } from "./report";
import { writeNotifications } from "./today";
import { catchUpSnapshots, ledgerStart, rebuildSnapshots } from "./snapshots";

/** Fiyatları eşitler ve eksik değer kayıtlarını yazar. Worker ve elle çalıştırma aynı yolu kullanır. */
export async function dailyJob(db: DB, provider: PriceProvider = getProvider(), now = new Date()) {
  // Kayıt başlangıcından bir gün önceden: ilk işlem gününün önceki kapanışı da lazım.
  const sync = await syncPrices(db, provider, { from: addDays(ledgerStart(db), -3) });
  const snaps = sync.backfilled.length ? rebuildSnapshots(db, { from: ledgerStart(db) }) : catchUpSnapshots(db, now);
  const profiles = await fillProfiles(db, provider);
  let notes = 0;
  try {
    notes = writeNotifications(db, { now });
    if (writeMonthNotification(db, now)) notes++;
  } catch (e) {
    console.error("bildirim yazılamadı:", e);
  }
  return { sync, snaps, profiles, notes };
}

/**
 * Geçmiş tarihli bir kayıttan sonra: o günden önceki fiyatı olmayan semboller için geçmişi
 * çeker, değer kayıtlarını o günden yeniden yazar ve sektörü boş sembollerin profilini doldurur. Ağ yoksa sessizce geçer (sonraki eşitleme tamamlar).
 */
export async function backfillFrom(db: DB, date: string, provider: PriceProvider = getProvider()) {
  try {
    const sync = await syncPrices(db, provider, { from: addDays(date, -5), backfillOnly: true });
    if (Object.keys(sync.updated).length) rebuildSnapshots(db, { from: date });
    // Yeni sembolün sektörü hemen dolsun (dağılım kartı ve risk sayfası)
    await fillProfiles(db, provider);
    return sync;
  } catch {
    return null;
  }
}

export function backupJob(db: DB, now = new Date()) {
  const dir = process.env.BACKUP_DIR ?? path.join(process.cwd(), "data", "backups");
  const date = now.toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
  const file = backupDb(db.$client, dir, date);
  const check = verifyBackup(file);
  if (!check.ok) throw new Error(`Yedek bütünlük denetiminden geçmedi: ${file}`);
  return { file, tables: check.tables, removed: pruneBackups(dir, Number(process.env.BACKUP_KEEP_DAYS ?? 30)) };
}
