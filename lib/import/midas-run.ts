import { mkdirSync } from "node:fs";
import path from "node:path";
import { and, eq, inArray, min, ne } from "drizzle-orm";
import type { DB } from "../db/client";
import { accountOwners, accounts, owners, transactions } from "../db/schema";
import { getProvider, type PriceProvider } from "../data";
import { upsertBars } from "../data/sync";
import { backfillFrom } from "../jobs";
import { createAccount } from "../family-write";
import { LedgerError } from "../ledger-write";
import { checkSplits, fetchSplits, knownSplits, registerSplits } from "../splits";
import { pdfLines } from "./pdf-lines";
import { orderStatements, parseMidas } from "./midas";
import { importMidas, type ImportReport, type Split } from "./midas-import";

export interface MidasRunOptions {
  /** Hesabın sahipleri (kişi kimlikleri). Boşsa ilk kişi. */
  people?: string[];
  /** Hesap adı. Boşsa kişinin mevcut Midas hesabı, o da yoksa "<Ad> · Midas". */
  accountName?: string;
  /** Hiçbir şey yazmadan ne ekleneceğini hesaplar. */
  dry?: boolean;
  provider?: PriceProvider;
  /** Yedeklerin yazılacağı klasör (varsayılan data/backups). */
  backupDir?: string;
  log?: (line: string) => void;
}

export interface MidasRunResult {
  account: string;
  created: boolean;
  report: ImportReport;
  /** Ardışık olmayan aylar ("2026-03" gibi eksik görünenler) */
  gaps: string[];
}

class Rollback extends Error {}
const SOURCE = "midas-import";

/**
 * Midas ekstrelerini (PDF) bir kişinin ABD hisse hesabına aktarır. Elle (`pnpm import:midas`) ve
 * otomatik içe aktarma aynı yolu kullanır. Aynı ekstreyi tekrar vermek güvenlidir.
 */
export async function runMidasImport(db: DB, files: string[], opts: MidasRunOptions = {}): Promise<MidasRunResult> {
  const log = opts.log ?? (() => {});
  if (!files.length) throw new LedgerError("Ekstre bulunamadı");
  const statements = orderStatements(await Promise.all(files.map(async (f) => parseMidas(path.basename(f), await pdfLines(f)))));
  const bad = statements.filter((s) => !s.from);
  if (bad.length) throw new LedgerError(`Midas ekstresi olarak okunamadı: ${bad.map((s) => s.file).join(", ")}`);
  const gaps: string[] = [];
  const months = statements.map((s) => s.from.slice(0, 7));
  for (let i = 1; i < months.length; i++) {
    const [y, m] = months[i - 1].split("-").map(Number);
    const want = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
    if (months[i] !== want) {
      gaps.push(want);
      log(`  ! ${want} ekstresi eksik görünüyor (${months[i - 1]} → ${months[i]})`);
    }
  }

  const all = db.select().from(owners).all().sort((a, b) => a.sort - b.sort);
  const people = opts.people?.length ? opts.people : all.slice(0, 1).map((o) => o.id);
  const unknown = people.filter((p) => !all.some((o) => o.id === p));
  if (unknown.length) throw new LedgerError(`Kişi bulunamadı: ${unknown.join(", ")}. Kişiler: ${all.map((o) => `${o.id} (${o.name})`).join(", ")}`);

  let acc = findAccount(db, people, opts.accountName);
  const name = acc?.name ?? opts.accountName ?? `${people.map((p) => all.find((o) => o.id === p)!.name).join(" + ")} · Midas`;
  // Aynı kişinin başka bir hisse hesabında işlem varsa hisseler iki kez sayılır
  const others = db
    .selectDistinct({ id: accounts.id, name: accounts.name })
    .from(accounts)
    .innerJoin(transactions, eq(transactions.accountId, accounts.id))
    .innerJoin(accountOwners, eq(accountOwners.accountId, accounts.id))
    .where(and(eq(accounts.kind, "BROKER_US"), inArray(accountOwners.ownerId, people), acc ? ne(accounts.id, acc.id) : undefined))
    .all();
  if (others.length)
    throw new LedgerError(
      `Bu kişinin başka hisse hesabında da işlem var (${others.map((o) => o.name).join(", ")}). Aynı hisseler iki kez sayılmasın diye içe aktarılmadı.`,
    );
  if (opts.dry) log(`(deneme) Hesap: ${name}${acc ? "" : ` (yeni, sahipler: ${people.join(", ")})`}`);

  // Bölünmeler: ekstre dönemindeki her sembol için sağlayıcıdan
  const provider = opts.provider ?? getProvider();
  const tickers = [...new Set(statements.flatMap((s) => s.rows.flatMap((r) => (r.kind === "TRADE" ? [r.ticker] : []))))].sort();
  const splits: Record<string, Split[]> = {};
  const asked: string[] = [];
  for (const t of tickers) {
    try {
      const first = db.select({ d: min(transactions.date) }).from(transactions).where(eq(transactions.ticker, t)).get()?.d;
      const list = await fetchSplits(provider, t, first && first < statements[0].from ? first : statements[0].from);
      // Defterdeki eski işlemler de yeni bölünmeye göre düzeltilmiş olmalı: elle girilenler ekstreyle adetten eşleşir
      if (!opts.dry && first) await checkSplits(db, provider, t, { list, save: (tx, bars) => upsertBars(tx, t, bars) });
      splits[t] = list;
      asked.push(t);
    } catch (e) {
      splits[t] = knownSplits(db, t);
      log(`  ! ${t} bölünme bilgisi alınamadı: ${e instanceof Error ? e.message : e}`);
    }
  }

  const form = () => ({ name, kind: "BROKER_US" as const, institution: "Midas", owners: people, openedAt: statements[0].from });
  let created = false;
  let report: ImportReport | undefined;
  if (opts.dry) {
    // Deneme: işlemi yap, sonra geri al
    try {
      db.transaction((tx) => {
        const t = tx as unknown as DB;
        report = importMidas(t, acc?.id ?? createAccount(t, form(), SOURCE), statements, splits);
        throw new Rollback();
      });
    } catch (e) {
      if (!(e instanceof Rollback)) throw e;
    }
  } else {
    const dir = opts.backupDir ?? path.join(process.cwd(), "data", "backups");
    mkdirSync(dir, { recursive: true });
    const backup = path.join(dir, `ice-aktarma-oncesi-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.db`);
    db.$client.prepare("VACUUM INTO ?").run(backup);
    log(`Yedek: ${backup}`);
    if (!acc) {
      const id = createAccount(db, form(), SOURCE);
      acc = db.select().from(accounts).where(eq(accounts.id, id)).get()!;
      created = true;
      log(`Hesap açıldı: ${name} (${people.join(" + ")})`);
    }
    report = importMidas(db, acc.id, statements, splits);
    for (const t of asked) registerSplits(db, t, splits[t]);
    log("Fiyat geçmişi çekiliyor…");
    await backfillFrom(db, statements[0].from, provider);
  }
  return { account: name, created, report: report!, gaps };
}

/**
 * Kişinin Midas hesabı: ad verildiyse o ad; yoksa sahipleri tam olarak bu kişiler olan, kurumu Midas
 * (ya da adı "· Midas" ile biten) tek ABD hisse hesabı.
 */
function findAccount(db: DB, people: string[], name?: string) {
  if (name) return db.select().from(accounts).where(and(eq(accounts.name, name), eq(accounts.kind, "BROKER_US"))).get();
  const want = [...people].sort().join(",");
  const list = db
    .select()
    .from(accounts)
    .where(eq(accounts.kind, "BROKER_US"))
    .all()
    .filter((a) => a.institution === "Midas" || / · Midas$/.test(a.name))
    .filter((a) => {
      const own = db.select().from(accountOwners).where(eq(accountOwners.accountId, a.id)).all().map((o) => o.ownerId).sort().join(",");
      return own === want;
    });
  return list.length === 1 ? list[0] : undefined;
}

/** Defterin son ekstreyle tutmayan yerleri (ekstrede olmayan elle girilmiş kayıt, eksik ay…). */
export function ledgerDiffs(r: ImportReport): string[] {
  return [
    ...(r.cashDiff ? [`${r.cashDiff.date} nakdi defterde ${r.cashDiff.ledger} $, ekstrede ${r.cashDiff.statement} $`] : []),
    ...r.positionDiffs.map((p) => `${p.ticker} adedi defterde ${p.ledger}, ekstrede ${p.statement}`),
  ];
}

export function formatReport(r: ImportReport): string[] {
  const out = [
    `${r.statements} ekstre (${r.from} → ${r.to})`,
    `  ${r.trades} alım/satım, ${r.cash} para hareketi, ${r.dividends} temettü eklendi; ${r.duplicates} satır zaten vardı`,
  ];
  if (r.adopted) out.push(`  ${r.adopted} elle girilmiş işlem ekstreyle eşleşti ve ekstredeki tutara göre düzeltildi`);
  if (r.adoptedCash) out.push(`  ${r.adoptedCash} elle girilmiş para hareketi ekstreyle eşleşti, ikinci kez eklenmedi`);
  if (r.coversRemoved) out.push(`  ${r.coversRemoved} "eksik nakit" yatırması silindi (gerçek para girişi ekstrede)`);
  for (const s of r.splitsApplied) out.push(`  Bölünme: ${s.ticker} ${s.date} ×${s.ratio} (${s.trades} işlem düzeltildi)`);
  for (const a of r.adjustments) out.push(`  Nakit farkı düzeltmesi ${a.date}: ${a.amount} $`);
  for (const m of r.mismatches) out.push(`  ! ${m.month} ${m.ticker}: bizde ${m.ours}, ekstrede ${m.statement}`);
  for (const l of ledgerDiffs(r)) out.push(`  ! ${l}`);
  for (const s of r.skipped) out.push(`  atlandı: ${s}`);
  out.push(`  Son nakit: ${r.endCash} $`);
  out.push(`  Son pozisyonlar: ${Object.entries(r.endPositions).map(([k, v]) => `${k} ${Number(v).toFixed(4)}`).join(", ")}`);
  return out;
}
