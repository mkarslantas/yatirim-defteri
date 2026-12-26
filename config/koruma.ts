/**
 * Kayıp alarmlarının eşikleri. Gerekçe ve kaynaklar: docs/KAYIP-ALARMLARI.md.
 * `on`: alarmın açıldığı (kademeli ise her kademenin) sınır; `off`: o kademenin kapandığı sınır. İkisinin
 * farklı olması, fiyat sınırda gidip gelirken alarmın her gün açılıp kapanmasını önler.
 */
export const MARKET_ALARMS = {
  /** Nasdaq'ın 200 günlük ortalamanın altına inme oranı (0,03 = %3 altında açılır, %3 üstünde kapanır) */
  trend: { days: 200, on: [0.03], off: [-0.03] },
  /** Son 20 günün gerçekleşen oynaklığı, yıllık */
  vol: { days: 20, on: [0.25], off: [0.2] },
  /** 52 haftanın en yüksek kapanışından düşüş */
  drop: { days: 252, on: [0.1, 0.2], off: [0.05, 0.1] },
  /** VIX / 3 aylık VIX: üst üste `closes` kapanış sınırın üstünde olmalı */
  curve: { closes: 3, on: [1, 1.1], off: [0.95, 1] },
} as const;

/** VIX bu değerin üstündeyse "panikle satma" hatırlatması gösterilir */
export const PANIC_VIX = 30;

/** Hisse: alındığından beri en yüksek kapanıştan düşüş. İlk kademe ayardan değişir. */
export const STOCK_STOPS = [0.15, 0.2, 0.25] as const;
export const STOCK_STOP_DEFAULT = 0.2;
export const STOCK_REVIEW = { on: [0.35, 0.5], off: [0.25, 0.4] } as const;

/** Bilançoya bu kadar gün ya da daha az kalınca haber verilir */
export const EARNINGS_DAYS = 5;
