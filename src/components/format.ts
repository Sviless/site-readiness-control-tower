const day = (startDate: string, n: number) => new Date(Date.parse(`${startDate}T00:00:00Z`) + Math.round(n) * 86_400_000);
const short = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const long = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const month = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });

export const shortDate = (startDate: string, n: number) => short.format(day(startDate, n));
export const longDate = (startDate: string, n: number) => long.format(day(startDate, n));
export const isoDate = (startDate: string, n: number) => day(startDate, n).toISOString().slice(0, 10);
export const dayFromIso = (startDate: string, iso: string) => Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86_400_000);
export const number = (n: number) => Math.round(n).toLocaleString("en-US");

/** For chances from a simulation, which can't prove something is certain. */
export const chanceText = (p: number) => (p < 0.01 ? "<1%" : p > 0.99 ? ">99%" : percent(p));
export const percent = (p: number) => `${Math.round(p * 100)}%`;

/** First day of each month inside the range, thinned out so labels never collide. */
export function monthTicks(startDate: string, from: number, to: number, max = 7) {
  const ticks: { at: number; label: string }[] = [];
  const cursor = day(startDate, from);
  cursor.setUTCDate(1);
  for (;;) {
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    const at = dayFromIso(startDate, cursor.toISOString().slice(0, 10));
    if (at > to) break;
    ticks.push({ at, label: month.format(cursor) });
  }
  const step = Math.ceil(ticks.length / max);
  return ticks.filter((_, i) => i % step === 0);
}
