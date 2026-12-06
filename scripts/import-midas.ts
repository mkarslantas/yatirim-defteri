/**
 * Midas aylık ekstrelerini (PDF) içe aktarır.
 * Kullanım: pnpm import:midas "<klasör veya pdf>" [--kisiler mustafa] [--hesap "Mustafa · Midas"] [--dene]
 *  --kisiler  hesabın sahibi (varsayılan: ilk kişi). Eşin ekstreleri için: --kisiler es
 *  --hesap    hesap adı (varsayılan: kişinin mevcut Midas hesabı)
 *  --dene     hiçbir şey yazmadan ne ekleneceğini gösterir
 * Aynı ekstreyi tekrar vermek güvenlidir: daha önce eklenen satırlar atlanır.
 * Yeni ekstreleri kendiliğinden işlemek için bkz. pnpm midas:otomatik (worker da 5 dakikada bir bakar).
 */
import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { openDb } from "../lib/db/client";
import { formatReport, runMidasImport } from "../lib/import/midas-run";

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
  const files = statSync(target).isDirectory()
    ? readdirSync(target).filter((f) => f.toLowerCase().endsWith(".pdf")).map((f) => path.join(target, f))
    : [target];
  console.log(`${files.length} PDF okunuyor…`);
  const dry = process.argv.includes("--dene");
  const res = await runMidasImport(openDb(), files, {
    people: arg("--kisiler")?.split(",").map((s) => s.trim()),
    accountName: arg("--hesap"),
    dry,
    log: (l) => console.log(l),
  });
  console.log(`\nHesap: ${res.account}`);
  for (const l of formatReport(res.report)) console.log(l);
  if (!dry) console.log("Tamam. Uygulamayı yenile.");
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
