import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fetchEventParticipants } from '../api/events';
import { ApiErrorException } from '../api/client';
import type { EventParticipantsPage } from '../features/events/types';

const HTTP_OK = 200;
const HTTP_NOT_FOUND = 404;
const FIRST_PAGE = 0;
const SECOND_PAGE = 1;
const PAGE_SIZE = 20;

interface CapturedRequest {
  url: string;
  method: string;
}

function stubRequest(status: number, body?: unknown): CapturedRequest {
  const request: CapturedRequest = { url: '', method: '' };
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    request.url = typeof input === 'string' ? input : input.toString();
    request.method = init?.method ?? 'GET';
    return new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    });
  });
  return request;
}

function searchParamsOf(request: CapturedRequest): Record<string, string> {
  return Object.fromEntries(new URL(request.url, 'http://localhost').searchParams);
}

const emptyPage: EventParticipantsPage = {
  content: [],
  totalElements: 0,
  totalPages: 0,
  size: PAGE_SIZE,
  number: FIRST_PAGE,
  counters: { registered: 0, waitingList: 0, checkedIn: 0, pendingEvidence: 0 },
};

describe('event participants API [QE-75]', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('asks for a page of people holding a seat when no filter is given', async () => {
    const request = stubRequest(HTTP_OK, emptyPage);

    const result = await fetchEventParticipants('evt-1', { page: FIRST_PAGE, size: PAGE_SIZE });

    const url = new URL(request.url, 'http://localhost');
    expect(url.pathname).toBe('/api/v1/events/evt-1/participants');
    expect(Object.fromEntries(url.searchParams)).toEqual({ page: '0', size: '20' });
    expect(request.method).toBe('GET');
    expect(result).toEqual(emptyPage);
  });

  it('passes the status, attendance and trimmed keyword filters', async () => {
    const request = stubRequest(HTTP_OK, emptyPage);

    await fetchEventParticipants('evt-1', {
      page: SECOND_PAGE,
      size: PAGE_SIZE,
      status: 'WAITING_LIST',
      attendance: 'NOT_CHECKED_IN',
      q: '  nguyen van a  ',
    });

    expect(searchParamsOf(request)).toEqual({
      page: '1',
      size: '20',
      status: 'WAITING_LIST',
      attendance: 'NOT_CHECKED_IN',
      q: 'nguyen van a',
    });
  });

  it('drops a keyword made only of whitespace', async () => {
    const request = stubRequest(HTTP_OK, emptyPage);

    await fetchEventParticipants('evt-1', { page: FIRST_PAGE, size: PAGE_SIZE, q: '   ' });

    expect(searchParamsOf(request)).toEqual({ page: '0', size: '20' });
  });

  it('raises the server error when the event belongs to another owner', async () => {
    const error = { code: 'NOT_FOUND', message: 'Sự kiện không tồn tại hoặc bạn không phải chủ sự kiện.' };
    stubRequest(HTTP_NOT_FOUND, error);

    const query = { page: FIRST_PAGE, size: PAGE_SIZE };

    await expect(fetchEventParticipants('evt-1', query)).rejects.toMatchObject({
      status: HTTP_NOT_FOUND,
      apiError: error,
    });
    await expect(fetchEventParticipants('evt-1', query)).rejects.toBeInstanceOf(ApiErrorException);
  });
});
