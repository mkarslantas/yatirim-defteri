import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { openDb, type DB } from "@/lib/db/client";
import { resetLedger } from "@/lib/db/reset";
import * as s from "@/lib/db/schema";
import { createAccount } from "@/lib/family-write";
import { parseMidas, trNum } from "@/lib/import/midas";
import { importMidas } from "@/lib/import/midas-import";
import { runSeed } from "@/lib/seed/run";

const opened: DB[] = [];
afterEach(() => {
  while (opened.length) opened.pop()!.$client.close();
});
const fresh = () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "ydf-"));
  const db = openDb(path.join(dir, "p.db"));
  opened.push(db);
  runSeed(db, path.join(__dirname, "..", "seed"));
  resetLedger(db, dir, "t");
  return db;
};

// pdfLines çıktısı biçiminde, uydurma iki aylık ekstre
const july = [
  ["01/07/23 - 31/07/23 HESAP EKSTRESİ"],
  ["Nakit Bakiye", ": 0.01 USD"],
  ["PORTFÖY ÖZETİ (31/07/23)"],
  ["Sermaye Piyasası Aracı", "Adet", "Hisse Başı Ortalama Maliyet", "Kar / Zarar*", "Toplam Değeri (YP)"],
  ["NVDA - NVIDIA", "6,913796768", "470,40 USD", "-21,50 USD", "3230,75 USD"],
  ["YATIRIM İŞLEMLERİ (01/07/23 - 31/07/23)"],
  ["19/07/23 20:45:11", "Piyasa Emri", "NVDA", "Alış", "Gerçekleşti", "USD", "-", "3252,25", "6,913796768", "470,40", "1,50", "3252,25"],
  ["19/07/23 20:50:00", "Limit Emri", "AMD", "Alış", "İptal", "USD", "5", "-", "0", "-", "-", "0,00"],
  ["HESAP İŞLEMLERİ (01/07/23 - 31/07/23)"],
  ["19/07/23 17:56:25", "19/07/23 17:56:30", "Para Yatırma", "Banka - TR000000000000000000000000", "Gerçekleşti", "3253,76 USD"],
  ["TEMETTÜ İŞLEMLERİ (01/07/23 - 31/07/23)"],
  ["Kayıt bulunmamaktadır."],
];
const august = [
  ["01/08/23 - 31/08/23 HESAP EKSTRESİ"],
  ["Nakit Bakiye", ": 4000.2 USD"],
  ["PORTFÖY ÖZETİ (31/08/23)"],
  ["YATIRIM İŞLEMLERİ (01/08/23 - 31/08/23)"],
  // İstanbul 00:30 → New York'ta önceki gün
  ["02/08/23 00:30:00", "Piyasa Emri", "NVDA", "Satış", "Gerçekleşti", "USD", "6,913796768", "-", "6,913796768", "578,57", "1,50", "4000,00"],
  ["HESAP İŞLEMLERİ (01/08/23 - 31/08/23)"],
  ["31/08/23 23:00:00", "31/08/23 23:00:00", "Diğer Gelir", "Nema Geliri", "Gerçekleşti", "0,20 USD"],
  ["TEMETTÜ İŞLEMLERİ (01/08/23 - 31/08/23)"],
  ["Ödeme Tarihi", "Sermaye Piyasası Aracı", "Brüt Temettü Tutarı", "Stopaj*", "Net Temettü Tutarı"],
  ["03/08/23", "NVDA - NVIDIA", "0,28 USD", "0,05 USD", "0,23 USD"],
];

describe("Midas ekstresi içe aktarma", () => {
  it("sayılar Türkçe biçimden okunur", () => {
    expect(trNum("10.765,88 USD")).toBe("10765.88");
    expect(trNum("3.55")).toBe("3.55");
  });

  it("ekstre ayrıştırılır: yalnız gerçekleşen emirler, NY günü, tutardan fiyat", () => {
    const st = parseMidas("Temmuz.pdf", july);
    expect(st.from).toBe("2023-07-01");
    expect(st.cash).toBe("0.01");
    expect(st.positions).toEqual({ NVDA: "6.913796768" });
    expect(st.rows).toHaveLength(2);
    const a = parseMidas("Ağustos.pdf", august).rows.find((r) => r.kind === "TRADE")!;
    expect(a.date).toBe("2023-08-01");
  });

  it("Kasım 2026 yeni ekstre biçimi okunur ($ önekli tutarlar, PB sütunu yok, saniyesiz saat)", () => {
    const L = (s: string) => s.split("|");
    const st = parseMidas("Kasım 2026.pdf", [
      L("01/11/26 – 30/11/26"),
      L("Amerikan Borsaları hesap ekstresi"),
      L("Hesap açılış tarihi|Nakit bakiye|Toplam portföy değeri|İşlem hacmi"),
      L("02/03/2024|$12,34|$65.033,24|$13.943,61"),
      L("Portföy özeti (01/11/26 – 30/11/26)"),
      L("Sermaye piyasa aracı|Adet|Ortalama maliyet|Kâr / zarar*|Toplam değer"),
      L("MU|Micron Technology|1,867211|$798,73|−$202,16|$1.289,23"),
      L("Toplam portföy değeri|$65.033,24"),
      L("Yatırım işlemleri (01/11/26 – 30/11/26)"),
      L("Tarih|Tür|Sembol|Tip|Durum|Emir adedi|Emir tutarı|Gerç. adet|Ort. fiyat|Ücret|İşlem tutarı"),
      L("04/11/26 22:54|Piyasa emri|TSLA|Satış|Gerçekleşti|10|-|10|$389,45|$1,50|$3.894,50"),
      L("04/11/26 22:58|Piyasa emri|MU|Alış|Gerçekleşti|-|$1.491,39|1,867211|$798,73|$1,50|$1.491,39"),
      L("Hesap işlemleri (01/11/26 – 30/11/26)"),
      L("23/11/26 18:16|23/11/26 18:16|Döviz alış|50,93 USD/TRY kurundan 6.165,12 dolar alış|Gerçekleşti|$6.165,12"),
      L("Temettü işlemleri (01/11/26 – 30/11/26)"),
      L("Kayıt bulunmamaktadır."),
    ]);
    expect([st.from, st.to, st.cash]).toEqual(["2026-11-01", "2026-11-30", "12.34"]);
    expect(st.positions).toEqual({ MU: "1.867211" });
    const [sell, buy, dep] = st.rows;
    expect(sell).toMatchObject({ kind: "TRADE", date: "2026-11-04", ticker: "TSLA", side: "SELL", qty: "10", amount: "3894.5", fee: "1.5" });
    expect(buy).toMatchObject({ kind: "TRADE", ticker: "MU", side: "BUY", qty: "1.867211", amount: "1491.39" });
    expect(dep).toMatchObject({ kind: "CASH", type: "DEPOSIT", amount: "6165.12" });
    expect(trNum("−$202,16")).toBe("-202.16");
  });

  it("ekler, ay sonu nakdi tutturur, bölünmeyi uygular, tekrarda atlar", () => {
    const db = fresh();
    const acc = createAccount(db, { name: "Ortak · Midas", kind: "BROKER_US", owners: ["mustafa", "es"], openedAt: "2023-07-01" });
    const sts = [parseMidas("a", july), parseMidas("b", august)];
    const rep = importMidas(db, acc, sts, { NVDA: [{ date: "2024-06-10", ratio: "10" }] });
    expect(rep.trades).toBe(2);
    expect(rep.dividends).toBe(1);
    expect(rep.mismatches).toEqual([]);
    // Ağustos: 0,01 + 4000 − 1,5 + 0,23 + 0,20 = 3998,94; ekstre 4000,20 → son ayda fark düzeltilir
    expect(rep.adjustments).toEqual([{ date: "2023-08-31", amount: "1.26" }]);
    const buy = db.select().from(s.transactions).where(eq(s.transactions.type, "BUY")).get()!;
    expect(buy.qty).toBe("69.13796768");
    expect(Number(buy.qty) * Number(buy.price)).toBeCloseTo(3252.25, 6);
    const again = importMidas(db, acc, sts, { NVDA: [{ date: "2024-06-10", ratio: "10" }] });
    expect(again.trades + again.cash + again.dividends + again.adjustments.length).toBe(0);
    expect(db.select().from(s.transactions).all()).toHaveLength(2);
  });

  it("elle girilmiş işlem ekstre gelince tekrar eklenmez, ekstreye göre düzeltilir", async () => {
    const db = fresh();
    const { addTransaction } = await import("@/lib/ledger-write");
    const acc = createAccount(db, { name: "Ortak · Midas", kind: "BROKER_US", owners: ["mustafa"], openedAt: "2023-07-01" });
    addTransaction(db, { accountId: acc, date: "2023-07-19", ticker: "NVDA", type: "BUY", qty: "6,913796768", price: "470,40", fee: "1.5", coverShortfall: true });
    const rep = importMidas(db, acc, [parseMidas("a", july)]);
    expect(rep.adopted).toBe(1);
    expect(rep.trades).toBe(0);
    const rows = db.select().from(s.transactions).all();
    expect(rows).toHaveLength(1);
    expect(Number(rows[0].qty) * Number(rows[0].price)).toBeCloseTo(3252.25, 6);
  });

  it("defter başlangıcı en eski hesabın açılışına çekilir (grafik ilk işlemden başlar)", async () => {
    const db = fresh();
    const { ledgerStart } = await import("@/lib/snapshots");
    expect(ledgerStart(db)).toBe("2026-08-29");
    createAccount(db, { name: "Mustafa · Midas", kind: "BROKER_US", owners: ["mustafa"], openedAt: "2023-07-01" });
    expect(ledgerStart(db)).toBe("2023-07-01");
  });
});
