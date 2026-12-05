import { and, asc, desc, eq, gte, isNull, lt, min } from "drizzle-orm";
import type { DB } from "./db/client";
import { loadLedger } from "./db/ledger";
import { memo } from "./db/memo";
import { DbPriceBook } from "./db/pricebook";
import { accountSnapshots, accounts, appSettings, deposits } from "./db/schema";
import {
  ZERO,
  ASSET_CLASSES,
  emptyParts,
  computeAccountSnapshots,
  nextTradingDay,
  nyDate,
  prevTradingDay,
  snapshotDueAt,
  addDays,
  toDisplay,
  tradingDays,
  weightOf,
  type AssetClass,
  type Currency,
  type DepositRow,
  type OpeningMode,
  type Scope,
  type ScopePoint,
} from "./engine";

/** Değer kayıtlarındaki varlık sınıfı dağılımının sürümü. 2: altına bağlı coinler (XAUT, PAXG) kripto sayılır. */
export const PARTS_VERSION = "2";

export const LEDGER_START_DEFAULT = "2026-08-29";

export function setting(db: DB, key: string): string | undefined {
  return db.select().from(appSettings).where(eq(appSettings.key, key)).get()?.value;
}

/**
 * Defterin başladığı gün: ayar (ilk kurulum 29 Ağustos 2026) ya da daha eski açılmış bir hesap varsa onun açılışı.
 * Geçmiş ekstreler içe aktarılınca grafik ve dönem getirileri ilk işlemden başlar.
 */
export function ledgerStart(db: DB): string {
  const configured = setting(db, "ledger_start") ?? LEDGER_START_DEFAULT;
  const first = db.select({ d: min(accounts.openedAt) }).from(accounts).get()?.d;
  return first && first < configured ? first : configured;
}
export const openingMode = (db: DB): OpeningMode => (setting(db, "opening_mode") === "entry" ? "entry" : "close");
export const goldSpread = (db: DB) => setting(db, "gold_spread") ?? "0";

/** Değer kaydı yazılabilecek son işlem günü: 16:15 New York geçmiş olmalı (§4.5). */
export function lastDueTradingDay(now: Date = new Date()): string {
  const today = nyDate(now);
  const t = prevTradingDay(today);
  if (t === today && now < snapshotDueAt(today)) return prevTradingDay(addDays(today, -1));
  return t;
}

export function loadDeposits(db: DB): DepositRow[] {
  return db
    .select()
    .from(deposits)
    .all()
    .map((d) => ({
      id: d.id,
      accountId: d.accountId,
      principal: d.principal,
      rateAnnual: d.rateAnnual,
      withholdingRate: d.withholdingRate,
      dayCount: d.dayCount,
      startDate: d.startDate,
      maturityDate: d.maturityDate,
      autoRenew: d.autoRenew,
      status: d.status,
      isOpening: d.isOpening,
      brokenDate: d.brokenDate,
      brokenAmount: d.brokenAmount,
    }));
}

export interface RebuildReport {
  from: string;
  to: string;
  rows: number;
  stale: number;
  missing: string[];
  /** Fiyatı eksik olduğu için yazılamayan ilk gün */
  blockedFrom?: string;
}

/**
 * Değer kayıtlarını `from` gününden itibaren yeniden hesaplar (§4.5): geri tarihli işlem girildiğinde,
 * fiyatlar güncellendiğinde ya da eksik günleri telafi etmek için. Tek SQLite işlemi.
 */
export function rebuildSnapshots(db: DB, opts: { from?: string; to?: string } = {}): RebuildReport | null {
  const first = nextTradingDay(ledgerStart(db));
  const from = opts.from && opts.from > first ? nextTradingDay(opts.from) : first;
  const to = opts.to ?? lastDueTradingDay();
  if (from > to) return null;

  const dates = tradingDays(from, to);
  const ledger = loadLedger(db);
  const deps = loadDeposits(db);
  const book = new DbPriceBook(db, goldSpread(db));
  const mode = openingMode(db);
  const accs = db.select().from(accounts).all();
  const report: RebuildReport = { from, to, rows: 0, stale: 0, missing: [] };

  db.transaction((tx) => {
    tx.delete(accountSnapshots).where(gte(accountSnapshots.date, from)).run();
    for (const a of accs) {
      if (a.openedAt > to) continue;
      const prev = tx
        .select({ d: accountSnapshots.date })
        .from(accountSnapshots)
        .where(and(eq(accountSnapshots.accountId, a.id), lt(accountSnapshots.date, from)))
        .orderBy(desc(accountSnapshots.date))
        .get()?.d;
      const rows = computeAccountSnapshots(
        { id: a.id, currency: a.currency },
        dates.filter((d) => d >= a.openedAt),
        { txs: ledger.txs, cash: ledger.cash, deposits: deps, prices: book, openingMode: mode },
        prev,
      );
      // Fiyatı hiç bulunamayan sembol varsa o günden itibaren yazma: yanlış (eksik) değer kaydedilmez.
      const bad = rows.findIndex((r) => r.missing.length > 0);
      if (bad >= 0) {
        report.missing.push(...rows[bad].missing);
        report.blockedFrom = report.blockedFrom && report.blockedFrom < rows[bad].date ? report.blockedFrom : rows[bad].date;
      }
      for (const r of bad >= 0 ? rows.slice(0, bad) : rows) {
        const fx = book.fxOn(r.date);
        tx.insert(accountSnapshots)
          .values({
            date: r.date,
            accountId: r.accountId,
            valueNative: r.value.toString(),
            currency: r.currency,
            cashNative: r.cash.toString(),
            netExternalFlowNative: r.netFlow.toString(),
            openingAddedNative: r.openingAdded.toString(),
            fxRate: fx?.v.toString() ?? null,
            fxDate: fx?.date ?? null,
            stalePrice: r.stale,
            partsJson: JSON.stringify(Object.fromEntries(Object.entries(r.parts).map(([k, v]) => [k, v.toString()]))),
          })
          .run();
        report.rows++;
        if (r.stale) report.stale++;
      }
    }
  });
  report.missing = [...new Set(report.missing)].sort();
  // Baştan yazıldıysa dağılım güncel sürümde
  if (from === first) db.insert(appSettings).values({ key: "parts_version", value: PARTS_VERSION }).onConflictDoUpdate({ target: appSettings.key, set: { value: PARTS_VERSION } }).run();
  return report;
}

/** Eksik günleri telafi eder: son kayıttan sonraki günleri yazar (Mac uyuduysa). */
export function catchUpSnapshots(db: DB, now: Date = new Date()): RebuildReport | null {
  // Varlık dağılımı sütunundan önce yazılmış kayıtlar varsa baştan yeniden hesapla (tek seferlik).
  const old = db.select({ d: accountSnapshots.date }).from(accountSnapshots).where(isNull(accountSnapshots.partsJson)).get();
  // Varlık sınıfı kuralları değiştiyse (PARTS_VERSION) dağılım baştan yazılır (tek seferlik).
  const stale = setting(db, "parts_version") !== PARTS_VERSION;
  if (old || stale) return rebuildSnapshots(db, { to: lastDueTradingDay(now) });
  const last = db.select({ d: accountSnapshots.date }).from(accountSnapshots).orderBy(desc(accountSnapshots.date)).get()?.d;
  const to = lastDueTradingDay(now);
  // Son kayıt günü de yeniden yazılır: o gün geç gelen fiyat düzeltmeleri yakalanır.
  return rebuildSnapshots(db, { from: last, to });
}

/**
 * Kapsam serisi (§4.16): her gün Σ pay × gösterim birimine çevrilmiş hesap değeri.
 * Her gün kendi kuruyla çevrilir; kur yoksa o gün atlanır.
 */
export function scopeSeries(db: DB, scope: Scope, display: Currency, onlyAccounts?: Set<string>): ScopePoint[] {
  const key = `series:${JSON.stringify(scope)}:${display}:${onlyAccounts ? [...onlyAccounts].sort().join(",") : "*"}`;
  // Noktalar kopyalanır (Decimal değişmez): çağıran canlı nokta eklese de saklanan seri bozulmaz
  return memo(db, key, () => buildScopeSeries(db, scope, display, onlyAccounts)).map((p) => ({ ...p, parts: p.parts && { ...p.parts } }));
}

function buildScopeSeries(db: DB, scope: Scope, display: Currency, onlyAccounts?: Set<string>): ScopePoint[] {
  const { shares } = loadLedger(db);
  const book = new DbPriceBook(db);
  const fx = book.fx.map((r) => ({ date: r.date, rate: r.v }));
  const rows = db.select().from(accountSnapshots).orderBy(asc(accountSnapshots.date)).all();
  const byDate = new Map<string, ScopePoint>();
  for (const r of rows) {
    if (onlyAccounts && !onlyAccounts.has(r.accountId)) continue;
    const w = weightOf(scope, r.accountId, r.date, shares);
    if (w.isZero()) continue;
    if (r.currency !== display && !fx.some((f) => f.date <= r.date)) continue; // kur yok
    const conv = (v: string) => w.times(toDisplay(v, r.currency, display, r.date, fx));
    const p = byDate.get(r.date) ?? { date: r.date, value: ZERO, flow: ZERO, opening: ZERO };
    p.value = p.value.plus(conv(r.valueNative));
    p.flow = p.flow.plus(conv(r.netExternalFlowNative));
    p.opening = p.opening.plus(conv(r.openingAddedNative));
    if (r.partsJson) {
      const parts = JSON.parse(r.partsJson) as Record<AssetClass, string>;
      const acc = p.parts ?? emptyParts();
      for (const k of ASSET_CLASSES) acc[k] = acc[k].plus(conv(parts[k] ?? "0"));
      p.parts = acc;
    }
    byDate.set(r.date, p);
  }
  return [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}
