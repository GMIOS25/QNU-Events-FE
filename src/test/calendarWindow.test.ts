import { describe, expect, it } from 'vitest';
import {
  WEEKDAY_SHORT,
  calendarWindow,
  dayLabel,
  daysOf,
  eventTimeLabel,
  isSameVietnamDay,
  placeInDays,
  rangeLabel,
  shiftView,
  startOfWeek,
  todayInVietnam,
} from '../features/events/calendarWindow';
import type { CalendarEventItem, CalendarWindow } from '../features/events/types';

const DAYS_PER_WEEK = 7;
const DAYS_IN_MONTH_GRID = 42;
const DAYS_IN_DECEMBER = 31;
const EVENT_POINTS = 5;

// Test file không được nạp kiểu Node (tsconfig không khai báo `node`), nên đổi múi giờ qua globalThis.
const setProcessTimeZone = (zone: string | undefined): void => {
  (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env.TZ = zone;
};

const vn = (text: string): Date => new Date(text);
// 00:00 của ngày `YYYY-MM-DD` theo giờ Việt Nam, dạng ISO để so với kết quả.
const vnMidnight = (date: string): string => new Date(`${date}T00:00:00+07:00`).toISOString();

const item = (
  id: string,
  startAt: string,
  endAt: string,
  extra: Partial<CalendarEventItem> = {}
): CalendarEventItem => ({
  id,
  title: `Sự kiện ${id}`,
  location: 'Hội trường A',
  startAt: vn(startAt).toISOString(),
  endAt: vn(endAt).toISOString(),
  status: 'PUBLISHED',
  activityType: 'Hội thảo học thuật',
  activityPoints: EVENT_POINTS,
  cancelReason: null,
  myRegistrationStatus: null,
  ...extra,
});

// Thứ Hai 14/12/2026 → Chủ Nhật 20/12/2026.
const WEEK_FROM_14_DEC: CalendarWindow = {
  view: 'WEEK',
  from: vnMidnight('2026-12-14'),
  to: vnMidnight('2026-12-21'),
};

const ids = (items: CalendarEventItem[]): string[] => items.map((entry) => entry.id);

describe('calendar windows in Vietnam time [QE-105]', () => {
  it('takes midnight in Vietnam as the start of today, whatever the clock says in UTC', () => {
    expect(todayInVietnam(vn('2026-12-16T10:30:00+07:00')).toISOString()).toBe(vnMidnight('2026-12-16'));
    // 00:30 ngày 16/12 ở Việt Nam vẫn là chiều 15/12 theo UTC.
    expect(todayInVietnam(new Date('2026-12-15T17:30:00Z')).toISOString()).toBe(vnMidnight('2026-12-16'));
    expect(todayInVietnam(new Date('2026-12-15T16:59:00Z')).toISOString()).toBe(vnMidnight('2026-12-15'));
  });

  it('starts the week on Monday', () => {
    const monday = vnMidnight('2026-12-14');

    expect(startOfWeek(vn('2026-12-16T10:00:00+07:00')).toISOString()).toBe(monday); // thứ Tư
    expect(startOfWeek(vn('2026-12-20T23:59:00+07:00')).toISOString()).toBe(monday); // Chủ Nhật
    expect(startOfWeek(vn('2026-12-14T00:00:00+07:00')).toISOString()).toBe(monday);
    expect(startOfWeek(vn('2026-12-14T00:30:00+07:00')).toISOString()).toBe(monday);
  });

  it('asks for exactly seven days for a week', () => {
    expect(calendarWindow('WEEK', vn('2026-12-18T08:00:00+07:00'))).toEqual(WEEK_FROM_14_DEC);
  });

  it('asks for the six-week grid of a month, starting on the Monday on or before the first day', () => {
    // 01/12/2026 là thứ Ba.
    expect(calendarWindow('MONTH', vn('2026-12-16T08:00:00+07:00'))).toEqual({
      view: 'MONTH',
      from: vnMidnight('2026-11-30'),
      to: vnMidnight('2027-01-11'),
    });
    // Cuối tháng vẫn ra cùng một lưới.
    expect(calendarWindow('MONTH', vn('2026-12-31T23:00:00+07:00'))).toEqual(
      calendarWindow('MONTH', vn('2026-12-01T00:00:00+07:00'))
    );
  });

  it('does not add an extra week when the month starts on a Monday', () => {
    // 01/06/2026 là thứ Hai.
    expect(calendarWindow('MONTH', vn('2026-06-10T08:00:00+07:00'))).toEqual({
      view: 'MONTH',
      from: vnMidnight('2026-06-01'),
      to: vnMidnight('2026-07-13'),
    });
  });

  it('moves a week by seven days in either direction', () => {
    const anchor = vn('2026-12-16T08:00:00+07:00');

    expect(shiftView('WEEK', anchor, 1).toISOString()).toBe(vnMidnight('2026-12-23'));
    expect(shiftView('WEEK', anchor, -1).toISOString()).toBe(vnMidnight('2026-12-09'));
    expect(calendarWindow('WEEK', shiftView('WEEK', anchor, -1)).from).toBe(vnMidnight('2026-12-07'));
  });

  it('moves a month at a time and lands on the last day when the month is shorter', () => {
    const twoMonths = 2;
    const endOfYear = vn('2026-12-31T08:00:00+07:00');

    expect(shiftView('MONTH', endOfYear, 1).toISOString()).toBe(vnMidnight('2027-01-31'));
    expect(shiftView('MONTH', endOfYear, twoMonths).toISOString()).toBe(vnMidnight('2027-02-28'));
    expect(shiftView('MONTH', vn('2026-03-31T08:00:00+07:00'), -1).toISOString()).toBe(
      vnMidnight('2026-02-28')
    );
    expect(shiftView('MONTH', vn('2026-11-15T08:00:00+07:00'), -1).toISOString()).toBe(
      vnMidnight('2026-10-15')
    );
  });

  it('lists the seven days of a week from Monday to Sunday', () => {
    const days = daysOf(WEEK_FROM_14_DEC);

    expect(days.map((day) => day.key)).toEqual([
      '2026-12-14',
      '2026-12-15',
      '2026-12-16',
      '2026-12-17',
      '2026-12-18',
      '2026-12-19',
      '2026-12-20',
    ]);
    expect(days.map((day) => String(day.dayOfMonth)).join(' ')).toBe('14 15 16 17 18 19 20');
    expect(days.map((day) => WEEKDAY_SHORT[day.weekday])).toEqual(['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']);
    expect(days[0].start.toISOString()).toBe(vnMidnight('2026-12-14'));
    expect(days[6].end.toISOString()).toBe(vnMidnight('2026-12-21'));
    expect(dayLabel(days[0])).toBe('Thứ Hai, 14/12/2026');
    expect(dayLabel(days[6])).toBe('Chủ nhật, 20/12/2026');
  });

  it('lists the 42 days of a month grid and tells which of them belong to the month', () => {
    const days = daysOf(calendarWindow('MONTH', vn('2026-12-16T08:00:00+07:00')));

    expect(days).toHaveLength(DAYS_IN_MONTH_GRID);
    expect(days[0].key).toBe('2026-11-30');
    expect(days.at(-1)?.key).toBe('2027-01-10');
    expect(days.filter((day) => day.inMonth)).toHaveLength(DAYS_IN_DECEMBER);
    expect(days.every((day) => day.inMonth === day.key.startsWith('2026-12'))).toBe(true);
    expect(dayLabel(days[1])).toBe('Thứ Ba, 01/12/2026');
  });

  it('names the range shown', () => {
    expect(rangeLabel(WEEK_FROM_14_DEC)).toBe('14/12/2026 – 20/12/2026');
    expect(rangeLabel(calendarWindow('MONTH', vn('2026-12-16T08:00:00+07:00')))).toBe('Tháng 12/2026');
    expect(rangeLabel(calendarWindow('MONTH', vn('2027-01-10T08:00:00+07:00')))).toBe('Tháng 01/2027');
  });

  it('says whether two moments fall on the same day in Vietnam', () => {
    expect(isSameVietnamDay(vn('2026-12-15T23:00:00+07:00'), vn('2026-12-16T00:30:00+07:00'))).toBe(false);
    expect(isSameVietnamDay(vn('2026-12-16T00:30:00+07:00'), new Date('2026-12-15T17:30:00Z'))).toBe(true);
  });

  it('gives the same days whatever the browser time zone is', () => {
    setProcessTimeZone('America/New_York');
    try {
      expect(calendarWindow('WEEK', vn('2026-12-16T10:00:00+07:00'))).toEqual(WEEK_FROM_14_DEC);
      expect(todayInVietnam(vn('2026-12-16T00:30:00+07:00')).toISOString()).toBe(vnMidnight('2026-12-16'));
      expect(daysOf(WEEK_FROM_14_DEC)[0].start.toISOString()).toBe(vnMidnight('2026-12-14'));
      expect(rangeLabel(WEEK_FROM_14_DEC)).toBe('14/12/2026 – 20/12/2026');
    } finally {
      setProcessTimeZone(undefined);
    }
  });
});

describe('placing events on calendar days [QE-105]', () => {
  const days = daysOf(WEEK_FROM_14_DEC);
  const placedOn = (items: CalendarEventItem[], key: string): string[] => {
    const index = days.findIndex((day) => day.key === key);
    return ids(placeInDays(items, days)[index]);
  };

  it('puts a same-day event on its day only', () => {
    const items = [item('A', '2026-12-15T08:00:00+07:00', '2026-12-15T11:30:00+07:00')];

    expect(placedOn(items, '2026-12-14')).toEqual([]);
    expect(placedOn(items, '2026-12-15')).toEqual(['A']);
    expect(placedOn(items, '2026-12-16')).toEqual([]);
  });

  it('repeats a multi-day event on every day it covers, like the server window rule', () => {
    const items = [item('B', '2026-12-15T18:00:00+07:00', '2026-12-17T10:00:00+07:00')];

    expect(placedOn(items, '2026-12-15')).toEqual(['B']);
    expect(placedOn(items, '2026-12-16')).toEqual(['B']);
    expect(placedOn(items, '2026-12-17')).toEqual(['B']);
    expect(placedOn(items, '2026-12-18')).toEqual([]);
  });

  it('drops an event that only touches the edge of a day, matching [from, to)', () => {
    // Kết thúc đúng 00:00 và bắt đầu đúng 00:00 ngày hôm sau thì không nằm trong ngày đó.
    const items = [item('C', '2026-12-13T18:00:00+07:00', '2026-12-14T00:00:00+07:00')];

    expect(placedOn(items, '2026-12-14')).toEqual([]);

    const next = [item('D', '2026-12-14T00:00:00+07:00', '2026-12-14T01:00:00+07:00')];
    expect(placedOn(next, '2026-12-14')).toEqual(['D']);
  });

  it('keeps the server order inside a day and returns one list per day', () => {
    const items = [
      item('earlier', '2026-12-13T20:00:00+07:00', '2026-12-14T09:00:00+07:00'),
      item('morning', '2026-12-14T08:00:00+07:00', '2026-12-14T09:00:00+07:00'),
      item('evening', '2026-12-14T18:00:00+07:00', '2026-12-14T20:00:00+07:00'),
    ];

    const placed = placeInDays(items, days);

    expect(placed).toHaveLength(DAYS_PER_WEEK);
    expect(ids(placed[0])).toEqual(['earlier', 'morning', 'evening']);
  });

  it('ignores events outside the window', () => {
    const items = [item('last-week', '2026-12-10T08:00:00+07:00', '2026-12-10T10:00:00+07:00')];

    expect(placeInDays(items, days).flat()).toEqual([]);
  });
});

describe('event time label on a calendar day [QE-105]', () => {
  const days = daysOf(WEEK_FROM_14_DEC);
  const day = (key: string) => days.find((entry) => entry.key === key)!;

  it('shows start and end for an event that begins and ends on that day', () => {
    const items = item('A', '2026-12-15T08:00:00+07:00', '2026-12-15T11:30:00+07:00');

    expect(eventTimeLabel(items, day('2026-12-15'))).toBe('08:00 – 11:30');
  });

  it('shows where a multi-day event ends on its first day', () => {
    const items = item('B', '2026-12-15T18:00:00+07:00', '2026-12-17T10:00:00+07:00');

    expect(eventTimeLabel(items, day('2026-12-15'))).toBe('18:00 → 10:00 17/12');
  });

  it('shows only the end time on the last day of a multi-day event', () => {
    const items = item('B', '2026-12-15T18:00:00+07:00', '2026-12-17T10:00:00+07:00');

    expect(eventTimeLabel(items, day('2026-12-17'))).toBe('→ 10:00');
  });

  it('says the event lasts the whole day in between', () => {
    const items = item('B', '2026-12-15T18:00:00+07:00', '2026-12-17T10:00:00+07:00');

    expect(eventTimeLabel(items, day('2026-12-16'))).toBe('Cả ngày');
  });
});
