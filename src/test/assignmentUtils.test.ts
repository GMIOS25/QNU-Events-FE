import { describe, it, expect } from 'vitest';
import { ApiErrorException } from '../api/client';
import {
  CLASS_ASSIGNMENT_TYPE_LABELS,
  describeApiError,
  shortenId,
} from '../features/admin/assignmentUtils';

describe('describeApiError', () => {
  it('explains a VERSION_CONFLICT as an active assignment instead of the raw server message', () => {
    const err = new ApiErrorException(409, {
      code: 'VERSION_CONFLICT',
      message: 'Xung đột dữ liệu.',
    });

    expect(describeApiError(err, 'dự phòng')).toBe(
      'Người dùng này đã có phân công còn hiệu lực với lớp này.'
    );
  });

  it('shows the server message when the user or the class is not found', () => {
    const err = new ApiErrorException(404, {
      code: 'NOT_FOUND',
      message: 'Không tìm thấy người dùng.',
    });

    expect(describeApiError(err, 'dự phòng')).toBe('Không tìm thấy người dùng.');
  });

  it('appends the per-field reasons of a validation error', () => {
    const err = new ApiErrorException(400, {
      code: 'VALIDATION_FAILED',
      message: 'Dữ liệu gửi lên không hợp lệ.',
      details: { fields: { userId: 'Phải là UUID.', classId: 'Phải là UUID.' } },
    });

    expect(describeApiError(err, 'dự phòng')).toBe(
      'Dữ liệu gửi lên không hợp lệ. (Phải là UUID. Phải là UUID.)'
    );
  });

  it('falls back instead of showing raw browser text when the error is not an API error', () => {
    expect(describeApiError(new TypeError('Failed to fetch'), 'dự phòng')).toBe('dự phòng');
    expect(describeApiError('giá trị lạ', 'dự phòng')).toBe('dự phòng');
  });
});

describe('assignment helpers', () => {
  it('labels both assignment types in Vietnamese', () => {
    expect(CLASS_ASSIGNMENT_TYPE_LABELS.BCS).toBe('Ban cán sự lớp');
    expect(CLASS_ASSIGNMENT_TYPE_LABELS.ADVISOR).toBe('Cố vấn học tập');
  });

  it('shortens long identifiers but keeps short ones intact', () => {
    expect(shortenId('0b2d1a15-ae2c-4046-81e4-fd24ad0eb2c9')).toBe('0b2d1a15…');
    expect(shortenId('cls-1')).toBe('cls-1');
  });
});
