import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDb, type DB } from "@/lib/db/client";
import * as s from "@/lib/db/schema";
import { loadState, midasAutoRun, ownerForFolder, ownerOf, type AutoOptions } from "@/lib/import/midas-auto";
import type { MidasRunOptions, MidasRunResult } from "@/lib/import/midas-run";

const opened: DB[] = [];
afterEach(() => {
  while (opened.length) opened.pop()!.$client.close();
});

const OWNERS = [
  { id: "mustafa", name: "Mustafa Kemal Arslantaş" },
  { id: "es", name: "Reyhan Arslantaş" },
  { id: "aydogan-arslantas", name: "Aydoğan Arslantaş" },
];

/** pdfLines biçiminde Midas ekstresi (yalnız başlık; sahibi ve dönemi) */
const statement = (who: string, from: string, to: string, newFormat = true): string[][] =>
  newFormat
    ? [
        ["Midas Menkul Değerler A.Ş."],
        ["Altunizade Mah. İnci Çıkmazı Sk. No: 3 Üsküdar/İstanbul"],
        [`${from} – ${to}`],
        ["Amerikan Borsaları hesap ekstresi"],
        [`Müşteri adı soyadı: ${who}`],
        ["Adres: ÇAMLIK MAH. YAHYA KEMAL BEYATLI CAD."],
      ]
    : [
        ["Midas Menkul Değerler A.Ş."],
        [`${from} - ${to} HESAP EKSTRESİ`],
        ["Müşteri Adı Soyadı", `: ${who}`],
        ["Nakit Bakiye", ": 0 USD"],
      ];

function setup() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "ydf-midas-"));
  const db = openDb(path.join(dir, "p.db"));
  opened.push(db);
  for (const [i, o] of OWNERS.entries()) db.insert(s.owners).values({ ...o, short: o.name, color: "#000", sort: i + 1 }).run();
  const root = path.join(dir, "midas");
  const inbox = path.join(dir, "Downloads");
  mkdirSync(path.join(root, "Mustafa"), { recursive: true });
  mkdirSync(path.join(root, "Reyhan"), { recursive: true });
  mkdirSync(inbox);
  // Sahte "PDF"ler: içerik = dosyanın kimliği; read() bunu ekstre satırlarına çevirir
  const docs = new Map<string, string[][]>();
  const put = (file: string, lines: string[][] | null) => {
    const id = `doc-${docs.size}-${Math.random()}`;
    writeFileSync(file, id);
    if (lines) docs.set(id, lines);
  };
  const read = async (file: string) => {
    const id = readFileSync(file, "utf8");
    const l = docs.get(id);
    if (!l) throw new Error("PDF değil");
    return l;
  };
  const calls: { files: string[]; opts: MidasRunOptions }[] = [];
  const importer = async (_db: DB, files: string[], opts: MidasRunOptions): Promise<MidasRunResult> => {
    calls.push({ files, opts });
    return {
      account: opts.people![0] === "es" ? "Reyhan · Midas" : "Mustafa · Midas",
      created: false,
      gaps: [],
      report: { statements: files.length, from: "", to: "", trades: 2, cash: 1, dividends: 0, adjustments: [], duplicates: 5, adopted: 0, adoptedCash: 0, coversRemoved: 0, mismatches: [], cashDiff: null, positionDiffs: [], skipped: [], splitsApplied: [], endCash: "0", endPositions: {} },
    };
  };
  const opts: AutoOptions = { root, inbox: [inbox], statePath: path.join(dir, "data", "midas-otomatik.json"), read, importer };
  const notes = () => db.select().from(s.notifications).all();
  return { db, root, inbox, put, calls, opts, notes };
}

describe("ekstre sahibi", () => {
  it("müşteri adından kişiyi bulur (eski ve yeni biçim)", () => {
    expect(ownerOf(statement("MUSTAFA KEMAL ARSLANTAŞ", "01/11/26", "30/11/26"), OWNERS)?.id).toBe("mustafa");
    expect(ownerOf(statement("REYHAN ARSLANTAŞ", "01/10/25", "31/10/25", false), OWNERS)?.id).toBe("es");
    expect(ownerOf(statement("AHMET YILMAZ", "01/11/26", "30/11/26"), OWNERS)).toBeUndefined();
  });
  it("adresteki sokak adı kişi sanılmaz", () => {
    expect(ownerOf(statement("REYHAN ARSLANTAŞ", "01/11/26", "30/11/26"), [...OWNERS, { id: "k", name: "Kemal" }])?.id).toBe("es");
  });
  it("klasör adı kişinin ilk adı", () => {
    expect(ownerForFolder("Mustafa", OWNERS)?.id).toBe("mustafa");
    expect(ownerForFolder("reyhan", OWNERS)?.id).toBe("es");
    expect(ownerForFolder("Aydoğan", OWNERS)?.id).toBe("aydogan-arslantas");
    expect(ownerForFolder("Diğer", OWNERS)).toBeUndefined();
  });
});

describe("otomatik içe aktarma", () => {
  it("ilk çalıştırmada mevcut ekstreleri işlenmiş sayar, aktarmaz", async () => {
    const t = setup();
    t.put(path.join(t.root, "Mustafa", "Ekim 2026.pdf"), statement("MUSTAFA KEMAL ARSLANTAŞ", "01/10/26", "31/10/26"));
    const r = await midasAutoRun(t.db, t.opts);
    expect(r.baseline).toBe(true);
    expect(t.calls).toHaveLength(0);
    expect(loadState(t.opts.statePath)!.imported.Mustafa).toHaveLength(1);
  });

  it("İndirilenler'e düşen ekstreyi kişinin klasörüne taşır ve bir kez aktarır", async () => {
    const t = setup();
    await midasAutoRun(t.db, t.opts); // ilk çalıştırma
    t.put(path.join(t.inbox, "hesap_ekstresi_123.pdf"), statement("REYHAN ARSLANTAŞ", "01/11/26", "30/11/26"));
    t.put(path.join(t.inbox, "fatura.pdf"), [["Elektrik faturası"]]);
    t.put(path.join(t.inbox, "bozuk.pdf"), null);

    const r = await midasAutoRun(t.db, t.opts);
    expect(r.moved.map((m) => path.relative(t.root, m.to))).toEqual([path.join("Reyhan", "Kasım 2026.pdf")]);
    expect(existsSync(path.join(t.inbox, "hesap_ekstresi_123.pdf"))).toBe(false);
    expect(readdirSync(t.inbox).sort()).toEqual(["bozuk.pdf", "fatura.pdf"]);
    expect(t.calls).toHaveLength(1);
    expect(t.calls[0].opts.people).toEqual(["es"]);
    expect(t.notes().map((n) => n.title)).toEqual(["Reyhan · Midas: ekstre içe aktarıldı"]);

    // Tekrar çalıştırma: hiçbir şey yapılmaz
    const again = await midasAutoRun(t.db, t.opts);
    expect(again.moved).toHaveLength(0);
    expect(again.imported).toHaveLength(0);
    expect(t.calls).toHaveLength(1);
  });

  it("aynı ekstre yeniden indirilirse iki kez işlenmez", async () => {
    const t = setup();
    await midasAutoRun(t.db, t.opts);
    const lines = statement("MUSTAFA KEMAL ARSLANTAŞ", "01/11/26", "30/11/26");
    t.put(path.join(t.inbox, "a.pdf"), lines);
    await midasAutoRun(t.db, t.opts);
    expect(t.calls).toHaveLength(1);
    // Aynı içerik farklı adla
    const fs = await import("node:fs");
    fs.copyFileSync(path.join(t.root, "Mustafa", "Kasım 2026.pdf"), path.join(t.inbox, "a (1).pdf"));
    const r = await midasAutoRun(t.db, t.opts);
    expect(r.moved).toHaveLength(0);
    expect(t.calls).toHaveLength(1);
    expect(existsSync(path.join(t.inbox, "a (1).pdf"))).toBe(true); // dokunulmaz
  });

  it("klasöre elle konan ekstreyi de aktarır", async () => {
    const t = setup();
    await midasAutoRun(t.db, t.opts);
    t.put(path.join(t.root, "Mustafa", "Kasım 2026.pdf"), statement("MUSTAFA KEMAL ARSLANTAŞ", "01/11/26", "30/11/26"));
    await midasAutoRun(t.db, t.opts);
    expect(t.calls).toHaveLength(1);
    expect(t.calls[0].opts.people).toEqual(["mustafa"]);
  });

  it("aynı ayın yeni sürümü gelince eskisi eski/ altına alınır", async () => {
    const t = setup();
    t.put(path.join(t.root, "Mustafa", "Kasım 2026.pdf"), statement("MUSTAFA KEMAL ARSLANTAŞ", "01/11/26", "15/11/26"));
    await midasAutoRun(t.db, t.opts);
    t.put(path.join(t.inbox, "yeni.pdf"), statement("MUSTAFA KEMAL ARSLANTAŞ", "01/11/26", "30/11/26"));
    await midasAutoRun(t.db, t.opts);
    expect(readdirSync(path.join(t.root, "Mustafa", "eski"))).toHaveLength(1);
    expect(t.calls).toHaveLength(1);
    expect(t.calls[0].files.map((f) => path.basename(f))).toEqual(["Kasım 2026.pdf"]);
  });

  it("sahibi bilinmeyen ve kripto belgeleri bildirir, dokunmaz", async () => {
    const t = setup();
    await midasAutoRun(t.db, t.opts);
    t.put(path.join(t.inbox, "x.pdf"), statement("AHMET YILMAZ", "01/11/26", "30/11/26"));
    t.put(path.join(t.inbox, "k.pdf"), [["Midas Kripto Varlık Hizmetleri A.Ş."], ["Kripto hesap özeti"]]);
    const r = await midasAutoRun(t.db, t.opts);
    expect(r.moved).toHaveLength(0);
    expect(t.calls).toHaveLength(0);
    expect(t.notes().map((n) => n.title).sort()).toEqual(["Ekstrenin sahibi bulunamadı", "Midas Kripto ekstresi elle girilmeli"]);
    // İkinci çalıştırmada aynı uyarı yeniden yazılmaz
    await midasAutoRun(t.db, t.opts);
    expect(t.notes()).toHaveLength(2);
  });

  it("aktarma hata verirse bildirir ve günde bir kez yeniden dener", async () => {
    const t = setup();
    await midasAutoRun(t.db, t.opts);
    let fail = true;
    const importer = async (db: DB, files: string[], o: MidasRunOptions) => {
      if (fail) throw new Error("ağ yok");
      return t.opts.importer!(db, files, o);
    };
    t.put(path.join(t.root, "Mustafa", "Kasım 2026.pdf"), statement("MUSTAFA KEMAL ARSLANTAŞ", "01/11/26", "30/11/26"));
    const now = new Date("2026-12-06T08:00:00Z");
    const r = await midasAutoRun(t.db, { ...t.opts, importer, now });
    expect(r.problems[0]).toContain("ağ yok");
    fail = false;
    await midasAutoRun(t.db, { ...t.opts, importer, now: new Date("2026-12-06T09:00:00Z") });
    expect(t.calls).toHaveLength(0);
    await midasAutoRun(t.db, { ...t.opts, importer, now: new Date("2026-12-07T09:00:00Z") });
    expect(t.calls).toHaveLength(1);
  });

  it("deneme kipinde hiçbir şey değişmez", async () => {
    const t = setup();
    await midasAutoRun(t.db, t.opts);
    t.put(path.join(t.inbox, "a.pdf"), statement("MUSTAFA KEMAL ARSLANTAŞ", "01/11/26", "30/11/26"));
    const r = await midasAutoRun(t.db, { ...t.opts, dry: true });
    expect(r.moved).toHaveLength(1);
    expect(existsSync(path.join(t.inbox, "a.pdf"))).toBe(true);
    expect(t.calls).toHaveLength(0);
    await midasAutoRun(t.db, t.opts);
    expect(t.calls).toHaveLength(1);
  });
});
