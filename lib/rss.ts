/**
 * Ücretsiz RSS haber kaynakları (Yahoo'ya ek). Hisse başına: Google Haberler araması (Reuters, Bloomberg,
 * CNBC, FT… başlıklarını toplar), Seeking Alpha ve Nasdaq. Genel piyasa: CNBC, MarketWatch, Bloomberg HT.
 * Bir kaynak kapanır ya da adres değişirse yalnız o kaynak atlanır (worker günlüğüne yazılır).
 */
import { createHash } from "node:crypto";
import type { NewsRaw } from "./data/provider";

export interface RssItem {
  title: string;
  link: string;
  time: string;
  publisher: string;
}

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = (s: string) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m)
    .replace(/\s+/g, " ")
    .trim();

const tag = (block: string, name: string) => {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"));
  return m ? decode(m[1]) : "";
};

/** RSS 2.0 ve Atom girdilerini okur (bağımlılıksız, yalnız gereken alanlar). */
export function parseRss(xml: string, fallbackPublisher: string): RssItem[] {
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) ?? [];
  const out: RssItem[] = [];
  for (const b of blocks) {
    let title = tag(b, "title");
    let link = tag(b, "link");
    if (!link) link = b.match(/<link[^>]*href="([^"]+)"/i)?.[1] ?? "";
    const date = tag(b, "pubDate") || tag(b, "published") || tag(b, "updated") || tag(b, "dc:date");
    // Google Haberler: <source>Reuters</source> ve başlığın sonunda " - Reuters"
    const source = tag(b, "source");
    if (source && title.endsWith(` - ${source}`)) title = title.slice(0, -(source.length + 3));
    const t = new Date(date);
    if (!title || !link || Number.isNaN(t.getTime())) continue;
    out.push({ title, link, time: t.toISOString(), publisher: source || fallbackPublisher });
  }
  return out;
}

/** Aynı haberi farklı kaynaklarda tek saymak için başlık anahtarı. */
export const titleKey = (s: string) =>
  s
    .toLocaleLowerCase("en-US")
    .replace(/[^a-z0-9ğüşıöç]+/g, " ")
    .trim();

/** "NVIDIA Corporation" → "NVIDIA"; ETF ve kısa adlar için null. */
export function shortName(name: string | null | undefined): string | null {
  if (!name) return null;
  const s = name
    .replace(/[.,]/g, " ")
    .replace(/\b(inc|incorporated|corp|corporation|co|company|holdings?|group|plc|ltd|limited|class [a-z]|common stock|n v|s a|the)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  return s.length >= 3 ? s : null;
}

/** Başlıkta geçen elde tutulan hisseler: sembol (3+ harf, ya da $MU / (MU) biçimi) veya şirket adı. */
export function matcher(held: { ticker: string; name: string | null }[]) {
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const rules = held.map(({ ticker, name }) => {
    const sym = ticker.length >= 3 ? new RegExp(`(^|[^A-Za-z])\\$?${esc(ticker)}(?![A-Za-z])`) : new RegExp(`(\\$${esc(ticker)}|\\(${esc(ticker)}\\))(?![A-Za-z])`);
    const nm = name ? new RegExp(`(^|[^\\p{L}])${esc(name)}(?![\\p{L}])`, "iu") : null;
    return { ticker, sym, nm };
  });
  return (title: string) => rules.filter((r) => r.sym.test(title) || (r.nm?.test(title) ?? false)).map((r) => r.ticker);
}

export interface RssSource {
  ad: string;
  url: string;
}

export function tickerSources(ticker: string, name: string | null): RssSource[] {
  const q = name ? `"${name}" OR "${ticker} stock"` : `"${ticker} stock"`;
  return [
    { ad: "Google Haberler", url: `https://news.google.com/rss/search?q=${encodeURIComponent(`${q} when:2d`)}&hl=en-US&gl=US&ceid=US:en` },
    { ad: "Seeking Alpha", url: `https://seekingalpha.com/api/sa/combined/${encodeURIComponent(ticker)}.xml` },
    { ad: "Nasdaq", url: `https://www.nasdaq.com/feed/rssoutbound?symbol=${encodeURIComponent(ticker)}` },
  ];
}

export const MARKET_SOURCES: RssSource[] = [
  { ad: "CNBC", url: "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=100003114" },
  { ad: "MarketWatch", url: "https://feeds.content.dowjones.io/public/rss/mw_topstories" },
  { ad: "Bloomberg HT", url: "https://www.bloomberght.com/rss" },
];

export type Fetcher = (url: string) => Promise<string>;

export const httpFetcher: Fetcher = async (url) => {
  const res = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15", Accept: "application/rss+xml, application/xml, text/xml, */*" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
};

const idOf = (link: string) => `rss:${createHash("sha1").update(link).digest("hex").slice(0, 16)}`;

/**
 * Bütün RSS kaynaklarını (en fazla 6 istek aynı anda) çeker. Hisse kaynaklarındaki haberler o hisseye,
 * piyasa kaynaklarındakiler başlıkta adı geçen hisselere bağlanır.
 */
export async function fetchRss(
  held: { ticker: string; name: string | null }[],
  fetcher: Fetcher = httpFetcher,
  opts: { perSource?: number } = {},
): Promise<{ fresh: { query: string; items: NewsRaw[] }[]; failed: string[] }> {
  const match = matcher(held);
  const jobs: { query: string; src: RssSource }[] = [
    ...held.flatMap((h) => tickerSources(h.ticker, h.name).map((src) => ({ query: h.ticker, src }))),
    ...MARKET_SOURCES.map((src) => ({ query: "", src })),
  ];
  const fresh: { query: string; items: NewsRaw[] }[] = [];
  const failedBy = new Map<string, number>();
  let i = 0;
  const worker = async () => {
    while (i < jobs.length) {
      const { query, src } = jobs[i++];
      try {
        const items = parseRss(await fetcher(src.url), src.ad)
          .sort((a, b) => (a.time < b.time ? 1 : -1))
          .slice(0, opts.perSource ?? 8)
          .map((r) => ({ id: idOf(r.link), title: r.title, publisher: r.publisher, link: r.link, time: r.time, tickers: [...new Set([...(query ? [query] : []), ...match(r.title)])] }));
        fresh.push({ query, items });
      } catch {
        failedBy.set(src.ad, (failedBy.get(src.ad) ?? 0) + 1);
      }
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return { fresh, failed: [...failedBy].map(([ad, n]) => `${ad}×${n}`) };
}
