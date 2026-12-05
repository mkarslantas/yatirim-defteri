import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Bar, PriceProvider } from "@/lib/data/provider";
import { FixtureProvider } from "@/lib/data/fixture";
import { openDb, type DB } from "@/lib/db/client";
import * as s from "@/lib/db/schema";
import { tradingDays } from "@/lib/engine";

const holder: { p: PriceProvider | null } = { p: null };
vi.mock("@/lib/data", async (orig) => ({ ...(await orig<typeof import("@/lib/data")>()), getProvider: () => holder.p! }));

const opened: DB[] = [];
afterEach(() => {
  while (opened.length) opened.pop()!.$client.close();
});

function setup() {
  const db = openDb(path.join(mkdtempSync(path.join(os.tmpdir(), "yds-")), "s.db"));
  opened.push(db);
  const days = tradingDays("2026-01-02", "2026-12-04");
  const ndxR = days.map((_, i) => Math.sin(i * 1.7) / 100);
  const series = (start: number, k: number): Bar[] => {
    let v = start;
    return days.map((date, i) => {
      if (i) v *= 1 + k * ndxR[i];
      return { date, open: v, high: v, low: v, close: v, adjClose: v, volume: 1 };
    });
  };
  const bars = { "^NDX": series(20000, 1), HIGH: series(100, 2), LOW: series(100, 0.5), NEW: series(50, 1), "^VIX": series(16, 0), "USDTRY=X": series(42, 0) };
  db.insert(s.owners).values({ id: "m", name: "Mustafa", short: "Ben", color: "#5aa2ff" }).run();
  db.insert(s.accounts).values({ id: "MID", name: "Midas", kind: "BROKER_US", currency: "USD", openedAt: "2026-01-02" }).run();
  db.insert(s.accountOwners).values({ accountId: "MID", ownerId: "m", shareBp: 10000, effectiveFrom: "2026-01-02" }).run();
  db.insert(s.pockets).values({ id: "P1", name: "Yatırım" }).onConflictDoNothing().run();
  // HIGH 80 adet, LOW 20 adet (maliyet 50 $)
  for (const [t, q, seq] of [["HIGH", "80", 1], ["LOW", "20", 2]] as const) {
    db.insert(s.instruments).values({ ticker: t, assetClass: "EQUITY", currency: "USD", sector: t === "HIGH" ? "Technology" : "Energy" }).run();
    db.insert(s.transactions).values({ accountId: "MID", date: "2026-01-02", seq, ticker: t, type: "OPEN", qty: q, price: "50", fee: "0", pocketId: "P1" }).run();
  }
  for (const [t, b] of Object.entries(bars))
    for (const x of b) db.insert(s.priceBars).values({ ticker: t, date: x.date, close: String(x.close), adjClose: String(x.adjClose), high: String(x.high) }).run();
  holder.p = new FixtureProvider(bars);
  return { db, last: (t: keyof typeof bars) => bars[t].at(-1)!.close };
}

describe("Karar Simülatörü (§9.6)", () => {
  it("yüksek betalı hisseyi satıp düşük betalı almak betayı ve yoğunluğu düşürür; hiçbir şey yazılmaz", async () => {
    const { db, last } = setup();
    const before = db.select().from(s.transactions).all().length;
    const { simulate } = await import("@/lib/simulate");
    const r = await simulate(db, { kind: "family" }, "USD", [
      { side: "SELL", ticker: "HIGH", mode: "qty", value: 40 },
      { side: "BUY", ticker: "LOW", mode: "amount", value: 40 * last("HIGH") },
    ]);
    expect(r.errors).toEqual([]);
    expect(r.legs[0]).toMatchObject({ side: "SELL", ticker: "HIGH", qty: 40 });
    expect(r.legs[0].realized).toBeCloseTo(40 * (last("HIGH") - 50), 6);
    expect(r.after.beta!.value).toBeLessThan(r.before.beta!.value);
    expect(r.after.maxPosition!.share).toBeLessThan(r.before.maxPosition!.share);
    expect(r.cashAfter).toBeCloseTo(0, 6);
    expect(db.select().from(s.transactions).all().length).toBe(before);
  });

  it("tamamını satma, fazla satış ve portföyde olmayanı satma", async () => {
    const { db, last } = setup();
    const { simulate } = await import("@/lib/simulate");
    const r = await simulate(db, { kind: "family" }, "USD", [
      { side: "SELL", ticker: "HIGH", mode: "all" },
      { side: "SELL", ticker: "LOW", mode: "qty", value: 999 },
      { side: "SELL", ticker: "NEW", mode: "qty", value: 1 },
    ]);
    expect(r.after.positions.map((p) => p.ticker)).toEqual([]);
    expect(r.cashAfter).toBeCloseTo(80 * last("HIGH") + 20 * last("LOW"), 6);
    expect(r.errors.join(" ")).toContain("LOW: elde");
    expect(r.errors.join(" ")).toContain("NEW: portföyde yok");
  });
});
