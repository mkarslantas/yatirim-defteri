import { and, asc, eq, max } from "drizzle-orm";
import { z } from "zod";
import { EXIT_TAX, RETIREMENT_AGE, VESTING, stateRateOn } from "../config/bes";
import type { DB } from "./db/client";
import { loadLedger } from "./db/ledger";
import { DbPriceBook } from "./db/pricebook";
import { accounts, besContracts, cashMovements, fundPrices, instruments, owners, transactions } from "./db/schema";
import { D, Decimal, ZERO, replayLedger, sum, weightOf, type Scope } from "./engine";
import { accountOwnersMap } from "./family";
import { createAccount } from "./family-write";
import { LedgerError, audit, date, optionalDecimal, pastDate, plainDecimal } from "./ledger-write";
import { goldSpread, rebuildSnapshots } from "./snapshots";

/**
 * BES (bireysel emeklilik) sözleşmeleri. Her sözleşme bir hesap (tür BES). Birikim iki "birim"le tutulur:
 * K = kendi katkın, D = devlet katkısı. Katkı ödenince o günün birim değeriyle birim alınır; şirketin
 * bildirdiği birikim girilince birim değeri güncellenir. Böylece getiri, para girişlerinden ayrılır
 * (hisse ve fonlarla aynı motor).
 *
 * Kendi katkın dış akıştır (cebinden çıkan para). Devlet katkısı dış akış değildir: getiri gibi sayılır,
 * "kendi paranın getirisi" bu yüzden devlet katkısını da içerir; ayrıca yalnız birikim getirisi gösterilir.
 */

export const besTicker = (accountId: string, part: "K" | "D") => `BES:${accountId.toUpperCase()}:${part}`;

const optDec = optionalDecimal;
const optText = z
  .string()
  .trim()
  .max(200)
  .optional()
  .transform((v) => v || null);

function contract(db: DB, accountId: string) {
  const a = db.select().from(accounts).where(eq(accounts.id, accountId)).get();
  const c = db.select().from(besContracts).where(eq(besContracts.accountId, accountId)).get();
  if (!a || !c || a.kind !== "BES") throw new LedgerError("BES sözleşmesi bulunamadı");
  return { account: a, contract: c };
}

function nextSeq(db: DB, accountId: string, day: string): number {
  const m = db
    .select({ m: max(transactions.seq) })
    .from(transactions)
    .where(and(eq(transactions.accountId, accountId), eq(transactions.date, day)))
    .get()?.m;
  return (m ?? 0) + 1;
}

/** Birim değeri: o gün ya da öncesindeki son değer; hiç yoksa 1. */
function navOn(db: DB, ticker: string, day: string): Decimal {
  const r = db
    .select()
    .from(fundPrices)
    .where(eq(fundPrices.fundCode, ticker))
    .orderBy(asc(fundPrices.date))
    .all()
    .filter((p) => p.date <= day)
    .pop();
  return r ? D(r.price) : D(1);
}

function setNav(db: DB, ticker: string, day: string, nav: Decimal.Value) {
  const price = D(nav).toDecimalPlaces(10).toString();
  db.insert(fundPrices)
    .values({ fundCode: ticker, date: day, price, source: "MANUAL" })
    .onConflictDoUpdate({ target: [fundPrices.fundCode, fundPrices.date], set: { price, source: "MANUAL" } })
    .run();
}

function unitsOn(db: DB, accountId: string, ticker: string, day: string): Decimal {
  const txs = loadLedger(db).txs.filter((t) => t.accountId === accountId && t.ticker === ticker && t.date <= day);
  return sum([...replayLedger(txs).positions.values()].map((p) => p.qty));
}

/** Tutar kadar birim alır (nakit hareketiyle birlikte, tek işlemde). */
function buyUnits(
  t: DB,
  acc: { id: string },
  part: "K" | "D",
  day: string,
  amount: Decimal,
  note: string,
  source: string,
) {
  const ticker = besTicker(acc.id, part);
  const nav = navOn(t, ticker, day);
  if (!t.select().from(fundPrices).where(and(eq(fundPrices.fundCode, ticker), eq(fundPrices.date, day))).get()) setNav(t, ticker, day, nav);
  const qty = amount.div(nav).toDecimalPlaces(10);
  // Birim fiyatı = tutar / birim: nakit tam sıfırlanır (yuvarlama artığı kalmaz).
  const row = t
    .insert(transactions)
    .values({ accountId: acc.id, date: day, seq: nextSeq(t, acc.id, day), ticker, type: "BUY", qty: qty.toString(), price: amount.div(qty).toString(), fee: "0", pocketId: "P1", note })
    .returning()
    .get();
  audit(t, "transactions", row.id, "INSERT", null, row, source);
  // Nakit bacağı birim alımına bağlı: biri silinir ya da düzeltilirse öteki de değişir
  const cash = t
    .insert(cashMovements)
    .values({ accountId: acc.id, date: day, type: part === "K" ? "DEPOSIT" : "INTEREST", amount: amount.toString(), currency: "TRY", note, linkedTxId: row.id })
    .returning()
    .get();
  audit(t, "cash_movements", cash.id, "INSERT", null, cash, source);
}

function ensureInstruments(db: DB, accountId: string, name: string) {
  for (const part of ["K", "D"] as const)
    db.insert(instruments)
      .values({ ticker: besTicker(accountId, part), assetClass: "FUND", currency: "TRY", name: `${name} · ${part === "K" ? "katkı payı" : "devlet katkısı"}` })
      .onConflictDoNothing()
      .run();
}

// ---------------------------------------------------------------- Sözleşme

export const besContractSchema = z.object({
  ownerId: z.string().min(1, "Kişi seçin"),
  name: z.string().trim().max(80).optional().transform((v) => v || undefined),
  institution: z.string().trim().max(40).default("AgeSA"),
  contractNo: optText,
  /** Sisteme giriş (hak ediş başlangıcı) */
  startDate: date,
  /** Birikimin bilindiği gün (genelde bugün); hesap bu gün açılır */
  asOf: date,
  ownValue: optDec,
  ownPaid: optDec,
  stateValue: optDec,
  statePaid: optDec,
  monthlyAmount: optDec,
  /** Dökümden geldiyse dökümün son günü */
  importedThrough: date.optional(),
  birthYear: z
    .union([z.number(), z.string()])
    .optional()
    .transform((v) => (v === undefined || String(v).trim() === "" ? null : Number(v)))
    .refine((v) => v === null || (Number.isInteger(v) && v > 1900 && v < 2100), "Doğum yılı 4 haneli olmalı"),
});
export type BesContractForm = z.input<typeof besContractSchema>;

/**
 * Var olan sözleşmeyi ekler: bugünkü birikim (kendi + devlet) açılış olarak girer, kâr sayılmaz;
 * ödenen katkı toplamı maliyet olur (sözleşmenin başından beri getiri bundan hesaplanır).
 */
export function createBesContract(db: DB, form: BesContractForm, source = "form"): string {
  const f = besContractSchema.parse(form);
  if (f.startDate > f.asOf) throw new LedgerError("Sisteme giriş tarihi birikim tarihinden sonra olamaz");
  const o = db.select().from(owners).where(eq(owners.id, f.ownerId)).get();
  if (!o) throw new LedgerError("Kişi bulunamadı");
  const sameOwner = db
    .select()
    .from(accounts)
    .all()
    .filter((a) => a.kind === "BES" && (accountOwnersMap(db, f.asOf).get(a.id) ?? []).some((x) => x.id === o.id)).length;
  const name = f.name ?? `${o.short} · ${f.institution} BES${sameOwner ? ` ${sameOwner + 1}` : ""}`;
  const id = createAccount(db, { name, kind: "BES", owners: [o.id], openedAt: f.asOf, institution: f.institution }, source);

  db.transaction((tx) => {
    const t = tx as unknown as DB;
    const row = { accountId: id, startDate: f.startDate, birthYear: f.birthYear, monthlyAmount: f.monthlyAmount ?? null, contractNo: f.contractNo, importedThrough: f.importedThrough ?? null, note: null };
    t.insert(besContracts).values(row).run();
    audit(t, "bes_contracts", id, "INSERT", null, row, source);
    ensureInstruments(t, id, name);
    const open = (part: "K" | "D", value?: string, paid?: string) => {
      if (!value || D(value).isZero()) return;
      const ticker = besTicker(id, part);
      setNav(t, ticker, f.asOf, 1);
      // Birim = TL (birim değeri 1); maliyet = ödenen toplam / birim.
      const cost = paid ? D(paid) : D(value);
      const r = t
        .insert(transactions)
        .values({ accountId: id, date: f.asOf, seq: nextSeq(t, id, f.asOf), ticker, type: "OPEN", qty: D(value).toString(), price: cost.div(value).toDecimalPlaces(10).toString(), fee: "0", pocketId: "P1", note: "Var olan birikim" })
        .returning()
        .get();
      audit(t, "transactions", r.id, "INSERT", null, r, source);
    };
    open("K", f.ownValue, f.ownPaid);
    open("D", f.stateValue, f.statePaid);
  });
  rebuildSnapshots(db, { from: f.asOf });
  return id;
}

export const besSettingsSchema = z.object({
  accountId: z.string().min(1),
  startDate: date,
  monthlyAmount: optDec,
  birthYear: besContractSchema.shape.birthYear,
  contractNo: optText,
});
export type BesSettingsForm = z.input<typeof besSettingsSchema>;

export function updateBesContract(db: DB, form: BesSettingsForm, source = "form") {
  const f = besSettingsSchema.parse(form);
  const { contract: before } = contract(db, f.accountId);
  const next = { startDate: f.startDate, monthlyAmount: f.monthlyAmount ?? null, birthYear: f.birthYear, contractNo: f.contractNo };
  db.update(besContracts).set(next).where(eq(besContracts.accountId, f.accountId)).run();
  audit(db, "bes_contracts", f.accountId, "UPDATE", before, { ...before, ...next }, source);
}

// ---------------------------------------------------------------- Katkı ve değer

export const besContributionSchema = z.object({
  accountId: z.string().min(1),
  date: pastDate,
  amount: optDec,
  /** Devlet katkısını da tahminen ekle (ödeme gününün oranıyla) */
  withState: z.boolean().default(true),
  /** Devlet katkısı tutarı biliniyorsa (dökümden) */
  stateAmount: optDec,
  /** Kayıt notu (ör. makbuz no) */
  note: z.string().trim().max(100).optional(),
});
export type BesContributionForm = z.input<typeof besContributionSchema>;

/** Aylık katkı: tutar boşsa sözleşmedeki aylık tutar. Devlet katkısı tahmini o günün oranıyla. */
export function addBesContribution(db: DB, form: BesContributionForm, source = "form") {
  const f = besContributionSchema.parse(form);
  const { account, contract: c } = contract(db, f.accountId);
  const amount = D(f.amount ?? c.monthlyAmount ?? 0);
  if (amount.lte(0)) throw new LedgerError("Katkı tutarını girin");
  if (f.date < account.openedAt) throw new LedgerError("Hesabın açılışından önceye katkı girilemez");
  const state = f.stateAmount !== undefined ? D(f.stateAmount) : f.withState ? amount.times(stateRateOn(f.date)).toDecimalPlaces(2) : ZERO;
  db.transaction((tx) => {
    const t = tx as unknown as DB;
    buyUnits(t, account, "K", f.date, amount, f.note ? `Katkı payı · ${f.note}` : "Katkı payı", source);
    if (state.gt(0)) buyUnits(t, account, "D", f.date, state, f.stateAmount !== undefined ? "Devlet katkısı" : `Devlet katkısı (tahmini %${D(stateRateOn(f.date)).times(100)})`, source);
  });
  rebuildSnapshots(db, { from: f.date });
  return { amount: amount.toString(), state: state.toString() };
}

export const besStateSchema = z.object({ accountId: z.string().min(1), date: pastDate, amount: plainDecimal.refine((v) => Number(v) > 0, "Tutar girin") });
export type BesStateForm = z.input<typeof besStateSchema>;

/** Devlet katkısı (dökümde görünen gerçek yatış). */
export function addBesState(db: DB, form: BesStateForm, source = "form") {
  const f = besStateSchema.parse(form);
  const { account } = contract(db, f.accountId);
  db.transaction((tx) => buyUnits(tx as unknown as DB, account, "D", f.date, D(f.amount), "Devlet katkısı", source));
  rebuildSnapshots(db, { from: f.date });
}

export const besValueSchema = z.object({
  accountId: z.string().min(1),
  date: pastDate,
  ownValue: plainDecimal,
  stateValue: optDec,
});
export type BesValueForm = z.input<typeof besValueSchema>;

/**
 * Şirketin bildirdiği birikim: birim değerlerini o güne göre ayarlar (getiri buradan doğar).
 * Devlet katkısı biriminde hiç birim yoksa ve değer girildiyse, aradaki fark yatmış devlet katkısı sayılır.
 */
export function setBesValue(db: DB, form: BesValueForm, source = "form") {
  // Ekstrenin dönem sonu bugünden ileri olabilir: elle girişteki tarih kuralı ona uygulanmaz
  const f = (source.startsWith("import:") ? besValueSchema.extend({ date }) : besValueSchema).parse(form);
  const { account } = contract(db, f.accountId);
  if (f.date < account.openedAt) throw new LedgerError("Hesabın açılışından önceye değer girilemez");
  db.transaction((tx) => {
    const t = tx as unknown as DB;
    const k = besTicker(account.id, "K");
    const ku = unitsOn(t, account.id, k, f.date);
    if (ku.isZero()) {
      if (D(f.ownValue).gt(0)) throw new LedgerError("Bu sözleşmede henüz katkı yok: önce katkı payı gir");
    } else setNav(t, k, f.date, D(f.ownValue).div(ku));
    if (f.stateValue !== undefined) {
      const d = besTicker(account.id, "D");
      const du = unitsOn(t, account.id, d, f.date);
      if (!du.isZero()) setNav(t, d, f.date, D(f.stateValue).div(du));
      else if (D(f.stateValue).gt(0)) buyUnits(t, account, "D", f.date, D(f.stateValue), "Devlet katkısı (birikimden)", source);
    }
    audit(t, "bes_value", account.id, "INSERT", null, f, source);
  });
  rebuildSnapshots(db, { from: f.date });
}

// ---------------------------------------------------------------- Geçmiş (dökümden)

/**
 * Birim değerinin büyüme katsayısı g: katkılar a_i, dönem içindeki yerleri x_i ∈ [0, 1] (0 = giriş, 1 = döküm günü).
 * Birim değeri NAV(x) = g^(x−1) (döküm günü 1), birim = Σ a_i / NAV(x_i); döküm günü değeri V olmalı:
 * Σ a_i · g^(1−x_i) = V. g'de artan, ikiye bölmeyle çözülür.
 */
export function besGrowth(flows: { x: number; a: number }[], value: number): number {
  const h = (g: number) => flows.reduce((t, f) => t + f.a * Math.pow(g, 1 - Math.min(1, Math.max(0, f.x))), 0) - value;
  let lo = 1e-6;
  let hi = 1e6;
  if (h(lo) > 0 || h(hi) < 0) return 1;
  for (let i = 0; i < 200; i++) {
    const mid = Math.sqrt(lo * hi);
    if (h(mid) < 0) lo = mid;
    else hi = mid;
  }
  return Math.sqrt(lo * hi);
}

export interface BesHistory {
  startDate: string;
  valueDate: string;
  parts: Record<"K" | "D", { paid: string; value: string; flows: { date: string; amount: string }[] }>;
}

const monthStarts = (from: string, to: string) => {
  const out: string[] = [];
  const d = new Date(`${from.slice(0, 7)}-01T00:00:00Z`);
  for (d.setUTCMonth(d.getUTCMonth() + 1); d.toISOString().slice(0, 10) < to; d.setUTCMonth(d.getUTCMonth() + 1)) out.push(d.toISOString().slice(0, 10));
  return out;
};

/**
 * Dökümle "var olan birikim" olarak açılmış sözleşmeye geçmişi yazar: her katkı kendi gününde birim alır;
 * birim değeri girişten döküm gününe düzgün büyür (gerçek fon fiyatları dökümde yok), döküm günü birikim
 * tam tutar. Ödenen toplamla satırlar arasındaki fark (başka şirketten aktarım, devir) girişte "var olan
 * birikim" sayılır. Döküm gününden sonraki kayıtlar (makbuzlar, elle katkılar) olduğu gibi kalır.
 */
export function writeBesHistory(db: DB, accountId: string, h: BesHistory, source = "import:agesa") {
  const { account } = contract(db, accountId);
  const T = h.valueDate;
  const firstFlow = [...h.parts.K.flows, ...h.parts.D.flows].map((f) => f.date).sort()[0];
  const t0 = [h.startDate, firstFlow].filter(Boolean).sort()[0]!;
  if (t0 >= T) return false;
  const span = Date.parse(T) - Date.parse(t0);
  const xOf = (d: string) => (Date.parse(d) - Date.parse(t0)) / span;
  db.transaction((tx) => {
    const t = tx as unknown as DB;
    // Eski açılış (döküm günündeki "var olan birikim") ve döküm gününe kadarki birim değerleri silinir
    for (const r of t.select().from(transactions).where(eq(transactions.accountId, accountId)).all())
      if (r.date <= T && r.type === "OPEN") {
        t.delete(transactions).where(eq(transactions.id, r.id)).run();
        audit(t, "transactions", r.id, "DELETE", r, null, source);
      }
    for (const part of ["K", "D"] as const) {
      const ticker = besTicker(accountId, part);
      for (const p of t.select().from(fundPrices).where(eq(fundPrices.fundCode, ticker)).all())
        if (p.date <= T) t.delete(fundPrices).where(and(eq(fundPrices.fundCode, ticker), eq(fundPrices.date, p.date))).run();
    }
    if (account.openedAt > t0) t.update(accounts).set({ openedAt: t0 }).where(eq(accounts.id, accountId)).run();

    for (const part of ["K", "D"] as const) {
      const { paid, value, flows } = h.parts[part];
      const V = Number(value);
      if (!(V > 0)) continue;
      const ticker = besTicker(accountId, part);
      const rows = flows.filter((f) => f.date <= T && Number(f.amount) > 0);
      const residual = Number(paid || 0) - rows.reduce((s, f) => s + Number(f.amount), 0);
      const all = [...(residual >= 1 ? [{ x: 0, a: residual }] : []), ...rows.map((f) => ({ x: xOf(f.date), a: Number(f.amount) }))];
      if (!all.length) all.push({ x: 0, a: V });
      const g = besGrowth(all, V);
      const nav = (d: string) => D(g).pow(D(xOf(d)).minus(1));
      for (const d of new Set([t0, ...rows.map((f) => f.date), ...monthStarts(t0, T)])) setNav(t, ticker, d, nav(d));
      setNav(t, ticker, T, 1);
      const openAmt = residual >= 1 ? residual : rows.length ? 0 : V;
      if (openAmt > 0) {
        const n0 = nav(t0);
        const r = t
          .insert(transactions)
          .values({ accountId, date: t0, seq: nextSeq(t, accountId, t0), ticker, type: "OPEN", qty: D(openAmt).div(n0).toDecimalPlaces(10).toString(), price: n0.toDecimalPlaces(10).toString(), fee: "0", pocketId: "P1", note: "Var olan birikim (aktarım/devir)" })
          .returning()
          .get();
        audit(t, "transactions", r.id, "INSERT", null, r, source);
      }
      for (const f of rows) buyUnits(t, account, part, f.date, D(f.amount), part === "K" ? "Katkı payı" : "Devlet katkısı", source);
    }
  });
  rebuildSnapshots(db, { from: t0 });
  return true;
}

/** Dökümden gelen katkılar: tek işlemde, değer kayıtları bir kez yeniden hesaplanır. */
export function recordBesFlows(db: DB, accountId: string, flows: { date: string; part: "K" | "D"; amount: string }[], source = "import") {
  const { account } = contract(db, accountId);
  if (!flows.length) return;
  db.transaction((tx) => {
    const t = tx as unknown as DB;
    for (const f of [...flows].sort((a, b) => (a.date < b.date ? -1 : 1)))
      buyUnits(t, account, f.part, f.date, D(f.amount), f.part === "K" ? "Katkı payı" : "Devlet katkısı", source);
  });
  rebuildSnapshots(db, { from: flows.map((f) => f.date).sort()[0] });
}

/** Tek dokunuşla girilen tahmini devlet katkılarını siler (dökümdeki gerçek tutar gelince). */
export function removeEstimatedState(db: DB, accountId: string, after: string, source = "import"): number {
  let n = 0;
  db.transaction((tx) => {
    const t = tx as unknown as DB;
    const est = (note: string | null) => !!note?.startsWith("Devlet katkısı (tahmini");
    for (const c of t.select().from(cashMovements).where(eq(cashMovements.accountId, accountId)).all())
      if (c.date > after && est(c.note)) {
        t.delete(cashMovements).where(eq(cashMovements.id, c.id)).run();
        audit(t, "cash_movements", c.id, "DELETE", c, null, source);
        n++;
      }
    for (const r of t.select().from(transactions).where(eq(transactions.accountId, accountId)).all())
      if (r.date > after && est(r.note)) {
        t.delete(transactions).where(eq(transactions.id, r.id)).run();
        audit(t, "transactions", r.id, "DELETE", r, null, source);
      }
  });
  return n;
}

// ---------------------------------------------------------------- Görünüm

export interface BesRow {
  accountId: string;
  name: string;
  institution: string | null;
  contractNo: string | null;
  owners: { id: string; short: string; color: string }[];
  weight: Decimal;
  startDate: string;
  years: number;
  age: number | null;
  retired: boolean;
  vestRate: Decimal;
  nextVest: { label: string; date: string; rate: Decimal } | null;
  monthlyAmount: Decimal | null;
  ownValue: Decimal;
  ownPaid: Decimal;
  stateValue: Decimal;
  statePaid: Decimal;
  stateVested: Decimal;
  total: Decimal;
  /** Kendi birikimin getirisi (devlet katkısı hariç) */
  ownGain: Decimal;
  ownGainPct: Decimal | null;
  /** Devlet katkısı dahil, cebinden çıkana göre */
  totalGain: Decimal;
  totalGainPct: Decimal | null;
  exitTaxRate: Decimal;
  exitNet: Decimal;
  lastValued: string | null;
  lastContribution: string | null;
  openedAt: string;
  paidThisYear: Decimal;
  history: { date: string; what: string; amount: Decimal }[];
}

function yearsBetween(from: string, to: string): number {
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  return ty - fy - (tm < fm || (tm === fm && td < fd) ? 1 : 0);
}
/** 29 Şubat + n yıl artık yıl değilse 1 Mart olur (o gün n yıl dolmuş sayılır). */
const addYears = (d: string, n: number) => {
  const [y, m, day] = d.split("-").map(Number);
  return new Date(Date.UTC(y + n, m - 1, day)).toISOString().slice(0, 10);
};

export function vesting(startDate: string, today: string, birthYear: number | null) {
  const years = yearsBetween(startDate, today);
  const age = birthYear ? Number(today.slice(0, 4)) - birthYear : null;
  const retired = years >= 10 && age !== null && age >= RETIREMENT_AGE;
  let rate = ZERO;
  for (const v of VESTING) if (years >= v.years) rate = D(v.rate);
  if (retired) rate = D(1);
  const next = VESTING.find((v) => years < v.years);
  return {
    years,
    age,
    retired,
    rate,
    next: retired ? null : next ? { label: next.label, date: addYears(startDate, next.years), rate: D(next.rate) } : birthYear ? { label: `${RETIREMENT_AGE} yaş`, date: `${birthYear + RETIREMENT_AGE}-01-01`, rate: D(1) } : null,
    taxRate: D(retired ? EXIT_TAX.retired : years >= 10 ? EXIT_TAX.after10 : EXIT_TAX.before10),
  };
}

export function besView(db: DB, scope: Scope, today: string) {
  const ledger = loadLedger(db);
  const book = new DbPriceBook(db, goldSpread(db));
  const om = accountOwnersMap(db, today);
  const contracts = new Map(db.select().from(besContracts).all().map((c) => [c.accountId, c]));
  const rows: BesRow[] = [];
  for (const a of db.select().from(accounts).orderBy(asc(accounts.name)).all()) {
    const c = contracts.get(a.id);
    if (a.kind !== "BES" || !c || a.archived) continue;
    const weight = weightOf(scope, a.id, today, ledger.shares);
    if (weight.isZero()) continue;
    const txs = ledger.txs.filter((t) => t.accountId === a.id && t.date <= today);
    const pos = [...replayLedger(txs).positions.values()];
    const part = (p: "K" | "D") => {
      const tk = besTicker(a.id, p);
      const ps = pos.filter((x) => x.ticker === tk);
      const units = sum(ps.map((x) => x.qty));
      const nav = book.priceOn(tk, today);
      return { value: units.times(nav?.price ?? 1), paid: sum(ps.map((x) => x.cost)), navDate: nav?.date ?? null };
    };
    const k = part("K");
    const d = part("D");
    const v = vesting(c.startDate, today, c.birthYear);
    const stateVested = d.value.times(v.rate);
    const ownGain = k.value.minus(k.paid);
    const total = k.value.plus(d.value);
    const totalGain = total.minus(k.paid);
    const taxBase = Decimal.max(0, ownGain).plus(Decimal.max(0, d.value.minus(d.paid)).times(v.rate));
    const exitNet = k.value.plus(stateVested).minus(taxBase.times(v.taxRate));
    const cash = ledger.cash.filter((m) => m.accountId === a.id && m.date <= today);
    const notes = new Map(db.select().from(cashMovements).where(eq(cashMovements.accountId, a.id)).all().map((m) => [m.id, m.note]));
    const history = [
      ...cash.map((m) => ({ date: m.date, what: m.type === "DEPOSIT" ? "Katkı payı" : (notes.get(Number(m.id)) ?? "Devlet katkısı"), amount: D(m.amount) })),
      ...txs.filter((t) => t.type === "OPEN").map((t) => ({ date: t.date, what: t.ticker.endsWith(":K") ? "Açılış birikimi" : "Açılış devlet katkısı", amount: D(t.qty) })),
    ]
      .sort((x, y) => (x.date < y.date ? 1 : -1))
      .slice(0, 8);
    const lastValued = [k.navDate, d.navDate].filter(Boolean).sort().pop() ?? null;
    const own = cash.filter((m) => m.type === "DEPOSIT");
    rows.push({
      accountId: a.id,
      name: a.name,
      institution: a.institution,
      contractNo: c.contractNo,
      owners: (om.get(a.id) ?? []).map((o) => ({ id: o.id, short: o.short, color: o.color })),
      weight,
      startDate: c.startDate,
      years: v.years,
      age: v.age,
      retired: v.retired,
      vestRate: v.rate,
      nextVest: v.next,
      monthlyAmount: c.monthlyAmount ? D(c.monthlyAmount) : null,
      ownValue: k.value,
      ownPaid: k.paid,
      stateValue: d.value,
      statePaid: d.paid,
      stateVested,
      total,
      ownGain,
      ownGainPct: k.paid.isZero() ? null : ownGain.div(k.paid),
      totalGain,
      totalGainPct: k.paid.isZero() ? null : totalGain.div(k.paid),
      exitTaxRate: v.taxRate,
      exitNet,
      lastValued,
      openedAt: a.openedAt,
      lastContribution: own.map((m) => m.date).sort().pop() ?? null,
      paidThisYear: sum(own.filter((m) => m.date.slice(0, 4) === today.slice(0, 4)).map((m) => D(m.amount))),
      history,
    });
  }
  const w = (pick: (r: BesRow) => Decimal) => sum(rows.map((r) => pick(r).times(r.weight)));
  const ownPaid = w((r) => r.ownPaid);
  const total = w((r) => r.total);
  return {
    rows,
    stateRate: D(stateRateOn(today)),
    totals: {
      total,
      ownValue: w((r) => r.ownValue),
      ownPaid,
      stateValue: w((r) => r.stateValue),
      stateVested: w((r) => r.stateVested),
      exitNet: w((r) => r.exitNet),
      totalGain: total.minus(ownPaid),
      totalGainPct: ownPaid.isZero() ? null : total.minus(ownPaid).div(ownPaid),
      monthly: w((r) => r.monthlyAmount ?? ZERO),
    },
  };
}
