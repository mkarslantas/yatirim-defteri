/**
 * Kademeli alarm: `values` büyüdükçe durum kötüleşir. Değer `on[k]`ye ulaşınca k+1. kademe açılır,
 * `off[k]`nin altına inince kapanır. Boş değer (geçmiş yetersiz, veri yok) kademeyi değiştirmez.
 */
export function alarmLevels(values: (number | null)[], on: readonly number[], off: readonly number[]): number[] {
  let level = 0;
  return values.map((v) => {
    if (v == null || !Number.isFinite(v)) return level;
    while (level < on.length && v >= on[level]) level++;
    while (level > 0 && v < off[level - 1]) level--;
    return level;
  });
}

/** Son kademenin başladığı sıra; kademe 0 ise null. */
export function levelStart(levels: number[]): number | null {
  const last = levels.at(-1);
  if (!last) return null;
  let i = levels.length - 1;
  while (i > 0 && levels[i - 1] === last) i--;
  return i;
}

/** Her gün için son `n` günlük getirinin yıllıklandırılmış standart sapması. */
export function realizedVolSeries(closes: number[], n: number): (number | null)[] {
  const r = closes.map((c, i) => (i ? c / closes[i - 1] - 1 : 0));
  return closes.map((_, i) => {
    if (i < n) return null;
    const w = r.slice(i - n + 1, i + 1);
    const m = w.reduce((a, x) => a + x, 0) / n;
    return Math.sqrt((w.reduce((a, x) => a + (x - m) ** 2, 0) / (n - 1)) * 252);
  });
}

/** Her gün için son `n` günün (verilmezse bütün geçmişin) en yükseğinden düşüş; 0,1 = %10 aşağıda. */
export function dropSeries(closes: number[], n = Infinity): number[] {
  return closes.map((c, i) => {
    let hi = c;
    for (let j = Math.max(0, i - n + 1); j < i; j++) hi = Math.max(hi, closes[j]);
    return 1 - c / hi;
  });
}
