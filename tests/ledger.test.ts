import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  D,
  OversellError,
  cashBalance,
  cashTimeline,
  closedPositions,
  replayLedger,
  totalRealized,
  type TxInput,
} from "@/lib/engine";
import { parseTransactionsCsv } from "@/lib/seed/parse";

const ACC = "mustafa-us-broker";
const csv = readFileSync(path.join(__dirname, "..", "seed", "transactions.csv"), "utf8");
const seed = parseTransactionsCsv(csv, ACC);
const ledger = replayLedger(seed);

const sale = (date: string, ticker: string, qty: string) => {
  const r = ledger.realizations.find((x) => x.date === date && x.ticker === ticker && x.qty.eq(qty));
  if (!r) throw new Error(`satış yok: ${date} ${ticker} ${qty}`);
  return r.pnl.toNumber();
};

describe("§12 defter testleri (seed)", () => {
  it("40 satır sırasıyla okunur", () => {
    expect(seed).toHaveLength(40);
    expect(seed.map((t) => t.seq)).toEqual(seed.map((_, i) => i + 1));
  });

  it.each([
    ["2026-11-04", "TSLA", "10", 407.0],
    ["2026-11-04", "TSLA", "23.484117333", 963.79],
    ["2026-10-23", "CEG", "10.054770486", -232.77],
    ["2026-10-05", "EOSE", "227.914486279", -38.75],
    ["2026-10-23", "EOSE", "1000", -1560.0],
    ["2026-09-25", "ORCL", "20", -492.6],
    ["2026-09-01", "AMD", "65.497897214", -434.91],
    ["2026-09-02", "AMD", "71.858604706", -400.97],
  ])("%s %s satış %s → %d $", (date, ticker, qty, expected) => {
    expect(sale(date, ticker, qty)).toBeCloseTo(expected, 2);
  });

  it("toplam gerçekleşen K/Z −1.789,21 $ (satış başına kuruşa yuvarlanmış)", () => {
    expect(totalRealized(ledger).toNumber()).toBeCloseTo(-1789.21, 2);
  });

  it("yuvarlamasız toplam −1.789,20 $ (kaynağın gösterdiği), fark ±0,02 içinde", () => {
    const raw = ledger.realizations.reduce(
      (a, r) => a.plus(r.matches.reduce((b, m) => b.plus(r.price.minus(m.lotPrice).times(m.qty)), D(0))),
      D(0),
    );
    expect(raw.toDecimalPlaces(2).toNumber()).toBeCloseTo(-1789.2, 2);
  });

  it("kapananlar: 5 hisse", () => {
    const closed = Object.fromEntries(
      closedPositions(ledger).map((c) => [c.ticker, { pnl: c.pnl.toNumber(), pct: c.pct.times(100).toNumber() }]),
    );
    expect(Object.keys(closed).sort()).toEqual(["AMD", "CEG", "EOSE", "ORCL", "TSLA"]);
    expect(closed.TSLA.pnl).toBeCloseTo(1370.79, 2);
    expect(closed.TSLA.pct).toBeCloseTo(11.74, 2);
    expect(closed.CEG.pnl).toBeCloseTo(-232.77, 2);
    expect(closed.EOSE.pnl).toBeCloseTo(-1598.75, 2);
    expect(closed.EOSE.pct).toBeCloseTo(-39.94, 2);
    expect(closed.ORCL.pnl).toBeCloseTo(-492.6, 2);
    expect(closed.AMD.pnl).toBeCloseTo(-835.88, 2);
  });

  it("14 açık pozisyon", () => {
    const tickers = [...ledger.positions.values()].map((p) => p.ticker).sort();
    expect(tickers).toEqual(
      ["NVDA", "SMH", "MU", "AMZN", "SPCX", "BE", "TEM", "META", "RKLB", "GOOGL", "PLTR", "CLS", "NASA", "NBIS"].sort(),
    );
  });
});

describe("§3/§4.2 seed nakdi", () => {
  it("ADJUST öncesi nakit +20,20 $, hiç para yatırma olmadan", () => {
    expect(cashBalance(ACC, seed, []).toDecimalPlaces(2).toNumber()).toBe(20.2);
  });

  it("aynı gün sıra korunursa nakit hiç eksiye düşmez", () => {
    const min = cashTimeline(ACC, seed, []).reduce((m, p) => (p.balance.lt(m) ? p.balance : m), D(Infinity));
    expect(min.gte(0)).toBe(true);
  });

  it("aynı gün BUY, SELL'den önce sıralanırsa nakit eksiye düşer (sıra önemli)", () => {
    const reordered = seed.map((t) => ({ ...t, seq: t.type === "BUY" ? 0 : t.seq }));
    const min = cashTimeline(ACC, reordered, []).reduce((m, p) => (p.balance.lt(m) ? p.balance : m), D(Infinity));
    expect(min.lt(0)).toBe(true);
  });

  it("ADJUST −0,20 ile nakit tam 20,00 $", () => {
    const bal = cashBalance(ACC, seed, [
      { accountId: ACC, date: "2026-11-23", type: "ADJUST", amount: "-0.20", currency: "USD" },
    ]);
    expect(bal.toDecimalPlaces(2).toNumber()).toBe(20);
  });
});

describe("FIFO kuralları", () => {
  const base = { accountId: "a", pocketId: "P1", ticker: "X", fee: 0 } as const;
  it("kısmi lot tüketimi ve ortalama maliyet", () => {
    const r = replayLedger([
      { ...base, date: "2026-01-01", seq: 1, type: "BUY", qty: 10, price: 100 },
      { ...base, date: "2026-01-02", seq: 1, type: "BUY", qty: 10, price: 200 },
      { ...base, date: "2026-01-03", seq: 1, type: "SELL", qty: 15, price: 300 },
    ]);
    expect(r.realizations[0].pnl.toNumber()).toBe(10 * 200 + 5 * 100);
    const p = [...r.positions.values()][0];
    expect(p.qty.toNumber()).toBe(5);
    expect(p.avgCost.toNumber()).toBe(200);
  });

  it("fazla satış reddedilir", () => {
    expect(() =>
      replayLedger([
        { ...base, date: "2026-01-01", seq: 1, type: "BUY", qty: 1, price: 100 },
        { ...base, date: "2026-01-02", seq: 1, type: "SELL", qty: 2, price: 100 },
      ]),
    ).toThrow(OversellError);
  });

  it("OPEN nakde dokunmaz", () => {
    const txs: TxInput[] = [{ ...base, date: "2026-01-01", seq: 1, type: "OPEN", qty: 5, price: 100 }];
    expect(cashBalance("a", txs, []).toNumber()).toBe(0);
  });

  it("iki sahibin (ayrı hesapların) lotları karışmaz", () => {
    const r = replayLedger([
      { ...base, accountId: "ben", date: "2026-01-01", seq: 1, type: "BUY", qty: 1, price: 100 },
      { ...base, accountId: "es", date: "2026-01-02", seq: 1, type: "BUY", qty: 1, price: 50 },
      { ...base, accountId: "es", date: "2026-01-03", seq: 1, type: "SELL", qty: 1, price: 80 },
      { ...base, accountId: "ben", date: "2026-01-03", seq: 2, type: "SELL", qty: 1, price: 80 },
    ]);
    const by = Object.fromEntries(r.realizations.map((x) => [x.accountId, x.pnl.toNumber()]));
    expect(by).toEqual({ es: 30, ben: -20 });
  });

  it("satış ücreti K/Z'den düşer, alış ücreti maliyete eklenir", () => {
    const r = replayLedger([
      { ...base, date: "2026-01-01", seq: 1, type: "BUY", qty: 10, price: 10, fee: 1 },
      { ...base, date: "2026-01-02", seq: 1, type: "SELL", qty: 10, price: 11, fee: 1 },
    ]);
    expect(r.realizations[0].pnl.toNumber()).toBe(8);
  });

  it("ekleme sırasından bağımsız: tarih+seq ile aynı sonuç", () => {
    const shuffled = [...seed].reverse();
    expect(totalRealized(replayLedger(shuffled)).toString()).toBe(totalRealized(ledger).toString());
  });
});
