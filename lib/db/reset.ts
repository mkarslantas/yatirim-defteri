import { mkdirSync } from "node:fs";
import path from "node:path";
import { resetSplits } from "../splits";
import type { DB } from "./client";
import { accountOwners, accountSnapshots, accounts, auditLog, cashMovements, deposits, optionTrades, transactions } from "./schema";

/**
 * "Her şeyi silip baştan başla" (§6 /api/reset), komut satırından: önce tam yedek alınır,
 * sonra hesaplar ve tüm kayıtları silinir. Kişiler, fiyat geçmişi, kur, fon fiyatları,
 * temalar ve ayarlar kalır (yeniden çekmek gerekmesin).
 */
export function resetLedger(db: DB, backupDir: string, stamp: string) {
  mkdirSync(backupDir, { recursive: true });
  const backup = path.join(backupDir, `sifirlama-oncesi-${stamp}.db`);
  db.$client.prepare("VACUUM INTO ?").run(backup);
  const counts = db.transaction((tx) => {
    const n = {
      islem: tx.delete(transactions).run().changes,
      nakit: tx.delete(cashMovements).run().changes,
      mevduat: tx.delete(deposits).run().changes,
      opsiyon: tx.delete(optionTrades).run().changes,
      degerKaydi: tx.delete(accountSnapshots).run().changes,
      pay: tx.delete(accountOwners).run().changes,
      hesap: tx.delete(accounts).run().changes,
    };
    resetSplits(tx as unknown as DB);
    tx.insert(auditLog).values({ tableName: "*", rowId: "*", action: "DELETE", beforeJson: JSON.stringify({ backup, ...n }), source: "reset" }).run();
    return n;
  });
  return { backup, counts };
}
