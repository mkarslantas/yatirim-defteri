import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { FAMILY_TOTAL, addAlert, alertPrice, checkAlerts, listAlerts, parseLevel, quoteTickersFor, rearmAlert } from "@/lib/alerts";
import type { Quote } from "@/lib/data";
import { FixtureProvider } from "@/lib/data/fixture";
import { syncPrices } from "@/lib/data/sync";
import { openDb, type DB } from "@/lib/db/client";
import * as s from "@/lib/db/schema";
import { D, tradingDays } from "@/lib/engine";
import { alertJob } from "@/lib/jobs";
import { addCryptoTx } from "@/lib/crypto";
import { createAccount } from "@/lib/family-write";
import { deliverPending, listSubscriptions, saveSubscription, setPushGizli, setPushKinds, type Sender } from "@/lib/push";
import { runSeed } from "@/lib/seed/run";
import { rebuildSnapshots } from "@/lib/snapshots";

const opened: DB[] = [];
afterAll(() => opened.forEach((d) => d.$client.close()));

function bare() {
  const db = openDb(path.join(mkdtempSync(path.join(os.tmpdir(), "yda-")), "p.db"));
  opened.push(db);
  return db;
}

const q = (ticker: string, last: number, currency: string | null = "USD"): Quote => ({ ticker, last, prevClose: null, changePct: null, marketState: "REGULAR", time: null, currency, name: null });
const quotes = (...qs: Quote[]) => new Map(qs.map((x) => [x.ticker, x]));

describe("seviye girdisi", () => {
  it("TR ve nokta biçimi, yüzde", () => {
    expect(parseLevel("350", null)!.toString()).toBe("350");
    expect(parseLevel("4.250,5", null)!.toString()).toBe("4250.5");
    expect(parseLevel("4250.75", null)!.toString()).toBe("4250.75");
    expect(parseLevel("1.250", null)!.toString()).toBe("1250");
    expect(parseLevel("%-10", D(200))!.toString()).toBe("180");
    expect(parseLevel("+5 %", D(200))!.toString()).toBe("210");
    expect(parseLevel("%10", null)).toBeNull(); // fiyat yokken yüzde olmaz
    expect(parseLevel("abc", null)).toBeNull();
    expect(parseLevel("0", null)).toBeNull();
  });
});

describe("fiyat uyarıları", () => {
  it("yön otomatik seçilir; seviye geçilince bir kez tetiklenir ve bildirim yazılır", () => {
    const db = bare();
    const up = addAlert(db, { ticker: "nvda", level: D(200), current: D(180), note: "yarısını sat" });
    const down = addAlert(db, { ticker: "BTC-USD", level: D(80000), current: D(90000) });
    const rows = listAlerts(db);
    expect(rows.find((r) => r.id === up)!.direction).toBe("up");
    expect(rows.find((r) => r.id === up)!.ticker).toBe("NVDA");
    expect(rows.find((r) => r.id === down)!.direction).toBe("down");

    expect(checkAlerts(db, quotes(q("NVDA", 199.9), q("BTC-USD", 85000)))).toEqual([]);
    const f = checkAlerts(db, quotes(q("NVDA", 201.5), q("BTC-USD", 85000)));
    expect(f).toHaveLength(1);
    expect(f[0].title).toBe("NVDA 200,00 $ üstüne çıktı");
    expect(f[0].body).toContain("yarısını sat");
    expect(f[0].body).toContain("+%11,9");
    // Tetiklenen uyarı yeniden tetiklenmez
    expect(checkAlerts(db, quotes(q("NVDA", 210)))).toEqual([]);
    const n = db.select().from(s.notifications).all();
    expect(n.map((x) => x.kind)).toEqual(["fiyat"]);

    // Yeniden kur: fiyat seviyenin üstündeyse yön "inince" olur
    rearmAlert(db, up, D(210));
    const r = listAlerts(db).find((x) => x.id === up)!;
    expect(r.triggeredAt).toBeNull();
    expect(r.direction).toBe("down");
  });

  it("yön verilmez ve fiyat yoksa hata; TEFAS / BES kurulmaz", () => {
    const db = bare();
    expect(() => addAlert(db, { ticker: "NVDA", level: D(1) })).toThrow(/yönü/);
    expect(() => addAlert(db, { ticker: "TEFAS:AFT", level: D(1), direction: "up" })).toThrow();
    expect(() => addAlert(db, { ticker: "BES:x:K", level: D(1), direction: "up" })).toThrow();
  });

  it("gram ve çeyrek altın TL: ons × kur / 31,1035; BIST TL", () => {
    const db = bare();
    const m = quotes(q("GC=F", 4000), q("USDTRY=X", 42, "TRY"), q("THYAO.IS", 300, "TRY"));
    expect(quoteTickersFor(["XAU_CEYREK", "THYAO.IS", FAMILY_TOTAL])).toEqual(["GC=F", "THYAO.IS", "USDTRY=X"]);
    const g = alertPrice(db, "XAU_GRAM", m, 0)!;
    expect(g.ccy).toBe("TRY");
    expect(g.price.toFixed(2)).toBe("5401.32");
    expect(alertPrice(db, "XAU_CEYREK", m, 0)!.price.toFixed(2)).toBe(g.price.times("1.6067").toFixed(2));
    expect(alertPrice(db, "THYAO.IS", m)!.ccy).toBe("TRY");

    addAlert(db, { ticker: "XAU_GRAM", level: D(5400), direction: "up" });
    const f = checkAlerts(db, m);
    expect(f[0].title).toBe("Gram altın 5.400 ₺ üstüne çıktı");
  });

  it("aile toplamı hedefi son değer kaydından, 'hedef' bildirimi", async () => {
    const db = bare();
    runSeed(db, path.join(__dirname, "..", "seed"));
    const days = tradingDays("2026-08-28", "2026-12-02");
    const flat = (v: number) => days.map((d) => ({ date: d, open: v, high: v, low: v, close: v, adjClose: v, volume: 1 }));
    await syncPrices(db, new FixtureProvider({ "GC=F": flat(4000), "USDTRY=X": flat(40), "BTC-USD": flat(90000) }), { from: "2026-08-28", extra: ["BTC-USD"] });
    const a = createAccount(db, { name: "Kripto", kind: "CRYPTO", owner: "mustafa", openedAt: "2026-09-01" });
    await addCryptoTx(db, { accountId: a, date: "2026-09-10", coin: "BTC", type: "OPEN", qty: "0,5" }, null);
    rebuildSnapshots(db, { to: "2026-12-02" });
    const total = alertPrice(db, FAMILY_TOTAL, new Map())!;
    expect(total.ccy).toBe("TRY");
    expect(total.price.gt(0)).toBe(true);
    addAlert(db, { ticker: FAMILY_TOTAL, level: total.price.minus(1), current: total.price.minus(5) });
    const f = checkAlerts(db, new Map());
    expect(f).toHaveLength(1);
    expect(db.select().from(s.notifications).all().at(-1)!.kind).toBe("hedef");
  });

  it("alertJob: aktif uyarı yoksa sağlayıcıya gitmez", async () => {
    const db = bare();
    let calls = 0;
    const p = { name: "x", quotes: async () => (calls++, [q("NVDA", 300)]), history: async () => [] };
    expect(await alertJob(db, p)).toEqual([]);
    expect(calls).toBe(0);
    addAlert(db, { ticker: "NVDA", level: D(250), direction: "up" });
    expect(await alertJob(db, p)).toHaveLength(1);
    expect(calls).toBe(1);
  });
});

describe("telefona gönderim", () => {
  const sub = (n: number) => ({ endpoint: `https://push.example/${n}`, keys: { p256dh: "k", auth: "a" } });
  const note = (db: DB, kind: string, title: string) => db.insert(s.notifications).values({ kind, title, body: "b" }).run();

  it("ilk çalıştırmada eskileri göndermez; sonra yenileri seçili türlere göre gönderir; 410 aboneyi siler", async () => {
    const db = bare();
    note(db, "ozet", "eski");
    saveSubscription(db, sub(1), "iPhone");
    saveSubscription(db, sub(2), "Mac");
    const sent: string[] = [];
    const sender: Sender = async (s, payload) => {
      if (s.endpoint.endsWith("/2")) throw Object.assign(new Error("gone"), { statusCode: 410 });
      sent.push(JSON.parse(payload).title);
    };
    expect(await deliverPending(db, { sender })).toBe(0);
    expect(sent).toEqual([]);

    note(db, "fiyat", "NVDA 200 $ üstüne çıktı");
    note(db, "ozet", "Günlük özet");
    setPushKinds(db, ["fiyat", "kural"]);
    expect(await deliverPending(db, { sender })).toBe(1);
    expect(sent).toEqual(["NVDA 200 $ üstüne çıktı"]);
    expect(listSubscriptions(db).map((x) => x.label)).toEqual(["iPhone"]);
    // Aynı bildirim ikinci kez gitmez
    expect(await deliverPending(db, { sender })).toBe(0);
    expect(sent).toHaveLength(1);
  });

  it("rakamları gizli cihaza tutarlar **** olarak gider, diğerine olduğu gibi", async () => {
    const db = bare();
    await deliverPending(db);
    saveSubscription(db, sub(1), "iPhone");
    saveSubscription(db, sub(2), "Mac");
    setPushGizli(db, sub(1).endpoint, true);
    db.insert(s.notifications).values({ kind: "ozet", title: "Günlük özet", body: "+12.345 ₺ (%1,20) · toplam 1.234.567 ₺" }).run();
    const got = new Map<string, string>();
    await deliverPending(db, { sender: async (x, payload) => void got.set(x.endpoint, JSON.parse(payload).body) });
    expect(got.get(sub(1).endpoint)).toBe("**** ₺ (%1,20) · toplam **** ₺");
    expect(got.get(sub(2).endpoint)).toBe("+12.345 ₺ (%1,20) · toplam 1.234.567 ₺");
    setPushGizli(db, sub(1).endpoint, false);
    db.insert(s.notifications).values({ kind: "ozet", title: "Günlük özet", body: "toplam 5 ₺" }).run();
    await deliverPending(db, { sender: async (x, payload) => void got.set(x.endpoint, JSON.parse(payload).body) });
    expect(got.get(sub(1).endpoint)).toBe("toplam 5 ₺");
  });

  it("yedek hatası, Midas ekstresi ve aylık rapor bildirimleri de varsayılan olarak telefona gider", async () => {
    const db = bare();
    await deliverPending(db);
    saveSubscription(db, sub(1), "iPhone");
    note(db, "yedek", "Yedek alınamadı");
    note(db, "midas", "Midas: ekstre içe aktarıldı");
    note(db, "rapor", "Kasım raporu hazır");
    const got: { title: string; url: string }[] = [];
    expect(await deliverPending(db, { sender: async (_x, payload) => void got.push(JSON.parse(payload)) })).toBe(3);
    expect(got.map((g) => g.url)).toEqual(["/yedekler", "/bildirimler", "/rapor"]);
  });

  it("Mac bildirimi açıksa abone olmasa da Mac'e yazar", async () => {
    const db = bare();
    await deliverPending(db);
    db.insert(s.appSettings).values({ key: "mac_notify", value: "1" }).run();
    note(db, "kural", "Kural aşıldı: Tek hisse");
    const mac: string[] = [];
    expect(await deliverPending(db, { mac: async (t) => void mac.push(t) })).toBe(1);
    expect(mac).toEqual(["Kural aşıldı: Tek hisse"]);
  });
});
