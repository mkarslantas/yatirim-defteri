import { asc, desc, inArray } from "drizzle-orm";
import type { DB } from "./db/client";
import { loadLedger } from "./db/ledger";
import { accounts, benchmarks, instruments, owners, pockets, sectorOverrides, themes, transactions } from "./db/schema";
import { sectorColor, sectorLabel } from "./sectors";
import { SYMBOLS } from "./data/provider";
import {
  D,
  Decimal,
  ZERO,
  benchmarkChange,
  cashBalance,
  periodFromSeries,
  replayLedger,
  sameAsAll,
  sum,

  weightOf,
  PERIOD_LABELS,
  type Currency,
  type PeriodKey,
  type PeriodOutcome,
  type Scope,
} from "./engine";
import { liveQuotes } from "./quotes";
import { scopeSeries } from "./snapshots";

export interface PositionRow {
  ticker: string;
  accountIds: string[];
  pockets: string[];
  qty: Decimal;
  avgCost: Decimal;
  cost: Decimal;
  price: Decimal | null;
  value: Decimal;
  today: Decimal;
  todayPct: Decimal | null;
  unrealized: Decimal;
  unrealizedPct: Decimal;
  weight: Decimal;
  theme: string | null;
}

export interface PeriodCard extends PeriodOutcome {
  label: string;
  bench: { spx: Decimal | null; ndx: Decimal | null; ixic: Decimal | null };
}

export interface Portfolio {
  scope: Scope;
  currency: Currency;
  usdTry: Decimal | null;
  delayed: boolean;
  asOf: string | null;
  /** Hisse tarafı (USD) */
  equityUsd: Decimal;
  cashUsd: Decimal;
  totalUsd: Decimal;
  /** Günlük değişimin ait olduğu seans günü (New York tarihi); hafta sonu cuma olur */
  session: string | null;
  todayUsd: Decimal;
  todayPct: Decimal | null;
  unrealizedUsd: Decimal;
  realizedUsd: Decimal;
  positions: PositionRow[];
  periods: PeriodCard[];
  mergedYtd: boolean;
  /** f: dış para akışı, o: "zaten vardı" eklenen değer (dönem K/Z'sinden ayıklanır) */
  series: { date: string; value: number; f: number; o: number }[];
  byTheme: { label: string; color: string; value: number }[];
  /** Sektör dağılımı (sector_overrides > Yahoo profili), nakit dahil */
  bySector: { label: string; color: string; value: number }[];
  /** Cep (alt portföy) dağılımı, USD */
  byPocket: { id: string; name: string; value: number }[];
  /** Kıyasların bugünkü değişimi */
  todayBench: { spx: Decimal | null; ndx: Decimal | null };
  /** Kaydın başladığı gün ve o günkü değer (gösterim biriminde) */
  start: { date: string; value: Decimal } | null;
  recent: RecentTrades;
  hasStockAccounts: boolean;
}

export interface RecentTrade {
  id: number;
  date: string;
  type: "BUY" | "SELL" | "OPEN";
  ticker: string;
  pocket: string;
  qty: Decimal;
  price: Decimal;
  amount: Decimal;
  pnl: Decimal | null;
  note: string | null;
}
export interface RecentTrades {
  count: number;
  buys: number;
  sells: number;
  buyVolume: Decimal;
  sellVolume: Decimal;
  realized: Decimal;
  rows: RecentTrade[];
}

/**
 * Hisse Portföyü ekranının verisi (§9.1). Hisse tarafı USD'de kalır (§4.14);
 * toplamlar ve dönem kartları gösterim biriminde.
 */
export async function getPortfolio(db: DB, scope: Scope, currency: Currency): Promise<Portfolio> {
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "America/New_York" });
  const { txs, cash, shares } = loadLedger(db);
  const brokers = db.select().from(accounts).all().filter((a) => a.kind === "BROKER_US");
  const inScope = brokers.filter((a) => !weightOf(scope, a.id, today, shares).isZero());
  const w = (accountId: string) => weightOf(scope, accountId, today, shares);

  const ledger = replayLedger(txs.filter((t) => inScope.some((a) => a.id === t.accountId)));
  const tickers = [...new Set([...ledger.positions.values()].map((p) => p.ticker))];
  const live = await liveQuotes(db, [...tickers, SYMBOLS.spx, SYMBOLS.ndx]);
  const benchToday = (t: string) => {
    const q = live.quotes.get(t);
    return q?.prevClose ? D(q.last).div(q.prevClose).minus(1) : null;
  };
  const usdTry = live.quotes.get(SYMBOLS.usdtry)?.last;

  const meta = new Map(db.select().from(instruments).all().map((i) => [i.ticker, i]));
  const themeRows = new Map(db.select().from(themes).all().map((t) => [t.id, t]));

  // Aynı sembol farklı hesap/ceplerde ise birleştirilir (pay oranıyla).
  const agg = new Map<string, { qty: Decimal; cost: Decimal; accountIds: Set<string>; pockets: Set<string> }>();
  for (const p of ledger.positions.values()) {
    const k = w(p.accountId);
    const a = agg.get(p.ticker) ?? { qty: ZERO, cost: ZERO, accountIds: new Set(), pockets: new Set() };
    a.qty = a.qty.plus(p.qty.times(k));
    a.cost = a.cost.plus(p.cost.times(k));
    a.accountIds.add(p.accountId);
    a.pockets.add(p.pocketId);
    agg.set(p.ticker, a);
  }

  const cashUsd = sum(inScope.map((a) => cashBalance(a.id, txs, cash).times(w(a.id))));
  let positions: PositionRow[] = [...agg.entries()].map(([ticker, a]) => {
    const q = live.quotes.get(ticker);
    const price = q ? D(q.last) : null;
    const value = price ? a.qty.times(price) : ZERO;
    const today = q?.prevClose != null && price ? price.minus(q.prevClose).times(a.qty) : ZERO;
    const unrealized = price ? value.minus(a.cost) : ZERO;
    return {
      ticker,
      accountIds: [...a.accountIds],
      pockets: [...a.pockets].sort(),
      qty: a.qty,
      avgCost: a.cost.div(a.qty),
      cost: a.cost,
      price,
      value,
      today,
      todayPct: q?.prevClose ? price!.div(q.prevClose).minus(1) : null,
      unrealized,
      unrealizedPct: a.cost.isZero() ? ZERO : unrealized.div(a.cost),
      weight: ZERO,
      theme: meta.get(ticker)?.themeId ?? null,
    };
  });
  const equityUsd = sum(positions.map((p) => p.value));
  const totalUsd = equityUsd.plus(cashUsd);
  positions = positions
    .map((p) => ({ ...p, weight: totalUsd.isZero() ? ZERO : p.value.div(totalUsd) }))
    .sort((a, b) => b.value.comparedTo(a.value));
  const todayUsd = sum(positions.map((p) => p.today));
  const yesterday = totalUsd.minus(todayUsd);

  // Dönem kartları: değer kayıtlarından, gösterim biriminde
  // Hisse ekranı yalnız hisse hesaplarının serisini kullanır (mevduat, altın, fon Genel Bakış'ta)
  const series = scopeSeries(db, scope, currency, new Set(brokers.map((a) => a.id)));
  const bench = db.select().from(benchmarks).orderBy(asc(benchmarks.date)).all();
  const col = (k: "spxClose" | "ndxClose" | "ixicClose") =>
    bench.filter((b) => b[k] != null).map((b) => ({ date: b.date, close: b[k]! }));
  const merged = sameAsAll(series);
  const keys: PeriodKey[] = merged ? ["1H", "MTD", "1A", "3A", "ALL"] : ["1H", "MTD", "1A", "3A", "YTD", "ALL"];
  const end = series[series.length - 1]?.date;
  const periods: PeriodCard[] = keys
    .map((k) => periodFromSeries(series, k))
    .filter((p): p is PeriodOutcome => p !== null)
    .map((p) => ({
      ...p,
      label: merged && p.key === "ALL" ? "Yıl başından · kayıttan beri" : PERIOD_LABELS[p.key],
      bench: {
        spx: benchmarkChange(col("spxClose"), p.startDate, end!),
        ndx: benchmarkChange(col("ndxClose"), p.startDate, end!),
        ixic: benchmarkChange(col("ixicClose"), p.startDate, end!),
      },
    }));

  const themeTotals = new Map<string, number>();
  for (const p of positions) themeTotals.set(p.theme ?? "", (themeTotals.get(p.theme ?? "") ?? 0) + p.value.toNumber());
  const byTheme = [...themeTotals.entries()]
    .map(([id, value]) => ({
      label: id ? (themeRows.get(id)?.label ?? id) : "Temasız",
      color: id ? (themeRows.get(id)?.color ?? "#64748b") : "#64748b",
      value,
    }))
    .sort((a, b) => b.value - a.value);
  if (cashUsd.gt(0)) byTheme.push({ label: "Nakit", color: "#8a95ad", value: cashUsd.toNumber() });

  const overrides = new Map(db.select().from(sectorOverrides).all().map((o) => [o.ticker, o.sector]));
  const secTotals = new Map<string, number>();
  for (const p of positions) {
    const sec = overrides.get(p.ticker) ?? meta.get(p.ticker)?.sector ?? "Bilinmiyor";
    secTotals.set(sec, (secTotals.get(sec) ?? 0) + p.value.toNumber());
  }
  const bySector = [...secTotals.entries()]
    .map(([sec, value]) => ({ label: sectorLabel(sec), color: sectorColor(sec), value }))
    .filter((r) => r.value >= 0.5)
    .sort((a, b) => b.value - a.value);
  if (cashUsd.gte(0.5)) bySector.push({ label: "Nakit", color: "#8a95ad", value: cashUsd.toNumber() });

  const pocketNames = new Map(db.select().from(pockets).all().map((r) => [r.id, r.name]));
  const pocketTotals = new Map<string, number>();
  for (const pos of ledger.positions.values()) {
    const q = live.quotes.get(pos.ticker);
    if (!q) continue;
    pocketTotals.set(pos.pocketId, (pocketTotals.get(pos.pocketId) ?? 0) + pos.qty.times(q.last).times(w(pos.accountId)).toNumber());
  }
  const byPocket = [...pocketTotals.entries()].sort((a, b) => b[1] - a[1]).map(([id, value]) => ({ id, name: pocketNames.get(id) ?? id, value }));

  // Son işlemler (kapsamdaki hisse hesapları, pay oranıyla)
  const inScopeTx = db
    .select()
    .from(transactions)
    .where(inArray(transactions.accountId, inScope.length ? inScope.map((a) => a.id) : [""]))
    .orderBy(desc(transactions.date), desc(transactions.seq))
    .all();
  const pnlByTx = new Map(ledger.realizations.filter((r) => r.txId != null).map((r) => [String(r.txId), r.pnl.times(w(r.accountId))]));
  const amountOf = (t: (typeof inScopeTx)[number]) => D(t.qty).times(t.price).times(w(t.accountId));
  const buysTx = inScopeTx.filter((t) => t.type !== "SELL");
  const sellsTx = inScopeTx.filter((t) => t.type === "SELL");
  const recent: RecentTrades = {
    count: inScopeTx.length,
    buys: buysTx.length,
    sells: sellsTx.length,
    buyVolume: sum(buysTx.map(amountOf)),
    sellVolume: sum(sellsTx.map(amountOf)),
    realized: sum(ledger.realizations.map((r) => r.pnl.times(w(r.accountId)))),
    rows: inScopeTx.slice(0, 20).map((t) => ({
      id: t.id,
      date: t.date,
      type: t.type,
      ticker: t.ticker,
      pocket: t.pocketId,
      qty: D(t.qty).times(w(t.accountId)),
      price: D(t.price),
      amount: amountOf(t),
      pnl: pnlByTx.get(String(t.id)) ?? null,
      note: t.note,
    })),
  };

  return {
    scope,
    currency,
    usdTry: usdTry ? D(usdTry) : null,
    delayed: live.delayed,
    asOf: live.asOf,
    equityUsd,
    cashUsd,
    totalUsd,
    session:
      tickers
        .map((t) => live.quotes.get(t)?.time)
        .filter((x): x is string => !!x)
        .map((x) => new Date(x).toLocaleDateString("sv-SE", { timeZone: "America/New_York" }))
        .sort()
        .pop() ?? null,
    todayUsd,
    todayPct: yesterday.isZero() ? null : todayUsd.div(yesterday),
    unrealizedUsd: sum(positions.map((p) => p.unrealized)),
    realizedUsd: sum(ledger.realizations.map((r) => r.pnl.times(w(r.accountId)))),
    positions,
    periods,
    mergedYtd: merged,
    series: series.map((p) => ({ date: p.date, value: p.value.toDecimalPlaces(2).toNumber(), f: p.flow.toNumber(), o: p.opening.toNumber() })),
    byTheme,
    bySector,
    byPocket,
    todayBench: { spx: benchToday(SYMBOLS.spx), ndx: benchToday(SYMBOLS.ndx) },
    start: (() => {
      const f = series.find((x) => x.value.gt(0));
      return f ? { date: f.date, value: f.value } : null;
    })(),
    recent,
    hasStockAccounts: inScope.length > 0,
  };
}

export function listOwners(db: DB) {
  return db.select().from(owners).orderBy(asc(owners.sort)).all();
}

