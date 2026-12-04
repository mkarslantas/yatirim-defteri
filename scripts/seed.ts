import path from "node:path";
import { openDb } from "../lib/db/client";
import { runSeed } from "../lib/seed/run";

const db = openDb();
const report = runSeed(db, path.join(process.cwd(), "seed"));
console.log(
  `Seed tamam: ${report.owners} sahip, ${report.accounts} hesap, ${report.transactionsInserted} yeni işlem` +
    (report.adjustments.length
      ? `, nakit düzeltmesi: ${report.adjustments.map((a) => `${a.accountId} ${Number(a.amount).toFixed(2)}`).join(", ")}`
      : ""),
);
db.$client.close();
