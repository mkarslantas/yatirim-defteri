import YahooFinance from "yahoo-finance2";
import type { Bar, NewsRaw, PriceProvider, Profile, Quote } from "./provider";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const TIMEOUT_MS = 30_000;
/** Yanıt gelmeyen istek işi sonsuza dek bekletmesin (worker'da sonraki bütün işler durur). */
function limited<T>(p: Promise<T>, ms = TIMEOUT_MS): Promise<T> {
  let timer: NodeJS.Timeout;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Yahoo ${ms / 1000} saniyede yanıt vermedi`)), ms);
  });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

/** Geçmemiş en yakın bilanço zamanı; Yahoo bilanço sonrası bir süre eski tarihi verebilir. */
export function nextEarnings(dates: (Date | undefined)[], now = Date.now()): string | null {
  const t = dates.map((d) => (d ? new Date(d).getTime() : NaN)).filter((x) => x >= now);
  return t.length ? new Date(Math.min(...t)).toISOString() : null;
}

/** Yahoo'nun günlük bar zaman damgasını borsa saat dilimindeki güne çevirir. */
export function barDate(d: Date, timeZone: string): string {
  return d.toLocaleDateString("sv-SE", { timeZone });
}

/**
 * Yahoo Finance sağlayıcısı (`yahoo-finance2`). Resmi değildir, kırılabilir:
 * geçmiş veri price_bars'ta saklanır, ağ yalnız artımlı güncelleme için gerekir.
 * Not: Yahoo'nun günlük `close` değeri bölünmeye göre düzeltilmiştir, temettüye göre değil;
 * `adjclose` ikisine göre de düzeltilmiştir.
 */
export class YahooProvider implements PriceProvider {
  readonly name = "yahoo";
  private yf = new YahooFinance({ suppressNotices: ["yahooSurvey"] });
  constructor(private readonly delayMs = 250) {}

  async quotes(tickers: string[]): Promise<Quote[]> {
    if (!tickers.length) return [];
    const res = await limited(this.yf.quote(tickers, { return: "array" }));
    return res.map((q) => ({
      ticker: q.symbol,
      last: q.regularMarketPrice ?? NaN,
      prevClose: q.regularMarketPreviousClose ?? null,
      changePct: q.regularMarketChangePercent ?? null,
      marketState: q.marketState ?? null,
      time: q.regularMarketTime ? new Date(q.regularMarketTime).toISOString() : null,
      currency: q.currency ?? null,
      name: q.longName ?? q.shortName ?? null,
      earnings: nextEarnings([q.earningsTimestampStart, q.earningsTimestamp]),
    }));
  }

  async history(ticker: string, from: string, to?: string): Promise<Bar[]> {
    // Sıralı çağrı + bekleme (§2 rate limit)
    await sleep(this.delayMs);
    const res = await limited(this.yf.chart(ticker, to ? { period1: from, period2: to, interval: "1d" } : { period1: from, interval: "1d" }));
    const tz = res.meta.exchangeTimezoneName ?? "America/New_York";
    const bars: Bar[] = [];
    for (const q of res.quotes) {
      if (q.close == null) continue;
      bars.push({
        date: barDate(q.date, tz),
        open: q.open,
        high: q.high,
        low: q.low,
        close: q.close,
        adjClose: q.adjclose ?? null,
        volume: q.volume,
      });
    }
    return bars;
  }

  async splits(ticker: string, from: string): Promise<{ date: string; ratio: string }[]> {
    await sleep(this.delayMs);
    const res = await limited(this.yf.chart(ticker, { period1: from, interval: "1d", events: "split" }));
    const tz = res.meta.exchangeTimezoneName ?? "America/New_York";
    return (res.events?.splits ?? [])
      .filter((s) => s.numerator > 0 && s.denominator > 0)
      .map((s) => ({ date: barDate(s.date, tz), ratio: String(s.numerator / s.denominator) }));
  }

  async news(query: string, count = 6): Promise<NewsRaw[]> {
    await sleep(this.delayMs);
    const res = await limited(this.yf.search(query, { quotesCount: 0, newsCount: count }));
    return res.news.map((n) => ({
      id: n.uuid,
      title: n.title,
      publisher: n.publisher,
      link: n.link,
      time: new Date(n.providerPublishTime).toISOString(),
      tickers: n.relatedTickers ?? [],
    }));
  }

  async search(query: string): Promise<{ symbol: string; name: string; exchange: string | null }[]> {
    const res = await limited(this.yf.search(query, { quotesCount: 10, newsCount: 0 }));
    const out: { symbol: string; name: string; exchange: string | null }[] = [];
    for (const q of res.quotes) {
      if (!("isYahooFinance" in q) || !q.isYahooFinance) continue;
      if (q.quoteType !== "EQUITY" && q.quoteType !== "ETF") continue;
      // ABD dışı borsalar (".IS", ".L" …) hariç: hesap ABD aracı kurumu
      if (q.symbol.includes(".")) continue;
      const name = ("longname" in q && q.longname) || ("shortname" in q && q.shortname) || q.symbol;
      out.push({ symbol: q.symbol, name: String(name), exchange: "exchDisp" in q ? (q.exchDisp as string) ?? null : null });
    }
    return out;
  }

  async profile(ticker: string): Promise<Profile | null> {
    await sleep(this.delayMs);
    const res = await limited(this.yf.search(ticker, { quotesCount: 5, newsCount: 0 }));
    for (const q of res.quotes) {
      if (!("isYahooFinance" in q) || !q.isYahooFinance || q.symbol !== ticker) continue;
      if (q.quoteType !== "EQUITY" && q.quoteType !== "ETF") return null;
      const r = q as Record<string, unknown>;
      const str = (k: string) => (typeof r[k] === "string" && r[k] ? (r[k] as string) : null);
      return { ticker, name: str("longname") ?? str("shortname"), sector: str("sector"), industry: str("industry"), kind: q.quoteType };
    }
    return null;
  }
}
