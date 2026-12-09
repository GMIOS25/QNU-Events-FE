import { describe, it, expect } from 'vitest';
import { ApiErrorException } from '../api/client';
import {
  CANCELLATION_CUTOFF_HOURS,
  CANCELLATION_CUTOFF_MS,
  getCancellationCutoffAt,
  evaluateCancelEligibility,
  mapCancelError,
} from '../features/registration/cancelRules';

describe('cancelRules', () => {
  const startAt = '2026-12-20T12:00:00.000Z';
  const startMs = new Date(startAt).getTime();
  const cutoffMs = startMs - 12 * 60 * 60 * 1000;

  describe('getCancellationCutoffAt', () => {
    it('computes exact T - 12h Date for a valid startAt', () => {
      expect(CANCELLATION_CUTOFF_HOURS).toBe(12);
      expect(CANCELLATION_CUTOFF_MS).toBe(12 * 60 * 60 * 1000);
      const cutoff = getCancellationCutoffAt(startAt);
      expect(cutoff).toBeInstanceOf(Date);
      expect(cutoff?.getTime()).toBe(cutoffMs);
    });

    it('returns null when startAt is missing or invalid', () => {
      expect(getCancellationCutoffAt(null)).toBeNull();
      expect(getCancellationCutoffAt(undefined)).toBeNull();
      expect(getCancellationCutoffAt('')).toBeNull();
      expect(getCancellationCutoffAt('not-a-date')).toBeNull();
    });
  });

  describe('evaluateCancelEligibility', () => {
    it('allows REGISTERED cancellation 1ms before T - 12h and blocks inclusively at/after T - 12h', () => {
      const before = evaluateCancelEligibility({
        status: 'REGISTERED',
        startAt,
        eventStatus: 'PUBLISHED',
        nowMs: cutoffMs - 1,
      });
      expect(before).toEqual({
        showCancelAction: true,
        canCancel: true,
        isWaitlistExempt: false,
        isCutoffPassed: false,
        cutoffAt: new Date(cutoffMs),
      });

      const exact = evaluateCancelEligibility({
        status: 'REGISTERED',
        startAt,
        eventStatus: 'PUBLISHED',
        nowMs: cutoffMs,
      });
      expect(exact).toEqual({
        showCancelAction: true,
        canCancel: false,
        isWaitlistExempt: false,
        isCutoffPassed: true,
        cutoffAt: new Date(cutoffMs),
        reason: 'CUTOFF_PASSED',
      });

      const after = evaluateCancelEligibility({
        status: 'REGISTERED',
        startAt,
        eventStatus: 'PUBLISHED',
        nowMs: cutoffMs + 1,
      });
      expect(after).toEqual({
        showCancelAction: true,
        canCancel: false,
        isWaitlistExempt: false,
        isCutoffPassed: true,
        cutoffAt: new Date(cutoffMs),
        reason: 'CUTOFF_PASSED',
      });
    });

    it('hides cancel action with EVENT_STARTED once nowMs >= startAt for REGISTERED while [T-12h, startAt) shows CUTOFF_PASSED', () => {
      const justBeforeStart = evaluateCancelEligibility({
        status: 'REGISTERED',
        startAt,
        eventStatus: 'PUBLISHED',
        nowMs: startMs - 1,
      });
      expect(justBeforeStart).toEqual({
        showCancelAction: true,
        canCancel: false,
        isWaitlistExempt: false,
        isCutoffPassed: true,
        cutoffAt: new Date(cutoffMs),
        reason: 'CUTOFF_PASSED',
      });

      for (const nowMs of [startMs, startMs + 3_600_000]) {
        const started = evaluateCancelEligibility({
          status: 'REGISTERED',
          startAt,
          eventStatus: 'PUBLISHED',
          nowMs,
        });
        expect(started).toEqual({
          showCancelAction: false,
          canCancel: false,
          isWaitlistExempt: false,
          isCutoffPassed: false,
          cutoffAt: new Date(cutoffMs),
          reason: 'EVENT_STARTED',
        });
      }
    });

    it('exempts WAITING_LIST from 12h cutoff and attendanceStatus before, at, after T - 12h, and after startAt', () => {
      for (const nowMs of [cutoffMs - 60_000, cutoffMs, cutoffMs + 60_000, startMs, startMs + 3_600_000]) {
        for (const attendanceStatus of [undefined, null, 'NOT_CHECKED_IN', 'ACCEPTED', 'PENDING', 'REJECTED']) {
          const result = evaluateCancelEligibility({
            status: 'WAITING_LIST',
            startAt,
            eventStatus: 'PUBLISHED',
            attendanceStatus,
            nowMs,
          });
          expect(result).toEqual({
            showCancelAction: true,
            canCancel: true,
            isWaitlistExempt: true,
            isCutoffPassed: false,
            cutoffAt: new Date(cutoffMs),
          });
        }
      }
    });

    it('hides cancel action for non-cancelable statuses (CANCELLED, NO_SHOW, null, undefined)', () => {
      for (const status of ['CANCELLED', 'NO_SHOW', null, undefined] as const) {
        const result = evaluateCancelEligibility({
          status,
          startAt,
          eventStatus: 'PUBLISHED',
          nowMs: cutoffMs - 3_600_000,
        });
        expect(result.showCancelAction).toBe(false);
        expect(result.canCancel).toBe(false);
        expect(result.reason).toBe('NOT_CANCELABLE_STATUS');
      }
    });

    it('hides cancel action when eventStatus is not PUBLISHED (DRAFT / CANCELLED)', () => {
      for (const eventStatus of ['DRAFT', 'CANCELLED'] as const) {
        const result = evaluateCancelEligibility({
          status: 'REGISTERED',
          startAt,
          eventStatus,
          nowMs: cutoffMs - 3_600_000,
        });
        expect(result).toEqual({
          showCancelAction: false,
          canCancel: false,
          isWaitlistExempt: false,
          isCutoffPassed: false,
          cutoffAt: new Date(cutoffMs),
          reason: 'NOT_PUBLISHED',
        });
      }
    });

    it('allows REJECTED, NOT_CHECKED_IN, null, and undefined attendanceStatus for REGISTERED before cutoff', () => {
      for (const attendanceStatus of ['REJECTED', 'NOT_CHECKED_IN', null, undefined] as const) {
        const result = evaluateCancelEligibility({
          status: 'REGISTERED',
          startAt,
          eventStatus: 'PUBLISHED',
          attendanceStatus,
          nowMs: cutoffMs - 3_600_000,
        });
        expect(result).toEqual({
          showCancelAction: true,
          canCancel: true,
          isWaitlistExempt: false,
          isCutoffPassed: false,
          cutoffAt: new Date(cutoffMs),
        });
      }
    });

    it('blocks cancellation when attendanceStatus is ACCEPTED or PENDING', () => {
      const accepted = evaluateCancelEligibility({
        status: 'REGISTERED',
        startAt,
        eventStatus: 'PUBLISHED',
        attendanceStatus: 'ACCEPTED',
        nowMs: cutoffMs - 3_600_000,
      });
      expect(accepted).toEqual({
        showCancelAction: false,
        canCancel: false,
        isWaitlistExempt: false,
        isCutoffPassed: false,
        cutoffAt: new Date(cutoffMs),
        reason: 'ALREADY_CHECKED_IN',
      });

      const pending = evaluateCancelEligibility({
        status: 'REGISTERED',
        startAt,
        eventStatus: 'PUBLISHED',
        attendanceStatus: 'PENDING',
        nowMs: cutoffMs - 3_600_000,
      });
      expect(pending).toEqual({
        showCancelAction: false,
        canCancel: false,
        isWaitlistExempt: false,
        isCutoffPassed: false,
        cutoffAt: new Date(cutoffMs),
        reason: 'ATTENDANCE_PENDING',
      });
    });

    it('blocks REGISTERED when serverCutoffBlocked is true even if client nowMs < cutoff', () => {
      const result = evaluateCancelEligibility({
        status: 'REGISTERED',
        startAt,
        eventStatus: 'PUBLISHED',
        nowMs: cutoffMs - 3_600_000,
        serverCutoffBlocked: true,
      });
      expect(result).toEqual({
        showCancelAction: true,
        canCancel: false,
        isWaitlistExempt: false,
        isCutoffPassed: true,
        cutoffAt: new Date(cutoffMs),
        reason: 'CUTOFF_PASSED',
      });
    });
  });

  describe('mapCancelError', () => {
    it.each([
      {
        code: 'CANCELLATION_CUTOFF_PASSED',
        status: 409,
        isCutoffError: true,
        shouldRefetch: true,
        snippet: '12 giờ',
      },
      {
        code: 'ALREADY_CHECKED_IN',
        status: 409,
        isCutoffError: false,
        shouldRefetch: true,
        snippet: 'điểm danh',
      },
      {
        code: 'VERSION_CONFLICT',
        status: 409,
        isCutoffError: false,
        shouldRefetch: true,
        snippet: 'trạng thái hiện tại',
      },
      {
        code: 'NOT_FOUND',
        status: 404,
        isCutoffError: false,
        shouldRefetch: true,
        snippet: 'Không tìm thấy',
      },
      {
        code: 'FORBIDDEN',
        status: 403,
        isCutoffError: false,
        shouldRefetch: false,
        snippet: 'không có quyền',
      },
      {
        code: 'VALIDATION_FAILED',
        status: 400,
        isCutoffError: false,
        shouldRefetch: false,
        snippet: 'không hợp lệ',
      },
    ])(
      'maps real ApiErrorException for $code with shouldRefetch=$shouldRefetch',
      ({ code, status, isCutoffError, shouldRefetch, snippet }) => {
        const err = new ApiErrorException(status, {
          code,
          message: code === 'VALIDATION_FAILED' ? 'Header Idempotency-Key không hợp lệ.' : 'Raw BE message',
        });
        const mapped = mapCancelError(err);
        expect(mapped.code).toBe(code);
        expect(mapped.isCutoffError).toBe(isCutoffError);
        expect(mapped.shouldRefetch).toBe(shouldRefetch);
        expect(mapped.message).toContain(snippet);
      }
    );

    it('maps CANCELLATION_CUTOFF_PASSED with isCutoffError: true', () => {
      const mapped = mapCancelError({ apiError: { code: 'CANCELLATION_CUTOFF_PASSED', message: 'raw' } });
      expect(mapped.code).toBe('CANCELLATION_CUTOFF_PASSED');
      expect(mapped.isCutoffError).toBe(true);
      expect(mapped.shouldRefetch).toBe(true);
      expect(mapped.message).toContain('12 giờ');
    });

    it('maps ALREADY_CHECKED_IN, VERSION_CONFLICT, NOT_FOUND, and FORBIDDEN', () => {
      const checkedIn = mapCancelError({ apiError: { code: 'ALREADY_CHECKED_IN' } });
      expect(checkedIn.code).toBe('ALREADY_CHECKED_IN');
      expect(checkedIn.isCutoffError).toBe(false);
      expect(checkedIn.shouldRefetch).toBe(true);
      expect(checkedIn.message).toContain('điểm danh');

      const conflict = mapCancelError({ apiError: { code: 'VERSION_CONFLICT' } });
      expect(conflict.code).toBe('VERSION_CONFLICT');
      expect(conflict.isCutoffError).toBe(false);
      expect(conflict.shouldRefetch).toBe(true);
      expect(conflict.message).toContain('trạng thái hiện tại');

      const notFound = mapCancelError({ apiError: { code: 'NOT_FOUND' } });
      expect(notFound.code).toBe('NOT_FOUND');
      expect(notFound.isCutoffError).toBe(false);
      expect(notFound.shouldRefetch).toBe(true);
      expect(notFound.message).toContain('Không tìm thấy');

      const forbidden = mapCancelError({ apiError: { code: 'FORBIDDEN' } });
      expect(forbidden.code).toBe('FORBIDDEN');
      expect(forbidden.isCutoffError).toBe(false);
      expect(forbidden.shouldRefetch).toBe(false);
      expect(forbidden.message).toContain('không có quyền');
    });

    it('maps VALIDATION_FAILED with apiMessage or fallback and handles unknown errors', () => {
      const validationWithMsg = mapCancelError({
        apiError: { code: 'VALIDATION_FAILED', message: 'Header Idempotency-Key không hợp lệ' },
      });
      expect(validationWithMsg).toEqual({
        code: 'VALIDATION_FAILED',
        message: 'Header Idempotency-Key không hợp lệ',
        isCutoffError: false,
        shouldRefetch: false,
      });

      const validationFallback = mapCancelError({ apiError: { code: 'VALIDATION_FAILED' } });
      expect(validationFallback).toEqual({
        code: 'VALIDATION_FAILED',
        message: 'Yêu cầu hủy đăng ký không hợp lệ.',
        isCutoffError: false,
        shouldRefetch: false,
      });

      const unknownWithApiMsg = mapCancelError({ apiError: { code: 'SOMETHING_NEW', message: 'Chi tiết lỗi' } });
      expect(unknownWithApiMsg).toEqual({
        code: 'SOMETHING_NEW',
        message: 'Chi tiết lỗi',
        isCutoffError: false,
        shouldRefetch: false,
      });

      const unknownEmpty = mapCancelError(new Error('Network down'));
      expect(unknownEmpty).toEqual({
        code: undefined,
        message: 'Không thể hủy đăng ký. Vui lòng thử lại.',
        isCutoffError: false,
        shouldRefetch: false,
      });
    });
  });
});
