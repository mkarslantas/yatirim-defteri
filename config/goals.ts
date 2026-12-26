import type { AssetClass } from "@/lib/engine/snapshot";

/**
 * Hedefler sayfasının varsayımları: varlık sınıfı başına ENFLASYONDAN ARINDIRILMIŞ yıllık getiri (`r`, medyan)
 * ve dalgalanma (`vol`). Tahmin değil, bilerek temkinli tutulmuş yuvarlak planlama sayılarıdır; portföyün kendi
 * kısa geçmişinden türetilmez (iyi geçen bir yıl geleceği olduğundan parlak gösterirdi). Değiştirmek için burası.
 */
export const GOAL_ASSUMPTIONS: Record<AssetClass, { r: number; vol: number }> = {
  stock: { r: 0.05, vol: 0.2 },
  gold: { r: 0.015, vol: 0.16 },
  fund: { r: 0.02, vol: 0.1 },
  bes: { r: 0.025, vol: 0.1 },
  crypto: { r: 0.03, vol: 0.6 },
  deposit: { r: 0.005, vol: 0.05 },
  cash: { r: -0.03, vol: 0.05 },
};

/** Sınıflar arası ortak hareket (0: bağımsız, 1: hep birlikte) */
export const GOAL_CORRELATION = 0.35;

/** "Rahat" sayılan başarı olasılığı: gereken aylık birikim buna göre hesaplanır */
export const GOAL_TARGET_PROB = 0.8;
