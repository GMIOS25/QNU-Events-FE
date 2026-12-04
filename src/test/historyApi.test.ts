import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fetchAllHistory } from '../api/events';

function pageResponse(eventIds: string[], number: number, totalPages: number, totalElements: number) {
  return new Response(
    JSON.stringify({
      content: eventIds.map((eventId) => ({ eventId })),
      number,
      size: eventIds.length,
      totalPages,
      totalElements,
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
}

describe('fetchAllHistory [QE-153]', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('walks every page instead of a single hard-capped request', async () => {
    const requestedUrls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      requestedUrls.push(url);
      const page = Number(new URL(url, 'http://localhost').searchParams.get('page'));
      if (page === 0) return pageResponse(['e1', 'e2'], 0, 3, 5);
      if (page === 1) return pageResponse(['e3', 'e4'], 1, 3, 5);
      return pageResponse(['e5'], 2, 3, 5);
    });

    const items = await fetchAllHistory(2);

    expect(items.map((i) => i.eventId)).toEqual(['e1', 'e2', 'e3', 'e4', 'e5']);
    expect(requestedUrls).toHaveLength(3);
    expect(requestedUrls.every((u) => u.includes('size=2'))).toBe(true);
    expect(requestedUrls.some((u) => u.includes('size=1000'))).toBe(false);
  });

  it('stops when the server returns an empty page to avoid an infinite loop', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => pageResponse([], 0, 99, 0));

    const items = await fetchAllHistory(50);

    expect(items).toEqual([]);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
