import { openDb } from "../lib/db/client";
import { backupJob, dailyJob } from "../lib/jobs";
import { lastDueTradingDay } from "../lib/snapshots";

/**
 * Uzun yaşayan zamanlanmış işler süreci (`pnpm worker`, §5). Tek yazıcı budur.
 * - Açılışta: eksik günleri telafi (Mac uyuduysa)
 * - Her dakika: son değer kaydı gününden sonra yeni bir işlem günü 16:15 NY'yi geçtiyse eşitle + kaydet
 * - Her gece 03:00 TSİ: yedek
 */
const db = openDb();
const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);

let lastDone = "";
let lastBackup = "";
let running = false;

async function tick() {
  if (running) return;
  running = true;
  try {
    const due = lastDueTradingDay();
    if (due !== lastDone) {
      const { sync, snaps } = await dailyJob(db);
      const failed = Object.keys(sync.failed);
      log(`eşitleme: ${Object.keys(sync.updated).length} sembol`, failed.length ? `hata: ${failed.join(",")}` : "");
      if (snaps) log(`değer kaydı ${snaps.from}→${snaps.to}, ${snaps.rows} satır`);
      // Fiyat çekilemediyse bir sonraki dakikada yeniden dene.
      if (!failed.length) lastDone = due;
    }
    const now = new Date();
    const trDate = now.toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
    const trHour = Number(now.toLocaleString("en-US", { timeZone: "Europe/Istanbul", hour: "2-digit", hourCycle: "h23" }));
    if (trHour >= 3 && lastBackup !== trDate) {
      const b = backupJob(db, now);
      log(`yedek: ${b.file}`);
      lastBackup = trDate;
    }
  } catch (e) {
    log("hata:", e instanceof Error ? e.message : e);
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
