/**
 * Günlük eşitlemenin yeniden deneme düzeni. Fiyat gelmezse dakikada bir yeniden denemek yerine ara açılır
 * (5, 10, 20, 40, 60 dakika). Yalnız bazı semboller alınamıyorsa (borsadan çıkmış, adı değişmiş) üç denemeden
 * sonra o gün bitmiş sayılır; hiçbiri alınamıyorsa (ağ yok) saatte bir denemeye devam edilir.
 */
export class DailyRetry {
  private day = "";
  private tries = 0;
  private nextAt = 0;
  private doneDay = "";

  /** `day` için şimdi çalıştırılmalı mı */
  due(day: string, now: number): boolean {
    if (day === this.doneDay) return false;
    if (day !== this.day) {
      this.day = day;
      this.tries = 0;
      this.nextAt = 0;
    }
    return now >= this.nextAt;
  }

  /** Sonucu işler; gün bitmediyse sonraki denemenin zamanını (ms) döndürür. */
  record(day: string, now: number, result: { ok: number; failed: number }): number | null {
    this.day = day;
    this.tries++;
    if (!result.failed || (result.ok > 0 && this.tries >= 3)) {
      this.doneDay = day;
      return null;
    }
    this.nextAt = now + Math.min(60, 5 * 2 ** (this.tries - 1)) * 60_000;
    return this.nextAt;
  }
}
