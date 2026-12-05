/**
 * Trend puanı (§4.9) ağırlıkları ve Weinstein (§4.10) eşikleri. Bizim formülümüz;
 * kaynak platformun motoru kapalı. [VARSAYIM] değerler buradan değiştirilir.
 */
export const TREND_WEIGHTS = {
  aboveSma20: 10,
  aboveSma50: 15,
  aboveSma200: 15,
  sma50OverSma200: 10,
  sma50Rising: 10,
  sma200Rising: 10,
  rsi: 10,
  nearHigh: 10,
  volume: 10,
} as const;

export const TREND_LABELS = [
  { min: 85, label: "Güçlü", arrow: "↑" },
  { min: 65, label: "Sağlıklı", arrow: "↗" },
  { min: 40, label: "Kırılgan", arrow: "→" },
  { min: 0, label: "Bitti", arrow: "↓" },
] as const;

export const WEINSTEIN = {
  /** Haftalık hareketli ortalama uzunluğu */
  smaWeeks: 30,
  /** Eğim: son 4 haftadaki yüzde değişim */
  slopeWeeks: 4,
  flat: 0.005,
  lookbackWeeks: 26,
  minWeeks: 34,
} as const;

/** 4 haftalık değişim bu eşiği aşarsa satırda rozet */
export const BIG_MOVE_4W = 0.15;

/** Sektör → sektör ETF'i (Porttech tablosunda kıyas için) */
export const SECTOR_ETF: Record<string, string> = {
  Technology: "XLK",
  "Communication Services": "XLC",
  "Consumer Cyclical": "XLY",
  "Consumer Defensive": "XLP",
  Healthcare: "XLV",
  "Financial Services": "XLF",
  Industrials: "XLI",
  Energy: "XLE",
  Utilities: "XLU",
  "Real Estate": "XLRE",
  "Basic Materials": "XLB",
};
