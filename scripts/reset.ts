import path from "node:path";
import { openDb } from "../lib/db/client";
import { resetLedger } from "../lib/db/reset";

/**
 * Kayıtları sıfırlar (kişiler ve fiyatlar kalır). Önce yedek alır.
 * Kullanım: pnpm db:reset -- --evet
 */
if (!process.argv.includes("--evet")) {
  console.log("Bu komut tüm hesapları ve işlemleri siler (kişiler ve fiyat geçmişi kalır). Önce otomatik yedek alınır.");
  console.log("Emin isen: pnpm db:reset -- --evet");
  process.exit(1);
}
const db = openDb();
const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const { backup, counts } = resetLedger(db, process.env.BACKUP_DIR ?? path.join(process.cwd(), "data", "backups"), stamp);
db.$client.close();
console.log(`Yedek: ${backup}`);
console.log(`Silinen: ${counts.hesap} hesap, ${counts.islem} işlem, ${counts.nakit} nakit hareketi, ${counts.mevduat} mevduat, ${counts.degerKaydi} değer kaydı`);
console.log("Hazır. Uygulamada Hesaplar → Hesap ekle ile başlayabilirsin.");
