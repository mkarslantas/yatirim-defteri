import { desc } from "drizzle-orm";
import Link from "next/link";
import { removeCash, removeTransaction } from "@/app/actions";
import { getDb } from "@/lib/db/client";
import { accounts, cashMovements, transactions } from "@/lib/db/schema";
import { D, GOLD_UNITS, weightOf } from "@/lib/engine";
import { loadLedger } from "@/lib/db/ledger";
import { money, qty, trDate } from "@/lib/format";

const monthLabel = (ym: string) => new Date(`${ym}-15T12:00:00Z`).toLocaleDateString("tr-TR", { month: "long", year: "numeric" });
import { getPrefs } from "@/lib/prefs";

export const metadata = { title: "İşlemler" };

export const dynamic = "force-dynamic";

const TX_LABEL = { BUY: "Alış", SELL: "Satış", OPEN: "Zaten vardı" } as const;
const CASH_LABEL: Record<string, string> = {
  DEPOSIT: "Para yatırma",
  WITHDRAW: "Para çekme",
  ADJUST: "Düzeltme",
  TRANSFER_IN: "Transfer (gelen)",
  TRANSFER_OUT: "Transfer (giden)",
  DIVIDEND: "Temettü",
  WITHHOLDING_TAX: "Stopaj",
  FEE: "Ücret",
  INTEREST: "Faiz",
  OPENING_BALANCE: "Açılış bakiyesi",
};

/** İşlemlerim (§9.3): işlem ve nakit hareketleri, en yeni üstte. */
type Filters = { sembol?: string; hata?: string; hesap?: string; tur?: string; q?: string; bas?: string; bit?: string; say?: string };

/** İlk açılışta gösterilen kayıt sayısı: binlerce satırı birden çizmek sayfayı saniyelerce bekletiyordu. */
const PAGE = 150;

/** Tür filtresi: tek tek türler ya da "tüm işlemler / tüm nakit" */
const KIND_OPTIONS: [string, string][] = [
  ["islem", "Tüm alım-satımlar"],
  ["BUY", "Alış"],
  ["SELL", "Satış"],
  ["OPEN", "Zaten vardı"],
  ["nakit", "Tüm nakit hareketleri"],
  ...Object.entries(CASH_LABEL),
];

export default async function TransactionsPage({ searchParams }: { searchParams: Promise<Filters> }) {
  const sp = await searchParams;
  const { sembol, hata } = sp;
  const hesap = sp.hesap || "";
  const tur = sp.tur || "";
  const q = (sp.q ?? "").trim().toLocaleLowerCase("tr");
  const bas = /^\d{4}-\d{2}-\d{2}$/.test(sp.bas ?? "") ? sp.bas! : "";
  const bit = /^\d{4}-\d{2}-\d{2}$/.test(sp.bit ?? "") ? sp.bit! : "";
  const filtered = Boolean(hesap || tur || q || bas || bit);
  const inRange = (d: string) => (!bas || d >= bas) && (!bit || d <= bit);
  const wantTx = (type: string) => !tur || tur === "islem" || tur === type;
  const wantCash = (type: string) => !sembol && (!tur || tur === "nakit" || tur === type);
  const { scope } = await getPrefs();
  const db = getDb();
  const { shares } = loadLedger(db);
  const today = new Date().toISOString().slice(0, 10);
  const accName = new Map(db.select().from(accounts).all().map((a) => [a.id, a.name]));
  const accCcy = new Map(db.select().from(accounts).all().map((a) => [a.id, a.currency]));
  const visible = (id: string) => !weightOf(scope, id, today, shares).isZero();

  type Row = { key: string; date: string; seq: number; account: string; what: string; detail: string; amount: string; del: () => React.ReactNode };
  const rows: Row[] = [
    ...db
      .select()
      .from(transactions)
      .orderBy(desc(transactions.date), desc(transactions.seq))
      .all()
      .filter((t) => visible(t.accountId) && (!sembol || t.ticker === sembol) && (!hesap || t.accountId === hesap) && wantTx(t.type) && inRange(t.date))
      .map((t) => ({
        key: `t${t.id}`,
        date: t.date,
        seq: t.seq,
        account: accName.get(t.accountId) ?? t.accountId,
        what: `${TX_LABEL[t.type]} · ${GOLD_UNITS[t.ticker]?.label ?? (t.ticker.startsWith("BES:") ? (t.ticker.endsWith(":D") ? "BES devlet katkısı birimi" : "BES birimi") : t.ticker.replace("TEFAS:", "Fon ").replace(/^(.+)-USD$/, "$1 (kripto)"))}`,
        detail: `${qty(D(t.qty))} × ${money(D(t.price), accCcy.get(t.accountId))}${t.note ? ` · ${t.note}` : ""}`,
        amount: money(D(t.qty).times(t.price), accCcy.get(t.accountId)),
        del: () => (
          <form action={removeTransaction} className="flex items-center gap-3">
            <Link href={`/islemler/duzenle?t=${t.id}`} className="text-xs text-muted hover:text-foreground">
              Düzenle
            </Link>
            <input type="hidden" name="id" value={t.id} />
            <button className="text-xs text-muted hover:text-down" title="Sil">
              Sil
            </button>
          </form>
        ),
      })),
    ...(sembol
      ? []
      : db
          .select()
          .from(cashMovements)
          .orderBy(desc(cashMovements.date))
          .all()
          .filter((c) => visible(c.accountId) && (!hesap || c.accountId === hesap) && wantCash(c.type) && inRange(c.date))
          .map((c) => ({
            key: `c${c.id}`,
            date: c.date,
            seq: -1,
            account: accName.get(c.accountId) ?? c.accountId,
            what: CASH_LABEL[c.type] ?? c.type,
            detail: [c.ticker, c.note].filter(Boolean).join(" · "),
            amount: money(D(c.amount), c.currency),
            del: () => (
              <form action={removeCash} className="flex items-center gap-3">
                {c.type !== "TRANSFER_IN" && c.type !== "TRANSFER_OUT" && (
                  <Link href={`/islemler/duzenle?c=${c.id}`} className="text-xs text-muted hover:text-foreground">
                    Düzenle
                  </Link>
                )}
                <input type="hidden" name="id" value={c.id} />
                <button className="text-xs text-muted hover:text-down" title="Sil">
                  Sil
                </button>
              </form>
            ),
          }))),
  ]
    .filter((r) => !q || `${r.what} ${r.detail} ${r.account}`.toLocaleLowerCase("tr").includes(q))
    .sort((a, b) => (a.date === b.date ? b.seq - a.seq : a.date < b.date ? 1 : -1));

  const limit = Math.max(PAGE, Math.min(Number(sp.say) || PAGE, 100_000));
  const shown = rows.slice(0, limit);
  const rest = rows.length - shown.length;
  const monthTotal = new Map<string, number>();
  for (const r of rows) monthTotal.set(r.date.slice(0, 7), (monthTotal.get(r.date.slice(0, 7)) ?? 0) + 1);
  const groups = [...Map.groupBy(shown, (r) => r.date.slice(0, 7))];
  const moreHref = (n: number) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries({ sembol, hesap, tur, q: sp.q, bas, bit })) if (v) u.set(k, v);
    u.set("say", String(n));
    return `/islemler?${u}`;
  };
  const accountOptions = db
    .select()
    .from(accounts)
    .all()
    .filter((a) => visible(a.id))
    .sort((a, b) => a.name.localeCompare(b.name, "tr"));
  const field = "rounded-md border border-border bg-background px-2 py-1.5 text-sm";
  return (
    <div className="space-y-4">
      <div className="flex items-baseline justify-between">
        <h1 className="text-lg font-medium">İşlemlerim{sembol ? ` · ${sembol}` : ""}</h1>
        <span className="text-sm text-muted">{rows.length} kayıt</span>
      </div>
      <form method="get" className="grid gap-2 rounded-lg border border-border bg-surface p-3 sm:grid-cols-[1fr_1fr_1fr_auto_auto_auto] sm:items-end" aria-label="Filtre">
        {sembol && <input type="hidden" name="sembol" value={sembol} />}
        <label className="space-y-1 text-xs text-muted">
          <span>Hesap</span>
          <select name="hesap" defaultValue={hesap} className={`${field} w-full text-foreground`}>
            <option value="">Tüm hesaplar</option>
            {accountOptions.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-xs text-muted">
          <span>Tür</span>
          <select name="tur" defaultValue={tur} className={`${field} w-full text-foreground`}>
            <option value="">Tümü</option>
            {KIND_OPTIONS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-xs text-muted">
          <span>Ara</span>
          <input name="q" defaultValue={sp.q ?? ""} placeholder="Sembol, not…" className={`${field} w-full text-foreground`} />
        </label>
        <div className="grid grid-cols-2 gap-2 sm:contents">
          <label className="space-y-1 text-xs text-muted">
            <span>Başlangıç</span>
            <input type="date" name="bas" defaultValue={bas} className={`${field} w-full text-foreground`} />
          </label>
          <label className="space-y-1 text-xs text-muted">
            <span>Bitiş</span>
            <input type="date" name="bit" defaultValue={bit} className={`${field} w-full text-foreground`} />
          </label>
        </div>
        <div className="flex items-center gap-2">
          <button className="rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-accent-fg hover:bg-accent-strong">Filtrele</button>
          {(filtered || sembol) && (
            <Link href="/islemler" className="text-sm text-muted hover:text-foreground">
              Temizle
            </Link>
          )}
        </div>
      </form>
      {rows.length === 0 && <p className="rounded-lg border border-border bg-surface p-4 text-sm text-muted">Bu filtreye uyan kayıt yok.</p>}
      {hata && <p className="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-down">{hata}</p>}
      {groups.map(([month, list]) => (
        <section key={month} className="space-y-1.5">
          <h2 className="flex items-baseline justify-between px-1 text-sm text-seafoam">
            <span>{monthLabel(month)}</span>
            <span className="text-xs text-muted">{monthTotal.get(month)} kayıt</span>
          </h2>
          <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
            {list.map((r) => (
              <li key={r.key} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                <div className="min-w-0">
                  <div className="font-medium">{r.what}</div>
                  <div className="truncate text-xs text-muted">
                    <span className="num">{trDate(r.date, true)}</span> · {r.account}
                    {r.detail ? ` · ${r.detail}` : ""}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <span className="num">{r.amount}</span>
                  {r.del()}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {rest > 0 && (
        <div className="flex flex-wrap items-center justify-center gap-3 rounded-lg border border-border bg-surface p-3 text-sm">
          <span className="text-muted">
            {shown.length} / {rows.length} kayıt gösteriliyor
          </span>
          <Link href={moreHref(limit + 300)} scroll={false} className="rounded-md bg-accent px-3 py-1.5 font-medium text-accent-fg hover:bg-accent-strong">
            Daha eski {Math.min(300, rest)} kaydı göster
          </Link>
          <Link href={moreHref(rows.length)} scroll={false} className="text-muted hover:text-foreground">
            Hepsini göster
          </Link>
        </div>
      )}
    </div>
  );
}
