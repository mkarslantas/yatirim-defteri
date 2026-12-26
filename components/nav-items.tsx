/**
 * Menü öğeleri ve simgeleri: kenar çubuğu (bilgisayar, tablet), alt sekme çubuğu ve telefondaki
 * "Diğer" sayfası aynı listeden ve aynı simgelerden beslenir. "use client" yok: sunucu sayfaları da kullanır.
 */

/* İkonlar: 24'lük ızgara, çizgi stili (Lucide'ye benzer, elle çizildi). */
export const ICONS = {
  home: "M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z",
  trend: "M3 17l6-6 4 4 8-8M15 7h6v6",
  gold: "M4 18h16l-2.5-6h-11zM7.5 12 9.5 7h5l2 5",
  bank: "M3 9.5 12 4l9 5.5M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18",
  pie: "M12 3v9h9A9 9 0 1 1 12 3zM15 3.5A9 9 0 0 1 20.5 9H15z",
  coin: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9.5 8.5h3.75a1.75 1.75 0 0 1 0 3.5H9.5h4.25a1.75 1.75 0 0 1 0 3.5H9.5zM11 7v1.5M11 15.5V17",
  umbrella: "M12 3a9 9 0 0 1 9 9H3a9 9 0 0 1 9-9zM12 12v6a2 2 0 0 0 4 0",
  shield: "M12 3 4.5 6v6c0 4.5 3.2 7.8 7.5 9 4.3-1.2 7.5-4.5 7.5-9V6zM9 12l2 2 4-4",
  rules: "M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2",
  sliders: "M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1M15 4v4M9 10v4M17 16v4",
  candle: "M7 3v3M7 14v7M5 6h4v8H5zM17 3v5M17 16v5M15 8h4v8h-4z",
  spark: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z",
  report: "M6 3h9l4 4v14H6zM14 3v5h5M9 17v-3M12 17v-5M15 17v-2",
  bell: "M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0",
  siren: "M7 18v-6a5 5 0 0 1 10 0v6M5 21h14v-3H5zM12 2v2M4.2 5.2l1.4 1.4M19.8 5.2l-1.4 1.4M2 12h2M20 12h2",
  list: "M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01",
  archive: "M3 4h18v4H3zM5 8v12h14V8M10 12h4",
  users: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21v-1a6 6 0 0 1 12 0v1M16 3.5a4 4 0 0 1 0 7.5M22 21v-1a6 6 0 0 0-4-5.6",
  receipt: "M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2zM9 8h6M9 12h6M9 16h3",
  database: "M12 3c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3zM4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6",
  plus: "M12 5v14M5 12h14",
  swap: "M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7",
  news: "M4 5h13v14a1 1 0 0 0 1 1H6a2 2 0 0 1-2-2zM17 9h3v9a2 2 0 0 1-2 2M8 9h5M8 13h5M8 17h3",
  panel: "M3 4h18v16H3zM9 4v16",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  target: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 12h.01",
  school: "M2 9l10-5 10 5-10 5zM6 11.2V16c0 1.4 2.7 3 6 3s6-1.6 6-3v-4.8M22 9v6",
  car: "M3 16v-4l2-5.5A2 2 0 0 1 7 5h10a2 2 0 0 1 2 1.5l2 5.5v4zM3 12h18M5 16v3M19 16v3M7 14h.01M17 14h.01",
  plane: "M21 3 3 10.5l6.5 3L12.5 20zM9.5 13.5 21 3",
  branch: "M6 21V9M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9c0 5-6 4-12 8",
  gift: "M4 11h16v10H4zM3 7h18v4H3zM12 7v14M12 7C10 7 7 6.5 7 4.5S10.5 2.5 12 7c1.5-4.5 5-4.5 5-2.5S14 7 12 7z",
  compass: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM15.5 8.5l-2 5-5 2 2-5z",
  logout: "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9",
} as const;

export function Icon({ name, className = "h-[18px] w-[18px]" }: { name: IconName; className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={ICONS[name]} />
    </svg>
  );
}

export type IconName = keyof typeof ICONS;

export type NavItem = {
  href: string;
  label: string;
  /** Dar kenar çubuğunda simgenin altına yazılan kısa ad */
  short?: string;
  /** Telefondaki "Diğer" listesinde gösterilen açıklama */
  sub?: string;
  icon: IconName;
  /** Menüdeki simge karesinin rengi (CSS değişkeni ya da renk kodu) */
  color: string;
};

/** Menü renkleri: tema renkleri + kripto camgöbeği ve BES pembesi (dağılım çubuğuyla aynı). */
export const NAV_COLORS = {
  yesil: "var(--up)",
  mavi: "var(--seafoam)",
  mor: "var(--accent)",
  amber: "var(--amber)",
  kirmizi: "var(--down)",
  camgobegi: "#4cd3e0",
  pembe: "#e46fd8",
  gri: "var(--muted)",
} as const;
const C = NAV_COLORS;

/** Masaüstü/tablet kenar çubuğu grupları. "Diğer" sayfasındaki her şey burada da var. */
export const NAV_GROUPS: { title: string; icon: IconName; color: string; items: NavItem[] }[] = [
  {
    title: "Portföy",
    icon: "pie",
    color: C.yesil,
    items: [
      { href: "/", label: "Genel Bakış", short: "Genel", icon: "home", color: C.yesil },
      { href: "/hisse-portfoy", label: "Hisse", icon: "trend", color: C.mavi },
      { href: "/altin", label: "Altın", sub: "Çeyrek, gram, bilezik… güncel değer ve K/Z", icon: "gold", color: C.amber },
      { href: "/mevduat", label: "Mevduat", icon: "bank", color: C.mor },
      { href: "/fonlar", label: "Fonlar", sub: "TEFAS fonları ve fiyat güncelleme", icon: "pie", color: C.mavi },
      { href: "/kripto", label: "Kripto", sub: "Coinler (BTC, ETH, altın tether…), değer ve K/Z", icon: "coin", color: C.camgobegi },
      { href: "/bes", label: "BES", sub: "Bireysel emeklilik: sözleşmeler, katkı, devlet katkısı", icon: "umbrella", color: C.pembe },
    ],
  },
  {
    title: "Analiz",
    icon: "spark",
    color: C.mor,
    items: [
      { href: "/risk", label: "Risk", sub: "Sağlık skoru, beta, yoğunluk, zirveden uzaklık", icon: "shield", color: C.kirmizi },
      { href: "/etf", label: "ETF'e karşı", short: "ETF", sub: "Hisselerin Nasdaq 100 ETF'ini geçti mi, tek hisse yoğunlaşması", icon: "swap", color: C.pembe },
      { href: "/kurallar", label: "Kurallarım", short: "Kurallar", sub: "Tek hisse, sektör, nakit, beta, zarar/kâr sınırların", icon: "rules", color: C.mavi },
      { href: "/simulator", label: "Simülatör", sub: "Satsam / alsam portföy riski nasıl değişir?", icon: "sliders", color: C.amber },
      { href: "/porttech", label: "Teknik durum", short: "Teknik", sub: "Uzun vade sinyali, trend puanı, iz süren stop, hisse grafikleri", icon: "candle", color: C.yesil },
      { href: "/haberler", label: "Haberler", sub: "Elindeki hisselerin son haberleri, Türkçe başlık ve etiket", icon: "news", color: C.camgobegi },
      { href: "/analiz", label: "Kişisel analiz", short: "Analiz", sub: "Claude'un yorumu ve Portföyüne sor", icon: "spark", color: C.mor },
      { href: "/rapor", label: "Aylık rapor", short: "Rapor", sub: "Ay sonu toplam, getiri, dağılım değişimi ve kişiler", icon: "report", color: C.amber },
      { href: "/koruma", label: "Kayıp alarmları", short: "Alarm", sub: "Nasdaq risk durumu, hisselerde zirveden düşüş, yaklaşan bilanço", icon: "siren", color: C.amber },
      { href: "/uyarilar", label: "Uyarılar", sub: "Hisse, altın, coin ya da aile toplamı bir seviyeye gelince bildirim", icon: "bell", color: C.kirmizi },
    ],
  },
  {
    title: "Keşfet",
    icon: "compass",
    color: C.pembe,
    items: [
      { href: "/hedefler", label: "Hedefler", sub: "Ev, okul, emeklilik: olasılık ve gereken aylık birikim", icon: "target", color: C.yesil },
      { href: "/ya-oyle", label: "Ya öyle olsaydı?", short: "Ya öyle", sub: "Aynı para altında ya da dolarda olsaydı; sattıkların sonra ne yaptı", icon: "branch", color: C.amber },
      { href: "/yil", label: "Yıl özeti", short: "Yıl", sub: "Yılın hikâyesi: en iyi gün, yıldız varlık, kişiler", icon: "gift", color: C.pembe },
    ],
  },
  {
    title: "Kayıtlar",
    icon: "list",
    color: C.amber,
    items: [
      { href: "/islemler", label: "İşlemler", sub: "Tüm kayıtlar, düzenleme ve silme", icon: "list", color: C.mavi },
      { href: "/kapananlar", label: "Kapananlar", short: "Kapanan", sub: "Tamamen satılmış pozisyonlar", icon: "archive", color: C.gri },
      { href: "/hesaplar", label: "Hesaplar", sub: "Hesap ekle, kişiler, aile içi transfer", icon: "users", color: C.mor },
      { href: "/vergi", label: "Vergi", sub: "Kişi ve yıl bazında satışlar ve faiz, CSV", icon: "receipt", color: C.amber },
      { href: "/yedekler", label: "Yedekler", sub: "Şimdi yedekle, indir, yedekten geri yükle", icon: "database", color: C.camgobegi },
    ],
  },
];
