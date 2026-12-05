import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Bar, PriceProvider, Profile } from "@/lib/data/provider";
import { FixtureProvider } from "@/lib/data/fixture";
import { openDb, type DB } from "@/lib/db/client";
import * as s from "@/lib/db/schema";
import { fillProfiles } from "@/lib/data/sync";
import { annualVol, dailyReturns, fromHigh, regressionBeta, tradingDays, weightedReturns } from "@/lib/engine";

const holder: { p: PriceProvider | null } = { p: null };
vi.mock("@/lib/data", async (orig) => ({ ...(await orig<typeof import("@/lib/data")>()), getProvider: () => holder.p! }));

describe("risk motoru (§4.7)", () => {
  it("beta: y = 1,5·x → β 1,5, uyum %100", () => {
    const x = Array.from({ length: 60 }, (_, i) => Math.sin(i) / 100);
    const b = regressionBeta(
      x.map((v) => 0.0002 + 1.5 * v),
      x,
    )!;
    expect(b.beta).toBeCloseTo(1.5, 10);
    expect(b.r2).toBeCloseTo(1, 10);
    expect(regressionBeta([0.01], [0.02])).toBeNull();
  });

  it("oynaklık: ±%1 dönüşümlü günler → yıllık ≈ %15,9", () => {
    const r = Array.from({ length: 60 }, (_, i) => (i % 2 ? 0.01 : -0.01));
    expect(annualVol(r)!).toBeCloseTo(0.01 * Math.sqrt(60 / 59) * Math.sqrt(252), 10);
    expect(dailyReturns([100, 110, 99])).toEqual([0.10000000000000009, -0.09999999999999998]);
  });

  it("zirveden uzaklık ve geri dönüş ihtiyacı: −%20 → +%25", () => {
    const h = fromHigh(80, [90, 100, 95])!;
    expect(h.high).toBe(100);
    expect(h.d).toBeCloseTo(-0.2, 12);
    expect(h.recover).toBeCloseTo(0.25, 12);
  });

  it("sabit ağırlıklı getiri: verisi olmayan gün ağırlık yeniden ölçeklenir", () => {
    const r = weightedReturns(["a", "b"], [
      { weight: 0.75, returns: new Map([["a", 0.02], ["b", 0.04]]) },
      { weight: 0.25, returns: new Map([["a", -0.02]]) },
    ]);
    expect(r.get("a")).toBeCloseTo(0.01, 12);
    expect(r.get("b")).toBeCloseTo(0.04, 12);
  });
});

const opened: DB[] = [];
afterEach(() => {
  while (opened.length) opened.pop()!.$client.close();
});

describe("risk sayfası verisi (ağsız)", () => {
  it("sektör profili doldurulur; beta ve yoğunluk hesaplanır", async () => {
    const db = openDb(path.join(mkdtempSync(path.join(os.tmpdir(), "ydr-")), "r.db"));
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
    const bars = { "^NDX": series(20000, 1), AAA: series(100, 2), BBB: series(50, 1), "^VIX": series(16, 0), "USDTRY=X": series(42, 0) };

    db.insert(s.owners).values({ id: "m", name: "Mustafa", short: "Ben", color: "#5aa2ff" }).run();
    const acc = db.insert(s.accounts).values({ id: "MID", name: "Midas", kind: "BROKER_US", currency: "USD", openedAt: "2026-01-02" }).returning().get();
    db.insert(s.accountOwners).values({ accountId: acc.id, ownerId: "m", shareBp: 10000, effectiveFrom: "2026-01-02" }).run();
    db.insert(s.pockets).values({ id: "P1", name: "Yatırım" }).onConflictDoNothing().run();
    for (const [t, q] of [["AAA", "300"], ["BBB", "200"]] as const) {
      db.insert(s.instruments).values({ ticker: t, assetClass: "EQUITY", currency: "USD" }).run();
      db.insert(s.transactions).values({ accountId: acc.id, date: "2026-01-02", seq: t === "AAA" ? 1 : 2, ticker: t, type: "OPEN", qty: q, price: "1", fee: "0", pocketId: "P1" }).run();
    }
    for (const [t, b] of Object.entries(bars))
      for (const x of b) db.insert(s.priceBars).values({ ticker: t, date: x.date, close: String(x.close), adjClose: String(x.adjClose), high: String(x.high) }).run();

    const fixture = new FixtureProvider(bars);
    const profiles: Record<string, Profile> = {
      AAA: { ticker: "AAA", name: "A Corp", sector: "Technology", industry: "Semis", kind: "EQUITY" },
      BBB: { ticker: "BBB", name: "B Fund", sector: null, industry: null, kind: "ETF" },
    };
    holder.p = Object.assign(fixture, { profile: async (t: string) => profiles[t] ?? null });
    const filled = await fillProfiles(db, holder.p);
    expect(filled.filled.sort()).toEqual(["AAA", "BBB"]);

    const { getRisk } = await import("@/lib/risk");
    const r = await getRisk(db, { kind: "family" }, "USD");
    const a = r.positions.find((x) => x.ticker === "AAA")!;
    expect(a.sector).toBe("Technology");
    expect(a.beta).toBeCloseTo(2, 6);
    expect(r.positions.find((x) => x.ticker === "BBB")!.beta).toBeCloseTo(1, 6);
    expect(r.maxSector?.sector).toBe("Technology");
    expect(r.sectors.map((x) => x.sector).sort()).toEqual(["ETF", "Technology"]);
    expect(r.beta!.value).toBeGreaterThan(1);
    expect(r.beta!.days).toBe(120);
    expect(r.count).toBe(2);
    expect(r.effN).toBeGreaterThan(1);
    expect(r.health).not.toBeNull();
    expect(r.typicalDay).toBeGreaterThan(0);
  });
});
