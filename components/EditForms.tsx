"use client";

import Link from "next/link";
import { useActionState } from "react";
import { submitCashEdit, submitTxEdit, type FormState } from "@/app/actions";
import { Result, TradeDateInput, input, label, useKeepOnError } from "./EntryForms";
import { TickerInput } from "./TickerInput";
import { toTrInput } from "@/lib/number-input";

const TX_TYPES = [
  ["BUY", "Alış"],
  ["SELL", "Satış"],
  ["OPEN", "Zaten vardı"],
] as const;

const CASH_TYPES = [
  ["DEPOSIT", "Para yatırma"],
  ["WITHDRAW", "Para çekme"],
  ["DIVIDEND", "Temettü"],
  ["WITHHOLDING_TAX", "Stopaj"],
  ["INTEREST", "Faiz"],
  ["FEE", "Ücret"],
  ["ADJUST", "Düzeltme (eksi olabilir)"],
  ["OPENING_BALANCE", "Açılış bakiyesi"],
] as const;

export interface TxRow {
  id: number;
  date: string;
  ticker: string;
  type: "BUY" | "SELL" | "OPEN";
  qty: string;
  price: string;
  fee: string;
  note: string | null;
  account: string;
  currency: string;
  imported: boolean;
}

export function TxEditForm({ row }: { row: TxRow }) {
  const [state, action, pending] = useActionState<FormState, FormData>(submitTxEdit, null);
  const form = useKeepOnError(action, state);
  const stock = !row.ticker.startsWith("XAU_") && !row.ticker.startsWith("TEFAS:");
  return (
    <form ref={form.ref} onSubmit={form.onSubmit} className="space-y-3">
      <input type="hidden" name="id" value={row.id} />
      <p className="text-sm text-muted">
        {row.account}
        {row.imported && " · ekstreden geldi"}
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}>
          <span className="text-muted">Tür</span>
          <select name="type" defaultValue={row.type} className={input}>
            {TX_TYPES.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          <span className="text-muted">Tarih</span>
          {stock ? <TradeDateInput defaultValue={row.date} /> : <input name="date" type="date" defaultValue={row.date} required className={input} />}
        </label>
        <label className={label}>
          <span className="text-muted">Sembol</span>
          {stock ? <TickerInput defaultValue={row.ticker} className={`${input} uppercase`} /> : <input name="ticker" defaultValue={row.ticker} readOnly className={`${input} opacity-70`} />}
        </label>
        <label className={label}>
          <span className="text-muted">Adet</span>
          <input name="qty" inputMode="decimal" defaultValue={toTrInput(row.qty)} required className={`${input} num`} />
        </label>
        <label className={label}>
          <span className="text-muted">Fiyat ({row.currency})</span>
          <input name="price" inputMode="decimal" defaultValue={toTrInput(row.price)} required className={`${input} num`} />
        </label>
        <label className={label}>
          <span className="text-muted">Ücret</span>
          <input name="fee" inputMode="decimal" defaultValue={toTrInput(row.fee)} className={`${input} num`} />
        </label>
        <label className={`${label} sm:col-span-2`}>
          <span className="text-muted">Not</span>
          <input name="note" defaultValue={row.note ?? ""} className={input} />
        </label>
      </div>
      <Buttons pending={pending} />
      <Result state={state} />
    </form>
  );
}

export interface CashRow {
  id: number;
  date: string;
  type: (typeof CASH_TYPES)[number][0];
  amount: string;
  ticker: string | null;
  note: string | null;
  account: string;
  currency: string;
}

export function CashEditForm({ row }: { row: CashRow }) {
  const [state, action, pending] = useActionState<FormState, FormData>(submitCashEdit, null);
  const form = useKeepOnError(action, state);
  return (
    <form ref={form.ref} onSubmit={form.onSubmit} className="space-y-3">
      <input type="hidden" name="id" value={row.id} />
      <p className="text-sm text-muted">{row.account}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}>
          <span className="text-muted">Tür</span>
          <select name="type" defaultValue={row.type} className={input}>
            {CASH_TYPES.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          <span className="text-muted">Tarih</span>
          <input name="date" type="date" defaultValue={row.date} required className={input} />
        </label>
        <label className={label}>
          <span className="text-muted">Tutar ({row.currency})</span>
          <input name="amount" inputMode="decimal" defaultValue={toTrInput(row.amount)} required className={`${input} num`} />
        </label>
        <label className={label}>
          <span className="text-muted">Sembol (temettü/stopaj)</span>
          <input name="ticker" defaultValue={row.ticker ?? ""} className={`${input} uppercase`} />
        </label>
        <label className={`${label} sm:col-span-2`}>
          <span className="text-muted">Not</span>
          <input name="note" defaultValue={row.note ?? ""} className={input} />
        </label>
      </div>
      <Buttons pending={pending} />
      <Result state={state} />
    </form>
  );
}

function Buttons({ pending }: { pending: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <button disabled={pending} className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-fg hover:bg-accent-strong disabled:opacity-50">
        {pending ? "Kaydediliyor…" : "Kaydet"}
      </button>
      <Link href="/islemler" className="text-sm text-muted hover:text-foreground">
        Vazgeç
      </Link>
    </div>
  );
}
