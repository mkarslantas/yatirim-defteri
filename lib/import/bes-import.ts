import { eq } from "drizzle-orm";
import { createBesContract, recordBesFlows, removeEstimatedState, setBesValue } from "../bes";
import type { DB } from "../db/client";
import { besContracts, cashMovements, owners } from "../db/schema";
import { D, addDays } from "../engine";
import type { AgesaStatement } from "./agesa";

export interface BesImportReport {
  contractNo: string;
  accountId: string | null;
  action: "created" | "updated" | "skipped";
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

/**
 * Bir dökümü içe aktarır.
 * - Sözleşme yoksa: dökümün tarihindeki birikim açılış olarak girer (kâr sayılmaz), ödenen toplamlar maliyet olur.
 * - Varsa: önceki dökümden sonraki katkılar eklenir (tek dokunuşla girilmiş aynı tutarlı katkı ±10 gün içinde
 *   varsa tekrar eklenmez; tahmini devlet katkıları silinip gerçeği yazılır), sonra birikim güncellenir.
 * Aynı dökümü tekrar vermek güvenlidir.
 */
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
    return report;
  }

  report.accountId = existing.accountId;
  const since = existing.importedThrough ?? st.from;
  if (st.to <= since) {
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
