import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { adjustmentToTarget, cashBalance, replayLedger, validateShares, FULL_BP } from "../engine";
import type { DB } from "../db/client";
import { loadLedger } from "../db/ledger";
import * as s from "../db/schema";
import { parseTransactionsCsv } from "./parse";

const ownersFile = z.object({
  owners: z.array(z.object({ id: z.string(), name: z.string(), short: z.string(), color: z.string(), sort: z.number() })),
  accounts: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      kind: z.enum(["BROKER_US", "BANK_DEPOSIT", "GOLD", "FUND", "BES", "CRYPTO", "CASH"]),
      currency: z.enum(["USD", "TRY"]),
      opened_at: z.string(),
      owners: z.array(z.object({ owner_id: z.string(), share: z.number() })),
      seed_transactions: z.string().optional(),
      seed_cash_target: z.number().optional(),
    }),
  ),
  display_currency_default: z.enum(["USD", "TRY"]),
  scope_default: z.string(),
});

const themesFile = z.object({
  themes: z.record(z.string(), z.object({ label: z.string(), color: z.string(), tickers: z.array(z.string()) })),
  position_tags: z.record(z.string(), z.string()).default({}),
  sector_overrides: z.record(z.string(), z.string()).default({}),
});

export const SEED_ADJUST_NOTE = "seed: nakit hedefe çekildi";

const POCKETS = [
  { id: "P1", name: "Yatırım", sort: 1 },
  { id: "P2", name: "Moonshot", sort: 2 },
  { id: "P4", name: "Trade", sort: 4 },
  { id: "P5", name: "Opsiyon", sort: 5 },
];

export const txHash = (accountId: string, t: { date: string; seq: number; ticker: string; type: string; qty: string | number; price: string | number }) =>
  createHash("sha256").update([accountId, t.date, t.seq, t.ticker, t.type, t.qty, t.price].join("|")).digest("hex").slice(0, 32);

export interface SeedReport {
  owners: number;
  accounts: number;
  transactionsInserted: number;
  adjustments: { accountId: string; amount: string }[];
}

/**
 * Seed'i içe aktarır. Tekrar çalıştırılabilir: ikinci çalıştırma veritabanını değiştirmez.
 * Tek bir SQLite işlemi içinde çalışır; hata olursa hiçbir şey yazılmaz.
 */
export function runSeed(db: DB, seedDir: string): SeedReport {
  const o = ownersFile.parse(JSON.parse(readFileSync(path.join(seedDir, "owners.json"), "utf8")));
  const th = themesFile.parse(JSON.parse(readFileSync(path.join(seedDir, "themes.json"), "utf8")));

  const shares = o.accounts.flatMap((a) =>
    a.owners.map((ow) => ({ accountId: a.id, ownerId: ow.owner_id, shareBp: Math.round(ow.share * FULL_BP), effectiveFrom: a.opened_at })),
  );
  validateShares(shares);

  const report: SeedReport = { owners: o.owners.length, accounts: o.accounts.length, transactionsInserted: 0, adjustments: [] };

  db.transaction((tx) => {
    for (const ow of o.owners) tx.insert(s.owners).values(ow).onConflictDoNothing().run();
    for (const p of POCKETS) tx.insert(s.pockets).values(p).onConflictDoNothing().run();
    for (const a of o.accounts)
      tx.insert(s.accounts)
        .values({ id: a.id, name: a.name, kind: a.kind, currency: a.currency, openedAt: a.opened_at })
        .onConflictDoNothing()
        .run();
    for (const sh of shares) tx.insert(s.accountOwners).values(sh).onConflictDoNothing().run();

    for (const [id, t] of Object.entries(th.themes)) {
      tx.insert(s.themes).values({ id, label: t.label, color: t.color }).onConflictDoNothing().run();
    }
    for (const [ticker, sector] of Object.entries(th.sector_overrides))
      tx.insert(s.sectorOverrides).values({ ticker, sector }).onConflictDoNothing().run();

    const tickerTheme = new Map<string, string>();
    for (const [id, t] of Object.entries(th.themes)) for (const tk of t.tickers) tickerTheme.set(tk, id);

    for (const a of o.accounts) {
      if (!a.seed_transactions) continue;
      const rows = parseTransactionsCsv(readFileSync(path.join(seedDir, "..", a.seed_transactions), "utf8"), a.id);
      // Satış sırasında fazla satış varsa burada hata verir; hiçbir şey yazılmaz.
      replayLedger(rows);
      for (const r of rows) {
        const res = tx
          .insert(s.transactions)
          .values({
            accountId: a.id,
            date: r.date,
            seq: r.seq,
            ticker: r.ticker,
            type: r.type,
            qty: String(r.qty),
            price: String(r.price),
            fee: "0",
            pocketId: r.pocketId,
            note: r.note,
            importHash: txHash(a.id, r),
          })
          .onConflictDoNothing()
          .run();
        report.transactionsInserted += res.changes;
        tx.insert(s.instruments)
          .values({
            ticker: r.ticker,
            assetClass: r.ticker === "SMH" ? "ETF" : "EQUITY",
            currency: a.currency,
            themeId: tickerTheme.get(r.ticker) ?? null,
            tag: th.position_tags[r.ticker] ?? null,
          })
          .onConflictDoNothing()
          .run();
      }
    }

    tx.insert(s.appSettings).values({ key: "display_currency", value: o.display_currency_default }).onConflictDoNothing().run();
    tx.insert(s.appSettings).values({ key: "scope_default", value: o.scope_default }).onConflictDoNothing().run();
    tx.insert(s.appSettings).values({ key: "ledger_start", value: "2026-08-29" }).onConflictDoNothing().run();
  });

  // Nakit hedefi: seed sonunda ADJUST ile hesap nakdi hedefe çekilir (§3, §4.2).
  db.transaction((tx) => {
    const ledger = loadLedger(tx as unknown as DB);
    for (const a of o.accounts) {
      if (a.seed_cash_target === undefined) continue;
      const existing = tx
        .select()
        .from(s.cashMovements)
        .where(and(eq(s.cashMovements.accountId, a.id), eq(s.cashMovements.note, SEED_ADJUST_NOTE)))
        .get();
      if (existing) continue;
      const accTxs = ledger.txs.filter((t) => t.accountId === a.id);
      const lastDate = accTxs.reduce((m, t) => (t.date > m ? t.date : m), a.opened_at);
      const current = cashBalance(a.id, ledger.txs, ledger.cash);
      // Tam fark (kuruş altı dahil): işlem tutarları adet×fiyattan kuruş altı artık bırakır.
      const amount = adjustmentToTarget(current, a.seed_cash_target);
      if (amount.isZero()) continue;
      tx.insert(s.cashMovements)
        .values({ accountId: a.id, date: lastDate, seq: 0, type: "ADJUST", amount: amount.toString(), currency: a.currency, note: SEED_ADJUST_NOTE })
        .run();
      report.adjustments.push({ accountId: a.id, amount: amount.toString() });
    }
  });

  return report;
}
