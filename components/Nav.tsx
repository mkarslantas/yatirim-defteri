"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Portföy", icon: "◧" },
  { href: "/islemler", label: "İşlemler", icon: "≡" },
  { href: "/islem-ekle", label: "Ekle", icon: "+" },
  { href: "/kapananlar", label: "Kapananlar", icon: "✓" },
];

function useActive() {
  const path = usePathname();
  return (h: string) => (h === "/" ? path === "/" : path.startsWith(h));
}

/** Masaüstü üst menü. */
export function Nav() {
  const active = useActive();
  return (
    <nav className="hidden gap-1 sm:flex">
      {LINKS.map((l) => (
        <Link
          key={l.href}
          href={l.href}
          className={`rounded-md px-3 py-1.5 text-sm ${active(l.href) ? "bg-surface text-foreground" : "text-muted hover:text-foreground"}`}
        >
          {l.label}
        </Link>
      ))}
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
    <nav className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-4 border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur sm:hidden">
      {LINKS.map((l) => (
        <Link
          key={l.href}
          href={l.href}
          className={`flex flex-col items-center gap-0.5 py-2 text-xs ${active(l.href) ? "text-sky-400" : "text-muted"}`}
        >
          <span aria-hidden className="text-base leading-none">
            {l.icon}
          </span>
          {l.label}
        </Link>
      ))}
    </nav>
  );
}
