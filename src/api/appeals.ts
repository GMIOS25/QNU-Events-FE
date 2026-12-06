import { apiClient } from './client';
import type { Page } from '../features/events/types';
import type {
  AppealDto,
  CreateAppealRequest,
  DecideAppealRequest,
  EscalateAppealRequest,
  MyAppealsQuery,
  ReviewQueueQuery,
} from '../features/appeal/types';

/** Nộp khiếu nại Vòng 1 (UC022). */
export async function submitAppeal(eventId: string, body: CreateAppealRequest): Promise<AppealDto> {
  return apiClient<AppealDto>(`/api/v1/events/${eventId}/appeals`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** Phúc khảo Vòng 2 (UC023) — chỉ khi AppealDto.canEscalate = true. */
export async function escalateAppeal(appealId: string, body: EscalateAppealRequest): Promise<AppealDto> {
  return apiClient<AppealDto>(`/api/v1/appeals/${appealId}/escalate`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** Đơn khiếu nại của chính sinh viên, sắp createdAt DESC. */
export async function fetchMyAppeals(params?: MyAppealsQuery): Promise<Page<AppealDto>> {
  const query = new URLSearchParams();
  if (params?.eventId) query.set('eventId', params.eventId);
  if (params?.status) query.set('status', params.status);
  if (params?.page !== undefined) query.set('page', params.page.toString());
  if (params?.size !== undefined) query.set('size', params.size.toString());
  const qs = query.toString();
  return apiClient<Page<AppealDto>>(`/api/v1/me/appeals${qs ? `?${qs}` : ''}`);
}

// ---------------- QE-159: hàng chờ & quyết định của người xử lý ----------------

export type AppealReviewerRole = 'CVHT' | 'EVENT_OWNER';

const REVIEW_BASE: Record<AppealReviewerRole, string> = {
  CVHT: '/api/v1/advisor/appeals',
  EVENT_OWNER: '/api/v1/owner/appeals',
};

/** CVHT: đơn Vòng 1 thuộc lớp phụ trách. EVENT_OWNER: Vòng 2 + NO_SHOW_WAIVER của sự kiện mình. */
export async function fetchReviewAppeals(
  role: AppealReviewerRole,
  params?: ReviewQueueQuery
): Promise<Page<AppealDto>> {
  const query = new URLSearchParams();
  if (params?.status) query.set('status', params.status);
  if (params?.eventId) query.set('eventId', params.eventId);
  if (params?.page !== undefined) query.set('page', params.page.toString());
  if (params?.size !== undefined) query.set('size', params.size.toString());
  const qs = query.toString();
  return apiClient<Page<AppealDto>>(`${REVIEW_BASE[role]}${qs ? `?${qs}` : ''}`);
}

export async function decideAppeal(
  role: AppealReviewerRole,
  appealId: string,
  body: DecideAppealRequest
): Promise<AppealDto> {
  return apiClient<AppealDto>(`${REVIEW_BASE[role]}/${appealId}/decide`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}
