import { and, asc, eq, gte, lte } from "drizzle-orm";
import type { DB } from "./db/client";
import { loadLedger } from "./db/ledger";
import { memo } from "./db/memo";
import { DbPriceBook } from "./db/pricebook";
import { accountSnapshots, accounts, benchmarks, cache, cashMovements, notifications, owners, transactions } from "./db/schema";
import {
  ASSET_CLASSES,
  D,
  Decimal,
  GRAMS_PER_TROY_OUNCE,
  ZERO,
  benchmarkChange,
  classOf,
  periodReturn,
  replayLedger,
  sum,
  toDisplay,
  weightOf,
  type AssetClass,
  type Currency,
  type Scope,
  type ScopePoint,
} from "./engine";
import { CLASS_LABELS, KIND_HREF, accountOwnersMap, type OwnerTag } from "./family";
import { istanbulToday } from "./family-write";
import { money, pct } from "./format";
import { scopeKey } from "./prefs";
import { scopeSeries } from "./snapshots";
import { tickerLabel } from "./today";

/**
 * Aylık rapor: bir takvim ayının özeti (aile ya da kişi kapsamı).
 * Ay başı değeri = önceki ayın son değer kaydı; ay sonu = ayın son değer kaydı.
 * Getiri, dönem kartlarıyla aynı formülle hesaplanır (para girişleri getiri sayılmaz).
 */

const MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];

/** "2026-11" → "Kasım 2026" */
export const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1] ?? m} ${m.slice(0, 4)}`;

export const isMonth = (v: string | undefined): v is string => !!v && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);

/** Bir önceki ay: "2026-01" → "2025-12" */
export function prevMonth(m: string): string {
  const y = Number(m.slice(0, 4));
  const mo = Number(m.slice(5, 7));
  return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, "0")}`;
}

export interface Window {
  /** Ay başı değeri olarak kullanılan kayıt (önceki ayın son kaydı; yoksa ayın ilk kaydı) */
  base: number;
  /** Ayın son kaydı */
  end: number;
}

/** Seride ayın penceresi. Ayda hiç kayıt yoksa null. */
export function monthWindow(series: ScopePoint[], month: string): Window | null {
  let base = -1;
  let end = -1;
  for (let i = 0; i < series.length; i++) {
    const m = series[i].date.slice(0, 7);
    if (m < month) base = i;
    else if (m === month) end = i;
  }
  if (end < 0) return null;
  // Defterin ilk ayı: ay başı değeri ayın ilk kaydı
  if (base < 0) base = series.findIndex((p) => p.date.slice(0, 7) === month);
  if (base === end) return null;
  return { base, end };
}

export interface MonthResult {
  vStart: Decimal;
  vEnd: Decimal;
  /** Net dış akış (para girişi +, çıkışı −) */
  netFlow: Decimal;
  openingAdded: Decimal;
  profit: Decimal;
  pct: Decimal;
}

export function monthResult(series: ScopePoint[], w: Window): MonthResult {
  const rows = series.slice(w.base + 1, w.end + 1);
  const vStart = series[w.base].value;
  const vEnd = series[w.end].value;
  const netFlow = sum(rows.map((r) => r.flow));
  const openingAdded = sum(rows.map((r) => r.opening));
  const r = periodReturn({ vStart, vEnd, netFlow, openingAdded });
  return { vStart, vEnd, netFlow, openingAdded, profit: r.profit, pct: r.pct };
}

/** Raporu olan aylar (yeniden eskiye): değer kaydı bulunan ve ay başı değeri hesaplanabilen aylar. */
export function reportMonths(db: DB, scope: Scope): string[] {
  const s = scopeSeries(db, scope, "TRY");
  const ms = [...new Set(s.map((p) => p.date.slice(0, 7)))];
  return ms.filter((m) => monthWindow(s, m)).reverse();
}

/** Varsayılan ay: biten son ay; yoksa içinde bulunulan ay. */
export function defaultMonth(months: string[], today = istanbulToday()): string | null {
  const cur = today.slice(0, 7);
  return months.find((m) => m < cur) ?? months[0] ?? null;
}

export interface ClassRow {
  key: AssetClass;
  label: string;
  color: string;
  href: string;
  start: Decimal;
  end: Decimal;
  shareStart: number;
  shareEnd: number;
}

export interface PersonRow {
  id: string;
  short: string;
  color: string;
  result: MonthResult;
}

export interface AccountMonth {
  id: string;
  name: string;
  href: string;
  owners: OwnerTag[];
  result: MonthResult;
}

export interface AssetMove {
  ticker: string;
  label: string;
  href: string;
  cls: AssetClass;
  /** Ay başından ay sonuna fiyat değişimi */
  pct: Decimal;
  /** Ay sonu değeri, gösterim biriminde */
  value: Decimal;
}

export interface Activity {
  buys: { n: number; amount: Decimal };
  sells: { n: number; amount: Decimal };
  /** Net temettü (stopaj düşülmüş) ve faiz */
  income: Decimal;
}

export interface MonthlyReport {
  month: string;
  label: string;
  /** Ay bitti mi (bitmediyse "şu ana kadar") */
  complete: boolean;
  startDate: string;
  endDate: string;
  currency: Currency;
  main: MonthResult;
  other: MonthResult | null;
  bench: { usdtry: Decimal | null; gold: Decimal | null; ndx: Decimal | null };
  classes: ClassRow[];
  people: PersonRow[];
  accounts: AccountMonth[];
  assets: AssetMove[];
  activity: Activity;
  /** Önceki ayın getirisi (karşılaştırma için) */
  prev: { month: string; pct: Decimal; profit: Decimal } | null;
  /** Yıl başından bu ayın sonuna */
  ytd: { pct: Decimal; profit: Decimal } | null;
}

const shareOf = (parts: Record<AssetClass, Decimal> | undefined, k: AssetClass) => {
  if (!parts) return 0;
  const t = ASSET_CLASSES.reduce((s, c) => s + Math.max(0, parts[c].toNumber()), 0);
  return t > 0 ? Math.max(0, parts[k].toNumber()) / t : 0;
};

/** Ayın raporu; ayda değer kaydı yoksa null. */
export function monthlyReport(db: DB, scope: Scope, currency: Currency, month: string, today = istanbulToday()): MonthlyReport | null {
  return memo(db, `rapor:${scopeKey(scope)}:${currency}:${month}:${today}`, () => buildReport(db, scope, currency, month, today));
}

function buildReport(db: DB, scope: Scope, currency: Currency, month: string, today: string): MonthlyReport | null {
  const other: Currency = currency === "TRY" ? "USD" : "TRY";
  const series = scopeSeries(db, scope, currency);
  const w = monthWindow(series, month);
  if (!w) return null;
  const startDate = series[w.base].date;
  const endDate = series[w.end].date;
  const main = monthResult(series, w);

  const so = scopeSeries(db, scope, other);
  const wo = monthWindow(so, month);
  const otherRes = wo ? monthResult(so, wo) : null;

  // Kıyas: aynı penceredeki dolar, gram altın (TL) ve Nasdaq 100
  const bench = db.select().from(benchmarks).orderBy(asc(benchmarks.date)).all();
  const fxCol = bench.filter((b) => b.usdtry).map((b) => ({ date: b.date, close: b.usdtry! }));
  const goldCol = bench.filter((b) => b.usdtry && b.xauUsd).map((b) => ({ date: b.date, close: D(b.xauUsd!).times(b.usdtry!).div(GRAMS_PER_TROY_OUNCE) }));
  const ndxCol = bench.filter((b) => b.ndxClose).map((b) => ({ date: b.date, close: b.ndxClose! }));

  // Dağılım: ay başı ve ay sonu
  const ps = series[w.base].parts;
  const pe = series[w.end].parts;
  const classes: ClassRow[] = ASSET_CLASSES.map((k) => ({
    key: k,
    ...CLASS_LABELS[k],
    start: ps?.[k] ?? ZERO,
    end: pe?.[k] ?? ZERO,
    shareStart: shareOf(ps, k),
    shareEnd: shareOf(pe, k),
  })).filter((c) => c.shareStart > 0.0005 || c.shareEnd > 0.0005);
  classes.sort((a, b) => b.shareEnd - a.shareEnd);

  // Kişiler (aile kapsamında)
  const people: PersonRow[] = [];
  if (scope.kind === "family")
    for (const o of db.select().from(owners).orderBy(asc(owners.sort)).all()) {
      const s = scopeSeries(db, { kind: "owner", ownerId: o.id }, currency);
      const ow = monthWindow(s, month);
      if (ow) people.push({ id: o.id, short: o.short, color: o.color, result: monthResult(s, ow) });
    }

  const accs = accountMonths(db, scope, currency, startDate, endDate);
  const assets = assetMoves(db, scope, currency, startDate, endDate);
  const activity = activityBetween(db, scope, currency, `${month}-01`, `${month}-31`);

  // Önceki ay ve yıl başından
  const pm = prevMonth(month);
  const pw = monthWindow(series, pm);
  const pr = pw ? monthResult(series, pw) : null;
  let ytd: MonthlyReport["ytd"] = null;
  const yStart = series.reduce((idx, p, i) => (p.date < `${month.slice(0, 4)}-01-01` ? i : idx), -1);
  const yw = { base: yStart >= 0 ? yStart : 0, end: w.end };
  if (yw.base < yw.end) {
    const r = monthResult(series, yw);
    ytd = { pct: r.pct, profit: r.profit };
  }

  return {
    month,
    label: monthLabel(month),
    complete: month < today.slice(0, 7),
    startDate,
    endDate,
    currency,
    main,
    other: otherRes,
    bench: {
      usdtry: benchmarkChange(fxCol, startDate, endDate),
      gold: benchmarkChange(goldCol, startDate, endDate),
      ndx: benchmarkChange(ndxCol, startDate, endDate),
    },
    classes,
    people,
    accounts: accs,
    assets,
    activity,
    prev: pr && { month: pm, pct: pr.pct, profit: pr.profit },
    ytd,
  };
}

/** Hesap bazında ayın getirisi, kapsamdaki paya göre ve gösterim biriminde. */
function accountMonths(db: DB, scope: Scope, display: Currency, startDate: string, endDate: string): AccountMonth[] {
  const { shares } = loadLedger(db);
  const fx = new DbPriceBook(db).fx.map((r) => ({ date: r.date, rate: r.v }));
  const rows = db
    .select()
    .from(accountSnapshots)
    .where(and(gte(accountSnapshots.date, startDate), lte(accountSnapshots.date, endDate)))
    .orderBy(asc(accountSnapshots.date))
    .all();
  const byAcc = new Map<string, ScopePoint[]>();
  for (const r of rows) {
    const wgt = weightOf(scope, r.accountId, r.date, shares);
    if (wgt.isZero()) continue;
    if (r.currency !== display && !fx.some((f) => f.date <= r.date)) continue;
    const conv = (v: string) => wgt.times(toDisplay(v, r.currency, display, r.date, fx));
    const list = byAcc.get(r.accountId) ?? [];
    list.push({ date: r.date, value: conv(r.valueNative), flow: conv(r.netExternalFlowNative), opening: conv(r.openingAddedNative) });
    byAcc.set(r.accountId, list);
  }
  const meta = new Map(db.select().from(accounts).all().map((a) => [a.id, a]));
  const ownersMap = accountOwnersMap(db, endDate);
  const out: AccountMonth[] = [];
  for (const [id, pts] of byAcc) {
    const a = meta.get(id);
    if (!a || !pts.length) continue;
    // Hesap ay içinde açıldıysa ilk kaydı "sıfırdan" başlar: tüm değeri açılış/akış olarak sayılır
    const series = pts[0].date === startDate ? pts : [{ date: startDate, value: ZERO, flow: ZERO, opening: ZERO }, ...pts];
    const r = monthResult(series, { base: 0, end: series.length - 1 });
    if (r.vStart.isZero() && r.vEnd.isZero()) continue;
    out.push({ id, name: a.name, href: KIND_HREF[a.kind] ?? "/hesaplar", owners: ownersMap.get(id) ?? [], result: r });
  }
  return out.sort((x, y) => y.result.profit.comparedTo(x.result.profit));
}

/** Ay sonunda elde olan varlıkların ay içindeki fiyat değişimi (BES ve nakit hariç). */
function assetMoves(db: DB, scope: Scope, display: Currency, startDate: string, endDate: string): AssetMove[] {
  const ledger = loadLedger(db);
  const book = new DbPriceBook(db);
  const ccy = new Map(db.select().from(accounts).all().map((a) => [a.id, a.currency as Currency]));
  const fx = book.fx.map((r) => ({ date: r.date, rate: r.v }));
  const held = replayLedger(ledger.txs.filter((t) => t.date <= endDate));
  const agg = new Map<string, { qty: Decimal; ccy: Currency }>();
  for (const p of held.positions.values()) {
    if (p.qty.isZero() || classOf(p.ticker) === "bes") continue;
    const wgt = weightOf(scope, p.accountId, endDate, ledger.shares);
    if (wgt.isZero()) continue;
    const a = agg.get(p.ticker) ?? { qty: ZERO, ccy: ccy.get(p.accountId) ?? "USD" };
    a.qty = a.qty.plus(p.qty.times(wgt));
    agg.set(p.ticker, a);
  }
  const out: AssetMove[] = [];
  for (const [ticker, a] of agg) {
    const end = book.priceOn(ticker, endDate);
    const start = book.priceOn(ticker, startDate);
    if (!end || !start || start.price.isZero()) continue;
    if (!fx.length && a.ccy !== display) continue;
    const cls = classOf(ticker);
    out.push({
      ticker,
      label: tickerLabel(ticker),
      href: CLASS_LABELS[cls]?.href ?? "/",
      cls,
      pct: end.price.div(start.price).minus(1),
      value: toDisplay(a.qty.times(end.price), a.ccy, display, endDate, fx),
    });
  }
  return out.sort((x, y) => y.pct.comparedTo(x.pct));
}

/** İki gün arasındaki (ikisi de dahil) alım-satım ve gelir hareketleri. */
export function activityBetween(db: DB, scope: Scope, display: Currency, from: string, to: string): Activity {
  const { shares } = loadLedger(db);
  const fx = new DbPriceBook(db).fx.map((r) => ({ date: r.date, rate: r.v }));
  const accs = db.select().from(accounts).all();
  const ccy = new Map(accs.map((a) => [a.id, a.currency as Currency]));
  // BES'te devlet katkısı INTEREST satırı olarak yatar: gelir değil, birikime eklenen para
  const bes = new Set(accs.filter((a) => a.kind === "BES").map((a) => a.id));
  const conv = (v: Decimal, c: Currency, date: string) => (c === display ? v : fx.length ? toDisplay(v, c, display, date, fx) : ZERO);
  const act: Activity = { buys: { n: 0, amount: ZERO }, sells: { n: 0, amount: ZERO }, income: ZERO };
  for (const t of db.select().from(transactions).where(and(gte(transactions.date, from), lte(transactions.date, to))).all()) {
    if (t.type === "OPEN" || classOf(t.ticker) === "bes") continue;
    const wgt = weightOf(scope, t.accountId, t.date, shares);
    if (wgt.isZero()) continue;
    const amt = conv(D(t.qty).times(t.price).times(wgt), ccy.get(t.accountId) ?? "USD", t.date);
    const side = t.type === "BUY" ? act.buys : act.sells;
    side.n++;
    side.amount = side.amount.plus(amt);
  }
  for (const c of db.select().from(cashMovements).where(and(gte(cashMovements.date, from), lte(cashMovements.date, to))).all()) {
    const sign = c.type === "DIVIDEND" || c.type === "INTEREST" ? 1 : c.type === "WITHHOLDING_TAX" ? -1 : 0;
    if (!sign || bes.has(c.accountId)) continue;
    const wgt = weightOf(scope, c.accountId, c.date, shares);
    if (wgt.isZero()) continue;
    act.income = act.income.plus(conv(D(c.amount).times(wgt).times(sign), c.currency, c.date));
  }
  return act;
}

// ── Claude yorumu (isteğe bağlı) ─────────────────────────────────────────────

export const commentKey = (scope: Scope, month: string) => `rapor-yorum:${scopeKey(scope)}:${month}`;

export interface StoredComment {
  text: string;
  at: string;
  unverified: string[];
}

export function getComment(db: DB, scope: Scope, month: string): StoredComment | null {
  const row = db.select().from(cache).where(eq(cache.key, commentKey(scope, month))).get();
  if (!row) return null;
  try {
    return JSON.parse(row.valueJson) as StoredComment;
  } catch {
    return null;
  }
}

export function saveComment(db: DB, scope: Scope, month: string, c: StoredComment) {
  const v = { key: commentKey(scope, month), valueJson: JSON.stringify(c), expiresAt: "9999-12-31" };
  db.insert(cache).values(v).onConflictDoUpdate({ target: cache.key, set: { valueJson: v.valueJson, expiresAt: v.expiresAt } }).run();
}

const r2 = (d: Decimal) => d.toDecimalPlaces(2).toNumber();
const p4 = (d: Decimal) => d.toDecimalPlaces(4).toNumber();

/** Claude'a gönderilen özet: yalnız raporda görünen sayılar (yuvarlanmış). */
export function commentPayload(r: MonthlyReport) {
  const res = (x: MonthResult) => ({ ayBasi: r2(x.vStart), aySonu: r2(x.vEnd), netParaGirisi: r2(x.netFlow.plus(x.openingAdded)), getiri: r2(x.profit), getiriOrani: p4(x.pct) });
  return {
    ay: r.label,
    tamamlandi: r.complete,
    birim: r.currency,
    toplam: res(r.main),
    digerBirim: r.other && { birim: r.currency === "TRY" ? "USD" : "TRY", ...res(r.other) },
    kiyas: { dolar: r.bench.usdtry && p4(r.bench.usdtry), gramAltin: r.bench.gold && p4(r.bench.gold), nasdaq100: r.bench.ndx && p4(r.bench.ndx) },
    oncekiAy: r.prev && { ay: monthLabel(r.prev.month), getiriOrani: p4(r.prev.pct) },
    yilBasindan: r.ytd && { getiriOrani: p4(r.ytd.pct), getiri: r2(r.ytd.profit) },
    dagilim: r.classes.map((c) => ({ sinif: c.label, payAyBasi: p4(D(c.shareStart)), payAySonu: p4(D(c.shareEnd)) })),
    kisiler: r.people.map((p) => ({ kisi: p.short, aySonu: r2(p.result.vEnd), getiri: r2(p.result.profit), getiriOrani: p4(p.result.pct) })),
    enCokYukselen: r.assets.slice(0, 3).map((a) => ({ varlik: a.label, degisim: p4(a.pct) })),
    enCokDusen: r.assets.slice(-3).reverse().filter((a) => a.pct.lt(0)).map((a) => ({ varlik: a.label, degisim: p4(a.pct) })),
    hareketler: { alimSayisi: r.activity.buys.n, alimTutari: r2(r.activity.buys.amount), satisSayisi: r.activity.sells.n, satisTutari: r2(r.activity.sells.amount), temettuFaiz: r2(r.activity.income) },
  };
}

export const COMMENT_SYSTEM = `Bir ailenin aylık yatırım raporuna kısa bir yorum yazıyorsun.
Kurallar:
- Türkçe, sade, sıcak bir dil; 3–5 cümle, tek paragraf. Okuyan finans uzmanı değil.
- "Al", "sat" gibi tavsiye verme; ayı betimle: ne oldu, getiriyi ne sürükledi, kıyaslarla nasıl.
- Para girişini getiriyle karıştırma: toplamdaki artışın ne kadarı getiri, ne kadarı yeni para, onu ayır.
- Yalnız verilen JSON'daki sayıları kullan; yeni sayı hesaplama. Yuvarlayabilirsin.
- Oranlar kesir: 0.0337 → "%3,37". Tutarlar "birim" alanındaki para biriminde; Türk sayı biçimi (1.234 ₺, 1.234 $).
- "tamamlandi" false ise ay sürüyor, "şu ana kadar" de.
- Başlık, madde işareti ya da tavsiye notu yazma.`;

// ── Ay sonu bildirimi ────────────────────────────────────────────────────────

/**
 * Yeni ayın ilk değer kaydı yazılınca biten ayın raporu için bildirim (aile kapsamı, TL).
 * Aynı ay için bir kez yazılır; tekrar çalıştırmak güvenlidir.
 */
export function writeMonthNotification(db: DB, now: Date = new Date()): boolean {
  const today = now.toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
  const scope: Scope = { kind: "family" };
  const series = scopeSeries(db, scope, "TRY");
  const last = series.at(-1);
  if (!last) return false;
  // Yalnız içinde bulunulan ayın ilk değer kaydı yazıldıysa: biten ayın son kaydı artık kesin
  if (last.date.slice(0, 7) !== today.slice(0, 7)) return false;
  const month = prevMonth(today.slice(0, 7));
  const r = monthlyReport(db, scope, "TRY", month, today);
  if (!r) return false;
  const title = `${r.label} raporu hazır`;
  if (db.select({ id: notifications.id }).from(notifications).where(and(eq(notifications.kind, "rapor"), eq(notifications.title, title))).get()) return false;
  const flowIn = r.main.netFlow.plus(r.main.openingAdded);
  const body = `Ayın getirisi ${money(r.main.profit, "TRY", 0, true)} (${pct(r.main.pct, 2, true)}) · ay sonu toplam ${money(r.main.vEnd, "TRY", 0)}${flowIn.isZero() ? "" : ` · yeni para ${money(flowIn, "TRY", 0, true)}`}. Ayrıntı Diğer › Aylık rapor sayfasında.`;
  db.insert(notifications).values({ kind: "rapor", title, body }).run();
  return true;
}
