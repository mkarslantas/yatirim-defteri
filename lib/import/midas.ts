import Decimal from "decimal.js";

/**
 * Midas aylık hesap ekstresi (PDF) ayrıştırıcı. Girdi: pdfLines çıktısı (satır → hücreler).
 * Yalnız "Gerçekleşti" durumundaki emirler alınır. Tarih/saat İstanbul saatidir; işlem günü
 * New York gününe çevrilir (gece yarısından sonraki emirler ABD'de önceki işlem günüdür).
 */

export type MidasRow =
  | { kind: "TRADE"; at: string; date: string; ticker: string; side: "BUY" | "SELL"; qty: string; price: string; fee: string; amount: string }
  | { kind: "CASH"; at: string; date: string; type: "DEPOSIT" | "WITHDRAW" | "INTEREST"; amount: string; note: string }
  | { kind: "DIVIDEND"; at: string; date: string; ticker: string; gross: string; tax: string; net: string };

export interface MidasStatement {
  file: string;
  from: string;
  to: string;
  cash: string;
  positions: Record<string, string>;
  rows: MidasRow[];
  /** Tanınmayan, atlanan satırlar (kullanıcıya gösterilir). */
  skipped: string[];
}

const D = (s: string) => new Decimal(s);
/** "1.234,56" / "1234,56" / "3.55" (Nakit Bakiye alanı noktalı yazılıyor) / "$1.234,56" / "−$12,30" (Kasım 2026 biçimi) */
export function trNum(s: string): string {
  const t = s
    .replace(/\s*(USD|TRY)$/, "")
    .replace(/[$€₺+\s]/g, "")
    .replace(/^[−–]/, "-")
    .trim();
  if (t.includes(",")) return D(t.replace(/\./g, "").replace(",", ".")).toString();
  return D(t).toString();
}

/** "19/07/23 20:42:14" → ISO (UTC) zaman damgası; İstanbul UTC+3 (2016'dan beri sabit). */
export function istanbulToUtc(s: string): Date {
  const m = s.match(/^(\d\d)\/(\d\d)\/(\d\d)(?: (\d\d):(\d\d)(?::(\d\d))?)?$/);
  if (!m) throw new Error(`Tarih okunamadı: ${s}`);
  const [, d, mo, y, h = "12", mi = "00", se = "00"] = m;
  return new Date(Date.UTC(2000 + Number(y), Number(mo) - 1, Number(d), Number(h) - 3, Number(mi), Number(se)));
}
const nyDay = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: "America/New_York" });
const isoDay = (s: string) => {
  const [d, m, y] = s.split("/");
  return `20${y}-${m}-${d}`;
};

type Section = "HEAD" | "PORTFOLIO" | "TRADES" | "ACCOUNT" | "DIVIDENDS" | "TRANSFERS";

/**
 * İki biçim desteklenir: Ekim 2026'ya kadarki (BÜYÜK HARF başlıklar, "USD" sonekli tutarlar, Para Birimi sütunu)
 * ve Kasım 2026'dan itibaren (küçük harf başlıklar, "$" önekli tutarlar, Para Birimi sütunu yok, saniyesiz saat).
 */
export function parseMidas(file: string, lines: string[][]): MidasStatement {
  const st: MidasStatement = { file, from: "", to: "", cash: "0", positions: {}, rows: [], skipped: [] };
  let sec: Section = "HEAD";
  let cashCol = -1;
  const isUsd = (v: string) => /USD$/.test(v) || v.startsWith("$") || /^[−–-]\$/.test(v);
  for (const c of lines) {
    const first = c[0] ?? "";
    const head = c.join(" ");
    const upper = head.toLocaleUpperCase("tr-TR");
    const period = head.match(/(\d\d\/\d\d\/\d\d) [-–] (\d\d\/\d\d\/\d\d) HESAP EKSTRESİ/) ?? (!st.from ? head.match(/^(\d\d\/\d\d\/\d\d) [-–] (\d\d\/\d\d\/\d\d)$/) : null);
    if (period) {
      st.from = isoDay(period[1]);
      st.to = isoDay(period[2]);
      continue;
    }
    if (upper.startsWith("PORTFÖY ÖZETİ")) { sec = "PORTFOLIO"; continue; }
    if (upper.startsWith("YATIRIM İŞLEMLERİ")) { sec = "TRADES"; continue; }
    if (upper.startsWith("HESAP İŞLEMLERİ")) { sec = "ACCOUNT"; continue; }
    if (upper.startsWith("TEMETTÜ İŞLEMLERİ")) { sec = "DIVIDENDS"; continue; }
    if (upper.startsWith("HİSSE TRANSFERLERİ")) { sec = "TRANSFERS"; continue; }
    if (first === "Nakit Bakiye") {
      st.cash = trNum((c[1] ?? "").replace(/^:\s*/, ""));
      continue;
    }
    // Yeni biçim: "Hesap açılış tarihi | Nakit bakiye | …" başlığı, değerler bir alt satırda
    const nb = c.findIndex((x) => x.toLocaleLowerCase("tr-TR") === "nakit bakiye");
    if (nb >= 0 && c.length > 1) {
      cashCol = nb;
      continue;
    }
    if (cashCol >= 0) {
      if (c[cashCol] && isUsd(c[cashCol])) st.cash = trNum(c[cashCol]);
      cashCol = -1;
      continue;
    }

    if (sec === "PORTFOLIO" && c.length >= 5 && first.includes(" - ")) {
      st.positions[first.split(" - ")[0].trim()] = trNum(c[1]);
    } else if (sec === "PORTFOLIO" && c.length >= 6 && /^[A-Z][A-Z0-9.]*$/.test(first)) {
      // Yeni biçim: Sembol | Ad | Adet | Ort. maliyet | K/Z | Değer
      st.positions[first] = trNum(c[2]);
    } else if (sec === "TRADES" && /^\d\d\/\d\d\/\d\d \d/.test(first)) {
      // Eski: Tarih | Tür | Sembol | Tip | Durum | PB | Emir Adedi | Emir Tutarı | Gerç. Adet | Ort. Fiyat | Ücret | Tutar
      // Yeni: Para Birimi sütunu yok (11 sütun), tutarlar "$" önekli
      const old = c[5] === "USD" || c[5] === "TRY";
      const col = (i: number) => c[old || i < 5 ? i : i - 1];
      if (c.length < (old ? 12 : 11)) { st.skipped.push(head); continue; }
      if (c[4] !== "Gerçekleşti") continue;
      if (old && c[5] !== "USD") { st.skipped.push(head); continue; }
      if (!old && !isUsd(col(11))) { st.skipped.push(head); continue; }
      const qty = trNum(col(8));
      const amount = trNum(col(11));
      if (D(qty).lte(0)) continue;
      const at = istanbulToUtc(first);
      st.rows.push({
        kind: "TRADE",
        at: at.toISOString(),
        date: nyDay(at),
        ticker: c[2],
        side: c[3] === "Satış" ? "SELL" : "BUY",
        qty,
        // Ortalama fiyat 2 haneye yuvarlı; tutarı tutturmak için tutar / adet
        price: D(amount).div(qty).toDecimalPlaces(10).toString(),
        fee: trNum(col(10)),
        amount,
      });
    } else if (sec === "ACCOUNT" && /^\d\d\/\d\d\/\d\d \d/.test(first)) {
      // Talep | İşlem Tarihi | Tip | Açıklama | Durum | Tutar
      if (c[4] !== "Gerçekleşti") continue;
      const at = istanbulToUtc(c[1]);
      const amount = trNum(c[5]);
      const kind = c[2].toLocaleLowerCase("tr-TR");
      const type = kind === "para yatırma" || kind === "döviz alış" ? "DEPOSIT" : kind === "para çekme" ? "WITHDRAW" : kind === "diğer gelir" ? "INTEREST" : null;
      if (!type || !isUsd(c[5])) { st.skipped.push(head); continue; }
      const note = kind === "döviz alış" ? `Döviz alış: ${c[3]}` : kind === "diğer gelir" ? c[3] : `${c[2]}: ${c[3].replace(/TR\d[\d ]+/, "").replace(/\s*-\s*$/, "").trim()}`;
      st.rows.push({ kind: "CASH", at: at.toISOString(), date: nyDay(at), type, amount, note });
    } else if (sec === "DIVIDENDS" && /^\d\d\/\d\d\/\d\d$/.test(first) && c.length >= 5) {
      // Ödeme tarihi | Araç ("NVDA - NVIDIA" ya da yeni biçimde ayrı hücreler) | … | Brüt | Stopaj | Net
      const at = istanbulToUtc(first);
      const n = c.length;
      st.rows.push({
        kind: "DIVIDEND",
        at: at.toISOString(),
        date: isoDay(first),
        ticker: c[1].split(" - ")[0].trim(),
        gross: trNum(c[n - 3]),
        tax: trNum(c[n - 2]),
        net: trNum(c[n - 1]),
      });
    } else if (sec === "TRANSFERS" && /^\d\d\/\d\d\/\d\d/.test(first)) {
      st.skipped.push(head);
    }
  }
  if (!st.from) throw new Error(`${file}: Midas ekstresine benzemiyor (dönem satırı yok)`);
  return st;
}

/** Ekstreleri tarihe göre sıralar, aynı dönemi iki kez içerenleri ayıklar. */
export function orderStatements(list: MidasStatement[]): MidasStatement[] {
  const seen = new Map<string, MidasStatement>();
  for (const s of list) seen.set(s.from, s);
  return [...seen.values()].sort((a, b) => a.from.localeCompare(b.from));
}

/** Satırın kalıcı anahtarı (tekrar çalıştırmada aynı satır iki kez eklenmesin). */
export function rowKey(r: MidasRow): string {
  if (r.kind === "TRADE") return `midas:${r.at}:${r.ticker}:${r.side}:${r.qty}`;
  if (r.kind === "CASH") return `midas:${r.at}:${r.type}:${r.amount}`;
  return `midas:${r.date}:DIV:${r.ticker}:${r.gross}`;
}
