import { describe, it, expect, beforeEach, vi } from 'vitest';
import { deleteEvent, fetchEvent, fetchEvents } from '../api/events';
import { ApiErrorException } from '../api/client';

function stubRequest(status: number, body?: unknown) {
  const request: { url: string; method: string; body: unknown } = { url: '', method: '', body: undefined };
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

describe('event perspective and delete API [QE-102]', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('asks for the event in the chosen perspective', async () => {
    const request = stubRequest(200, { id: 'evt-1', status: 'PUBLISHED' });

    await fetchEvent('evt-1', 'STUDENT');

    expect(request).toEqual({ url: '/api/v1/events/evt-1?as=STUDENT', method: 'GET', body: undefined });
  });

  it('loads the event without a perspective when none is given', async () => {
    const request = stubRequest(200, { id: 'evt-1', status: 'PUBLISHED' });

    await fetchEvent('evt-1');

    expect(request.url).toBe('/api/v1/events/evt-1');
  });

  it('lists the events in the chosen perspective', async () => {
    const request = stubRequest(200, { content: [], totalElements: 0 });

    await fetchEvents({ page: 0, size: 12, as: 'OWNER' });

    expect(request.url).toBe('/api/v1/events?page=0&size=12&as=OWNER');
  });

  it('deletes an event with DELETE and no body, and resolves on 204', async () => {
    const request = stubRequest(204);

    const result = await deleteEvent('evt-1');

    expect(result).toBeUndefined();
    expect(request).toEqual({ url: '/api/v1/events/evt-1', method: 'DELETE', body: undefined });
  });

  it('raises the server error when the event cannot be deleted', async () => {
    const error = {
      code: 'VERSION_CONFLICT',
      message: 'Chỉ có thể xóa sự kiện ở trạng thái bản nháp; sự kiện đã công bố phải hủy thay vì xóa.',
      details: { status: 'PUBLISHED' },
    };
    stubRequest(409, error);

    await expect(deleteEvent('evt-1')).rejects.toMatchObject({ status: 409, apiError: error });
    await expect(deleteEvent('evt-1')).rejects.toBeInstanceOf(ApiErrorException);
  });
});
