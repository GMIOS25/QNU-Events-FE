import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fetchEvidenceFile } from '../api/files';
import { ApiErrorException, setTokenProvider } from '../api/client';
import { formatElapsed } from '../lib/time';

describe('fetchEvidenceFile [QE-159]', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    setTokenProvider(() => 'jwt-reviewer');
  });

  it('sends the bearer token and returns the blob', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('png', { status: 200, headers: { 'Content-Type': 'image/png' } }));

    const blob = await fetchEvidenceFile('ev-1');

    expect(await blob.text()).toBe('png');
    const [url, init] = fetchSpy.mock.calls[0];
    expect(String(url)).toContain('/api/v1/review/evidences/ev-1/file');
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer jwt-reviewer');
  });

  it('throws ApiErrorException with the server error on 403', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ code: 'NOT_FOUND', message: 'Không tìm thấy' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    await expect(fetchEvidenceFile('ev-1')).rejects.toMatchObject({
      status: 403,
      apiError: { code: 'NOT_FOUND' },
    });
    await expect(fetchEvidenceFile('ev-1')).rejects.toBeInstanceOf(ApiErrorException);
  });
});

describe('formatElapsed [QE-159]', () => {
  const now = new Date('2026-12-05T12:00:00Z').getTime();
  it('formats days/hours, hours/minutes and minutes', () => {
    expect(formatElapsed('2026-12-03T09:00:00Z', now)).toBe('2 ngày 3 giờ');
    expect(formatElapsed('2026-12-05T06:50:00Z', now)).toBe('5 giờ 10 phút');
    expect(formatElapsed('2026-12-05T11:52:00Z', now)).toBe('8 phút');
    expect(formatElapsed(undefined, now)).toBe('—');
  });
});
