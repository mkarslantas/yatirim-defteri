import { and, desc, eq, gte } from "drizzle-orm";
import type { DB } from "./db/client";
import { loadLedger } from "./db/ledger";
import { DbPriceBook } from "./db/pricebook";
import { accounts, appSettings, notifications } from "./db/schema";
import { D, Decimal, GOLD_UNITS, ZERO, addDays, classOf, replayLedger, weightOf, type Currency, type Scope } from "./engine";
import { depositsView } from "./family";
import { money, pct, trDay } from "./format";
import { goldSpread, scopeSeries, setting } from "./snapshots";

/** Bir varlığın bir gündeki fiyat hareketi, kapsamdaki paya göre. */
export interface Mover {
  ticker: string;
  label: string;
  href: string;
  /** Önceki kapanışa göre fiyat değişimi */
  pct: Decimal;
  /** Değer değişimi, TL */
  changeTry: Decimal;
  valueTry: Decimal;
}

const istanbulTodaySafe = (now: Date) => now.toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });

const HREF: Record<string, string> = { stock: "/hisse-portfoy", gold: "/altin", fund: "/fonlar", crypto: "/kripto", bes: "/bes" };

export const tickerLabel = (t: string) =>
  t.startsWith("XAU_") ? (GOLD_UNITS[t]?.label ?? t) : t.startsWith("TEFAS:") ? t.slice(6) : t.endsWith("-USD") ? t.slice(0, -4) : t;

/**
 * `date` günü, bir önceki fiyata göre en çok değer değiştiren varlıklar (TL karşılığı büyükten küçüğe).
 * BES hariç: birim değeri ekstre günleri arasında hesapla yayıldığı için günlük hareketi anlamlı değil.
 */
export function movers(db: DB, scope: Scope, book: DbPriceBook, date: string): Mover[] {
  const ledger = loadLedger(db);
  const ccy = new Map(db.select().from(accounts).all().map((a) => [a.id, a.currency as Currency]));
  const fx = book.fxOn(date)?.v ?? null;
  const result = replayLedger(ledger.txs.filter((t) => t.date <= date));
  const agg = new Map<string, { qty: Decimal; usd: boolean }>();
  for (const p of result.positions.values()) {
    if (classOf(p.ticker) === "bes" || p.qty.isZero()) continue;
    const w = weightOf(scope, p.accountId, date, ledger.shares);
    if (w.isZero()) continue;
    const a = agg.get(p.ticker) ?? { qty: ZERO, usd: ccy.get(p.accountId) === "USD" };
    a.qty = a.qty.plus(p.qty.times(w));
    agg.set(p.ticker, a);
  }
  const out: Mover[] = [];
  for (const [ticker, a] of agg) {
    const now = book.priceOn(ticker, date);
    if (!now || now.date !== date) continue; // o gün fiyatı yok (tatil, hafta sonu)
    const prev = book.priceOn(ticker, addDays(now.date, -1));
    if (!prev || prev.price.isZero()) continue;
    const rate = a.usd ? fx : D(1);
    if (!rate) continue;
    const change = now.price.minus(prev.price);
    if (change.isZero()) continue;
    out.push({
      ticker,
      label: tickerLabel(ticker),
      href: HREF[classOf(ticker)] ?? "/",
      pct: change.div(prev.price),
      changeTry: a.qty.times(change).times(rate),
      valueTry: a.qty.times(now.price).times(rate),
    });
  }
  return out.sort((x, y) => y.changeTry.abs().comparedTo(x.changeTry.abs()));
}

export interface TodayBrief {
  /** Hareketin ait olduğu gün (bugün fiyat yoksa son işlem günü) */
  date: string;
  isToday: boolean;
  movers: Mover[];
}

/** Genel Bakış'taki "Bugün" satırı: bugün hareket yoksa (hafta sonu, tatil) son işlem günü gösterilir. */
export function todayBrief(db: DB, scope: Scope, book: DbPriceBook, today: string): TodayBrief {
  const now = movers(db, scope, book, today);
  if (now.length) return { date: today, isToday: true, movers: now };
  const last = scopeSeries(db, scope, "TRY").at(-1)?.date;
  if (!last) return { date: today, isToday: true, movers: [] };
  return { date: last, isToday: false, movers: movers(db, scope, book, last) };
}

// ── Bildirimler ──────────────────────────────────────────────────────────────

export type NotificationKind = "ozet" | "hareket" | "vade" | "kural" | "midas" | "yedek" | "fiyat" | "hedef" | "bolunme" | "koruma";
export const KIND_LABEL: Record<string, string> = { ozet: "Günlük özet", hareket: "Sert hareket", vade: "Vade", kural: "Kural", midas: "Midas ekstresi", yedek: "Yedek", rapor: "Aylık rapor", fiyat: "Fiyat uyarısı", koruma: "Kayıp alarmı", hedef: "Hedef", bolunme: "Bölünme" };
/** Bir varlık bir günde bu oranı aşarsa "sert hareket" bildirimi yazılır. */
export const SHARP_MOVE = 0.05;


/** Aynı tür ve başlıkta, son `days` gün içinde bildirim yoksa ekler. */
function push(db: DB, kind: NotificationKind, title: string, body: string, days: number, now: Date): boolean {
  const since = new Date(now.getTime() - days * 86_400_000).toISOString();
  const dup = db
    .select({ id: notifications.id })
    .from(notifications)
    .where(and(eq(notifications.kind, kind), eq(notifications.title, title), gte(notifications.createdAt, since)))
    .get();
  if (dup) return false;
  db.insert(notifications).values({ kind, title, body }).run();
  return true;
}

/** Bildirim ekler; aynı tür ve başlıkta son `days` gün içinde bildirim varsa eklemez (0: her zaman ekler). */
export const addNotification = (db: DB, kind: NotificationKind, title: string, body: string, days = 0, now: Date = new Date()) =>
  days > 0 ? push(db, kind, title, body, days, now) : (db.insert(notifications).values({ kind, title, body }).run(), true);

export interface RuleNote {
  label: string;
  detail: string;
}

/** Aşılan kurallar için bildirim (aynı kural 7 günde bir kez). Genel Bakış aile kapsamında açıldığında çağrılır. */
export function writeRuleNotifications(db: DB, violations: RuleNote[], now: Date = new Date()): number {
  let n = 0;
  for (const v of violations) if (push(db, "kural", `Kural aşıldı: ${v.label}`, v.detail, 7, now)) n++;
  return n;
}

/** Deftere işlenen hisse bölünmeleri: adetler değiştiği için kullanıcı bilsin. */
export function writeSplitNotifications(db: DB, splits: { ticker: string; date: string; ratio: string; trades: number }[], now: Date = new Date()): number {
  let n = 0;
  for (const s of splits) {
    const r = D(s.ratio);
    const [title, how] = r.gte(1)
      ? [`${s.ticker}: 1 hisse ${qtyText(r)} hisseye bölündü`, `adedi ${qtyText(r)} ile çarpıldı, fiyatı ${qtyText(r)} ile bölündü`]
      : [`${s.ticker}: ${qtyText(D(1).div(r))} hisse 1 hissede birleşti`, `adedi ${qtyText(D(1).div(r))} ile bölündü, fiyatı ${qtyText(D(1).div(r))} ile çarpıldı`];
    if (push(db, "bolunme", title, `Tarih ${trDay(s.date)}. Bölünmeden önceki ${s.trades} işlemin ${how}; tutarlar değişmedi.`, 30, now)) n++;
  }
  return n;
}

const qtyText = (v: Decimal) => v.toDecimalPlaces(2).toString().replace(".", ",");

/** Yedek hatası bildirimi (aynı başlık günde bir kez). */
export const writeBackupNotification = (db: DB, title: string, body: string, now: Date = new Date()) => push(db, "yedek", title, body, 1, now);

/**
 * Günün bildirimlerini yazar (aile kapsamı): son işlem gününün özeti, sert hareketler ve yaklaşan
 * mevduat vadeleri. Tekrar çalıştırmak güvenlidir: aynı bildirim iki kez yazılmaz.
 */
export function writeNotifications(db: DB, opts: { now?: Date } = {}): number {
  const now = opts.now ?? new Date();
  const today = istanbulTodaySafe(now);
  const scope: Scope = { kind: "family" };
  let n = 0;

  const series = scopeSeries(db, scope, "TRY");
  const last = series.at(-1);
  const prev = series.at(-2);
  if (last && prev) {
    const book = new DbPriceBook(db, goldSpread(db));
    const ms = movers(db, scope, book, last.date);
    const change = last.value.minus(prev.value).minus(last.flow).minus(last.opening);
    const base = prev.value.plus(Decimal.max(last.flow, 0)).plus(last.opening);
    const top = ms.slice(0, 3).map((m) => `${m.label} ${pct(m.pct, 1, true)}`);
    const body = `${money(change, "TRY", 0, true)}${base.gt(0) ? ` (${pct(change.div(base), 2, true)})` : ""} · toplam ${money(last.value, "TRY", 0)}${top.length ? ` · en çok hareket: ${top.join(", ")}` : ""}`;
    if (push(db, "ozet", `Günlük özet · ${trDay(last.date)}`, body, 400, now)) n++;
    for (const m of ms.filter((x) => x.pct.abs().gte(SHARP_MOVE)))
      if (push(db, "hareket", `${m.label} ${pct(m.pct, 1, true)} · ${trDay(last.date)}`, `Portföye etkisi ${money(m.changeTry, "TRY", 0, true)}; pozisyon değeri ${money(m.valueTry, "TRY", 0)}.`, 400, now)) n++;
  }

  const soon = depositsView(db, scope, today).rows.filter((x) => x.daysLeft <= 7 && !x.daily);
  for (const d of soon) {
    // Aynı bankada birden çok mevduat olabilir: başlıkta vade (gerekirse anapara) olmazsa ikincisi tekrar sayılıp yazılmaz
    const twin = soon.some((x) => x !== d && x.accountName === d.accountName && x.maturityDate === d.maturityDate);
    const name = `${d.accountName} · ${trDay(d.maturityDate)}${twin ? ` · ${money(d.principal, d.currency, 0)}` : ""}`;
    const title = d.daysLeft <= 0 ? `Vadesi doldu: ${name}` : `Vade yaklaşıyor: ${name}`;
    const body = `${money(d.principal, d.currency, 0)} · vade ${trDay(d.maturityDate)}${d.daysLeft > 0 ? ` (${d.daysLeft} gün)` : ""}${d.autoRenew ? " · otomatik yenilenir" : " · yenile ya da kapat"}`;
    if (push(db, "vade", title, body, 20, now)) n++;
  }

  db.insert(appSettings).values({ key: "notify_last", value: today }).onConflictDoUpdate({ target: appSettings.key, set: { value: today } }).run();
  return n;
}

/** Bugün bildirim yazıldı mı (sayfa açılışında günde bir kez tetiklemek için). */
export const notifiedToday = (db: DB, now: Date = new Date()) => setting(db, "notify_last") === istanbulTodaySafe(now);

export const unreadCount = (db: DB) => db.select({ id: notifications.id }).from(notifications).where(eq(notifications.read, false)).all().length;
export const listNotifications = (db: DB, limit = 200) => db.select().from(notifications).orderBy(desc(notifications.id)).limit(limit).all();
export const markRead = (db: DB, id: number) => db.update(notifications).set({ read: true }).where(eq(notifications.id, id)).run();
export const markAllRead = (db: DB) => db.update(notifications).set({ read: true }).where(eq(notifications.read, false)).run();
export const clearRead = (db: DB) => db.delete(notifications).where(eq(notifications.read, true)).run();
