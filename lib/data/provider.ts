/** Tüm dış veri bu arayüzden geçer (§2). Yahoo → FMP geçişi tek dosya değişikliği olur. */
export interface Quote {
  ticker: string;
  last: number;
  prevClose: number | null;
  changePct: number | null;
  /** Yahoo marketState: REGULAR, PRE, POST, CLOSED … */
  marketState: string | null;
  /** Fiyatın zamanı (ISO) */
  time: string | null;
  currency: string | null;
  name: string | null;
  /** Sıradaki bilanço tarihi (ISO), biliniyorsa. Yahoo tahmini olabilir, birkaç gün oynar. */
  earnings?: string | null;
}

export interface Bar {
  /** İşlem günü, borsa saatine göre YYYY-MM-DD */
  date: string;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number;
  adjClose: number | null;
  volume: number | null;
}

export interface PriceProvider {
  readonly name: string;
  quotes(tickers: string[]): Promise<Quote[]>;
  /** Günlük barlar, `from` dahil. */
  history(ticker: string, from: string, to?: string): Promise<Bar[]>;
  /** Hisse bölünmeleri (ratio = yeni adet / eski adet). Desteklemeyen sağlayıcıda yok. */
  splits?(ticker: string, from: string): Promise<{ date: string; ratio: string }[]>;
  /** Sembol arama (yazdıkça öneri). */
  search?(query: string): Promise<{ symbol: string; name: string; exchange: string | null }[]>;
  /** Sektör / sektör içi alan / tür (risk sayfasının sektör yoğunluğu için). */
  profile?(ticker: string): Promise<Profile | null>;
  /** Bir sembolle ilgili son haberler (Genel Bakış · günün haberleri). */
  news?(query: string, count?: number): Promise<NewsRaw[]>;
}

/** Sağlayıcıdan gelen haber başlığı. */
export interface NewsRaw {
  id: string;
  title: string;
  publisher: string;
  link: string;
  /** Yayın zamanı (ISO) */
  time: string;
  /** Haberin ilgili olduğu semboller (sağlayıcının verdiği) */
  tickers: string[];
}

export interface Profile {
  ticker: string;
  name: string | null;
  /** ETF ise null */
  sector: string | null;
  industry: string | null;
  kind: "EQUITY" | "ETF";
}

/** Sembol eşlemeleri (§2). */
export const SYMBOLS = {
  spx: "^GSPC",
  ndx: "^NDX",
  ixic: "^IXIC",
  vix: "^VIX",
  vix3m: "^VIX3M",
  vxn: "^VXN",
  usdtry: "USDTRY=X",
  gold: "GC=F",
  /** Nasdaq 100 ETF'i (Invesco): "ETF'e karşı" karşılaştırması gerçekten alınabilir bir fiyatla yapılsın diye */
  qqqm: "QQQM",
} as const;
