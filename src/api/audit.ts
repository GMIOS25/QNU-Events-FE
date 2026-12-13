import { apiClient } from './client';
import type { Page } from '../features/events/types';
import type { AuditLogDto, AuditLogQuery } from '../features/audit/types';

/**
 * GET /api/v1/admin/audit-logs (chỉ SYSTEM_ADMIN). Mỗi lần gọi BE ghi thêm AUDIT_LOG_SEARCHED,
 * nên FE chỉ gọi khi người dùng bấm Tìm / đổi trang (không gọi theo từng phím gõ).
 */
export async function searchAuditLogs(query: AuditLogQuery): Promise<Page<AuditLogDto>> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null) continue;
    const text = String(value).trim();
    if (text !== '') params.set(key, text);
  }
  const qs = params.toString();
  return apiClient<Page<AuditLogDto>>(`/api/v1/admin/audit-logs${qs ? `?${qs}` : ''}`);
}

/** Danh sách action đã từng ghi (theo thứ tự chữ cái), dùng cho dropdown bộ lọc. Không ghi audit. */
export async function fetchAuditActions(): Promise<string[]> {
  return apiClient<string[]>('/api/v1/admin/audit-logs/actions');
}
