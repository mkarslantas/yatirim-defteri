"use client";

import { useState, useTransition } from "react";
import { commitImageRows, readImage, type ReadState } from "@/app/ai-actions";
import { toTrInput } from "@/lib/number-input";
import { PersonPicker, input, label, type Person } from "./EntryForms";

interface Row {
  keep: boolean;
  ticker: string;
  type: "BUY" | "SELL" | "OPEN";
  qty: string;
  price: string;
  fee: string;
  date: string;
  dup: boolean;
}

// 1e-7 gibi küçük sayılar da ondalık yazılsın
const tr = (n: number) => toTrInput(Math.abs(n) < 1e-6 && n !== 0 ? n.toFixed(12) : n);
const cell = "w-full min-w-0 rounded border border-border bg-background px-2 py-1 text-sm outline-none focus:border-seafoam";

/** Görüntüden işlem ekleme (§10): oku → düzenle → onayla. Onaysız hiçbir şey kaydedilmez. */
export function ImageImport({ people, fixedOwner, pockets, today, configured }: { people: Person[]; fixedOwner?: string; pockets: { id: string; name: string }[]; today: string; configured: boolean }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [info, setInfo] = useState<Extract<ReadState, { ok: true }>["result"] | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [reading, startRead] = useTransition();
  const [saving, startSave] = useTransition();

  if (!configured)
    return (
      <div className="rounded-xl border border-border bg-surface p-5 text-sm text-muted">
        Görüntüden okuma için Claude bağlantısı gerekiyor. Mac&apos;te Terminal&apos;de <code>ant auth login</code> ile oturum aç (ya da <code>.env.local</code> dosyasına <code>ANTHROPIC_API_KEY=…</code> ekle) ve uygulamayı yeniden başlat.
      </div>
    );

  const onRead = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setMsg(null);
    startRead(async () => {
      const r = await readImage(fd);
      if (!r.ok) return setMsg({ ok: false, text: r.message });
      setInfo(r.result);
      const asOpen = r.result.kind === "positions";
      setRows(
        r.result.rows.map((x) => ({
          keep: !x.dup,
          ticker: x.ticker,
          type: asOpen ? "OPEN" : x.side,
          qty: tr(x.qty),
          price: tr(x.price),
          fee: tr(x.fee ?? 0),
          date: x.date ?? (asOpen ? today : ""),
          dup: x.dup,
        })),
      );
      if (!r.result.rows.length) setMsg({ ok: false, text: "Görüntüde işlem bulunamadı." });
    });
  };

  const set = (i: number, patch: Partial<Row>) => setRows((rs) => rs!.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const onSave = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const chosen = rows!.filter((r) => r.keep);
    startSave(async () => {
      const r = await commitImageRows({
        ownerId: String(fd.get("ownerId") ?? ""),
        accountId: fd.get("accountId") ? String(fd.get("accountId")) : undefined,
        pocketId: String(fd.get("pocketId") || "P1"),
        rows: chosen.map(({ ticker, type, qty, price, fee, date }) => ({ ticker, type, qty, price, fee, date })),
      });
      setMsg({ ok: r.ok, text: r.message });
      if (r.ok) {
        setRows(null);
        setInfo(null);
      }
    });
  };

  return (
    <div className="space-y-4">
      <form onSubmit={onRead} className="space-y-3 rounded-xl border border-border bg-surface p-5">
        <h2 className="font-medium">Görüntüden ekle</h2>
        <p className="text-sm text-muted">
          Aracı kurumun pozisyon ya da işlem geçmişi ekranının görüntüsünü yükle. Claude satırları okur, sen kontrol edip onaylarsın. Onaylamadan hiçbir şey kaydedilmez.
        </p>
        <input name="image" type="file" accept="image/png,image/jpeg,image/webp,image/gif" required className="block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-surface-2 file:px-3 file:py-2 file:text-foreground" />
        <button disabled={reading} className="rounded-md bg-accent px-4 py-2 font-medium text-accent-fg hover:bg-accent-strong disabled:opacity-50">
          {reading ? "Okunuyor…" : "Oku"}
        </button>
      </form>

      {msg && <p className={`text-sm ${msg.ok ? "text-up" : "text-down"}`}>{msg.text}</p>}

      {rows && rows.length > 0 && (
        <form onSubmit={onSave} className="space-y-4 rounded-xl border border-border bg-surface p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-medium">Kontrol et</h2>
            {info && (
              <span className="text-xs text-muted">
                {info.kind === "positions" ? "Pozisyon listesi" : "İşlem geçmişi"} · okuma güveni %{Math.round(info.confidence * 100)}
              </span>
            )}
          </div>
          {info?.note && <p className="rounded-md border border-amber/40 bg-amber/10 px-3 py-2 text-xs text-amber">{info.note}</p>}
          {info?.kind === "positions" && <p className="text-xs text-muted">Pozisyon listesi geldi: satırlar &quot;Zaten vardı&quot; olarak işaretlendi, tarih bugün. Değiştirebilirsin.</p>}

          <div className="space-y-2">
            {rows.map((r, i) => (
              <div key={i} className={`grid grid-cols-[auto_1fr_1fr] gap-2 rounded-lg border p-2 sm:grid-cols-[auto_5rem_7rem_5rem_6rem_9rem_4rem] sm:items-center ${r.dup ? "border-amber/50" : "border-border"} ${r.keep ? "" : "opacity-50"}`}>
                <input type="checkbox" aria-label="Kaydet" checked={r.keep} onChange={(e) => set(i, { keep: e.target.checked })} className="row-span-3 self-center sm:row-span-1" />
                <input aria-label="Sembol" value={r.ticker} onChange={(e) => set(i, { ticker: e.target.value.toUpperCase() })} className={`${cell} font-medium uppercase`} />
                <select aria-label="Tür" value={r.type} onChange={(e) => set(i, { type: e.target.value as Row["type"] })} className={cell}>
                  <option value="BUY">Aldım</option>
                  <option value="SELL">Sattım</option>
                  <option value="OPEN">Zaten vardı</option>
                </select>
                <input aria-label="Adet" inputMode="decimal" value={r.qty} onChange={(e) => set(i, { qty: e.target.value })} className={`${cell} num`} />
                <input aria-label="Fiyat" inputMode="decimal" value={r.price} onChange={(e) => set(i, { price: e.target.value })} className={`${cell} num`} />
                <input aria-label="Tarih" type="date" value={r.date} required={r.keep} onChange={(e) => set(i, { date: e.target.value })} className={cell} />
                <input aria-label="Komisyon" inputMode="decimal" value={r.fee} onChange={(e) => set(i, { fee: e.target.value })} className={`${cell} num`} />
                {r.dup && <p className="col-span-2 text-xs text-amber sm:col-span-6 sm:col-start-2">Defterde aynı gün, aynı adet ve fiyatla bir kayıt var; muhtemelen zaten girilmiş.</p>}
              </div>
            ))}
            <p className="text-xs text-muted">Sütunlar: sembol, tür, adet, fiyat ($), tarih, komisyon.</p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <PersonPicker people={people} fixedOwner={fixedOwner} />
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
          </div>
          <div className="flex items-center gap-3">
            <button disabled={saving || !rows.some((r) => r.keep)} className="rounded-md bg-accent px-4 py-2 font-medium text-accent-fg hover:bg-accent-strong disabled:opacity-50">
              {saving ? "Kaydediliyor…" : `${rows.filter((r) => r.keep).length} işlemi kaydet`}
            </button>
            <button type="button" onClick={() => (setRows(null), setInfo(null))} className="text-sm text-muted hover:text-foreground">
              Vazgeç
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
