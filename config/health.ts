/**
 * Sağlık skoru eşikleri (§4.8). Kırmızı kesinti kaynakta doğrulandı (−20);
 * sarı bant ve kesintisi [VARSAYIM].
 */
export const HEALTH_BANDS = {
  position: { green: 0.1, red: 0.2, yellowPenalty: 10, redPenalty: 20 },
  sector: { green: 0.3, red: 0.5, yellowPenalty: 10, redPenalty: 20 },
  beta: { green: 1.1, red: 1.3, yellowPenalty: 10, redPenalty: 20 },
} as const;

export type HealthBands = typeof HEALTH_BANDS;
