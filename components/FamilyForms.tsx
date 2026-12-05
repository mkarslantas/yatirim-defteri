"use client";

import { useActionState, useState } from "react";
import type { FormState } from "@/app/actions";
import {
  submitAccount,
  submitBreak,
  submitCrypto,
  submitDeposit,
  submitFund,
  submitFundPrice,
  submitGold,
  submitGoldPrice,
  submitGoldSpread,
  submitOwner,
  submitRenew,
  submitTransfer,
} from "@/app/family-actions";
import { Result, input, label, useKeepOnError } from "./EntryForms";

export interface AccountChoice {
  id: string;
  name: string;
  kind: string;
  currency: "USD" | "TRY";
  owners: { short: string; color: string }[];
  inScope: boolean;
}

const card = "space-y-4 rounded-xl border border-border bg-surface p-5";
const btn = "rounded-md bg-accent px-4 py-2 font-medium text-accent-fg hover:bg-accent-strong disabled:opacity-50";

function useForm(action: (s: FormState, fd: FormData) => Promise<FormState>) {
  const [state, act, pending] = useActionState(action, null);
  const form = useKeepOnError(act, state);
  return { state, pending, form };
}

function Submit({ pending, text = "Kaydet", state }: { pending: boolean; text?: string; state: FormState }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button disabled={pending} className={btn}>
        {pending ? "Kaydediliyor…" : text}
      </button>
      <Result state={state} />
    </div>
  );
}

/** Sahip rozeti: "Kimin adına: Eşim" (§9.15, yanlış kişiye işlem girmeyi önler). */
export function OwnerChips({ owners }: { owners: { short: string; color: string }[] }) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      {owners.map((o) => (
        <span key={o.short} className="rounded-full border px-2 py-0.5 text-xs" style={{ borderColor: o.color, color: o.color }}>
          {o.short}
        </span>
      ))}
    </span>
  );
}

/** Hesap seçimi zorunlu; kapsamdaki ilk hesapla ön-dolu, seçilenin sahibi görünür. */
function AccountSelect({
  accounts,
  name = "accountId",
  title = "Hesap",
  initialId,
  onChange,
}: {
  accounts: AccountChoice[];
  name?: string;
  title?: string;
  initialId?: string;
  onChange?: (a: AccountChoice | undefined) => void;
}) {
  const first = accounts.find((a) => a.inScope) ?? accounts[0];
  const [id, setId] = useState(initialId ?? first?.id ?? "");
  const cur = accounts.find((a) => a.id === id);
  if (!accounts.length)
    return (
      <p className="text-sm text-amber-300">
        Bu tür için hesap yok.{" "}
        <a href="/hesaplar" className="underline">
          Önce hesap ekleyin
        </a>
        .
      </p>
    );
  return (
    <label className={label}>
      <span className="flex items-center justify-between text-muted">
        {title}
        {cur && (
          <span className="flex items-center gap-1 text-xs">
            Kimin adına: <OwnerChips owners={cur.owners} />
          </span>
        )}
      </span>
      <select
        name={name}
        required
        value={id}
        onChange={(e) => {
          setId(e.target.value);
          onChange?.(accounts.find((a) => a.id === e.target.value));
        }}
        className={input}
      >
        {accounts.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name} ({a.currency === "TRY" ? "₺" : "$"})
          </option>
        ))}
      </select>
    </label>
  );
}

function TypeToggle({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <>
    <input type="hidden" name="type" value={value} />
    <div role="radiogroup" className={`grid gap-1 rounded-lg border border-border bg-background p-1 text-sm`} style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map(([v, l]) => (
        <label key={v} className={`cursor-pointer rounded-md py-1.5 text-center ${value === v ? "bg-surface font-medium" : "text-muted"}`}>
          <input type="radio" value={v} checked={value === v} onChange={() => onChange(v)} className="sr-only" />
          {l}
        </label>
      ))}
    </div>
    </>
  );
}

const TX_TYPES: [string, string][] = [
  ["BUY", "Aldım"],
  ["SELL", "Sattım"],
  ["OPEN", "Zaten vardı"],
];

// ---------------------------------------------------------------- Hesaplar

/** Kişi düzenle (id varsa) ya da yeni kişi ekle. */
export function OwnerForm({ owner, nextColor }: { owner?: { id: string; name: string; short: string; color: string }; nextColor?: string }) {
  const { state, pending, form } = useForm(submitOwner);
  return (
    <form ref={owner ? undefined : form.ref} onSubmit={form.onSubmit} className="grid grid-cols-[1fr_5.5rem_3rem_auto] items-end gap-2">
      {owner && <input type="hidden" name="id" value={owner.id} />}
      <label className={label}>
        <span className="text-muted">İsim</span>
        <input name="name" defaultValue={owner?.name} required placeholder="Ayşe" className={input} />
      </label>
      <label className={label}>
        <span className="text-muted">Kısa ad</span>
        <input name="short" defaultValue={owner?.short} maxLength={12} placeholder="Ayşe" className={input} />
      </label>
      <label className={label}>
        <span className="text-muted">Renk</span>
        <input name="color" type="color" defaultValue={owner?.color ?? nextColor ?? "#34d399"} className="h-10 w-full rounded-md border border-border bg-background p-1" />
      </label>
      <button disabled={pending} className={owner ? "rounded-md border border-border px-3 py-2 text-sm hover:border-seafoam" : btn}>
        {pending ? "…" : owner ? "Kaydet" : "Ekle"}
      </button>
      {state && (
        <div className="col-span-4">
          <Result state={state} />
        </div>
      )}
    </form>
  );
}

export function AccountForm({ owners, kinds, today, defaultOwner }: { owners: { id: string; name: string; short: string }[]; kinds: [string, string][]; today: string; defaultOwner: string }) {
  const { state, pending, form } = useForm(submitAccount);
  const [kind, setKind] = useState("BANK_DEPOSIT");
  const [picked, setPicked] = useState<string[]>([defaultOwner]);
  const who = owners.filter((o) => picked.includes(o.id));
  const prefix = who.length === 1 ? who[0].name : who.length > 1 ? "Ortak" : "Ad";
  return (
    <form ref={form.ref} onSubmit={form.onSubmit} className={card}>
      <h2 className="font-medium">Hesap ekle</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}>
          <span className="text-muted">Tür</span>
          <select name="kind" value={kind} onChange={(e) => setKind(e.target.value)} className={input}>
            {kinds.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <fieldset className={label}>
          <legend className="text-muted">Kimin {who.length > 1 && <span className="text-xs">(eşit pay: %{Math.round(10000 / who.length) / 100})</span>}</legend>
          <div className="flex flex-wrap gap-1.5 pt-1">
            {owners.map((o) => (
              <label key={o.id} className={`cursor-pointer rounded-full border px-3 py-1.5 text-sm ${picked.includes(o.id) ? "border-seafoam text-foreground" : "border-border text-muted"}`}>
                <input
                  type="checkbox"
                  name="owners"
                  value={o.id}
                  checked={picked.includes(o.id)}
                  onChange={(e) => setPicked(e.target.checked ? [...picked, o.id] : picked.filter((x) => x !== o.id))}
                  className="sr-only"
                />
                {o.name}
              </label>
            ))}
          </div>
        </fieldset>
        <label className={label}>
          <span className="text-muted">Ad</span>
          <input name="name" required placeholder={`${prefix} · ${kind === "GOLD" ? "Altın" : kind === "FUND" ? "Fonlar" : kind === "BROKER_US" ? "Aracı Kurum" : kind === "CRYPTO" ? "Binance" : "Ziraat Vadeli"}`} className={input} />
        </label>
        <label className={label}>
          <span className="text-muted">Kurum</span>
          <input name="institution" placeholder={kind === "GOLD" ? "Evde / kasada" : "Ziraat Bankası"} className={input} />
        </label>
        {(kind === "BANK_DEPOSIT" || kind === "CASH") && (
          <label className={label}>
            <span className="text-muted">Para birimi</span>
            <select name="currency" defaultValue="TRY" className={input}>
              <option value="TRY">TL</option>
              <option value="USD">Dolar</option>
            </select>
          </label>
        )}
        <label className={label}>
          <span className="text-muted">Açılış tarihi</span>
          <input name="openedAt" type="date" defaultValue={today} required className={input} />
        </label>
        {kind !== "GOLD" && (
          <label className={label}>
            <span className="text-muted">Hesapta şu an duran nakit (isteğe bağlı)</span>
            <input name="openingCash" inputMode="decimal" placeholder="0" className={`${input} num`} />
          </label>
        )}
      </div>
      <p className="text-xs text-muted">
        Açılış tarihinden önce var olan her şey (nakit, mevduat, altın) &quot;zaten vardı&quot; sayılır: kâr gibi görünmez. Mevduat ve altını hesabı ekledikten sonra
        ilgili sayfadan girin.
      </p>
      <Submit pending={pending} state={state} text="Hesabı ekle" />
    </form>
  );
}

export function TransferForm({ accounts, today }: { accounts: AccountChoice[]; today: string }) {
  const { state, pending, form } = useForm(submitTransfer);
  const first = accounts.find((a) => a.inScope) ?? accounts[0];
  const second = accounts.find((a) => a.id !== first?.id);
  const [from, setFrom] = useState<AccountChoice | undefined>(first);
  const [to, setTo] = useState<AccountChoice | undefined>(second);
  const fx = from && to && from.currency !== to.currency;
  return (
    <form ref={form.ref} onSubmit={form.onSubmit} className={card}>
      <h2 className="font-medium">Aile içi transfer</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <AccountSelect accounts={accounts} name="fromId" title="Nereden" initialId={first?.id} onChange={setFrom} />
        <AccountSelect accounts={accounts} name="toId" title="Nereye" initialId={second?.id} onChange={setTo} />
        <label className={label}>
          <span className="text-muted">Tarih</span>
          <input name="date" type="date" defaultValue={today} required className={input} />
        </label>
        <label className={label}>
          <span className="text-muted">Çıkan tutar {from ? `(${from.currency === "TRY" ? "₺" : "$"})` : ""}</span>
          <input name="amount" inputMode="decimal" required className={`${input} num`} />
        </label>
        {fx && (
          <label className={label}>
            <span className="text-muted">Hedefe geçen tutar ({to!.currency === "TRY" ? "₺" : "$"})</span>
            <input name="toAmount" inputMode="decimal" required className={`${input} num`} />
          </label>
        )}
        <label className={label}>
          <span className="text-muted">Not</span>
          <input name="note" className={input} />
        </label>
      </div>
      <p className="text-xs text-muted">Aile görünümünde transfer kâr ya da para girişi sayılmaz; kişi görünümünde sahipler farklıysa para girişi/çıkışı sayılır.</p>
      <Submit pending={pending} state={state} />
    </form>
  );
}

// ---------------------------------------------------------------- Mevduat

export function DepositForm({ accounts, today }: { accounts: AccountChoice[]; today: string }) {
  const { state, pending, form } = useForm(submitDeposit);
  const [opening, setOpening] = useState(false);
  const [byTerm, setByTerm] = useState(true);
  return (
    <form ref={form.ref} onSubmit={form.onSubmit} className={card}>
      <h2 className="font-medium">Mevduat ekle</h2>
      <TypeToggle
        value={opening ? "OPEN" : "NEW"}
        onChange={(v) => setOpening(v === "OPEN")}
        options={[
          ["NEW", "Yeni açtım"],
          ["OPEN", "Zaten vardı"],
        ]}
      />
      <input type="hidden" name="isOpening" value={opening ? "on" : ""} />
      <p className="text-xs text-muted">
        {opening ? "Kayda başlamadan önce açılmış mevduat: nakitten düşülmez, kâr sayılmaz." : "Anapara hesabın nakdinden düşülür; nakit yoksa para yatırma olarak eklenir."}
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <AccountSelect accounts={accounts} />
        <label className={label}>
          <span className="text-muted">Anapara</span>
          <input name="principal" inputMode="decimal" required placeholder="250.000" className={`${input} num`} />
        </label>
        <label className={label}>
          <span className="text-muted">Yıllık brüt faiz (%)</span>
          <input name="ratePct" inputMode="decimal" required placeholder="42,5" className={`${input} num`} />
        </label>
        <label className={label}>
          <span className="text-muted">Stopaj (%) · boş bırakılırsa vadeye göre</span>
          <input name="withholdingPct" inputMode="decimal" placeholder="17,5" className={`${input} num`} />
        </label>
        <label className={label}>
          <span className="text-muted">Başlangıç</span>
          <input name="startDate" type="date" defaultValue={today} required className={input} />
        </label>
        <label className={label}>
          <span className="flex justify-between text-muted">
            {byTerm ? "Vade (gün)" : "Vade tarihi"}
            <button type="button" onClick={() => setByTerm(!byTerm)} className="text-xs text-seafoam">
              {byTerm ? "tarih gir" : "gün gir"}
            </button>
          </span>
          {byTerm ? (
            <select name="termDays" defaultValue="32" className={input}>
              {[1, 7, 14, 30, 32, 35, 45, 60, 90, 92, 181, 365].map((d) => (
                <option key={d} value={d}>
                  {d === 1 ? "1 gün (günlük kazandıran hesap)" : `${d} gün`}
                </option>
              ))}
            </select>
          ) : (
            <input name="maturityDate" type="date" required className={input} />
          )}
        </label>
        <label className={label}>
          <span className="text-muted">Not</span>
          <input name="note" className={input} />
        </label>
      </div>
      <label className="flex items-center gap-2 text-sm text-muted">
        <input type="checkbox" name="autoRenew" /> Vade sonunda otomatik yenilensin (net tutar yeni anapara olur). Günlük hesap her gün kendiliğinden yenilenir.
      </label>
      <Submit pending={pending} state={state} />
    </form>
  );
}

export function RenewForm({ id, ratePct, withholdingPct, termDays, autoRenew }: { id: number; ratePct: string; withholdingPct: string; termDays: number; autoRenew: boolean }) {
  const { state, pending, form } = useForm(submitRenew);
  const [mode, setMode] = useState("renew");
  return (
    <form ref={form.ref} onSubmit={form.onSubmit} className="space-y-3">
      <input type="hidden" name="id" value={id} />
      <div className="flex gap-4 text-sm">
        <label className="flex items-center gap-1">
          <input type="radio" name="mode" value="renew" checked={mode === "renew"} onChange={() => setMode("renew")} /> Yeni oranla yenile
        </label>
        <label className="flex items-center gap-1">
          <input type="radio" name="mode" value="close" checked={mode === "close"} onChange={() => setMode("close")} /> Kapat, hesaba geçsin
        </label>
      </div>
      {mode === "renew" && (
        <div className="grid grid-cols-3 gap-2">
          <label className={label}>
            <span className="text-muted">Faiz %</span>
            <input name="ratePct" defaultValue={ratePct} inputMode="decimal" className={`${input} num`} />
          </label>
          <label className={label}>
            <span className="text-muted">Stopaj %</span>
            <input name="withholdingPct" defaultValue={withholdingPct} inputMode="decimal" className={`${input} num`} />
          </label>
          <label className={label}>
            <span className="text-muted">Gün</span>
            <input name="termDays" defaultValue={termDays} inputMode="numeric" className={`${input} num`} />
          </label>
          <label className="col-span-3 flex items-center gap-2 text-sm text-muted">
            <input type="checkbox" name="autoRenew" defaultChecked={autoRenew} /> Otomatik yenilensin
          </label>
        </div>
      )}
      <Submit pending={pending} state={state} text={mode === "renew" ? "Yenile" : "Kapat"} />
    </form>
  );
}

export function BreakForm({ id, today, suggested }: { id: number; today: string; suggested: string }) {
  const { state, pending, form } = useForm(submitBreak);
  return (
    <form ref={form.ref} onSubmit={form.onSubmit} className="grid grid-cols-2 gap-2">
      <input type="hidden" name="id" value={id} />
      <label className={label}>
        <span className="text-muted">Tarih</span>
        <input name="date" type="date" defaultValue={today} required className={input} />
      </label>
      <label className={label}>
        <span className="text-muted">Eline geçen tutar</span>
        <input name="amount" inputMode="decimal" placeholder={suggested} required className={`${input} num`} />
      </label>
      <div className="col-span-2">
        <Submit pending={pending} state={state} text="Bozdur" />
      </div>
    </form>
  );
}

// ---------------------------------------------------------------- Altın

export function GoldForm({ accounts, units, today, prices }: { accounts: AccountChoice[]; units: [string, string][]; today: string; prices: Record<string, string> }) {
  const { state, pending, form } = useForm(submitGold);
  const [type, setType] = useState("BUY");
  const [unit, setUnit] = useState(units[1]?.[0] ?? units[0][0]);
  return (
    <form ref={form.ref} onSubmit={form.onSubmit} className={card}>
      <h2 className="font-medium">Altın ekle</h2>
      <TypeToggle value={type} onChange={setType} options={TX_TYPES} />
      {type === "OPEN" && <p className="text-xs text-muted">Evde/kasada zaten olan altın: nakitten düşülmez, kâr sayılmaz. Fiyata bildiğin alış fiyatını yaz; boş bırakırsan seçtiğin tarihin fiyatı kullanılır.</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <AccountSelect accounts={accounts} />
        <label className={label}>
          <span className="text-muted">Tür</span>
          <select name="unit" value={unit} onChange={(e) => setUnit(e.target.value)} className={input}>
            {units.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          <span className="text-muted">Tarih</span>
          <input name="date" type="date" defaultValue={today} required className={input} />
        </label>
        <label className={label}>
          <span className="text-muted">Adet {unit.includes("GRAM") ? "(gram)" : ""}</span>
          <input name="qty" inputMode="decimal" required className={`${input} num`} />
        </label>
        <label className={label}>
          <span className="text-muted">Birim fiyat (₺)</span>
          <input name="price" inputMode="decimal" placeholder={prices[unit] ? `boşsa o günün fiyatı (bugün ${prices[unit]})` : "boşsa o günün fiyatı"} className={`${input} num`} />
        </label>
        <label className={label}>
          <span className="text-muted">Not</span>
          <input name="note" className={input} />
        </label>
      </div>
      <Submit pending={pending} state={state} />
    </form>
  );
}

export function GoldPriceForm({ units, today }: { units: [string, string][]; today: string }) {
  const { state, pending, form } = useForm(submitGoldPrice);
  return (
    <form ref={form.ref} onSubmit={form.onSubmit} className="grid gap-2 sm:grid-cols-4 sm:items-end">
      <label className={label}>
        <span className="text-muted">Tür</span>
        <select name="unit" className={input}>
          {units.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </label>
      <label className={label}>
        <span className="text-muted">Tarih</span>
        <input name="date" type="date" defaultValue={today} className={input} />
      </label>
      <label className={label}>
        <span className="text-muted">Kuyumcu/banka alış fiyatı (₺)</span>
        <input name="price" inputMode="decimal" required className={`${input} num`} />
      </label>
      <Submit pending={pending} state={state} text="Fiyatı kaydet" />
    </form>
  );
}

export function SpreadForm({ current }: { current: string }) {
  const { state, pending, form } = useForm(submitGoldSpread);
  return (
    <form ref={form.ref} onSubmit={form.onSubmit} className="flex flex-wrap items-end gap-2">
      <label className={label}>
        <span className="text-muted">Makas düzeltmesi (%)</span>
        <input name="spread" defaultValue={current} inputMode="decimal" className={`${input} num w-28`} />
      </label>
      <Submit pending={pending} state={state} text="Uygula" />
    </form>
  );
}

// ---------------------------------------------------------------- Fon

/** Kripto işlemi: coin sembolü (BTC, ETH, XAUT…), adet, fiyat boşsa o günün kapanışı. */
export function CryptoForm({ accounts, today, known }: { accounts: AccountChoice[]; today: string; known: string[] }) {
  const { state, pending, form } = useForm(submitCrypto);
  const [type, setType] = useState("BUY");
  return (
    <form ref={form.ref} onSubmit={form.onSubmit} className={card}>
      <h2 className="font-medium">Kripto işlemi</h2>
      <TypeToggle value={type} onChange={setType} options={TX_TYPES} />
      {type === "OPEN" && <p className="text-xs text-muted">Zaten vardı: nakitten düşülmez, kâr sayılmaz. Fiyatı bilmiyorsan boş bırak, seçtiğin günün fiyatı kullanılır.</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <AccountSelect accounts={accounts} />
        <label className={label}>
          <span className="text-muted">Tarih</span>
          <input name="date" type="date" defaultValue={today} required className={input} />
        </label>
        <label className={label}>
          <span className="text-muted">Coin</span>
          <input name="coin" required list="coins" placeholder="BTC, ETH, XAUT…" className={`${input} uppercase`} />
          <datalist id="coins">
            {[...new Set([...known, "BTC", "ETH", "XAUT", "PAXG", "USDT", "SOL", "AVAX"])].map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </label>
        <label className={label}>
          <span className="text-muted">Adet</span>
          <input name="qty" inputMode="decimal" placeholder="bilmiyorsan tutarı yaz" className={`${input} num`} />
        </label>
        <label className={label}>
          <span className="text-muted">Tutar ($ / USDT)</span>
          <input name="amount" inputMode="decimal" placeholder="adet boşsa: ödenen tutar" className={`${input} num`} />
        </label>
        <label className={label}>
          <span className="text-muted">Birim fiyat ($)</span>
          <input name="price" inputMode="decimal" placeholder="boşsa o günün fiyatı" className={`${input} num`} />
        </label>
        <label className={label}>
          <span className="text-muted">Not</span>
          <input name="note" className={input} />
        </label>
      </div>
      <Submit pending={pending} state={state} />
    </form>
  );
}

export function FundForm({ accounts, today, known }: { accounts: AccountChoice[]; today: string; known: { code: string; name: string | null; fundType: string | null }[] }) {
  const { state, pending, form } = useForm(submitFund);
  const [type, setType] = useState("BUY");
  const [code, setCode] = useState("");
  const k = known.find((f) => f.code === code.toUpperCase());
  return (
    <form ref={form.ref} onSubmit={form.onSubmit} className={card}>
      <h2 className="font-medium">Fon işlemi</h2>
      <TypeToggle value={type} onChange={setType} options={TX_TYPES} />
      <div className="grid gap-3 sm:grid-cols-2">
        <AccountSelect accounts={accounts} />
        <label className={label}>
          <span className="text-muted">Tarih</span>
          <input name="date" type="date" defaultValue={today} required className={input} />
        </label>
        <label className={label}>
          <span className="text-muted">Fon kodu (TEFAS)</span>
          <input name="code" required list="fund-codes" value={code} onChange={(e) => setCode(e.target.value)} placeholder="PPF" className={`${input} uppercase`} />
          <datalist id="fund-codes">
            {known.map((f) => (
              <option key={f.code} value={f.code}>
                {f.name ?? ""}
              </option>
            ))}
          </datalist>
        </label>
        {!k && (
          <>
            <label className={label}>
              <span className="text-muted">Fonun adı</span>
              <input name="name" className={input} />
            </label>
            <label className={label}>
              <span className="text-muted">Türü</span>
              <select name="fundType" className={input} defaultValue="Para piyasası">
                {["Para piyasası", "Borçlanma araçları", "Hisse senedi", "Kıymetli maden", "Değişken / karma", "Serbest", "Diğer"].map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
          </>
        )}
        <label className={label}>
          <span className="text-muted">Pay adedi</span>
          <input name="qty" inputMode="decimal" required className={`${input} num`} />
        </label>
        <label className={label}>
          <span className="text-muted">Birim fiyat (₺)</span>
          <input name="price" inputMode="decimal" required placeholder="1,234567" className={`${input} num`} />
        </label>
      </div>
      <Submit pending={pending} state={state} />
    </form>
  );
}

export function FundPriceForm({ code, today }: { code: string; today: string }) {
  const { state, pending, form } = useForm(submitFundPrice);
  return (
    <form ref={form.ref} onSubmit={form.onSubmit} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="code" value={code} />
      <input name="date" type="date" defaultValue={today} className={`${input} w-40`} />
      <input name="price" inputMode="decimal" required placeholder="Fiyat" className={`${input} num w-32`} />
      <button disabled={pending} className="rounded-md border border-border px-3 py-2 text-sm hover:border-seafoam">
        {pending ? "…" : "Güncelle"}
      </button>
      <Result state={state} />
    </form>
  );
}
