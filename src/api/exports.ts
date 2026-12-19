import { apiClient, apiClientBlobWithMeta } from './client';
import type { EventSummary, OrgClass, Page } from '../features/events/types';
import {
  buildExportQueryParams,
  defaultExportFilename,
  parseContentDispositionFilename,
  parseExportRowCount,
  type EventAttendanceExportFilters,
  type EventAttendanceExportResult,
} from '../features/events/exportUtils';

export interface ExportDepartmentOption {
  id: string;
  code: string;
  name: string;
}

export interface AdminExportEventItem {
  id: string;
  title: string;
  status: EventSummary['status'];
  startAt: string;
  endAt: string;
  location: string;
  activityType: string;
  activityPoints: number;
  quotaTotal: number;
  registeredCount: number;
}

export interface AdminExportEventsQuery {
  q?: string;
  status?: EventSummary['status'];
  page?: number;
  size?: number;
}

/**
 * Downloads a filtered event attendance export (.csv UTF-8 BOM or .xlsx) for an authorized
 * EVENT_OWNER or SYSTEM_ADMIN, returning the Blob plus parsed Content-Disposition & X-Export-Row-Count.
 */
export async function exportEventAttendance(
  eventId: string,
  filters: EventAttendanceExportFilters,
  options?: { signal?: AbortSignal }
): Promise<EventAttendanceExportResult> {
  const query = buildExportQueryParams(filters);
  const endpoint = `/api/v1/events/${encodeURIComponent(eventId)}/export?${query.toString()}`;

  const { blob, headers } = await apiClientBlobWithMeta(endpoint, {
    signal: options?.signal,
  });

  const fallbackFilename = defaultExportFilename(eventId, filters.format);
  const filename = parseContentDispositionFilename(
    headers.get('Content-Disposition'),
    fallbackFilename
  );
  const rowCount = parseExportRowCount(headers.get('X-Export-Row-Count'));
  const contentType = headers.get('Content-Type') || blob.type;

  return {
    blob,
    filename,
    rowCount,
    format: filters.format,
    contentType,
  };
}

/**
 * Fetches QNU organization classes for the export class filter dropdown without coupling to events.ts mocks.
 */
export async function fetchExportClasses(): Promise<OrgClass[]> {
  return apiClient<OrgClass[]>('/api/v1/classes');
}

/**
 * Fetches QNU organization departments for the export departmentId filter dropdown.
 */
export async function fetchExportDepartments(): Promise<ExportDepartmentOption[]> {
  return apiClient<ExportDepartmentOption[]>('/api/v1/exports/departments');
}

/**
 * Fetches all events across owners and statuses for SYSTEM_ADMIN attendance export selection.
 */
export async function fetchAdminExportEvents(
  params?: AdminExportEventsQuery
): Promise<Page<AdminExportEventItem>> {
  const query = new URLSearchParams();
  const trimmedQ = params?.q?.trim();
  if (trimmedQ) {
    query.set('q', trimmedQ);
  }
  if (params?.status) {
    query.set('status', params.status);
  }
  if (params?.page !== undefined) {
    query.set('page', String(params.page));
  }
  if (params?.size !== undefined) {
    query.set('size', String(params.size));
  }
  const qs = query.toString();
  return apiClient<Page<AdminExportEventItem>>(
    `/api/v1/admin/exports/events${qs ? `?${qs}` : ''}`
  );
}
