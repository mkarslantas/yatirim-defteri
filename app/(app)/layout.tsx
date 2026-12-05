import Link from "next/link";
import { MobileTabs, Nav } from "@/components/Nav";
import { ScopeBar } from "@/components/ScopeBar";
import { getDb } from "@/lib/db/client";
import { listOwners } from "@/lib/portfolio";
import { getPrefs, scopeKey } from "@/lib/prefs";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { scope, currency } = await getPrefs();
  const owners = listOwners(getDb()).map((o) => ({ id: o.id, short: o.short, color: o.color }));
  return (
    <div className="mx-auto max-w-6xl px-4 pb-24 md:pb-10">
      <header className="sticky top-0 z-10 -mx-4 flex flex-wrap items-center justify-between gap-3 border-b border-border bg-background/95 px-4 py-3 backdrop-blur">
        <Link href="/" className="font-semibold">
          Yatırım Defteri
        </Link>
        <ScopeBar owners={owners} scope={scopeKey(scope)} currency={currency} />
        <div className="hidden w-full md:block">
          <Nav />
        </div>
      </header>
      <main className="py-5">{children}</main>
      <MobileTabs />
    </div>
  );
}
