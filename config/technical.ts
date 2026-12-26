/**
 * Uzun vade göstergelerinin parametreleri. Trend puanından (config/trend.ts, kendi formülümüz) farklı olarak
 * bunlar yaygın kullanılan standart değerlerdir; tek hisseye göre ayarlanmaz (geçmişe uydurma olmasın diye).
 */
export const LONG_TERM = {
  /** Uzun ortalama, işlem günü: 10 aylık ortalama kuralının (Faber) günlük karşılığı */
  smaDays: 200,
  /** Momentum penceresi: 12 ay önceden… */
  momentumFrom: 252,
  /** …1 ay öncesine kadar ("12-1": son ay sayılmaz) */
  momentumSkip: 21,
} as const;

/** İz süren stop (Chandelier Exit, C. Le Beau): son N günün en yükseği − çarpan × ATR(N) */
export const CHANDELIER = { days: 22, multiplier: 3 } as const;

/** Yalnız grafikte gösterilir, puana ve uzun vade sinyaline girmez */
export const MACD = { fast: 12, slow: 26, signal: 9 } as const;
export const RSI_DAYS = 14;
