import type { CalendarEventItem, CalendarView, CalendarWindow } from './types';

// Việt Nam luôn ở UTC+7 và không có giờ mùa, nên ngày lịch được tính bằng số học trên UTC:
// kết quả không phụ thuộc múi giờ của trình duyệt.
const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;
const HOURS_PER_DAY = 24;
const VIETNAM_OFFSET_HOURS = 7;
const VIETNAM_OFFSET_MS =
  VIETNAM_OFFSET_HOURS * MINUTES_PER_HOUR * SECONDS_PER_MINUTE * MS_PER_SECOND;
const DAY_MS = HOURS_PER_DAY * MINUTES_PER_HOUR * SECONDS_PER_MINUTE * MS_PER_SECOND;
const WEEK_DAYS = 7;
const MONTH_GRID_DAYS = 42;
// Chỉ số của thứ Hai trong Date#getDay (0 = Chủ Nhật).
const MONDAY = 1;
// Ngày 0 (01/01/1970) là thứ Năm, tức cách thứ Hai ba ngày.
const DAYS_FROM_MONDAY_TO_EPOCH = 3;
// Lưới tháng bắt đầu từ thứ Hai không muộn hơn mùng 1, nên ô thứ bảy luôn nằm trong tháng đang xem.
const SHOWN_MONTH_CELL = WEEK_DAYS - 1;
const TWO_DIGITS = 2;
const YEAR_DIGITS = 4;

export const WEEKDAY_LABELS = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ nhật'] as const;
export const WEEKDAY_SHORT = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'] as const;

export interface CalendarDay {
  // YYYY-MM-DD theo giờ Việt Nam.
  readonly key: string;
  readonly start: Date;
  readonly end: Date;
  readonly dayOfMonth: number;
  // 0 = thứ Hai … 6 = Chủ Nhật.
  readonly weekday: number;
  // Nằm trong tháng đang xem; luôn đúng với lịch tuần.
  readonly inMonth: boolean;
}

interface CalendarParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

const pad = (value: number): string => String(value).padStart(TWO_DIGITS, '0');

// Số ngày kể từ 01/01/1970 của ngày lịch Việt Nam chứa thời điểm này.
const vietnamDayNumber = (instant: Date): number =>
  Math.floor((instant.getTime() + VIETNAM_OFFSET_MS) / DAY_MS);

const startOfDayNumber = (dayNumber: number): Date => new Date(dayNumber * DAY_MS - VIETNAM_OFFSET_MS);

const mondayOf = (dayNumber: number): number =>
  dayNumber - ((dayNumber + DAYS_FROM_MONDAY_TO_EPOCH) % WEEK_DAYS);

// Ngày dương lịch của một số ngày; đọc qua giờ UTC để không phụ thuộc múi giờ trình duyệt.
const calendarParts = (dayNumber: number): CalendarParts => {
  const date = new Date(dayNumber * DAY_MS);
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
};

const dayNumberOf = (year: number, month: number, day: number): number =>
  Date.UTC(year, month - 1, day) / DAY_MS;

const firstDayOfRange = (range: CalendarWindow): number => vietnamDayNumber(new Date(range.from));

const shownMonthOf = (range: CalendarWindow): number =>
  calendarParts(firstDayOfRange(range) + SHOWN_MONTH_CELL).month;

export function todayInVietnam(now: Date = new Date()): Date {
  return startOfDayNumber(vietnamDayNumber(now));
}

export function isSameVietnamDay(a: Date, b: Date): boolean {
  return vietnamDayNumber(a) === vietnamDayNumber(b);
}

export function startOfWeek(date: Date): Date {
  return startOfDayNumber(mondayOf(vietnamDayNumber(date)));
}

export function shiftView(view: CalendarView, anchor: Date, steps: number): Date {
  const dayNumber = vietnamDayNumber(anchor);
  if (view === 'WEEK') {
    return startOfDayNumber(dayNumber + steps * WEEK_DAYS);
  }
  const { year, month, day } = calendarParts(dayNumber);
  const target = new Date(Date.UTC(year, month - 1 + steps, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return startOfDayNumber(
    dayNumberOf(target.getUTCFullYear(), target.getUTCMonth() + 1, Math.min(day, lastDay))
  );
}

export function calendarWindow(view: CalendarView, anchor: Date): CalendarWindow {
  const anchorDay = vietnamDayNumber(anchor);
  const { year, month } = calendarParts(anchorDay);
  const firstOfRange = view === 'WEEK' ? mondayOf(anchorDay) : mondayOf(dayNumberOf(year, month, 1));
  const from = startOfDayNumber(firstOfRange);
  const to = startOfDayNumber(firstOfRange + (view === 'WEEK' ? WEEK_DAYS : MONTH_GRID_DAYS));
  return { view, from: from.toISOString(), to: to.toISOString() };
}

export function daysOf(range: CalendarWindow): CalendarDay[] {
  const first = firstDayOfRange(range);
  const count = Math.round((Date.parse(range.to) - Date.parse(range.from)) / DAY_MS);
  const shownMonth = shownMonthOf(range);

  return Array.from({ length: count }, (_, offset) => {
    const dayNumber = first + offset;
    const { year, month, day } = calendarParts(dayNumber);
    return {
      key: `${year}-${pad(month)}-${pad(day)}`,
      start: startOfDayNumber(dayNumber),
      end: startOfDayNumber(dayNumber + 1),
      dayOfMonth: day,
      weekday: (new Date(dayNumber * DAY_MS).getUTCDay() + WEEK_DAYS - MONDAY) % WEEK_DAYS,
      inMonth: range.view === 'WEEK' || month === shownMonth,
    };
  });
}

// Cùng quy tắc với cửa sổ của server: sự kiện giao với [day.start, day.end), giữ thứ tự server trả.
export function placeInDays(
  items: readonly CalendarEventItem[],
  days: readonly CalendarDay[]
): CalendarEventItem[][] {
  return days.map((day) => {
    const from = day.start.getTime();
    const to = day.end.getTime();
    return items.filter((item) => Date.parse(item.startAt) < to && Date.parse(item.endAt) > from);
  });
}

const vietnamClock = (instant: number): string => {
  const date = new Date(instant + VIETNAM_OFFSET_MS);
  return `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
};

const vietnamDayMonth = (instant: number): string => {
  const date = new Date(instant + VIETNAM_OFFSET_MS);
  return `${pad(date.getUTCDate())}/${pad(date.getUTCMonth() + 1)}`;
};

const vietnamDayMonthYear = (instant: number): string =>
  `${vietnamDayMonth(instant)}/${new Date(instant + VIETNAM_OFFSET_MS).getUTCFullYear()}`;

export function eventTimeLabel(item: CalendarEventItem, day: CalendarDay): string {
  const start = Date.parse(item.startAt);
  const end = Date.parse(item.endAt);
  const startsBefore = start < day.start.getTime();
  const endsAfter = end > day.end.getTime();

  if (startsBefore && endsAfter) return 'Cả ngày';
  if (startsBefore) return `→ ${vietnamClock(end)}`;
  if (endsAfter) return `${vietnamClock(start)} → ${vietnamClock(end)} ${vietnamDayMonth(end)}`;
  return `${vietnamClock(start)} – ${vietnamClock(end)}`;
}

export function rangeLabel(range: CalendarWindow): string {
  const from = Date.parse(range.from);
  if (range.view === 'WEEK') {
    return `${vietnamDayMonthYear(from)} – ${vietnamDayMonthYear(Date.parse(range.to) - DAY_MS)}`;
  }
  const month = calendarParts(firstDayOfRange(range) + SHOWN_MONTH_CELL);
  return `Tháng ${pad(month.month)}/${month.year}`;
}

export function dayLabel(day: CalendarDay): string {
  const [, month, date] = day.key.split('-');
  return `${WEEKDAY_LABELS[day.weekday]}, ${date}/${month}/${day.key.slice(0, YEAR_DIGITS)}`;
}
