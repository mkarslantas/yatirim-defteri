import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { defaultWithholding } from "../config/tax";
import type { DB } from "./db/client";
import { accountOwners, accounts, appSettings, cashMovements, deposits, fundPrices, goldPriceOverrides, instruments, owners } from "./db/schema";
import { D, Decimal, GOLD_UNITS, addDays, cashBalance, daysBetween, depositCashOn, depositCycles, valueDeposit } from "./engine";
import { loadLedger } from "./db/ledger";
import { LedgerError, addTransaction, audit, date, plainDecimal, type TxForm } from "./ledger-write";
import { goldSpread, loadDeposits, rebuildSnapshots } from "./snapshots";
import { DbPriceBook } from "./db/pricebook";

/** Yüzde girişi: "42,5" → "0.425" */
const percent = plainDecimal.transform((v) => D(v).div(100).toString());
const optText = z
  .string()
  .trim()
  .max(500)
  .optional()
  .transform((v) => v || null);

export const ACCOUNT_KINDS = {
  BROKER_US: { label: "ABD aracı kurum (hisse)", currency: "USD" },
  CRYPTO: { label: "Kripto (borsa / cüzdan)", currency: "USD" },
  BANK_DEPOSIT: { label: "Banka (mevduat)", currency: "TRY" },
  GOLD: { label: "Altın", currency: "TRY" },
  FUND: { label: "Fon (TEFAS)", currency: "TRY" },
  BES: { label: "Bireysel emeklilik (BES)", currency: "TRY" },
  CASH: { label: "Nakit / vadesiz", currency: "TRY" },
} as const;
export type AccountKind = keyof typeof ACCOUNT_KINDS;

export const istanbulToday = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });

function getAccount(db: DB, id: string) {
  const a = db.select().from(accounts).where(eq(accounts.id, id)).get();
  if (!a) throw new LedgerError("Hesap bulunamadı");
  return a;
}

// ---------------------------------------------------------------- Hesaplar (§9.15)

export const accountSchema = z.object({
  name: z.string().trim().min(2, "Hesaba bir ad verin").max(80),
  kind: z.enum(["BROKER_US", "BANK_DEPOSIT", "GOLD", "FUND", "BES", "CRYPTO", "CASH"]),
  currency: z.enum(["USD", "TRY"]).optional(),
  institution: optText,
  /** Sahip id'leri: birden fazlaysa eşit pay. "joint" = tüm kişiler (eski kullanım). */
  owners: z.array(z.string().min(1)).min(1, "En az bir sahip seçin").optional(),
  owner: z.string().min(1).optional(),
  openedAt: date,
  /** Hesapta zaten olan nakit (açılış bakiyesi, kâr sayılmaz) */
  openingCash: plainDecimal.optional(),
});
export type AccountForm = z.input<typeof accountSchema>;

export function createAccount(db: DB, form: AccountForm, source = "form"): string {
  const f = accountSchema.parse(form);
  const currency = f.kind === "BANK_DEPOSIT" || f.kind === "CASH" ? (f.currency ?? "TRY") : ACCOUNT_KINDS[f.kind].currency;
  const known = new Set(db.select().from(owners).all().map((o) => o.id));
  const ownerIds = [...new Set(f.owners ?? (f.owner === "joint" ? [...known] : f.owner ? [f.owner] : []))];
  if (!ownerIds.length) throw new LedgerError("En az bir sahip seçin");
  if (ownerIds.some((o) => !known.has(o))) throw new LedgerError("Sahip bulunamadı");
  const slug = f.name
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
  const id = `${slug || "hesap"}-${randomUUID().slice(0, 6)}`;
  // Eşit paylar baz puanla; artan ilk sahibe (toplam tam 10.000).
  const each = Math.floor(10_000 / ownerIds.length);
  const shares = ownerIds.map((o, i) => ({ ownerId: o, shareBp: i === 0 ? 10_000 - each * (ownerIds.length - 1) : each }));

  db.transaction((tx) => {
    const t = tx as unknown as DB;
    const row = t.insert(accounts).values({ id, name: f.name, kind: f.kind, currency, institution: f.institution, openedAt: f.openedAt }).returning().get();
    audit(t, "accounts", id, "INSERT", null, row, source);
    for (const s of shares) t.insert(accountOwners).values({ accountId: id, ownerId: s.ownerId, shareBp: s.shareBp, effectiveFrom: f.openedAt }).run();
    if (f.openingCash && D(f.openingCash).gt(0))
      t.insert(cashMovements)
        .values({ accountId: id, date: f.openedAt, type: "OPENING_BALANCE", amount: f.openingCash, currency, note: "Hesap açılışında var olan bakiye" })
        .run();
  });
  rebuildSnapshots(db, { from: f.openedAt });
  return id;
}

// ---------------------------------------------------------------- Kişiler

export const OWNER_COLORS = ["#60a5fa", "#f472b6", "#34d399", "#fbbf24", "#a78bfa", "#fb923c", "#22d3ee", "#f87171"];

export const ownerSchema = z.object({
  name: z.string().trim().min(1, "İsim yazın").max(40),
  /** Kapsam düğmesinde görünen kısa ad; boşsa isim */
  short: z.string().trim().max(12).optional().transform((v) => v || undefined),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Renk seçin").optional(),
});
export type OwnerForm = z.input<typeof ownerSchema>;

/** Yeni kişi (ör. çocuk). Hesabı olmayan kişi kapsam seçicide görünür, toplamı 0'dır. */
export function addOwner(db: DB, form: OwnerForm, source = "form"): string {
  const f = ownerSchema.parse(form);
  const all = db.select().from(owners).all();
  const slug = f.name.replace(/ı/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 20) || "kisi";
  const id = all.some((o) => o.id === slug) ? `${slug}-${randomUUID().slice(0, 4)}` : slug;
  const row = {
    id,
    name: f.name,
    short: f.short ?? f.name.slice(0, 12),
    color: f.color ?? OWNER_COLORS[all.length % OWNER_COLORS.length],
    sort: Math.max(0, ...all.map((o) => o.sort)) + 1,
  };
  db.insert(owners).values(row).run();
  audit(db, "owners", id, "INSERT", null, row, source);
  return id;
}

/** İsim, kısa ad ve renk değişir; kimlik (id) ve geçmiş kayıtlar aynı kalır. */
export function updateOwner(db: DB, id: string, form: OwnerForm, source = "form") {
  const f = ownerSchema.parse(form);
  const before = db.select().from(owners).where(eq(owners.id, id)).get();
  if (!before) throw new LedgerError("Kişi bulunamadı");
  const next = { name: f.name, short: f.short ?? f.name.slice(0, 12), color: f.color ?? before.color };
  db.update(owners).set(next).where(eq(owners.id, id)).run();
  audit(db, "owners", id, "UPDATE", before, { ...before, ...next }, source);
  renameOwnedAccounts(db, id, [before.short, before.name], next.short, source);
}

/**
 * Yalnız bu kişinin hesaplarında "<eski ad> · …" ön ekini yeni kısa adla değiştirir
 * (ör. "Eşim · Midas" → "Reyhan · Midas"). Ortak hesaplara ve başka adlara dokunmaz.
 */
export function renameOwnedAccounts(db: DB, ownerId: string, oldNames: string[], short: string, source = "form") {
  const rows = db.select().from(accountOwners).all();
  const holders = new Map<string, Set<string>>();
  for (const r of rows) holders.set(r.accountId, (holders.get(r.accountId) ?? new Set()).add(r.ownerId));
  const prefixes = [...new Set(oldNames.filter((n) => n && n !== short))].map((n) => `${n} · `);
  for (const a of db.select().from(accounts).all()) {
    const h = holders.get(a.id);
    if (!h || h.size !== 1 || !h.has(ownerId)) continue;
    const p = prefixes.find((x) => a.name.startsWith(x));
    if (!p) continue;
    const name = `${short} · ${a.name.slice(p.length)}`;
    db.update(accounts).set({ name }).where(eq(accounts.id, a.id)).run();
    audit(db, "accounts", a.id, "UPDATE", { name: a.name }, { name }, source);
  }
}

/**
 * Kişinin hisse hesabı: varsa ilk (tek sahipli öncelikli), yoksa "<İsim> · ABD Hisse" adıyla açılır.
 * Kişi ekranından hisse eklerken hesap sorulmasın diye (Mustafa, 4 Ara 2026).
 */
export function ensureBrokerAccount(db: DB, ownerId: string, day: string): string {
  const o = db.select().from(owners).where(eq(owners.id, ownerId)).get();
  if (!o) throw new LedgerError("Kişi bulunamadı");
  const mine = db
    .select()
    .from(accountOwners)
    .where(eq(accountOwners.ownerId, ownerId))
    .all()
    .map((r) => r.accountId);
  const brokers = db
    .select()
    .from(accounts)
    .all()
    .filter((a) => a.kind === "BROKER_US" && !a.archived && mine.includes(a.id));
  const solo = brokers.find((a) => db.select().from(accountOwners).where(eq(accountOwners.accountId, a.id)).all().length === 1);
  if (solo ?? brokers[0]) return (solo ?? brokers[0]).id;
  const opened = day < istanbulToday() ? day : istanbulToday();
  return createAccount(db, { name: `${o.name} · ABD Hisse`, kind: "BROKER_US", owners: [ownerId], openedAt: opened }, "auto");
}

export function setArchived(db: DB, id: string, archived: boolean, source = "form") {
  const a = getAccount(db, id);
  db.update(accounts).set({ archived }).where(eq(accounts.id, id)).run();
  audit(db, "accounts", id, "UPDATE", a, { ...a, archived }, source);
}

// ---------------------------------------------------------------- Aile içi transfer (§4.16)

export const transferSchema = z
  .object({
    fromId: z.string().min(1, "Kaynak hesabı seçin"),
    toId: z.string().min(1, "Hedef hesabı seçin"),
    date,
    amount: plainDecimal.refine((v) => Number(v) > 0, "Tutar sıfırdan büyük olmalı"),
    /** Para birimleri farklıysa hedefe geçen tutar (yoksa kurdan hesaplanmaz: zorunlu) */
    toAmount: plainDecimal.optional(),
    note: optText,
  })
  .refine((f) => f.fromId !== f.toId, { message: "Kaynak ve hedef aynı hesap olamaz", path: ["toId"] });
export type TransferForm = z.input<typeof transferSchema>;

/** İki bacaklı transfer: aynı transfer_group_id ile TRANSFER_OUT + TRANSFER_IN. */
export function addTransfer(db: DB, form: TransferForm, source = "form") {
  const f = transferSchema.parse(form);
  const from = getAccount(db, f.fromId);
  const to = getAccount(db, f.toId);
  const toAmount = from.currency === to.currency ? f.amount : f.toAmount;
  if (!toAmount || !D(toAmount).gt(0)) throw new LedgerError(`Hedef hesap ${to.currency}: geçen tutarı ${to.currency} olarak yazın`);
  const group = randomUUID();
  db.transaction((tx) => {
    const t = tx as unknown as DB;
    for (const leg of [
      { accountId: from.id, type: "TRANSFER_OUT" as const, amount: f.amount, currency: from.currency },
      { accountId: to.id, type: "TRANSFER_IN" as const, amount: toAmount, currency: to.currency },
    ]) {
      const row = t
        .insert(cashMovements)
        .values({ ...leg, date: f.date, transferGroupId: group, note: f.note ?? `${from.name} → ${to.name}` })
        .returning()
        .get();
      audit(t, "cash_movements", row.id, "INSERT", null, row, source);
    }
  });
  rebuildSnapshots(db, { from: f.date });
  return group;
}

// ---------------------------------------------------------------- Mevduat (§9.17)

export const depositSchema = z
  .object({
    accountId: z.string().min(1, "Hesap seçin"),
    principal: plainDecimal.refine((v) => Number(v) > 0, "Anapara sıfırdan büyük olmalı"),
    ratePct: percent,
    withholdingPct: percent.optional(),
    startDate: date,
    maturityDate: date.optional(),
    termDays: z.coerce.number().int().positive().optional(),
    autoRenew: z.boolean().default(false),
    /** Kayda başlamadan önce de vardı: nakitten düşülmez, kâr sayılmaz */
    isOpening: z.boolean().default(false),
    /** Hesapta nakit yetmezse eksik tutarı para yatırma olarak kaydet */
    coverShortfall: z.boolean().default(true),
    note: optText,
  })
  .refine((f) => f.maturityDate || f.termDays, { message: "Vade tarihini ya da gün sayısını girin", path: ["maturityDate"] });
export type DepositForm = z.input<typeof depositSchema>;

export function addDeposit(db: DB, form: DepositForm, source = "form") {
  const f = depositSchema.parse(form);
  const acc = getAccount(db, f.accountId);
  const maturityDate = f.maturityDate ?? addDays(f.startDate, f.termDays!);
  const term = daysBetween(f.startDate, maturityDate);
  if (term <= 0) throw new LedgerError("Vade, başlangıçtan sonra olmalı");
  const withholding = f.withholdingPct ?? defaultWithholding(term, acc.currency);

  const id = db.transaction((tx) => {
    const t = tx as unknown as DB;
    if (!f.isOpening && f.coverShortfall) coverCash(t, acc, f.startDate, D(f.principal), "Mevduat için yatırılan para");
    const row = t
      .insert(deposits)
      .values({
        accountId: acc.id,
        principal: f.principal,
        currency: acc.currency,
        rateAnnual: f.ratePct,
        withholdingRate: withholding,
        startDate: f.startDate,
        maturityDate,
        // Günlük kazandıran hesap (1 gün): her gün kendiliğinden yenilenir
        autoRenew: f.autoRenew || term === 1,
        isOpening: f.isOpening,
        note: f.note,
      })
      .returning()
      .get();
    audit(t, "deposits", row.id, "INSERT", null, row, source);
    return row.id;
  });
  rebuildSnapshots(db, { from: f.startDate });
  return id;
}

/**
 * Hesabın `date` günündeki serbest nakdi `need` tutarına yetmiyorsa farkı para yatırma olarak ekler.
 * Mevduat anaparası ve altın/fon alımı aynı kuralı kullanır (§4.2).
 */
export function freeCashOn(db: DB, accountId: string, day: string): Decimal {
  const l = loadLedger(db);
  return cashBalance(accountId, l.txs, l.cash, day).plus(depositCashOn(loadDeposits(db), accountId, day));
}

function coverCash(t: DB, acc: { id: string; currency: "USD" | "TRY" }, day: string, need: Decimal, note: string) {
  const free = freeCashOn(t, acc.id, day);
  const short = need.minus(free);
  if (short.gt(0))
    t.insert(cashMovements)
      .values({ accountId: acc.id, date: day, type: "DEPOSIT", amount: short.toDecimalPlaces(2, 0).toString(), currency: acc.currency, note })
      .run();
}

type DepositRowDb = typeof deposits.$inferSelect;

/**
 * Otomatik yenilenen mevduatın geçmiş dönemlerini ayrı satırlara döker: ilk satır kendi vadesinde
 * kapanır, her yenileme yeni satır olur. Döner: `upTo` gününü kapsayan dönemin satırı.
 * Yenilemesiz mevduatta bir şey yapmaz.
 */
function materialize(t: DB, d: DepositRowDb, upTo: string, source: string): DepositRowDb {
  if (!d.autoRenew) return d;
  const cycles = depositCycles({ ...d, autoRenew: true }, upTo);
  if (cycles.length === 1) return d;
  t.update(deposits).set({ autoRenew: false, status: "MATURED" }).where(eq(deposits.id, d.id)).run();
  audit(t, "deposits", d.id, "UPDATE", d, { ...d, autoRenew: false, status: "MATURED" }, source);
  let prev = d;
  for (let i = 1; i < cycles.length; i++) {
    const c = cycles[i];
    const last = i === cycles.length - 1;
    prev = t
      .insert(deposits)
      .values({
        accountId: d.accountId,
        principal: D(c.principal).toString(),
        currency: d.currency,
        rateAnnual: d.rateAnnual,
        withholdingRate: d.withholdingRate,
        dayCount: d.dayCount,
        startDate: c.startDate,
        maturityDate: c.maturityDate,
        autoRenew: last,
        status: last ? "ACTIVE" : "MATURED",
        renewedFromId: prev.id,
        note: d.note,
      })
      .returning()
      .get();
    audit(t, "deposits", prev.id, "INSERT", null, prev, source);
  }
  return prev;
}

export const renewSchema = z.object({
  id: z.coerce.number().int(),
  /** renew: yeni oranla yeni dönem · close: yenileme, net tutar hesabın nakdine geçsin */
  mode: z.enum(["renew", "close"]),
  ratePct: percent.optional(),
  withholdingPct: percent.optional(),
  termDays: z.coerce.number().int().positive().optional(),
  autoRenew: z.boolean().default(false),
  asOf: date.optional(),
});
export type RenewForm = z.input<typeof renewSchema>;

/**
 * "Vade doldu / yenile" (§9.17). Son dolan vadede: eski dönem kapanır (net tutar nakde geçer),
 * `renew` ise aynı gün net tutar yeni anaparayla, yeni oranla yeni dönem açılır.
 */
export function renewOrCloseDeposit(db: DB, form: RenewForm, source = "form") {
  const f = renewSchema.parse(form);
  const asOf = f.asOf ?? istanbulToday();
  const from = db.transaction((tx) => {
    const t = tx as unknown as DB;
    const orig = t.select().from(deposits).where(eq(deposits.id, f.id)).get();
    if (!orig) throw new LedgerError("Mevduat bulunamadı");
    if (orig.status !== "ACTIVE") throw new LedgerError("Bu mevduat zaten kapanmış");
    let ended: DepositRowDb;
    if (orig.autoRenew) {
      if (depositCycles({ ...orig, autoRenew: true }, asOf).length === 1)
        throw new LedgerError(`Vade henüz dolmadı (${orig.maturityDate}). Erken çekmek için "Bozdur"u kullanın.`);
      // Son vadede otomatik açılan dönem geri alınır; bir önceki dönem vadesinde kapanmış olur.
      const cur = materialize(t, orig, asOf, source);
      t.delete(deposits).where(eq(deposits.id, cur.id)).run();
      audit(t, "deposits", cur.id, "DELETE", cur, null, source);
      ended = t.select().from(deposits).where(eq(deposits.id, cur.renewedFromId!)).get()!;
    } else {
      if (asOf < orig.maturityDate) throw new LedgerError(`Vade henüz dolmadı (${orig.maturityDate}). Erken çekmek için "Bozdur"u kullanın.`);
      t.update(deposits).set({ status: "MATURED" }).where(eq(deposits.id, orig.id)).run();
      audit(t, "deposits", orig.id, "UPDATE", orig, { ...orig, status: "MATURED" }, source);
      ended = orig;
    }
    if (f.mode === "renew") {
      const principal = valueDeposit(ended, ended.maturityDate).maturityNet.toDecimalPlaces(2);
      const term = f.termDays ?? daysBetween(ended.startDate, ended.maturityDate);
      const row = t
        .insert(deposits)
        .values({
          accountId: orig.accountId,
          principal: principal.toString(),
          currency: orig.currency,
          rateAnnual: f.ratePct ?? D(ended.rateAnnual).toString(),
          withholdingRate: f.withholdingPct ?? D(ended.withholdingRate).toString(),
          dayCount: orig.dayCount,
          startDate: ended.maturityDate,
          maturityDate: addDays(ended.maturityDate, term),
          autoRenew: f.autoRenew,
          renewedFromId: ended.id,
          note: orig.note,
        })
        .returning()
        .get();
      audit(t, "deposits", row.id, "INSERT", null, row, source);
    }
    return ended.maturityDate;
  });
  rebuildSnapshots(db, { from });
}

export const breakSchema = z.object({
  id: z.coerce.number().int(),
  date,
  /** Bankadan eline geçen net tutar */
  amount: plainDecimal.refine((v) => Number(v) > 0, "Alınan tutarı yazın"),
});
export type BreakForm = z.input<typeof breakSchema>;

/** Bozdurma (§4.15): alınan tutar nakde geçer; tahakkuk etmiş faizle fark, faiz kaybı olarak değere yansır. */
export function breakDeposit(db: DB, form: BreakForm, source = "form") {
  const f = breakSchema.parse(form);
  db.transaction((tx) => {
    const t = tx as unknown as DB;
    const orig = t.select().from(deposits).where(eq(deposits.id, f.id)).get();
    if (!orig) throw new LedgerError("Mevduat bulunamadı");
    if (orig.status !== "ACTIVE") throw new LedgerError("Bu mevduat zaten kapanmış");
    const cur = materialize(t, orig, f.date, source);
    if (f.date < cur.startDate) throw new LedgerError("Bozdurma tarihi mevduat başlangıcından önce olamaz");
    if (!cur.autoRenew && f.date >= cur.maturityDate) throw new LedgerError("Vadesi dolmuş mevduat bozdurulamaz");
    const next = { status: "BROKEN" as const, autoRenew: false, brokenDate: f.date, brokenAmount: f.amount };
    t.update(deposits).set(next).where(eq(deposits.id, cur.id)).run();
    audit(t, "deposits", cur.id, "UPDATE", cur, { ...cur, ...next }, source);
  });
  rebuildSnapshots(db, { from: f.date });
}

// ---------------------------------------------------------------- Altın (§9.16) ve Fon (§9.18)

export const goldTxSchema = z.object({
  accountId: z.string().min(1),
  date,
  unit: z.string().refine((u) => u in GOLD_UNITS, "Altın türünü seçin"),
  type: z.enum(["OPEN", "BUY", "SELL"]),
  qty: plainDecimal,
  /** Birim fiyatı, TL (çeyrek başına, gram başına…). Boşsa o günün fiyatı (ons × kur × has gram). */
  price: z.union([z.literal(""), plainDecimal]).optional(),
  note: optText,
});
export type GoldTxForm = z.input<typeof goldTxSchema>;

export function addGoldTx(db: DB, form: GoldTxForm, source = "form") {
  const f = goldTxSchema.parse(form);
  if (getAccount(db, f.accountId).currency !== "TRY") throw new LedgerError("Altın, TL hesabında tutulur");
  let price = form.price;
  if (f.price === undefined || f.price === "") {
    // Fiyat bilinmiyorsa: o günün (ya da öncesindeki son kapanışın) ons × USDTRY fiyatı, has grama göre
    const p = new DbPriceBook(db, goldSpread(db)).priceOn(f.unit, f.date);
    if (!p) throw new LedgerError("Bu tarih için altın fiyatı bulunamadı; birim fiyatı elle girin");
    price = p.price.toDecimalPlaces(2).toString();
  }
  // Sayılar ham haliyle aktarılır: addTransaction tr-TR biçimini kendisi okur (iki kez okumak "1.912"yi 1912 yapar).
  const tx: TxForm = { accountId: f.accountId, date: f.date, ticker: f.unit, type: f.type, qty: form.qty, price: price!, pocketId: "P1", note: f.note ?? undefined, coverShortfall: true };
  return addTransaction(db, tx, source);
}

export const fundCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{2,5}$/, "Fon kodu 2–5 harf/rakam olmalı (ör. PPF)");

export const fundTxSchema = z.object({
  accountId: z.string().min(1),
  date,
  code: fundCode,
  name: optText,
  fundType: optText,
  type: z.enum(["OPEN", "BUY", "SELL"]),
  qty: plainDecimal,
  price: plainDecimal,
  note: optText,
});
export type FundTxForm = z.input<typeof fundTxSchema>;

/** Fon işlemi: ticker `TEFAS:<KOD>`. İşlem fiyatı o günün fon fiyatı olarak da kaydedilir (yoksa). */
export function addFundTx(db: DB, form: FundTxForm, source = "form") {
  const f = fundTxSchema.parse(form);
  const ticker = `TEFAS:${f.code}`;
  db.insert(fundPrices).values({ fundCode: f.code, date: f.date, price: f.price, source: "MANUAL" }).onConflictDoNothing().run();
  const r = addTransaction(db, { accountId: f.accountId, date: f.date, ticker, type: f.type, qty: form.qty, price: form.price, pocketId: "P1", note: f.note ?? undefined, coverShortfall: true }, source);
  const set: Partial<typeof instruments.$inferInsert> = {};
  if (f.name) set.name = f.name;
  if (f.fundType) set.fundType = f.fundType;
  if (Object.keys(set).length) db.update(instruments).set(set).where(eq(instruments.ticker, ticker)).run();
  return r;
}

export const fundPriceSchema = z.object({ code: fundCode, date, price: plainDecimal.refine((v) => Number(v) > 0, "Fiyat girin") });
export type FundPriceForm = z.input<typeof fundPriceSchema>;

export function setFundPrice(db: DB, form: FundPriceForm) {
  const f = fundPriceSchema.parse(form);
  db.insert(fundPrices)
    .values({ fundCode: f.code, date: f.date, price: f.price, source: "MANUAL" })
    .onConflictDoUpdate({ target: [fundPrices.fundCode, fundPrices.date], set: { price: f.price, source: "MANUAL" } })
    .run();
  rebuildSnapshots(db, { from: f.date });
}

export const goldPriceSchema = z.object({
  unit: z.string().refine((u) => u in GOLD_UNITS, "Altın türünü seçin"),
  date,
  price: plainDecimal.refine((v) => Number(v) > 0, "Fiyat girin"),
});
export type GoldPriceForm = z.input<typeof goldPriceSchema>;

/** Kuyumcu/banka fiyatı: o gün için hesaplanan fiyatın yerine geçer. */
export function setGoldPrice(db: DB, form: GoldPriceForm) {
  const f = goldPriceSchema.parse(form);
  db.insert(goldPriceOverrides)
    .values({ unit: f.unit, date: f.date, priceTry: f.price })
    .onConflictDoUpdate({ target: [goldPriceOverrides.unit, goldPriceOverrides.date], set: { priceTry: f.price } })
    .run();
  rebuildSnapshots(db, { from: f.date });
}

export function clearGoldPrice(db: DB, unit: string, day: string) {
  db.delete(goldPriceOverrides).where(and(eq(goldPriceOverrides.unit, unit), eq(goldPriceOverrides.date, day))).run();
  rebuildSnapshots(db, { from: day });
}

/** Makas düzeltmesi % (§4.15): hesaplanan gram fiyatı bu oranda düşürülür. Tüm geçmiş yeniden hesaplanır. */
export function setGoldSpread(db: DB, pctText: string) {
  const v = percent.parse(pctText);
  if (D(v).lt(0) || D(v).gte(0.2)) throw new LedgerError("Makas %0 ile %20 arasında olmalı");
  db.insert(appSettings).values({ key: "gold_spread", value: v }).onConflictDoUpdate({ target: appSettings.key, set: { value: v } }).run();
  rebuildSnapshots(db);
}
