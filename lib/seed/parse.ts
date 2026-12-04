import { z } from "zod";
import type { TxInput } from "../engine/types";

const decimalStr = z.string().regex(/^\d+(\.\d+)?$/, "ondalık sayı bekleniyor");

const row = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  ticker: z.string().min(1),
  type: z.enum(["OPEN", "BUY", "SELL"]),
  qty: decimalStr,
  price: decimalStr,
  pocket: z.string().min(1),
  note: z.string(),
});

export type SeedTx = TxInput & { note: string | null };

/**
 * transactions.csv'yi okur. Dosyadaki SIRA korunur (`seq` = satır no):
 * aynı gün SELL'in BUY'dan önce işlenmesi nakit için gereklidir.
 * Basit CSV: not alanında virgül bulunmaz varsayılır; bulunursa hata verilir.
 */
export function parseTransactionsCsv(csv: string, accountId: string): SeedTx[] {
  const lines = csv.replace(/\r/g, "").split("\n").filter((l) => l.trim() !== "");
  const header = lines.shift()?.split(",");
  const expected = ["date", "ticker", "type", "qty", "price", "pocket", "note"];
  if (!header || header.join(",") !== expected.join(","))
    throw new Error(`Beklenmeyen başlık: ${header?.join(",")}`);
  return lines.map((line, i) => {
    const cells = line.split(",");
    if (cells.length !== expected.length) throw new Error(`Satır ${i + 2}: ${cells.length} sütun var, 7 olmalı`);
    const r = row.parse(Object.fromEntries(expected.map((k, j) => [k, cells[j].trim()])));
    return {
      accountId,
      date: r.date,
      seq: i + 1,
      ticker: r.ticker.toUpperCase(),
      type: r.type,
      qty: r.qty,
      price: r.price,
      fee: "0",
      pocketId: r.pocket,
      note: r.note || null,
    };
  });
}
