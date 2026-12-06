import { D, Decimal, EPS, ZERO, round2, sum } from "./decimal";
import type { TxInput } from "./types";

/** Açık lot (§4.1). */
export interface Lot {
  qty: Decimal;
  price: Decimal;
  date: string;
  /** Lot OPEN ile mi girildi ("zaten vardı"). Vergi dökümünde maliyet doğrulanmamış sayılır. */
  opening: boolean;
}

export interface LotMatch {
  qty: Decimal;
  lotPrice: Decimal;
  lotDate: string;
  opening: boolean;
}

export interface Realization {
  txId?: string | number;
  accountId: string;
  pocketId: string;
  ticker: string;
  date: string;
  qty: Decimal;
  price: Decimal;
  fee: Decimal;
  /** Eşleşen lotların maliyeti. */
  cost: Decimal;
  /** Gerçekleşen K/Z, kuruşa yuvarlanmış (satış başına). */
  pnl: Decimal;
  matches: LotMatch[];
}

export interface PositionKey {
  accountId: string;
  pocketId: string;
  ticker: string;
}

export interface Position extends PositionKey {
  lots: Lot[];
  qty: Decimal;
  cost: Decimal;
  avgCost: Decimal;
}

/** Hata mesajı için Türkçe adet: 424,8704 */
const trQty = (v: Decimal) => v.toNumber().toLocaleString("tr-TR", { maximumFractionDigits: 4 });

export class OversellError extends Error {
  constructor(
    public readonly ticker: string,
    public readonly held: Decimal,
    public readonly requested: Decimal,
  ) {
    super(`${ticker}: elinde ${trQty(held)} adet var, ${trQty(requested)} adet satılamaz`);
    this.name = "OversellError";
  }
}

export const keyOf = (k: PositionKey) => `${k.accountId}|${k.pocketId}|${k.ticker}`;

/** Tarih, sonra aynı gün sırası. Kararlı sıralama: eşitlikte giriş sırası korunur. */
export function sortLedger<T extends { date: string; seq?: number }>(rows: T[]): T[] {
  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) =>
      a.r.date < b.r.date ? -1 : a.r.date > b.r.date ? 1 : (a.r.seq ?? 0) - (b.r.seq ?? 0) || a.i - b.i,
    )
    .map((x) => x.r);
}

export interface LedgerResult {
  positions: Map<string, Position>;
  realizations: Realization[];
}

/**
 * Defteri FIFO ile baştan oynatır. Lotlar (hesap, cep, sembol) başına ayrıdır;
 * iki sahibin (ayrı hesapların) lotları asla karışmaz.
 */
export function replayLedger(txs: TxInput[]): LedgerResult {
  const queues = new Map<string, { key: PositionKey; lots: Lot[] }>();
  const realizations: Realization[] = [];

  for (const tx of sortLedger(txs)) {
    const key: PositionKey = { accountId: tx.accountId, pocketId: tx.pocketId, ticker: tx.ticker };
    const k = keyOf(key);
    let q = queues.get(k);
    if (!q) {
      q = { key, lots: [] };
      queues.set(k, q);
    }
    const qty = D(tx.qty);
    const price = D(tx.price);
    const fee = D(tx.fee ?? 0);
    if (qty.lte(0)) throw new Error(`${tx.ticker} ${tx.date}: adet pozitif olmalı`);
    if (price.lt(0)) throw new Error(`${tx.ticker} ${tx.date}: fiyat negatif olamaz`);

    if (tx.type === "OPEN" || tx.type === "BUY") {
      // BUY ücreti lot maliyetine eklenir (birim maliyet = (adet×fiyat+ücret)/adet).
      const unit = fee.isZero() ? price : qty.times(price).plus(fee).div(qty);
      q.lots.push({ qty, price: unit, date: tx.date, opening: tx.type === "OPEN" });
      continue;
    }

    // SELL
    const held = sum(q.lots.map((l) => l.qty));
    if (qty.minus(held).gt(EPS)) throw new OversellError(tx.ticker, held, qty);

    let remaining = qty;
    const matches: LotMatch[] = [];
    while (remaining.gt(EPS) && q.lots.length) {
      const lot = q.lots[0];
      const take = Decimal.min(lot.qty, remaining);
      matches.push({ qty: take, lotPrice: lot.price, lotDate: lot.date, opening: lot.opening });
      lot.qty = lot.qty.minus(take);
      remaining = remaining.minus(take);
      if (lot.qty.lte(EPS)) q.lots.shift();
    }
    const cost = sum(matches.map((m) => m.qty.times(m.lotPrice)));
    const gross = sum(matches.map((m) => price.minus(m.lotPrice).times(m.qty)));
    realizations.push({
      txId: tx.id,
      accountId: tx.accountId,
      pocketId: tx.pocketId,
      ticker: tx.ticker,
      date: tx.date,
      qty,
      price,
      fee,
      cost,
      pnl: round2(gross.minus(fee)),
      matches,
    });
  }

  const positions = new Map<string, Position>();
  for (const [k, { key, lots }] of queues) {
    const qty = sum(lots.map((l) => l.qty));
    if (qty.lte(EPS)) continue;
    const cost = sum(lots.map((l) => l.qty.times(l.price)));
    positions.set(k, { ...key, lots, qty, cost, avgCost: cost.div(qty) });
  }
  return { positions, realizations };
}

export interface ClosedPosition {
  accountId: string;
  ticker: string;
  pnl: Decimal;
  cost: Decimal;
  /** pnl / satılan lotların maliyeti */
  pct: Decimal;
  lastSale: string;
}

/** Kapananlar (§9.4): hesapta artık hiç adedi kalmamış semboller. */
export function closedPositions(result: LedgerResult): ClosedPosition[] {
  const open = new Set([...result.positions.values()].map((p) => `${p.accountId}|${p.ticker}`));
  const groups = new Map<string, ClosedPosition>();
  for (const r of result.realizations) {
    const k = `${r.accountId}|${r.ticker}`;
    if (open.has(k)) continue;
    const g = groups.get(k) ?? {
      accountId: r.accountId,
      ticker: r.ticker,
      pnl: ZERO,
      cost: ZERO,
      pct: ZERO,
      lastSale: r.date,
    };
    g.pnl = g.pnl.plus(r.pnl);
    g.cost = g.cost.plus(r.cost);
    if (r.date > g.lastSale) g.lastSale = r.date;
    groups.set(k, g);
  }
  return [...groups.values()].map((g) => ({ ...g, pct: g.cost.isZero() ? ZERO : g.pnl.div(g.cost) }));
}

export const totalRealized = (r: LedgerResult): Decimal => sum(r.realizations.map((x) => x.pnl));
