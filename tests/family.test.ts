import { describe, expect, it } from "vitest";
import {
  ShareError,
  aggregate,
  combinedHoldings,
  concentration,
  depositCycles,
  effectiveN,
  gramGoldTry,
  goldUnitTry,
  hardDayScenario,
  healthScore,
  periodReturn,
  pctFromProfit,
  renewDeposit,
  scopeFlow,
  toDisplay,
  typicalDayStress,
  validateShares,
  weightOf,
  valueDeposit,
  type ShareInput,
} from "@/lib/engine";

const shares: ShareInput[] = [
  { accountId: "ben-tl", ownerId: "ben", shareBp: 10_000, effectiveFrom: "2026-01-01" },
  { accountId: "ben-us", ownerId: "ben", shareBp: 10_000, effectiveFrom: "2026-01-01" },
  { accountId: "es-us", ownerId: "es", shareBp: 10_000, effectiveFrom: "2026-01-01" },
  { accountId: "ortak", ownerId: "ben", shareBp: 5_000, effectiveFrom: "2026-01-01" },
  { accountId: "ortak", ownerId: "es", shareBp: 5_000, effectiveFrom: "2026-01-01" },
];
const BEN = { kind: "owner", ownerId: "ben" } as const;
const ES = { kind: "owner", ownerId: "es" } as const;
const FAM = { kind: "family" } as const;
const D0 = "2026-06-01";

describe("§12 çoklu sahip ve çoklu varlık", () => {
  it("mevduat: 100.000 TL, %40, 32 gün, stopaj 0,15", () => {
    const v = valueDeposit(
      { principal: 100_000, rateAnnual: "0.40", withholdingRate: "0.15", startDate: "2026-01-01", maturityDate: "2026-02-02" },
      "2026-02-02",
    );
    expect(v.days).toBe(32);
    expect(v.grossInterest.toDecimalPlaces(2).toNumber()).toBe(3506.85);
    expect(v.netInterest.toDecimalPlaces(2).toNumber()).toBe(2980.82);
  });

  it("günlük kazandıran hesap: 1 günlük vade her gün yenilenir, faiz bileşik işler", () => {
    const d = { principal: 100_000, rateAnnual: "0.40", withholdingRate: "0.15", startDate: "2026-01-01", maturityDate: "2026-01-02", autoRenew: true };
    const cycles = depositCycles(d, "2026-01-31");
    expect(cycles.length).toBe(31);
    const cur = cycles[cycles.length - 1];
    // 30 gün bileşik: 100.000 × (1 + 0,40 × 0,85 / 365)^30
    const expected = 100_000 * Math.pow(1 + (0.4 * 0.85) / 365, 30);
    expect(valueDeposit(cur, "2026-01-31").value.toNumber()).toBeCloseTo(expected, 4);
    expect(cur.startDate).toBe("2026-01-31");
  });

  it("mevduat tahakkuku vadeden sonra durur; yenilemede net tutar yeni anapara", () => {
    const d = { principal: 100_000, rateAnnual: "0.40", withholdingRate: "0.15", startDate: "2026-01-01", maturityDate: "2026-02-02" };
    expect(valueDeposit(d, "2026-03-01").days).toBe(32);
    const r = renewDeposit(d);
    expect(r.startDate).toBe("2026-02-02");
    expect(r.maturityDate).toBe("2026-03-06");
    expect(Number(r.principal.toString())).toBeCloseTo(102_980.82, 2);
  });

  it("gram altın: ons 4.000 $, USDTRY 42 → 5.401,32 TL", () => {
    expect(gramGoldTry(4000, 42).toDecimalPlaces(2).toNumber()).toBe(5401.32);
  });

  it("makas düzeltmesi ve çeyrek altın", () => {
    expect(gramGoldTry(4000, 42, "0.01").toDecimalPlaces(2).toNumber()).toBe(5347.31);
    expect(goldUnitTry("XAU_CEYREK", "5401.32").toDecimalPlaces(2).toNumber()).toBe(8678.3);
  });

  it("995 külçe/gram: 444 g + 2 ata beşli + 2 yarım + 1 çeyrek ≈ 515,96 g has", () => {
    const fine = goldUnitTry("XAU_995_GRAM", 1).times(444)
      .plus(goldUnitTry("XAU_ATA_BESLI", 1).times(2))
      .plus(goldUnitTry("XAU_YARIM", 1).times(2))
      .plus(goldUnitTry("XAU_CEYREK", 1));
    expect(fine.toDecimalPlaces(1).toNumber()).toBe(516);
    expect(goldUnitTry("XAU_995_GRAM", 1000).toNumber()).toBe(995);
  });

  it("ortak hesap %50/%50, değer 1.000 → Ben 500 · Eşim 500 · Aile 1.000", () => {
    const acc = [{ accountId: "ortak", amount: 1000 }];
    expect(aggregate(BEN, D0, acc, shares).toNumber()).toBe(500);
    expect(aggregate(ES, D0, acc, shares).toNumber()).toBe(500);
    expect(aggregate(FAM, D0, acc, shares).toNumber()).toBe(1000);
  });

  it("pay kaydından önceki günlerde ilk pay dağılımı geçerli (açılışı geriye alınan hesap)", () => {
    const s: ShareInput[] = [
      { accountId: "bes", ownerId: "ben", shareBp: 10_000, effectiveFrom: "2026-12-05" },
      { accountId: "altin", ownerId: "ben", shareBp: 5_000, effectiveFrom: "2026-12-05" },
      { accountId: "altin", ownerId: "es", shareBp: 5_000, effectiveFrom: "2026-12-05" },
    ];
    expect(weightOf({ kind: "owner", ownerId: "ben" }, "bes", "2022-04-18", s).toString()).toBe("1");
    expect(weightOf({ kind: "owner", ownerId: "es" }, "bes", "2022-04-18", s).toString()).toBe("0");
    expect(weightOf({ kind: "owner", ownerId: "es" }, "altin", "2024-01-01", s).toString()).toBe("0.5");
    expect(weightOf({ kind: "owner", ownerId: "ben" }, "yok", "2024-01-01", s).toString()).toBe("0");
  });

  it("aile NVDA payı %53,3 (kişi bazında %60 ve %40)", () => {
    const holdings = [
      { accountId: "ben-us", ticker: "NVDA", value: 60_000 },
      { accountId: "ben-us", ticker: "OTHER", value: 40_000 },
      { accountId: "es-us", ticker: "NVDA", value: 20_000 },
      { accountId: "es-us", ticker: "OTHER2", value: 30_000 },
    ];
    const share = (scope: typeof FAM | typeof BEN | typeof ES) => {
      const m = combinedHoldings(scope, D0, holdings, shares);
      const total = [...m.values()].reduce((a, b) => a.plus(b));
      return m.get("NVDA")!.div(total).times(100).toDecimalPlaces(1).toNumber();
    };
    expect(share(FAM)).toBe(53.3);
    expect(share(BEN)).toBe(60);
    expect(share(ES)).toBe(40);
  });

  it("Ben'in TL hesabından Eşim'in aracı kurumuna 10.000 TL transfer", () => {
    const legs = [
      { accountId: "ben-tl", amount: -10_000 },
      { accountId: "es-us", amount: 10_000 },
    ];
    expect(scopeFlow(FAM, D0, legs, shares).toNumber()).toBe(0);
    expect(scopeFlow(BEN, D0, legs, shares).toNumber()).toBe(-10_000);
    expect(scopeFlow(ES, D0, legs, shares).toNumber()).toBe(10_000);
  });

  it("aynı sahibin kendi hesapları arası transfer dış akış değildir", () => {
    const legs = [
      { accountId: "ben-tl", amount: -5_000 },
      { accountId: "ben-us", amount: 5_000 },
    ];
    expect(scopeFlow(BEN, D0, legs, shares).toNumber()).toBe(0);
  });

  it("USD gösterimde TL mevduat her günün kendi kuruyla çevrilir", () => {
    const fx = [
      { date: "2026-01-02", rate: 40 },
      { date: "2026-02-02", rate: 42 },
    ];
    const start = toDisplay(100_000, "TRY", "USD", "2026-01-03", fx); // hafta sonu → son kur 40
    const end = toDisplay(102_980.82, "TRY", "USD", "2026-02-02", fx);
    expect(start.toNumber()).toBe(2500);
    expect(end.toDecimalPlaces(2).toNumber()).toBe(2451.92);
    // TL'de +%2,98 getiri, USD'de kur değişimi yüzünden eksi
    expect(end.lt(start)).toBe(true);
  });

  it("payların toplamı %100 değilse kayıt reddedilir", () => {
    expect(() =>
      validateShares([
        { accountId: "x", ownerId: "ben", shareBp: 5000, effectiveFrom: "2026-01-01" },
        { accountId: "x", ownerId: "es", shareBp: 4000, effectiveFrom: "2026-01-01" },
      ]),
    ).toThrow(ShareError);
    expect(() => validateShares(shares)).not.toThrow();
  });

  it("pay değişikliği geçmişi yeniden yazmaz (geçerlilik tarihi)", () => {
    const s: ShareInput[] = [
      { accountId: "x", ownerId: "ben", shareBp: 10_000, effectiveFrom: "2026-01-01" },
      { accountId: "x", ownerId: "ben", shareBp: 5_000, effectiveFrom: "2026-07-01" },
      { accountId: "x", ownerId: "es", shareBp: 5_000, effectiveFrom: "2026-07-01" },
    ];
    const acc = [{ accountId: "x", amount: 1000 }];
    expect(aggregate(BEN, "2026-06-30", acc, s).toNumber()).toBe(1000);
    expect(aggregate(BEN, "2026-07-01", acc, s).toNumber()).toBe(500);
    expect(aggregate(ES, "2026-06-30", acc, s).toNumber()).toBe(0);
  });
});

describe("§12 formül testleri (sabit girdi)", () => {
  it("dönem yüzdesi: V₀=220.786, açılış=9.696, kâr=−47.975 → −%20,82", () => {
    expect(pctFromProfit(-47_975, 220_786, 0, 9_696).times(100).toDecimalPlaces(2).toNumber()).toBe(-20.82);
    // açılış eklenmeden −%21,73 çıkardı
    expect(pctFromProfit(-47_975, 220_786, 0, 0).times(100).toDecimalPlaces(2).toNumber()).toBe(-21.73);
  });

  it("dönem formülü: kâr = V_son − V_baş − akış − açılış", () => {
    const r = periodReturn({ vStart: 220_786, vEnd: 220_786 + 9_696 - 47_975, netFlow: 0, openingAdded: 9_696 });
    expect(r.profit.toNumber()).toBe(-47_975);
    expect(r.pct.times(100).toDecimalPlaces(2).toNumber()).toBe(-20.82);
  });

  it("sağlık skoru: NVDA %40,4, Tech %53,7, β 1,55 → 40", () => {
    expect(healthScore({ maxPositionShare: 0.404, maxSectorShare: 0.537, beta: 1.55 }).score).toBe(40);
    expect(healthScore({ maxPositionShare: 0.05, maxSectorShare: 0.2, beta: 1 }).score).toBe(100);
  });

  it("tipik gün stresi: V=234.261, VIX=16,1, β=1,55 → ≈ ±3.680 $", () => {
    const s = typicalDayStress(234_261, 16.1, 1.55).toNumber();
    expect(Math.abs(s - 3680)).toBeLessThan(5);
  });

  it("sert gün senaryosu = V × 0,02 × β", () => {
    expect(hardDayScenario(100_000, 1.5).toNumber()).toBe(3000);
  });

  it("effN ve yoğunlaşma", () => {
    expect(effectiveN([25, 25, 25, 25]).toNumber()).toBe(4);
    const c = concentration([50, 30, 10, 10], 100);
    expect(c.max.toNumber()).toBe(0.5);
    expect(c.top3.toNumber()).toBe(0.9);
  });
});
