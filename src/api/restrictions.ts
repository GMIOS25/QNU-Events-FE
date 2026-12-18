import { apiClient } from './client';
import type {
  LiftRestrictionRequest,
  StudentRestrictionDto,
} from '../features/restrictions/types';

/**
 * Lấy danh sách chế tài no-show hiện hành (ACTIVE hoặc PAUSED) của sinh viên đang đăng nhập (QE-14 / R9).
 */
export async function fetchMyRestrictions(): Promise<StudentRestrictionDto[]> {
  return apiClient<StudentRestrictionDto[]>('/api/v1/me/restrictions');
}

/**
 * Gỡ thủ công chế tài hạn chế đăng ký 07 ngày (chỉ EVENT_OWNER sở hữu sự kiện nguồn — QE-14).
 */
export async function liftRestriction(
  restrictionId: string,
  body: LiftRestrictionRequest
): Promise<StudentRestrictionDto> {
  return apiClient<StudentRestrictionDto>(
    `/api/v1/restrictions/${encodeURIComponent(restrictionId.trim())}/lift`,
    {
      method: 'POST',
      body: JSON.stringify({ reason: body.reason }),
    }
  );
}
