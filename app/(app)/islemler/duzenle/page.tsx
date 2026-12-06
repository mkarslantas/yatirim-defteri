import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { CashEditForm, TxEditForm, type CashRow } from "@/components/EditForms";
import { getDb } from "@/lib/db/client";
import { accounts, cashMovements, transactions } from "@/lib/db/schema";

export const metadata = { title: "İşlemi düzenle" };

export const dynamic = "force-dynamic";

/** İşlem / nakit hareketi düzenleme. ?t=<işlem id> ya da ?c=<hareket id> */
export default async function EditPage({ searchParams }: { searchParams: Promise<{ t?: string; c?: string }> }) {
  const { t, c } = await searchParams;
  const db = getDb();
  const acc = (id: string) => db.select().from(accounts).where(eq(accounts.id, id)).get();

  if (t) {
    const row = db.select().from(transactions).where(eq(transactions.id, Number(t))).get();
    if (!row) notFound();
    const a = acc(row.accountId)!;
    return (
      <div className="max-w-xl space-y-3">
        <h1 className="text-lg font-medium">İşlemi düzenle</h1>
        <TxEditForm row={{ id: row.id, date: row.date, ticker: row.ticker, type: row.type, qty: row.qty, price: row.price, fee: row.fee, note: row.note, account: a.name, currency: a.currency, imported: !!row.importHash }} />
      </div>
    );
  }
  if (c) {
    const row = db.select().from(cashMovements).where(eq(cashMovements.id, Number(c))).get();
    if (!row) notFound();
    if (row.type === "TRANSFER_IN" || row.type === "TRANSFER_OUT") {
      return <p className="text-sm text-muted">Transferler düzenlenmez; İşlemlerim&apos;den silip yeniden girin.</p>;
    }
    const a = acc(row.accountId)!;
    return (
      <div className="max-w-xl space-y-3">
        <h1 className="text-lg font-medium">Para hareketini düzenle</h1>
        <CashEditForm row={{ id: row.id, date: row.date, type: row.type as CashRow["type"], amount: row.amount, ticker: row.ticker, note: row.note, account: a.name, currency: a.currency }} />
      </div>
    );
  }
  notFound();
}
