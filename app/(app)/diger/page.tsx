import Link from "next/link";
import { logout } from "@/app/actions";
import { Icon, NAV_GROUPS } from "@/components/nav-items";

export const metadata = { title: "Diğer" };

/** Alt sekme çubuğunda zaten olanlar burada tekrar edilmez. */
const IN_TABS = new Set(["/", "/hisse-portfoy", "/mevduat"]);

/** Mobil "Diğer" menüsü: bilgisayardaki kenar çubuğuyla aynı gruplar, aynı simgeler. */
export default function MorePage() {
  return (
    <div className="space-y-5">
      <h1 className="sr-only">Diğer sayfalar</h1>
      {NAV_GROUPS.map((g) => {
        const items = g.items.filter((i) => !IN_TABS.has(i.href));
        if (!items.length) return null;
        return (
          <section key={g.title} className="space-y-1.5">
            <h2 className="px-1 text-[11px] font-medium uppercase tracking-wider text-muted">{g.title}</h2>
            <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
              {items.map((i) => (
                <li key={i.href}>
                  <Link href={i.href} className="flex items-center gap-3 px-4 py-3">
                    <Icon name={i.icon} className="h-5 w-5 text-muted" />
                    <span className="min-w-0">
                      <span className="block font-medium">{i.label}</span>
                      {i.sub && <span className="block text-sm text-muted">{i.sub}</span>}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      <form action={logout}>
        <button type="submit" className="flex w-full items-center gap-3 rounded-lg border border-border bg-surface px-4 py-3 text-left">
          <Icon name="logout" className="h-5 w-5 text-down" />
          <span>
            <span className="block font-medium text-down">Çıkış yap</span>
            <span className="block text-sm text-muted">Bu cihazda oturumu kapatır; yeniden girmek için hane şifresi gerekir</span>
          </span>
        </button>
      </form>
    </div>
  );
}
