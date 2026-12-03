import { and, asc, eq, gt } from "drizzle-orm";
import { openDb } from "../lib/db/client";
import { DbPriceBook } from "../lib/db/pricebook";
import { transactions } from "../lib/db/schema";
import { D, nextTradingDay, sum } from "../lib/engine";
import { ledgerStart } from "../lib/snapshots";

/**
 * Şartname belirsizliği (§4.4): kayıt başlangıcından sonra OPEN ile eklenen hisselerin
 * "giriş günündeki değeri" 9.696 $ mı? Giriş fiyatıyla ve o günün kapanışıyla karşılaştırır.
 * Önce `pnpm prices:sync` ile fiyatlar çekilmiş olmalı.
 */
const TARGET = 9696;
const db = openDb();
const start = ledgerStart(db);
const book = new DbPriceBook(db);
const rows = db
  .select()
  .from(transactions)
  .where(and(eq(transactions.type, "OPEN"), gt(transactions.date, start)))
  .orderBy(asc(transactions.date), asc(transactions.seq))
  .all();

const lines = rows.map((r) => {
  const day = nextTradingDay(r.date);
  const close = book.priceOn(r.ticker, day);
  const entry = D(r.qty).times(r.price);
  const atClose = close ? D(r.qty).times(close.price) : null;
  return { r, day, close, entry, atClose };
});
for (const l of lines)
  console.log(
    `${l.r.date} ${l.r.ticker.padEnd(5)} adet ${D(l.r.qty).toFixed(4).padStart(10)}  giriş ${D(l.r.price).toFixed(2).padStart(8)}  kapanış(${l.day}) ${l.close ? l.close.price.toFixed(2).padStart(8) : "     yok"}`,
  );
const entry = sum(lines.map((l) => l.entry));
const close = lines.every((l) => l.atClose) ? sum(lines.map((l) => l.atClose!)) : null;
console.log(`\nGiriş fiyatıyla: ${entry.toFixed(2)} $  (hedef ${TARGET} $, fark ${entry.minus(TARGET).toFixed(2)})`);
console.log(close ? `Kapanışla:       ${close.toFixed(2)} $  (fark ${close.minus(TARGET).toFixed(2)})` : "Kapanışla: bazı fiyatlar eksik");
db.$client.close();
