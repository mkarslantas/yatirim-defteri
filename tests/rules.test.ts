import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDb, type DB } from "@/lib/db/client";
import { D } from "@/lib/engine";
import type { Risk } from "@/lib/risk";
import { classShares, evaluateRules, getRules, saveRules } from "@/lib/rules";

const opened: DB[] = [];
afterEach(() => {
  while (opened.length) opened.pop()!.$client.close();
});

const pos = (ticker: string, weight: number, unr: number) => ({ ticker, weight, unrealizedPct: D(unr) });
const risk = {
  positions: [pos("NVDA", 0.34, 0.4), pos("TEM", 0.05, -0.25)].map((x) => ({ ticker: x.ticker, weight: x.weight })),
  sectors: [
    { sector: "Technology", value: 0, share: 0.77 },
    { sector: "ETF", value: 0, share: 0.9 },
  ],
  cashShare: 0.01,
  beta: { value: 1.26, r2: 0.5, days: 120, level: "yellow" },
  portfolio: { positions: [pos("NVDA", 0.34, 0.4), pos("TEM", 0.05, -0.25), pos("MU", 0.1, 1.5)] },
} as unknown as Risk;

describe("Kurallarım (§9.7)", () => {
  it("kapsam başına kaydedilir; işaretlenmeyen kural 'kural yok' olur; aralık dışı yok sayılır", () => {
    const db = openDb(path.join(mkdtempSync(path.join(os.tmpdir(), "ydk-")), "k.db"));
    opened.push(db);
    saveRules(db, { kind: "family" }, { maxPosition: 0.2, maxBeta: 9, minGold: 0.1 });
    expect(getRules(db, { kind: "family" })).toEqual({ maxPosition: 0.2, minGold: 0.1 });
    expect(getRules(db, { kind: "owner", ownerId: "es" })).toEqual({});
    saveRules(db, { kind: "owner", ownerId: "es" }, { maxPosition: 0.3, minGold: 0.2 });
    // Varlık sınıfı kuralları yalnız aile setinde
    expect(getRules(db, { kind: "owner", ownerId: "es" })).toEqual({ maxPosition: 0.3 });
    saveRules(db, { kind: "family" }, {});
    expect(getRules(db, { kind: "family" })).toEqual({});
  });

  it("ihlaller: pozisyon, sektör (ETF hariç), nakit, beta, zarar/kâr sınırı, varlık sınıfı", () => {
    const v = evaluateRules(
      { maxPosition: 0.2, maxSector: 0.5, minCash: 0.05, maxBeta: 1.3, stopLoss: 0.2, takeProfit: 1, maxStockClass: 0.6, minGold: 0.1 },
      risk,
      classShares([
        { key: "stock", value: 70 },
        { key: "gold", value: 20 },
        { key: "deposit", value: 10 },
      ]),
    );
    expect(v.map((x) => `${x.key}:${x.ticker ?? ""}`)).toEqual(["maxPosition:NVDA", "maxSector:", "minCash:", "stopLoss:TEM", "takeProfit:MU", "maxStockClass:"]);
    expect(v[1].detail).toContain("Teknoloji");
  });

  it("kural yoksa ihlal yok", () => {
    expect(evaluateRules({}, risk, null)).toEqual([]);
  });
});
