import { and, eq, inArray, isNull, like, max, min } from "drizzle-orm";
import type { DB } from "./db/client";
import { corporateActions, appSettings, priceAlerts, priceBars, transactions } from "./db/schema";
import type { Bar, PriceProvider } from "./data/provider";
import { D, Decimal, addDays, isCrypto, nyDate } from "./engine";
import { audit } from "./ledger-write";
import { splitFactor, type Split } from "./splits-ratio";

/** Defterde uygulanan bölünme (rapor ve bildirim için). */
export interface AppliedSplit {
  ticker: string;
  date: string;
  ratio: string;
  /** Adedi ve fiyatı düzeltilen işlem sayısı */
  trades: number;
}

/** Bölünebilen semboller: ABD hisse ve ETF'leri (altın, fon, BES, kripto, kur ve endeksler değil). */
export const canSplit = (t: string) => /^[A-Z][A-Z0-9.-]*$/.test(t) && !isCrypto(t) && !t.startsWith("XAU_");

/** Yeniden çekilen kapanış kayıtlıdan bu kadar farklıysa fiyat geçmişi bölünmeye göre düzeltilmiştir. */
const BAR_DIFF = 0.03;
/** Fiyat geçmişi değişti ama sağlayıcı bölünme listelemiyorsa bu kadar gün daha sorulur. */
const PENDING_DAYS = 14;
/** Bundan küçük oranlarda (ör. 5'e 4) işlem fiyatına bakarak karar verilemez; 3'e 2 ve üstü ayırt edilir. */
const MIN_LOG = Math.log(1.45);

const checkedKey = (t: string) => `split_check:${t}`;
const pendingKey = (t: string) => `split_pending:${t}`;
const read = (db: DB, key: string) => db.select().from(appSettings).where(eq(appSettings.key, key)).get()?.value;
const write = (db: DB, key: string, value: string) =>
  db.insert(appSettings).values({ key, value }).onConflictDoUpdate({ target: appSettings.key, set: { value } }).run();
const drop = (db: DB, key: string) => db.delete(appSettings).where(eq(appSettings.key, key)).run();

/** Deftere işlenmiş bölünmeler. */
export const knownSplits = (db: DB, ticker: string): Split[] =>
  db
    .select()
    .from(corporateActions)
    .where(and(eq(corporateActions.ticker, ticker), eq(corporateActions.kind, "SPLIT")))
    .all()
    .flatMap((a) => (a.ratio ? [{ date: a.date, ratio: a.ratio }] : []))
    .sort((a, b) => a.date.localeCompare(b.date));

/** Yeniden çekilen günlerin kapanışı kayıtlıdan belirgin farklı mı (sağlayıcı geçmişi bölünmeye göre düzeltmiş). */
export function barsRescaled(db: DB, ticker: string, bars: Bar[]): boolean {
  if (!bars.length) return false;
  const stored = new Map(
    db
      .select({ d: priceBars.date, c: priceBars.close })
      .from(priceBars)
      .where(and(eq(priceBars.ticker, ticker), inArray(priceBars.date, bars.map((b) => b.date))))
      .all()
      .map((r) => [r.d, Number(r.c)]),
  );
  return bars.some((b) => {
    const old = stored.get(b.date);
    return !!old && Math.abs(b.close / old - 1) > BAR_DIFF;
  });
}

/** Sembolün işlemleri arasında bölünme denetiminden geçmemiş olan (yeni eklenen) var mı ya da sonuç bekleniyor mu. */
export function needsSplitCheck(db: DB, ticker: string): boolean {
  if (read(db, pendingKey(ticker))) return true;
  const last = db.select({ m: max(transactions.id) }).from(transactions).where(eq(transactions.ticker, ticker)).get()?.m ?? 0;
  return last > Number(read(db, checkedKey(ticker)) ?? 0);
}

/** Sembolün bütün işlemleri denetlenmiş sayılır (içe aktarma bölünmeleri kendisi uygular). */
export function markSplitChecked(db: DB, ticker: string) {
  const last = db.select({ m: max(transactions.id) }).from(transactions).where(eq(transactions.ticker, ticker)).get()?.m;
  if (last) write(db, checkedKey(ticker), String(last));
}

/** Sağlayıcının bölünme listesi: yalnız adedi değiştiren ve gerçekleşmiş olanlar, eskiden yeniye. */
export async function fetchSplits(provider: PriceProvider, ticker: string, from: string, now = new Date()): Promise<Split[]> {
  const today = nyDate(now);
  const list = (await provider.splits?.(ticker, from)) ?? [];
  return list.filter((s) => s.date <= today && splitFactor(s.ratio)).sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Bir sembolün bölünmelerini sağlayıcıdan alıp deftere işler: bölünmeden önceki işlemlerin adedi oranla çarpılır,
 * fiyatı orana bölünür (tutar değişmez); fiyat geçmişi baştan çekilir, çünkü sağlayıcı geçmiş kapanışları da
 * düzeltir. Her bölünme bir kez uygulanır. Ağ hatasında hiçbir şey yazılmaz, hata çağırana gider.
 */
export async function checkSplits(
  db: DB,
  provider: PriceProvider,
  ticker: string,
  opts: { save: (t: DB, bars: Bar[]) => void; rescaled?: boolean; list?: Split[]; now?: Date },
): Promise<AppliedSplit[]> {
  const now = opts.now ?? new Date();
  const firstTx = db.select({ d: min(transactions.date) }).from(transactions).where(eq(transactions.ticker, ticker)).get()?.d;
  if (!firstTx) return [];
  const list = opts.list ?? (await fetchSplits(provider, ticker, firstTx, now));
  const known = new Set(knownSplits(db, ticker).map((s) => s.date));
  const fresh = list.filter((s) => !known.has(s.date));
  let bars: Bar[] = [];
  if (fresh.length || opts.rescaled) {
    const firstBar = db.select({ d: min(priceBars.date) }).from(priceBars).where(eq(priceBars.ticker, ticker)).get()?.d;
    const from = addDays(firstTx, -5);
    bars = await provider.history(ticker, firstBar && firstBar < from ? firstBar : from);
  }
  return db.transaction((tx) => {
    const t = tx as unknown as DB;
    if (bars.length) opts.save(t, bars);
    const applied = applySplits(t, ticker, list);
    // Geçmiş düzeltilmiş ama bölünme listede yok: birkaç gün daha sor (liste geç güncellenebilir)
    const since = read(t, pendingKey(ticker));
    if (fresh.length) drop(t, pendingKey(ticker));
    else if (opts.rescaled && !since) write(t, pendingKey(ticker), nyDate(now));
    else if (since && since < addDays(nyDate(now), -PENDING_DAYS)) drop(t, pendingKey(ticker));
    markSplitChecked(t, ticker);
    return applied;
  });
}

const register = (db: DB, ticker: string, s: Split) =>
  db.insert(corporateActions).values({ date: s.date, ticker, kind: "SPLIT", ratio: s.ratio, note: "fiyat sağlayıcısından" }).run();

/** İşlemleri düzeltmeden kaydeder: içe aktarma satırları zaten bölünmeye göre düzeltilmiş yazar. */
export function registerSplits(db: DB, ticker: string, list: Split[]) {
  const known = new Set(knownSplits(db, ticker).map((s) => s.date));
  for (const s of list) if (!known.has(s.date)) register(db, ticker, s);
  markSplitChecked(db, ticker);
}

/**
 * Listedeki bölünmeleri işlemlere uygular ve kaydeder. Bir işlem yalnız bir kez değerlendirilir: ya bölünme
 * yeni kaydedilirken ya da işlem kayıtlı bir bölünmeden sonra eklendiğinde.
 */
function applySplits(db: DB, ticker: string, list: Split[]): AppliedSplit[] {
  const known = new Set(knownSplits(db, ticker).map((s) => s.date));
  const checked = Number(read(db, checkedKey(ticker)) ?? 0);
  const closes = new Map(db.select({ d: priceBars.date, c: priceBars.close }).from(priceBars).where(eq(priceBars.ticker, ticker)).all().map((r) => [r.d, Number(r.c)]));
  const closeOn = (date: string) => {
    for (let i = 0; i < 7; i++) {
      const c = closes.get(addDays(date, -i));
      if (c) return c;
    }
    return null;
  };
  const hits = new Map<string, number>();
  for (const x of db.select().from(transactions).where(eq(transactions.ticker, ticker)).all()) {
    const due = list.filter((s) => s.date > x.date && (!known.has(s.date) || x.id > checked));
    if (!due.length) continue;
    const entered = nyDate(new Date(x.createdAt));
    // Bölünmeden önce girilmiş kayıt eski adetledir. Sonradan girilenler için fiyata bakılır.
    const sure = due.filter((s) => s.date > entered);
    const unsure = due.filter((s) => s.date <= entered);
    const use = [...sure, ...guess(unsure, x, sure, closeOn(x.date))];
    const f = use.reduce((a, s) => a.times(splitFactor(s.ratio)!), D(1));
    if (f.eq(1)) continue;
    const after = db
      .update(transactions)
      .set({ qty: D(x.qty).times(f).toDecimalPlaces(10).toString(), price: D(x.price).div(f).toDecimalPlaces(10).toString() })
      .where(eq(transactions.id, x.id))
      .returning()
      .get();
    audit(db, "transactions", x.id, "UPDATE", x, after, "split");
    for (const s of use) hits.set(s.date, (hits.get(s.date) ?? 0) + 1);
  }
  const out: AppliedSplit[] = [];
  for (const s of list) {
    const n = hits.get(s.date) ?? 0;
    if (!known.has(s.date)) {
      register(db, ticker, s);
      const f = splitFactor(s.ratio)!;
      for (const a of db.select().from(priceAlerts).where(and(eq(priceAlerts.ticker, ticker), isNull(priceAlerts.triggeredAt))).all()) {
        if (nyDate(new Date(a.createdAt)) >= s.date) continue;
        const div = (v: string) => D(v).div(f).toDecimalPlaces(4).toString();
        db.update(priceAlerts).set({ level: div(a.level), basePrice: a.basePrice && div(a.basePrice) }).where(eq(priceAlerts.id, a.id)).run();
      }
    }
    if (n) out.push({ ticker, date: s.date, ratio: splitFactor(s.ratio)!.toDecimalPlaces(6).toString(), trades: n });
  }
  return out;
}

/**
 * Bölünmeden sonra girilmiş eski tarihli alım/satım o günün gerçek fiyatıyla mı yazılmış, düzeltilmiş fiyatla mı?
 * O günün (düzeltilmiş) kapanışına göre en yakın olan seçilir. "Zaten vardı" kayıtlarında bugünkü adet girilir.
 */
function guess(splits: Split[], x: { type: string; price: string }, sure: Split[], close: number | null): Split[] {
  if (!splits.length || x.type === "OPEN" || !close) return [];
  const base = sure.reduce((a, s) => a.times(splitFactor(s.ratio)!), D(1));
  const price = D(x.price).div(base);
  if (price.lte(0)) return [];
  let best: Split[] = [];
  let bestDist = Math.abs(Math.log(price.div(close).toNumber()));
  let f: Decimal = D(1);
  // Yeni bölünmeden eskiye: kayıt en son k bölünmeyi görmemiş olabilir
  for (let k = 1; k <= splits.length; k++) {
    f = f.times(splitFactor(splits[splits.length - k].ratio)!);
    if (Math.abs(Math.log(f.toNumber())) < MIN_LOG) continue;
    const dist = Math.abs(Math.log(price.div(f).div(close).toNumber()));
    if (dist < bestDist) [best, bestDist] = [splits.slice(splits.length - k), dist];
  }
  return best;
}

/** "Her şeyi sil" sonrasında bölünme kayıtları da sıfırlanır (işlemler yeniden girilecek). */
export function resetSplits(db: DB) {
  db.delete(corporateActions).where(eq(corporateActions.kind, "SPLIT")).run();
  db.delete(appSettings).where(like(appSettings.key, "split_%")).run();
}
