import Decimal from "decimal.js";

/**
 * AgeSA BES "Hesap Hareketleri" dökümü (PDF) ayrıştırıcı. Girdi: pdfLines çıktısı (satır → hücreler).
 * Kişisel bilgiler (TC kimlik, adres, müşteri no) okunmaz; yalnız ad (kişiyi eşleştirmek için) alınır.
 *
 * Kullanılan satırlar:
 * - Özet: sisteme giriş, döküm bitişi, toplam ödenen katkı payı, toplam ödenen DK
 * - Hareketler: TAHSİLAT (kendi katkın), DKP TAHSİLAT (devlet katkısı). Fon alım/satım, YGK ve
 *   takas satırları birikimin iç hareketidir, ayrıca kaydedilmez (birikim değerine yansır).
 * - Fon dağılımı: "Toplam:" satırları. Fon adında KATKI geçen tablo devlet katkısı birikimidir.
 */
export interface AgesaStatement {
  contractNo: string;
  holder: string;
  startDate: string;
  from: string;
  to: string;
  valueDate: string;
  paidOwn: string;
  paidState: string;
  ownValue: string;
  stateValue: string;
  contributions: { date: string; part: "K" | "D"; amount: string }[];
  warnings: string[];
}

export class AgesaParseError extends Error {
  name = "AgesaParseError";
}

const isoDate = (s: string) => {
  const m = s.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
};
const num = (s: string) => {
  const m = s.match(/-?[\d.]+,\d+/);
  return m ? new Decimal(m[0].replace(/\./g, "").replace(",", ".")) : null;
};

export function parseAgesa(lines: string[][]): AgesaStatement {
  const field = (name: string) => {
    for (const r of lines)
      for (let i = 0; i < r.length - 1; i++) if (r[i].replace(/\s+/g, " ").trim() === name) return r[i + 1].replace(/^:\s*/, "").trim();
    return null;
  };
  const head = lines.find((r) => r[0]?.startsWith("Sayın") && r.some((c) => c.startsWith("Sözleşme No")));
  if (!head) throw new AgesaParseError("AgeSA hesap hareketleri dökümü değil (Sözleşme No bulunamadı)");
  const contractNo = head[head.findIndex((c) => c.startsWith("Sözleşme No")) + 1]?.match(/\d+/)?.[0] ?? head.join(" ").match(/Sözleşme No:\s*(\d+)/)?.[1];
  if (!contractNo) throw new AgesaParseError("Sözleşme numarası okunamadı");
  const holder = head[0].replace(/^Sayın,?\s*/, "").trim();

  const startDate = isoDate(field("Emeklilik Sistemine Giriş Tarih") ?? field("Sözleşmenin BES'e giriş Tarihi") ?? "");
  const from = isoDate(field("Başlangıç Tarihi") ?? "");
  const to = isoDate(field("Bitiş Tarihi") ?? "");
  const paidOwn = num(field("Toplam Ödenen Katkı Payı") ?? "");
  const paidState = num(field("Toplam Ödenen DK Tutarı") ?? "") ?? new Decimal(0);
  if (!startDate || !from || !to || !paidOwn) throw new AgesaParseError("Döküm özeti okunamadı (giriş tarihi, dönem ya da ödenen katkı)");

  const contributions: AgesaStatement["contributions"] = [];
  const warnings: string[] = [];
  for (const r of lines) {
    const date = /^\d{2}\/\d{2}\/\d{4}$/.test(r[0] ?? "") ? isoDate(r[0]) : null;
    if (!date) continue;
    const what = r[r.length - 1].trim();
    if (what !== "TAHSİLAT" && what !== "DKP TAHSİLAT") {
      if (/TAHSİLAT|İPTAL|İADE(?!si)|ÇIKIŞ|AKTARIM/i.test(what) && !/YGK/.test(what)) warnings.push(`${date} "${what}" satırı tanınmadı, atlandı`);
      continue;
    }
    const amount = num(r[r.length - 3] ?? "");
    if (!amount) continue;
    if (amount.lte(0)) {
      warnings.push(`${date} ${what} tutarı ${amount.toString()}: eksi tahsilat atlandı`);
      continue;
    }
    contributions.push({ date, part: what === "TAHSİLAT" ? "K" : "D", amount: amount.toString() });
  }

  // Fon dağılımı tabloları: her tablo "Toplam:" ile biter.
  const tables: { funds: string[]; total: Decimal }[] = [];
  let funds: string[] = [];
  let inTable = false;
  for (const r of lines) {
    if (r[0] === "Fon Adı") {
      inTable = true;
      funds = [];
      continue;
    }
    const t = r.find((c) => c.startsWith("Toplam:"));
    if (t && inTable) {
      tables.push({ funds, total: num(t) ?? new Decimal(0) });
      funds = [];
      continue;
    }
    if (inTable && r.length >= 5 && /^%/.test(r[1] ?? "")) funds.push(r[0]);
  }
  if (!tables.length) throw new AgesaParseError("Fon dağılımı (birikim) okunamadı");
  const isState = (x: { funds: string[] }) => x.funds.length > 0 && x.funds.every((f) => /KATKI/i.test(f));
  const ownValue = tables.filter((x) => !isState(x)).reduce((s, x) => s.plus(x.total), new Decimal(0));
  const stateValue = tables.filter(isState).reduce((s, x) => s.plus(x.total), new Decimal(0));
  const valueDate = isoDate(lines.map((r) => r.join(" ")).find((l) => /Fon Birim Fiyatı/.test(l)) ?? "") ?? to;

  const sumOf = (p: "K" | "D") => contributions.filter((c) => c.part === p).reduce((s, c) => s.plus(c.amount), new Decimal(0));
  if (from === startDate) {
    if (!sumOf("K").eq(paidOwn)) warnings.push(`Tahsilatların toplamı ${sumOf("K")} ≠ ödenen katkı ${paidOwn}`);
    if (!sumOf("D").eq(paidState)) warnings.push(`Devlet katkısı tahsilatları ${sumOf("D")} ≠ ödenen DK ${paidState}`);
  }

  return {
    contractNo,
    holder,
    startDate,
    from,
    to,
    valueDate,
    paidOwn: paidOwn.toString(),
    paidState: paidState.toString(),
    ownValue: ownValue.toString(),
    stateValue: stateValue.toString(),
    contributions,
    warnings,
  };
}

/** AgeSA "Bireysel Emeklilik Tahsilat Makbuzu": tek katkının tarihi ve tutarı (birikim yok). */
export interface AgesaReceipt {
  receiptNo: string;
  date: string;
  amount: string;
  /** Sözleşme sahibi (ödeyen değil) */
  holder: string;
  /** Yıldızlı sözleşme no, ör. "E 27***26" */
  maskedContract: string | null;
}

export function isAgesaReceipt(lines: string[][]): boolean {
  return lines.some((r) => r.join(" ").includes("TAHSİLAT MAKBUZU"));
}

export function parseAgesaReceipt(lines: string[][]): AgesaReceipt {
  const after = (label: string) => {
    for (const r of lines) {
      const i = r.findIndex((c) => c.replace(/\s+/g, " ").startsWith(label));
      if (i >= 0) return (r[i].slice(label.length).replace(/^\s*:\s*/, "") || r[i + 1] || "").trim();
    }
    return null;
  };
  const date = isoDate(after("TAHSİLAT TARİHİ") ?? "");
  const amount = num(after("Ödenen Katkı Payı Tutarı") ?? "");
  const receiptNo = after("MAKBUZ NO")?.match(/\d+/)?.[0];
  const text = lines.map((r) => r.join(" ")).join(" ");
  const m = text.match(/Kr,\s*(.+?)\s+adına tanzim edilmiş\s+(.+?)\s+numaralı sözleşme/);
  if (!date || !amount || !receiptNo || !m) throw new AgesaParseError("Tahsilat makbuzu okunamadı (tarih, tutar, makbuz no ya da sözleşme sahibi)");
  if (amount.lte(0)) throw new AgesaParseError("Makbuz tutarı sıfır");
  return { receiptNo, date, amount: amount.toString(), holder: m[1].trim(), maskedContract: m[2].trim() || null };
}

/** "E 27***26" → sözleşme no 27…26 ile eşleşir mi (harfler ve boşluk yok sayılır). */
export function maskMatches(masked: string, contractNo: string): boolean {
  const core = masked.replace(/[^0-9*]/g, "");
  if (!core.replace(/\*/g, "")) return false;
  const re = new RegExp(`^${core.replace(/\*+/g, "\\d+")}$`);
  return re.test(contractNo.replace(/\D/g, ""));
}
