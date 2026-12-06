import Link from "next/link";
import type { Haber, Ton } from "@/lib/news";

const TON: Record<Ton, string> = {
  olumlu: "border-[var(--up)]/40 bg-[var(--up)]/10 text-up",
  olumsuz: "border-[var(--down)]/40 bg-[var(--down)]/10 text-down",
  nötr: "border-border bg-surface-2 text-muted",
};

/** "12 dk önce", "3 sa önce", "4 Ara" */
export function ne(iso: string, now = Date.now()) {
  const dk = Math.round((now - new Date(iso).getTime()) / 60_000);
  if (dk < 1) return "şimdi";
  if (dk < 60) return `${dk} dk önce`;
  if (dk < 24 * 60) return `${Math.round(dk / 60)} sa önce`;
  return new Date(iso).toLocaleDateString("tr-TR", {
    day: "numeric",
    month: "short",
    timeZone: "Europe/Istanbul",
  });
}

/** Tek haber kartı: kaynak ve zaman, Türkçe başlık (yoksa özgün), ilgili hisseler ve tonları. */
export function HaberKart({ h }: { h: Haber }) {
  const tonOf = (t: string): Ton =>
    h.etiket?.find((e) => e.sembol === t)?.ton ?? "nötr";
  const tonlar = h.ilgili.map(tonOf);
  const kenar = tonlar.includes("olumsuz")
    ? "border-l-[var(--down)]"
    : tonlar.includes("olumlu")
      ? "border-l-[var(--up)]"
      : "border-l-transparent";
  return (
    <a
      href={h.link}
      target="_blank"
      rel="noreferrer noopener"
      className={`flex min-w-0 flex-col gap-1.5 rounded-lg border border-l-[3px] border-border bg-surface-2/40 px-3 py-2.5 hover:bg-surface-2 ${kenar}`}
    >
      <div className="flex items-center justify-between gap-2 text-[11px] text-muted">
        <span className="truncate font-semibold">{h.publisher}</span>
        <span className="shrink-0">{ne(h.time)}</span>
      </div>
      <div className="text-sm font-semibold leading-snug">
        {h.baslik ?? h.title}
      </div>
      {h.ilgili.length > 0 && (
        <div className="mt-auto flex flex-wrap gap-1 pt-0.5">
          {h.ilgili.slice(0, 4).map((t) => (
            <span
              key={t}
              className={`rounded border px-1.5 py-px text-[11px] font-semibold ${TON[tonOf(t)]}`}
            >
              {t}
              {h.etiket ? ` · ${tonOf(t)}` : ""}
            </span>
          ))}
        </div>
      )}
    </a>
  );
}

/** Genel Bakış kartı: son 6 haber (önce elindeki hisselerle ilgili olanlar). */
export function GunHaberleri({ items }: { items: Haber[] }) {
  if (!items.length) return null;
  const benim = items.filter((h) => h.ilgili.length);
  const secili = [
    ...benim.slice(0, 5),
    ...items.filter((h) => !h.ilgili.length).slice(0, 1),
  ]
    .sort((a, b) => (a.time < b.time ? 1 : -1))
    .slice(0, 6);
  const cevrildi = items.some((h) => h.baslik);
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2>Günün haberleri</h2>
          <p className="mt-0.5 text-xs text-muted">
            Elindeki hisseler ve piyasa.{" "}
            {cevrildi
              ? "Başlık çevirisi ve etiketi Claude yazar; fiyat tahmini değildir."
              : "Claude bağlıysa başlıklar Türkçeye çevrilir."}
          </p>
        </div>
        <Link
          href="/haberler"
          className="rounded-full border border-accent/35 bg-accent/10 px-3 py-1 text-xs font-semibold text-accent hover:bg-accent/20"
        >
          Tümü · {items.length}
        </Link>
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {secili.map((h) => (
          <HaberKart key={h.id} h={h} />
        ))}
      </div>
    </section>
  );
}
