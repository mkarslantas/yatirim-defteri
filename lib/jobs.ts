import type { DB } from "./db/client";
import { backupConfig, backupDb, copyOffsite, offsiteConfig, pruneBackups, verifyBackup, type Env } from "./db/backup";
import { getProvider, type PriceProvider } from "./data";
import { fillProfiles, syncPrices } from "./data/sync";
import { addDays } from "./engine";
import { activeAlerts, checkAlerts, quoteTickersFor } from "./alerts";
import type { Quote } from "./data";
import { writeMonthNotification } from "./report";
import { korumaJob } from "./koruma";
import { writeBackupNotification, writeNotifications, writeSplitNotifications } from "./today";
import { catchUpSnapshots, ledgerStart, rebuildSnapshots } from "./snapshots";

/** Fiyatları eşitler ve eksik değer kayıtlarını yazar. Worker ve elle çalıştırma aynı yolu kullanır. */
export async function dailyJob(db: DB, provider: PriceProvider = getProvider(), now = new Date()) {
  // Kayıt başlangıcından bir gün önceden: ilk işlem gününün önceki kapanışı da lazım.
  const sync = await syncPrices(db, provider, { from: addDays(ledgerStart(db), -3) });
  const snaps = sync.backfilled.length ? rebuildSnapshots(db, { from: ledgerStart(db) }) : catchUpSnapshots(db, now);
  const profiles = await fillProfiles(db, provider);
  let notes = 0;
  try {
    notes = writeSplitNotifications(db, sync.splits, now);
    notes += writeNotifications(db, { now });
    if (writeMonthNotification(db, now)) notes++;
  } catch (e) {
    console.error("bildirim yazılamadı:", e);
  }
  try {
    notes += await korumaJob(db, provider, now);
  } catch (e) {
    console.error("kayıp alarmları hesaplanamadı:", e);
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
    if (sync.splits.length) rebuildSnapshots(db);
    else if (Object.keys(sync.updated).length) rebuildSnapshots(db, { from: date });
    writeSplitNotifications(db, sync.splits);
    // Yeni sembolün sektörü hemen dolsun (dağılım kartı ve risk sayfası)
    await fillProfiles(db, provider);
    return sync;
  } catch {
    return null;
  }
}

/**
 * Gece yedeği: veritabanının tutarlı kopyası (VACUUM INTO) bu bilgisayardaki yedek klasörüne
 * yazılır, doğrulanır ve döndürülür; sonra makine dışı klasöre (varsayılan iCloud Drive) kopyalanır.
 * İkinci kopya başarısız olursa yerel yedek yine geçerlidir; hata bildirim kutusuna yazılır.
 */
export function backupJob(db: DB, now = new Date(), env: Env = process.env) {
  const cfg = backupConfig(env);
  const date = now.toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
  let file: string;
  let tables: number;
  let removed: string[];
  try {
    file = backupDb(db.$client, cfg.dir, date);
    const check = verifyBackup(file);
    if (!check.ok) throw new Error(`Yedek bütünlük denetiminden geçmedi: ${file}`);
    tables = check.tables;
    removed = pruneBackups(cfg.dir, cfg.keepDays, cfg.keepMonths);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    safeNotify(db, "Gece yedeği alınamadı", msg, now);
    throw e;
  }
  const off = offsiteConfig(env);
  let copy: { file: string; removed: string[] } | null = null;
  let copyError: string | null = null;
  if (off.dir) {
    try {
      copy = copyOffsite(file, off.dir, off.keepDays, off.keepMonths);
    } catch (e) {
      copyError = e instanceof Error ? e.message : String(e);
      safeNotify(db, "Yedeğin iCloud kopyası yazılamadı", `${copyError} · Yerel yedek alındı: ${file}`, now);
    }
  }
  return { file, tables, removed, copy, copyError, copySkipped: off.dir ? null : off.reason };
}

function safeNotify(db: DB, title: string, body: string, now: Date) {
  try {
    writeBackupNotification(db, title, body, now);
  } catch (e) {
    console.error("bildirim yazılamadı:", e);
  }
}

/**
 * Fiyat uyarılarını canlı fiyatlarla dener (worker birkaç dakikada bir). Aktif uyarı yoksa ağa çıkmaz.
 * Sağlayıcı hata verirse hiçbir uyarı tetiklenmez; sonraki turda yeniden denenir.
 */
export async function alertJob(db: DB, provider: PriceProvider = getProvider(), now = new Date()) {
  const active = activeAlerts(db);
  if (!active.length) return [];
  const tickers = quoteTickersFor(active.map((a) => a.ticker));
  const quotes = new Map<string, Quote>();
  if (tickers.length) for (const q of await provider.quotes(tickers)) if (Number.isFinite(q.last) && q.last > 0) quotes.set(q.ticker, q);
  return checkAlerts(db, quotes, now);
}
