import { apiClient } from './client';
import type { Page } from '../features/events/types';
import type {
  LiftRestrictionRequest,
  OwnerRestrictionItem,
  OwnerRestrictionsQuery,
  StudentRestrictionDto,
} from '../features/restrictions/types';

/**
 * Lấy danh sách chế tài no-show hiện hành (ACTIVE hoặc PAUSED) của sinh viên đang đăng nhập (QE-14 / R9).
 */
export async function fetchMyRestrictions(): Promise<StudentRestrictionDto[]> {
  return apiClient<StudentRestrictionDto[]>('/api/v1/me/restrictions');
}

/**
 * Lấy danh sách chế tài thuộc các sự kiện do EVENT_OWNER hiện tại sở hữu (QE-226).
 */
export async function fetchOwnerRestrictions(
  params?: OwnerRestrictionsQuery
): Promise<Page<OwnerRestrictionItem>> {
  const query = new URLSearchParams();
  if (params?.status) query.set('status', params.status);
  const keyword = params?.q?.trim();
  if (keyword) query.set('q', keyword);
  if (params?.page !== undefined) query.set('page', String(params.page));
  if (params?.size !== undefined) query.set('size', String(params.size));
  const qs = query.toString();
  return apiClient<Page<OwnerRestrictionItem>>(
    `/api/v1/owner/restrictions${qs ? `?${qs}` : ''}`
  );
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
