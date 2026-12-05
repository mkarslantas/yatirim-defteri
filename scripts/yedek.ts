/**
 * Yedekleme kısayolları:
 *   pnpm yedekle                       şimdi yedek al (data/backups/elle-….db)
 *   pnpm yedekler                      yedekleri listele
 *   pnpm geri-yukle <no|dosya> --evet  seçilen yedeği geri yükle (önce mevcut hâlin yedeği alınır)
 * Yedek klasörü: BACKUP_DIR ya da data/backups. Uygulama açıkken de çalışır; sonra sayfayı yenile.
 */
import path from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { DEFAULT_DB_PATH, openDb } from "../lib/db/client";
import { listBackups, restoreBackup, snapshotBackup } from "../lib/db/backup";

const dir = process.env.BACKUP_DIR ?? path.join(process.cwd(), "data", "backups");
const cmd = process.argv[2];
const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
const when = (d: Date) => d.toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", dateStyle: "short", timeStyle: "short" });

async function main() {
  if (cmd === "al") {
    const db = openDb();
    const b = snapshotBackup(db.$client, dir);
    db.$client.close();
    console.log(`Yedek alındı: ${b.file} (${mb(b.size)})`);
    console.log("Geri yüklemek için: pnpm geri-yukle " + b.name + " --evet");
    return;
  }
  const list = listBackups(dir);
  if (cmd === "liste" || !process.argv[3]) {
    if (!list.length) return console.log(`Yedek yok (${dir}). Almak için: pnpm yedekle`);
    console.log(`Yedekler (${dir}), en yeni önce:`);
    list.forEach((b, i) => console.log(`${String(i + 1).padStart(3)}. ${when(b.at).padEnd(17)} ${b.kind.padEnd(20)} ${mb(b.size).padStart(8)}  ${b.name}`));
    if (cmd !== "liste") console.log('\nGeri yüklemek için: pnpm geri-yukle <no veya dosya adı> --evet');
    return;
  }
  // geri yükle
  const pick = process.argv[3];
  const b = /^\d+$/.test(pick) ? list[Number(pick) - 1] : list.find((x) => x.name === path.basename(pick));
  if (!b) {
    console.log(`Yedek bulunamadı: ${pick}. Liste için: pnpm yedekler`);
    process.exit(1);
  }
  if (!process.argv.includes("--evet")) {
    console.log(`Şu yedek geri yüklenecek: ${b.name} (${b.kind}, ${when(b.at)}).`);
    console.log("Mevcut veriler bununla değişir (önce mevcut hâlin yedeği alınır). Onaylamak için sonuna --evet ekle.");
    process.exit(1);
  }
  const db = openDb();
  const r = await restoreBackup(db.$client, DEFAULT_DB_PATH, dir, b.name);
  // Eski bir yedekte sonradan eklenen tablolar yoksa göçleri yeniden uygula
  migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  db.$client.close();
  console.log(`Geri yüklendi: ${r.restored}`);
  console.log(`Önceki hâl şurada duruyor (geri almak için): pnpm geri-yukle ${r.safety} --evet`);
  console.log("Uygulama açıksa sayfayı yenile.");
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
