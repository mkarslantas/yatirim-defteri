import { mkdtempSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { openDb, type DB } from "@/lib/db/client";
import { DbPriceBook } from "@/lib/db/pricebook";
import * as s from "@/lib/db/schema";
import { FixtureProvider } from "@/lib/data/fixture";
import type { Bar } from "@/lib/data/provider";
import { syncPrices } from "@/lib/data/sync";
import { D, computeAccountSnapshots, gramGoldTry, periodFromSeries, tradingDays, valueDeposit } from "@/lib/engine";
import { depositsView, holdingsView, liveAccounts } from "@/lib/family";
import {
  addDeposit,
  addFundTx,
  addOwner,
  addGoldTx,
  addTransfer,
  breakDeposit,
  createAccount,
  ensureBrokerAccount,
  freeCashOn,
  renewOrCloseDeposit,
  updateOwner,
} from "@/lib/family-write";
import { LedgerError } from "@/lib/ledger-write";
import { runSeed } from "@/lib/seed/run";
import { loadDeposits, scopeSeries } from "@/lib/snapshots";
import { taxReport } from "@/lib/tax";

const DAYS = tradingDays("2026-08-28", "2026-12-02");
const flat = (v: number): Bar[] => DAYS.map((date) => ({ date, open: v, high: v, low: v, close: v, adjClose: v, volume: 1 }));

const opened: DB[] = [];
afterEach(() => {
  while (opened.length) opened.pop()!.$client.close();
});
async function fresh(withPrices = false) {
  const db = openDb(path.join(mkdtempSync(path.join(os.tmpdir(), "ydf-")), "p.db"));
  opened.push(db);
  runSeed(db, path.join(__dirname, "..", "seed"));
  if (withPrices) {
    const tickers = [...new Set(db.select().from(s.transactions).all().map((t) => t.ticker))];
    const bars: Record<string, Bar[]> = Object.fromEntries(tickers.map((t) => [t, flat(100)]));
    Object.assign(bars, { "^GSPC": flat(6000), "^NDX": flat(21000), "^IXIC": flat(19000), "GC=F": flat(4000), "USDTRY=X": flat(42) });
    await syncPrices(db, new FixtureProvider(bars), { from: "2026-08-28" });
  }
  return db;
}
const bank = (db: DB, owner = "es") => createAccount(db, { name: "Eşim · Ziraat", kind: "BANK_DEPOSIT", owner, openedAt: "2026-09-01" });

describe("hesaplar ve paylar (§9.15)", () => {
  it("tek sahipli ve ortak hesap; ortakta paylar %50/%50", async () => {
    const db = await fresh();
    const a = bank(db);
    const j = createAccount(db, { name: "Ortak · Altın Kasası", kind: "GOLD", owner: "joint", openedAt: "2026-09-01" });
    const shares = db.select().from(s.accountOwners).all();
    expect(shares.filter((x) => x.accountId === a).map((x) => [x.ownerId, x.shareBp])).toEqual([["es", 10_000]]);
    expect(shares.filter((x) => x.accountId === j).map((x) => x.shareBp)).toEqual([5_000, 5_000]);
    expect(db.select().from(s.accounts).where(eq(s.accounts.id, j)).get()!.currency).toBe("TRY");
    expect(a).toMatch(/^esim-ziraat-[0-9a-f]{6}$/);
  });

  it("açılış bakiyesi kâr sayılmaz", async () => {
    const db = await fresh();
    const a = createAccount(db, { name: "Eşim · Vadesiz", kind: "CASH", owner: "es", openedAt: "2026-09-01", openingCash: "50.000" });
    expect(freeCashOn(db, a, "2026-09-01").toNumber()).toBe(50_000);
    const c = db.select().from(s.cashMovements).where(eq(s.cashMovements.accountId, a)).get()!;
    expect(c.type).toBe("OPENING_BALANCE");
  });
});

describe("kişiler", () => {
  it("isim değişir, kimlik ve geçmiş aynı kalır; çocuk eklenir ve kendi hesabını alır", async () => {
    const db = await fresh();
    updateOwner(db, "es", { name: "Zeynep", short: "Zeynep" });
    expect(db.select().from(s.owners).where(eq(s.owners.id, "es")).get()).toMatchObject({ name: "Zeynep", short: "Zeynep", color: "#f472b6" });
    const kid = addOwner(db, { name: "Ali Kemal" });
    expect(kid).toBe("ali-kemal");
    expect(addOwner(db, { name: "Ali Kemal" })).toMatch(/^ali-kemal-[0-9a-f]{4}$/);
    const acc = createAccount(db, { name: "Ali · Altın", kind: "GOLD", owners: [kid], openedAt: "2026-09-01" });
    const shared = createAccount(db, { name: "Ortak · Vadeli", kind: "BANK_DEPOSIT", owners: ["mustafa", "es", kid], openedAt: "2026-09-01" });
    const sh = db.select().from(s.accountOwners).all();
    expect(sh.filter((x) => x.accountId === acc).map((x) => [x.ownerId, x.shareBp])).toEqual([[kid, 10_000]]);
    expect(sh.filter((x) => x.accountId === shared).map((x) => x.shareBp)).toEqual([3_334, 3_333, 3_333]);
    expect(() => createAccount(db, { name: "Boş", kind: "CASH", owners: [], openedAt: "2026-09-01" })).toThrow();
    expect(() => updateOwner(db, "yok", { name: "X" })).toThrow(LedgerError);
  });
});

describe("kişiye göre hisse", () => {
  it("kişinin hisse hesabı yoksa bir kez açılır, sonra hep o kullanılır", async () => {
    const db = await fresh();
    expect(ensureBrokerAccount(db, "mustafa", "2026-12-01")).toBe("mustafa-us-broker");
    const a = ensureBrokerAccount(db, "es", "2026-11-02");
    const acc = db.select().from(s.accounts).where(eq(s.accounts.id, a)).get()!;
    expect([acc.name, acc.kind, acc.currency, acc.openedAt]).toEqual(["Eşim · ABD Hisse", "BROKER_US", "USD", "2026-11-02"]);
    expect(ensureBrokerAccount(db, "es", "2026-12-01")).toBe(a);
    expect(db.select().from(s.accountOwners).where(eq(s.accountOwners.accountId, a)).all().map((x) => [x.ownerId, x.shareBp])).toEqual([["es", 10_000]]);
    expect(() => ensureBrokerAccount(db, "yok", "2026-12-01")).toThrow(LedgerError);
  });
});

describe("mevduat (§9.17)", () => {
  it("yeni mevduat: nakit yetmezse anapara kadar para yatırma eklenir; stopaj vadeden gelir", async () => {
    const db = await fresh();
    const a = bank(db);
    addDeposit(db, { accountId: a, principal: "100.000", ratePct: "40", startDate: "2026-09-01", termDays: 30 });
    const d = db.select().from(s.deposits).get()!;
    expect(d.maturityDate).toBe("2026-10-01");
    expect(d.withholdingRate).toBe("0.175");
    expect(d.rateAnnual).toBe("0.4");
    const dep = db.select().from(s.cashMovements).where(eq(s.cashMovements.accountId, a)).all();
    expect(dep.map((c) => [c.type, c.amount])).toEqual([["DEPOSIT", "100000"]]);
    expect(freeCashOn(db, a, "2026-09-15").toNumber()).toBe(0);
    // vadede net tutar nakde geçer
    expect(freeCashOn(db, a, "2026-10-01").toDecimalPlaces(2).toNumber()).toBe(102_712.33);
  });

  it("zaten vardı: nakitten düşülmez", async () => {
    const db = await fresh();
    const a = bank(db);
    addDeposit(db, { accountId: a, principal: "100000", ratePct: "40", startDate: "2026-08-15", maturityDate: "2026-09-14", isOpening: true });
    expect(db.select().from(s.cashMovements).where(eq(s.cashMovements.accountId, a)).all()).toHaveLength(0);
    expect(freeCashOn(db, a, "2026-09-01").toNumber()).toBe(0);
  });

  it("vade doldu → yeni oranla yenile: net tutar yeni anapara, nakit değişmez", async () => {
    const db = await fresh();
    const a = bank(db);
    addDeposit(db, { accountId: a, principal: "100000", ratePct: "40", startDate: "2026-09-01", termDays: 30 });
    expect(() => renewOrCloseDeposit(db, { id: 1, mode: "renew", ratePct: "38", asOf: "2026-09-20" })).toThrow(LedgerError);
    renewOrCloseDeposit(db, { id: 1, mode: "renew", ratePct: "38", asOf: "2026-10-05" });
    const rows = db.select().from(s.deposits).all();
    expect(rows.map((r) => [r.status, r.startDate, r.maturityDate, r.principal, r.rateAnnual, r.renewedFromId])).toEqual([
      ["MATURED", "2026-09-01", "2026-10-01", "100000", "0.4", null],
      ["ACTIVE", "2026-10-01", "2026-10-31", "102712.33", "0.38", 1],
    ]);
    // Banka kuruşa yuvarlanmış tutarı yeni anapara yapar: kuruşun altında artık kalır
    expect(freeCashOn(db, a, "2026-10-05").abs().lt(0.01)).toBe(true);
  });

  it("otomatik yenilenen mevduat: geçmiş dönemler satıra dökülür, son vadeden yeni oran", async () => {
    const db = await fresh();
    const a = bank(db);
    addDeposit(db, { accountId: a, principal: "100000", ratePct: "40", startDate: "2026-09-01", termDays: 30, autoRenew: true });
    const view = depositsView(db, { kind: "family" }, "2026-11-15").rows[0];
    expect([view.startDate, view.maturityDate]).toEqual(["2026-10-31", "2026-11-30"]);
    renewOrCloseDeposit(db, { id: 1, mode: "renew", ratePct: "35", autoRenew: true, asOf: "2026-11-15" });
    const rows = db.select().from(s.deposits).all();
    expect(rows.map((r) => [r.id, r.status, r.startDate, r.rateAnnual, r.autoRenew])).toEqual([
      [1, "MATURED", "2026-09-01", "0.4", false],
      [2, "MATURED", "2026-10-01", "0.4", false],
      [4, "ACTIVE", "2026-10-31", "0.35", true],
    ]);
    // Değer: tek mevduatın zincirleme değeriyle aynı nakit + mevduat toplamı korunur
    const deps = loadDeposits(db);
    expect(freeCashOn(db, a, "2026-11-15").toDecimalPlaces(2).toNumber()).toBe(0);
    expect(deps).toHaveLength(3);
  });

  it("kapat: yenilenmez, net tutar nakde geçer", async () => {
    const db = await fresh();
    const a = bank(db);
    addDeposit(db, { accountId: a, principal: "100000", ratePct: "40", startDate: "2026-09-01", termDays: 30, autoRenew: true });
    renewOrCloseDeposit(db, { id: 1, mode: "close", asOf: "2026-10-03" });
    expect(db.select().from(s.deposits).all().map((r) => r.status)).toEqual(["MATURED"]);
    expect(freeCashOn(db, a, "2026-10-03").toDecimalPlaces(2).toNumber()).toBe(102_712.33);
  });

  it("bozdurma: alınan tutar nakde geçer, mevduat değeri sıfırlanır", async () => {
    const db = await fresh();
    const a = bank(db);
    addDeposit(db, { accountId: a, principal: "100000", ratePct: "40", startDate: "2026-09-01", termDays: 30 });
    breakDeposit(db, { id: 1, date: "2026-09-16", amount: "100.500" });
    expect(freeCashOn(db, a, "2026-09-16").toNumber()).toBe(100_500); // yatırılan 100.000 + 500 faiz
    expect(depositsView(db, { kind: "family" }, "2026-09-20").rows).toHaveLength(0);
  });
});

describe("aile içi transfer (§4.16)", () => {
  it("iki bacak aynı grup; farklı para biriminde hedef tutarı zorunlu", async () => {
    const db = await fresh();
    const a = bank(db);
    createAccount(db, { name: "Eşim · Vadesiz", kind: "CASH", owner: "es", openedAt: "2026-09-01", openingCash: "100000" });
    const vadesiz = db.select().from(s.accounts).all().find((x) => x.kind === "CASH")!.id;
    expect(() => addTransfer(db, { fromId: vadesiz, toId: "mustafa-us-broker", date: "2026-09-10", amount: "42000" })).toThrow(/USD/);
    addTransfer(db, { fromId: vadesiz, toId: "mustafa-us-broker", date: "2026-09-10", amount: "42000", toAmount: "1000" });
    addTransfer(db, { fromId: vadesiz, toId: a, date: "2026-09-10", amount: "8000" });
    const legs = db.select().from(s.cashMovements).all().filter((c) => c.transferGroupId);
    expect(legs).toHaveLength(4);
    expect(new Set(legs.map((l) => l.transferGroupId)).size).toBe(2);
    expect(freeCashOn(db, vadesiz, "2026-09-10").toNumber()).toBe(50_000);
    expect(() => addTransfer(db, { fromId: a, toId: a, date: "2026-09-10", amount: "1" })).toThrow();
  });
});

describe("altın ve fon (§9.16, §9.18)", () => {
  it("zaten vardı çeyrekler nakde dokunmaz; alım eksik nakdi yatırma sayar; değer GC=F × kur", async () => {
    const db = await fresh(true);
    const g = createAccount(db, { name: "Eşim · Altın", kind: "GOLD", owner: "es", openedAt: "2026-09-01" });
    addGoldTx(db, { accountId: g, date: "2026-09-01", unit: "XAU_CEYREK", type: "OPEN", qty: "10", price: "8000" });
    addGoldTx(db, { accountId: g, date: "2026-09-02", unit: "XAU_CEYREK", type: "BUY", qty: "2", price: "8.500" });
    addGoldTx(db, { accountId: g, date: "2026-09-02", unit: "XAU_22K_GRAM", type: "OPEN", qty: "19,5", price: "4000" });
    addGoldTx(db, { accountId: g, date: "2026-09-02", unit: "XAU_22K_GRAM", type: "OPEN", qty: "0,5", price: "4000" });
    expect(db.select().from(s.cashMovements).where(eq(s.cashMovements.accountId, g)).all().map((c) => c.amount)).toEqual(["17000"]);

    const book = new DbPriceBook(db);
    const v = holdingsView(db, { kind: "owner", ownerId: "es" }, book, D(42), "2026-12-02", "gold");
    const gram = gramGoldTry(4000, 42);
    const ceyrek = v.rows.find((r) => r.ticker === "XAU_CEYREK")!;
    expect(ceyrek.qty.toNumber()).toBe(12);
    expect(ceyrek.costTry.toNumber()).toBe(97_000);
    expect(ceyrek.valueTry.toFixed(2)).toBe(gram.times("1.6067").times(12).toFixed(2));
    expect(ceyrek.costUsd!.toFixed(4)).toBe(D(97_000).div(42).toFixed(4));
    expect(v.rows.find((r) => r.ticker === "XAU_22K_GRAM")!.valueTry.toFixed(2)).toBe(gram.times("0.916").times(20).toFixed(2));
    // Mustafa'nın kapsamında görünmez
    expect(holdingsView(db, { kind: "owner", ownerId: "mustafa" }, book, D(42), "2026-12-02", "gold").rows).toHaveLength(0);
  });

  it("altın: fiyat boşsa o tarihin fiyatı (ons × kur × has gram); fiyat yoksa hata", async () => {
    const db = await fresh(true);
    const g = createAccount(db, { name: "Ortak · Altın", kind: "GOLD", owners: ["mustafa", "es"], openedAt: "2026-09-01" });
    addGoldTx(db, { accountId: g, date: "2026-09-15", unit: "XAU_CEYREK", type: "OPEN", qty: "3", price: "" });
    addGoldTx(db, { accountId: g, date: "2026-09-16", unit: "XAU_995_GRAM", type: "BUY", qty: "10" });
    const txs = db.select().from(s.transactions).where(eq(s.transactions.accountId, g)).all();
    expect(txs.map((t) => t.price)).toEqual([gramGoldTry(4000, 42).times("1.6067").toDecimalPlaces(2).toString(), gramGoldTry(4000, 42).times("0.995").toDecimalPlaces(2).toString()]);
    expect(() => addGoldTx(db, { accountId: g, date: "2020-01-02", unit: "XAU_CEYREK", type: "OPEN", qty: "1" })).toThrow(/fiyatı bulunamadı/);
  });

  it("fon: işlem fiyatı o günün fiyatı olur; ad ve tür kaydedilir; eski fiyat işaretlenir", async () => {
    const db = await fresh(true);
    const f = createAccount(db, { name: "Eşim · Fon", kind: "FUND", owner: "es", openedAt: "2026-09-01" });
    addFundTx(db, { accountId: f, date: "2026-11-02", code: "ppf", name: "Para Piyasası Fonu", fundType: "Para piyasası", type: "BUY", qty: "1.000,5", price: "1,912" });
    const v = holdingsView(db, { kind: "family" }, new DbPriceBook(db), D(42), "2026-12-02", "fund");
    expect(v.rows[0]).toMatchObject({ code: "PPF", label: "Para Piyasası Fonu", fundType: "Para piyasası", priceDate: "2026-11-02", stale: true });
    expect(v.rows[0].qty.toNumber()).toBe(1000.5);
    expect(v.rows[0].valueTry.toNumber()).toBe(1912.956);
  });
});

describe("değer kayıtları ve kapsam", () => {
  it("aileye sonradan eklenen hesap kapsam serisinde kâr gibi görünmez", async () => {
    const db = await fresh(true);
    const a = bank(db);
    addDeposit(db, { accountId: a, principal: "1000000", ratePct: "45", startDate: "2026-06-01", maturityDate: "2027-06-01", isOpening: true });
    const series = scopeSeries(db, { kind: "owner", ownerId: "es" }, "TRY");
    expect(series[0].date).toBe("2026-09-01");
    const p = series[0];
    // İlk gün: tüm değer açılış eklenen; ertesi gün kâr yalnız bir günlük faiz
    expect(p.opening.toFixed(2)).toBe(p.value.toFixed(2));
    const all = periodFromSeries(series, "ALL")!;
    const days = series.length;
    expect(all.profit.gt(0)).toBe(true);
    expect(all.profit.lt(D(1_000_000).times(0.45).times(0.85).times(days * 1.5).div(365))).toBe(true);
    expect(p.parts!.deposit.gt(1_000_000)).toBe(true); // Haziran'dan beri işlemiş faiz dahil
  });

  it("canlı hesap değeri ve son kayıttan değişim", async () => {
    const db = await fresh(true);
    const a = bank(db);
    addDeposit(db, { accountId: a, principal: "100000", ratePct: "40", startDate: "2026-09-01", maturityDate: "2027-09-01" });
    const book = new DbPriceBook(db);
    const rows = liveAccounts(db, { kind: "owner", ownerId: "es" }, book, "2026-12-03");
    expect(rows.map((r) => r.account.id)).toEqual([a]);
    const exp = valueDeposit({ principal: 100000, rateAnnual: 0.4, withholdingRate: "0.15", startDate: "2026-09-01", maturityDate: "2027-09-01" }, "2026-12-03");
    expect(rows[0].value.toFixed(2)).toBe(exp.value.toFixed(2));
    expect(rows[0].change.gt(0)).toBe(true); // bir günlük faiz
    expect(rows[0].parts.deposit.toFixed(2)).toBe(exp.value.toFixed(2));
  });

  it("hesabın ilk kaydında açılış eklenen = değer − dış akış", () => {
    const prices = { priceOn: () => null };
    const [r] = computeAccountSnapshots(
      { id: "x", currency: "TRY" },
      ["2026-09-01"],
      { txs: [], cash: [{ accountId: "x", date: "2026-09-01", type: "DEPOSIT", amount: 10, currency: "TRY" }, { accountId: "x", date: "2026-08-01", type: "OPENING_BALANCE", amount: 5, currency: "TRY" }], deposits: [], prices },
    );
    expect([r.value.toNumber(), r.netFlow.toNumber(), r.openingAdded.toNumber()]).toEqual([15, 10, 5]);
  });
});

describe("vergi dökümü (§9.19)", () => {
  it("altın satışı FIFO eşleşmesiyle, açılış lotu işaretli; mevduat faizi net ve stopajlı", async () => {
    const db = await fresh(true);
    const g = createAccount(db, { name: "Eşim · Altın", kind: "GOLD", owner: "es", openedAt: "2026-09-01" });
    addGoldTx(db, { accountId: g, date: "2026-09-01", unit: "XAU_GRAM", type: "OPEN", qty: "10", price: "4000" });
    addGoldTx(db, { accountId: g, date: "2026-09-02", unit: "XAU_GRAM", type: "BUY", qty: "10", price: "4500" });
    addGoldTx(db, { accountId: g, date: "2026-11-02", unit: "XAU_GRAM", type: "SELL", qty: "15", price: "5000" });
    const a = bank(db);
    addDeposit(db, { accountId: a, principal: "100000", ratePct: "40", startDate: "2026-09-01", termDays: 30 });

    const r = taxReport(db, "es", 2026);
    expect(r.sales.map((x) => [x.qty.toNumber(), x.buyPrice.toNumber(), x.gain.toNumber(), x.unknownCost])).toEqual([
      [10, 4000, 10000, true],
      [5, 4500, 2500, false],
    ]);
    expect(r.totals.gainTry!.toNumber()).toBe(12_500);
    expect(r.income).toHaveLength(1);
    expect(r.income[0].net.toDecimalPlaces(2).toNumber()).toBe(2712.33);
    expect(r.income[0].withheld.toDecimalPlaces(2).toNumber()).toBe(575.34);
    expect(taxReport(db, "mustafa", 2026).sales.every((x) => x.currency === "USD")).toBe(true);
  });
});

describe("sayı girişi", () => {
  it("tr-TR binlik ve ondalık; noktalı ondalık da okunur", async () => {
    const { decimal } = await import("@/lib/ledger-write");
    expect(["1.234,56", "250.000", "12,5", "12.5", "1.912345", "0,000123", "7"].map((v) => decimal.parse(v))).toEqual(["1234.56", "250000", "12.5", "12.5", "1.912345", "0.000123", "7"]);
  });
});

describe("sıfırlama", () => {
  it("yedek alır; hesap ve kayıtlar silinir, kişiler ve fiyatlar kalır; sonra ortak hesap açılabilir", async () => {
    const { resetLedger } = await import("@/lib/db/reset");
    const db = await fresh(true);
    const bars = db.select().from(s.priceBars).all().length;
    const dir = mkdtempSync(path.join(os.tmpdir(), "ydr-"));
    const r = resetLedger(db, dir, "t");
    expect(r.counts.islem).toBe(40);
    expect(r.counts.hesap).toBe(1);
    expect(db.select().from(s.accounts).all()).toHaveLength(0);
    expect(db.select().from(s.owners).all()).toHaveLength(2);
    expect(db.select().from(s.priceBars).all()).toHaveLength(bars);
    const old = openDb(r.backup);
    expect(old.select().from(s.transactions).all()).toHaveLength(40);
    old.$client.close();
    const midas = createAccount(db, { name: "Ortak · Midas", kind: "BROKER_US", owners: ["mustafa", "es"], openedAt: "2026-12-04" });
    expect(ensureBrokerAccount(db, "es", "2026-12-04")).toBe(midas);
    expect(ensureBrokerAccount(db, "mustafa", "2026-12-04")).toBe(midas);
  });
});

describe("kişi adı değişince hesap adı", () => {
  it("yalnız kişinin tek sahipli hesaplarında eski ön ek yeni kısa adla değişir", async () => {
    const db = await fresh();
    const a = createAccount(db, { name: "Eşim · Ziraat", kind: "BANK_DEPOSIT", owner: "es", openedAt: "2026-09-01" });
    const j = createAccount(db, { name: "Eşim · Ortak", kind: "GOLD", owner: "joint", openedAt: "2026-09-01" });
    const o = createAccount(db, { name: "Kasa", kind: "CASH", owner: "es", openedAt: "2026-09-01" });
    const before = db.select().from(s.owners).where(eq(s.owners.id, "es")).get()!;
    updateOwner(db, "es", { name: "Reyhan Arslantaş", short: "Reyhan" });
    const name = (id: string) => db.select().from(s.accounts).where(eq(s.accounts.id, id)).get()!.name;
    expect(before.short).toBe("Eşim");
    expect(name(a)).toBe("Reyhan · Ziraat");
    expect(name(j)).toBe("Eşim · Ortak");
    expect(name(o)).toBe("Kasa");
  });

  it("eski adlar göçle düzelir (Eşim · Midas → Reyhan · Midas)", async () => {
    const db = await fresh();
    const a = createAccount(db, { name: "Eşim · Midas", kind: "BROKER_US", owner: "es", openedAt: "2026-09-01" });
    db.update(s.owners).set({ short: "Reyhan" }).where(eq(s.owners.id, "es")).run();
    const sql = readFileSync(path.join(__dirname, "..", "drizzle", "0004_hesap_adlari.sql"), "utf8");
    db.$client.exec(sql);
    expect(db.select().from(s.accounts).where(eq(s.accounts.id, a)).get()!.name).toBe("Reyhan · Midas");
  });
});
