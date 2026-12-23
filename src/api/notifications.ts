import { apiClient } from './client';

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  payload?: Record<string, unknown>;
  readAt?: string | null;
  createdAt: string;
}

export interface NotificationPageResponse {
  content: NotificationItem[];
  totalElements: number;
  totalPages: number;
  size: number;
  number: number;
  unreadCount: number;
}

export interface NotificationReadAllResponse {
  updatedCount: number;
}

export async function fetchMyNotifications(params?: {
  unreadOnly?: boolean;
  page?: number;
  size?: number;
}): Promise<NotificationPageResponse> {
  const query = new URLSearchParams();
  if (params?.unreadOnly !== undefined) query.set('unreadOnly', String(params.unreadOnly));
  if (params?.page !== undefined) query.set('page', String(params.page));
  if (params?.size !== undefined) query.set('size', String(params.size));
  const qs = query.toString();
  return apiClient<NotificationPageResponse>(`/api/v1/me/notifications${qs ? `?${qs}` : ''}`);
}

export async function markNotificationRead(id: string): Promise<NotificationItem> {
  return apiClient<NotificationItem>(`/api/v1/me/notifications/${encodeURIComponent(id)}/read`, {
    method: 'PATCH',
  });
}

export async function markAllNotificationsRead(): Promise<NotificationReadAllResponse> {
  return apiClient<NotificationReadAllResponse>('/api/v1/me/notifications/read-all', {
    method: 'PATCH',
  });
}
