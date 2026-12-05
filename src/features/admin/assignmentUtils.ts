import type { ApiError } from '../../api/client';
import type { ClassAssignmentType } from './types';

export const CLASS_ASSIGNMENT_TYPE_LABELS: Record<ClassAssignmentType, string> = {
  BCS: 'Ban cán sự lớp',
  ADVISOR: 'Cố vấn học tập',
};

export function describeApiError(err: unknown, fallback: string): string {
  const apiError = (err as { apiError?: ApiError } | null)?.apiError;
  if (apiError?.code === 'VERSION_CONFLICT') {
    return 'Người dùng này đã có phân công còn hiệu lực với lớp này.';
  }

  if (!apiError) return fallback;

  const message = apiError.message || fallback;
  const fields = apiError.details?.fields;
  if (fields && typeof fields === 'object' && !Array.isArray(fields)) {
    const reasons = Object.values(fields as Record<string, unknown>).filter(
      (reason): reason is string => typeof reason === 'string'
    );
    if (reasons.length > 0) return `${message} (${reasons.join(' ')})`;
  }
  return message;
}

export function shortenId(id: string): string {
  return id.length > 12 ? `${id.slice(0, 8)}…` : id;
}
