import { backupConfig, listBackups, offsiteConfig } from "@/lib/db/backup";
import { restoreFromBackup, takeBackup } from "@/app/backup-actions";

export const metadata = { title: "Yedekler" };

export const dynamic = "force-dynamic";

const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
const when = (d: Date) => d.toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", dateStyle: "medium", timeStyle: "short" });

/** Yedekler: şimdi yedek al, indir, geri yükle. */
export default async function BackupsPage({ searchParams }: { searchParams: Promise<{ ok?: string; hata?: string }> }) {
  const { ok, hata } = await searchParams;
  const cfg = backupConfig();
  const list = listBackups(cfg.dir);
  const off = offsiteConfig();
  const copies = off.dir ? listBackups(off.dir) : [];
  const lastCopy = copies[0];
  const stale = !lastCopy || Date.now() - lastCopy.at.getTime() > 36 * 3_600_000;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold">Yedekler</h1>
          <p className="text-xs text-muted">
            Her gece 03:00&apos;te otomatik yedek alınır: son {cfg.keepDays} gün ve son {cfg.keepMonths} ayın her birinden bir yedek saklanır. Sıfırlama, içe aktarma ve geri yüklemeden önce de kendiliğinden yedeklenir.
          </p>
        </div>
        <form action={takeBackup}>
          <button className="rounded-md bg-accent px-4 py-2 text-sm font-bold text-accent-fg hover:bg-accent-strong">Şimdi yedekle</button>
        </form>
      </div>

      {ok && <div className="rounded-md border border-[var(--up)]/40 bg-[var(--up)]/10 px-3 py-2 text-sm text-up">{ok}</div>}
      {hata && <div className="rounded-md border border-[var(--down)]/40 bg-[var(--down)]/10 px-3 py-2 text-sm text-down">{hata}</div>}

      <div className={`rounded-xl border px-4 py-3 text-sm ${off.dir && !stale ? "border-border bg-surface" : "border-amber-300/40 bg-amber-300/10"}`}>
        <div className="font-medium">Makine dışı kopya{off.reason === "iCloud Drive" ? " · iCloud Drive" : ""}</div>
        {off.dir ? (
          <div className="mt-1 space-y-0.5 text-xs text-muted">
            <div className="truncate">
              Klasör: <code>{off.dir}</code>
            </div>
            <div>
              {lastCopy ? (
                <>
                  Son kopya: <span className={stale ? "text-amber-300" : "text-foreground"}>{when(lastCopy.at)}</span> · {copies.length} kopya · son {off.keepDays} gün ve son {off.keepMonths} ayın birer yedeği saklanır
                </>
              ) : (
                <span className="text-amber-300">Henüz kopya yok. İlk kopya bu gece 03:00&apos;te yazılır (hemen denemek için: pnpm db:backup).</span>
              )}
            </div>
            {lastCopy && stale && <div className="text-amber-300">Son kopya bir günden eski: worker çalışıyor mu, iCloud Drive açık mı? Bildirimler kutusuna bak.</div>}
          </div>
        ) : (
          <div className="mt-1 text-xs text-amber-300">Kapalı: {off.reason}. Yedekler yalnız bu diskte duruyor; disk bozulursa veriler gider.</div>
        )}
      </div>

      {list.length === 0 ? (
        <p className="rounded-lg border border-border bg-surface p-6 text-sm text-muted">Henüz yedek yok.</p>
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
          {list.map((b) => (
            <li key={b.name} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm">
              <div className="min-w-0 flex-1">
                <div className="font-medium">
                  {when(b.at)} <span className="ml-2 rounded bg-surface-2 px-1.5 py-0.5 text-[11px] text-muted">{b.kind}</span>
                </div>
                <div className="truncate text-xs text-muted">
                  {b.name} · {mb(b.size)}
                </div>
              </div>
              <a href={`/api/yedek/${encodeURIComponent(b.name)}`} className="rounded border border-border px-2.5 py-1 text-xs text-seafoam hover:border-seafoam">
                İndir
              </a>
              <details className="group">
                <summary className="cursor-pointer list-none rounded border border-border px-2.5 py-1 text-xs text-muted hover:text-foreground">Geri yükle…</summary>
                <form action={restoreFromBackup} className="mt-2 flex flex-wrap items-center gap-2 rounded-md border border-[var(--down)]/40 bg-[var(--down)]/10 p-2 text-xs">
                  <input type="hidden" name="name" value={b.name} />
                  <label className="flex items-center gap-1.5">
                    <input type="checkbox" name="onay" value="evet" required />
                    Şu anki veriler bu yedekle değişsin (önce şimdiki hâl yedeklenir)
                  </label>
                  <button className="rounded bg-[var(--down)] px-2.5 py-1 font-bold text-background">Geri yükle</button>
                </form>
              </details>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted">
        Komut satırından: <code>pnpm yedekle</code>, <code>pnpm yedekler</code>, <code>pnpm geri-yukle &lt;no&gt; --evet</code>. Yedekler bu bilgisayarda <code>{cfg.dir}</code>{" "}
        klasöründe. Makine dışı kopyadan geri yüklemek için dosyayı bu klasöre kopyala; listede görünür.
      </p>
    </div>
  );
}
