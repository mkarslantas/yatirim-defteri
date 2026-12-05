import { lt } from "drizzle-orm";
import { addDays } from "../engine";
import { ledgerStart } from "../snapshots";
import type { DB } from "./client";
import { benchmarks, fxRates, priceBars } from "./schema";

/**
 * Kullanılmayan eski fiyat geçmişini siler: defterin başından 400 gün öncesi (teknik göstergeler ve
 * 1 yıllık risk için yeterli pay). Her sayfa fiyatların hepsini belleğe aldığından gereksiz geçmiş
 * uygulamayı yavaşlatır. Sonra veritabanı sıkıştırılır.
 */
export function pruneOldPrices(db: DB) {
  const cutoff = addDays(ledgerStart(db), -400);
  const bars = db.delete(priceBars).where(lt(priceBars.date, cutoff)).run().changes;
  const bench = db.delete(benchmarks).where(lt(benchmarks.date, cutoff)).run().changes;
  const fx = db.delete(fxRates).where(lt(fxRates.date, cutoff)).run().changes;
  db.$client.exec("VACUUM");
  return { cutoff, bars, bench, fx };
}
