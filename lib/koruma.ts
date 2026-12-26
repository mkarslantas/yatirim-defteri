import { and, asc, eq, gte, lte } from "drizzle-orm";
import { EARNINGS_DAYS, MARKET_ALARMS, PANIC_VIX, STOCK_REVIEW, STOCK_STOPS, STOCK_STOP_DEFAULT } from "../config/koruma";
import type { PriceProvider, Quote } from "./data";
import { SYMBOLS } from "./data/provider";
import type { DB } from "./db/client";
import { loadLedger } from "./db/ledger";
import { accounts, appSettings, priceBars } from "./db/schema";
import { alarmLevels, dropSeries, levelStart, realizedVolSeries, replayLedger, smaSeries, weightOf, type Scope } from "./engine";
import { pct, trDay } from "./format";
import { enablePushKind } from "./push";
import { lastDueTradingDay, setting } from "./snapshots";
import { addNotification } from "./today";

/**
 * Kayıp alarmları: Nasdaq'ın risk durumu, elindeki hisselerin zirveden düşüşü ve yaklaşan bilançolar.
 * Yalnız kapanışla ve günde bir kez denenir; aynı kademe için bir kez bildirim gider.
 */

const SETTINGS = "koruma_ayar";
const STATE = "koruma_durum";
const PLANS = "koruma_plan";

export interface KorumaSettings {
  market: boolean;
  stock: boolean;
  earnings: boolean;
  /** Hissede ilk alarm: zirveden bu oranda düşüş */
  stop: number;
}
const DEFAULTS: KorumaSettings = { market: true, stock: true, earnings: true, stop: STOCK_STOP_DEFAULT };

const read = <T>(db: DB, key: string): T | null => {
  try {
    const v = JSON.parse(setting(db, key) ?? "null");
    return v && typeof v === "object" ? (v as T) : null;
  } catch {
    return null;
  }
};
const write = (db: DB, key: string, v: unknown) => {
  const value = JSON.stringify(v);
  db.insert(appSettings).values({ key, value }).onConflictDoUpdate({ target: appSettings.key, set: { value } }).run();
};

export const korumaSettings = (db: DB): KorumaSettings => ({ ...DEFAULTS, ...read<Partial<KorumaSettings>>(db, SETTINGS) });

/** Eşik ya da seçim değişince o anki durum başlangıç sayılır: ayar kaydetmek bildirim yağdırmasın. */
export function saveKorumaSettings(db: DB, s: KorumaSettings, now: Date = new Date()) {
  if (!(STOCK_STOPS as readonly number[]).includes(s.stop)) throw new Error("Geçersiz eşik.");
  write(db, SETTINGS, s);
  const prev = read<State>(db, STATE);
  if (prev) write(db, STATE, { ...stateOf(marketRisk(db, now), stockDrops(db, { kind: "family" }, now)), earnings: prev.earnings });
}

/** Hisse başına önceden yazılmış plan ("%20 düşerse yarısını sat"): alarmın içinde gösterilir. */
export const korumaPlans = (db: DB): Record<string, string> => read<Record<string, string>>(db, PLANS) ?? {};
export function saveKorumaPlan(db: DB, ticker: string, text: string) {
  const plans = korumaPlans(db);
  const t = text.trim().slice(0, 160);
  if (t) plans[ticker] = t;
  else delete plans[ticker];
  write(db, PLANS, plans);
}

// ── Piyasa ───────────────────────────────────────────────────────────────────

export type MarketKey = "trend" | "vol" | "drop" | "curve";
export interface MarketAlarm {
  key: MarketKey;
  /** Son değer: ortalamaya uzaklık (− altında), yıllık oynaklık, zirveden düşüş, VIX/VIX3M oranı. Veri yoksa null */
  value: number | null;
  level: number;
  /** Bu kademenin başladığı gün */
  since: string | null;
}
export interface MarketRisk {
  asOf: string | null;
  /** 0 sakin, 1 dikkat (trend ya da oynaklık), 2 yüksek risk (ikisi birden); null: geçmiş yetersiz */
  level: 0 | 1 | 2 | null;
  since: string | null;
  alarms: MarketAlarm[];
  vix: number | null;
}

/** Tamamlanmış günlerin kapanışları (gün içindeki yarım bar alınmaz), eskiden yeniye. */
function closesOf(db: DB, ticker: string, until: string, from = "0000") {
  return db
    .select({ date: priceBars.date, close: priceBars.close })
    .from(priceBars)
    .where(and(eq(priceBars.ticker, ticker), gte(priceBars.date, from), lte(priceBars.date, until)))
    .orderBy(asc(priceBars.date))
    .all()
    .map((b) => ({ date: b.date, close: Number(b.close) }));
}

export function marketRisk(db: DB, now: Date = new Date()): MarketRisk {
  const until = lastDueTradingDay(now);
  const A = MARKET_ALARMS;
  const bars = closesOf(db, SYMBOLS.ixic, until);
  const c = bars.map((b) => b.close);
  const avg = smaSeries(c, A.trend.days);
  const below = c.map((x, i) => (avg[i] ? 1 - x / avg[i]! : null));
  const vol = realizedVolSeries(c, A.vol.days);
  // 52 haftalık zirve için yeterli geçmiş yoksa da düşüş anlamlıdır, ama birkaç günlük veriyle gösterme
  const drop = c.length > A.vol.days ? dropSeries(c, A.drop.days) : [];

  const vixBars = closesOf(db, SYMBOLS.vix, until);
  const vix3m = new Map(closesOf(db, SYMBOLS.vix3m, until).map((b) => [b.date, b.close]));
  const curveBars = vixBars.filter((b) => vix3m.get(b.date)).map((b) => ({ date: b.date, ratio: b.close / vix3m.get(b.date)! }));
  // "Üst üste n kapanış": son n değerin en küçüğü sınırı geçmeli
  const steady = curveBars.map((_, i) => (i + 1 < A.curve.closes ? null : Math.min(...curveBars.slice(i + 1 - A.curve.closes, i + 1).map((x) => x.ratio))));

  const make = (key: MarketKey, dates: { date: string }[], values: (number | null)[], shown: number | null) => {
    const levels = alarmLevels(values, A[key].on, A[key].off);
    const at = levelStart(levels);
    return { alarm: { key, value: shown, level: levels.at(-1) ?? 0, since: at == null ? null : dates[at].date } satisfies MarketAlarm, levels };
  };
  const lastBelow = below.at(-1) ?? null;
  const trend = make("trend", bars, below, lastBelow == null ? null : -lastBelow);
  const v = make("vol", bars, vol, vol.at(-1) ?? null);
  const d = make("drop", bars, drop, drop.at(-1) ?? null);
  const curve = make("curve", curveBars, steady, curveBars.at(-1)?.ratio ?? null);

  const overall = trend.levels.map((x, i) => x + v.levels[i]);
  const at = levelStart(overall);
  return {
    asOf: bars.at(-1)?.date ?? null,
    level: lastBelow == null ? null : ((overall.at(-1) ?? 0) as 0 | 1 | 2),
    since: at == null ? null : bars[at].date,
    alarms: [trend.alarm, v.alarm, d.alarm, curve.alarm],
    vix: vixBars.at(-1)?.close ?? null,
  };
}

export const MARKET_LABEL = ["Sakin", "Dikkat", "Yüksek risk"] as const;
export const MARKET_ADVICE = [
  "Bir şey yapman gerekmiyor.",
  "Yeni alımda acele etme, büyük pozisyonlarını ve planlarını gözden geçir.",
  "Yeni alımı beklet, borçla ya da kaldıraçla işlem yapma, büyük pozisyonları planına göre küçültmeyi düşün.",
] as const;

// ── Hisseler ─────────────────────────────────────────────────────────────────

export interface StockDrop {
  ticker: string;
  close: number;
  /** Eldeki en eski alımdan beri en yüksek kapanış ve günü */
  peak: number;
  peakDate: string;
  /** Zirveden düşüş; 0,2 = %20 aşağıda */
  drop: number;
  /** 0 yok, 1 ilk alarm, 2 ve 3 gözden geçirme kademeleri (%35, %50) */
  level: number;
  since: string | null;
  /** İlk alarmın çalacağı kapanış */
  stopPrice: number;
}

/** Kapsamdaki hisselerin elde tutulan en eski lotunun tarihi. */
function heldSince(db: DB, scope: Scope, today: string): Map<string, string> {
  const { txs, shares } = loadLedger(db);
  const brokers = new Set(db.select().from(accounts).all().filter((a) => a.kind === "BROKER_US").map((a) => a.id));
  const out = new Map<string, string>();
  for (const p of replayLedger(txs.filter((t) => brokers.has(t.accountId))).positions.values()) {
    if (p.qty.lte("0.000001") || weightOf(scope, p.accountId, today, shares).isZero()) continue;
    for (const l of p.lots) if (!out.has(p.ticker) || l.date < out.get(p.ticker)!) out.set(p.ticker, l.date);
  }
  return out;
}

export function stockDrops(db: DB, scope: Scope, now: Date = new Date()): StockDrop[] {
  const until = lastDueTradingDay(now);
  const { stop } = korumaSettings(db);
  const out: StockDrop[] = [];
  for (const [ticker, from] of heldSince(db, scope, until)) {
    const bars = closesOf(db, ticker, until, from);
    const last = bars.at(-1);
    if (!last) continue;
    const drops = dropSeries(bars.map((b) => b.close));
    const levels = alarmLevels(drops, [stop, ...STOCK_REVIEW.on], [stop / 2, ...STOCK_REVIEW.off]);
    const at = levelStart(levels);
    const top = bars.reduce((m, b) => (b.close > m.close ? b : m));
    out.push({
      ticker,
      close: last.close,
      peak: top.close,
      peakDate: top.date,
      drop: drops.at(-1)!,
      level: levels.at(-1)!,
      since: at == null ? null : bars[at].date,
      stopPrice: top.close * (1 - stop),
    });
  }
  return out.sort((a, b) => b.drop - a.drop);
}

export interface EarningsSoon {
  ticker: string;
  date: string;
  days: number;
}
export function earningsSoon(tickers: string[], quotes: Map<string, Quote>, now: Date = new Date()): EarningsSoon[] {
  const ny = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: "America/New_York" });
  const today = ny(now);
  const out: EarningsSoon[] = [];
  for (const ticker of tickers) {
    const e = quotes.get(ticker)?.earnings;
    if (!e) continue;
    const date = ny(new Date(e));
    const days = Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000);
    if (days >= 0 && days <= EARNINGS_DAYS) out.push({ ticker, date, days });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.ticker.localeCompare(b.ticker));
}

// ── Bildirim ─────────────────────────────────────────────────────────────────

interface State {
  market: number;
  drop: number;
  stocks: Record<string, number>;
  /** Haber verilmiş bilanço günü */
  earnings: Record<string, string>;
}
const stateOf = (m: MarketRisk, s: StockDrop[]): State => ({
  market: m.level ?? 0,
  drop: m.alarms.find((a) => a.key === "drop")!.level,
  stocks: Object.fromEntries(s.filter((x) => x.level).map((x) => [x.ticker, x.level])),
  earnings: {},
});

/** Piyasa durumunun tek cümlelik gerekçesi. */
export function marketReason(m: MarketRisk): string {
  const by = (k: MarketKey) => m.alarms.find((a) => a.key === k)!;
  const t = by("trend");
  const v = by("vol");
  const d = by("drop");
  const parts: string[] = [];
  if (t.value != null) parts.push(`Nasdaq 200 günlük ortalamasının ${pct(Math.abs(t.value))} ${t.value < 0 ? "altında" : "üstünde"}`);
  if (v.value != null) parts.push(`son 20 günün oynaklığı ${pct(v.value, 0)}`);
  if (d.value != null && d.value >= 0.05) parts.push(`zirvesinden ${pct(d.value)} aşağıda`);
  return parts.join(", ");
}
const panic = (m: MarketRisk) => (m.vix != null && m.vix >= PANIC_VIX ? " VIX 30'un üstünde: geçmişte bu seviyelerden sonraki 12 ay çoğunlukla artıda bitti, panikle satma." : "");

const stockLine = (s: StockDrop, plans: Record<string, string>) => `${s.ticker} zirvesinden ${pct(s.drop, 0)} aşağıda${plans[s.ticker] ? `. Planın: ${plans[s.ticker]}` : ""}`;

/**
 * Yeni açılan alarmları bildirim kutusuna yazar (oradan telefona gider). İlk çalıştırmada zaten açık
 * olanlar tek bildirimde özetlenir. Yazılan bildirim sayısı döner.
 */
export function writeKorumaNotifications(db: DB, quotes: Map<string, Quote> = new Map(), now: Date = new Date()): number {
  const set = korumaSettings(db);
  const market = marketRisk(db, now);
  const stocks = stockDrops(db, { kind: "family" }, now);
  const plans = korumaPlans(db);
  const prev = read<State>(db, STATE);
  const next = stateOf(market, stocks);
  const notes: { title: string; body: string }[] = [];
  const stockNote = (rows: StockDrop[]) => ({
    title: rows.length === 1 ? `${rows[0].ticker} zirvesinden ${pct(rows[0].drop, 0)} düştü` : `${rows.length} hissede kayıp alarmı`,
    body: `${rows.map((r) => stockLine(r, plans)).join(" · ")}${rows.some((r) => !plans[r.ticker]) ? " · Elinde tutma nedenin hâlâ geçerli mi?" : ""}`,
  });

  if (market.level == null && prev) {
    // Veri eksikse önceki durumu koru: veri dönünce aynı alarm yeniden çalmasın
    next.market = prev.market;
    next.drop = prev.drop;
  }
  if (!prev) {
    enablePushKind(db, "koruma");
    const open: string[] = [];
    if (set.market && market.level) open.push(`Nasdaq: ${MARKET_LABEL[market.level]} (${trDay(market.since!)} gününden beri). ${marketReason(market)}`);
    const on = stocks.filter((s) => s.level);
    if (set.stock && on.length) open.push(on.map((s) => stockLine(s, plans)).join(" · "));
    if (open.length) notes.push({ title: "Kayıp alarmları açıldı", body: `Şu an açık olanlar: ${open.join(". ")}` });
  } else {
    if (set.market) {
      if (next.market > prev.market) notes.push({ title: `Nasdaq risk durumu: ${MARKET_LABEL[next.market]}`, body: `${marketReason(market)}. ${MARKET_ADVICE[next.market]}${panic(market)}` });
      else if (prev.market && !next.market) notes.push({ title: "Nasdaq sakinleşti", body: `${marketReason(market)}. Beklettiğin alımları planına göre yeniden düşünebilirsin.` });
      if (next.drop > prev.drop)
        notes.push({ title: `Nasdaq zirvesinden ${pct(MARKET_ALARMS.drop.on[next.drop - 1], 0)} düştü`, body: `Bu bir satış işareti değil, bakma zamanı: nakit payını ve büyük pozisyonlarını gözden geçir.${panic(market)}` });
    }
    const worse = stocks.filter((s) => s.level > (prev.stocks[s.ticker] ?? 0));
    if (set.stock && worse.length) notes.push(stockNote(worse));
  }

  next.earnings = Object.fromEntries(Object.entries(prev?.earnings ?? {}).filter(([, d]) => now.getTime() - Date.parse(d) < 20 * 86_400_000));
  if (set.earnings) {
    // Tarih birkaç gün oynayabilir: aynı bilanço için ikinci kez yazma
    const soon = earningsSoon(stocks.map((s) => s.ticker), quotes, now).filter((e) => !next.earnings[e.ticker]);
    for (const e of soon) next.earnings[e.ticker] = e.date;
    if (soon.length)
      notes.push({
        title: soon.length === 1 ? `${soon[0].ticker} bilançosu yaklaşıyor` : `${soon.length} hissenin bilançosu yaklaşıyor`,
        body: `${soon.map((e) => `${e.ticker} ${trDay(e.date)}`).join(", ")}. Bilanço gecesi fiyat boşlukla açılabilir, zarar durdur emri bunu engellemez; pozisyonun büyüklüğü içine siniyor mu?`,
      });
  }

  db.transaction((tx) => {
    const t = tx as unknown as DB;
    for (const n of notes) addNotification(t, "koruma", n.title, n.body, 0, now);
    write(t, STATE, next);
  });
  return notes.length;
}

/** Günlük eşitlemeden sonra. Bilanço tarihleri alınamazsa öbür alarmlar yine çalışır. */
export async function korumaJob(db: DB, provider: PriceProvider, now: Date = new Date()): Promise<number> {
  const quotes = new Map<string, Quote>();
  const tickers = [...heldSince(db, { kind: "family" }, lastDueTradingDay(now)).keys()];
  if (tickers.length && korumaSettings(db).earnings) {
    try {
      for (const q of await provider.quotes(tickers)) quotes.set(q.ticker, q);
    } catch (e) {
      console.error("bilanço tarihleri alınamadı:", e instanceof Error ? e.message : e);
    }
  }
  return writeKorumaNotifications(db, quotes, now);
}
