/* =========================================================================
   time.js — date and time helpers used across the app.

   All "day" values are strings like "2026-12-20" in the phone's local time
   (the day runs midnight to midnight, as agreed).

   now() is used everywhere instead of new Date(), so tests can set a fixed
   clock (setClock) and check time-based behaviour like "evening".
   ========================================================================= */

let clock = () => new Date();

/** Current time (a Date). Use this instead of new Date(). */
export function now() {
  return clock();
}

/** For tests only: replace the clock, e.g. setClock(() => new Date('2026-12-20T10:00')). */
export function setClock(fn) {
  clock = fn;
}

const pad = (n) => String(n).padStart(2, '0');

/** Date → "2026-12-20" (local day) */
export function dayKey(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** "2026-12-20" → Date at local midnight */
export function parseDayKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** "2026-12-20", +1 → "2026-12-21" */
export function addDays(key, n) {
  const d = parseDayKey(key);
  d.setDate(d.getDate() + n);
  return dayKey(d);
}

/** Date → "2026-12-20T10:05:00+08:00" (local time with timezone offset) */
export function toLocalISO(date) {
  const off = -date.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const oh = pad(Math.floor(Math.abs(off) / 60));
  const om = pad(Math.abs(off) % 60);
  return `${dayKey(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}${sign}${oh}:${om}`;
}

/** 7 → "7 AM", 0 → "12 AM", 12 → "12 PM", 19 → "7 PM" */
export function hourLabel(h) {
  const suffix = h < 12 ? 'AM' : 'PM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12} ${suffix}`;
}

/** Date → "10:05" */
export function formatClock(date) {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Heading for a day relative to today: "Today", "Yesterday", "Tomorrow" or "Fri 18 Dec" */
export function dayHeading(key, todayKey) {
  if (key === todayKey) return 'Today';
  if (key === addDays(todayKey, -1)) return 'Yesterday';
  if (key === addDays(todayKey, 1)) return 'Tomorrow';
  return parseDayKey(key).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

/** Long date for headers: "Sun, 20 Dec" */
export function shortDate(key) {
  return parseDayKey(key).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}
