/**
 * Yeni Midas ekstrelerini bir kez tarar ve içe aktarır (worker bunu 5 dakikada bir kendiliğinden yapar).
 * Kullanım: pnpm midas:otomatik [--dene]
 *  --dene  hiçbir şey taşımadan ve yazmadan ne yapılacağını gösterir
 * Gelen kutusu varsayılan ~/Downloads; değiştirmek için MIDAS_GELEN="/yol/bir:/yol/iki".
 */
import { openDb } from "../lib/db/client";
import { defaultAutoOptions, midasAutoRun } from "../lib/import/midas-auto";

async function main() {
  const dry = process.argv.includes("--dene");
  const opts = defaultAutoOptions();
  console.log(`Gelen kutusu: ${opts.inbox!.join(", ")}\nEkstre klasörü: ${opts.root}${dry ? "\n(deneme: hiçbir şey değişmeyecek)" : ""}`);
  const r = await midasAutoRun(openDb(), { ...opts, dry, log: (l) => console.log(l) });
  if (!r.moved.length && !r.imported.length && !r.problems.length) console.log("Yeni ekstre yok.");
  else if (!dry) console.log(`\n${r.moved.length} dosya taşındı, ${r.imported.length} hesap güncellendi${r.problems.length ? `, ${r.problems.length} uyarı (Bildirimler'de)` : ""}.`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
