import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DB } from "../db/client";
import { owners } from "../db/schema";
import { addNotification } from "../today";
import { parseMidas } from "./midas";
import { formatReport, ledgerDiffs, runMidasImport, type MidasRunOptions, type MidasRunResult } from "./midas-run";
import { pdfLines } from "./pdf-lines";

/**
 * Midas ekstrelerinin kendiliğinden içe aktarılması.
 *
 * 1. Gelen kutusu (varsayılan ~/Downloads): yeni bir PDF Midas hisse ekstresiyse, içindeki müşteri adından
 *    kişi bulunur ve dosya `midas/<Ad>/<Ay Yıl>.pdf` olarak taşınır. Midas olmayan PDF'lere dokunulmaz.
 * 2. Kişi klasörleri (`midas/Mustafa`, `midas/Reyhan`…): daha önce işlenmemiş bir PDF varsa klasörün
 *    tamamı o kişinin Midas hesabına aktarılır (elle `pnpm import:midas` ile aynı yol; zaten eklenmiş
 *    satırlar atlanır). Sonuç Bildirimler'e yazılır.
 *
 * İşlenen dosyalar içerik özetiyle (SHA-256) `data/midas-otomatik.json`'da tutulur: aynı ekstre iki kez
 * işlenmez, adı değişse de. İlk çalıştırmada klasörlerdeki mevcut ekstreler işlenmiş sayılır (zaten
 * elle aktarıldılar).
 */

export interface AutoOptions {
  /** Kişi klasörlerinin bulunduğu klasör (repo içindeki midas/) */
  root: string;
  /** Yeni ekstrelerin düştüğü klasörler (varsayılan ~/Downloads) */
  inbox?: string[];
  /** Durum dosyası */
  statePath: string;
  /** Hiçbir şey taşımaz, aktarmaz ve yazmaz; ne yapılacağını söyler. */
  dry?: boolean;
  now?: Date;
  log?: (line: string) => void;
  /** Testler için */
  read?: (file: string) => Promise<string[][]>;
  importer?: (db: DB, files: string[], opts: MidasRunOptions) => Promise<MidasRunResult>;
}

interface Seen {
  size: number;
  mtimeMs: number;
  hash: string;
}

export interface AutoState {
  version: 1;
  /** Dosya yolu → boyut/zaman/özet (aynı dosyayı her seferinde yeniden okumamak için) */
  seen: Record<string, Seen>;
  /** Kişi klasörü → aktarılmış ekstrelerin özetleri */
  imported: Record<string, string[]>;
  /** Midas ekstresi olmayan ya da okunamayan gelen kutusu dosyalarının özetleri (bir kez bakılır) */
  ignored: string[];
  /** Başarısız aktarma: klasör → { özetler, zaman } (aynı hata günde bir kez denenir) */
  failed: Record<string, { key: string; at: string }>;
}

export interface AutoResult {
  /** Gelen kutusundan kişi klasörüne taşınanlar */
  moved: { from: string; to: string; owner: string }[];
  /** Aktarılan klasörler */
  imported: { folder: string; owner: string; account: string; files: string[]; summary: string[] }[];
  /** Kullanıcının bakması gerekenler (bildirime de yazılır) */
  problems: string[];
  baseline: boolean;
}

export const MONTHS_TR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const up = (s: string) => s.toLocaleUpperCase("tr-TR").replace(/\s+/g, " ").trim();
const firstName = (name: string) => name.trim().split(/\s+/)[0];
const RETRY_MS = 24 * 3600_000;

export function defaultAutoOptions(cwd = process.cwd()): Pick<AutoOptions, "root" | "inbox" | "statePath"> {
  const inbox = (process.env.MIDAS_GELEN ?? path.join(os.homedir(), "Downloads"))
    .split(path.delimiter)
    .map((s) => s.trim())
    .filter(Boolean);
  return { root: path.join(cwd, "midas"), inbox, statePath: path.join(cwd, "data", "midas-otomatik.json") };
}

export function loadState(file: string): AutoState | null {
  if (!existsSync(file)) return null;
  const s = JSON.parse(readFileSync(file, "utf8")) as Partial<AutoState>;
  return { version: 1, seen: s.seen ?? {}, imported: s.imported ?? {}, ignored: s.ignored ?? [], failed: s.failed ?? {} };
}

type Owner = { id: string; name: string };

/** Ekstredeki müşteri adından kişi: kişinin tam adı metinde geçmeli (birden çok eşleşmede en uzun ad). */
export function ownerOf(lines: string[][], list: Owner[]): Owner | undefined {
  // Yalnız üst kısım (adres satırında sokak adı olarak başka isimler geçebilir, o yüzden ad tam eşleşmeli)
  const text = ` ${up(lines.slice(0, 40).map((c) => c.join(" ")).join(" ").replace(/[:;,]/g, " "))} `;
  const hits = list.filter((o) => text.includes(` ${up(o.name)} `));
  hits.sort((a, b) => b.name.length - a.name.length);
  if (hits.length > 1 && hits[0].name.length === hits[1].name.length) return undefined;
  return hits[0];
}

/** Müşteri adı satırı (bildirimde göstermek için) */
function customerName(lines: string[][]): string | undefined {
  for (let i = 0; i < Math.min(lines.length, 40); i++) {
    const row = lines[i].join(" ");
    const m = row.match(/Müşteri Adı Soyadı\s*:?\s*(.*)$/i);
    if (m) return (m[1] || lines[i + 1]?.join(" ") || "").replace(/^:\s*/, "").trim() || undefined;
  }
  return undefined;
}

/** Klasör adına göre kişi: ilk adı ya da kimliği klasör adıyla aynı olan. */
export function ownerForFolder(folder: string, list: Owner[]): Owner | undefined {
  const f = up(folder);
  const hits = list.filter((o) => up(firstName(o.name)) === f || up(o.id) === f || up(o.name) === f);
  return hits.length === 1 ? hits[0] : undefined;
}

function hashOf(file: string): string {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

const pdfsIn = (dir: string) =>
  readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.toLowerCase().endsWith(".pdf") && !e.name.startsWith("."))
    .map((e) => path.join(dir, e.name))
    .sort();

function moveFile(from: string, to: string) {
  try {
    renameSync(from, to);
  } catch (e) {
    // İndirilenler iç diskte, proje harici diskte: farklı disk arasında taşıma = kopyala + sil
    if ((e as NodeJS.ErrnoException).code !== "EXDEV") throw e;
    copyFileSync(from, to);
    unlinkSync(from);
  }
}

export async function midasAutoRun(db: DB, opts: AutoOptions): Promise<AutoResult> {
  const log = opts.log ?? (() => {});
  const now = opts.now ?? new Date();
  const read = opts.read ?? pdfLines;
  const importer = opts.importer ?? runMidasImport;
  const prev = loadState(opts.statePath);
  const state: AutoState = prev ?? { version: 1, seen: {}, imported: {}, ignored: [], failed: {} };
  const res: AutoResult = { moved: [], imported: [], problems: [], baseline: !prev };
  const list = db.select({ id: owners.id, name: owners.name }).from(owners).all();
  const liveSeen = new Set<string>();
  const problem = (title: string, body: string) => {
    res.problems.push(`${title}: ${body}`);
    log(`! ${title}: ${body}`);
    // Aynı uyarı haftada bir
    if (!opts.dry) addNotification(db, "midas", title, body, 7, now);
  };

  // Dosyanın özeti; boyutu ve zamanı değişmediyse önceki özet kullanılır.
  const hash = (file: string) => {
    liveSeen.add(file);
    const st = statSync(file);
    const old = state.seen[file];
    if (old && old.size === st.size && old.mtimeMs === st.mtimeMs) return old.hash;
    const h = hashOf(file);
    state.seen[file] = { size: st.size, mtimeMs: st.mtimeMs, hash: h };
    return h;
  };

  mkdirSync(opts.root, { recursive: true });
  const folders = () =>
    readdirSync(opts.root, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith("."))
      .map((e) => e.name);

  // İlk çalıştırma: klasörlerdeki ekstreler elle aktarıldı, işlenmiş say.
  if (res.baseline) {
    for (const f of folders()) state.imported[f] = pdfsIn(path.join(opts.root, f)).map(hash);
    log(`İlk çalıştırma: ${Object.values(state.imported).flat().length} mevcut ekstre işlenmiş sayıldı.`);
  }

  // 1) Gelen kutusu
  for (const dir of opts.inbox ?? []) {
    let files: string[];
    try {
      files = existsSync(dir) ? pdfsIn(dir) : [];
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      problem(
        "İndirilenler klasörü okunamıyor",
        code === "EPERM" || code === "EACCES"
          ? `${dir} için izin yok. Sistem Ayarları > Gizlilik ve Güvenlik > Dosyalar ve Klasörler (ya da Tam Disk Erişimi) bölümünden node'a izin ver, ya da ekstreleri doğrudan ${opts.root}/<Ad> klasörüne koy.`
          : `${dir}: ${e instanceof Error ? e.message : e}`,
      );
      continue;
    }
    for (const file of files) {
      let h: string;
      try {
        h = hash(file);
      } catch {
        continue; // indirme sürüyor ya da dosya kayboldu
      }
      if (state.ignored.includes(h)) continue;
      const ignore = () => {
        if (!opts.dry) state.ignored.push(h);
      };
      let lines: string[][];
      try {
        lines = await read(file);
      } catch {
        ignore(); // PDF değil ya da şifreli: Midas ekstresi değil
        continue;
      }
      const head = lines.slice(0, 40).map((c) => c.join(" ")).join("\n");
      if (!/Midas/i.test(head)) {
        ignore();
        continue;
      }
      const name = path.basename(file);
      let st;
      try {
        st = parseMidas(name, lines);
      } catch {
        ignore();
        if (/kripto/i.test(head))
          problem("Midas Kripto ekstresi elle girilmeli", `${name} bir Midas Kripto belgesi; kripto ekstreleri henüz otomatik okunmuyor. Kripto sayfasından işlem olarak ekle.`);
        else problem("Midas belgesi tanınmadı", `${name} Midas'tan ama aylık hisse ekstresine benzemiyor; dokunulmadı.`);
        continue;
      }
      const owner = ownerOf(lines, list);
      if (!owner) {
        ignore();
        const who = customerName(lines);
        problem("Ekstrenin sahibi bulunamadı", `${name}${who ? ` (${who})` : ""}: kişiler arasında bu ad yok. Hesaplar > Kişiler'de adı ekstredeki gibi yaz ya da dosyayı ${opts.root}/<Ad> klasörüne elle koy.`);
        continue;
      }
      const folder = folders().find((f) => ownerForFolder(f, list)?.id === owner.id) ?? firstName(owner.name);
      const dir2 = path.join(opts.root, folder);
      const [y, m] = st.from.split("-").map(Number);
      const target = path.join(dir2, `${MONTHS_TR[m - 1]} ${y}.pdf`);
      const same = existsSync(dir2) && pdfsIn(dir2).find((f) => hash(f) === h);
      if (same) {
        ignore();
        log(`${name}: ${path.relative(opts.root, same)} ile aynı, atlandı.`);
        continue;
      }
      log(`${name} → ${path.relative(opts.root, target)} (${owner.name})`);
      res.moved.push({ from: file, to: target, owner: owner.id });
      if (opts.dry) continue;
      mkdirSync(dir2, { recursive: true });
      if (existsSync(target)) {
        // Aynı ayın farklı bir sürümü (ör. ay ortasında indirilmiş kısmi ekstre): eskisi eski/ altına
        const old = path.join(dir2, "eski");
        mkdirSync(old, { recursive: true });
        moveFile(target, path.join(old, `${path.basename(target, ".pdf")} ${now.toISOString().slice(0, 19).replace(/[:T]/g, "-")}.pdf`));
      }
      moveFile(file, target);
      state.seen[target] = { ...state.seen[file], ...{ mtimeMs: statSync(target).mtimeMs, size: statSync(target).size } };
      delete state.seen[file];
      liveSeen.delete(file);
    }
  }

  // 2) Kişi klasörleri
  for (const folder of folders()) {
    const dir = path.join(opts.root, folder);
    const files = pdfsIn(dir);
    if (!files.length) continue;
    const hashes = files.map(hash);
    const done = new Set(state.imported[folder] ?? []);
    const fresh = files.filter((_, i) => !done.has(hashes[i]));
    // Taşınacak (deneme) dosyalar da bu klasöre yeni ekstre sayılır
    const pending = res.moved.filter((mv) => path.dirname(mv.to) === dir);
    if (!fresh.length && !(opts.dry && pending.length)) continue;
    const owner = ownerForFolder(folder, list);
    if (!owner) {
      problem("Klasörün sahibi bulunamadı", `midas/${folder} klasöründe yeni ekstre var ama bu adda bir kişi yok. Klasör adı kişinin ilk adı olmalı (ör. Mustafa, Reyhan).`);
      continue;
    }
    const names = [...fresh, ...pending.map((p) => p.to)].map((f) => path.basename(f));
    if (opts.dry) {
      log(`(deneme) midas/${folder}: ${names.join(", ")} → ${owner.name} hesabına aktarılacak`);
      continue;
    }
    const key = [...hashes].sort().join(",");
    const failed = state.failed[folder];
    if (failed && failed.key === key && now.getTime() - Date.parse(failed.at) < RETRY_MS) continue;
    log(`midas/${folder}: yeni ekstre ${names.join(", ")} → aktarılıyor (${owner.name})`);
    try {
      const r = await importer(db, files, { people: [owner.id], log });
      const summary = formatReport(r.report);
      for (const l of summary) log(l);
      state.imported[folder] = hashes;
      delete state.failed[folder];
      res.imported.push({ folder, owner: owner.id, account: r.account, files: names, summary });
      const rp = r.report;
      const body = [
        `${names.join(", ")} işlendi.`,
        `${rp.trades} alım/satım, ${rp.cash} para hareketi, ${rp.dividends} temettü eklendi.`,
        rp.adjustments.length ? `Nakit farkı düzeltmesi: ${rp.adjustments.map((a) => `${a.date} ${a.amount} $`).join(", ")}.` : "",
        rp.adopted + rp.adoptedCash ? `Elle girilmiş ${rp.adopted + rp.adoptedCash} kayıt ekstreyle eşleştirildi.` : "",
        rp.coversRemoved ? `${rp.coversRemoved} "eksik nakit" yatırması silindi.` : "",
        ledgerDiffs(rp).length ? `Defter son ekstreyle tutmuyor: ${ledgerDiffs(rp).join("; ")}. İşlemlerim'de ekstrede olmayan bir kayıt olabilir.` : "",
        rp.mismatches.length ? `Ekstreyle uyuşmayan adet: ${rp.mismatches.map((x) => `${x.month} ${x.ticker}`).join(", ")}.` : "",
        r.gaps.length ? `Eksik görünen ay: ${r.gaps.join(", ")}.` : "",
      ]
        .filter(Boolean)
        .join(" ");
      addNotification(db, "midas", `${r.account}: ekstre içe aktarıldı`, body);
    } catch (e) {
      state.failed[folder] = { key, at: now.toISOString() };
      problem(`midas/${folder} içe aktarılamadı`, `${names.join(", ")}: ${e instanceof Error ? e.message : e}`);
    }
  }

  if (!opts.dry) {
    // Artık olmayan dosyaların kaydı silinir (gelen kutusu temizlendikçe büyümesin)
    for (const f of Object.keys(state.seen)) if (!liveSeen.has(f) && !existsSync(f)) delete state.seen[f];
    state.ignored = state.ignored.slice(-2000);
    mkdirSync(path.dirname(opts.statePath), { recursive: true });
    writeFileSync(opts.statePath, JSON.stringify(state, null, 1));
  }
  return res;
}
