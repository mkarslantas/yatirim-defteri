import { eq } from "drizzle-orm";
import { addBesContribution, createBesContract, recordBesFlows, removeEstimatedState, setBesValue, writeBesHistory, type BesHistory } from "../bes";
import type { DB } from "../db/client";
import { accountOwners, accounts, besContracts, cashMovements, owners, transactions } from "../db/schema";
import { D, addDays } from "../engine";
import { maskMatches, type AgesaReceipt, type AgesaStatement } from "./agesa";

export interface BesImportReport {
  contractNo: string;
  accountId: string | null;
  action: "created" | "updated" | "history" | "skipped";
  added: { K: number; D: number };
  matched: number;
  removedEstimates: number;
  ownValue: string;
  stateValue: string;
  notes: string[];
}

const fold = (s: string) =>
  s
    .toLocaleLowerCase("tr-TR")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ı/g, "i");

/** Döküm sahibinin adını kişilerle eşleştirir: kişinin adındaki her kelime dökümdeki adda geçmeli. */
export function matchOwner(db: DB, holder: string): string | null {
  const words = new Set(fold(holder).split(/\s+/));
  const hits = db
    .select()
    .from(owners)
    .all()
    .filter((o) => fold(o.name).split(/\s+/).every((w) => words.has(w)));
  return hits.length === 1 ? hits[0].id : null;
}

/** Klasör adı → kişi: kısa ad, adın ilk kelimesi ya da tam ad (ör. bes/Aydoğan/…). */
export function ownerFromFolder(db: DB, folder: string): string | null {
  const f = fold(folder.trim());
  const hits = db
    .select()
    .from(owners)
    .all()
    .filter((o) => fold(o.short) === f || fold(o.name) === f || fold(o.name).split(/\s+/)[0] === f || o.id === f);
  return hits.length === 1 ? hits[0].id : null;
}

/**
 * Bir dökümü içe aktarır.
 * - Sözleşme yoksa: dökümün tarihindeki birikim açılış olarak girer (kâr sayılmaz), ödenen toplamlar maliyet olur.
 * - Varsa: önceki dökümden sonraki katkılar eklenir (tek dokunuşla girilmiş aynı tutarlı katkı ±10 gün içinde
 *   varsa tekrar eklenmez; tahmini devlet katkıları silinip gerçeği yazılır), sonra birikim güncellenir.
 * Aynı dökümü tekrar vermek güvenlidir.
 */
const historyOf = (st: AgesaStatement): BesHistory => ({
  startDate: st.startDate,
  valueDate: st.valueDate,
  parts: {
    K: { paid: st.paidOwn, value: st.ownValue, flows: st.contributions.filter((c) => c.part === "K") },
    D: { paid: st.paidState, value: st.stateValue, flows: st.contributions.filter((c) => c.part === "D") },
  },
});

/** Döküm günü "var olan birikim" olarak açılmış, geçmişi henüz yazılmamış sözleşme mi? */
function needsHistory(db: DB, accountId: string, st: AgesaStatement) {
  const txs = db.select().from(transactions).where(eq(transactions.accountId, accountId)).all();
  return txs.some((t) => t.type === "OPEN" && t.date === st.valueDate && t.note === "Var olan birikim") && !txs.some((t) => t.date <= st.valueDate && t.type !== "OPEN");
}

export function importBesStatement(db: DB, st: AgesaStatement, ownerId: string, opts: { dryRun?: boolean } = {}): BesImportReport {
  const report: BesImportReport = {
    contractNo: st.contractNo,
    accountId: null,
    action: "skipped",
    added: { K: 0, D: 0 },
    matched: 0,
    removedEstimates: 0,
    ownValue: st.ownValue,
    stateValue: st.stateValue,
    notes: [...st.warnings],
  };
  const existing = db.select().from(besContracts).where(eq(besContracts.contractNo, st.contractNo)).get();

  if (!existing) {
    report.action = "created";
    if (opts.dryRun) return report;
    const ks = st.contributions.filter((c) => c.part === "K").slice(-3);
    const monthly = ks.length === 3 && ks.every((c) => c.amount === ks[0].amount) ? ks[0].amount : undefined;
    report.accountId = createBesContract(
      db,
      {
        ownerId,
        name: `${db.select().from(owners).where(eq(owners.id, ownerId)).get()?.short ?? "BES"} · AgeSA ${st.contractNo}`,
        startDate: st.startDate,
        asOf: st.valueDate,
        contractNo: st.contractNo,
        ownValue: st.ownValue,
        ownPaid: st.paidOwn,
        stateValue: st.stateValue,
        statePaid: st.paidState,
        monthlyAmount: monthly,
        importedThrough: st.to,
      },
      "import:agesa",
    );
    // Katkılar kendi günlerine yazılır: birikim grafikte zamanla büyür
    writeBesHistory(db, report.accountId, historyOf(st));
    return report;
  }

  report.accountId = existing.accountId;
  const since = existing.importedThrough ?? st.from;
  if (st.to <= since) {
    // Eski içe aktarma: yalnız döküm günü açılış vardı → geçmişi şimdi yaz
    if (needsHistory(db, existing.accountId, st)) {
      report.action = "history";
      if (!opts.dryRun) writeBesHistory(db, existing.accountId, historyOf(st));
      return report;
    }
    report.notes.push(`Bu döküm (${st.to}'e kadar) zaten içe aktarılmış`);
    return report;
  }
  if (st.from > addDays(since, 1)) report.notes.push(`Arada boşluk var: önceki döküm ${since}'e kadar, bu döküm ${st.from}'den başlıyor`);
  report.action = "updated";

  const manual = db
    .select()
    .from(cashMovements)
    .where(eq(cashMovements.accountId, existing.accountId))
    .all()
    .filter((c) => c.type === "DEPOSIT" && c.date > since);
  const used = new Set<number>();
  const fresh = st.contributions.filter((c) => c.date > since);
  const toAdd = fresh.filter((c) => {
    if (c.part === "D") return true;
    const m = manual.find((x) => !used.has(x.id) && D(x.amount).eq(c.amount) && Math.abs(Date.parse(x.date) - Date.parse(c.date)) <= 10 * 86_400_000);
    if (m) {
      used.add(m.id);
      report.matched++;
      return false;
    }
    return true;
  });
  report.added = { K: toAdd.filter((c) => c.part === "K").length, D: toAdd.filter((c) => c.part === "D").length };
  if (opts.dryRun) return report;

  report.removedEstimates = removeEstimatedState(db, existing.accountId, since);
  recordBesFlows(db, existing.accountId, toAdd, "import:agesa");
  setBesValue(db, { accountId: existing.accountId, date: st.valueDate, ownValue: st.ownValue, stateValue: st.stateValue }, "import:agesa");
  db.update(besContracts).set({ importedThrough: st.to, startDate: st.startDate }).where(eq(besContracts.accountId, existing.accountId)).run();
  return report;
}

export interface ReceiptReport {
  receiptNo: string;
  accountId: string | null;
  accountName: string | null;
  action: "added" | "skipped" | "failed";
  state: string | null;
  note: string;
}

/**
 * Tahsilat makbuzu: katkıyı kişinin sözleşmesine tahmini devlet katkısıyla ekler (tek dokunuşla aynı).
 * Kişinin birden çok sözleşmesi varsa yıldızlı numarayla seçilir; seçilemezse eklenmez.
 * Aynı makbuz, dökümün zaten kapsadığı tarih ya da ±10 gün içinde aynı tutarlı katkı varsa atlanır.
 */
export function importBesReceipt(db: DB, r: AgesaReceipt, ownerId: string, opts: { dryRun?: boolean; accountId?: string } = {}): ReceiptReport {
  const out: ReceiptReport = { receiptNo: r.receiptNo, accountId: null, accountName: null, action: "failed", state: null, note: "" };
  const mine = new Set(db.select().from(accountOwners).where(eq(accountOwners.ownerId, ownerId)).all().map((x) => x.accountId));
  const all = db.select().from(accounts).all().filter((a) => a.kind === "BES" && !a.archived);
  const contracts = new Map(db.select().from(besContracts).all().map((c) => [c.accountId, c]));
  let cands = opts.accountId ? all.filter((a) => a.id === opts.accountId) : all.filter((a) => mine.has(a.id));
  if (!opts.accountId && cands.length > 1 && r.maskedContract) {
    const byMask = cands.filter((a) => contracts.get(a.id)?.contractNo && maskMatches(r.maskedContract!, contracts.get(a.id)!.contractNo!));
    if (byMask.length === 1) cands = byMask;
  }
  if (cands.length !== 1) {
    out.note = cands.length ? `${cands.length} sözleşme var, hangisi olduğu anlaşılmadı (--hesap ile belirt: ${cands.map((a) => a.id).join(", ")})` : "Bu kişinin BES sözleşmesi yok: önce Hesap Hareketleri dökümünü içe aktar";
    return out;
  }
  const acc = cands[0];
  const c = contracts.get(acc.id);
  out.accountId = acc.id;
  out.accountName = acc.name;
  const cash = db.select().from(cashMovements).where(eq(cashMovements.accountId, acc.id)).all();
  if (cash.some((m) => m.note?.includes(`makbuz ${r.receiptNo}`))) {
    out.action = "skipped";
    out.note = "Bu makbuz zaten eklenmiş";
    return out;
  }
  if (r.date < acc.openedAt || (c?.importedThrough && r.date <= c.importedThrough)) {
    out.action = "skipped";
    out.note = "Bu katkı dökümün kapsadığı döneme giriyor, zaten sayılmış";
    return out;
  }
  const near = cash.find((m) => m.type === "DEPOSIT" && D(m.amount).eq(r.amount) && Math.abs(Date.parse(m.date) - Date.parse(r.date)) <= 10 * 86_400_000);
  if (near) {
    out.action = "skipped";
    out.note = `${near.date} günü aynı tutarlı katkı zaten girilmiş`;
    return out;
  }
  out.action = "added";
  if (opts.dryRun) return out;
  const res = addBesContribution(db, { accountId: acc.id, date: r.date, amount: r.amount, withState: true, note: `makbuz ${r.receiptNo}` }, "import:agesa-makbuz");
  out.state = res.state;
  return out;
}
