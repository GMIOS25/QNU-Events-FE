import { apiClient } from './client';
import { createIdempotencyKey } from '../lib/idempotency';
import type {
  ActivityCategory,
  EventUpsert,
  EventSummary,
  EventDetail,
  PreviewResponse,
  PublishRequest,
  OrgClass,
  Page,
  EventQueryParams,
  RegistrationResponse,
  MyRegistrationResponse,
  CancelRegistrationResponse,
  EventQrResponse,
  CheckInResponse,
  GpsCheckInRequest,
  GpsCheckInResponse,
  EvidenceCheckInResponse,
  ProxyEvidenceCheckInResponse,
  OfflineSyncBatchRequest,
  OfflineSyncBatchResponse,
  MyAttendanceResponse,
  HistoryItem,
  HistoryFilterParams,
  EventStateAction,
  EventPerspective,
  CalendarQuery,
  CalendarEventItem,
  EventParticipantsQuery,
  EventParticipantsPage,
} from '../features/events/types';

export async function fetchEvents(params?: EventQueryParams): Promise<Page<EventSummary>> {
  const query = new URLSearchParams();
  if (params?.q) query.set('q', params.q);
  if (params?.activityType) query.set('activityType', params.activityType);
  if (params?.page !== undefined) query.set('page', params.page.toString());
  if (params?.size !== undefined) query.set('size', params.size.toString());
  if (params?.as) query.set('as', params.as);

  const qs = query.toString();
  return apiClient<Page<EventSummary>>(`/api/v1/events${qs ? `?${qs}` : ''}`);
}

export async function fetchEvent(id: string, as?: EventPerspective): Promise<EventDetail> {
  return apiClient<EventDetail>(`/api/v1/events/${id}${as ? `?as=${as}` : ''}`);
}

export async function deleteEvent(id: string): Promise<void> {
  await apiClient<void>(`/api/v1/events/${id}`, { method: 'DELETE' });
}

export async function fetchCalendar(params: CalendarQuery): Promise<CalendarEventItem[]> {
  const query = new URLSearchParams();
  query.set('view', params.view);
  query.set('from', params.from);
  query.set('to', params.to);
  if (params.as) query.set('as', params.as);

  return apiClient<CalendarEventItem[]>(`/api/v1/events/calendar?${query.toString()}`);
}

export async function fetchEventParticipants(
  eventId: string,
  params: EventParticipantsQuery
): Promise<EventParticipantsPage> {
  const query = new URLSearchParams();
  query.set('page', String(params.page));
  query.set('size', String(params.size));
  if (params.status) query.set('status', params.status);
  if (params.attendance) query.set('attendance', params.attendance);
  const keyword = params.q?.trim();
  if (keyword) query.set('q', keyword);

  return apiClient<EventParticipantsPage>(`/api/v1/events/${eventId}/participants?${query.toString()}`);
}

export async function createEvent(data: EventUpsert): Promise<EventDetail> {
  return apiClient<EventDetail>('/api/v1/events', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function updateEvent(id: string, data: EventUpsert & { version: number }): Promise<EventDetail> {
  return apiClient<EventDetail>(`/api/v1/events/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export async function previewEvent(id: string): Promise<PreviewResponse> {
  return apiClient<PreviewResponse>(`/api/v1/events/${id}/preview`);
}

export async function publishEvent(id: string, data: PublishRequest): Promise<EventDetail> {
  return apiClient<EventDetail>(`/api/v1/events/${id}/publish`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function updateEventState(id: string, action: EventStateAction): Promise<EventDetail> {
  return apiClient<EventDetail>(`/api/v1/events/${id}/state`, {
    method: 'PATCH',
    body: JSON.stringify({ action }),
  });
}

export async function cancelEvent(id: string, reason: string): Promise<EventDetail> {
  return apiClient<EventDetail>(`/api/v1/events/${id}/cancel`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}

export async function fetchClasses(): Promise<OrgClass[]> {
  return apiClient<OrgClass[]>('/api/v1/classes');
}

export async function fetchActivityCategories(): Promise<ActivityCategory[]> {
  return apiClient<ActivityCategory[]>('/api/v1/activity-categories');
}

export async function registerEvent(eventId: string, key?: string): Promise<RegistrationResponse> {
  const idempotencyKey = key || createIdempotencyKey();
  return apiClient<RegistrationResponse>(`/api/v1/events/${eventId}/registrations`, {
    method: 'POST',
    idempotencyKey,
  });
}

export async function fetchMyRegistration(eventId: string): Promise<MyRegistrationResponse> {
  return apiClient<MyRegistrationResponse>(`/api/v1/events/${eventId}/registrations/me`);
}

export async function cancelRegistration(eventId: string, key?: string): Promise<CancelRegistrationResponse> {
  const idempotencyKey = key || createIdempotencyKey();
  return apiClient<CancelRegistrationResponse>(`/api/v1/events/${eventId}/registrations/me`, {
    method: 'DELETE',
    idempotencyKey,
  });
}

export async function fetchEventQr(eventId: string): Promise<EventQrResponse> {
  return apiClient<EventQrResponse>(`/api/v1/events/${eventId}/qr`);
}

export async function checkInQr(eventId: string, token: string, key?: string): Promise<CheckInResponse> {
  const idempotencyKey = key || createIdempotencyKey();
  return apiClient<CheckInResponse>(`/api/v1/events/${eventId}/attendance/qr`, {
    method: 'POST',
    idempotencyKey,
    body: JSON.stringify({ token }),
  });
}

export async function checkInGps(
  eventId: string,
  payload: GpsCheckInRequest,
  key?: string
): Promise<GpsCheckInResponse> {
  const idempotencyKey = key || createIdempotencyKey();
  return apiClient<GpsCheckInResponse>(`/api/v1/events/${eventId}/attendance/gps`, {
    method: 'POST',
    idempotencyKey,
    body: JSON.stringify(payload),
  });
}

export async function submitEvidence(
  eventId: string,
  file: File,
  key?: string
): Promise<EvidenceCheckInResponse> {
  const idempotencyKey = key || createIdempotencyKey();
  const formData = new FormData();
  formData.append('file', file);
  return apiClient<EvidenceCheckInResponse>(`/api/v1/events/${eventId}/attendance/evidence`, {
    method: 'POST',
    idempotencyKey,
    body: formData,
  });
}

export async function submitProxyEvidence(
  eventId: string,
  studentCode: string,
  file: File,
  key?: string
): Promise<ProxyEvidenceCheckInResponse> {
  const idempotencyKey = key || createIdempotencyKey();
  const formData = new FormData();
  formData.append('studentCode', studentCode.trim());
  formData.append('file', file);
  return apiClient<ProxyEvidenceCheckInResponse>(`/api/v1/events/${eventId}/attendance/proxy`, {
    method: 'POST',
    idempotencyKey,
    body: formData,
  });
}

export async function syncOfflineAttendance(
  eventId: string,
  payload: OfflineSyncBatchRequest,
  filesByPartName?: Record<string, Blob>,
  key?: string
): Promise<OfflineSyncBatchResponse> {
  const idempotencyKey = key || createIdempotencyKey();
  const fileEntries = filesByPartName ? Object.entries(filesByPartName) : [];
  if (fileEntries.length > 0) {
    const formData = new FormData();
    formData.append('payload', JSON.stringify(payload));
    for (const [partName, blob] of fileEntries) {
      const fileName = blob instanceof File && blob.name ? blob.name : `${partName}.jpg`;
      formData.append(partName, blob, fileName);
    }
    return apiClient<OfflineSyncBatchResponse>(`/api/v1/events/${eventId}/attendance/offline-sync`, {
      method: 'POST',
      idempotencyKey,
      body: formData,
    });
  }

  return apiClient<OfflineSyncBatchResponse>(`/api/v1/events/${eventId}/attendance/offline-sync`, {
    method: 'POST',
    idempotencyKey,
    body: JSON.stringify(payload),
  });
}

export async function fetchMyAttendance(eventId: string): Promise<MyAttendanceResponse> {
  return apiClient<MyAttendanceResponse>(`/api/v1/events/${eventId}/attendance/me`);
}

export async function fetchHistory(params?: HistoryFilterParams): Promise<Page<HistoryItem>> {
  const query = new URLSearchParams();
  if (params?.academicYear) query.set('academicYear', params.academicYear);
  if (params?.semester !== undefined) query.set('semester', params.semester.toString());
  if (params?.attendanceStatus) query.set('attendanceStatus', params.attendanceStatus);
  if (params?.upcoming !== undefined) query.set('upcoming', params.upcoming.toString());
  if (params?.activityType) query.set('activityType', params.activityType);
  if (params?.page !== undefined) query.set('page', params.page.toString());
  if (params?.size !== undefined) query.set('size', params.size.toString());
  if (params?.sort) query.set('sort', params.sort);

  const qs = query.toString();
  return apiClient<Page<HistoryItem>>(`/api/v1/me/history${qs ? `?${qs}` : ''}`);
}

export const HISTORY_SUMMARY_PAGE_SIZE = 100;

/**
 * Tải toàn bộ lịch sử của sinh viên bằng cách duyệt lần lượt từng trang (không cắt cứng số dòng).
 * Dùng cho KPI tổng quan vì BE chưa có endpoint tổng hợp (QE-58).
 */
export async function fetchAllHistory(pageSize = HISTORY_SUMMARY_PAGE_SIZE): Promise<HistoryItem[]> {
  const items: HistoryItem[] = [];
  let page = 0;
  let totalPages = 1;
  while (page < totalPages) {
    const result = await fetchHistory({ page, size: pageSize });
    items.push(...result.content);
    totalPages = result.totalPages;
    // Phòng trường hợp server trả trang rỗng bất thường: dừng để không lặp vô hạn.
    if (result.content.length === 0) break;
    page += 1;
  }
  return items;
}
