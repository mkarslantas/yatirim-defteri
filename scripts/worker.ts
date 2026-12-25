import "../lib/env-file";
import { openDb } from "../lib/db/client";
import { alertJob, backupJob, dailyJob } from "../lib/jobs";
import { deliverPending } from "../lib/push";
import { lastDueTradingDay } from "../lib/snapshots";
import { newsJob } from "../lib/news";
import { DailyRetry } from "../lib/retry";
import { defaultAutoOptions, midasAutoRun } from "../lib/import/midas-auto";

/**
 * Uzun yaşayan zamanlanmış işler süreci (`pnpm worker`, §5). Tek yazıcı budur.
 * - Açılışta: eksik günleri telafi (Mac uyuduysa)
 * - Her dakika: son değer kaydı gününden sonra yeni bir işlem günü 16:15 NY'yi geçtiyse eşitle + kaydet
 * - Her gece 03:00 TSİ: yedek
 * - Her 2 dakikada: fiyat uyarıları; her dakika: yeni bildirimleri telefona / Mac'e gönder
 * - 5 dakikada bir: yeni Midas ekstresi (İndirilenler ya da midas/<Ad>) varsa içe aktar (MIDAS_OTOMATIK=0 kapatır)
 */
const db = openDb();
const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);

const retry = new DailyRetry();
let lastBackup = "";
let backupRetryAt = 0;
let running = false;
let lastAlerts = 0;
const ALERT_EVERY_MS = Number(process.env.ALERT_EVERY_SEC ?? 120) * 1000;
let lastMidas = 0;
const MIDAS_EVERY = 5 * 60_000;
const midasOn = process.env.MIDAS_OTOMATIK !== "0";
let lastNews = 0;
const NEWS_EVERY = Number(process.env.HABER_DAKIKA ?? 30) * 60_000;

async function tick() {
  if (running) return;
  running = true;
  try {
    // Fiyat eşitlemesi hata verse de ekstreler işlensin diye önce
    if (midasOn && Date.now() - lastMidas >= MIDAS_EVERY) {
      lastMidas = Date.now();
      try {
        const r = await midasAutoRun(db, { ...defaultAutoOptions(), log: (l) => log(`midas: ${l}`) });
        if (r.imported.length) log(`midas: ${r.imported.map((i) => i.account).join(", ")} güncellendi`);
      } catch (e) {
        log("midas hata:", e instanceof Error ? e.message : e);
      }
    }
    const due = lastDueTradingDay();
    if (retry.due(due, Date.now())) {
      let result: Awaited<ReturnType<typeof dailyJob>>;
      try {
        result = await dailyJob(db);
      } catch (e) {
        retry.record(due, Date.now(), { ok: 0, failed: 1 });
        throw e;
      }
      const { sync, snaps } = result;
      const failed = Object.keys(sync.failed);
      log(`eşitleme: ${Object.keys(sync.updated).length} sembol`, failed.length ? `hata: ${failed.join(",")}` : "");
      if (snaps) log(`değer kaydı ${snaps.from}→${snaps.to}, ${snaps.rows} satır`);
      for (const s of sync.splits) log(`bölünme: ${s.ticker} ${s.date} ×${s.ratio}, ${s.trades} işlem düzeltildi`);
      if (snaps?.missing.length) log(`fiyatı eksik: ${snaps.missing.join(",")} (${snaps.blockedFrom} gününden itibaren değer yazılmadı)`);
      const next = retry.record(due, Date.now(), { ok: Object.keys(sync.updated).length, failed: failed.length });
      if (next) log(`eşitleme ${new Date(next).toLocaleTimeString("tr-TR", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit" })} saatinde yeniden denenecek`);
    }
  } catch (e) {
    log("hata:", e instanceof Error ? e.message : e);
  }
  // Yedek eşitlemeden bağımsız: fiyat çekilemese de alınır.
  try {
    const now = new Date();
    const trDate = now.toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
    const trHour = Number(now.toLocaleString("en-US", { timeZone: "Europe/Istanbul", hour: "2-digit", hourCycle: "h23" }));
    if (trHour >= 3 && lastBackup !== trDate && now.getTime() >= backupRetryAt) {
      // Hata olursa bir saat sonra yeniden dener (bildirim günde bir kez yazılır).
      backupRetryAt = now.getTime() + 3_600_000;
      const b = backupJob(db, now);
      lastBackup = trDate;
      log(`yedek: ${b.file}`);
      if (b.copy) log(`yedek kopyası: ${b.copy.file}`);
      else if (b.copyError) log(`hata: yedek kopyası yazılamadı: ${b.copyError}`);
      else log(`yedek kopyası yok: ${b.copySkipped}`);
    }
  } catch (e) {
    log("hata:", e instanceof Error ? e.message : e);
  }
  try {
    if (Date.now() - lastAlerts >= ALERT_EVERY_MS) {
      lastAlerts = Date.now();
      for (const f of await alertJob(db)) log(`uyarı: ${f.title}`);
    }
  } catch (e) {
    log("uyarı hatası:", e instanceof Error ? e.message : e);
  }
  try {
    if (NEWS_EVERY > 0 && Date.now() - lastNews >= NEWS_EVERY) {
      lastNews = Date.now();
      const r = await newsJob(db);
      log(`haberler: ${r.fetched} başlık, ${r.enriched} çevrildi`, r.failed.length ? `hata: ${r.failed.join(",")}` : "");
    }
  } catch (e) {
    log("haber hatası:", e instanceof Error ? e.message : e);
  }
  try {
    const n = await deliverPending(db);
    if (n) log(`bildirim gönderildi: ${n}`);
  } catch (e) {
    log("gönderim hatası:", e instanceof Error ? e.message : e);
  } finally {
    running = false;
  }
}

log("worker başladı");
void tick();
const timer = setInterval(tick, 60_000);
const stop = () => {
  clearInterval(timer);
  db.$client.close();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
