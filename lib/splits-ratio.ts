import { D, Decimal } from "./engine/decimal";

export interface Split {
  date: string;
  /** yeni adet / eski adet (10'a 1 bölünmede 10) */
  ratio: string;
}

const MAX_TERM = 20;

/**
 * Bölünme oranının tam kesri: "0.3333333333333333" → 1/3, "10" → 10. Adedi değiştirmeyen kurumsal işlemler
 * (Yahoo bölünüp ayrılmayı "1281:1000" gibi bir bölünme diye verir) için null: adet onlarla çarpılmaz.
 */
export function splitFactor(ratio: string): Decimal | null {
  const r = D(ratio);
  if (!r.isFinite() || r.lte(0) || r.eq(1)) return null;
  const whole = (x: Decimal) => (x.gte(1) && x.minus(x.round()).abs().lte(x.times("1e-6")) ? x.round() : null);
  for (let n = 1; n <= MAX_TERM; n++) {
    const up = whole(r.times(n));
    if (up) return up.div(n);
    const down = whole(D(n).div(r));
    if (down) return D(n).div(down);
  }
  return null;
}

/** `date` gününden sonraki bölünmelerin çarpımı: o günkü adet bununla çarpılınca bugünkü adet olur. */
export function factorAfter(splits: Split[] | undefined, date: string): Decimal {
  return (splits ?? []).reduce((f, s) => (s.date > date ? f.times(splitFactor(s.ratio) ?? 1) : f), D(1));
}
