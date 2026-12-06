"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { NAV_COOKIE, type NavMode } from "@/lib/nav-mode";

type Item = { href: string; label: string; icon: keyof typeof ICONS; also?: string[] };

/** Masaüstü/tablet kenar çubuğu grupları. "Diğer" sayfasındaki her şey burada da var. */
const GROUPS: { title: string; items: Item[] }[] = [
  {
    title: "Portföy",
    items: [
      { href: "/", label: "Genel Bakış", icon: "home" },
      { href: "/hisse-portfoy", label: "Hisse", icon: "trend" },
      { href: "/altin", label: "Altın", icon: "gold" },
      { href: "/mevduat", label: "Mevduat", icon: "bank" },
      { href: "/fonlar", label: "Fonlar", icon: "pie" },
      { href: "/kripto", label: "Kripto", icon: "coin" },
      { href: "/bes", label: "BES", icon: "umbrella" },
    ],
  },
  {
    title: "Analiz",
    items: [
      { href: "/risk", label: "Risk", icon: "shield" },
      { href: "/kurallar", label: "Kurallarım", icon: "rules" },
      { href: "/simulator", label: "Simülatör", icon: "sliders" },
      { href: "/porttech", label: "Teknik durum", icon: "candle" },
      { href: "/analiz", label: "Kişisel analiz", icon: "spark" },
      { href: "/rapor", label: "Aylık rapor", icon: "report" },
      { href: "/uyarilar", label: "Uyarılar", icon: "bell" },
    ],
  },
  {
    title: "Kayıtlar",
    items: [
      { href: "/islemler", label: "İşlemler", icon: "list" },
      { href: "/kapananlar", label: "Kapananlar", icon: "archive" },
      { href: "/hesaplar", label: "Hesaplar", icon: "users" },
      { href: "/vergi", label: "Vergi", icon: "receipt" },
      { href: "/yedekler", label: "Yedekler", icon: "database" },
    ],
  },
];

const MOBILE = [
  { href: "/", label: "Genel", icon: "◧" },
  { href: "/hisse-portfoy", label: "Hisse", icon: "↗" },
  { href: "/islem-ekle", label: "Ekle", icon: "+" },
  { href: "/mevduat", label: "Mevduat", icon: "▤" },
  { href: "/diger", label: "Diğer", icon: "⋯" },
];

/** "Diğer" sekmesi altındaki sayfalar aktif sayılır. */
const MORE = ["/uyarilar", "/bildirimler", "/risk", "/analiz", "/rapor", "/kurallar", "/simulator", "/porttech", "/altin", "/fonlar", "/kripto", "/bes", "/islemler", "/kapananlar", "/hesaplar", "/vergi", "/yedekler", "/diger"];

function useActive() {
  const path = usePathname();
  return (h: string) =>
    h === "/" ? path === "/" : h === "/diger" ? MORE.some((m) => path.startsWith(m)) : path === h || path.startsWith(h + "/");
}

/* İkonlar: 24'lük ızgara, çizgi stili (Lucide'ye benzer, elle çizildi). */
const ICONS = {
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
  list: "M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01",
  archive: "M3 4h18v4H3zM5 8v12h14V8M10 12h4",
  users: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21v-1a6 6 0 0 1 12 0v1M16 3.5a4 4 0 0 1 0 7.5M22 21v-1a6 6 0 0 0-4-5.6",
  receipt: "M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2zM9 8h6M9 12h6M9 16h3",
  database: "M12 3c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3zM4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6",
  plus: "M12 5v14M5 12h14",
  panel: "M3 4h18v16H3zM9 4v16",
} as const;

function Icon({ name, className = "h-[18px] w-[18px]" }: { name: keyof typeof ICONS; className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={ICONS[name]} />
    </svg>
  );
}

/**
 * Masaüstü ve tablet kenar çubuğu. "auto": tablette (md) yalnız ikonlar, geniş ekranda (lg+) ikon + ad.
 * Düğmeyle daraltılıp genişletilir, seçim çerezde hatırlanır. Telefonda gizli; orada alt sekme çubuğu var.
 */
export function Sidebar({ initial }: { initial: NavMode }) {
  const active = useActive();
  const [mode, setMode] = useState<NavMode>(initial);

  function toggle() {
    const wideNow = mode === "genis" || (mode === "auto" && window.matchMedia("(min-width: 1024px)").matches);
    const next: NavMode = wideNow ? "dar" : "genis";
    setMode(next);
    document.cookie = `${NAV_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
  }

  return (
    <aside data-nav={mode} className="side sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-border bg-surface-2 md:flex">
      <div className="flex h-[61px] items-center gap-2 border-b border-border px-3">
        <Link href="/" title="Yatırım Defteri" className="flex min-w-0 items-center gap-2 font-semibold">
          <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent text-sm font-bold text-accent-fg">
            YD
          </span>
          <span className="nav-label truncate">Yatırım Defteri</span>
        </Link>
      </div>

      <div className="px-3 pt-3">
        <Link
          href="/islem-ekle"
          title="İşlem ekle"
          className="flex h-9 items-center justify-center gap-2 rounded-md bg-accent text-sm font-medium text-accent-fg hover:bg-accent-strong"
        >
          <Icon name="plus" className="h-4 w-4" />
          <span className="nav-label">İşlem ekle</span>
        </Link>
      </div>

      <nav aria-label="Ana menü" className="flex-1 overflow-y-auto overscroll-contain px-3 py-2">
        {GROUPS.map((g, gi) => (
          <div key={g.title} className={gi ? "mt-2" : ""}>
            <div className="nav-label px-2 pb-1 pt-1.5 text-[11px] font-medium uppercase tracking-wider text-muted/80">{g.title}</div>
            {gi > 0 && <div aria-hidden className="nav-rule mx-2 mb-2 border-t border-border" />}
            <ul className="space-y-0.5">
              {g.items.map((l) => {
                const on = active(l.href);
                return (
                  <li key={l.href}>
                    <Link
                      href={l.href}
                      title={l.label}
                      aria-current={on ? "page" : undefined}
                      className={`nav-link relative flex h-8 items-center gap-3 rounded-md px-2.5 text-sm ${
                        on ? "bg-accent/15 text-foreground" : "text-muted hover:bg-surface hover:text-foreground"
                      }`}
                    >
                      {on && <span aria-hidden className="absolute -left-3 top-1 bottom-1 w-0.5 rounded-r bg-accent" />}
                      <Icon name={l.icon} className={`h-[18px] w-[18px] ${on ? "text-accent" : ""}`} />
                      <span className="nav-label truncate">{l.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-border px-3 py-2">
        <button
          type="button"
          onClick={toggle}
          title="Menüyü daralt / genişlet"
          aria-label="Menüyü daralt veya genişlet"
          className="nav-link flex h-9 w-full items-center gap-3 rounded-md px-2.5 text-sm text-muted hover:bg-surface hover:text-foreground"
        >
          <Icon name="panel" />
          <span className="nav-label">Menüyü daralt</span>
        </button>
      </div>
    </aside>
  );
}

/**
 * Mobil alt sekme çubuğu (§1 PWA). Başlığın dışında render edilmeli:
 * backdrop-filter'lı bir ata `fixed` konumu kendine bağlar.
 */
export function MobileTabs() {
  const active = useActive();
  return (
    <nav className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
      {MOBILE.map((l) => (
        <Link
          key={l.href}
          href={l.href}
          className={`flex flex-col items-center gap-0.5 py-2 text-xs ${active(l.href) ? "text-seafoam" : "text-muted"}`}
        >
          <span aria-hidden className={`leading-none ${l.href === "/islem-ekle" ? "flex h-6 w-6 items-center justify-center rounded-full bg-accent text-accent-fg" : "text-base"}`}>
            {l.icon}
          </span>
          {l.label}
        </Link>
      ))}
    </nav>
  );
}
