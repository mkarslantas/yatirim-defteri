export type Currency = "USD" | "TRY";

export type TxType = "OPEN" | "BUY" | "SELL";

/** Hisse, altın ve fon işlemleri (§3 transactions). Sayılar ondalık metin ya da sayı olabilir. */
export interface TxInput {
  id?: string | number;
  accountId: string;
  /** YYYY-MM-DD */
  date: string;
  /** Aynı gün içindeki sıra. Aynı gün SELL'in BUY'dan önce gelmesi nakit için önemlidir. */
  seq: number;
  ticker: string;
  type: TxType;
  qty: string | number;
  price: string | number;
  fee?: string | number;
  pocketId: string;
}

export type CashType =
  | "DEPOSIT"
  | "WITHDRAW"
  | "ADJUST"
  | "TRANSFER_IN"
  | "TRANSFER_OUT"
  | "DIVIDEND"
  | "WITHHOLDING_TAX"
  | "FEE"
  | "INTEREST"
  | "OPENING_BALANCE";

/** Nakit hareketi. `amount` her zaman pozitif girilir; yalnız ADJUST işaretlidir. */
export interface CashInput {
  id?: string | number;
  accountId: string;
  date: string;
  seq?: number;
  type: CashType;
  amount: string | number;
  currency: Currency;
  transferGroupId?: string | null;
}

/** Sahiplik payı, baz puan (10.000 = %100), geçerlilik tarihinden itibaren. */
export interface ShareInput {
  accountId: string;
  ownerId: string;
  shareBp: number;
  effectiveFrom: string;
}
