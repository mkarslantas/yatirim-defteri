/**
 * Günün haberleri (Genel Bakış): elindeki hisselerin ve genel piyasanın son haber başlıkları.
 *
 * Worker yarım saatte bir Yahoo ve ücretsiz RSS kaynaklarından (lib/rss.ts) başlıkları çeker, aynı başlığı
 * tek sayar, son 3 günü `cache` tablosunda tutar.
 * Claude bağlıysa yeni başlıklar Türkçeye çevrilir ve ilgili hisse için olumlu / olumsuz / nötr
 * etiketlenir (tek toplu çağrı). Etiket yapay zekâ yorumudur, fiyat tahmini değildir.
 */
import { eq } from "drizzle-orm";
import { z } from "zod";
import { structured } from "./ai/call";
import { aiConfigured } from "./ai/client";
import { getProvider, type NewsRaw, type PriceProvider } from "./data";
import { isExchangeTicker } from "./data/sync";
import type { DB } from "./db/client";
import { loadLedger } from "./db/ledger";
import { DbPriceBook } from "./db/pricebook";
import { cache, instruments } from "./db/schema";
import { replayLedger } from "./engine";
import { istanbulToday } from "./family-write";
import { fetchRss, httpFetcher, shortName, titleKey, type Fetcher } from "./rss";

export type Ton = "olumlu" | "olumsuz" | "nötr";

export interface Haber extends NewsRaw {
  /** Elindeki hisselerden bu haberle ilgili olanlar (ağırlık sırasıyla) */
  ilgili: string[];
  /** Türkçe başlık (Claude); yoksa özgün başlık gösterilir */
  baslik?: string;
  /** Hisse başına ton (Claude) */
  etiket?: { sembol: string; ton: Ton }[];
}

const KEY = "haberler";
const KEEP_MS = 3 * 24 * 3600_000;
const MAX_ITEMS = 250;
/** Genel piyasa haberleri için sorgu */
export const MARKET_QUERY = "^GSPC";

export function readNews(db: DB): Haber[] {
  const row = db.select().from(cache).where(eq(cache.key, KEY)).get();
  if (!row) return [];
  try {
    return (JSON.parse(row.valueJson) as Haber[]).sort((a, b) =>
      a.time < b.time ? 1 : -1,
    );
  } catch {
    return [];
  }
}

function writeNews(db: DB, items: Haber[]) {
  const valueJson = JSON.stringify(items);
  const expiresAt = "9999-12-31";
  db.insert(cache)
    .values({ key: KEY, valueJson, expiresAt })
    .onConflictDoUpdate({ target: cache.key, set: { valueJson, expiresAt } })
    .run();
}

/** Elde tutulan borsa hisseleri, piyasa değerine göre büyükten küçüğe (kripto hariç). */
export function heldByWeight(db: DB): string[] {
  const { txs } = loadLedger(db);
  const book = new DbPriceBook(db);
  const today = istanbulToday();
  const byTicker = new Map<string, number>();
  for (const p of replayLedger(txs).positions.values()) {
    if (
      !p.qty.gt(0) ||
      !isExchangeTicker(p.ticker) ||
      p.ticker.endsWith("-USD")
    )
      continue;
    const px = book.priceOn(p.ticker, today)?.price;
    byTicker.set(
      p.ticker,
      (byTicker.get(p.ticker) ?? 0) + (px ? p.qty.times(px).toNumber() : 0),
    );
  }
  return [...byTicker.entries()].sort((a, b) => b[1] - a[1]).map(([t]) => t);
}

/** Yeni başlıkları eskilerle birleştirir; eski çeviri ve etiketler korunur. */
export function mergeNews(
  old: Haber[],
  fresh: { query: string; items: NewsRaw[] }[],
  held: string[],
  now: Date,
): Haber[] {
  const order = new Map(held.map((t, i) => [t, i]));
  const byId = new Map(old.map((h) => [h.id, h]));
  // Aynı haber birden çok kaynaktan gelirse (Yahoo, Google, Seeking Alpha…) ilk görülen kalır
  const byTitle = new Map(old.map((h) => [titleKey(h.title), h.id]));
  for (const { query, items } of fresh)
    for (const n of items) {
      const same = byTitle.get(titleKey(n.title));
      if (same && same !== n.id) {
        const h = byId.get(same);
        if (h) {
          const extra = n.tickers.filter((t) => order.has(t) && !h.ilgili.includes(t));
          if (extra.length) h.ilgili = [...h.ilgili, ...extra].sort((a, b) => order.get(a)! - order.get(b)!);
        }
        continue;
      }
      byTitle.set(titleKey(n.title), n.id);
      const prev = byId.get(n.id);
      const tickers = [...new Set([...(prev?.tickers ?? []), ...n.tickers])];
      // Sağlayıcı sembol vermediyse haber sorgulanan hisseye aittir
      let ilgili = tickers.filter((t) => order.has(t));
      if (!ilgili.length && order.has(query)) ilgili = [query];
      ilgili = [...new Set([...(prev?.ilgili ?? []), ...ilgili])].sort(
        (a, b) => order.get(a)! - order.get(b)!,
      );
      byId.set(n.id, { ...prev, ...n, tickers, ilgili });
    }
  const cutoff = now.getTime() - KEEP_MS;
  return [...byId.values()]
    .filter((h) => new Date(h.time).getTime() >= cutoff)
    .sort((a, b) => (a.time < b.time ? 1 : -1))
    .slice(0, MAX_ITEMS);
}

const Schema = z.object({
  haberler: z.array(
    z.object({
      id: z.string(),
      baslik: z.string(),
      etiketler: z.array(
        z.object({
          sembol: z.string(),
          ton: z.enum(["olumlu", "olumsuz", "nötr"]),
        }),
      ),
    }),
  ),
});

const SYSTEM = `Sen bir Türk yatırımcı için finans haberi başlıklarını düzenliyorsun.
Her başlık için:
1. "baslik": başlığı doğal, kısa bir Türkçeye çevir. Şirket ve kişi adlarını, sayıları olduğu gibi bırak; yorum ekleme.
2. "etiketler": yalnız verilen "semboller" listesindeki her hisse için, haberin o şirket açısından olumlu, olumsuz ya da nötr olduğunu yaz.
   Başlıktan açıkça anlaşılmıyorsa "nötr" de. Fiyat tahmini yapma. Sembol listesi boşsa etiketler boş kalır.
Her haberin "id" alanını aynen geri ver.`;

/** Çevrilmemiş başlıkları Claude ile Türkçeleştirir ve etiketler (en fazla 40'ı tek çağrıda). */
export async function enrichNews(db: DB, items: Haber[]): Promise<number> {
  const todo = items.filter((h) => h.baslik == null).slice(0, 40); // tek çağrıda en fazla 40
  if (!todo.length) return 0;
  const r = await structured(db, {
    feature: "news",
    system: SYSTEM,
    schema: Schema,
    effort: "low",
    maxTokens: 8000,
    content: JSON.stringify(
      todo.map((h) => ({
        id: h.id,
        baslik: h.title,
        kaynak: h.publisher,
        semboller: h.ilgili,
      })),
    ),
  });
  const byId = new Map(items.map((h) => [h.id, h]));
  let n = 0;
  for (const x of r.haberler) {
    const h = byId.get(x.id);
    if (!h) continue;
    h.baslik = x.baslik.trim() || h.title;
    h.etiket = x.etiketler.filter((e) => h.ilgili.includes(e.sembol));
    n++;
  }
  return n;
}

/** Worker işi: başlıkları çeker, birleştirir, (varsa) Claude ile zenginleştirir. */
export async function newsJob(
  db: DB,
  provider: PriceProvider = getProvider(),
  now = new Date(),
  opts: { ai?: boolean; top?: number; rss?: Fetcher | false } = {},
) {
  const held = heldByWeight(db);
  const top = held.slice(0, opts.top ?? 15);
  const fresh: { query: string; items: NewsRaw[] }[] = [];
  const failed: string[] = [];
  if (provider.news)
    for (const q of [...top, MARKET_QUERY]) {
      try {
        fresh.push({ query: q, items: await provider.news(q, 6) });
      } catch {
        failed.push(`Yahoo:${q}`);
      }
    }
  const rss = opts.rss ?? (process.env.HABER_RSS === "0" ? false : httpFetcher);
  if (rss) {
    const names = new Map(db.select().from(instruments).all().map((i) => [i.ticker, i.assetClass === "EQUITY" ? shortName(i.name) : null]));
    const r = await fetchRss(
      top.map((t) => ({ ticker: t, name: names.get(t) ?? null })),
      rss,
      { perSource: 5 },
    );
    fresh.push(...r.fresh);
    failed.push(...r.failed);
  }
  const merged = mergeNews(readNews(db), fresh, held, now);
  let enriched = 0;
  if (opts.ai ?? aiConfigured()) {
    try {
      // Bir turda en fazla 3 toplu çağrı (120 başlık); kalanlar sonraki turda
      for (let k = 0; k < 3; k++) {
        const n = await enrichNews(db, merged);
        enriched += n;
        if (!n) break;
      }
    } catch {
      // Claude yoksa ya da hata verdiyse başlıklar özgün haliyle kalır, bir sonraki turda yeniden denenir
    }
  }
  writeNews(db, merged);
  return {
    fetched: fresh.reduce((t, f) => t + f.items.length, 0),
    enriched,
    failed,
  };
}
