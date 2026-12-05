import { desc, eq } from "drizzle-orm";
import type { DB } from "./db/client";
import { priceBars } from "./db/schema";
import type { Currency, Scope } from "./engine";
import { getPortfolio } from "./portfolio";
import { riskFromHoldings, type Level, type Risk } from "./risk";
import { evaluateRules, getRules, type Violation } from "./rules";

/** Karar Simülatörü (§9.6): hiçbir şey kaydedilmez. */
export interface Leg {
  side: "BUY" | "SELL";
  ticker: string;
  /** Adet, tutar ($) ya da tamamı (yalnız satış) */
  mode: "qty" | "amount" | "all";
  value?: number;
}

export interface LegResult {
  side: "BUY" | "SELL";
  ticker: string;
  qty: number;
  amount: number;
  price: number;
  /** Satışta ortalama maliyetle tahmini gerçekleşen K/Z */
  realized: number | null;
  realizedPct: number | null;
}

type Metrics = Omit<Risk, "portfolio">;

export interface Simulation {
  legs: LegResult[];
  errors: string[];
  before: Metrics;
  after: Metrics;
  cashBefore: number;
  cashAfter: number;
  verdict: "red" | "yellow" | "green";
  verdictText: string;
  rulesBefore: Violation[];
  rulesAfter: Violation[];
}

const RANK: Record<Level, number> = { green: 0, yellow: 1, red: 2 };

function lastClose(db: DB, ticker: string): number | null {
  const r = db.select({ c: priceBars.close }).from(priceBars).where(eq(priceBars.ticker, ticker)).orderBy(desc(priceBars.date)).limit(1).get();
  return r ? Number(r.c) : null;
}

export async function simulate(db: DB, scope: Scope, currency: Currency, legs: Leg[]): Promise<Simulation> {
  const p = await getPortfolio(db, scope, currency);
  const hold = new Map(
    p.positions.filter((x) => x.qty.gt("0.000001")).map((x) => [x.ticker, { qty: x.qty.toNumber(), price: x.price?.toNumber() ?? lastClose(db, x.ticker), avg: x.avgCost.toNumber() }]),
  );
  const before = riskFromHoldings(
    db,
    [...hold].map(([ticker, h]) => ({ ticker, value: h.qty * (h.price ?? 0), price: h.price })),
    p.cashUsd.toNumber(),
  );
  let cash = p.cashUsd.toNumber();
  const errors: string[] = [];
  const out: LegResult[] = [];

  for (const l of legs) {
    const ticker = l.ticker.trim().toUpperCase();
    if (!ticker) continue;
    const h = hold.get(ticker);
    const price = h?.price ?? lastClose(db, ticker);
    if (!price) {
      errors.push(`${ticker}: fiyat yok (önce fiyat eşitlemesi gerekir)`);
      continue;
    }
    let qty = l.mode === "qty" ? (l.value ?? 0) : l.mode === "amount" ? (l.value ?? 0) / price : (h?.qty ?? 0);
    if (l.side === "SELL") {
      if (!h) {
        errors.push(`${ticker}: portföyde yok, satılamaz`);
        continue;
      }
      if (qty > h.qty + 1e-9) {
        errors.push(`${ticker}: elde ${h.qty.toLocaleString("tr-TR")} adet var, fazlası satılamaz; tamamı alındı`);
        qty = h.qty;
      }
    } else if (l.mode === "all") {
      errors.push(`${ticker}: "Tamamı" yalnız satışta`);
      continue;
    }
    if (!(qty > 0)) continue;
    const amount = qty * price;
    if (l.side === "SELL") {
      h!.qty -= qty;
      cash += amount;
      out.push({ side: "SELL", ticker, qty, amount, price, realized: (price - h!.avg) * qty, realizedPct: h!.avg > 0 ? price / h!.avg - 1 : null });
    } else {
      const cur = hold.get(ticker) ?? { qty: 0, price, avg: price };
      cur.avg = (cur.avg * cur.qty + amount) / (cur.qty + qty);
      cur.qty += qty;
      hold.set(ticker, cur);
      cash -= amount;
      out.push({ side: "BUY", ticker, qty, amount, price, realized: null, realizedPct: null });
    }
  }
  if (cash < -0.5) errors.push(`Nakit yetmiyor: alım için ${Math.round(-cash).toLocaleString("tr-TR")} $ ek para gerekir (simülasyon yine de hesaplandı)`);

  const after = riskFromHoldings(
    db,
    [...hold].map(([ticker, h]) => ({ ticker, value: h.qty * (h.price ?? 0), price: h.price })),
    Math.max(0, cash),
  );

  // Sonuç satırı (§9.6, [VARSAYIM]): bir bant kötüleşir ya da beta ≥ 0,10 artarsa kırmızı; en az biri iyileşip hiçbiri kötüleşmezse yeşil
  const bands = (m: Metrics) => [m.maxPosition?.level, m.maxSector?.level, m.beta?.level].map((x) => (x ? RANK[x] : 0));
  const b0 = bands(before);
  const b1 = bands(after);
  const worse = b1.some((x, i) => x > b0[i]);
  const better = b1.some((x, i) => x < b0[i]);
  const betaUp = before.beta && after.beta ? after.beta.value - before.beta.value : 0;
  const verdict = worse || betaUp >= 0.1 ? "red" : better ? "green" : "yellow";
  const verdictText =
    verdict === "red"
      ? betaUp >= 0.1
        ? "Portföyün karakteri ölçülebilir biçimde değişir: piyasa hassasiyeti belirgin artıyor."
        : "Bir risk bandı kötüleşiyor."
      : verdict === "green"
        ? "En az bir risk bandı iyileşiyor, hiçbiri kötüleşmiyor."
        : "Risk bantlarında belirgin değişiklik yok.";

  const set = getRules(db, scope);
  const asRisk = (m: Metrics, positions: typeof p.positions): Risk => ({ ...m, portfolio: { ...p, positions } });
  const rulesBefore = evaluateRules(set, asRisk(before, p.positions), null);
  // Zarar/kâr kuralları pozisyon maliyetine bakar; satılan pozisyon "sonra"da yer almaz
  const remaining = p.positions.filter((x) => (hold.get(x.ticker)?.qty ?? 0) > 1e-9);
  const rulesAfter = evaluateRules(set, asRisk(after, remaining), null);

  return { legs: out, errors, before, after, cashBefore: p.cashUsd.toNumber(), cashAfter: Math.max(0, cash), verdict, verdictText, rulesBefore, rulesAfter };
}
