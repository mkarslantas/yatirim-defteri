import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { addCryptoTx, cryptoView } from "@/lib/crypto";
import { openDb, type DB } from "@/lib/db/client";
import { DbPriceBook } from "@/lib/db/pricebook";
import * as s from "@/lib/db/schema";
import { FixtureProvider } from "@/lib/data/fixture";
import type { Bar } from "@/lib/data/provider";
import { syncPrices } from "@/lib/data/sync";
import { D, classOf, tradingDays } from "@/lib/engine";
import { createAccount } from "@/lib/family-write";
import { runSeed } from "@/lib/seed/run";

const DAYS = tradingDays("2026-08-28", "2026-12-02");
const flat = (v: number): Bar[] => DAYS.map((date) => ({ date, open: v, high: v, low: v, close: v, adjClose: v, volume: 1 }));

const opened: DB[] = [];
afterEach(() => {
  while (opened.length) opened.pop()!.$client.close();
});
async function fresh() {
  const db = openDb(path.join(mkdtempSync(path.join(os.tmpdir(), "ydk-")), "p.db"));
  opened.push(db);
  runSeed(db, path.join(__dirname, "..", "seed"));
  await syncPrices(db, new FixtureProvider({ "GC=F": flat(4000), "USDTRY=X": flat(42), "BTC-USD": flat(90000) }), { from: "2026-08-28", extra: ["BTC-USD"] });
  return db;
}

describe("kripto", () => {
  it("sınıf: BTC kripto, XAUT altın", () => {
    expect(classOf("BTC-USD")).toBe("crypto");
    expect(classOf("XAUT-USD")).toBe("gold");
    expect(classOf("AAPL")).toBe("stock");
  });

  it("fiyat boşsa o günün kapanışı; XAUT Yahoo'da yoksa ons altın; görünüm USD", async () => {
    const db = await fresh();
    const a = createAccount(db, { name: "Mustafa · Midas Kripto", kind: "CRYPTO", owner: "mustafa", openedAt: "2026-09-01" });
    expect(db.select().from(s.accounts).all().find((x) => x.id === a)!.currency).toBe("USD");
    await addCryptoTx(db, { accountId: a, date: "2026-09-10", coin: "btc", type: "OPEN", qty: "0,5" }, null);
    await addCryptoTx(db, { accountId: a, date: "2026-09-10", coin: "XAUT", type: "OPEN", qty: "2" }, null);
    await addCryptoTx(db, { accountId: a, date: "2026-09-11", coin: "BTC", type: "BUY", qty: "0,1", price: "80000" }, null);
    const txs = db.select().from(s.transactions).all().filter((t) => t.accountId === a);
    expect(txs.map((t) => [t.ticker, t.price])).toEqual([
      ["BTC-USD", "90000"],
      ["XAUT-USD", "4000"],
      ["BTC-USD", "80000"],
    ]);
    const v = cryptoView(db, { kind: "family" }, new DbPriceBook(db), D(42), "2026-12-02");
    expect(v.totalUsd.toNumber()).toBe(0.6 * 90000 + 2 * 4000);
    expect(v.pnlUsd.toNumber()).toBe(1000);
    expect(v.rows.find((r) => r.coin === "XAUT")!.gold).toBe(true);
    await expect(addCryptoTx(db, { accountId: a, date: "2026-09-10", coin: "ETH", type: "OPEN", qty: "1" }, null)).rejects.toThrow(/fiyatı bulunamadı/);
  });
});
