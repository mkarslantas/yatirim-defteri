import { asc } from "drizzle-orm";
import { toggleArchive } from "@/app/family-actions";
import { AccountForm, OwnerChips, OwnerForm, TransferForm } from "@/components/FamilyForms";
import { getDb } from "@/lib/db/client";
import { accounts, owners } from "@/lib/db/schema";
import { accountChoices, accountOwnersMap, liveAccounts, liveBook } from "@/lib/family";
import { ACCOUNT_KINDS, OWNER_COLORS, istanbulToday } from "@/lib/family-write";
import { money } from "@/lib/format";
import { getPrefs } from "@/lib/prefs";

export const metadata = { title: "Hesaplar" };

export const dynamic = "force-dynamic";

/** Hesaplar ve sahipler (§9.15). */
export default async function AccountsPage() {
  const { scope } = await getPrefs();
  const db = getDb();
  const today = istanbulToday();
  const os = db.select().from(owners).orderBy(asc(owners.sort)).all();
  const om = accountOwnersMap(db, today);
  const { book } = await liveBook(db, today);
  const values = new Map(liveAccounts(db, { kind: "family" }, book, today).map((a) => [a.account.id, a.value]));
  const all = db.select().from(accounts).orderBy(asc(accounts.name)).all();
  const groups = [
    ...os.map((o) => ({ title: o.name, color: o.color, rows: all.filter((a) => (om.get(a.id) ?? []).length === 1 && om.get(a.id)![0].id === o.id) })),
    { title: "Ortak", color: "#e8edf5", rows: all.filter((a) => (om.get(a.id) ?? []).length > 1) },
  ].filter((g) => g.rows.length);

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="space-y-4">
        {groups.map((g) => (
          <div key={g.title} className="space-y-2">
            <h2 className="font-medium" style={{ color: g.color }}>
              {g.title}
            </h2>
            <ul className="divide-y divide-border rounded-lg border border-border bg-surface text-sm">
              {g.rows.map((a) => (
                <li key={a.id} className={`flex items-center justify-between gap-3 px-4 py-3 ${a.archived ? "opacity-50" : ""}`}>
                  <span className="min-w-0 space-y-0.5">
                    <span className="block truncate">{a.name}</span>
                    <span className="flex flex-wrap items-center gap-2 text-xs text-muted">
                      {ACCOUNT_KINDS[a.kind].label} · {a.currency === "TRY" ? "TL" : "USD"}
                      {a.institution && <> · {a.institution}</>}
                      <OwnerChips owners={(om.get(a.id) ?? []).map((o) => ({ short: `${o.short}${o.shareBp < 10_000 ? ` %${o.shareBp / 100}` : ""}`, color: o.color }))} />
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-3">
                    <span className="num">{money(values.get(a.id) ?? 0, a.currency, 0)}</span>
                    <form action={toggleArchive}>
                      <input type="hidden" name="id" value={a.id} />
                      <input type="hidden" name="archived" value={a.archived ? "0" : "1"} />
                      <button className="text-xs text-muted hover:text-foreground">{a.archived ? "Geri al" : "Arşivle"}</button>
                    </form>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
        <p className="text-xs text-muted">Arşivlenen hesap formlarda görünmez; geçmiş değerleri korunur.</p>
      </section>
      <section className="space-y-5">
        <div className="space-y-4 rounded-xl border border-border bg-surface p-5">
          <h2 className="font-medium">Kişiler</h2>
          <p className="text-xs text-muted">Kısa ad üstteki seçicide görünür. İsmi değiştirmek geçmiş kayıtları etkilemez.</p>
          {os.map((o) => (
            <OwnerForm key={o.id} owner={o} />
          ))}
          <div className="border-t border-border pt-4">
            <OwnerForm nextColor={OWNER_COLORS[os.length % OWNER_COLORS.length]} />
          </div>
        </div>
        <AccountForm
          owners={os}
          kinds={Object.entries(ACCOUNT_KINDS).filter(([k]) => k !== "BES").map(([k, v]) => [k, v.label])}
          today={today}
          defaultOwner={scope.kind === "owner" ? scope.ownerId : (os[1]?.id ?? os[0]?.id ?? "")}
        />
        <TransferForm accounts={accountChoices(db, scope)} today={today} />
      </section>
    </div>
  );
}
