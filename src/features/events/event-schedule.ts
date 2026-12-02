export type EventScheduleIssue = {
  field: "date" | "time";
  message: string;
};

export const EVENT_TIME_24_HOUR_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

function getEventTimeZone(): string {
  const configuredTimeZone = process.env.EVENTS_TIME_ZONE?.trim();
  const timeZone = configuredTimeZone || Intl.DateTimeFormat().resolvedOptions().timeZone;

  try {
    new Intl.DateTimeFormat("en", { timeZone }).format(new Date());
  } catch {
    throw new Error("EVENTS_TIME_ZONE must be a valid IANA time zone.");
  }

  return timeZone;
}

export function assertEventsTimeZoneConfiguration(): void {
  getEventTimeZone();
}

function getCurrentCalendarParts(now: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));

  return {
    date: `${values.year}-${values.month}-${values.day}`,
    time: `${values.hour}:${values.minute}:${values.second}`,
  };
}

export function validateEventSchedule(
  date: string,
  time: string,
  now = new Date(),
): EventScheduleIssue[] {
  if (!EVENT_TIME_24_HOUR_PATTERN.test(time)) {
    return [{
      field: "time",
      message: "Use 24-hour time in HH:mm format (for example, 18:30).",
    }];
  }

  const { date: currentDate, time: currentTime } = getCurrentCalendarParts(
    now,
    getEventTimeZone(),
  );

  if (date < currentDate) {
    return [{ field: "date", message: "Choose today or a future date." }];
  }

  if (date === currentDate && `${time}:00` <= currentTime) {
    return [{ field: "time", message: "Choose a time that has not passed." }];
  }

  return [];
}

export function normalizeLegacyEventTime(value: string): string | null {
  if (EVENT_TIME_24_HOUR_PATTERN.test(value)) return value;

  const match = /^(\d{1,2}):([0-5]\d)\s*(AM|PM)(?:\s+[A-Z]{2,5})?$/i.exec(value.trim());
  if (!match) return null;

  const hour = Number(match[1]);
  if (hour < 1 || hour > 12) return null;
  const normalizedHour = (hour % 12) + (match[3].toUpperCase() === "PM" ? 12 : 0);
  return `${String(normalizedHour).padStart(2, "0")}:${match[2]}`;
}

export function getCurrentEventDate(now = new Date()): string {
  return getCurrentCalendarParts(now, getEventTimeZone()).date;
}
