/**
 * AgeSA BES "Hesap Hareketleri" dökümlerini (PDF) içe aktarır.
 * Kullanım: pnpm import:bes "<klasör veya pdf>" [--kisi aydogan-arslantas] [--dene]
 *  --kisi  dökümdeki ad bir kişiyle eşleşmezse sahibi belirtir (tek dosya için)
 *  --dene  hiçbir şey yazmadan ne yapılacağını gösterir
 * Her sözleşme için başlangıçtan bugüne tek döküm yeter. Aynı dökümü tekrar vermek güvenlidir;
 * sonraki dökümler yalnız yeni katkıları ve güncel birikimi ekler.
 */
import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { openDb } from "../lib/db/client";
import { owners } from "../lib/db/schema";
import { AgesaParseError, parseAgesa } from "../lib/import/agesa";
import { importBesStatement, matchOwner } from "../lib/import/bes-import";
import { pdfLines } from "../lib/import/pdf-lines";

function arg(name: string) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
}
const tl = (v: string) => `${new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(v))} ₺`;

async function main() {
  const target = process.argv.slice(2).find((a, i, all) => !a.startsWith("--") && all[i - 1] !== "--kisi");
  if (!target || !existsSync(target)) {
    console.log('Kullanım: pnpm import:bes "<döküm klasörü>" [--kisi <kişi id>] [--dene]');
    process.exit(1);
  }
  const dry = process.argv.includes("--dene");
  const files = statSync(target).isDirectory()
    ? readdirSync(target)
        .filter((f) => f.toLowerCase().endsWith(".pdf"))
        .map((f) => path.join(target, f))
    : [target];
  const db = openDb();
  const people = db.select().from(owners).all();
  const forced = arg("--kisi");
  if (forced && !people.some((o) => o.id === forced)) {
    console.log(`Kişi bulunamadı: ${forced}. Kişiler: ${people.map((o) => `${o.id} (${o.name})`).join(", ")}`);
    process.exit(1);
  }

  const parsed = [];
  for (const f of files) {
    try {
      parsed.push({ file: path.basename(f), st: parseAgesa(await pdfLines(f)) });
    } catch (e) {
      console.log(`- ${path.basename(f)}: ${e instanceof AgesaParseError ? e.message : String(e)}`);
    }
  }
  // Aynı sözleşmenin dökümleri eskiden yeniye
  parsed.sort((a, b) => (a.st.to < b.st.to ? -1 : 1));
  let failed = 0;
  for (const { file, st } of parsed) {
    const owner = forced ?? matchOwner(db, st.holder);
    if (!owner) {
      failed++;
      console.log(`- ${file} (sözleşme ${st.contractNo}): döküm sahibi bir kişiyle eşleşmedi. --kisi ile belirt. Kişiler: ${people.map((o) => o.id).join(", ")}`);
      continue;
    }
    const r = importBesStatement(db, st, owner, { dryRun: dry });
    const who = people.find((o) => o.id === owner)!.name;
    const what =
      r.action === "created"
        ? `yeni sözleşme (giriş ${st.startDate}, ${st.contributions.length} tahsilat okundu)`
        : r.action === "updated"
          ? `${r.added.K} katkı + ${r.added.D} devlet katkısı eklendi${r.matched ? `, ${r.matched} katkı zaten girilmişti` : ""}${r.removedEstimates ? `, ${r.removedEstimates} tahmini devlet katkısı gerçeğiyle değişti` : ""}`
          : "atlandı";
    console.log(`- ${file} · ${who} · sözleşme ${st.contractNo}: ${what}`);
    console.log(`    birikim ${tl(st.ownValue)} (ödenen ${tl(st.paidOwn)}) · devlet katkısı ${tl(st.stateValue)} (yatan ${tl(st.paidState)}) · ${st.valueDate}`);
    for (const n of r.notes) console.log(`    ! ${n}`);
  }
  if (dry) console.log("\n--dene: hiçbir şey yazılmadı.");
  if (failed) process.exit(2);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
