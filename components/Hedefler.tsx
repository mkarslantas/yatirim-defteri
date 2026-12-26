"use client";

import Link from "next/link";
import { useActionState, useMemo, useState, useTransition } from "react";
import { Area, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { deleteGoalAction, saveGoalAction, saveGoalMonthly } from "@/app/goal-actions";
import { DeleteButton } from "@/components/DeleteButton";
import { Icon, type IconName } from "@/components/nav-items";
import { GOAL_TARGET_PROB } from "@/config/goals";
import { money, moneyShort, pct } from "@/lib/format";
import { fan, makePaths, neededMonthly, successRate, type Mix } from "@/lib/goal-math";
import { toTrInput } from "@/lib/number-input";

type Ccy = "TRY" | "USD";

export interface GoalCardData {
  id: number;
  name: string;
  icon: string;
  currency: Ccy;
  target: number;
  current: number | null;
  monthly: number;
  months: number;
  /** YYYY-MM-DD */
  today: string;
  targetDate: string;
  mix: Mix;
  pace: number | null;
  /** "Metehan · BES" gibi */
  source: string;
  color: string | null;
  shared: boolean;
}

const AYLAR = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
const ayAdi = (today: string, n: number) => {
  const t = Number(today.slice(0, 4)) * 12 + Number(today.slice(5, 7)) - 1 + n;
  return `${AYLAR[t % 12]} ${Math.floor(t / 12)}`;
};
const sure = (m: number) => (m < 12 ? `${m} ay` : `${Math.floor(m / 12)} yıl${m % 12 ? ` ${m % 12} ay` : ""}`);

/** Kaydırıcı adımı: hedefin büyüklüğüne göre yuvarlak bir sayı */
function adim(max: number) {
  const p = 10 ** Math.floor(Math.log10(Math.max(1, max / 100)));
  return [1, 2.5, 5, 10].map((k) => k * p).find((s) => max / s <= 100) ?? 10 * p;
}

export function HedefKarti({ d }: { d: GoalCardData }) {
  const [aylik, setAylik] = useState(d.monthly);
  const [hata, setHata] = useState<string | null>(null);
  const [kayit, basla] = useTransition();
  const start = d.current ?? 0;
  const ulasti = start >= d.target;
  const { r, vol } = d.mix;
  const paths = useMemo(() => makePaths({ r, vol }, d.months), [r, vol, d.months]);
  const gerek = useMemo(() => neededMonthly(paths, start, d.target, GOAL_TARGET_PROB), [paths, start, d.target]);
  const oran = successRate(paths, start, aylik, d.target);
  const noktalar = useMemo(() => fan(paths, start, aylik).map((p) => ({ ...p, band: [p.low, p.high] as [number, number] })), [paths, start, aylik]);
  const son = noktalar[noktalar.length - 1];
  const ham = Math.max((gerek ?? 0) * 2, d.monthly * 1.5, d.target / Math.max(12, d.months), 1);
  const step = adim(ham);
  const max = Math.ceil(ham / step) * step;
  const ilerleme = Math.min(1, start / d.target);
  const ton = oran >= 0.75 ? "var(--up)" : oran >= 0.5 ? "var(--amber)" : "var(--down)";
  const degisti = Math.round(aylik) !== Math.round(d.monthly);

  return (
    <section className="space-y-4 rounded-xl border border-border bg-surface p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="nav-tile !h-10 !w-10" style={{ "--c": d.color ?? "var(--accent)" } as React.CSSProperties}>
            <Icon name={d.icon as IconName} className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h2 className="truncate">{d.name}</h2>
            <p className="text-xs text-muted">
              {d.source} · {d.months > 0 ? `${ayAdi(d.targetDate, 0)}, ${sure(d.months)} kaldı` : "süresi doldu"}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <Link href={`/hedefler?duzenle=${d.id}`} className="text-xs text-muted hover:text-foreground">
            Düzenle
          </Link>
          <form action={deleteGoalAction}>
            <input type="hidden" name="id" value={d.id} />
            <DeleteButton />
          </form>
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
          <span className="num">
            {d.current == null ? "Değer kaydı yok" : money(start, d.currency, 0)} <span className="text-muted">/ {money(d.target, d.currency, 0)}</span>
          </span>
          <span className="num font-semibold">{pct(ilerleme, 0)}</span>
        </div>
        <div className="h-2.5 overflow-hidden rounded-full bg-background">
          <div className="h-full rounded-full" style={{ width: `${ilerleme * 100}%`, background: d.color ?? "var(--accent)" }} />
        </div>
        {d.shared && <p className="text-xs text-amber-300">Aynı birikim birden çok hedefe sayılıyor: toplam pay %100&apos;ü geçiyor. Düzenle&apos;den payları bölebilirsin.</p>}
      </div>

      {ulasti ? (
        <p className="rounded-lg border border-up/30 bg-up/10 px-4 py-3 font-medium text-up">Hedefe ulaştınız. Kutlu olsun!</p>
      ) : d.months < 1 ? (
        <p className="rounded-lg border border-border px-4 py-3 text-sm text-muted">Hedef tarihi geçti. Düzenle&apos;den yeni bir tarih verebilirsin.</p>
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <div className="space-y-3">
              <div>
                <div className="etiket">Bu tempoyla ulaşma olasılığı</div>
                <div className="num text-4xl font-extrabold tracking-tight" style={{ color: ton }} aria-live="polite">
                  {oran > 0.99 ? ">%99" : oran < 0.01 ? "<%1" : pct(oran, 0)}
                </div>
              </div>
              <label className="block space-y-1.5 text-sm">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="text-muted">Aylık birikim</span>
                  <span className="num font-semibold">{money(aylik, d.currency, 0)}</span>
                </span>
                <input type="range" min={0} max={max} step={step} value={aylik} onChange={(e) => setAylik(Number(e.target.value))} className="w-full accent-[var(--accent)]" />
              </label>
              <p className="text-sm text-muted">
                {gerek === 0 ? (
                  "Hiç eklemeden de olasılık %80 ya da üstünde."
                ) : (
                  <>
                    %80 olasılık için ayda <b className="num text-foreground">{money(Math.ceil((gerek ?? 0) / step) * step, d.currency, 0)}</b> gerekir.
                  </>
                )}
                {d.pace != null && d.pace > 0 && (
                  <>
                    {" "}
                    Son 12 ayda ortalama <span className="num">{money(d.pace, d.currency, 0)}</span> eklendi.
                  </>
                )}
              </p>
              {degisti && (
                <button
                  type="button"
                  disabled={kayit}
                  onClick={() => basla(async () => setHata(await saveGoalMonthly(d.id, aylik)))}
                  className="rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-accent-fg disabled:opacity-60"
                >
                  {kayit ? "Kaydediliyor…" : "Bu tempoyu kaydet"}
                </button>
              )}
              {hata && <p className="text-sm text-down">{hata}</p>}
            </div>
            <div className="min-w-0">
              <div className="h-52">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={noktalar} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                    <XAxis
                      dataKey="month"
                      type="number"
                      domain={[0, d.months]}
                      tickFormatter={(m: number) => ayAdi(d.today, Math.round(m))}
                      tick={{ fill: "var(--muted)", fontSize: 11 }}
                      minTickGap={40}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis domain={[0, (m: number) => Math.max(m, d.target) * 1.05]} tickFormatter={(v: number) => moneyShort(v, d.currency)} tick={{ fill: "var(--muted)", fontSize: 11 }} width={78} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{ background: "var(--surface-2)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }}
                      labelFormatter={(m) => ayAdi(d.today, Number(m))}
                      formatter={(v, name) =>
                        Array.isArray(v) ? [`${moneyShort(Number(v[0]), d.currency)} – ${moneyShort(Number(v[1]), d.currency)}`, "10 yoldan 8'i"] : [money(Number(v), d.currency, 0), name === "mid" ? "Orta yol" : String(name)]
                      }
                    />
                    <Area dataKey="band" stroke="none" fill="var(--accent)" fillOpacity={0.18} isAnimationActive={false} />
                    <Line dataKey="mid" stroke="var(--accent)" strokeWidth={2.5} dot={false} isAnimationActive={false} />
                    <ReferenceLine y={d.target} stroke="var(--amber)" strokeDasharray="5 4" label={{ value: "Hedef", fill: "var(--amber)", fontSize: 11, position: "insideTopLeft" }} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
              <p className="mt-1 text-xs text-muted">
                Hedef günü orta yol {moneyShort(son.mid, d.currency)}; kötü giderse {moneyShort(son.low, d.currency)}, iyi giderse {moneyShort(son.high, d.currency)}.
              </p>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

const input = "w-full rounded-md border border-border bg-background px-3 py-2 text-sm";
const IKONLAR: { key: string; label: string }[] = [
  { key: "target", label: "Genel" },
  { key: "home", label: "Ev" },
  { key: "school", label: "Okul" },
  { key: "car", label: "Araba" },
  { key: "plane", label: "Seyahat" },
  { key: "umbrella", label: "Emeklilik" },
];

export interface GoalFormValues {
  id: number;
  name: string;
  icon: string;
  target: string;
  currency: string;
  targetDate: string;
  scope: string;
  basis: string;
  sharePct: number;
  monthly: string;
}

export function HedefFormu({ owners, classes, minDate, edit }: { owners: { id: string; short: string }[]; classes: { key: string; label: string }[]; minDate: string; edit: GoalFormValues | null }) {
  const [state, action, pending] = useActionState(saveGoalAction, { error: null });
  // Denetimli alanlar: hata dönünce React formu sıfırlar, yazılanlar kaybolmasın
  const [v, setV] = useState({
    name: edit?.name ?? "",
    icon: edit?.icon ?? "target",
    target: edit ? toTrInput(edit.target) : "",
    currency: edit?.currency ?? "TRY",
    targetDate: edit?.targetDate ?? "",
    scope: edit?.scope ?? "family",
    basis: edit?.basis ?? "all",
    sharePct: String(edit?.sharePct ?? 100),
    monthly: edit && Number(edit.monthly) ? toTrInput(edit.monthly) : "",
  });
  const f = (k: keyof typeof v) => ({ name: k, value: v[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value }) });
  return (
    <form action={action} className="space-y-4 rounded-xl border border-border bg-surface p-5">
      <h2>{edit ? "Hedefi düzenle" : "Yeni hedef"}</h2>
      {edit && <input type="hidden" name="id" value={edit.id} />}
      <input type="hidden" name="icon" value={v.icon} />
      <div role="group" aria-label="Hedef türü" className="flex flex-wrap gap-2">
        {IKONLAR.map((i) => (
          <button
            key={i.key}
            type="button"
            aria-pressed={v.icon === i.key}
            onClick={() => setV({ ...v, icon: i.key })}
            className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm ${v.icon === i.key ? "border-accent text-foreground" : "border-border text-muted hover:text-foreground"}`}
          >
            <Icon name={i.key as IconName} className="h-4 w-4" />
            {i.label}
          </button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Alan ad="Hedefin adı">
          <input {...f("name")} required maxLength={60} placeholder="ör. Üniversite" className={input} />
        </Alan>
        <Alan ad="Tutar (bugünün parasıyla)">
          <span className="flex gap-2">
            <input {...f("target")} required inputMode="decimal" placeholder="ör. 2.500.000" className={`${input} num min-w-0`} />
            <select {...f("currency")} aria-label="Para birimi" className={`${input} !w-16 shrink-0`}>
              <option value="TRY">₺</option>
              <option value="USD">$</option>
            </select>
          </span>
        </Alan>
        <Alan ad="Ne zamana">
          <input {...f("targetDate")} type="date" required min={minDate} className={input} />
        </Alan>
        <Alan ad="Aylık birikim (istersen)">
          <input {...f("monthly")} inputMode="decimal" placeholder="ör. 15.000" className={`${input} num`} />
        </Alan>
        <Alan ad="Kimin birikimi">
          <select {...f("scope")} className={input}>
            <option value="family">Aile</option>
            {owners.map((o) => (
              <option key={o.id} value={`owner:${o.id}`}>
                {o.short}
              </option>
            ))}
          </select>
        </Alan>
        <Alan ad="Hangi birikim sayılsın">
          <select {...f("basis")} className={input}>
            <option value="all">Tüm birikim</option>
            {classes.map((c) => (
              <option key={c.key} value={c.key}>
                Yalnız {c.label}
              </option>
            ))}
          </select>
        </Alan>
        <Alan ad="Bu hedefe ayrılan pay (%)">
          <input {...f("sharePct")} type="number" min={1} max={100} required className={`${input} num`} />
        </Alan>
      </div>
      {state.error && <p className="text-sm text-down">{state.error}</p>}
      <div className="flex items-center gap-4">
        <button type="submit" disabled={pending} className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-fg disabled:opacity-60">
          {pending ? "Kaydediliyor…" : edit ? "Değişikliği kaydet" : "Hedefi ekle"}
        </button>
        {edit && (
          <Link href="/hedefler" className="text-sm text-muted hover:text-foreground">
            Vazgeç
          </Link>
        )}
      </div>
    </form>
  );
}

function Alan({ ad, children }: { ad: string; children: React.ReactNode }) {
  return (
    <label className="block min-w-0 space-y-1 text-sm">
      <span className="text-muted">{ad}</span>
      {children}
    </label>
  );
}
