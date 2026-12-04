import { asc } from "drizzle-orm";
import { CashForm, TransactionForm } from "@/components/EntryForms";
import { getDb } from "@/lib/db/client";
import { accounts, pockets } from "@/lib/db/schema";

export const dynamic = "force-dynamic";

export default function AddPage() {
  const db = getDb();
  const accs = db.select().from(accounts).orderBy(asc(accounts.name)).all().filter((a) => !a.archived);
  const brokers = accs.filter((a) => a.kind === "BROKER_US");
  const pks = db.select().from(pockets).orderBy(asc(pockets.sort)).all();
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <TransactionForm accounts={brokers} pockets={pks} today={today} />
      <CashForm accounts={accs} today={today} />
    </div>
  );
}
