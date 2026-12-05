import { SYMBOLS, type Quote } from "./data/provider";
import { isExchangeTicker } from "./data/sync";
import type { DB } from "./db/client";
import { loadLedger } from "./db/ledger";
import { gramGoldTry, replayLedger } from "./engine";
import type { LiveQuotes } from "./quotes";
import { goldSpread } from "./snapshots";

/** Kayan banttaki tek değer. */
export interface TickerItem {
  key: string;
  label: string;
  /** Biçimlenmiş fiyat ("50,96 ₺", "214,30 $") */
  price: string;
  /** Önceki kapanışa göre değişim (0,012 = %1,2); bilinmiyorsa null */
  pct: number | null;
  /** Elindeki varlık mı (yoksa piyasa göstergesi) */
  held: boolean;
}

const nf = (d: number) => new Intl.NumberFormat("tr-TR", { minimumFractionDigits: d, maximumFractionDigits: d });
const change = (q: Quote | undefined): number | null =>
  !q ? null : q.prevClose && q.prevClose > 0 ? q.last / q.prevClose - 1 : q.changePct != null ? q.changePct / 100 : null;

/** Bant için istenecek semboller: piyasa göstergeleri ve elde tutulan borsa / kripto sembolleri. */
export function tickerSymbols(db: DB): { market: string[]; held: string[] } {
  const { txs } = loadLedger(db);
  const held = [...new Set([...replayLedger(txs).positions.values()].filter((p) => p.qty.gt(0) && isExchangeTicker(p.ticker)).map((p) => p.ticker))].sort();
  return { market: [SYMBOLS.usdtry, SYMBOLS.gold, SYMBOLS.ndx, SYMBOLS.spx], held };
}

/**
 * Kayan bant (Genel Bakış): dolar kuru, gram ve ons altın, Nasdaq 100, S&P 500, ardından elindeki
 * hisse ve coinler. Fiyatlar `liveQuotes` ile aynı 60 sn'lik önbellekten gelir.
 */
export function tickerItems(db: DB, live: LiveQuotes): TickerItem[] {
  const q = (t: string) => live.quotes.get(t);
  const out: TickerItem[] = [];
  const fx = q(SYMBOLS.usdtry);
  const oz = q(SYMBOLS.gold);
  if (fx) out.push({ key: "usdtry", label: "Dolar", price: `${nf(4).format(fx.last)} ₺`, pct: change(fx), held: false });
  if (fx && oz) {
    const cf = change(fx);
    const co = change(oz);
    out.push({
      key: "gram",
      label: "Gram altın",
      price: `${nf(0).format(gramGoldTry(oz.last, fx.last, goldSpread(db)).toNumber())} ₺`,
      pct: cf != null && co != null ? (1 + cf) * (1 + co) - 1 : null,
      held: false,
    });
  }
  if (oz) out.push({ key: "ons", label: "Ons altın", price: `${nf(0).format(oz.last)} $`, pct: change(oz), held: false });
  for (const [t, label] of [
    [SYMBOLS.ndx, "Nasdaq 100"],
    [SYMBOLS.spx, "S&P 500"],
  ] as const) {
    const x = q(t);
    if (x) out.push({ key: t, label, price: nf(0).format(x.last), pct: change(x), held: false });
  }
  for (const t of tickerSymbols(db).held) {
    const x = q(t);
    if (!x) continue;
    out.push({ key: t, label: t.endsWith("-USD") ? t.slice(0, -4) : t, price: `${nf(x.last < 10 ? 4 : 2).format(x.last)} $`, pct: change(x), held: true });
  }
  return out;
}
