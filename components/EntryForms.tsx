"use client";

import { startTransition, useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import { submitCash, submitTransaction, type FormState } from "@/app/actions";

interface Account {
  id: string;
  name: string;
  currency: "USD" | "TRY";
}

export const input = "w-full rounded-md border border-border bg-background px-3 py-2 outline-none focus:border-sky-400";
export const label = "block space-y-1 text-sm";

/**
 * React 19 form eylemleri gönderimden sonra formu her zaman sıfırlar; hata olunca kullanıcı
 * girdisini kaybetmesin diye gönderimi elle yapıp yalnız başarıda sıfırlıyoruz.
 */
export function useKeepOnError(action: (fd: FormData) => void, state: FormState) {
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) ref.current?.reset();
  }, [state]);
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(() => action(fd));
  };
  return { ref, onSubmit };
}

export function Result({ state }: { state: FormState }) {
  if (!state) return null;
  return <p className={`text-sm ${state.ok ? "text-up" : "text-down"}`}>{state.message}</p>;
}

/** İşlem Ekle (§9.2): Aldım / Sattım / Zaten vardı (açılış). */
export function TransactionForm({ accounts, pockets, today }: { accounts: Account[]; pockets: { id: string; name: string }[]; today: string }) {
  const [state, action, pending] = useActionState(submitTransaction, null);
  const [type, setType] = useState<"BUY" | "SELL" | "OPEN">("BUY");
  const form = useKeepOnError(action, state);
  return (
    <form ref={form.ref} onSubmit={form.onSubmit} className="space-y-4 rounded-xl border border-border bg-surface p-5">
      <h2 className="font-medium">İşlem ekle</h2>
      <div role="radiogroup" className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-background p-1 text-sm">
        {(
          [
            ["BUY", "Aldım"],
            ["SELL", "Sattım"],
            ["OPEN", "Zaten vardı"],
          ] as const
        ).map(([v, l]) => (
          <label key={v} className={`cursor-pointer rounded-md py-1.5 text-center ${type === v ? "bg-surface font-medium" : "text-muted"}`}>
            <input type="radio" name="type" value={v} checked={type === v} onChange={() => setType(v)} className="sr-only" />
            {l}
          </label>
        ))}
      </div>
      {type === "OPEN" && (
        <p className="text-xs text-muted">Bu hisse kayda başlamadan önce de vardı: nakitten düşülmez, performansta kâr sayılmaz.</p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}>
          <span className="text-muted">Hesap</span>
          <select name="accountId" className={input} defaultValue={accounts[0]?.id}>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          <span className="text-muted">Tarih</span>
          <input name="date" type="date" defaultValue={today} required className={input} />
        </label>
        <label className={label}>
          <span className="text-muted">Sembol</span>
          <input name="ticker" placeholder="NVDA" required autoCapitalize="characters" className={`${input} uppercase`} />
        </label>
        <label className={label}>
          <span className="text-muted">Cep</span>
          <select name="pocketId" className={input} defaultValue="P1">
            {pockets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.id} · {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          <span className="text-muted">Adet</span>
          <input name="qty" inputMode="decimal" placeholder="10" required className={`${input} num`} />
        </label>
        <label className={label}>
          <span className="text-muted">Fiyat ($)</span>
          <input name="price" inputMode="decimal" placeholder="217,55" required className={`${input} num`} />
        </label>
        <label className={label}>
          <span className="text-muted">Komisyon</span>
          <input name="fee" inputMode="decimal" defaultValue="0" className={`${input} num`} />
        </label>
        <label className={label}>
          <span className="text-muted">Not</span>
          <input name="note" className={input} />
        </label>
      </div>
      {type === "BUY" && (
        <label className="flex items-center gap-2 text-sm text-muted">
          <input type="checkbox" name="coverShortfall" defaultChecked /> Nakit yetmezse eksik tutarı para yatırma olarak kaydet
        </label>
      )}
      <div className="flex items-center gap-3">
        <button disabled={pending} className="rounded-md bg-sky-500 px-4 py-2 font-medium text-white hover:bg-sky-400 disabled:opacity-50">
          {pending ? "Kaydediliyor…" : "Kaydet"}
        </button>
        <Result state={state} />
      </div>
    </form>
  );
}

const CASH_TYPES = [
  ["DEPOSIT", "Para yatırdım"],
  ["WITHDRAW", "Para çektim"],
  ["DIVIDEND", "Temettü"],
  ["WITHHOLDING_TAX", "Stopaj (temettü vergisi)"],
  ["FEE", "Ücret / komisyon"],
  ["INTEREST", "Faiz"],
  ["ADJUST", "Bakiyeyi düzelt"],
  ["OPENING_BALANCE", "Açılış bakiyesi (zaten vardı)"],
] as const;

/** Nakit işlemi (§9.3). */
export function CashForm({ accounts, today }: { accounts: Account[]; today: string }) {
  const [state, action, pending] = useActionState(submitCash, null);
  const [type, setType] = useState<string>("DEPOSIT");
  const form = useKeepOnError(action, state);
  return (
    <form ref={form.ref} onSubmit={form.onSubmit} className="space-y-4 rounded-xl border border-border bg-surface p-5">
      <h2 className="font-medium">Nakit hareketi</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}>
          <span className="text-muted">Tür</span>
          <select name="type" value={type} onChange={(e) => setType(e.target.value)} className={input}>
            {CASH_TYPES.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          <span className="text-muted">Hesap</span>
          <select name="accountId" className={input} defaultValue={accounts[0]?.id}>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          <span className="text-muted">Tarih</span>
          <input name="date" type="date" defaultValue={today} required className={input} />
        </label>
        <label className={label}>
          <span className="text-muted">{type === "ADJUST" ? "Doğru bakiye" : "Tutar"}</span>
          <input name="amount" inputMode="decimal" required className={`${input} num`} />
        </label>
        {(type === "DIVIDEND" || type === "WITHHOLDING_TAX") && (
          <label className={label}>
            <span className="text-muted">Sembol</span>
            <input name="ticker" className={`${input} uppercase`} />
          </label>
        )}
        <label className={label}>
          <span className="text-muted">{type === "ADJUST" ? "Gerekçe (zorunlu)" : "Not"}</span>
          <input name="note" required={type === "ADJUST"} className={input} />
        </label>
      </div>
      {type === "ADJUST" && (
        <>
          <input type="hidden" name="targetBalance" value="on" />
          <p className="text-xs text-muted">Aracı kurumda gördüğün bakiyeyi yaz; fark düzeltme olarak kaydedilir ve kâra sayılmaz.</p>
        </>
      )}
      <div className="flex items-center gap-3">
        <button disabled={pending} className="rounded-md bg-sky-500 px-4 py-2 font-medium text-white hover:bg-sky-400 disabled:opacity-50">
          {pending ? "Kaydediliyor…" : "Kaydet"}
        </button>
        <Result state={state} />
      </div>
    </form>
  );
}
