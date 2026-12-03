import { openDb } from "../lib/db/client";
import { dailyJob } from "../lib/jobs";

/** Elle çalıştırma: fiyatları eşitle, eksik değer kayıtlarını yaz. */
async function main() {
  const db = openDb();
  const { sync, snaps } = await dailyJob(db);
  const n = Object.values(sync.updated).reduce((a, b) => a + b, 0);
  console.log(`Fiyat: ${Object.keys(sync.updated).length} sembol, ${n} bar`);
  for (const [t, e] of Object.entries(sync.failed)) console.log(`  ! ${t}: ${e}`);
  if (snaps) {
    console.log(`Değer kaydı: ${snaps.from} → ${snaps.to}, ${snaps.rows} satır, eski fiyatlı: ${snaps.stale}`);
    if (snaps.missing.length)
      console.log(`  ! fiyatı bulunamayan: ${snaps.missing.join(", ")} (${snaps.blockedFrom} ve sonrası yazılmadı)`);
  } else console.log("Değer kaydı: yazılacak yeni gün yok");
  db.$client.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
