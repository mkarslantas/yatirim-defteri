import { NYSE_HOLIDAYS } from "../../config/nyse-holidays";

const DAY_MS = 86_400_000;
export const NY_TZ = "America/New_York";
export const TR_TZ = "Europe/Istanbul";

export const addDays = (date: string, n: number): string =>
  new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

export function isTradingDay(date: string, holidays: Set<string> = NYSE_HOLIDAYS): boolean {
  const w = weekday(date);
  return w !== 0 && w !== 6 && !holidays.has(date);
}

/** `date` dahil, ilk işlem günü (ileri). Kayıt başlangıcı cumartesi ise pazartesi. */
export function nextTradingDay(date: string): string {
  let d = date;
  while (!isTradingDay(d)) d = addDays(d, 1);
  return d;
}

/** `date` dahil, son işlem günü (geri). */
export function prevTradingDay(date: string): string {
  let d = date;
  while (!isTradingDay(d)) d = addDays(d, -1);
  return d;
}

/** [from, to] arasındaki işlem günleri. */
export function tradingDays(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if (isTradingDay(d)) out.push(d);
  return out;
}

/** Verilen anda bir saat diliminin UTC'den farkı (dakika). */
function tzOffsetMinutes(instant: Date, timeZone: string): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(instant)
      .map((x) => [x.type, x.value]),
  );
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return Math.round((asUtc - instant.getTime()) / 60_000);
}

/** Bir saat dilimindeki yerel tarih+saati UTC anına çevirir (yaz/kış saati dahil). */
export function zonedTimeToUtc(date: string, hh: number, mm: number, timeZone: string): Date {
  const guess = new Date(`${date}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00Z`);
  const off = tzOffsetMinutes(guess, timeZone);
  const first = new Date(guess.getTime() - off * 60_000);
  const off2 = tzOffsetMinutes(first, timeZone);
  return off2 === off ? first : new Date(guess.getTime() - off2 * 60_000);
}

/** Günlük değer kaydı zamanı: kapanıştan 15 dk sonra, 16:15 New York (§4.5). */
export const snapshotDueAt = (date: string): Date => zonedTimeToUtc(date, 16, 15, NY_TZ);

/** Bir anın New York takvimindeki günü. */
export const nyDate = (instant: Date): string => instant.toLocaleDateString("sv-SE", { timeZone: NY_TZ });

/** Bir anın İstanbul saatini `HH:MM` olarak verir. */
export const trTime = (instant: Date): string =>
  instant.toLocaleTimeString("tr-TR", { timeZone: TR_TZ, hour: "2-digit", minute: "2-digit" });
