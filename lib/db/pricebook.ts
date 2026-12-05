import { D, Decimal, GOLD_TOKENS, GOLD_UNITS, gramGoldTry } from "../engine";
import type { PriceBook } from "../engine/snapshot";
import { SYMBOLS } from "../data/provider";
import type { DB } from "./client";
import { memo } from "./memo";
import { fundPrices, fxRates, goldPriceOverrides, priceBars } from "./schema";

type Series = { date: string; v: Decimal }[];

/** Son değer ≤ date (dizi tarihe göre sıralı). */
function lastOn(s: Series | undefined, date: string): { date: string; v: Decimal } | null {
  if (!s?.length || s[0].date > date) return null;
  let lo = 0;
  let hi = s.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (s[mid].date <= date) lo = mid;
    else hi = mid - 1;
  }
  return s[lo];
}

/**
 * Veritabanından bellek içi fiyat defteri:
 * - ABD hisse/ETF: price_bars.close (düzeltilmemiş kapanış)
 * - Altın birimleri (XAU_*): elle fiyat varsa o, yoksa GC=F × USDTRY / 31,1035 × has gram × (1 − makas)
 * - TEFAS:<KOD>: fund_prices
 * - BES:<hesap>:K|D: fund_prices (kod = tam sembol); BES sözleşmesinin birim değeri
 */
interface Base {
  bars: Map<string, Series>;
  funds: Map<string, Series>;
  goldOverrides: Map<string, Series>;
  fx: Series;
}

/** Tabloları bir kez okur; veritabanı değişene kadar saklanır (bkz. memo). */
function loadBase(db: DB): Base {
  const bars = new Map<string, Series>();
  const funds = new Map<string, Series>();
  const goldOverrides = new Map<string, Series>();
  for (const r of db.select().from(priceBars).orderBy(priceBars.ticker, priceBars.date).all()) {
    const s = bars.get(r.ticker) ?? [];
    s.push({ date: r.date, v: D(r.close) });
    bars.set(r.ticker, s);
  }
  for (const r of db.select().from(fundPrices).orderBy(fundPrices.fundCode, fundPrices.date).all()) {
    const s = funds.get(r.fundCode) ?? [];
    s.push({ date: r.date, v: D(r.price) });
    funds.set(r.fundCode, s);
  }
  for (const r of db.select().from(goldPriceOverrides).orderBy(goldPriceOverrides.unit, goldPriceOverrides.date).all()) {
    const s = goldOverrides.get(r.unit) ?? [];
    s.push({ date: r.date, v: D(r.priceTry) });
    goldOverrides.set(r.unit, s);
  }
  const fx = db
    .select()
    .from(fxRates)
    .orderBy(fxRates.date)
    .all()
    .filter((r) => r.pair === "USDTRY")
    .map((r) => ({ date: r.date, v: D(r.rate) }));
  return { bars, funds, goldOverrides, fx };
}

export class DbPriceBook implements PriceBook {
  private bars: Map<string, Series>;
  private funds: Map<string, Series>;
  private goldOverrides: Map<string, Series>;
  /** Salt okunur say: canlı fiyat eklemek için `overlay` kullan (paylaşılan veriyi kopyalar). */
  fx: Series;

  constructor(db: DB, private readonly goldSpread: Decimal.Value = 0) {
    const base = memo(db, "pricebook", () => loadBase(db));
    // Haritalar bu defter için kopyalanır, diziler paylaşılır; overlay değiştirdiği diziyi önce kopyalar
    this.bars = new Map(base.bars);
    this.funds = base.funds;
    this.goldOverrides = base.goldOverrides;
    this.fx = base.fx;
  }

  /**
   * Canlı fiyatı `date` günü kapanışı gibi ekler (yalnız bellekte): Genel Bakış'ın anlık değerlemesi
   * aynı motorla, aynı kurallarla yapılsın diye.
   */
  overlay(ticker: string, date: string, price: Decimal.Value) {
    const s = [...(ticker === "USDTRY" ? this.fx : (this.bars.get(ticker) ?? []))];
    while (s.length && s[s.length - 1].date >= date) s.pop();
    s.push({ date, v: D(price) });
    if (ticker === "USDTRY") this.fx = s;
    else this.bars.set(ticker, s);
  }

  fxOn(date: string) {
    return lastOn(this.fx, date);
  }

  priceOn(ticker: string, date: string): { price: Decimal; date: string } | null {
    if (ticker.startsWith("TEFAS:")) {
      const p = lastOn(this.funds.get(ticker.slice(6)), date);
      return p && { price: p.v, date: p.date };
    }
    if (ticker.startsWith("BES:")) {
      const p = lastOn(this.funds.get(ticker), date);
      return p && { price: p.v, date: p.date };
    }
    if (ticker.startsWith("XAU_")) {
      const unit = GOLD_UNITS[ticker];
      if (!unit) return null;
      const o = lastOn(this.goldOverrides.get(ticker), date);
      const gold = lastOn(this.bars.get(SYMBOLS.gold), date);
      const fx = lastOn(this.fx, date);
      const computed =
        gold && fx ? { price: gramGoldTry(gold.v, fx.v, this.goldSpread).times(unit.fineGrams), date: gold.date < fx.date ? gold.date : fx.date } : null;
      // Elle girilen fiyat, hesaplanandan daha yeni ya da aynı günse kullanılır.
      if (o && (!computed || o.date >= computed.date)) return { price: o.v, date: o.date };
      return computed;
    }
    const p = lastOn(this.bars.get(ticker), date);
    // Altın kripto (XAUT, PAXG = 1 ons): Yahoo'da yoksa ons altın fiyatı
    if (!p && GOLD_TOKENS.includes(ticker)) {
      const g = lastOn(this.bars.get(SYMBOLS.gold), date);
      return g && { price: g.v, date: g.date };
    }
    return p && { price: p.v, date: p.date };
  }
}
