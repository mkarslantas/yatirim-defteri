import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { AiError, checkQuota, costOf, limitFor, monthSpend, recordUsage, setLimit, usedToday } from "@/lib/ai/client";
import { extractNumbers, payloadNumbers, textsOf, unknownNumbers } from "@/lib/ai/validateNumbers";
import { openDb, type DB } from "@/lib/db/client";

const opened: DB[] = [];
afterEach(() => {
  while (opened.length) opened.pop()!.$client.close();
});
const fresh = () => {
  const db = openDb(path.join(mkdtempSync(path.join(os.tmpdir(), "ydk-")), "a.db"));
  opened.push(db);
  return db;
};

describe("Sayı doğrulayıcı (§7)", () => {
  const payload = { weight: 0.3374, total: 12345.67, beta: 1.26, vix: 16.4, date: "2026-12-04", score: 70, tech: "10 hisse: 6 güçlü" };

  it("Türkçe biçimli sayıları ayrıştırır", () => {
    expect(extractNumbers("%33,7 ve 12.345,67 $, beta 1,26").map((x) => x.value)).toEqual([33.7, 12345.67, 1.26]);
    expect(extractNumbers("1.234 hisse").map((x) => x.value)).toEqual([1234]);
  });

  it("yuvarlanmış eşleşmeleri kabul eder, uydurulmuş sayıyı yakalar", () => {
    const ok = "En büyük pozisyon %33,7, toplam 12.345,67 $ (yaklaşık %34). Beta 1,3; VIX 16,4. Skor 70.";
    expect(unknownNumbers(ok, payload)).toEqual([]);
    expect(unknownNumbers("Beta 1,45 olabilir, kayıp 2.500 $", payload)).toEqual(["1,45", "2.500"]);
  });

  it("küçük sayımları ve tarih parçalarını serbest bırakır", () => {
    expect(unknownNumbers("3 hisse zayıf, 2 bölüm. Veri 04.12.2026 günü. 52 haftalık zirve, SMA200.", payload)).toEqual([]);
    expect(payloadNumbers({ a: "x 2026-12-04" })).toContain(2026);
  });

  it("iç içe yanıtın tüm metinlerini toplar", () => {
    expect(textsOf({ headline: "a", sections: [{ body: "b" }], followUps: [{ q: "c", then: "d" }] })).toBe("a\nb\nc\nd");
  });
});

describe("Kota ve harcama", () => {
  it("varsayılan sınırsız; sınır konursa dolunca durdurur, kaldırılabilir", () => {
    const db = fresh();
    expect(limitFor(db, "analysis")).toBeNull();
    setLimit(db, "analysis", 2);
    recordUsage(db, "analysis", "claude-sonnet-5-5", { input_tokens: 1000, output_tokens: 500 });
    recordUsage(db, "analysis", "claude-sonnet-5-5", { input_tokens: 1000, output_tokens: 500 });
    expect(usedToday(db, "analysis")).toBe(2);
    expect(() => checkQuota(db, "analysis")).toThrow(AiError);
    setLimit(db, "analysis", 3);
    expect(() => checkQuota(db, "analysis")).not.toThrow();
    // yeniden deneme sayacı artırmaz, harcamayı ekler
    recordUsage(db, "analysis", "claude-sonnet-5-5", { input_tokens: 1000, output_tokens: 500 }, 0);
    expect(usedToday(db, "analysis")).toBe(2);
    setLimit(db, "analysis", 2);
    setLimit(db, "analysis", null);
    expect(() => checkQuota(db, "analysis")).not.toThrow();
  });

  it("aylık harcamayı model fiyatıyla toplar", () => {
    const db = fresh();
    recordUsage(db, "ask", "claude-sonnet-5-5", { input_tokens: 1_000_000, output_tokens: 100_000 });
    recordUsage(db, "vision", "claude-opus-5-5", { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 1_000_000 });
    const m = monthSpend(db);
    expect(costOf("claude-sonnet-5-5", 1_000_000, 100_000)).toBeCloseTo(3);
    expect(m.total).toBeCloseTo(3 + 0.4);
    expect(m.byFeature.get("ask")).toEqual({ count: 1, cost: expect.closeTo(3) });
  });
});
