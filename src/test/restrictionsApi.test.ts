import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fetchMyRestrictions, liftRestriction } from '../api/restrictions';
import { ApiErrorException } from '../api/client';
import type { StudentRestrictionDto } from '../features/restrictions/types';

const RESTRICTION_ID = '11111111-2222-3333-4444-555555555555';

const sampleDto: StudentRestrictionDto = {
  id: RESTRICTION_ID,
  studentId: 'std-1',
  sourceEventId: 'evt-1',
  sourceEventTitle: 'Hội thảo AI 2026',
  bannedUntil: '2026-12-23T12:00:00Z',
  status: 'LIFTED',
  pausedByAppealId: null,
  liftedBy: 'owner-1',
  liftedReason: 'Sinh viên có giấy xác nhận bệnh viện.',
  liftedAt: '2026-12-16T12:05:00Z',
  createdAt: '2026-12-16T10:00:00Z',
};

describe('restrictions API [QE-14]', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('fetches current student active/paused restrictions from GET /api/v1/me/restrictions', async () => {
    const activeDto: StudentRestrictionDto = {
      ...sampleDto,
      status: 'ACTIVE',
      liftedBy: null,
      liftedReason: null,
      liftedAt: null,
    };
    const captured: { url: string; method: string } = { url: '', method: '' };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      captured.url = typeof input === 'string' ? input : input.toString();
      captured.method = init?.method ?? 'GET';
      return new Response(JSON.stringify([activeDto]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const result = await fetchMyRestrictions();

    expect(result).toEqual([activeDto]);
    expect(captured).toEqual({
      url: '/api/v1/me/restrictions',
      method: 'GET',
    });
  });

  it('propagates ApiErrorException when GET /api/v1/me/restrictions fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          code: 'FORBIDDEN',
          message: 'Chỉ sinh viên mới được xem chế tài cá nhân.',
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      )
    );

    await expect(fetchMyRestrictions()).rejects.toBeInstanceOf(ApiErrorException);
  });

  it('posts lift reason to POST /api/v1/restrictions/{id}/lift and returns StudentRestrictionDto', async () => {
    const captured: { url: string; method: string; body: unknown } = {
      url: '',
      method: '',
      body: undefined,
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      captured.url = typeof input === 'string' ? input : input.toString();
      captured.method = init?.method ?? 'GET';
      captured.body = init?.body ? JSON.parse(String(init.body)) : undefined;
      return new Response(JSON.stringify(sampleDto), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const result = await liftRestriction(`  ${RESTRICTION_ID}  `, {
      reason: 'Sinh viên có giấy xác nhận bệnh viện.',
    });

    expect(result).toEqual(sampleDto);
    expect(captured).toEqual({
      url: `/api/v1/restrictions/${RESTRICTION_ID}/lift`,
      method: 'POST',
      body: { reason: 'Sinh viên có giấy xác nhận bệnh viện.' },
    });
  });

  it('propagates ApiErrorException when server rejects the lift request', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          code: 'FORBIDDEN',
          message: 'Không có quyền thực hiện thao tác này.',
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      )
    );

    await expect(
      liftRestriction(RESTRICTION_ID, { reason: 'Gỡ thử' })
    ).rejects.toBeInstanceOf(ApiErrorException);
  });
});
