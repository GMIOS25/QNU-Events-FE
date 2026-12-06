import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fetchActivityCategories } from '../api/events';

const categories = [
  { code: 'SCIENCE_SEMINAR', name: 'Hội thảo khoa học', defaultPoints: 5 },
  { code: 'WORKSHOP', name: 'Workshop', defaultPoints: 3 },
];

describe('fetchActivityCategories [QE-12]', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('loads the activity categories with a GET to the categories endpoint', async () => {
    let requestedUrl = '';
    let requestedMethod = '';
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      requestedUrl = typeof input === 'string' ? input : input.toString();
      requestedMethod = init?.method ?? 'GET';
      return new Response(JSON.stringify(categories), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const result = await fetchActivityCategories();

    expect(result).toEqual(categories);
    expect(requestedUrl).toBe('/api/v1/activity-categories');
    expect(requestedMethod).toBe('GET');
  });
});
