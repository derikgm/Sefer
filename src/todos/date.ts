import { getCurrentLanguage, getIntlLocale, translate } from "../i18n";

// Utilidades de fechas locales para Todos. Los instantes se guardan en epoch
// UTC (segundos); la UI muestra y edita en la zona horaria local.

export const DAY_MS = 24 * 60 * 60 * 1000;
export const DAY_S = 24 * 60 * 60;

export function getRecurrenceOptions(): { value: string; label: string }[] {
  return [
    { value: "", label: translate(getCurrentLanguage(), "recurrence.none") },
    { value: "FREQ=DAILY", label: translate(getCurrentLanguage(), "recurrence.daily") },
    { value: "FREQ=WEEKLY", label: translate(getCurrentLanguage(), "recurrence.weekly") },
    { value: "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR", label: translate(getCurrentLanguage(), "recurrence.weekdays") },
    { value: "FREQ=MONTHLY", label: translate(getCurrentLanguage(), "recurrence.monthly") },
    { value: "FREQ=YEARLY", label: translate(getCurrentLanguage(), "recurrence.yearly") },
  ];
}

export function recurrenceLabel(rule: string | null): string {
  if (!rule) return "";
  const found = getRecurrenceOptions().find((o) => o.value === rule);
  return found ? found.label : translate(getCurrentLanguage(), "recurrence.custom");
}

export function getPriorityLabels(): Record<number, string> {
  const lang = getCurrentLanguage();
  return {
    0: translate(lang, "priority.none"),
    1: translate(lang, "priority.low"),
    2: translate(lang, "priority.medium"),
    3: translate(lang, "priority.high"),
  };
}

export function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

export function localDayKeyFromDate(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function localDayKey(tsSeconds: number): string {
  return localDayKeyFromDate(new Date(tsSeconds * 1000));
}

export function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function addLocalDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

export function startOfDayEpoch(date: Date): number {
  return Math.floor(startOfLocalDay(date).getTime() / 1000);
}

export function endOfDayEpoch(date: Date): number {
  return startOfDayEpoch(addLocalDays(date, 1));
}

export function epochToLocalInput(tsSeconds: number | null): string {
  if (tsSeconds == null) return "";
  const d = new Date(tsSeconds * 1000);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function localInputToEpoch(value: string): number | null {
  if (!value) return null;
  const ms = new Date(value).getTime();
  if (Number.isNaN(ms)) return null;
  return Math.floor(ms / 1000);
}

export function localDateInputValue(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function formatTime(tsSeconds: number): string {
  const d = new Date(tsSeconds * 1000);
  if (d.getHours() === 0 && d.getMinutes() === 0) return "";
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function formatDateShort(tsSeconds: number, now = new Date()): string {
  const d = new Date(tsSeconds * 1000);
  const today = startOfLocalDay(now);
  const target = startOfLocalDay(d);
  const diffDays = Math.round((target.getTime() - today.getTime()) / DAY_MS);
  const lang = getCurrentLanguage();
  if (diffDays === 0) return translate(lang, "common.today");
  if (diffDays === 1) return translate(lang, "common.tomorrow");
  if (diffDays === -1) return translate(lang, "common.yesterday");
  const sameYear = d.getFullYear() === now.getFullYear();
  return d.toLocaleDateString(getIntlLocale(lang), {
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}

export function formatDateTime(tsSeconds: number, now = new Date()): string {
  const time = formatTime(tsSeconds);
  const date = formatDateShort(tsSeconds, now);
  return time ? `${date}, ${time}` : date;
}

export type DueTone = "overdue" | "today" | "soon" | "normal";

export function dueTone(tsSeconds: number, now = new Date(), isDone = false): DueTone {
  if (isDone) return "normal";
  if (tsSeconds < Math.floor(now.getTime() / 1000)) return "overdue";
  const key = localDayKey(tsSeconds);
  const todayKey = localDayKeyFromDate(now);
  if (key === todayKey) return "today";
  const limit = addLocalDays(startOfLocalDay(now), 7);
  if (tsSeconds < endOfDayEpoch(limit)) return "soon";
  return "normal";
}

export function toEpochFromDateInput(value: string, timeValue = "09:00"): number | null {
  if (!value) return null;
  const [h, m] = timeValue.split(":");
  const d = new Date(`${value}T${h ?? "09"}:${m ?? "00"}:00`);
  if (Number.isNaN(d.getTime())) return null;
  return Math.floor(d.getTime() / 1000);
}

export interface DayCell {
  date: Date;
  key: string;
  inMonth: boolean;
  isToday: boolean;
}

export function monthLabel(year: number, monthIndex: number): string {
  const date = new Date(year, monthIndex, 1);
  return date.toLocaleDateString(getIntlLocale(getCurrentLanguage()), { month: "long", year: "numeric" });
}

export function getWeekdayLabels(): string[] {
  // Stable Monday-first short labels derived from a known Monday.
  const base = new Date(2024, 0, 1); // Monday
  const locale = getIntlLocale(getCurrentLanguage());
  return Array.from({ length: 7 }, (_, i) =>
    addLocalDays(base, i).toLocaleDateString(locale, { weekday: "narrow" }),
  );
}

/** Matriz de 6 semanas (42 días) que empieza en lunes. */
export function buildMonthGrid(year: number, monthIndex: number, now = new Date()): DayCell[] {
  const first = new Date(year, monthIndex, 1);
  const weekday = (first.getDay() + 6) % 7; // lunes = 0
  const start = addLocalDays(first, -weekday);
  const todayKey = localDayKeyFromDate(now);
  const cells: DayCell[] = [];
  for (let i = 0; i < 42; i++) {
    const date = addLocalDays(start, i);
    const key = localDayKeyFromDate(date);
    cells.push({ date, key, inMonth: date.getMonth() === monthIndex, isToday: key === todayKey });
  }
  return cells;
}

export function relativeReminder(tsSeconds: number, now = new Date()): string {
  const lang = getCurrentLanguage();
  const diff = tsSeconds - Math.floor(now.getTime() / 1000);
  if (diff <= 0) return translate(lang, "common.now");
  if (diff < 3600) return translate(lang, "common.inMinutes", { count: Math.max(1, Math.round(diff / 60)) });
  if (diff < 86400) return translate(lang, "common.inHours", { count: Math.round(diff / 3600) });
  return translate(lang, "common.inDays", { count: Math.round(diff / 86400) });
}

export function noteNameFromPath(path: string | null): string {
  if (!path) return "";
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}
