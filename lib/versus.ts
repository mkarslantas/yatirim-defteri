/**
 * "ETF'e karşı" (hesap: lib/engine/versus.ts): ABD hisse hesaplarındaki gerçek alım satımlar, aynı günlerde alınan
 * Nasdaq 100 ETF'iyle karşılaştırılır. Üç parça: kişi karnesi (kâr ve en büyük erime), hisse karnesi ve
 * yoğunlaşma (tek hissenin payı, %30 düşerse kayıp). Tutarlar dolar; fiyatlar son tamamlanmış günün kapanışı.
 *
 * "Ya öyle olsaydı?" bütün birikimi (altın, mevduat dahil) ve hesaba giren parayı izler; burası yalnız hisse seçimini ölçer.
 */
import { HEALTH_BANDS } from "../config/health";
import { SHOCK, VERSUS_FLAT } from "../config/versus";
import { SYMBOLS } from "./data/provider";
import type { DB } from "./db/client";
import { loadLedger } from "./db/ledger";
import { memo } from "./db/memo";
import { DbPriceBook } from "./db/pricebook";
import { accounts, instruments } from "./db/schema";
import { addDays, cashBalance, sortLedger, tradingDays, versusSeries, weightOf, worstErosion, type Scope, type VersusTrade } from "./engine";
import { listOwners } from "./portfolio";
import { scopeKey } from "./prefs";
import { lastDueTradingDay } from "./snapshots";

export type Verdict = "deger" | "yuk" | "basabas";

export interface VersusStock {
  ticker: string;
  held: boolean;
  invested: number;
  real: number;
  etf: number;
  /** gerçek − ETF: artı ise hisse ETF'i geçti */
  diff: number;
  verdict: Verdict;
}

export interface Concentration {
  ticker: string;
  value: number;
  /** Hesaptaki toplam (hisse + nakit) içindeki payı */
  share: number;
  level: "green" | "yellow" | "red";
  /** Hisse SHOCK kadar düşerse kayıp ($) ve hesaba etkisi */
  loss: number;
  lossShare: number;
}

export interface Versus {
  from: string;
  to: string;
  /** Kıyas: QQQM; geçmişi henüz inmediyse Nasdaq 100 endeksi */
  bench: "QQQM" | "NDX";
  real: { profit: number; erosion: number; erosionDate: string | null };
  etf: { profit: number; erosion: number; erosionDate: string | null };
  diff: number;
  /** Farka göre: en çok değer katandan en büyük yüke */
  stocks: VersusStock[];
  /** Elde olup güncel fiyatı bulunamayanlar: hüküm verilmez, toplama son bilinen fiyatla girer */
  stale: string[];
  /** Büyükten küçüğe, ETF'ler hariç */
  concentration: Concentration[];
  total: number;
  points: { date: string; real: number; etf: number }[];
}

export function getVersus(db: DB, scope: Scope, now: Date = new Date()): Versus | null {
  const to = lastDueTradingDay(now);
  return memo(db, `versus:${scopeKey(scope)}:${to}`, () => build(db, scope, to));
}

function build(db: DB, scope: Scope, to: string): Versus | null {
  const { txs, cash, shares } = loadLedger(db);
  // Pay bugünkü oranla sayılır (Hisse sayfasıyla aynı)
  const weights = new Map(
    db
      .select()
      .from(accounts)
      .all()
      .filter((a) => a.kind === "BROKER_US")
      .map((a) => [a.id, weightOf(scope, a.id, to, shares).toNumber()] as const)
      .filter(([, w]) => w > 0),
  );
  // Satış oranı hesap içinde doğru kalsın diye sepet, hesap ve hisse başına ayrıdır
  const groups = new Map<string, { ticker: string; trades: VersusTrade[] }>();
  let first = "9999";
  for (const t of sortLedger(txs)) {
    const w = weights.get(t.accountId);
    if (!w || t.date > to) continue;
    if (t.date < first) first = t.date;
    const k = `${t.accountId}|${t.ticker}`;
    const g = groups.get(k) ?? { ticker: t.ticker, trades: [] };
    g.trades.push({ date: t.date, sell: t.type === "SELL", qty: Number(t.qty) * w, price: Number(t.price) });
    groups.set(k, g);
  }
  if (!groups.size) return null;
  const days = tradingDays(first, to);
  if (!days.length) return null;

  const book = new DbPriceBook(db);
  // Yalnız başta değil sonda da güncel olmalı: QQQM'in eşitlemesi durduysa endekse dönülür
  const ready = (t: string) => {
    const a = book.priceOn(t, days[0]);
    const b = book.priceOn(t, to);
    return !!a && !!b && b.date >= addDays(to, -10);
  };
  const bench = ready(SYMBOLS.qqqm) ? "QQQM" : ready(SYMBOLS.ndx) ? "NDX" : null;
  if (!bench) return null;
  const etfPx = days.map((d) => book.priceOn(bench === "QQQM" ? SYMBOLS.qqqm : SYMBOLS.ndx, d)!.price.toNumber());

  const real = days.map(() => 0);
  const etf = days.map(() => 0);
  const by = new Map<string, { invested: number; real: number; etf: number; value: number; held: boolean }>();
  for (const g of groups.values()) {
    const own = days.map((d) => book.priceOn(g.ticker, d)?.price.toNumber() ?? null);
    const s = versusSeries(days, g.trades, own, etfPx);
    s.real.forEach((v, i) => (real[i] += v));
    s.etf.forEach((v, i) => (etf[i] += v));
    const x = by.get(g.ticker) ?? { invested: 0, real: 0, etf: 0, value: 0, held: false };
    x.invested += s.invested;
    x.real += s.real.at(-1)!;
    x.etf += s.etf.at(-1)!;
    x.value += s.value;
    x.held ||= s.qty > 0;
    by.set(g.ticker, x);
  }

  const isStale = (t: string) => {
    const p = book.priceOn(t, to);
    return !p || p.date < addDays(to, -10);
  };
  const stale = [...by].filter(([t, x]) => x.held && isStale(t)).map(([t]) => t).sort();
  const stocks = [...by]
    .filter(([t]) => t !== SYMBOLS.qqqm && !stale.includes(t))
    .map(([ticker, x]): VersusStock => {
      const diff = x.real - x.etf;
      const verdict = Math.abs(diff) < x.invested * VERSUS_FLAT ? "basabas" : diff > 0 ? "deger" : "yuk";
      return { ticker, held: x.held, invested: x.invested, real: x.real, etf: x.etf, diff, verdict };
    })
    .sort((a, b) => b.diff - a.diff);

  const cashUsd = [...weights].reduce((t, [id, w]) => t + cashBalance(id, txs, cash, to).toNumber() * w, 0);
  const total = [...by.values()].reduce((t, x) => t + x.value, 0) + cashUsd;
  const meta = new Map(db.select().from(instruments).all().map((i) => [i.ticker, i]));
  const isEtf = (t: string) => t === SYMBOLS.qqqm || meta.get(t)?.assetClass === "ETF" || meta.get(t)?.sector === "ETF";
  const band = HEALTH_BANDS.position;
  const concentration =
    total > 0
      ? [...by]
          .filter(([t, x]) => x.value > 0 && !isEtf(t))
          .map(([ticker, x]): Concentration => {
            const share = x.value / total;
            return { ticker, value: x.value, share, level: share <= band.green ? "green" : share <= band.red ? "yellow" : "red", loss: x.value * SHOCK, lossShare: share * SHOCK };
          })
          .sort((a, b) => b.value - a.value)
      : [];

  const side = (s: number[]) => {
    const e = worstErosion(s);
    return { profit: s.at(-1)!, erosion: e.amount, erosionDate: e.at == null ? null : days[e.at] };
  };
  const step = Math.max(1, Math.ceil(days.length / 260));
  return {
    from: days[0],
    to,
    bench,
    real: side(real),
    etf: side(etf),
    diff: real.at(-1)! - etf.at(-1)!,
    stocks,
    stale,
    concentration,
    total,
    points: days.flatMap((date, i) => (i % step === 0 || i === days.length - 1 ? [{ date, real: Math.round(real[i]), etf: Math.round(etf[i]) }] : [])),
  };
}

export interface OwnerVersus {
  id: string;
  short: string;
  color: string;
  v: Versus;
}

/** Karşılaştırılacak kişiler: aile görünümünde hisse işlemi olan herkes, kişi görünümünde yalnız o. */
export function versusByOwner(db: DB, scope: Scope, now: Date = new Date()): OwnerVersus[] {
  return listOwners(db)
    .filter((o) => scope.kind === "family" || scope.ownerId === o.id)
    .flatMap((o) => {
      const v = getVersus(db, { kind: "owner", ownerId: o.id }, now);
      return v ? [{ id: o.id, short: o.short, color: o.color, v }] : [];
    });
}
