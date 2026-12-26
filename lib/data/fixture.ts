import type { Bar, NewsRaw, PriceProvider, Quote } from "./provider";

/** Testler ve çevrimdışı çalışma için kayıtlı veriyle sağlayıcı. Ağa hiç çıkmaz. */
export class FixtureProvider implements PriceProvider {
  readonly name = "fixture";
  constructor(
    private readonly bars: Record<string, Bar[]>,
    private readonly live: Record<string, Partial<Quote> & { last: number }> = {},
    private readonly newsBy: Record<string, NewsRaw[]> = {},
    private readonly splitsBy: Record<string, { date: string; ratio: string }[]> = {},
  ) {}

  async splits(ticker: string, from: string) {
    return (this.splitsBy[ticker] ?? []).filter((s) => s.date >= from);
  }

  async news(query: string, count = 6): Promise<NewsRaw[]> {
    return (this.newsBy[query] ?? []).slice(0, count);
  }

  async quotes(tickers: string[]): Promise<Quote[]> {
    return tickers
      .filter((t) => this.live[t] || this.bars[t]?.length)
      .map((t) => {
        const series = this.bars[t] ?? [];
        const last = series[series.length - 1];
        const prev = series[series.length - 2];
        const q = this.live[t];
        return {
          ticker: t,
          last: q?.last ?? last.close,
          prevClose: q?.prevClose ?? prev?.close ?? null,
          changePct: null,
          marketState: q?.marketState ?? "CLOSED",
          time: q?.time ?? null,
          currency: q?.currency ?? "USD",
          name: q?.name ?? null,
          earnings: q?.earnings ?? null,
        };
      });
  }

  async history(ticker: string, from: string, to?: string): Promise<Bar[]> {
    const s = this.bars[ticker];
    if (!s) throw new Error(`${ticker}: sembol bulunamadı`);
    return s.filter((b) => b.date >= from && (!to || b.date < to));
  }
}
