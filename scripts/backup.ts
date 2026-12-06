import "../lib/env-file";
import { openDb } from "../lib/db/client";
import { backupJob } from "../lib/jobs";

/**
 * Gece yedeğini şimdi elle çalıştırır (`pnpm db:backup`): worker'ın her gece 03:00'te yaptığının
 * aynısı. Yerel yedek + makine dışı kopya (varsayılan iCloud Drive). Ayarı denemek için kullanışlı.
 */
const db = openDb();
try {
  const r = backupJob(db);
  console.log(`Yedek: ${r.file} (${r.tables} tablo)${r.removed.length ? `, silinen eski yedek: ${r.removed.length}` : ""}`);
  if (r.copy) console.log(`Makine dışı kopya: ${r.copy.file}${r.copy.removed.length ? `, silinen eski kopya: ${r.copy.removed.length}` : ""}`);
  else if (r.copyError) {
    console.error(`Makine dışı kopya YAZILAMADI: ${r.copyError}`);
    process.exitCode = 1;
  } else console.log(`Makine dışı kopya yok: ${r.copySkipped}`);
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  db.$client.close();
}
