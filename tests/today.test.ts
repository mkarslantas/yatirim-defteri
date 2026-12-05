import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { FixtureProvider } from "@/lib/data/fixture";
import { syncPrices } from "@/lib/data/sync";
import { openDb, type DB } from "@/lib/db/client";
import { DbPriceBook } from "@/lib/db/pricebook";
import * as s from "@/lib/db/schema";
import { tradingDays } from "@/lib/engine";
import { addCryptoTx } from "@/lib/crypto";
import { createAccount } from "@/lib/family-write";
import { runSeed } from "@/lib/seed/run";
import { rebuildSnapshots } from "@/lib/snapshots";
import { listNotifications, markAllRead, movers, unreadCount, writeNotifications, writeRuleNotifications } from "@/lib/today";

const opened: DB[] = [];
afterAll(() => opened.forEach((d) => d.$client.close()));

const days = tradingDays("2026-08-28", "2026-12-02");
const flat = (v: number) => days.map((d) => ({ date: d, open: v, high: v, low: v, close: v, adjClose: v, volume: 1 }));
/** Son gün %10 düşen coin */
const drop = days.map((d, i) => {
  const v = i === days.length - 1 ? 81000 : 90000;
  return { date: d, open: v, high: v, low: v, close: v, adjClose: v, volume: 1 };
});

async function fresh() {
  const db = openDb(path.join(mkdtempSync(path.join(os.tmpdir(), "ydt-")), "p.db"));
  opened.push(db);
  runSeed(db, path.join(__dirname, "..", "seed"));
  await syncPrices(db, new FixtureProvider({ "GC=F": flat(4000), "USDTRY=X": flat(40), "BTC-USD": drop }), { from: "2026-08-28", extra: ["BTC-USD"] });
  const a = createAccount(db, { name: "Kripto", kind: "CRYPTO", owner: "mustafa", openedAt: "2026-09-01" });
  await addCryptoTx(db, { accountId: a, date: "2026-09-10", coin: "BTC", type: "OPEN", qty: "0,5" }, null);
  rebuildSnapshots(db, { to: "2026-12-02" });
  return db;
}

describe("bugün özeti ve bildirimler", () => {
  it("en çok hareket: BTC −%10, 0,5 adet × −9.000 $ × 40 = −180.000 TL", async () => {
    const db = await fresh();
    const m = movers(db, { kind: "family" }, new DbPriceBook(db), "2026-12-02").find((x) => x.ticker === "BTC-USD")!;
    expect(m.label).toBe("BTC");
    expect(m.pct.toString()).toBe("-0.1");
    expect(m.changeTry.toString()).toBe("-180000");
    expect(m.href).toBe("/kripto");
    // Fiyatı olmayan gün (cumartesi): hareket yok
    expect(movers(db, { kind: "family" }, new DbPriceBook(db), "2026-12-05")).toEqual([]);
  });

  it("günlük özet ve sert hareket bir kez yazılır; kural 7 günde bir", async () => {
    const db = await fresh();
    const now = new Date("2026-12-03T06:00:00Z");
    expect(writeNotifications(db, { now })).toBeGreaterThanOrEqual(2);
    const rows = listNotifications(db);
    const ozet = rows.find((r) => r.kind === "ozet")!;
    expect(ozet.title).toBe("Günlük özet · 2 Ara");
    expect(ozet.body).toContain("BTC −%10,0");
    expect(rows.find((r) => r.kind === "hareket")!.title).toBe("BTC −%10,0 · 2 Ara");
    // İkinci çalıştırma yeni kayıt eklemez
    expect(writeNotifications(db, { now })).toBe(0);
    const v = [{ label: "Tek hisse", detail: "NVDA %33,7 > sınır %20" }];
    expect(writeRuleNotifications(db, v, now)).toBe(1);
    expect(writeRuleNotifications(db, v, now)).toBe(0);
    const n = db.select().from(s.notifications).all().length;
    expect(unreadCount(db)).toBe(n);
    markAllRead(db);
    expect(unreadCount(db)).toBe(0);
  });
});
