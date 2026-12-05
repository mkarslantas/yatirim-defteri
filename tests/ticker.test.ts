import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { Quote } from "@/lib/data/provider";
import { openDb, type DB } from "@/lib/db/client";
import { runSeed } from "@/lib/seed/run";
import { tickerItems, tickerSymbols } from "@/lib/ticker";

const opened: DB[] = [];
afterAll(() => opened.forEach((d) => d.$client.close()));

const q = (ticker: string, last: number, prevClose: number | null): Quote => ({ ticker, last, prevClose, changePct: null, marketState: "REGULAR", time: null, currency: "USD", name: null });

describe("kayan bant", () => {
  it("göstergeler önce, sonra eldeki semboller; gram altın değişimi = kur × ons", () => {
    const db = openDb(path.join(mkdtempSync(path.join(os.tmpdir(), "ydb-")), "p.db"));
    opened.push(db);
    runSeed(db, path.join(__dirname, "..", "seed"));
    const { market, held } = tickerSymbols(db);
    expect(market).toEqual(["USDTRY=X", "GC=F", "^NDX", "^GSPC"]);
    expect(held.length).toBeGreaterThan(0);
    expect(held.every((t) => !t.startsWith("XAU_") && !t.startsWith("TEFAS:") && !t.startsWith("BES:"))).toBe(true);

    const first = held[0];
    const quotes = new Map([q("USDTRY=X", 50.5, 50), q("GC=F", 4040, 4000), q("^NDX", 25000, 25000), q(first, 110, 100)].map((x) => [x.ticker, x]));
    const items = tickerItems(db, { quotes, delayed: false, asOf: null });
    expect(items.map((i) => i.key)).toEqual(["usdtry", "gram", "ons", "^NDX", first]);
    expect(items[0]).toMatchObject({ label: "Dolar", price: "50,5000 ₺", held: false });
    expect(items[0].pct).toBeCloseTo(0.01, 10);
    // (1 + %1) × (1 + %1) − 1 = %2,01
    expect(items[1].pct).toBeCloseTo(0.0201, 10);
    expect(items[3].pct).toBe(0);
    expect(items[4]).toMatchObject({ label: first, price: "110,00 $", held: true });
    expect(items[4].pct).toBeCloseTo(0.1, 10);
  });
});
