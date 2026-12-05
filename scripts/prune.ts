import { openDb } from "../lib/db/client";
import { pruneOldPrices } from "../lib/db/prune";

/** pnpm db:temizle — defterin başından 400 gün önceki fiyat geçmişini siler, veritabanını sıkıştırır. */
const db = openDb();
const r = pruneOldPrices(db);
db.$client.close();
console.log(`${r.cutoff} öncesi silindi: ${r.bars} fiyat, ${r.bench} gösterge, ${r.fx} kur kaydı.`);
