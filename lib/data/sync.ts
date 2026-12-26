import { eq, max, min, sql } from "drizzle-orm";
import { addDays } from "../engine/calendar";
import type { DB } from "../db/client";
import { instruments, priceBars, transactions } from "../db/schema";
import { barsRescaled, canSplit, checkSplits, needsSplitCheck, type AppliedSplit } from "../splits";
import { SYMBOLS, type Bar, type PriceProvider } from "./provider";

/** Değerleme için borsa fiyatı gereken semboller: altın birimleri ve TEFAS fonları hariç. */
export function isExchangeTicker(t: string): boolean {
  return !t.startsWith("XAU_") && !t.startsWith("TEFAS:") && !t.startsWith("BES:");
}

export const BENCHMARK_TICKERS = [SYMBOLS.spx, SYMBOLS.ndx, SYMBOLS.ixic, SYMBOLS.vix, SYMBOLS.vix3m, SYMBOLS.gold, SYMBOLS.usdtry, SYMBOLS.qqqm] as const;

export interface SyncReport {
  updated: Record<string, number>;
  failed: Record<string, string>;
  /** Geçmiş fiyatları ya da adetleri değişen semboller (değer kayıtları baştan hesaplanmalı). */
  backfilled: string[];
  /** Deftere işlenen bölünmeler */
  splits: AppliedSplit[];
}

export function upsertBars(db: DB, ticker: string, bars: Bar[]) {
  for (const b of bars) {
    const row = {
      ticker,
      date: b.date,
      open: b.open?.toString() ?? null,
      high: b.high?.toString() ?? null,
      low: b.low?.toString() ?? null,
      close: b.close.toString(),
      adjClose: b.adjClose?.toString() ?? null,
      volume: b.volume?.toString() ?? null,
    };
    db.insert(priceBars).values(row).onConflictDoUpdate({ target: [priceBars.ticker, priceBars.date], set: row }).run();
  }
}

/**
 * Geçmiş fiyatları doldurur / günceller. Her sembol için son kayıtlı günden itibaren
 * (son 5 gün yeniden çekilir: Yahoo geç düzeltmelerini yakalar) ister.
 * Bir sembolün hatası diğerlerini durdurmaz.
 *
 * Hisse bölününce sağlayıcı geçmiş kapanışları da düzeltir. Yeniden çekilen günler kayıtlıdan belirgin
 * farklıysa bütün geçmiş yeniden çekilir ve bölünmeden önceki işlemler düzeltilir (lib/splits.ts); yoksa
 * eski fiyatlar bölünmemiş, yenileri bölünmüş kalır ve değer bir günde düşmüş görünür.
 */
export async function syncPrices(
  db: DB,
  provider: PriceProvider,
  opts: { from: string; to?: string; extra?: string[]; backfillOnly?: boolean },
): Promise<SyncReport> {
  const fromTx = db
    .selectDistinct({ t: transactions.ticker })
    .from(transactions)
    .all()
    .map((r) => r.t)
    .filter(isExchangeTicker);
  const held = new Set(fromTx.filter(canSplit));
  const tickers = [...new Set([...fromTx, ...BENCHMARK_TICKERS, ...(opts.extra ?? [])])].sort();
  const report: SyncReport = { updated: {}, failed: {}, backfilled: [], splits: [] };

  for (const t of tickers) {
    const span = db.select({ first: min(priceBars.date), last: max(priceBars.date) }).from(priceBars).where(eq(priceBars.ticker, t)).get();
    // Geçmişe tarihli bir işlem eklendiyse ilk kayıtlı günden öncesi de doldurulur.
    // (Hafta sonu / tatil payı: ilk bar `from`dan en çok 7 gün sonra olabilir.)
    const needsBackfill = !span?.first || span.first > addDays(opts.from, 7);
    if (opts.backfillOnly && !needsBackfill) continue;
    const from = !needsBackfill && span?.last && span.last > opts.from ? addDays(span.last, -5) : opts.from;
    try {
      const bars = await provider.history(t, from, opts.to);
      const rescaled = held.has(t) && barsRescaled(db, t, bars);
      let applied: AppliedSplit[] = [];
      if (rescaled) {
        const save = (tx: DB, all: Bar[]) => {
          upsertBars(tx, t, bars);
          upsertBars(tx, t, all);
        };
        applied = await checkSplits(db, provider, t, { save, rescaled });
      } else {
        db.transaction((tx) => upsertBars(tx as unknown as DB, t, bars));
        if (held.has(t) && provider.splits && needsSplitCheck(db, t)) {
          // Yeni eklenen işlem eski bir bölünmeden önceye ait olabilir; sorulamazsa sonraki eşitlemede denenir
          applied = await checkSplits(db, provider, t, { save: (tx, all) => upsertBars(tx, t, all) }).catch(() => []);
        }
      }
      report.splits.push(...applied);
      report.updated[t] = bars.length;
      // Yalnız gerçekten daha eski bir gün eklendiyse: sonradan borsaya girmiş bir sembolün geçmişi
      // hep kayıt başlangıcından sonra başlar; onu her seferinde "geriye dolduruldu" saymak tüm değer
      // kayıtlarını her eşitlemede baştan hesaplatıyordu.
      const earliest = bars.reduce<string | null>((m, b) => (m === null || b.date < m ? b.date : m), null);
      if (rescaled || applied.length || (needsBackfill && span?.first && earliest && earliest < span.first)) report.backfilled.push(t);
    } catch (e) {
      report.failed[t] = e instanceof Error ? e.message : String(e);
    }
  }

  deriveSeries(db);
  return report;
}

/** price_bars'tan fx_rates ve benchmarks tablolarını türetir. */
export function deriveSeries(db: DB) {
  db.transaction((tx) => {
    tx.run(sql`
      INSERT INTO fx_rates (pair, date, rate)
      SELECT 'USDTRY', date, close FROM price_bars WHERE ticker = ${SYMBOLS.usdtry}
      ON CONFLICT (pair, date) DO UPDATE SET rate = excluded.rate`);
    tx.run(sql`
      INSERT INTO benchmarks (date, spx_close, ndx_close, ixic_close, xau_usd, usdtry)
      SELECT d.date,
        (SELECT close FROM price_bars WHERE ticker = ${SYMBOLS.spx} AND date = d.date),
        (SELECT close FROM price_bars WHERE ticker = ${SYMBOLS.ndx} AND date = d.date),
        (SELECT close FROM price_bars WHERE ticker = ${SYMBOLS.ixic} AND date = d.date),
        (SELECT close FROM price_bars WHERE ticker = ${SYMBOLS.gold} AND date = d.date),
        (SELECT close FROM price_bars WHERE ticker = ${SYMBOLS.usdtry} AND date = d.date)
      FROM (SELECT DISTINCT date FROM price_bars WHERE ticker IN (${SYMBOLS.spx}, ${SYMBOLS.ndx}, ${SYMBOLS.ixic})) d
      WHERE true -- SQLite: SELECT'li upsert'te ON CONFLICT ayrıştırması için gerekli
      ON CONFLICT (date) DO UPDATE SET
        spx_close = excluded.spx_close, ndx_close = excluded.ndx_close, ixic_close = excluded.ixic_close,
        xau_usd = excluded.xau_usd, usdtry = excluded.usdtry`);
  });
}

/** Sembollerin sağlayıcıda karşılığı var mı (§13 sembol kontrolü). */
export async function checkTickers(provider: PriceProvider, tickers: string[]): Promise<{ ok: string[]; missing: string[] }> {
  const qs = await provider.quotes(tickers);
  const found = new Set(qs.filter((q) => Number.isFinite(q.last)).map((q) => q.ticker));
  return { ok: tickers.filter((t) => found.has(t)), missing: tickers.filter((t) => !found.has(t)) };
}

export const lastBarDate = (db: DB, ticker: string) =>
  db.select({ d: max(priceBars.date) }).from(priceBars).where(eq(priceBars.ticker, ticker)).get()?.d ?? null;


/**
 * Sektör bilgisi olmayan hisse/ETF'ler için sağlayıcıdan profil çeker (risk sayfası, §4.7).
 * ETF'lerin sektörü "ETF" yazılır. Hata olursa o sembol atlanır, sonraki çalıştırmada yeniden denenir.
 */
export async function fillProfiles(db: DB, provider: PriceProvider): Promise<{ filled: string[]; failed: string[] }> {
  const out = { filled: [] as string[], failed: [] as string[] };
  if (!provider.profile) return out;
  const want = db
    .select()
    .from(instruments)
    .all()
    .filter((i) => (i.assetClass === "EQUITY" || i.assetClass === "ETF") && !i.sector && isExchangeTicker(i.ticker));
  for (const i of want) {
    try {
      const p = await provider.profile(i.ticker);
      if (!p) {
        out.failed.push(i.ticker);
        continue;
      }
      db.update(instruments)
        .set({ sector: p.kind === "ETF" ? "ETF" : (p.sector ?? null), industry: p.industry, name: i.name ?? p.name })
        .where(eq(instruments.ticker, i.ticker))
        .run();
      (p.kind === "ETF" || p.sector ? out.filled : out.failed).push(i.ticker);
    } catch {
      out.failed.push(i.ticker);
    }
  }
  return out;
}
