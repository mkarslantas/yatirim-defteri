import { and, desc, eq, gte, inArray } from "drizzle-orm";
import { HEALTH_BANDS } from "../config/health";
import type { DB } from "./db/client";
import { instruments, priceBars, sectorOverrides } from "./db/schema";
import { SYMBOLS } from "./data/provider";
import {
  addDays,
  annualVol,
  concentration,
  dailyReturns,
  effectiveN,
  fromHigh,
  hardDayScenario,
  healthScore,
  regressionBeta,
  typicalDayStress,
  weightedReturns,
} from "./engine";
import { getPortfolio, type Portfolio } from "./portfolio";
import type { Currency, Scope } from "./engine";

/** Beta penceresi (§4.7): son 120 işlem günü, ^NDX'e göre. */
export const BETA_DAYS = 120;
/** Oynaklık penceresi: son 60 işlem günü. */
export const VOL_DAYS = 60;

export type Level = "green" | "yellow" | "red";

export interface RiskPosition {
  ticker: string;
  sector: string;
  value: number;
  weight: number;
  /** Hisse tarafındaki ağırlık (nakit hariç) */
  equityWeight: number;
  beta: number | null;
  vol: number | null;
  high52: number | null;
  fromHigh: number | null;
  recover: number | null;
}

export interface Risk {
  portfolio: Portfolio;
  totalUsd: number;
  equityUsd: number;
  cashShare: number;
  positions: RiskPosition[];
  sectors: { sector: string; value: number; share: number }[];
  maxPosition: { ticker: string; share: number; level: Level } | null;
  maxSector: { sector: string; share: number; level: Level } | null;
  top3: number;
  count: number;
  effN: number;
  beta: { value: number; r2: number; days: number; level: Level } | null;
  vol: number | null;
  vix: { value: number; date: string } | null;
  /** Tipik bir günde ± dolar oynama (VIX ve beta ile) */
  typicalDay: number | null;
  /** Piyasa −%2 olursa tahmini kayıp */
  hardDay: number | null;
  health: { score: number; parts: { position: number; sector: number; beta: number } } | null;
  /** Hesaplamaya giren son fiyat günü */
  asOf: string | null;
}

const level = (v: number, b: { green: number; red: number }): Level => (v <= b.green ? "green" : v <= b.red ? "yellow" : "red");

/** Bir sembolün son ~1,1 yıllık kapanışları (temettü düzeltmeli varsa o), eskiden yeniye. */
function bars(db: DB, tickers: string[], since: string) {
  const rows = tickers.length
    ? db
        .select({ t: priceBars.ticker, d: priceBars.date, c: priceBars.close, a: priceBars.adjClose, h: priceBars.high })
        .from(priceBars)
        .where(and(inArray(priceBars.ticker, tickers), gte(priceBars.date, since)))
        .orderBy(priceBars.date)
        .all()
    : [];
  const m = new Map<string, { date: string; close: number; adj: number; high: number }[]>();
  for (const r of rows) {
    const close = Number(r.c);
    const list = m.get(r.t) ?? [];
    list.push({ date: r.d, close, adj: r.a != null ? Number(r.a) : close, high: r.h != null ? Number(r.h) : close });
    m.set(r.t, list);
  }
  return m;
}

/** Günlük getiriler, gün → getiri (getiri o günün kapanışına göre). */
function returnsByDate(list: { date: string; adj: number }[]) {
  const r = dailyReturns(list.map((x) => x.adj));
  return new Map(r.map((v, i) => [list[i + 1].date, v]));
}

/** Risk sayfası (§4.7–4.8): yoğunluk, beta, oynaklık, stres, zirveden uzaklık, sağlık skoru. */
export async function getRisk(db: DB, scope: Scope, currency: Currency, portfolio?: Portfolio): Promise<Risk> {
  const p = portfolio ?? (await getPortfolio(db, scope, currency));
  const held = p.positions.filter((x) => x.value.gt(0)).map((x) => ({ ticker: x.ticker, value: x.value.toNumber(), price: x.price?.toNumber() ?? null }));
  return { portfolio: p, ...riskFromHoldings(db, held, p.cashUsd.toNumber()) };
}

export interface Holding {
  ticker: string;
  value: number;
  price: number | null;
}

/** Verilen pozisyon değerleri ve nakitten risk ölçüleri (simülatör aynı hesabı "sonra" hâli için kullanır). */
export function riskFromHoldings(db: DB, holdings: Holding[], cash: number): Omit<Risk, "portfolio"> {
  const held = holdings.filter((x) => x.value > 0).sort((a, b) => b.value - a.value);
  const equityUsd = held.reduce((a, x) => a + x.value, 0);
  const totalUsd = equityUsd + cash;
  const tickers = held.map((x) => x.ticker);

  const last = db.select({ d: priceBars.date }).from(priceBars).where(eq(priceBars.ticker, SYMBOLS.ndx)).orderBy(desc(priceBars.date)).limit(1).get()?.d ?? null;
  const since = addDays(last ?? new Date().toISOString().slice(0, 10), -380);
  const series = bars(db, [...tickers, SYMBOLS.ndx, SYMBOLS.vix], since);

  const meta = new Map(db.select().from(instruments).all().map((i) => [i.ticker, i]));
  const overrides = new Map(db.select().from(sectorOverrides).all().map((o) => [o.ticker, o.sector]));
  const sectorOf = (t: string) => overrides.get(t) ?? meta.get(t)?.sector ?? "Bilinmiyor";

  const ndx = series.get(SYMBOLS.ndx) ?? [];
  const ndxRet = returnsByDate(ndx);
  const betaDates = ndx.slice(-BETA_DAYS).map((b) => b.date);
  const volDates = ndx.slice(-VOL_DAYS).map((b) => b.date);

  const positions: RiskPosition[] = held.map((x) => {
    const list = series.get(x.ticker) ?? [];
    const ret = returnsByDate(list);
    const pairs = betaDates.filter((d) => ret.has(d) && ndxRet.has(d));
    const b = regressionBeta(
      pairs.map((d) => ret.get(d)!),
      pairs.map((d) => ndxRet.get(d)!),
    );
    const vols = volDates.filter((d) => ret.has(d)).map((d) => ret.get(d)!);
    const lastDate = list.at(-1)?.date;
    const yearAgo = lastDate ? addDays(lastDate, -365) : "";
    const price = x.price ?? list.at(-1)?.close ?? 0;
    const h = list.length ? fromHigh(price, list.filter((r) => r.date > yearAgo).map((r) => r.high)) : null;
    return {
      ticker: x.ticker,
      sector: sectorOf(x.ticker),
      value: x.value,
      weight: totalUsd > 0 ? x.value / totalUsd : 0,
      equityWeight: equityUsd > 0 ? x.value / equityUsd : 0,
      beta: b?.beta ?? null,
      vol: annualVol(vols),
      high52: h?.high ?? null,
      fromHigh: h?.d ?? null,
      recover: h?.recover ?? null,
    };
  });

  // Sektörler (toplam değer içindeki pay, nakit dahil payda)
  const secMap = new Map<string, number>();
  for (const x of positions) secMap.set(x.sector, (secMap.get(x.sector) ?? 0) + x.value);
  const sectors = [...secMap].map(([sector, value]) => ({ sector, value, share: totalUsd > 0 ? value / totalUsd : 0 })).sort((a, b) => b.value - a.value);

  const conc = concentration(
    positions.map((x) => x.value),
    totalUsd,
  );
  const top = positions.slice().sort((a, b) => b.value - a.value)[0];
  // ETF tek sektör sayılmaz: sektör yoğunluğunda "ETF" ve "Bilinmiyor" dışarıda
  const realSec = sectors.filter((s) => s.sector !== "ETF" && s.sector !== "Bilinmiyor");

  // Portföy betası: sabit (bugünkü) hisse ağırlıklarıyla geriye doğru kurulan getiri (§4.7)
  const pr = weightedReturns(
    betaDates,
    positions.map((x) => ({ weight: x.equityWeight, returns: returnsByDate(series.get(x.ticker) ?? []) })),
  );
  const bd = betaDates.filter((d) => pr.has(d) && ndxRet.has(d));
  const pb = regressionBeta(
    bd.map((d) => pr.get(d)!),
    bd.map((d) => ndxRet.get(d)!),
  );
  const pv = annualVol(volDates.filter((d) => pr.has(d)).map((d) => pr.get(d)!));

  const vixBar = series.get(SYMBOLS.vix)?.at(-1);
  const vix = vixBar ? { value: vixBar.close, date: vixBar.date } : null;
  const beta = pb ? { value: pb.beta, r2: pb.r2, days: bd.length, level: level(pb.beta, HEALTH_BANDS.beta) } : null;
  const maxSector = realSec[0] ? { sector: realSec[0].sector, share: realSec[0].share, level: level(realSec[0].share, HEALTH_BANDS.sector) } : null;
  const maxPosition = top ? { ticker: top.ticker, share: conc.max.toNumber(), level: level(conc.max.toNumber(), HEALTH_BANDS.position) } : null;

  return {
    totalUsd,
    equityUsd,
    cashShare: totalUsd > 0 ? cash / totalUsd : 0,
    positions,
    sectors,
    maxPosition,
    maxSector,
    top3: conc.top3.toNumber(),
    count: positions.length,
    effN: effectiveN(positions.map((x) => x.value)).toNumber(),
    beta,
    vol: pv,
    vix,
    typicalDay: beta && vix ? typicalDayStress(equityUsd, vix.value, beta.value).toNumber() : null,
    hardDay: beta ? hardDayScenario(equityUsd, beta.value).toNumber() : null,
    health:
      maxPosition && beta
        ? healthScore({ maxPositionShare: maxPosition.share, maxSectorShare: maxSector?.share ?? 0, beta: beta.value })
        : null,
    asOf: last,
  };
}
