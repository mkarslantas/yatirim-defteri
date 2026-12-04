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
/** "1.234,56" / "1234,56" / "3.55" (Nakit Bakiye alanı noktalı yazılıyor) */
export function trNum(s: string): string {
  const t = s.replace(/\s*(USD|TRY)$/, "").trim();
  if (t.includes(",")) return D(t.replace(/\./g, "").replace(",", ".")).toString();
  return D(t).toString();
}

/** "19/07/23 20:42:14" → ISO (UTC) zaman damgası; İstanbul UTC+3 (2016'dan beri sabit). */
export function istanbulToUtc(s: string): Date {
  const m = s.match(/^(\d\d)\/(\d\d)\/(\d\d)(?: (\d\d):(\d\d):(\d\d))?$/);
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

export function parseMidas(file: string, lines: string[][]): MidasStatement {
  const st: MidasStatement = { file, from: "", to: "", cash: "0", positions: {}, rows: [], skipped: [] };
  let sec: Section = "HEAD";
  for (const c of lines) {
    const first = c[0] ?? "";
    const head = c.join(" ");
    const period = head.match(/(\d\d\/\d\d\/\d\d) - (\d\d\/\d\d\/\d\d) HESAP EKSTRESİ/);
    if (period) {
      st.from = isoDay(period[1]);
      st.to = isoDay(period[2]);
      continue;
    }
    if (head.startsWith("PORTFÖY ÖZETİ")) { sec = "PORTFOLIO"; continue; }
    if (head.startsWith("YATIRIM İŞLEMLERİ")) { sec = "TRADES"; continue; }
    if (head.startsWith("HESAP İŞLEMLERİ")) { sec = "ACCOUNT"; continue; }
    if (head.startsWith("TEMETTÜ İŞLEMLERİ")) { sec = "DIVIDENDS"; continue; }
    if (head.startsWith("HİSSE TRANSFERLERİ")) { sec = "TRANSFERS"; continue; }
    if (first === "Nakit Bakiye") {
      st.cash = trNum((c[1] ?? "").replace(/^:\s*/, ""));
      continue;
    }

    if (sec === "PORTFOLIO" && c.length >= 5 && first.includes(" - ")) {
      st.positions[first.split(" - ")[0].trim()] = trNum(c[1]);
    } else if (sec === "TRADES" && /^\d\d\/\d\d\/\d\d \d/.test(first)) {
      // Tarih | Tür | Sembol | Tip | Durum | PB | Emir Adedi | Emir Tutarı | Gerç. Adet | Ort. Fiyat | Ücret | Tutar
      if (c.length < 12) { st.skipped.push(head); continue; }
      if (c[4] !== "Gerçekleşti") continue;
      if (c[5] !== "USD") { st.skipped.push(head); continue; }
      const qty = trNum(c[8]);
      const amount = trNum(c[11]);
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
        fee: trNum(c[10]),
        amount,
      });
    } else if (sec === "ACCOUNT" && /^\d\d\/\d\d\/\d\d \d/.test(first)) {
      // Talep | İşlem Tarihi | Tip | Açıklama | Durum | Tutar
      if (c[4] !== "Gerçekleşti") continue;
      const at = istanbulToUtc(c[1]);
      const amount = trNum(c[5]);
      const type = c[2] === "Para Yatırma" || c[2] === "Döviz Alış" ? "DEPOSIT" : c[2] === "Para Çekme" ? "WITHDRAW" : c[2] === "Diğer Gelir" ? "INTEREST" : null;
      if (!type || !/USD$/.test(c[5])) { st.skipped.push(head); continue; }
      const note = c[2] === "Döviz Alış" ? `Döviz alış: ${c[3]}` : c[2] === "Diğer Gelir" ? c[3] : `${c[2]}: ${c[3].replace(/TR\d[\d ]+/, "").replace(/\s*-\s*$/, "").trim()}`;
      st.rows.push({ kind: "CASH", at: at.toISOString(), date: nyDay(at), type, amount, note });
    } else if (sec === "DIVIDENDS" && /^\d\d\/\d\d\/\d\d$/.test(first) && c.length >= 5) {
      const at = istanbulToUtc(first);
      st.rows.push({
        kind: "DIVIDEND",
        at: at.toISOString(),
        date: isoDay(first),
        ticker: c[1].split(" - ")[0].trim(),
        gross: trNum(c[2]),
        tax: trNum(c[3]),
        net: trNum(c[4]),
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
