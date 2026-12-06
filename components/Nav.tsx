"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { MENU_CLOSED_COOKIE, NAV_COOKIE, type NavMode } from "@/lib/nav-mode";
import { logout } from "@/app/actions";
import { Icon, NAV_GROUPS, type IconName } from "./nav-items";
import { Logo } from "./Logo";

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
export function Sidebar({ initial, initialClosed = [], alt }: { initial: NavMode; initialClosed?: string[]; alt?: React.ReactNode }) {
  const active = useActive();
  const [mode, setMode] = useState<NavMode>(initial);
  // Kapatılan bölümler (geniş menüde); çerezde hatırlanır. Bulunduğun sayfanın bölümü hep açık.
  const [closed, setClosed] = useState<string[]>(initialClosed);
  function toggleGroup(title: string) {
    const next = closed.includes(title) ? closed.filter((t) => t !== title) : [...closed, title];
    setClosed(next);
    document.cookie = `${MENU_CLOSED_COOKIE}=${encodeURIComponent(next.join(","))}; path=/; max-age=31536000; samesite=lax`;
  }

  function toggle() {
    const wideNow = mode === "genis" || (mode === "auto" && window.matchMedia("(min-width: 1024px)").matches);
    const next: NavMode = wideNow ? "dar" : "genis";
    setMode(next);
    document.cookie = `${NAV_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
  }

  return (
    <aside data-nav={mode} className="side sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-border bg-[#080c12] pt-[var(--ust)] pb-[env(safe-area-inset-bottom)] md:flex">
      <div className="flex h-[61px] items-center gap-2 border-b border-border px-3">
        <Link href="/" title="Yatırım Defteri" className="flex min-w-0 items-center gap-2 font-semibold">
          <Logo className="h-8 w-8 shrink-0" />
          <span className="nav-label truncate">Yatırım Defteri</span>
        </Link>
        {/* Geniş menüde daralt ve çıkış burada, yalnız ikon; dar menüde altta yazılı */}
        <div className="nav-label ml-auto shrink-0">
          <div className="flex items-center">
            <button
              type="button"
              onClick={toggle}
              title="Menüyü daralt"
              aria-label="Menüyü daralt"
              className="flex h-8 w-8 items-center justify-center rounded-md text-muted hover:bg-surface hover:text-foreground"
            >
              <Icon name="panel" className="h-4 w-4" />
            </button>
            <form action={logout}>
              <button
                type="submit"
                title="Çıkış yap"
                aria-label="Çıkış yap"
                className="flex h-8 w-8 items-center justify-center rounded-md text-muted hover:bg-surface hover:text-foreground"
              >
                <Icon name="logout" className="h-4 w-4" />
              </button>
            </form>
          </div>
        </div>
      </div>

      <nav aria-label="Ana menü" className="flex-1 overflow-y-auto overscroll-contain px-3 py-3">
        {NAV_GROUPS.map((g, gi) => {
          const here = g.items.some((l) => active(l.href));
          const shut = closed.includes(g.title) && !here;
          return (
            <div key={g.title} className={gi ? "mt-3" : ""}>
              {/* Geniş menüde renkli çerçeveli, açılıp kapanan bölüm kutusu; dar menüde ince çizgi */}
              <div className="nav-label">
                <button
                  type="button"
                  onClick={() => toggleGroup(g.title)}
                  aria-expanded={!shut}
                  title={here ? "Bulunduğun sayfa bu bölümde" : shut ? "Aç" : "Kapat"}
                  className="nav-grp w-full text-left"
                  style={{ "--c": g.color } as React.CSSProperties}
                >
                  <Icon name={g.icon} className="h-[18px] w-[18px]" />
                  <span className="flex-1">{g.title}</span>
                  <svg aria-hidden viewBox="0 0 24 24" className={`h-4 w-4 text-muted transition-transform ${shut ? "-rotate-90" : ""}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </button>
              </div>
              {gi > 0 && <div aria-hidden className="nav-rule mx-2 mb-2 border-t border-border" />}
              <ul className="nav-sub space-y-0.5" data-kapali={shut ? "" : undefined}>
                {g.items.map((l) => {
                  const on = active(l.href);
                  return (
                    <li key={l.href}>
                      <Link
                        href={l.href}
                        title={l.label}
                        aria-current={on ? "page" : undefined}
                        className={`nav-link relative flex h-9 items-center gap-3 rounded-lg px-2 text-[15px] ${
                          on ? "bg-white/[0.06] text-foreground" : "text-foreground/75 hover:bg-white/[0.04] hover:text-foreground"
                        }`}
                      >
                        <span aria-hidden className="nav-tile" style={{ "--c": l.color } as React.CSSProperties}>
                          <Icon name={l.icon} className="h-3.5 w-3.5" />
                        </span>
                        <span className="nav-label truncate">{l.label}</span>
                        <span aria-hidden className="nav-cap">{l.short ?? l.label}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      {/* İşlem ekle menünün altında, kişi seçicinin üstünde (başparmağa yakın) */}
      <div className="border-t border-border px-3 pt-2.5">
        <Link
          href="/islem-ekle"
          title="İşlem ekle"
          className="flex h-9 items-center justify-center gap-2 rounded-full border border-accent/35 bg-accent/10 text-sm font-semibold text-accent hover:bg-accent/20"
        >
          <Icon name="plus" className="h-4 w-4" />
          <span className="nav-label">İşlem ekle</span>
        </Link>
      </div>
      {alt}
      <div className="nav-dar border-t border-border px-3 py-2">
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
export function MobileTabs({ ust }: { ust?: React.ReactNode }) {
  const active = useActive();
  return (
    <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-background pb-[env(safe-area-inset-bottom)] md:hidden">
      {/* Sekmelerin üstünde kişi seçici, ₺/$, gizle ve zil (telefonda üst çubukta yalnız logo kalır) */}
      {ust && <div className="border-b border-border px-3 py-2">{ust}</div>}
      <div className="grid grid-cols-5">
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
      </div>
    </nav>
  );
}

/**
 * Sayfa başlığı (örnek platform tarzı): küçük harfli bölüm etiketi + büyük başlık. Kendi <h1>'i olan
 * sayfalarda yalnız etiket yazılır (başlığı sayfa verir); Genel Bakış kendi başlığını çizer.
 */
const OWN_H1 = ["/analiz", "/islemler", "/kapananlar", "/kurallar", "/porttech", "/rapor", "/risk", "/simulator", "/uyarilar", "/yedekler"];
export function SayfaBasligi() {
  const path = usePathname();
  if (path === "/") return null;
  const group = NAV_GROUPS.find((g) => g.items.some((i) => i.href === path || path.startsWith(i.href + "/")));
  const item = group?.items.find((i) => i.href === path || path.startsWith(i.href + "/"));
  const title = path === "/islem-ekle" ? "İşlem ekle" : item?.label;
  if (!title) return null;
  const own = OWN_H1.some((h) => path === h || path.startsWith(h + "/"));
  return (
    <div className={own ? "mb-1" : ""}>
      <div className="etiket">{path === "/islem-ekle" ? "Kayıtlar" : group?.title}</div>
      {!own && <h1 className="mt-1">{title}</h1>}
    </div>
  );
}
