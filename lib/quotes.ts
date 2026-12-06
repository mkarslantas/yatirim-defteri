import { desc, eq } from "drizzle-orm";
import { getProvider, type Quote } from "./data";
import { SYMBOLS } from "./data/provider";
import type { DB } from "./db/client";
import { priceBars } from "./db/schema";

const TTL_MS = 60_000;
type Entry = { at: number; quotes: Map<string, Quote> };
let cache: Entry | null = null;

export interface LiveQuotes {
  quotes: Map<string, Quote>;
  /** Canlı veri alınamadı, son kapanışlar kullanıldı */
  delayed: boolean;
  /** Fiyatların zamanı (ISO) */
  asOf: string | null;
}

/** Son iki kapanıştan sentetik fiyat: sağlayıcı yanıt vermediğinde (§2 hata durumu). */
function fromBars(db: DB, ticker: string): Quote | null {
  const rows = db.select().from(priceBars).where(eq(priceBars.ticker, ticker)).orderBy(desc(priceBars.date)).limit(2).all();
  if (!rows.length) return null;
  return {
    ticker,
    last: Number(rows[0].close),
    prevClose: rows[1] ? Number(rows[1].close) : null,
    changePct: null,
    marketState: "CLOSED",
    time: `${rows[0].date}T21:00:00.000Z`,
    currency: null,
    name: null,
  };
}

/**
 * Canlı fiyatlar, 60 sn önbellekli (§2). Sağlayıcı hata verirse veritabanındaki son kapanışlar
 * döner ve `delayed` işaretlenir: arayüz "fiyatlar HH:MM itibarıyla (gecikmeli)" der.
 */
export async function liveQuotes(db: DB, tickers: string[]): Promise<LiveQuotes> {
  const want = [...new Set([...tickers, SYMBOLS.usdtry])];
  const now = Date.now();
  if (cache && now - cache.at < TTL_MS && want.every((t) => cache!.quotes.has(t))) {
    return { quotes: cache.quotes, delayed: false, asOf: new Date(cache.at).toISOString() };
  }
  try {
    // Önbellekteki semboller de birlikte istenir: farklı sayfa bölümleri (Genel Bakış, kayan bant)
    // farklı listeler sorduğunda önbellek birbirini ezmesin.
    if (cache) for (const t of cache.quotes.keys()) if (!want.includes(t)) want.push(t);
    const qs = await getProvider().quotes(want);
    const m = new Map(qs.filter((q) => Number.isFinite(q.last)).map((q) => [q.ticker, q]));
    for (const t of want) if (!m.has(t)) {
      const f = fromBars(db, t);
      if (f) m.set(t, f);
    }
    cache = { at: now, quotes: m };
    return { quotes: m, delayed: false, asOf: new Date(now).toISOString() };
  } catch {
    const m = new Map<string, Quote>();
    for (const t of want) {
      const f = fromBars(db, t);
      if (f) m.set(t, f);
    }
    const asOf = [...m.values()].map((q) => q.time).filter(Boolean).sort().pop() ?? null;
    return { quotes: m, delayed: true, asOf };
  }
}

/**
 * Ağa çıkmadan eldeki fiyatlar: önbellek (eski olsa da) yoksa son kapanışlar. Her sayfada çizilen kayan
 * bant için: sayfa açılışı Yahoo yanıtını beklemesin, bant açıldıktan sonra /api/bant ile tazelenir.
 */
export function cachedQuotes(db: DB, tickers: string[]): LiveQuotes {
  const fresh = !!cache && Date.now() - cache.at < TTL_MS;
  const m = new Map<string, Quote>();
  for (const t of tickers) {
    const q = cache?.quotes.get(t) ?? fromBars(db, t);
    if (q) m.set(t, q);
  }
  return { quotes: m, delayed: !fresh, asOf: cache ? new Date(cache.at).toISOString() : null };
}
