import Link from "next/link";
import { asc } from "drizzle-orm";
import { CashForm, TransactionForm } from "@/components/EntryForms";
import { ImageImport } from "@/components/ImageImport";
import { aiConfigured } from "@/lib/ai/client";
import { CryptoForm, DepositForm, FundForm, GoldForm, TransferForm } from "@/components/FamilyForms";
import { getDb } from "@/lib/db/client";
import { instruments, pockets } from "@/lib/db/schema";
import { GOLD_UNITS } from "@/lib/engine";
import { accountChoices, stockPeople } from "@/lib/family";
import { istanbulToday } from "@/lib/family-write";
import { getPrefs } from "@/lib/prefs";

export const metadata = { title: "İşlem ekle" };

export const dynamic = "force-dynamic";

const TABS = [
  ["hisse", "Hisse"],
  ["goruntu", "Görüntüden"],
  ["mevduat", "Mevduat"],
  ["altin", "Altın"],
  ["fon", "Fon"],
  ["kripto", "Kripto"],
  ["nakit", "Nakit"],
  ["transfer", "Transfer"],
] as const;
type Tab = (typeof TABS)[number][0];

/** Ekle: her tür kayıt tek yerden. Kapsamda hisse hesabı yoksa mevduatla açılır (eşin telefonu). */
export default async function AddPage({ searchParams }: { searchParams: Promise<{ tur?: string; sembol?: string }> }) {
  const { tur, sembol } = await searchParams;
  const { scope } = await getPrefs();
  const db = getDb();
  const all = accountChoices(db, scope);
  const by = (...kinds: string[]) => accountChoices(db, scope, kinds);
  // Kişi ekranında, kişinin hisse hesabı yoksa varsayılan sekme mevduat (eşin telefonu); ? tur=hisse ile her zaman hisse
  const hasBroker = scope.kind === "family" || stockPeople(db).some((p) => p.id === scope.ownerId && p.accounts.length > 0);
  const tab: Tab = (TABS.find(([k]) => k === tur)?.[0] ?? (hasBroker ? "hisse" : "mevduat")) as Tab;
  const today = istanbulToday();

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <nav className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1 text-sm">
        {TABS.map(([k, l]) => (
          <Link key={k} href={`/islem-ekle?tur=${k}`} className={`shrink-0 rounded-full border px-3 py-1.5 ${tab === k ? "border-seafoam text-seafoam" : "border-border text-muted"}`}>
            {l}
          </Link>
        ))}
      </nav>
      {tab === "hisse" && <TransactionForm people={stockPeople(db)} fixedOwner={scope.kind === "owner" ? scope.ownerId : undefined} pockets={db.select().from(pockets).orderBy(asc(pockets.sort)).all()} today={today} ticker={sembol?.toUpperCase()} />}
      {tab === "goruntu" && <ImageImport people={stockPeople(db)} fixedOwner={scope.kind === "owner" ? scope.ownerId : undefined} pockets={db.select().from(pockets).orderBy(asc(pockets.sort)).all()} today={today} configured={aiConfigured()} />}
      {tab === "mevduat" && <DepositForm accounts={by("BANK_DEPOSIT", "CASH")} today={today} />}
      {tab === "altin" && <GoldForm accounts={by("GOLD", "CASH", "BANK_DEPOSIT").filter((a) => a.currency === "TRY")} units={Object.entries(GOLD_UNITS).map(([k, v]) => [k, v.label])} today={today} prices={{}} />}
      {tab === "fon" && (
        <FundForm
          accounts={by("FUND", "BANK_DEPOSIT", "CASH").filter((a) => a.currency === "TRY")}
          today={today}
          known={db
            .select()
            .from(instruments)
            .all()
            .filter((i) => i.ticker.startsWith("TEFAS:"))
            .map((i) => ({ code: i.ticker.slice(6), name: i.name, fundType: i.fundType }))}
        />
      )}
      {tab === "kripto" && (
        <CryptoForm
          accounts={by("CRYPTO")}
          today={today}
          known={db
            .select()
            .from(instruments)
            .all()
            .filter((i) => i.assetClass === "CRYPTO")
            .map((i) => i.ticker.replace(/-USD$/, ""))}
        />
      )}
      {tab === "nakit" && <CashForm accounts={all} today={today} />}
      {tab === "transfer" && <TransferForm accounts={all} today={today} />}
    </div>
  );
}
