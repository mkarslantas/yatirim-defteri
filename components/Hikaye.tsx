"use client";

import { useEffect, useRef, useState } from "react";

export interface Sayfa {
  key: string;
  /** Üstteki küçük başlık */
  baslik: string;
  color: string;
  icerik: React.ReactNode;
}

/**
 * Yıl özetinin sayfaları: telefonda hikâye gibi kaydırılır (parmakla, kenara dokunarak ya da ok tuşlarıyla),
 * istenirse hepsi yan yana açılır. Sayılar okunabilsin diye kendiliğinden ilerlemez.
 */
export function Hikaye({ sayfalar }: { sayfalar: Sayfa[] }) {
  const [i, setI] = useState(0);
  const [hepsi, setHepsi] = useState(false);
  const x0 = useRef<number | null>(null);
  const son = sayfalar.length - 1;
  const git = (n: number) => setI((k) => Math.max(0, Math.min(son, k + n)));

  useEffect(() => {
    if (hepsi) return;
    const h = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
      if (e.key === "ArrowRight") setI((k) => Math.min(son, k + 1));
      if (e.key === "ArrowLeft") setI((k) => Math.max(0, k - 1));
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [hepsi, son]);

  const degistir = (
    <button type="button" onClick={() => setHepsi(!hepsi)} className="text-sm text-seafoam">
      {hepsi ? "Hikâye olarak göster" : "Hepsini yan yana göster"}
    </button>
  );
  if (hepsi)
    return (
      <div className="space-y-4">
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3 min-[2000px]:grid-cols-4">
          {sayfalar.map((s) => (
            <Kart key={s.key} s={s} className="min-h-[24rem]" />
          ))}
        </div>
        {degistir}
      </div>
    );

  return (
    <div className="mx-auto max-w-md space-y-4">
      <div className="flex gap-1" role="group" aria-label="Sayfalar">
        {sayfalar.map((s, n) => (
          <button key={s.key} type="button" onClick={() => setI(n)} aria-label={`${n + 1}. sayfa: ${s.baslik}`} aria-current={n === i} className="flex-1 py-2">
            <span className={`block h-1 rounded-full ${n <= i ? "bg-foreground" : "bg-border"}`} />
          </button>
        ))}
      </div>
      <div
        className="touch-pan-y"
        onPointerDown={(e) => (x0.current = e.clientX)}
        onPointerCancel={() => (x0.current = null)}
        onPointerUp={(e) => {
          const d = x0.current == null ? 0 : e.clientX - x0.current;
          x0.current = null;
          if (Math.abs(d) > 40) return git(d < 0 ? 1 : -1);
          if (Math.abs(d) > 8 || (e.target as HTMLElement).closest("a")) return;
          const r = e.currentTarget.getBoundingClientRect();
          git(e.clientX - r.left < r.width * 0.33 ? -1 : 1);
        }}
      >
        <Kart key={sayfalar[i].key} s={sayfalar[i]} className="hikaye-gir min-h-[max(21rem,calc(100svh-28rem))] md:min-h-[min(34rem,68svh)] cursor-pointer select-none" />
      </div>
      <div className="flex items-center justify-between gap-3">
        <button type="button" onClick={() => git(-1)} disabled={i === 0} className="rounded-md border border-border px-3 py-1.5 text-sm disabled:opacity-40">
          ‹ Geri
        </button>
        {degistir}
        <button type="button" onClick={() => git(1)} disabled={i === son} className="rounded-md border border-border px-3 py-1.5 text-sm disabled:opacity-40">
          İleri ›
        </button>
      </div>
    </div>
  );
}

function Kart({ s, className }: { s: Sayfa; className: string }) {
  return (
    <article
      className={`flex flex-col rounded-2xl border p-6 sm:p-7 ${className}`}
      style={{
        borderColor: `color-mix(in srgb, ${s.color} 30%, var(--border))`,
        background: `linear-gradient(160deg, color-mix(in srgb, ${s.color} 26%, var(--surface)) 0%, var(--surface) 62%)`,
      }}
    >
      <h2 className="etiket" style={{ color: s.color }}>
        {s.baslik}
      </h2>
      <div className="flex flex-1 flex-col justify-center gap-4 py-5">{s.icerik}</div>
    </article>
  );
}
