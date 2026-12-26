/**
 * "ETF'e karşı": aynı para aynı günlerde bir ETF'e konsaydı kâr ve en büyük erime ne olurdu?
 *
 * Her hissenin kendi ETF sepeti vardır. Alımda işlem tutarı kadar ETF o günün kapanışından alınır; satışta
 * hissenin ne kadarı satıldıysa (oran) sepetin de o kadarı satılır. Böylece iki taraf hep aynı günlerde piyasadadır
 * ve ETF sepeti hiç eksiye düşmez. Satış parası sepetten çıkar, sonraki alım yeni giriş sayılır.
 * Temettü, komisyon ve vergi iki tarafta da yoktur.
 */
export interface VersusTrade {
  date: string;
  sell: boolean;
  qty: number;
  price: number;
}

export interface VersusSeries {
  /** O güne kadarki toplam kâr ($), `days` ile aynı sırada */
  real: number[];
  etf: number[];
  /** Son günde elde kalan değer */
  value: number;
  etfValue: number;
  qty: number;
  /** Alımlara giden toplam para */
  invested: number;
}

const EPS = 1e-6;

/**
 * Tek hisse. `own` ve `etf`: her günün kapanışı (o gün yoksa son bilinen); `own` null ise henüz fiyatı yoktur,
 * son işlem fiyatı kullanılır. `trades` tarih ve gün içi sıraya göre dizili olmalı.
 */
export function versusSeries(days: string[], trades: VersusTrade[], own: (number | null)[], etf: number[]): VersusSeries {
  let qty = 0;
  let units = 0;
  let cash = 0; // satışlar − alımlar
  let etfCash = 0;
  let invested = 0;
  let lastTrade = 0;
  let k = 0;
  const out: VersusSeries = { real: [], etf: [], value: 0, etfValue: 0, qty: 0, invested: 0 };
  days.forEach((day, i) => {
    // İşlem günü olmayan bir güne (hafta sonu) yazılmış kayıt sonraki işlem gününde uygulanır
    for (; k < trades.length && trades[k].date <= day; k++) {
      const t = trades[k];
      const gross = t.qty * t.price;
      lastTrade = t.price;
      if (t.sell) {
        const part = qty > EPS ? Math.min(1, t.qty / qty) : 0;
        etfCash += units * part * etf[i];
        units *= 1 - part;
        cash += gross;
        qty -= t.qty;
        if (qty < EPS) qty = units = 0;
      } else {
        units += gross / etf[i];
        qty += t.qty;
        cash -= gross;
        etfCash -= gross;
        invested += gross;
      }
    }
    out.value = qty * (own[i] ?? lastTrade);
    out.etfValue = units * etf[i];
    out.real.push(out.value + cash);
    out.etf.push(out.etfValue + etfCash);
  });
  out.qty = qty;
  out.invested = invested;
  return out;
}

/** Kârın o güne kadarki zirvesinden (en az 0) en büyük düşüşü ve dip günü; tutar para biriminde. */
export function worstErosion(profit: number[]): { amount: number; at: number | null } {
  let peak = 0;
  let amount = 0;
  let at: number | null = null;
  profit.forEach((p, i) => {
    peak = Math.max(peak, p);
    if (peak - p > amount) {
      amount = peak - p;
      at = i;
    }
  });
  return { amount, at };
}
