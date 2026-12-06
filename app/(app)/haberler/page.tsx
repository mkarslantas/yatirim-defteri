import Link from "next/link";
import { HaberKart } from "@/components/Haberler";
import { getDb } from "@/lib/db/client";
import { heldByWeight, readNews } from "@/lib/news";

export const metadata = { title: "Haberler" };
export const dynamic = "force-dynamic";

/** Son 3 günün haberleri; hisseye göre süzülür (?sembol=NVDA, ?sembol=piyasa). */
export default async function HaberlerPage({
  searchParams,
}: {
  searchParams: Promise<{ sembol?: string }>;
}) {
  const { sembol } = await searchParams;
  const db = getDb();
  const all = readNews(db);
  const held = heldByWeight(db);
  const say = new Map<string, number>();
  for (const h of all)
    for (const t of h.ilgili) say.set(t, (say.get(t) ?? 0) + 1);
  const piyasa = all.filter((h) => !h.ilgili.length).length;
  const items = !sembol
    ? all
    : sembol === "piyasa"
      ? all.filter((h) => !h.ilgili.length)
      : all.filter((h) => h.ilgili.includes(sembol));
  const chip = (href: string, label: string, on: boolean) => (
    <Link
      key={href}
      href={href}
      className={`shrink-0 rounded-full border px-3 py-1 text-xs ${on ? "border-accent bg-accent font-semibold text-accent-fg" : "border-border text-muted hover:text-foreground"}`}
    >
      {label}
    </Link>
  );

  if (!all.length)
    return (
      <p className="rounded-lg border border-border bg-surface p-6 text-sm text-muted">
        Henüz haber yok. Arka plandaki görev başlıkları yarım saatte bir çeker;
        elle çekmek için Mac&apos;te Terminal&apos;de <code>pnpm haberler</code>{" "}
        çalıştırabilirsin.
      </p>
    );

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        Elindeki hisselerin ve genel piyasanın son 3 günlük haberleri, yeniden
        eskiye. Başlık çevirisi ve olumlu/olumsuz etiketi Claude yazar; yatırım
        tavsiyesi ya da fiyat tahmini değildir. Başlığa dokununca haber
        kaynağında açılır.
      </p>
      <nav className="flex flex-wrap gap-1.5">
        {chip("/haberler", `Tümü · ${all.length}`, !sembol)}
        {held
          .filter((t) => say.has(t))
          .map((t) =>
            chip(`/haberler?sembol=${t}`, `${t} · ${say.get(t)}`, sembol === t),
          )}
        {piyasa > 0 &&
          chip(
            "/haberler?sembol=piyasa",
            `Piyasa · ${piyasa}`,
            sembol === "piyasa",
          )}
      </nav>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {items.map((h) => (
          <HaberKart key={h.id} h={h} />
        ))}
      </div>
    </div>
  );
}
