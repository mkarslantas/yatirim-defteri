import Link from "next/link";
import { Logo } from "@/components/Logo";
import { Cevrimdisi } from "@/components/Cevrimdisi";
import { GizlilikDugmesi } from "@/components/Gizlilik";
import { MobileTabs, SayfaBasligi, Sidebar } from "@/components/Nav";
import { Refresher } from "@/components/Refresher";
import { ScopeBar } from "@/components/ScopeBar";
import { Ticker } from "@/components/Ticker";
import { cookies } from "next/headers";
import { getDb } from "@/lib/db/client";
import { MENU_CLOSED_COOKIE, NAV_COOKIE, parseClosed, parseNavMode } from "@/lib/nav-mode";
import { listOwners } from "@/lib/portfolio";
import { GIZLI_COOKIE } from "@/lib/gizlilik";
import { getPrefs, scopeKey } from "@/lib/prefs";
import { cachedQuotes } from "@/lib/quotes";
import { tickerItems, tickerSymbols } from "@/lib/ticker";
import { unreadCount } from "@/lib/today";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { scope, currency } = await getPrefs();
  const unread = unreadCount(getDb());
  const owners = listOwners(getDb()).map((o) => ({ id: o.id, short: o.short, color: o.color }));
  const jar = await cookies();
  const navMode = parseNavMode(jar.get(NAV_COOKIE)?.value);
  const gizli = jar.get(GIZLI_COOKIE)?.value === "1";
  const sym = tickerSymbols(getDb());
  const bandLive = cachedQuotes(getDb(), [...sym.market, ...sym.held]);
  const band = tickerItems(getDb(), bandLive);
  return (
    <div className="md:flex">
      {/* Kayan fiyat bandı: saat satırının (iPad uygulamasında gölgeli şeridin) altında, her sayfada sabit. Altındaki boşluk --ust ile ayrılır. */}
      <div className="fixed inset-x-0 top-0 z-30 bg-background pt-[calc(env(safe-area-inset-top)+var(--golge))] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
        <Ticker initial={band} delayed={bandLive.delayed} />
      </div>
      <Sidebar initial={navMode} initialClosed={parseClosed(jar.get(MENU_CLOSED_COOKIE)?.value)} />
      <div className="min-w-0 flex-1 pb-24 md:pb-10">
        <header className="sticky top-0 z-10 flex min-h-[calc(61px+var(--ust))] flex-wrap items-center justify-between gap-3 border-b border-border bg-[#080c12] px-4 pb-3 pt-[calc(0.75rem+var(--ust))] md:justify-end md:px-6">
          <Link href="/" className="flex items-center gap-2 font-semibold md:hidden">
            <Logo className="h-7 w-7 shrink-0" />
            Yatırım Defteri
          </Link>
          <SayfaBasligi yer="ust" />
          <div className="flex min-w-0 items-center gap-2">
            <ScopeBar owners={owners} scope={scopeKey(scope)} currency={currency} />
            <GizlilikDugmesi initial={gizli} />
            <Link
              href="/bildirimler"
              aria-label={unread ? `Bildirimler, ${unread} okunmamış` : "Bildirimler"}
              title="Bildirimler"
              className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-surface text-foreground"
            >
              <svg aria-hidden viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
                <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
              </svg>
              {unread > 0 && (
                <span className="num absolute -right-1 -top-1 min-w-4 rounded-full bg-accent px-1 text-center text-[10px] font-semibold leading-4 text-accent-fg">{unread > 99 ? "99+" : unread}</span>
              )}
            </Link>
          </div>
        </header>
        <main className="mx-auto max-w-6xl space-y-4 px-4 py-5 md:px-6">
          <SayfaBasligi yer="govde" />
          <Cevrimdisi />
          {children}
        </main>
        <MobileTabs />
        <Refresher />
      </div>
    </div>
  );
}
