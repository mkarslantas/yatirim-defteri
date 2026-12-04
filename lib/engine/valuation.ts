import { D, Decimal, ZERO, sum } from "./decimal";
import type { Position } from "./fifo";

export interface Quote {
  last: Decimal.Value;
  prevClose?: Decimal.Value;
}

export interface PositionValue {
  ticker: string;
  qty: Decimal;
  price: Decimal;
  value: Decimal;
  cost: Decimal;
  /** Anlık (gerçekleşmemiş) K/Z (§4.3) */
  unrealized: Decimal;
  unrealizedPct: Decimal;
  /** Bugünkü değişim; prevClose yoksa 0 */
  today: Decimal;
}

/** Pozisyon değerlemesi (§4.3). Fiyatı bilinmeyen pozisyon hata verir: sessizce 0 sayılmaz. */
export function valuePositions(positions: Iterable<Position>, quotes: Record<string, Quote>): PositionValue[] {
  const out: PositionValue[] = [];
  for (const p of positions) {
    const q = quotes[p.ticker];
    if (!q) throw new Error(`${p.ticker} için fiyat yok`);
    const price = D(q.last);
    const value = p.qty.times(price);
    const unrealized = price.minus(p.avgCost).times(p.qty);
    out.push({
      ticker: p.ticker,
      qty: p.qty,
      price,
      value,
      cost: p.cost,
      unrealized,
      unrealizedPct: p.cost.isZero() ? ZERO : unrealized.div(p.cost),
      today: q.prevClose === undefined ? ZERO : price.minus(q.prevClose).times(p.qty),
    });
  }
  return out;
}

export const equityValue = (vals: PositionValue[]): Decimal => sum(vals.map((v) => v.value));

/** Toplam = hisse + opsiyon + nakit (§4.3) */
export const totalValue = (equity: Decimal.Value, cash: Decimal.Value, options: Decimal.Value = 0): Decimal =>
  D(equity).plus(options).plus(cash);
