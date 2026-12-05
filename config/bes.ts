/**
 * Bireysel emeklilik (BES) kuralları. Oranlar zamanla değişir: tarihli tablo tutulur,
 * katkı payının ödendiği güne göre oran seçilir.
 *
 * - Devlet katkısı: 1 Ocak 2026'dan önceki ödemelere %30, sonrakilere %20 (7 Ocak 2026 tarihli
 *   Cumhurbaşkanı Kararı, uygulama başlangıcı 1 Ocak 2026). Yıllık üst sınır vardır; şirketin
 *   bildirdiği gerçek tutar esastır, uygulama yalnız tahmin eder.
 * - Hak ediş (devlet katkısı ve getirisi): sistemde 3 yıl %15, 6 yıl %35, 10 yıl %60,
 *   10 yıl + 56 yaş %100. [VARSAYIM: 2016 sonrası yönetmelik; şirket dökümü esastır.]
 * - Ayrılışta getiriye stopaj: 10 yıldan önce %15, 10 yıl dolup 56 yaş dolmadan %10,
 *   emeklilikte (10 yıl + 56 yaş) %5. [VARSAYIM: yaklaşık; ayrılış nedenine göre değişir.]
 */
export const STATE_RATES: { from: string; rate: string }[] = [
  { from: "0000-01-01", rate: "0.30" },
  { from: "2026-01-01", rate: "0.20" },
];

export function stateRateOn(day: string): string {
  let r = STATE_RATES[0].rate;
  for (const s of STATE_RATES) if (day >= s.from) r = s.rate;
  return r;
}

export const VESTING: { years: number; rate: string; label: string }[] = [
  { years: 3, rate: "0.15", label: "3 yıl" },
  { years: 6, rate: "0.35", label: "6 yıl" },
  { years: 10, rate: "0.60", label: "10 yıl" },
];
export const RETIREMENT_AGE = 56;

export const EXIT_TAX = { before10: "0.15", after10: "0.10", retired: "0.05" } as const;
