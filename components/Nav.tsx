"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { NAV_COOKIE, type NavMode } from "@/lib/nav-mode";
import { logout } from "@/app/actions";
import { Icon, NAV_GROUPS, type IconName } from "./nav-items";

const MOBILE: { href: string; label: string; icon: IconName }[] = [
  { href: "/", label: "Genel", icon: "home" },
  { href: "/hisse-portfoy", label: "Hisse", icon: "trend" },
  { href: "/islem-ekle", label: "Ekle", icon: "plus" },
  { href: "/mevduat", label: "Mevduat", icon: "bank" },
  { href: "/diger", label: "Diğer", icon: "more" },
];

/** "Diğer" sekmesi altındaki sayfalar aktif sayılır. */
const MORE = ["/uyarilar", "/bildirimler", "/risk", "/analiz", "/rapor", "/kurallar", "/simulator", "/porttech", "/altin", "/fonlar", "/kripto", "/bes", "/islemler", "/kapananlar", "/hesaplar", "/vergi", "/yedekler", "/diger"];

function useActive() {
  const path = usePathname();
  return (h: string) =>
    h === "/" ? path === "/" : h === "/diger" ? MORE.some((m) => path.startsWith(m)) : path === h || path.startsWith(h + "/");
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
    <aside data-nav={mode} className="side sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-border bg-surface-2 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] md:flex">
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
        {NAV_GROUPS.map((g, gi) => (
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
                      <span aria-hidden className="nav-cap">{l.short ?? l.label}</span>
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
          <span aria-hidden className="nav-cap">Menü</span>
        </button>
        <form action={logout}>
          <button
            type="submit"
            title="Çıkış yap"
            aria-label="Çıkış yap"
            className="nav-link flex h-9 w-full items-center gap-3 rounded-md px-2.5 text-sm text-muted hover:bg-surface hover:text-foreground"
          >
            <Icon name="logout" />
            <span className="nav-label">Çıkış</span>
            <span aria-hidden className="nav-cap">Çıkış</span>
          </button>
        </form>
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
          {l.href === "/islem-ekle" ? (
            <span aria-hidden className="flex h-6 w-6 items-center justify-center rounded-full bg-accent text-accent-fg">
              <Icon name="plus" className="h-4 w-4" />
            </span>
          ) : (
            <Icon name={l.icon} className="h-6 w-6 p-0.5" />
          )}
          {l.label}
        </Link>
      ))}
    </nav>
  );
}

/** Görünür başlığı olmayan sayfalar için ekran okuyucu başlığı (sayfanın adı menüdeki adıdır). */
const NO_HEADING: Record<string, string> = { "/islem-ekle": "İşlem ekle" };
export function SayfaBasligi() {
  const path = usePathname();
  const item = NAV_GROUPS.flatMap((g) => g.items).find((i) => i.href === path);
  const title = NO_HEADING[path] ?? (item && ["/", "/hisse-portfoy", "/altin", "/mevduat", "/fonlar", "/bes", "/kripto", "/hesaplar", "/vergi"].includes(path) ? item.label : null);
  return title ? <h1 className="sr-only">{title}</h1> : null;
}
