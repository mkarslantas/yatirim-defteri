/**
 * Midas aylık ekstrelerini (PDF) içe aktarır.
 * Kullanım: pnpm import:midas "<klasör veya pdf>" [--kisiler mustafa] [--hesap "Mustafa · Midas"] [--dene]
 *  --kisiler  hesabın sahibi (varsayılan: ilk kişi). Eşin ekstreleri için: --kisiler es
 *  --dene   hiçbir şey yazmadan ne ekleneceğini gösterir
 * Aynı ekstreyi tekrar vermek güvenlidir: daha önce eklenen satırlar atlanır.
 */
import { existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { and, eq, inArray, ne } from "drizzle-orm";
import { openDb } from "../lib/db/client";
import { accountOwners, accounts, owners, transactions } from "../lib/db/schema";
import { getProvider } from "../lib/data";
import { backfillFrom } from "../lib/jobs";
import { createAccount } from "../lib/family-write";
import { pdfLines } from "../lib/import/pdf-lines";
import { orderStatements, parseMidas } from "../lib/import/midas";
import { importMidas, type Split } from "../lib/import/midas-import";

function arg(name: string) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const target = process.argv.slice(2).find((a, i, all) => !a.startsWith("--") && !all[i - 1]?.startsWith("--hesap") && !all[i - 1]?.startsWith("--kisiler"));
  if (!target || !existsSync(target)) {
    console.log('Kullanım: pnpm import:midas "<ekstre klasörü>" [--kisiler mustafa] [--hesap "Mustafa · Midas"] [--dene]');
    process.exit(1);
  }
  const dry = process.argv.includes("--dene");
  const files = statSync(target).isDirectory()
    ? readdirSync(target).filter((f) => f.toLowerCase().endsWith(".pdf")).map((f) => path.join(target, f))
    : [target];
  console.log(`${files.length} PDF okunuyor…`);
  const statements = orderStatements(await Promise.all(files.map(async (f) => parseMidas(path.basename(f), await pdfLines(f)))));
  const months = statements.map((s) => s.from.slice(0, 7));
  for (let i = 1; i < months.length; i++) {
    const [y, m] = months[i - 1].split("-").map(Number);
    const want = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
    if (months[i] !== want) console.log(`  ! ${want} ekstresi eksik görünüyor (${months[i - 1]} → ${months[i]})`);
  }

  const db = openDb();
  // Ekstre tek kişinin hesabıdır: varsayılan sahip ilk kişi (--kisiler ile değişir)
  const all = db.select().from(owners).all().sort((a, b) => a.sort - b.sort);
  const people = arg("--kisiler")?.split(",").map((s) => s.trim()) ?? all.slice(0, 1).map((o) => o.id);
  const unknown = people.filter((p) => !all.some((o) => o.id === p));
  if (unknown.length) {
    console.log(`Kişi bulunamadı: ${unknown.join(", ")}. Kişiler: ${all.map((o) => `${o.id} (${o.name})`).join(", ")}`);
    process.exit(1);
  }
  const name = arg("--hesap") ?? `${people.map((p) => all.find((o) => o.id === p)!.name).join(" + ")} · Midas`;
  let acc = db.select().from(accounts).where(and(eq(accounts.name, name), eq(accounts.kind, "BROKER_US"))).get();
  // Aynı kişinin başka bir hisse hesabında işlem varsa hisseler iki kez sayılır
  const others = db
    .selectDistinct({ id: accounts.id, name: accounts.name })
    .from(accounts)
    .innerJoin(transactions, eq(transactions.accountId, accounts.id))
    .innerJoin(accountOwners, eq(accountOwners.accountId, accounts.id))
    .where(and(eq(accounts.kind, "BROKER_US"), inArray(accountOwners.ownerId, people), acc ? ne(accounts.id, acc.id) : undefined))
    .all();
  if (others.length) {
    console.log(`Dikkat: bu kişinin başka hisse hesabında da işlem var (${others.map((o) => o.name).join(", ")}).`);
    console.log("Aynı hisseler iki kez sayılmasın diye önce: pnpm db:reset -- --evet");
    process.exit(1);
  }

  if (dry) console.log(`(deneme) Hesap: ${name}${acc ? "" : ` (yeni, sahipler: ${people.join(", ")})`}`);

  // Bölünmeler: ekstre dönemindeki her sembol için sağlayıcıdan
  const provider = getProvider();
  const tickers = [...new Set(statements.flatMap((s) => s.rows.flatMap((r) => (r.kind === "TRADE" ? [r.ticker] : []))))].sort();
  const splits: Record<string, Split[]> = {};
  for (const t of tickers) {
    try {
      const list = (await provider.splits?.(t, statements[0].from)) ?? [];
      if (list.length) splits[t] = list;
    } catch (e) {
      console.log(`  ! ${t} bölünme bilgisi alınamadı: ${e instanceof Error ? e.message : e}`);
    }
  }

  if (!dry) {
    const dir = path.join(process.cwd(), "data", "backups");
    mkdirSync(dir, { recursive: true });
    const backup = path.join(dir, `ice-aktarma-oncesi-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.db`);
    db.$client.prepare("VACUUM INTO ?").run(backup);
    console.log(`Yedek: ${backup}`);
  }
  if (!acc) {
    if (dry) {
      console.log("(deneme) Hesap henüz yok; deneme için geçici olarak oluşturulmuyor. Sayılar aşağıda:");
    } else {
      const id = createAccount(db, { name, kind: "BROKER_US", institution: "Midas", owners: people, openedAt: statements[0].from }, source());
      acc = db.select().from(accounts).where(eq(accounts.id, id)).get()!;
      console.log(`Hesap açıldı: ${name} (${people.join(" + ")})`);
    }
  }

  const run = (accountId: string) => importMidas(db, accountId, statements, splits);
  let rep;
  if (dry) {
    // Deneme: işlemi yap, sonra geri al
    try {
      db.transaction((tx) => {
        const t = tx as unknown as typeof db;
        const id = acc?.id ?? createAccount(t, { name, kind: "BROKER_US", institution: "Midas", owners: people, openedAt: statements[0].from }, source());
        rep = importMidas(t, id, statements, splits);
        throw new Rollback();
      });
    } catch (e) {
      if (!(e instanceof Rollback)) throw e;
    }
  } else {
    rep = run(acc!.id);
  }
  report(rep!);
  if (!dry) {
    console.log("Fiyat geçmişi çekiliyor…");
    await backfillFrom(db, statements[0].from, provider);
    console.log("Tamam. Uygulamayı yenile.");
  }
}

class Rollback extends Error {}
const source = () => "midas-import";

function report(r: import("../lib/import/midas-import").ImportReport) {
  console.log(`\n${r.statements} ekstre (${r.from} → ${r.to})`);
  console.log(`  ${r.trades} alım/satım, ${r.cash} para hareketi, ${r.dividends} temettü eklendi; ${r.duplicates} satır zaten vardı`);
  if (r.adopted) console.log(`  ${r.adopted} elle girilmiş işlem ekstreyle eşleşti ve ekstredeki tutara göre düzeltildi`);
  for (const s of r.splitsApplied) console.log(`  Bölünme: ${s.ticker} ${s.date} ×${s.ratio} (${s.trades} işlem düzeltildi)`);
  for (const a of r.adjustments) console.log(`  Nakit farkı düzeltmesi ${a.date}: ${a.amount} $`);
  for (const m of r.mismatches) console.log(`  ! ${m.month} ${m.ticker}: bizde ${m.ours}, ekstrede ${m.statement}`);
  for (const s of r.skipped) console.log(`  atlandı: ${s}`);
  console.log(`  Son nakit: ${r.endCash} $`);
  console.log(`  Son pozisyonlar: ${Object.entries(r.endPositions).map(([k, v]) => `${k} ${Number(v).toFixed(4)}`).join(", ")}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
