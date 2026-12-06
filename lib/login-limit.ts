/**
 * Yanlış şifre sınırı: aynı adresten 15 dakikada 5 yanlış denemeden sonra 5 dakika bekletir.
 * Bellekte tutulur (uygulama yeniden başlayınca sıfırlanır); tek kullanıcılı ev uygulaması için yeterli.
 */
export const MAX_FAILS = 5;
export const WINDOW_MS = 15 * 60_000;
export const LOCK_MS = 5 * 60_000;

type Entry = { fails: number[]; lockedUntil: number };
const store = new Map<string, Entry>();

/** Kilitliyse kalan süre (ms), değilse 0. */
export function lockedFor(key: string, now = Date.now()): number {
  const e = store.get(key);
  return e && e.lockedUntil > now ? e.lockedUntil - now : 0;
}

/** Yanlış denemeyi kaydeder; bu deneme kilidi başlattıysa true. */
export function recordFail(key: string, now = Date.now()): boolean {
  const e = store.get(key) ?? { fails: [], lockedUntil: 0 };
  e.fails = e.fails.filter((t) => now - t < WINDOW_MS);
  e.fails.push(now);
  let locked = false;
  if (e.fails.length >= MAX_FAILS) {
    e.lockedUntil = now + LOCK_MS;
    e.fails = [];
    locked = true;
  }
  store.set(key, e);
  if (store.size > 1000) for (const [k, v] of store) if (v.lockedUntil < now && !v.fails.some((t) => now - t < WINDOW_MS)) store.delete(k);
  return locked;
}

export const clearFails = (key: string) => void store.delete(key);
