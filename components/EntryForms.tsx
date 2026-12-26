"use client";

import { startTransition, useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import { submitCash, submitTransaction, type FormState } from "@/app/actions";
import { TickerInput } from "./TickerInput";

interface Account {
  id: string;
  name: string;
  currency: "USD" | "TRY";
}

export const input = "w-full rounded-md border border-border bg-background px-3 py-2 outline-none focus:border-seafoam";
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
export interface Person {
  id: string;
  name: string;
  short: string;
  color: string;
  /** Kişinin tek sahipli hisse hesapları */
  accounts: { id: string; name: string }[];
}

/**
 * Kimin adına (§9.15): kişi ekranındaysan kişi sabittir, seçim gerekmez. Kişinin tek hisse hesabı
 * varsa o kullanılır; hiç yoksa ilk işlemde otomatik açılır; birden çoksa hesap sorulur.
 */
export function PersonPicker({ people, fixedOwner }: { people: Person[]; fixedOwner?: string }) {
  const [who, setWho] = useState(fixedOwner ?? people[0]?.id ?? "");
  const p = people.find((x) => x.id === who);
  return (
    <div className="space-y-2 sm:col-span-2">
      {fixedOwner && p ? (
        <p className="text-sm text-muted">
          Kimin adına:{" "}
          <span className="rounded-full border px-2 py-0.5 text-xs" style={{ borderColor: p.color, color: p.color }}>
            {p.name}
          </span>
        </p>
      ) : (
        <fieldset className="space-y-1 text-sm">
          <legend className="text-muted">Kimin adına</legend>
          <div className="flex flex-wrap gap-1.5">
            {people.map((x) => (
              <label key={x.id} className="cursor-pointer rounded-full border px-3 py-1.5" style={who === x.id ? { borderColor: x.color, color: x.color } : undefined}>
                <input type="radio" name="person" value={x.id} checked={who === x.id} onChange={() => setWho(x.id)} className="sr-only" />
                {x.name}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <input type="hidden" name="ownerId" value={who} />
      {p && p.accounts.length === 1 && <input type="hidden" name="accountId" value={p.accounts[0].id} />}
      {p && p.accounts.length === 0 && <p className="text-xs text-muted">{p.name} için ilk hissede &quot;{p.name} · ABD Hisse&quot; hesabı kendiliğinden açılır.</p>}
      {p && p.accounts.length > 1 && (
        <label className={label}>
          <span className="text-muted">Hesap</span>
          <select key={p.id} name="accountId" className={input} defaultValue={p.accounts[0].id}>
            {p.accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}

export function TransactionForm({ people, fixedOwner, pockets, today, ticker }: { people: Person[]; fixedOwner?: string; pockets: { id: string; name: string }[]; today: string; ticker?: string }) {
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
            <input type="radio" value={v} checked={type === v} onChange={() => setType(v)} className="sr-only" />
            {l}
          </label>
        ))}
      </div>
      {/* Tür gizli alanda: form sıfırlanınca seçili tür (ör. art arda "Zaten vardı") korunur */}
      <input type="hidden" name="type" value={type} />
      {type === "OPEN" && (
        <p className="text-xs text-muted">Bu hisse kayda başlamadan önce de vardı: nakitten düşülmez, performansta kâr sayılmaz.</p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <PersonPicker people={people} fixedOwner={fixedOwner} />
        <label className={label}>
          <span className="text-muted">Tarih</span>
          <TradeDateInput defaultValue={today} />
        </label>
        <label className={label}>
          <span className="text-muted">Sembol</span>
          <TickerInput defaultValue={ticker ?? ""} className={`${input} uppercase`} />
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
        <button disabled={pending} className="rounded-md bg-accent px-4 py-2 font-medium text-accent-fg hover:bg-accent-strong disabled:opacity-50">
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
          <span className="text-muted">{type === "ADJUST" ? "Doğru bakiye (mevduat hariç)" : "Tutar"}</span>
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
          <p className="text-xs text-muted">Aracı kurumda ya da bankada gördüğün serbest bakiyeyi yaz (vadeli mevduattaki para hariç); fark düzeltme olarak kaydedilir ve kâra sayılmaz.</p>
        </>
      )}
      <div className="flex items-center gap-3">
        <button disabled={pending} className="rounded-md bg-accent px-4 py-2 font-medium text-accent-fg hover:bg-accent-strong disabled:opacity-50">
          {pending ? "Kaydediliyor…" : "Kaydet"}
        </button>
        <Result state={state} />
      </div>
    </form>
  );
}

/** Borsa işlemi tarihi: hafta sonu ya da ileri tarih seçilince yanlış girişe karşı uyarır (kaydı engellemez). */
export function TradeDateInput({ defaultValue }: { defaultValue: string }) {
  const [v, setV] = useState(defaultValue);
  const d = v ? new Date(`${v}T12:00:00Z`) : null;
  const day = d && !Number.isNaN(d.getTime()) ? d.getUTCDay() : null;
  const todayIso = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
  const note = day === 0 || day === 6 ? "Hafta sonu: ABD borsası kapalı, tarihi kontrol et." : v > todayIso ? "İleri bir tarih seçildi." : null;
  return (
    <>
      <input name="date" type="date" value={v} onChange={(e) => setV(e.target.value)} required className={input} />
      {note && <span className="block text-xs text-amber-300">{note}</span>}
    </>
  );
}
