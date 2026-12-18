import { apiClient, apiClientBlobWithMeta } from './client';
import type { OrgClass } from '../features/events/types';
import {
  buildExportQueryParams,
  defaultExportFilename,
  parseContentDispositionFilename,
  parseExportRowCount,
  type EventAttendanceExportFilters,
  type EventAttendanceExportResult,
} from '../features/events/exportUtils';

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
