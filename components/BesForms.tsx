"use client";

import { useActionState, useState } from "react";
import type { FormState } from "@/app/actions";
import { submitBesContract, submitBesContribution, submitBesSettings, submitBesState, submitBesValue } from "@/app/bes-actions";
import { Result, input, label, useKeepOnError } from "./EntryForms";

const btn = "rounded-md bg-accent px-4 py-2 font-medium text-accent-fg hover:bg-accent-strong disabled:opacity-50";
const ghost = "rounded-md border border-border px-3 py-2 text-sm hover:border-accent disabled:opacity-50";
const tl = (n: number) => `${new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 }).format(n)} ₺`;

function useForm(action: (s: FormState, fd: FormData) => Promise<FormState>) {
  const [state, act, pending] = useActionState(action, null);
  const form = useKeepOnError(act, state);
  return { state, pending, form };
}

function Field({ name, title, hint, ...rest }: { name: string; title: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className={label}>
      <span className="text-muted">{title}</span>
      <input name={name} className={`${input} ${rest.type === "date" ? "" : "num"}`} inputMode={rest.type === "date" ? undefined : "decimal"} {...rest} />
      {hint && <span className="block text-xs text-muted">{hint}</span>}
    </label>
  );
}

export interface BesPerson {
  id: string;
  name: string;
  color: string;
}

/** Var olan sözleşmeyi ekle: bugünkü birikim + ödenen toplam (dökümden ya da AgeSA uygulamasından). */
export function BesContractForm({ people, today, initialOwner }: { people: BesPerson[]; today: string; initialOwner?: string }) {
  const { state, pending, form } = useForm(submitBesContract);
  const [who, setWho] = useState(initialOwner ?? people[0]?.id ?? "");
  return (
    <form ref={form.ref} onSubmit={form.onSubmit} className="grid gap-4 sm:grid-cols-2">
      <fieldset className="space-y-1 text-sm sm:col-span-2">
        <legend className="text-muted">Kimin sözleşmesi</legend>
        <div className="flex flex-wrap gap-1.5">
          {people.map((x) => (
            <label key={x.id} className="cursor-pointer rounded-full border border-border px-3 py-1.5" style={who === x.id ? { borderColor: x.color, color: x.color } : undefined}>
              <input type="radio" name="ownerId" value={x.id} checked={who === x.id} onChange={() => setWho(x.id)} className="sr-only" />
              {x.name}
            </label>
          ))}
        </div>
      </fieldset>
      <Field name="startDate" title="Sisteme giriş tarihi" type="date" required hint="Hak ediş buna göre hesaplanır" />
      <Field name="asOf" title="Birikimin tarihi" type="date" defaultValue={today} required hint="Aşağıdaki tutarların geçerli olduğu gün" />
      <Field name="ownValue" title="Birikimin (kendi katkın)" placeholder="0" hint="Katılımcı birikimi, getirisiyle" />
      <Field name="ownPaid" title="Ödediğin katkı payı toplamı" placeholder="0" hint="Boşsa birikimle aynı sayılır" />
      <Field name="stateValue" title="Devlet katkısı birikimi" placeholder="0" />
      <Field name="statePaid" title="Yatan devlet katkısı toplamı" placeholder="0" hint="Boşsa birikimle aynı sayılır" />
      <Field name="monthlyAmount" title="Aylık katkı payı" placeholder="ör. 2.000" />
      <Field name="birthYear" title="Doğum yılı" placeholder="ör. 1980" hint="56 yaş koşulu için (isteğe bağlı)" />
      <Field name="institution" title="Şirket" defaultValue="AgeSA" type="text" />
      <Field name="contractNo" title="Sözleşme no (isteğe bağlı)" type="text" />
      <Field name="name" title="Hesap adı (isteğe bağlı)" type="text" hint="Boşsa “Kişi · AgeSA BES” olur" />
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <button disabled={pending} className={btn}>
          {pending ? "Kaydediliyor…" : "Sözleşmeyi ekle"}
        </button>
        <Result state={state} />
      </div>
    </form>
  );
}

/** Tek dokunuşla aylık katkı: sözleşmedeki aylık tutar + tahmini devlet katkısı. */
export function BesPay({ accountId, monthly, today, stateRate }: { accountId: string; monthly: number | null; today: string; stateRate: number }) {
  const { state, pending, form } = useForm(submitBesContribution);
  const [open, setOpen] = useState(!monthly);
  return (
    <form ref={form.ref} onSubmit={form.onSubmit} className="space-y-2">
      <input type="hidden" name="accountId" value={accountId} />
      {!open && (
        <>
          <input type="hidden" name="date" value={today} />
          <input type="hidden" name="withState" value="on" />
        </>
      )}
      {open && (
        <div className="grid gap-2 sm:grid-cols-3">
          <Field name="amount" title="Katkı payı" defaultValue={monthly ? String(monthly).replace(".", ",") : ""} required />
          <Field name="date" title="Tarih" type="date" defaultValue={today} required />
          <Field name="stateAmount" title="Devlet katkısı" placeholder={`boşsa %${stateRate * 100} tahmini`} />
          <label className="flex items-center gap-2 text-sm text-muted sm:col-span-3">
            <input type="checkbox" name="withState" defaultChecked /> Devlet katkısını tahmini ekle (tutar boşsa)
          </label>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button disabled={pending} className={btn}>
          {pending ? "Kaydediliyor…" : open ? "Katkıyı kaydet" : `Bu ayın katkısını öde · ${tl(monthly!)}`}
        </button>
        {monthly && (
          <button type="button" onClick={() => setOpen(!open)} className="text-xs text-muted hover:text-foreground">
            {open ? "Tek dokunuşa dön" : "Başka tutar / tarih"}
          </button>
        )}
        <Result state={state} />
      </div>
      {!open && <p className="text-xs text-muted">+ tahmini devlet katkısı {tl((monthly ?? 0) * stateRate)} (%{stateRate * 100}). Gerçek tutar dökümle düzelir.</p>}
    </form>
  );
}

/** Şirketin bildirdiği birikim: getiri buradan doğar. */
export function BesValueForm({ accountId, today }: { accountId: string; today: string }) {
  const { state, pending, form } = useForm(submitBesValue);
  return (
    <form ref={form.ref} onSubmit={form.onSubmit} className="space-y-2">
      <input type="hidden" name="accountId" value={accountId} />
      <div className="grid gap-2 sm:grid-cols-3">
        <Field name="ownValue" title="Birikimin (kendi)" required />
        <Field name="stateValue" title="Devlet katkısı birikimi" />
        <Field name="date" title="Tarih" type="date" defaultValue={today} required />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button disabled={pending} className={ghost}>
          {pending ? "…" : "Birikimi güncelle"}
        </button>
        <Result state={state} />
      </div>
    </form>
  );
}

export function BesStateForm({ accountId, today }: { accountId: string; today: string }) {
  const { state, pending, form } = useForm(submitBesState);
  return (
    <form ref={form.ref} onSubmit={form.onSubmit} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="accountId" value={accountId} />
      <input name="amount" inputMode="decimal" required placeholder="Tutar" className={`${input} num w-32`} />
      <input name="date" type="date" defaultValue={today} className={`${input} w-40`} />
      <button disabled={pending} className={ghost}>
        {pending ? "…" : "Devlet katkısı ekle"}
      </button>
      <Result state={state} />
    </form>
  );
}

export function BesSettingsForm({
  accountId,
  startDate,
  monthly,
  birthYear,
  contractNo,
}: {
  accountId: string;
  startDate: string;
  monthly: string | null;
  birthYear: number | null;
  contractNo: string | null;
}) {
  const { state, pending, form } = useForm(submitBesSettings);
  return (
    <form ref={form.ref} onSubmit={form.onSubmit} className="space-y-2">
      <input type="hidden" name="accountId" value={accountId} />
      <div className="grid gap-2 sm:grid-cols-2">
        <Field name="startDate" title="Sisteme giriş" type="date" defaultValue={startDate} required />
        <Field name="monthlyAmount" title="Aylık katkı" defaultValue={monthly?.replace(".", ",") ?? ""} />
        <Field name="birthYear" title="Doğum yılı" defaultValue={birthYear ?? ""} />
        <Field name="contractNo" title="Sözleşme no" type="text" defaultValue={contractNo ?? ""} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button disabled={pending} className={ghost}>
          {pending ? "…" : "Kaydet"}
        </button>
        <Result state={state} />
      </div>
    </form>
  );
}
