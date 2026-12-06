"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const DESKTOP = [
  { href: "/", label: "Genel Bakış" },
  { href: "/hisse-portfoy", label: "Hisse" },
  { href: "/altin", label: "Altın" },
  { href: "/mevduat", label: "Mevduat" },
  { href: "/fonlar", label: "Fonlar" },
  { href: "/bes", label: "BES" },
  { href: "/kripto", label: "Kripto" },
  { href: "/risk", label: "Risk" },
  { href: "/uyarilar", label: "Uyarılar" },
  { href: "/analiz", label: "Analiz" },
  { href: "/rapor", label: "Rapor" },
  { href: "/islemler", label: "İşlemler" },
  { href: "/kapananlar", label: "Kapananlar" },
  { href: "/hesaplar", label: "Hesaplar" },
  { href: "/vergi", label: "Vergi" },
  { href: "/yedekler", label: "Yedekler" },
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
    h === "/" ? path === "/" : h === "/diger" ? MORE.some((m) => path.startsWith(m)) : h === "/risk" ? ["/risk", "/kurallar", "/simulator", "/porttech"].some((m) => path.startsWith(m)) : path.startsWith(h);
}

/** Masaüstü üst menü (§8). */
export function Nav() {
  const active = useActive();
  return (
    <nav className="hidden flex-wrap items-center gap-1 md:flex">
      {DESKTOP.map((l) => (
        <Link
          key={l.href}
          href={l.href}
          className={`rounded-md px-2.5 py-1.5 text-sm ${active(l.href) ? "bg-surface text-foreground" : "text-muted hover:text-foreground"}`}
        >
          {l.label}
        </Link>
      ))}
      <Link href="/islem-ekle" className="ml-1 rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-accent-fg hover:bg-accent-strong">
        + Ekle
      </Link>
    </nav>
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
