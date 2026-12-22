import { dateTimeFormatter } from "./dateTimeFormatter";

export function zonedDateTime(date: string, time: string, timeZone: string, offsetsByInstant?: Map<string, number>): string {
  const wallClock = Date.parse(`${date}T${time}:00Z`);
  const offsets = new Set([
    offsetAt(new Date(wallClock - 86_400_000), timeZone, offsetsByInstant),
    offsetAt(new Date(wallClock), timeZone, offsetsByInstant),
    offsetAt(new Date(wallClock + 86_400_000), timeZone, offsetsByInstant)
  ]);
  const match = [...offsets]
    .map((offset) => ({ instant: new Date(wallClock - offset), offset }))
    .filter(({ instant }) => localDateTime(instant, timeZone) === `${date}T${time}`)
    .sort((left, right) => left.instant.getTime() - right.instant.getTime())[0];
  if (!match) throw new RangeError(`The wall-clock time does not exist in ${timeZone}`);
  return `${date}T${time}:00${offsetLabel(match.offset)}`;
}

export function isValidZonedDateTime(date: string, time: string, timeZone: string): boolean {
  try {
    zonedDateTime(date, time, timeZone);
    return true;
  } catch (failure) {
    if (failure instanceof RangeError) return false;
    throw failure;
  }
}

export function bookingTimeSlot(date: string, time: string, timeZone: string, durationMinutes: number) {
  const startsAt = zonedDateTime(date, time, timeZone);
  const endsAt = new Date(Date.parse(startsAt) + durationMinutes * 60_000).toISOString();
  return { startsAt, endsAt };
}

function localDateTime(instant: Date, timeZone: string): string {
  const parts = dateTimeFormatter("en-CA", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit"
  }).formatToParts(instant);
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value;
  return `${value("year")}-${value("month")}-${value("day")}T${value("hour")}:${value("minute")}`;
}

function offsetAt(instant: Date, timeZone: string, offsetsByInstant?: Map<string, number>): number {
  const key = JSON.stringify([timeZone, instant.getTime()]);
  const known = offsetsByInstant?.get(key);
  if (known !== undefined) return known;
  const parts = dateTimeFormatter("en-US", {
    timeZone, timeZoneName: "longOffset", hour: "2-digit"
  }).formatToParts(instant);
  const label = parts.find((part) => part.type === "timeZoneName")?.value.replace("GMT", "") || "";
  const [hours, minutes] = label ? label.slice(1).split(":").map(Number) : [0, 0];
  const magnitude = (hours * 60 + (minutes || 0)) * 60_000;
  const offset = label.startsWith("-") ? -magnitude : magnitude;
  offsetsByInstant?.set(key, offset);
  return offset;
}

function offsetLabel(offset: number): string {
  const sign = offset < 0 ? "-" : "+";
  const total = Math.abs(offset) / 60_000;
  const hours = String(Math.floor(total / 60)).padStart(2, "0");
  const minutes = String(total % 60).padStart(2, "0");
  return `${sign}${hours}:${minutes}`;
}

export function dateInTimeZone(instant: Date, timeZone: string): Date {
  const parts = dateTimeFormatter("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(instant);
  const value = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value);
  return new Date(value("year"), value("month") - 1, value("day"));
}

export function dateInTimeZoneValue(instant: Date, timeZone?: string): string | undefined {
  return timeZone ? formatDate(dateInTimeZone(instant, timeZone)) : undefined;
}

export function shortTime(value: string | null | undefined): string {
  return value?.slice(0, 5) ?? "";
}

export function formatClockTime(time: string, locale: string): string {
  const parts = clockTimeParts(time, locale);
  return parts.dayPeriod ? `${parts.time} ${parts.dayPeriod}` : parts.time;
}

export function clockTimeParts(time: string, locale: string): { time: string; dayPeriod?: string } {
  const match = /^(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(time);
  if (!match) return { time };
  const parts = dateTimeFormatter(locale, { timeStyle: "short", timeZone: "UTC" })
    .formatToParts(new Date(Date.UTC(1970, 0, 1, Number(match[1]), Number(match[2]))));
  const dayPeriod = parts.find((part) => part.type === "dayPeriod")?.value;
  return {
    time: parts.filter((part) => part.type !== "dayPeriod").map((part) => part.value).join("").trim(),
    ...(dayPeriod ? { dayPeriod } : {})
  };
}

export function formatTime(timestamp: string, timeZone: string): string {
  const parts = dateTimeFormatter("en-GB", {
    timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  }).formatToParts(new Date(timestamp));
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value;
  return `${value("hour")}:${value("minute")}`;
}

export function formatDateTime(timestamp: string, locale: string, timeZone: string): string {
  return dateTimeFormatter(locale, { dateStyle: "medium", timeStyle: "short", timeZone })
    .format(new Date(timestamp));
}

export function formatBookingPeriod(startsAt: string, endsAt: string, locale: string, timeZone: string): string {
  const start = new Date(startsAt);
  const end = new Date(endsAt);
  const dateTime = dateTimeFormatter(locale, { dateStyle: "medium", timeStyle: "short", timeZone });
  if (localDateKey(start, timeZone) !== localDateKey(end, timeZone)) {
    return `${dateTime.format(start)} – ${dateTime.format(end)}`;
  }
  const endTime = dateTimeFormatter(locale, { timeStyle: "short", timeZone }).format(end);
  return `${dateTime.format(start)} – ${endTime}`;
}

export function formatBookingTimeRange(startsAt: string, endsAt: string, locale: string, timeZone: string): string {
  const time = dateTimeFormatter(locale, { timeStyle: "short", timeZone });
  return `${time.format(new Date(startsAt))} – ${time.format(new Date(endsAt))}`;
}

let clubTimeZone: string | undefined;

/** Records the club's zone for texts that are worded outside a component; before that the browser's applies. */
export function rememberClubTimeZone(timeZone: string): void {
  clubTimeZone = timeZone;
}

export function knownClubTimeZone(): string {
  return clubTimeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
}

function localDateKey(instant: Date, timeZone: string): string {
  return dateTimeFormatter("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit"
  }).format(instant);
}

export function formatDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function formatCalendarDate(value: string, locale: string): string {
  return dateTimeFormatter(locale, { dateStyle: "medium" }).format(parseDate(value));
}

export function formatDateRange(from: string, to: string, locale: string): string {
  return dateTimeFormatter(locale, { dateStyle: "medium" }).formatRange(parseDate(from), parseDate(to));
}

export function parseDate(value: string): Date {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

export function addDays(date: Date, count: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + count);
}

export function startOfWeek(date: Date): Date {
  return addDays(date, -((date.getDay() + 6) % 7));
}

export function weekDays(start: Date): Date[] {
  return Array.from({ length: 7 }, (_, index) => addDays(start, index));
}

export function calendarDayNumber(date: Date): number {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000;
}

export function timeToMinutes(time: string): number {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}
