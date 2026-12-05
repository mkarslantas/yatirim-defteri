import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { stateRateOn } from "@/config/bes";
import { addBesContribution, addBesState, besGrowth, besTicker, besView, createBesContract, setBesValue, vesting } from "@/lib/bes";
import { openDb, type DB } from "@/lib/db/client";
import * as s from "@/lib/db/schema";
import { classOf } from "@/lib/engine";
import { addOwner } from "@/lib/family-write";
import { isAgesaReceipt, maskMatches, parseAgesa, parseAgesaReceipt } from "@/lib/import/agesa";
import { importBesReceipt, importBesStatement, matchOwner, ownerFromFolder } from "@/lib/import/bes-import";
import { LedgerError } from "@/lib/ledger-write";
import { runSeed } from "@/lib/seed/run";
import { scopeSeries } from "@/lib/snapshots";

const opened: DB[] = [];
afterEach(() => {
  while (opened.length) opened.pop()!.$client.close();
});
function fresh() {
  const db = openDb(path.join(mkdtempSync(path.join(os.tmpdir(), "ydf-")), "p.db"));
  opened.push(db);
  runSeed(db, path.join(__dirname, "..", "seed"));
  return db;
}
const family = { kind: "family" as const };
const view = (db: DB, day = "2026-12-04") => besView(db, family, day);

describe("BES kuralları", () => {
  it("devlet katkısı 2026'dan önce %30, sonra %20", () => {
    expect(stateRateOn("2025-12-31")).toBe("0.30");
    expect(stateRateOn("2026-01-01")).toBe("0.20");
  });
  it("hak ediş basamakları ve 56 yaş", () => {
    expect(vesting("2024-03-01", "2026-12-04", 1980).rate.toString()).toBe("0");
    expect(vesting("2023-12-04", "2026-12-04", 1980).rate.toString()).toBe("0.15");
    expect(vesting("2019-01-01", "2026-12-04", 1980).rate.toString()).toBe("0.35");
    expect(vesting("2014-01-01", "2026-12-04", 1980).rate.toString()).toBe("0.6");
    expect(vesting("2014-01-01", "2026-12-04", 1968).rate.toString()).toBe("1");
    expect(vesting("2014-01-01", "2026-12-04", null).retired).toBe(false);
    // 29 Şubat girişte 3. yıl 1 Mart'ta dolar
    expect(vesting("2024-02-29", "2026-12-05", null).next?.date).toBe("2027-03-01");
    expect(vesting("2024-02-29", "2027-02-28", null).rate.toString()).toBe("0");
    expect(vesting("2024-02-29", "2027-03-01", null).rate.toString()).toBe("0.15");
  });
  it("BES birimleri ayrı varlık sınıfı", () => {
    expect(classOf("BES:X-1:K")).toBe("bes");
  });
});

describe("BES sözleşmesi", () => {
  it("var olan birikim açılış sayılır; ödenen toplam maliyet olur", () => {
    const db = fresh();
    const id = createBesContract(db, { ownerId: "es", startDate: "2019-05-10", asOf: "2026-09-01", ownValue: "150.000", ownPaid: "100.000", stateValue: "40.000", statePaid: "30.000", monthlyAmount: "2.000" });
    const [r] = view(db).rows;
    expect(r.accountId).toBe(id);
    expect(r.ownValue.toFixed(2)).toBe("150000.00");
    expect(r.ownGain.toFixed(2)).toBe("50000.00");
    expect(r.totalGain.toFixed(2)).toBe("90000.00"); // 190.000 − 100.000
    expect(r.vestRate.toString()).toBe("0.35"); // 7 yıl
    expect(r.stateVested.toFixed(2)).toBe("14000.00");
    // Açılış kâr değildir: kapsam serisinde ilk gün akışsız açılış eklenen olarak görünür.
    const series = scopeSeries(db, { kind: "owner", ownerId: "es" }, "TRY", new Set([id]));
    expect(series[0].opening.toFixed(0)).toBe("190000");
  });

  it("tek dokunuşla katkı: aylık tutar + tahmini %20 devlet katkısı; nakit sıfır kalır", () => {
    const db = fresh();
    const id = createBesContract(db, { ownerId: "mustafa", startDate: "2020-01-01", asOf: "2026-09-01", ownValue: "10.000", monthlyAmount: "2.500" });
    const r = addBesContribution(db, { accountId: id, date: "2026-10-01" });
    expect(r).toEqual({ amount: "2500", state: "500" });
    const [v] = view(db).rows;
    expect(v.ownPaid.toFixed(2)).toBe("12500.00");
    expect(v.statePaid.toFixed(2)).toBe("500.00");
    expect(v.paidThisYear.toFixed(2)).toBe("2500.00");
    const snap = db.select().from(s.accountSnapshots).all().filter((x) => x.accountId === id).pop()!;
    expect(Math.abs(Number(snap.cashNative))).toBeLessThan(1e-6);
    expect(Number(snap.valueNative)).toBeCloseTo(13000, 4);
    // Kendi katkı dış akış, devlet katkısı değil (getiri sayılır)
    const flows = db.select().from(s.accountSnapshots).all().filter((x) => x.accountId === id).reduce((t, x) => t + Number(x.netExternalFlowNative), 0);
    expect(flows).toBeCloseTo(2500, 6);
  });

  it("birikim girişi birim değerini ayarlar; sonraki katkı yeni değerden birim alır", () => {
    const db = fresh();
    const id = createBesContract(db, { ownerId: "es", startDate: "2020-01-01", asOf: "2026-09-01", ownValue: "10.000", ownPaid: "8.000", stateValue: "2.000" });
    setBesValue(db, { accountId: id, date: "2026-10-15", ownValue: "11.000", stateValue: "2.200" });
    let [v] = view(db).rows;
    expect(v.ownValue.toFixed(2)).toBe("11000.00");
    expect(v.stateValue.toFixed(2)).toBe("2200.00");
    expect(v.lastValued).toBe("2026-10-15");
    addBesContribution(db, { accountId: id, date: "2026-11-01", amount: "1.100", withState: false });
    [v] = view(db).rows;
    expect(v.ownValue.toFixed(2)).toBe("12100.00");
    const units = db.select().from(s.transactions).all().filter((t) => t.ticker === besTicker(id, "K") && t.type === "BUY");
    expect(Number(units[0].qty)).toBeCloseTo(1000, 6); // birim değeri 1,1
  });

  it("devlet katkısı birimi yokken girilen değer, yatmış devlet katkısı sayılır", () => {
    const db = fresh();
    const id = createBesContract(db, { ownerId: "es", startDate: "2020-01-01", asOf: "2026-09-01", ownValue: "5.000" });
    setBesValue(db, { accountId: id, date: "2026-10-01", ownValue: "5.000", stateValue: "900" });
    addBesState(db, { accountId: id, date: "2026-11-01", amount: "100" });
    const [v] = view(db).rows;
    expect(v.statePaid.toFixed(2)).toBe("1000.00");
    expect(v.stateValue.toFixed(2)).toBe("1000.00");
  });

  it("bir kişinin birden fazla sözleşmesi ayrı hesaplar; ad numaralanır", () => {
    const db = fresh();
    createBesContract(db, { ownerId: "es", startDate: "2020-01-01", asOf: "2026-09-01", ownValue: "1.000" });
    createBesContract(db, { ownerId: "es", startDate: "2022-01-01", asOf: "2026-09-01", ownValue: "2.000" });
    const names = view(db).rows.map((r) => r.name);
    expect(names).toHaveLength(2);
    expect(names.some((n) => n.endsWith("BES 2"))).toBe(true);
  });

  it("hatalı girişler reddedilir", () => {
    const db = fresh();
    expect(() => createBesContract(db, { ownerId: "es", startDate: "2027-01-01", asOf: "2026-09-01" })).toThrow(LedgerError);
    const id = createBesContract(db, { ownerId: "es", startDate: "2020-01-01", asOf: "2026-09-01" });
    expect(() => addBesContribution(db, { accountId: id, date: "2026-10-01" })).toThrow(/tutar/);
    expect(() => setBesValue(db, { accountId: id, date: "2026-10-01", ownValue: "100" })).toThrow(/katkı/);
  });
});

// Uydurma döküm (gerçek PDF'in satır yapısıyla, kişisel bilgi yok)
const statement = (to: string, rows: string[][], own: string, state: string, paidOwn: string, paidState: string): string[][] => [
  ["Sayın, AYŞE ÖRNEK YILMAZ", "Sözleşme No:", "123456"],
  ["Başlangıç Tarihi", ": 01/03/2024", "Bitiş Tarihi", `: ${to}`],
  ["Toplam Ödenen Katkı Payı", `: ${paidOwn} (TL)`, "Ekstre Dönemi Toplam Ödenen", `: ${paidOwn} (TL)`],
  ["Emeklilik Sistemine Giriş Tarih", ": 01/03/2024", "Aktarımla Gelen Devlet Katkısı Tutarı", ": 0,00 (TL)"],
  ["Sözleşmenin BES'e giriş Tarihi", ": 01/03/2024", "Toplam Ödenen DK Tutarı", `: ${paidState} (TL)`],
  ["İşlem Tar.", "Valör Tar.", "Tutar (TL)", "Bakiye (TL)", "Açıklama"],
  ...rows,
  ["Fon Adı", "Fon Oranı", "Pay Adedi", "Fiyat (TL)", "Tutar (TL)", "Oranı"],
  ["AE1 BİRİNCİ PARA PİYASASI EYF", "%100.0", "1000.000000", "1.000000", own, "%90"],
  ["Toplam: " + own],
  ["Fon Adı", "Fon Oranı", "Pay Adedi", "Fiyat (TL)", "Tutar (TL)", "Oranı"],
  ["AEI KATKI EMEKLİLİK YAT.FONU", "%100.0", "1000.000000", "1.000000", state, "%10"],
  ["Toplam: " + state],
  [`Fon Birim Fiyatı ${to} tarihi itibariyle değerlendirilmiştir.`],
];

describe("AgeSA dökümü", () => {
  const rows1 = [
    ["02/03/2024", "1.000,00", "1.000,00", "TAHSİLAT"],
    ["04/03/2024", "05/03/2024", "-1.000,00", "0,00", "AE1 BİRİNC FON ALIŞI"],
    ["29/03/2024", "300,00", "300,00", "DKP TAHSİLAT"],
    ["06/04/2024", "1,92", "1,92", "AE1 BİRİNC Birikimden İndirilen YGK"],
    ["02/04/2024", "1.000,00", "1.000,00", "TAHSİLAT"],
  ];
  it("özet, tahsilatlar ve birikim okunur; kişisel bilgi alınmaz", () => {
    const st = parseAgesa(statement("01/11/2026", rows1, "2.500,00", "320,50", "2.000,00", "300,00"));
    expect(st).toMatchObject({ contractNo: "123456", startDate: "2024-03-01", to: "2026-11-01", paidOwn: "2000", paidState: "300", ownValue: "2500", stateValue: "320.5", warnings: [] });
    expect(st.contributions).toEqual([
      { date: "2024-03-02", part: "K", amount: "1000" },
      { date: "2024-03-29", part: "D", amount: "300" },
      { date: "2024-04-02", part: "K", amount: "1000" },
    ]);
    expect(JSON.stringify(st)).not.toMatch(/TC Kimlik|Müşteri/);
  });

  it("ilk döküm açılış olur; sonraki döküm yalnız yeni katkıları ekler, elle girileni ve tahmini DK'yı düzeltir", () => {
    const db = fresh();
    const ayse = addOwner(db, { name: "Ayşe" });
    expect(matchOwner(db, "AYŞE ÖRNEK YILMAZ")).toBe(ayse);
    // Klasör adı kısa ad ya da adın ilk kelimesi (Türkçe harf ve büyük/küçük fark etmez)
    const cocuk = addOwner(db, { name: "Yağmur Örnek", short: "Yağmur" });
    expect(ownerFromFolder(db, "Yağmur")).toBe(cocuk);
    expect(ownerFromFolder(db, "YAĞMUR")).toBe(cocuk);
    expect(ownerFromFolder(db, "Yag")).toBe(null);
    const r1 = importBesStatement(db, parseAgesa(statement("01/11/2026", rows1, "2.500,00", "320,50", "2.000,00", "300,00")), ayse);
    expect(r1.action).toBe("created");
    expect(besView(db, family, "2026-11-01").rows[0].name).toBe("Ayşe · AgeSA 123456");
    // Aynı döküm tekrar: atlanır
    expect(importBesStatement(db, parseAgesa(statement("01/11/2026", rows1, "2.500,00", "320,50", "2.000,00", "300,00")), ayse).action).toBe("skipped");
    // Tek dokunuşla girilen katkı (+ tahmini DK)
    addBesContribution(db, { accountId: r1.accountId!, date: "2026-11-15", amount: "1.000" });
    const rows2 = [...rows1, ["16/11/2026", "1.000,00", "1.000,00", "TAHSİLAT"], ["28/11/2026", "180,00", "180,00", "DKP TAHSİLAT"]];
    const r2 = importBesStatement(db, parseAgesa(statement("01/12/2026", rows2, "3.600,00", "505,00", "3.000,00", "480,00")), ayse);
    expect(r2).toMatchObject({ action: "updated", matched: 1, added: { K: 0, D: 1 }, removedEstimates: 1 });
    const [v] = besView(db, family, "2026-12-01").rows;
    expect(v.ownPaid.toFixed(2)).toBe("3000.00");
    expect(v.statePaid.toFixed(2)).toBe("480.00");
    expect(v.ownValue.toFixed(2)).toBe("3600.00");
    expect(v.stateValue.toFixed(2)).toBe("505.00");
    expect(v.vestRate.toString()).toBe("0");
  });
});

describe("AgeSA tahsilat makbuzu", () => {
  const receipt = (no: string, date: string, amount: string, holder: string, masked = "E 12***34"): string[][] => [
    ["BİREYSEL EMEKLİLİK TAHSİLAT MAKBUZU"],
    ["Sayın ÖDEYEN KİŞİ"],
    ["TAHSİLAT TARİHİ:", date],
    ["MAKBUZ NO:", no],
    ["Ödenen Katkı Payı Tutarı :", `${amount} TL`],
    ["Tahsil Edilen Toplam Tutar:", `${amount} TL`],
    [`Yukarıda yazılı yalnız bin Türk Lirası sıfır Kr, ${holder} adına tanzim edilmiş ${masked} numaralı sözleşmenin`],
    ["30/11/2026 vadesine istinaden, BANKA HESABI şeklinde tahsil edilmiştir."],
  ];

  it("ödeyen değil sözleşme sahibi okunur; yıldızlı numara eşleşir", () => {
    const lines = receipt("777", "01/12/2026", "1.552,00", "AYŞE YILMAZ");
    expect(isAgesaReceipt(lines)).toBe(true);
    expect(parseAgesaReceipt(lines)).toEqual({ receiptNo: "777", date: "2026-12-01", amount: "1552", holder: "AYŞE YILMAZ", maskedContract: "E 12***34" });
    expect(maskMatches("E 12***34", "1250034")).toBe(true);
    expect(maskMatches("E 12***34", "405081")).toBe(false);
  });

  it("katkı tahmini DK ile eklenir; aynı makbuz ve dökümün kapsadığı tarih atlanır; döküm makbuzu tekrar saymaz", () => {
    const db = fresh();
    const ayse = addOwner(db, { name: "Ayşe" });
    const rows = [["02/03/2024", "1.000,00", "1.000,00", "TAHSİLAT"]];
    const { accountId } = importBesStatement(db, parseAgesa(statement("01/11/2026", rows, "1.200,00", "0,00", "1.000,00", "0,00")), ayse);
    expect(importBesReceipt(db, parseAgesaReceipt(receipt("5", "15/10/2026", "500,00", "AYŞE YILMAZ")), ayse).action).toBe("skipped");
    const r = importBesReceipt(db, parseAgesaReceipt(receipt("6", "01/12/2026", "500,00", "AYŞE YILMAZ")), ayse);
    expect(r).toMatchObject({ action: "added", accountId, state: "100" });
    expect(importBesReceipt(db, parseAgesaReceipt(receipt("6", "01/12/2026", "500,00", "AYŞE YILMAZ")), ayse).action).toBe("skipped");
    // Sonraki döküm aynı katkıyı ve gerçek DK'yı getirir
    const rows2 = [...rows, ["02/12/2026", "500,00", "500,00", "TAHSİLAT"], ["20/12/2026", "100,00", "100,00", "DKP TAHSİLAT"]];
    const r2 = importBesStatement(db, parseAgesa(statement("31/12/2026", rows2, "1.750,00", "101,00", "1.500,00", "100,00")), ayse);
    expect(r2).toMatchObject({ matched: 1, added: { K: 0, D: 1 }, removedEstimates: 1 });
    const [v] = besView(db, family, "2026-12-31").rows;
    expect(v.ownPaid.toFixed(2)).toBe("1500.00");
    expect(v.statePaid.toFixed(2)).toBe("100.00");
  });

  it("birden çok sözleşme varsa seçemediği makbuzu eklemez", () => {
    const db = fresh();
    createBesContract(db, { ownerId: "es", startDate: "2020-01-01", asOf: "2026-09-01", ownValue: "1.000" });
    createBesContract(db, { ownerId: "es", startDate: "2021-01-01", asOf: "2026-09-01", ownValue: "1.000" });
    expect(importBesReceipt(db, parseAgesaReceipt(receipt("9", "01/12/2026", "500,00", "X")), "es").action).toBe("failed");
  });
});

describe("BES geçmişi (dökümden)", () => {
  it("büyüme katsayısı: döküm günü birikimi tutar", () => {
    const flows = [
      { x: 0, a: 1000 },
      { x: 0.5, a: 1000 },
      { x: 1, a: 1000 },
    ];
    const g = besGrowth(flows, 4000);
    const value = flows.reduce((t, f) => t + f.a * Math.pow(g, 1 - f.x), 0);
    expect(value).toBeCloseTo(4000, 4);
    expect(g).toBeGreaterThan(1);
    // Kayıp varsa g < 1
    expect(besGrowth(flows, 2500)).toBeLessThan(1);
  });
});
