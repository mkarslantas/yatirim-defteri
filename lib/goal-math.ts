/**
 * Hedef hesabı (saf, yalnız sayılar): tarayıcıda da çalışır, kaydırıcı oynarken sonuç anında değişir.
 *
 * Her şey BUGÜNÜN PARASIYLA: getiriler enflasyondan arındırılmış, aylık birikimin enflasyonla birlikte
 * arttığı varsayılır. Her olası gelecek (yol) için aylık büyüme rastgele çekilir. Bir yolun sonu,
 * aylık birikime göre doğrusaldır: son = başlangıç × G + aylık × A. Bu yüzden "şu olasılık için ayda ne
 * kadar gerekir" deneme yanılma olmadan, her yolun gerektirdiği tutarların yüzdeliğinden bulunur.
 */
import { GOAL_ASSUMPTIONS, GOAL_CORRELATION } from "@/config/goals";
import type { AssetClass } from "@/lib/engine/snapshot";

export interface Mix {
  r: number;
  vol: number;
}

/** Dağılıma göre beklenen reel getiri ve dalgalanma. Boş dağılımda mevduat varsayılır. */
export function mixOf(parts: Partial<Record<AssetClass, number>>): Mix {
  const rows = (Object.entries(parts) as [AssetClass, number][]).filter(([, v]) => v > 0);
  const total = rows.reduce((t, [, v]) => t + v, 0);
  if (!(total > 0)) return GOAL_ASSUMPTIONS.deposit;
  let r = 0;
  let own = 0;
  let all = 0;
  for (const [k, v] of rows) {
    const a = GOAL_ASSUMPTIONS[k];
    const w = v / total;
    r += w * a.r;
    own += (w * a.vol) ** 2;
    all += w * a.vol;
  }
  return { r, vol: Math.sqrt((1 - GOAL_CORRELATION) * own + GOAL_CORRELATION * all ** 2) };
}

export const MAX_MONTHS = 480;

/** İki gün arasındaki ay sayısı (yukarı yuvarlanır, en çok 40 yıl). */
export function monthsUntil(from: string, to: string): number {
  const n = (s: string) => s.split("-").map(Number);
  const [y1, m1, d1] = n(from);
  const [y2, m2, d2] = n(to);
  return Math.max(0, Math.min(MAX_MONTHS, (y2 - y1) * 12 + (m2 - m1) + (d2 > d1 ? 1 : 0)));
}

/** Tekrarlanabilir rastgele sayı: aynı hedef her açılışta aynı sonucu verir. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Paths {
  months: number;
  n: number;
  /** [yol × (ay+1)]: başlangıçtaki 1 birimin büyüklüğü */
  g: Float64Array;
  /** [yol × (ay+1)]: her ay sonunda eklenen 1 birimin birikmiş hâli */
  a: Float64Array;
}

export function makePaths(mix: Mix, months: number, n = 800, seed = 20260101): Paths {
  const w = months + 1;
  const g = new Float64Array(n * w);
  const a = new Float64Array(n * w);
  const rand = rng(seed);
  const mu = Math.log(1 + mix.r) / 12;
  const sd = mix.vol / Math.sqrt(12);
  const zs = new Float64Array(months);
  for (let i = 0; i < n; i++) {
    // Yollar çift çift: ikincisi birincinin aynadaki hâli (az yolla kararlı sonuç)
    if (i % 2 === 0) for (let t = 0; t < months; t++) zs[t] = Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
    else for (let t = 0; t < months; t++) zs[t] = -zs[t];
    g[i * w] = 1;
    for (let t = 1; t <= months; t++) {
      const f = Math.exp(mu + sd * zs[t - 1]);
      g[i * w + t] = g[i * w + t - 1] * f;
      a[i * w + t] = a[i * w + t - 1] * f + 1;
    }
  }
  return { months, n, g, a };
}

const quantile = (sorted: ArrayLike<number>, q: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))];

/** Hedefe ulaşan yolların oranı. */
export function successRate(p: Paths, start: number, monthly: number, target: number): number {
  const w = p.months + 1;
  let ok = 0;
  for (let i = 0; i < p.n; i++) if (start * p.g[i * w + p.months] + monthly * p.a[i * w + p.months] >= target) ok++;
  return ok / p.n;
}

/** İstenen olasılık için gereken aylık birikim (0: eklemeden de yeterli). Süre kalmadıysa null. */
export function neededMonthly(p: Paths, start: number, target: number, prob: number): number | null {
  if (p.months < 1) return start >= target ? 0 : null;
  const w = p.months + 1;
  const need = new Float64Array(p.n);
  for (let i = 0; i < p.n; i++) need[i] = (target - start * p.g[i * w + p.months]) / p.a[i * w + p.months];
  need.sort();
  return Math.max(0, quantile(need, prob));
}

export interface FanPoint {
  month: number;
  /** Kötü (10. yüzdelik), orta ve iyi (90.) gidiş */
  low: number;
  mid: number;
  high: number;
}

/** Yelpaze grafiği: en çok ~60 nokta. */
export function fan(p: Paths, start: number, monthly: number): FanPoint[] {
  const w = p.months + 1;
  const step = Math.max(1, Math.ceil(p.months / 60));
  const at: number[] = [];
  for (let t = 0; t < p.months; t += step) at.push(t);
  at.push(p.months);
  const v = new Float64Array(p.n);
  return at.map((t) => {
    for (let i = 0; i < p.n; i++) v[i] = start * p.g[i * w + t] + monthly * p.a[i * w + t];
    v.sort();
    return { month: t, low: quantile(v, 0.1), mid: quantile(v, 0.5), high: quantile(v, 0.9) };
  });
}
