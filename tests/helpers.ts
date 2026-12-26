import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDb, type DB } from "@/lib/db/client";
import { loadLedger } from "@/lib/db/ledger";
import { resetLedger } from "@/lib/db/reset";
import { cashBalance, tradingDays } from "@/lib/engine";
import { createAccount } from "@/lib/family-write";
import { parseMidas } from "@/lib/import/midas";
import type { Bar } from "@/lib/data/provider";
import { runSeed } from "@/lib/seed/run";

const opened: DB[] = [];
export const closeAll = () => {
  while (opened.length) opened.pop()!.$client.close();
};

/** Kişileri ve ayarları olan, hesapsız boş defter. */
export function emptyLedger(): DB {
  const dir = mkdtempSync(path.join(os.tmpdir(), "ydt-"));
  const db = openDb(path.join(dir, "p.db"));
  opened.push(db);
  runSeed(db, path.join(__dirname, "..", "seed"));
  resetLedger(db, dir, "t");
  return db;
}

export const cashOf = (db: DB, accountId: string, date?: string) => {
  const l = loadLedger(db);
  return cashBalance(accountId, l.txs, l.cash, date).toNumber();
};

export const usAccount = (db: DB, openedAt = "2026-11-02", name = "Deneme · Midas", owners = ["mustafa"]) => createAccount(db, { name, kind: "BROKER_US", owners, openedAt });

/** İşlem günlerine uydurma fiyat serisi */
export const series = (from: string, to: string, price: (date: string) => number): Bar[] =>
  tradingDays(from, to).map((date) => {
    const v = price(date);
    return { date, open: v, high: v, low: v, close: v, adjClose: v, volume: 1 };
  });
export const benchmarks = (from: string, to: string) => Object.fromEntries(["^GSPC", "^NDX", "^IXIC", "^VIX", "^VIX3M", "GC=F", "USDTRY=X", "QQQM"].map((t) => [t, series(from, to, () => 40)]));

const cells = (x: string) => x.split("|");
/** Yeni biçimde (Kasım 2026) uydurma Midas ekstresi */
export function statement(month: string, opts: { cash: string; positions?: string[]; trades?: string[]; cashRows?: string[]; to?: string }) {
  const [y, m] = month.split("-");
  const end = opts.to ?? String(new Date(Date.UTC(Number(y), Number(m), 0)).getUTCDate());
  const span = `01/${m}/${y.slice(2)} – ${end}/${m}/${y.slice(2)}`;
  return parseMidas(`${month}.pdf`, [
    [span],
    ["Amerikan Borsaları hesap ekstresi"],
    cells("Hesap açılış tarihi|Nakit bakiye|Toplam portföy değeri|İşlem hacmi"),
    cells(`02/03/2024|$${opts.cash}|$1,00|$1,00`),
    [`Portföy özeti (${span})`],
    cells("Sermaye piyasa aracı|Adet|Ortalama maliyet|Kâr / zarar*|Toplam değer"),
    ...(opts.positions ?? []).map(cells),
    cells("Toplam portföy değeri|$1,00"),
    [`Yatırım işlemleri (${span})`],
    cells("Tarih|Tür|Sembol|Tip|Durum|Emir adedi|Emir tutarı|Gerç. adet|Ort. fiyat|Ücret|İşlem tutarı"),
    ...(opts.trades ?? []).map(cells),
    [`Hesap işlemleri (${span})`],
    ...(opts.cashRows ?? []).map(cells),
    [`Temettü işlemleri (${span})`],
    ["Kayıt bulunmamaktadır."],
  ]);
}
export const depositRow = (at: string, amount: string) => `${at}|${at}|Döviz alış|50,93 USD/TRY kurundan ${amount} dolar alış|Gerçekleşti|$${amount}`;
export const buyRow = (at: string, ticker: string, qty: string, price: string, amount: string) => `${at}|Piyasa emri|${ticker}|Alış|Gerçekleşti|-|$${amount}|${qty}|$${price}|$1,50|$${amount}`;
