import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { SYMBOLS, type Quote } from "./data/provider";
import { isExchangeTicker } from "./data/sync";
import type { DB } from "./db/client";
import { notifications, priceAlerts } from "./db/schema";
import { D, Decimal, GOLD_UNITS, goldUnitTry, gramGoldTry } from "./engine";
import { pct } from "./format";
import { parseTrNumber } from "./number-input";
import { goldSpread, scopeSeries } from "./snapshots";
import { tickerLabel } from "./today";

/** Aile portföyünün TL toplamı için hedef ("toplam 10 milyon ₺'yi geçince"). */
export const FAMILY_TOTAL = "AILE_TOPLAM";

export type AlertCcy = "TRY" | "USD";
export type Direction = "up" | "down";
export type PriceAlert = typeof priceAlerts.$inferSelect;

/** Formdaki hızlı seçimler: piyasa göstergeleri ve altın. */
export const QUICK_PICKS: { ticker: string; label: string }[] = [
  { ticker: "XAU_GRAM", label: "Gram altın" },
  { ticker: "XAU_CEYREK", label: "Çeyrek altın" },
  { ticker: SYMBOLS.usdtry, label: "Dolar/TL" },
  { ticker: SYMBOLS.gold, label: "Ons altın" },
  { ticker: SYMBOLS.ndx, label: "Nasdaq 100" },
  { ticker: SYMBOLS.spx, label: "S&P 500" },
  { ticker: FAMILY_TOTAL, label: "Aile toplamı" },
];

const SPECIAL_LABEL: Record<string, string> = {
  [SYMBOLS.usdtry]: "Dolar/TL",
  [SYMBOLS.gold]: "Ons altın",
  [SYMBOLS.ndx]: "Nasdaq 100",
  [SYMBOLS.spx]: "S&P 500",
  [SYMBOLS.ixic]: "Nasdaq",
  [FAMILY_TOTAL]: "Aile toplamı",
  XAU_GRAM: "Gram altın",
};

export const alertLabel = (t: string) => SPECIAL_LABEL[t] ?? tickerLabel(t);

/** Uyarının izlenebilir olup olmadığı: Yahoo sembolü, altın birimi ya da aile toplamı (TEFAS / BES yok). */
export const alertable = (t: string) => t === FAMILY_TOTAL || t in GOLD_UNITS || (isExchangeTicker(t) && t.length > 0);

/** Uyarılar için sağlayıcıdan istenecek semboller. */
export function quoteTickersFor(tickers: string[]): string[] {
  const out = new Set<string>();
  for (const t of tickers) {
    if (t === FAMILY_TOTAL) continue;
    if (t.startsWith("XAU_")) {
      out.add(SYMBOLS.gold);
      out.add(SYMBOLS.usdtry);
    } else out.add(t);
  }
  return [...out].sort();
}

const quoteCcy = (t: string, q: Quote | undefined): AlertCcy => {
  const c = q?.currency?.toUpperCase();
  if (c === "TRY" || c === "USD") return c;
  return t.endsWith(".IS") || t.endsWith("TRY=X") ? "TRY" : "USD";
};

/** Fiyat alınamadığında gösterim için para birimi tahmini. */
export const guessCcy = (t: string): AlertCcy => (t === FAMILY_TOTAL || t.startsWith("XAU_") ? "TRY" : quoteCcy(t, undefined));

export interface AlertPrice {
  price: Decimal;
  ccy: AlertCcy;
  /** Aile toplamı: son değer kaydının günü (canlı değil) */
  asOf?: string;
}

/** Bir uyarı sembolünün şu anki fiyatı. Fiyat yoksa null. */
export function alertPrice(db: DB, ticker: string, quotes: Map<string, Quote>, spread?: Decimal.Value): AlertPrice | null {
  if (ticker === FAMILY_TOTAL) {
    const last = scopeSeries(db, { kind: "family" }, "TRY").at(-1);
    return last ? { price: last.value, ccy: "TRY", asOf: last.date } : null;
  }
  if (ticker.startsWith("XAU_")) {
    const oz = quotes.get(SYMBOLS.gold);
    const fx = quotes.get(SYMBOLS.usdtry);
    if (!oz || !fx || !GOLD_UNITS[ticker]) return null;
    return { price: goldUnitTry(ticker, gramGoldTry(oz.last, fx.last, spread ?? goldSpread(db))), ccy: "TRY" };
  }
  const q = quotes.get(ticker);
  if (!q || !Number.isFinite(q.last)) return null;
  return { price: D(q.last), ccy: quoteCcy(ticker, q) };
}

/** Fiyat biçimi: küçük değerlerde daha çok basamak. */
export function fmtPrice(v: Decimal.Value, ccy: AlertCcy): string {
  const n = D(v).toNumber();
  const digits = Math.abs(n) >= 1000 ? 0 : Math.abs(n) >= 10 ? 2 : 4;
  return `${new Intl.NumberFormat("tr-TR", { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n)} ${ccy === "USD" ? "$" : "₺"}`;
}

/**
 * Seviye girdisi: "350", "1.250,5", "4250.75" ya da yüzde ("%-10", "+5%", "-10 %"): yüzde şu anki
 * fiyata göre seviyeye çevrilir. Geçersizse null.
 */
export function parseLevel(raw: string, current: Decimal | null): Decimal | null {
  const s = raw.trim().replace(/\s/g, "").replace("−", "-");
  if (!s) return null;
  const isPct = s.includes("%");
  const [, sign, digits] = s.replace("%", "").match(/^([+-]?)(.*)$/)!;
  const n = parseTrNumber(digits);
  if (n === null) return null;
  const v = sign === "-" ? D(n).neg() : D(n);
  if (isPct) {
    if (!current || v.lte(-100)) return null;
    return current.times(D(1).plus(v.div(100)));
  }
  return v.gt(0) ? v : null;
}

export interface NewAlert {
  ticker: string;
  level: Decimal;
  /** Verilmezse şu anki fiyata göre seçilir: seviye fiyatın üstündeyse "çıkınca", altındaysa "inince". */
  direction?: Direction;
  current?: Decimal | null;
  note?: string | null;
}

export function addAlert(db: DB, a: NewAlert): number {
  const ticker = a.ticker.trim().toUpperCase();
  if (!alertable(ticker)) throw new Error("Bu sembol için uyarı kurulamaz (TEFAS ve BES fiyatları günlük girilir).");
  if (!a.level.gt(0)) throw new Error("Seviye sıfırdan büyük olmalı.");
  const direction = a.direction ?? (a.current ? (a.level.gte(a.current) ? "up" : "down") : null);
  if (!direction) throw new Error("Şu anki fiyat alınamadı: yönü (çıkınca / inince) seç.");
  const row = db
    .insert(priceAlerts)
    .values({ ticker, direction, level: a.level.toString(), basePrice: a.current?.toString() ?? null, note: a.note?.trim() || null })
    .returning({ id: priceAlerts.id })
    .get();
  return row.id;
}

export const listAlerts = (db: DB): PriceAlert[] => db.select().from(priceAlerts).orderBy(asc(priceAlerts.triggeredAt), desc(priceAlerts.id)).all();
export const activeAlerts = (db: DB): PriceAlert[] => db.select().from(priceAlerts).where(isNull(priceAlerts.triggeredAt)).all();
export const deleteAlert = (db: DB, id: number) => db.delete(priceAlerts).where(eq(priceAlerts.id, id)).run();

/** Tetiklenmiş uyarıyı yeniden kurar: yön, seviyenin şimdiki fiyata göre konumundan yeniden seçilir. */
export function rearmAlert(db: DB, id: number, current: Decimal | null) {
  const a = db.select().from(priceAlerts).where(eq(priceAlerts.id, id)).get();
  if (!a) return;
  const level = D(a.level);
  const direction: Direction = current ? (level.gte(current) ? "up" : "down") : (a.direction as Direction);
  db.update(priceAlerts)
    .set({ triggeredAt: null, triggeredPrice: null, direction, basePrice: current?.toString() ?? a.basePrice })
    .where(eq(priceAlerts.id, id))
    .run();
}

export const crossed = (dir: Direction, price: Decimal, level: Decimal) => (dir === "up" ? price.gte(level) : price.lte(level));

/** Seviyeye kalan uzaklık, şimdiki fiyata göre (0,05 = %5 yukarıda). */
export const distance = (level: Decimal.Value, price: Decimal.Value) => D(level).div(price).minus(1);

export interface Fired {
  id: number;
  title: string;
  body: string;
}

/**
 * Aktif uyarıları verilen fiyatlarla dener; seviyeyi geçenleri tetiklenmiş işaretler ve bildirim
 * kutusuna "fiyat" (aile toplamı için "hedef") bildirimi yazar. Fiyatı olmayan uyarı beklemede kalır.
 */
export function checkAlerts(db: DB, quotes: Map<string, Quote>, now: Date = new Date()): Fired[] {
  const fired: Fired[] = [];
  const spread = goldSpread(db);
  for (const a of activeAlerts(db)) {
    const p = alertPrice(db, a.ticker, quotes, spread);
    if (!p) continue;
    const level = D(a.level);
    const dir = a.direction as Direction;
    if (!crossed(dir, p.price, level)) continue;
    const label = alertLabel(a.ticker);
    const verb = dir === "up" ? "üstüne çıktı" : "altına indi";
    const title = `${label} ${fmtPrice(level, p.ccy)} ${verb}`;
    const parts = [`Şu an ${fmtPrice(p.price, p.ccy)}`];
    if (a.basePrice) {
      const base = D(a.basePrice);
      if (base.gt(0)) parts.push(`kurulduğunda ${fmtPrice(base, p.ccy)} (${pct(p.price.div(base).minus(1), 1, true)})`);
    }
    if (p.asOf) parts.push(`${p.asOf} kapanışı`);
    if (a.note) parts.push(a.note);
    const body = parts.join(" · ");
    db.transaction((tx) => {
      tx.update(priceAlerts).set({ triggeredAt: now.toISOString(), triggeredPrice: p.price.toString() }).where(and(eq(priceAlerts.id, a.id), isNull(priceAlerts.triggeredAt))).run();
      tx.insert(notifications).values({ kind: a.ticker === FAMILY_TOTAL ? "hedef" : "fiyat", title, body }).run();
    });
    fired.push({ id: a.id, title, body });
  }
  return fired;
}
