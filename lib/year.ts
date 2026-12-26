/**
 * Yıl özeti: bir takvim yılının hikâyesi (aile ya da kişi). Yeni hesap kuralı getirmez; aylık rapor, analitik
 * ve "Ya öyle olsaydı?" ile aynı fonksiyonlardan beslenir ki sayılar diğer sayfalarla tutsun.
 */
import { asc } from "drizzle-orm";
import { LINES, getAnalytics, monthly, returnIndex, type LineKey } from "./analytics";
import type { DB } from "./db/client";
import { loadLedger } from "./db/ledger";
import { memo } from "./db/memo";
import { DbPriceBook } from "./db/pricebook";
import { accounts, owners } from "./db/schema";
import { ASSET_CLASSES, D, Decimal, ZERO, classOf, replayLedger, toDisplay, weightOf, type AssetClass, type Currency, type Scope, type ScopePoint } from "./engine";
import { istanbulToday } from "./ledger-write";
import { scopeKey } from "./prefs";
import { activityBetween, monthResult, type Activity, type MonthResult, type Window } from "./report";
import { scopeSeries } from "./snapshots";
import { tickerLabel } from "./today";
import { getWhatIf, type WhatIf } from "./whatif";

/** Yılın penceresi: önceki yılın son kaydından yılın son kaydına (defter o yıl başladıysa ilk kayıttan). */
export function yearWindow(series: Pick<ScopePoint, "date" | "value">[], year: string): Window | null {
  let base = series.findLastIndex((p) => p.date < `${year}-01-01` && p.value.gt(0));
  if (base < 0) base = series.findIndex((p) => p.date.startsWith(year) && p.value.gt(0));
  const end = series.findLastIndex((p) => p.date.startsWith(year));
  return base < 0 || end <= base ? null : { base, end };
}

export interface TickerYear {
  ticker: string;
  label: string;
  /** Yıl içindeki kazanç: son değer + satışlar − baştaki değer − alımlar (gösterim biriminde) */
  profit: Decimal;
}

export interface YearReview {
  year: string;
  startDate: string;
  endDate: string;
  complete: boolean;
  currency: Currency;
  result: MonthResult;
  /** Zincirlenmiş getiri ve aynı pencerede kıyaslar (analitik tablosunun yıl sütunu) */
  lines: Record<LineKey, number | null>;
  months: { month: string; pct: number }[];
  bestDay: { date: string; change: Decimal; pct: number } | null;
  worstDay: { date: string; change: Decimal; pct: number } | null;
  upDays: number;
  days: number;
  /** Getirinin yeni zirve yaptığı gün sayısı */
  peaks: number;
  stars: TickerYear[];
  drags: TickerYear[];
  whatIf: WhatIf | null;
  people: { id: string; short: string; color: string; result: MonthResult }[];
  activity: Activity;
  /** Para eklenen ay sayısı */
  savingMonths: number;
  persona: Persona;
}

export function reviewYears(db: DB, scope: Scope): string[] {
  const s = scopeSeries(db, scope, "TRY");
  return [...new Set(s.map((p) => p.date.slice(0, 4)))].filter((y) => yearWindow(s, y)).reverse();
}

/** Ocak ve şubatta biten yıl, diğer aylarda içinde bulunulan yıl. */
export function defaultYear(years: string[], today = istanbulToday()): string | null {
  const y = Number(today.slice(0, 4)) - (today.slice(5, 7) <= "02" ? 1 : 0);
  return years.find((x) => x === String(y)) ?? years[0] ?? null;
}

/** Yıl özetinin Genel Bakış'ta duyurulduğu günler: 15 Aralık – 31 Ocak */
export const reviewSeason = (today: string) => today.slice(5) >= "12-15" || today.slice(5) <= "01-31";

export function yearReview(db: DB, scope: Scope, currency: Currency, year: string, today = istanbulToday()): YearReview | null {
  return memo(db, `yil:${scopeKey(scope)}:${currency}:${year}:${today}`, () => build(db, scope, currency, year, today));
}

function build(db: DB, scope: Scope, currency: Currency, year: string, today: string): YearReview | null {
  const series = scopeSeries(db, scope, currency);
  const w = yearWindow(series, year);
  const a = getAnalytics(db, scope, currency);
  if (!w || !a) return null;
  const startDate = series[w.base].date;
  const endDate = series[w.end].date;

  const lv = a.levels.filter((l) => l.date >= startDate && l.date <= endDate);
  const own: LineKey = currency === "USD" ? "pUSD" : "pTRY";
  const lines = Object.fromEntries(
    LINES.map(({ key }) => {
      const x = lv[0]?.[key];
      const y = lv.at(-1)?.[key];
      return [key, x != null && y != null && x > 0 ? y / x - 1 : null];
    }),
  ) as Record<LineKey, number | null>;
  const months = monthly(lv).flatMap((m) => (m.month.startsWith(year) && m.values[own] != null ? [{ month: m.month, pct: m.values[own]! }] : []));

  // Günler: değişimden para girişi ve "zaten vardı" ayıklanır
  const idx = returnIndex(series);
  let peak = Math.max(...idx.slice(0, w.base + 1).map((r) => r.idx));
  let peaks = 0;
  let upDays = 0;
  let best: YearReview["bestDay"] = null;
  let worst: YearReview["worstDay"] = null;
  for (let i = w.base + 1; i <= w.end; i++) {
    const p = series[i];
    const change = p.value.minus(series[i - 1].value).minus(p.flow).minus(p.opening);
    const pct = idx[i - 1].idx > 0 ? idx[i].idx / idx[i - 1].idx - 1 : 0;
    if (change.gt(0)) upDays++;
    if (idx[i].idx > peak) {
      peak = idx[i].idx;
      peaks++;
    }
    if (change.gt(0) && (!best || change.gt(best.change))) best = { date: p.date, change, pct };
    if (change.lt(0) && (!worst || change.lt(worst.change))) worst = { date: p.date, change, pct };
  }

  const tickers = tickerYears(db, scope, currency, startDate, endDate);
  const people: YearReview["people"] = [];
  if (scope.kind === "family")
    for (const o of db.select().from(owners).orderBy(asc(owners.sort)).all()) {
      const s = scopeSeries(db, { kind: "owner", ownerId: o.id }, currency);
      const ow = yearWindow(s, year);
      if (ow) people.push({ id: o.id, short: o.short, color: o.color, result: monthResult(s, ow) });
    }

  const rows = series.slice(w.base + 1, w.end + 1);
  const saved = new Map<string, Decimal>();
  for (const p of rows) saved.set(p.date.slice(0, 7), (saved.get(p.date.slice(0, 7)) ?? ZERO).plus(p.flow));
  const activity = activityBetween(db, scope, currency, `${year}-01-01`, `${year}-12-31`);
  const savingMonths = [...saved.values()].filter((v) => v.gt(1)).length;
  const parts = series[w.end].parts;
  return {
    year,
    startDate,
    endDate,
    complete: year < today.slice(0, 4),
    currency,
    result: monthResult(series, w),
    lines,
    months,
    bestDay: best,
    worstDay: worst,
    upDays,
    days: rows.length,
    peaks,
    stars: tickers.filter((t) => t.profit.gt(0)).slice(0, 3),
    drags: tickers.filter((t) => t.profit.lt(0)).reverse().slice(0, 1),
    whatIf: getWhatIf(db, scope, currency, `${year}-01-01`, endDate),
    people,
    activity,
    savingMonths,
    persona: personaOf({
      parts: Object.fromEntries(ASSET_CLASSES.map((k) => [k, Math.max(0, parts?.[k].toNumber() ?? 0)])),
      trades: activity.buys.n + activity.sells.n,
      sells: activity.sells.n,
      buys: activity.buys.n,
      savingMonths,
      months: saved.size,
    }),
  };
}

/** Varlık başına yıl içindeki kazanç (BES birimleri hariç: adı "K / D" olan iç kayıtlar). Temettü ayrıca sayılmaz. */
export function tickerYears(db: DB, scope: Scope, display: Currency, startDate: string, endDate: string): TickerYear[] {
  const { txs, shares } = loadLedger(db);
  const book = new DbPriceBook(db);
  const fx = book.fx.map((r) => ({ date: r.date, rate: r.v }));
  const ccy = new Map(db.select().from(accounts).all().map((x) => [x.id, x.currency as Currency]));
  const mine = txs.filter((t) => classOf(t.ticker) !== "bes" && t.date <= endDate);
  const total = new Map<string, Decimal>();
  const unknown = new Set<string>();
  const add = (ticker: string, accountId: string, date: string, amount: Decimal, sign: 1 | -1) => {
    const w = weightOf(scope, accountId, date, shares);
    if (w.isZero()) return;
    const c = ccy.get(accountId) ?? "USD";
    if (c !== display && !fx.some((f) => f.date <= date)) return void unknown.add(ticker);
    total.set(ticker, (total.get(ticker) ?? ZERO).plus(toDisplay(amount.times(w), c, display, date, fx).times(sign)));
  };
  const hold = (date: string, sign: 1 | -1) => {
    for (const p of replayLedger(mine.filter((t) => t.date <= date)).positions.values()) {
      const px = book.priceOn(p.ticker, date);
      if (!px) unknown.add(p.ticker);
      else add(p.ticker, p.accountId, date, p.qty.times(px.price), sign);
    }
  };
  hold(startDate, -1);
  hold(endDate, 1);
  for (const t of mine) {
    if (t.date <= startDate) continue;
    // "Zaten vardı": kazanç, o günün kapanışından itibaren sayılır (değer kayıtlarıyla aynı)
    const price = t.type === "OPEN" ? (book.priceOn(t.ticker, t.date)?.price ?? D(t.price)) : D(t.price);
    const gross = D(t.qty).times(price);
    const fee = D(t.fee ?? 0);
    if (t.type === "SELL") add(t.ticker, t.accountId, t.date, gross.minus(fee), 1);
    else add(t.ticker, t.accountId, t.date, gross.plus(fee), -1);
  }
  return [...total]
    .filter(([t]) => !unknown.has(t))
    .map(([ticker, profit]) => ({ ticker, label: tickerLabel(ticker), profit }))
    .sort((x, y) => y.profit.comparedTo(x.profit));
}

export interface Persona {
  title: string;
  text: string;
}

/** Yılın "yatırımcı karakteri": yalnız davranıştan (dağılım, alım satım sayısı, düzen) okunur, eğlence içindir. */
export function personaOf(x: { parts: Partial<Record<AssetClass, number>>; trades: number; buys: number; sells: number; savingMonths: number; months: number }): Persona {
  const total = Object.values(x.parts).reduce((t, v) => t + v, 0) || 1;
  const share = (k: AssetClass) => (x.parts[k] ?? 0) / total;
  const top = Math.max(...ASSET_CLASSES.map(share));
  if (x.trades >= 150) return { title: "Avcı", text: "Fırsat kolluyorsunuz: yıl boyunca ortalama iki iş gününde birden sık işlem yaptınız." };
  if (share("gold") >= 0.4) return { title: "Altın bekçisi", text: "Birikimin en büyük parçası altında. Fırtınada sakin kalanlardansınız." };
  if (share("crypto") >= 0.3) return { title: "Kâşif", text: "Birikimin büyük bir parçası kriptoda. İnişli çıkışlı yolları seviyorsunuz." };
  if (x.months >= 6 && x.savingMonths / x.months >= 0.8) return { title: "Karınca", text: "Neredeyse her ay kenara para koydunuz. En güçlü alışkanlık bu." };
  if (x.buys >= 10 && x.sells <= x.buys * 0.25) return { title: "Koleksiyoncu", text: "Çok aldınız, az sattınız. Beğendiğiniz varlığı kolay bırakmıyorsunuz." };
  if (top <= 0.5) return { title: "Dengeci", text: "Hiçbir varlık türü birikimin yarısını geçmiyor. Yumurtalar ayrı sepetlerde." };
  if (x.trades <= 12) return { title: "Sabırlı", text: "Yıl boyunca çok az işlem yaptınız ve birikimi kendi hâline bıraktınız." };
  return { title: "Odaklı", text: "Birikimin yarısından çoğu tek bir varlık türünde. İnandığınız yere ağırlık veriyorsunuz." };
}
