import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fetchCalendar } from '../api/events';
import { ApiErrorException } from '../api/client';
import type { CalendarEventItem } from '../features/events/types';

const HTTP_OK = 200;
const HTTP_BAD_REQUEST = 400;
const EVENT_POINTS = 5;

interface CapturedRequest {
  url: string;
  method: string;
  body: unknown;
}

function stubRequest(status: number, body?: unknown): CapturedRequest {
  const request: CapturedRequest = { url: '', method: '', body: undefined };
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    request.url = typeof input === 'string' ? input : input.toString();
    request.method = init?.method ?? 'GET';
    request.body = init?.body ? JSON.parse(String(init.body)) : undefined;
    return new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    });
  });
  return request;
}

const WEEK = {
  view: 'WEEK' as const,
  from: '2026-12-13T17:00:00.000Z',
  to: '2026-12-20T17:00:00.000Z',
};

const item: CalendarEventItem = {
  id: 'evt-1',
  title: 'Hội thảo Trí tuệ Nhân tạo',
  location: 'Hội trường B',
  startAt: '2026-12-14T01:00:00.000Z',
  endAt: '2026-12-14T04:30:00.000Z',
  status: 'PUBLISHED',
  activityType: 'Hội thảo học thuật',
  activityPoints: EVENT_POINTS,
  cancelReason: null,
  myRegistrationStatus: 'REGISTERED',
};

describe('event calendar API [QE-105]', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('asks for the week with GET and no perspective when none is given', async () => {
    const request = stubRequest(HTTP_OK, [item]);

    const result = await fetchCalendar(WEEK);

    const url = new URL(request.url, 'http://localhost');
    expect(url.pathname).toBe('/api/v1/events/calendar');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      view: 'WEEK',
      from: '2026-12-13T17:00:00.000Z',
      to: '2026-12-20T17:00:00.000Z',
    });
    expect(request.method).toBe('GET');
    expect(request.body).toBeUndefined();
    expect(result).toEqual([item]);
  });

  it('passes the chosen perspective and a month window', async () => {
    const request = stubRequest(HTTP_OK, []);

    await fetchCalendar({
      view: 'MONTH',
      from: '2026-11-29T17:00:00.000Z',
      to: '2027-01-10T17:00:00.000Z',
      as: 'STUDENT',
    });

    const url = new URL(request.url, 'http://localhost');
    expect(url.pathname).toBe('/api/v1/events/calendar');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      view: 'MONTH',
      from: '2026-11-29T17:00:00.000Z',
      to: '2027-01-10T17:00:00.000Z',
      as: 'STUDENT',
    });
  });

  it('raises the server message when the window is rejected', async () => {
    const error = {
      code: 'VALIDATION_FAILED',
      message: 'Lịch WEEK chỉ tra được tối đa 7 ngày.',
      details: { fields: { to: 'Lịch WEEK chỉ tra được tối đa 7 ngày.' } },
    };
    stubRequest(HTTP_BAD_REQUEST, error);

    await expect(fetchCalendar({ ...WEEK, to: '2026-12-21T17:00:00.000Z' })).rejects.toMatchObject({
      status: HTTP_BAD_REQUEST,
      apiError: error,
    });
    await expect(fetchCalendar(WEEK)).rejects.toBeInstanceOf(ApiErrorException);
  });
});
