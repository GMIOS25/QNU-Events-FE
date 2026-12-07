import { describe, it, expect, beforeEach, vi } from 'vitest';
import { cancelEvent, updateEventState } from '../api/events';

const detail = { id: 'evt-1', status: 'PUBLISHED' };

describe('event state and cancel API [QE-32]', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('sends the state action with PATCH to the state endpoint', async () => {
    const request = mockEventRequest(200, detail);

    const result = await updateEventState('evt-1', 'CLOSE_REG');

    expect(result).toEqual(detail);
    expect(request).toEqual({
      url: '/api/v1/events/evt-1/state',
      method: 'PATCH',
      body: { action: 'CLOSE_REG' },
    });
  });

  it('sends the cancel reason with POST to the cancel endpoint', async () => {
    const request = mockEventRequest(200, { ...detail, status: 'CANCELLED' });

    const result = await cancelEvent('evt-1', 'Phòng họp bị sự cố điện.');

    expect(result.status).toBe('CANCELLED');
    expect(request).toEqual({
      url: '/api/v1/events/evt-1/cancel',
      method: 'POST',
      body: { reason: 'Phòng họp bị sự cố điện.' },
    });
  });
});

function mockEventRequest(status: number, body: unknown) {
  const request: { url: string; method: string; body: unknown } = { url: '', method: '', body: undefined };
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    request.url = typeof input === 'string' ? input : input.toString();
    request.method = init?.method ?? 'GET';
    request.body = init?.body ? JSON.parse(String(init.body)) : undefined;
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  return request;
}
