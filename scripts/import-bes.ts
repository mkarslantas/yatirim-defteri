/**
 * AgeSA BES "Hesap Hareketleri" dökümlerini ve tahsilat makbuzlarını (PDF) içe aktarır.
 * Kullanım: pnpm import:bes "<klasör veya pdf>" [--kisi aydogan-arslantas] [--hesap <hesap id>] [--dene]
 * Klasör düzeni: bes/<Kişi>/<dosya>.pdf (ör. bes/Aydoğan/2744501.pdf). Kişi klasör adından
 * (kısa ad) bulunur; dökümdeki "Sayın …" ödeyendir, sözleşme sahibi olmayabilir.
 *  --kisi   kişiyi elle belirtir (klasörsüz tek dosya için)
 *  --hesap  makbuz için sözleşme (kişinin birden çok sözleşmesi varsa)
 * Makbuz yalnız katkıyı ekler (tahmini devlet katkısıyla); birikim için ara sıra döküm de gerekir.
 *  --dene  hiçbir şey yazmadan ne yapılacağını gösterir
 * Her sözleşme için başlangıçtan bugüne tek döküm yeter. Aynı dökümü tekrar vermek güvenlidir;
 * sonraki dökümler yalnız yeni katkıları ve güncel birikimi ekler.
 */
import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { openDb } from "../lib/db/client";
import { owners } from "../lib/db/schema";
import { AgesaParseError, isAgesaReceipt, parseAgesa, parseAgesaReceipt, type AgesaReceipt } from "../lib/import/agesa";
import { importBesReceipt, importBesStatement, matchOwner, ownerFromFolder } from "../lib/import/bes-import";
import { pdfLines } from "../lib/import/pdf-lines";

function arg(name: string) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
}
const tl = (v: string) => `${new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(v))} ₺`;

async function main() {
  const target = process.argv.slice(2).find((a, i, all) => !a.startsWith("--") && all[i - 1] !== "--kisi" && all[i - 1] !== "--hesap");
  if (!target || !existsSync(target)) {
    console.log('Kullanım: pnpm import:bes "<döküm klasörü>" [--kisi <kişi id>] [--dene]');
    process.exit(1);
  }
  const dry = process.argv.includes("--dene");
  // Alt klasörler dahil (bes/<Kişi>/…)
  const walk = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.toLowerCase().endsWith(".pdf") ? [path.join(dir, e.name)] : [],
    );
  const files = statSync(target).isDirectory() ? walk(target) : [target];
  const root = statSync(target).isDirectory() ? path.resolve(target) : null;
  /** Dosyanın kişi klasörü: kök altındaki ilk klasör adı */
  const folderOf = (f: string) => {
    const rel = root ? path.relative(root, path.resolve(f)).split(path.sep) : [];
    return rel.length > 1 ? rel[0].normalize("NFC") : null;
  };
  console.log(`${files.length} PDF bulundu.`);
  const db = openDb();
  const people = db.select().from(owners).all();
  const forced = arg("--kisi");
  if (forced && !people.some((o) => o.id === forced)) {
    console.log(`Kişi bulunamadı: ${forced}. Kişiler: ${people.map((o) => `${o.id} (${o.name})`).join(", ")}`);
    process.exit(1);
  }

  const parsed: { file: string; folder: string | null; st: ReturnType<typeof parseAgesa> }[] = [];
  const receipts: { file: string; folder: string | null; r: AgesaReceipt }[] = [];
  for (const f of files) {
    try {
      const lines = await pdfLines(f);
      const file = root ? path.relative(root, f) : path.basename(f);
      if (isAgesaReceipt(lines)) receipts.push({ file, folder: folderOf(f), r: parseAgesaReceipt(lines) });
      else parsed.push({ file, folder: folderOf(f), st: parseAgesa(lines) });
    } catch (e) {
      console.log(`- ${path.basename(f)}: ${e instanceof AgesaParseError ? e.message : String(e)}`);
    }
  }
  // Aynı sözleşmenin dökümleri eskiden yeniye
  parsed.sort((a, b) => (a.st.to < b.st.to ? -1 : 1));
  let failed = 0;
  const shorts = people.map((o) => o.short).join(", ");
  for (const { file, folder, st } of parsed) {
    // Dökümdeki ad ödeyendir (çocukların sözleşmelerinde de ebeveyn): kişi klasörden ya da --kisi'den.
    const owner = forced ?? (folder ? ownerFromFolder(db, folder) : null);
    if (!owner) {
      failed++;
      console.log(
        folder
          ? `- ${file}: "${folder}" klasörü bir kişiyle eşleşmedi. Klasör adı kişinin kısa adı olmalı: ${shorts}`
          : `- ${file} (sözleşme ${st.contractNo}): kimin sözleşmesi olduğu bilinmiyor. Kişinin klasörüne koy (ör. bes/${people[0]?.short ?? "Kişi"}/) ya da --kisi ile belirt.`,
      );
      continue;
    }
    const r = importBesStatement(db, st, owner, { dryRun: dry });
    const who = people.find((o) => o.id === owner)!.name;
    const what =
      r.action === "created"
        ? `yeni sözleşme (giriş ${st.startDate}, ${st.contributions.length} tahsilat okundu)`
        : r.action === "history"
          ? `geçmiş yazıldı (${st.contributions.length} katkı kendi tarihinde, giriş ${st.startDate})`
          : r.action === "updated"
          ? `${r.added.K} katkı + ${r.added.D} devlet katkısı eklendi${r.matched ? `, ${r.matched} katkı zaten girilmişti` : ""}${r.removedEstimates ? `, ${r.removedEstimates} tahmini devlet katkısı gerçeğiyle değişti` : ""}`
          : "atlandı";
    console.log(`- ${file} · ${who} · sözleşme ${st.contractNo}: ${what}`);
    console.log(`    birikim ${tl(st.ownValue)} (ödenen ${tl(st.paidOwn)}) · devlet katkısı ${tl(st.stateValue)} (yatan ${tl(st.paidState)}) · ${st.valueDate}`);
    for (const n of r.notes) console.log(`    ! ${n}`);
  }
  // Makbuzlar dökümlerden sonra, eskiden yeniye
  receipts.sort((a, b) => (a.r.date < b.r.date ? -1 : 1));
  for (const { file, folder, r } of receipts) {
    // Makbuzda sözleşme sahibinin adı yazar; klasör de varsa ikisi aynı kişiyi göstermeli.
    const owner = forced ?? matchOwner(db, r.holder) ?? (folder ? ownerFromFolder(db, folder) : null);
    if (!owner) {
      failed++;
      console.log(`- ${file} (makbuz ${r.receiptNo}): sözleşme sahibi bir kişiyle eşleşmedi. --kisi ile belirt.`);
      continue;
    }
    const x = importBesReceipt(db, r, owner, { dryRun: dry, accountId: arg("--hesap") });
    if (x.action === "failed") failed++;
    const head = `- ${file} · makbuz ${r.receiptNo} · ${r.date} · ${tl(r.amount)}${x.accountName ? ` → ${x.accountName}` : ""}`;
    console.log(
      x.action === "added"
        ? `${head}: eklendi${x.state && Number(x.state) > 0 ? ` (+ tahmini devlet katkısı ${tl(x.state)})` : ""}`
        : `${head}: ${x.action === "skipped" ? "atlandı" : "EKLENMEDİ"} · ${x.note}`,
    );
  }
  if (dry) console.log("\n--dene: hiçbir şey yazılmadı.");
  if (failed) process.exit(2);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
