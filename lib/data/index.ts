import type { Bar, PriceProvider, Quote } from "./provider";
import { YahooProvider } from "./yahoo";

export * from "./provider";

function make(name: string | undefined): PriceProvider | null {
  if (!name) return null;
  if (name === "yahoo") return new YahooProvider();
  throw new Error(`Bilinmeyen fiyat sağlayıcısı: ${name}`);
}

/**
 * Birincil sağlayıcı başarısız olursa yedeğe geçer (§2: PRICE_PROVIDER_PRIMARY / _FALLBACK).
 */
export class FallbackProvider implements PriceProvider {
  readonly name: string;
  constructor(private readonly primary: PriceProvider, private readonly fallback: PriceProvider | null) {
    this.name = fallback ? `${primary.name}+${fallback.name}` : primary.name;
  }
  private async run<T>(f: (p: PriceProvider) => Promise<T>): Promise<T> {
    try {
      return await f(this.primary);
    } catch (e) {
      if (!this.fallback) throw e;
      return f(this.fallback);
    }
  }
  quotes(tickers: string[]): Promise<Quote[]> {
    return this.run((p) => p.quotes(tickers));
  }
  history(ticker: string, from: string, to?: string): Promise<Bar[]> {
    return this.run((p) => p.history(ticker, from, to));
  }
  async splits(ticker: string, from: string) {
    for (const p of [this.primary, this.fallback]) if (p?.splits) return p.splits(ticker, from);
    return [];
  }
  async profile(ticker: string) {
    for (const p of [this.primary, this.fallback]) if (p?.profile) return p.profile(ticker);
    return null;
  }

  async news(query: string, count?: number) {
    for (const p of [this.primary, this.fallback]) if (p?.news) return p.news(query, count);
    return [];
  }

  async search(query: string) {
    for (const p of [this.primary, this.fallback]) if (p?.search) return p.search(query);
    return [];
  }
}

export function getProvider(): PriceProvider {
  const primary = make(process.env.PRICE_PROVIDER_PRIMARY ?? "yahoo")!;
  return new FallbackProvider(primary, make(process.env.PRICE_PROVIDER_FALLBACK));
}
