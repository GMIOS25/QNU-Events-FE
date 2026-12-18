import { ApiErrorException, type ApiError } from '../../api/client';
import type { RegistrationStatus } from './types';

export type ExportFormat = 'csv' | 'xlsx';

export type ExportAttendanceStatus = 'ACCEPTED' | 'PENDING' | 'REJECTED' | 'NOT_CHECKED_IN';

export type ExportAttendanceMethod =
  | 'DYNAMIC_QR'
  | 'GPS'
  | 'EVIDENCE'
  | 'PROXY_EVIDENCE'
  | 'OFFLINE_QR'
  | 'OFFLINE_GPS';

export interface EventAttendanceExportFilters {
  format: ExportFormat;
  status?: RegistrationStatus;
  attendance?: ExportAttendanceStatus;
  method?: ExportAttendanceMethod;
  classId?: string;
  departmentId?: string;
  q?: string;
}

export interface EventAttendanceExportResult {
  blob: Blob;
  filename: string;
  rowCount: number | null;
  format: ExportFormat;
  contentType: string;
}

export interface ExportOption<Value extends string> {
  readonly value: Value;
  readonly label: string;
  readonly description?: string;
}

export const EXPORT_MAX_KEYWORD_LENGTH = 200;

export const EXPORT_FORMAT_OPTIONS: readonly ExportOption<ExportFormat>[] = [
  {
    value: 'csv',
    label: 'CSV (UTF-8 BOM)',
    description: 'Mở đúng tiếng Việt có dấu trên Excel, chuẩn RFC 4180 và chống Formula Injection.',
  },
  {
    value: 'xlsx',
    label: 'Excel (.xlsx)',
    description: 'Định dạng bảng tính Excel với cột mã dạng Text giữ nguyên số 0 đầu MSSV.',
  },
] as const;

export const EXPORT_STATUS_OPTIONS: readonly ExportOption<RegistrationStatus>[] = [
  { value: 'REGISTERED', label: 'Đã đăng ký' },
  { value: 'WAITING_LIST', label: 'Danh sách chờ' },
  { value: 'CANCELLED', label: 'Đã hủy' },
  { value: 'NO_SHOW', label: 'Vắng mặt (no-show)' },
] as const;

export const EXPORT_ATTENDANCE_OPTIONS: readonly ExportOption<ExportAttendanceStatus>[] = [
  { value: 'ACCEPTED', label: 'Đã điểm danh' },
  { value: 'NOT_CHECKED_IN', label: 'Chưa điểm danh' },
  { value: 'PENDING', label: 'Chờ duyệt' },
  { value: 'REJECTED', label: 'Bị từ chối' },
] as const;

export const EXPORT_METHOD_OPTIONS: readonly ExportOption<ExportAttendanceMethod>[] = [
  { value: 'DYNAMIC_QR', label: 'QR động' },
  { value: 'GPS', label: 'GPS' },
  { value: 'EVIDENCE', label: 'Minh chứng' },
  { value: 'PROXY_EVIDENCE', label: 'Điểm danh thay (minh chứng)' },
  { value: 'OFFLINE_QR', label: 'QR ngoại tuyến' },
  { value: 'OFFLINE_GPS', label: 'GPS ngoại tuyến' },
] as const;

export const APPROVED_EXPORT_COLUMNS = [
  'STT',
  'Mã sự kiện',
  'Tên sự kiện',
  'Loại hoạt động',
  'MSSV',
  'Họ và tên',
  'Mã lớp',
  'Tên lớp',
  'Khoa',
  'Trạng thái đăng ký',
  'Thời gian đăng ký (GMT+7)',
  'Trạng thái điểm danh',
  'Phương thức điểm danh',
  'Thời gian điểm danh (GMT+7)',
  'Điểm hoạt động',
] as const;

const STATUS_LABEL_MAP: Readonly<Record<RegistrationStatus, string>> = Object.fromEntries(
  EXPORT_STATUS_OPTIONS.map((item) => [item.value, item.label])
) as Record<RegistrationStatus, string>;

const ATTENDANCE_LABEL_MAP: Readonly<Record<ExportAttendanceStatus, string>> = Object.fromEntries(
  EXPORT_ATTENDANCE_OPTIONS.map((item) => [item.value, item.label])
) as Record<ExportAttendanceStatus, string>;

const METHOD_LABEL_MAP: Readonly<Record<ExportAttendanceMethod, string>> = Object.fromEntries(
  EXPORT_METHOD_OPTIONS.map((item) => [item.value, item.label])
) as Record<ExportAttendanceMethod, string>;

/**
 * Checks whether the current user/perspective may trigger attendance export on event management UI.
 * Note: server still enforces strict role and event-ownership authorization.
 */
export function canExportEventAttendance(
  roles: readonly string[] | null | undefined,
  isOwnerView: boolean
): boolean {
  if (!roles || roles.length === 0) {
    return false;
  }
  if (roles.includes('SYSTEM_ADMIN')) {
    return true;
  }
  return isOwnerView && roles.includes('EVENT_OWNER');
}

/**
 * Validates client-side export filters before calling the server export endpoint.
 * Leaves UUID syntax checks for classId/departmentId to the backend so legacy non-UUID test fixtures remain compatible.
 */
export function validateExportFilters(filters: EventAttendanceExportFilters): Record<string, string> {
  const fieldErrors: Record<string, string> = {};

  if (filters.format !== 'csv' && filters.format !== 'xlsx') {
    fieldErrors.format = "Định dạng xuất chỉ hỗ trợ 'csv' hoặc 'xlsx'.";
  }

  const trimmedKeyword = filters.q?.trim() ?? '';
  if (trimmedKeyword.length > EXPORT_MAX_KEYWORD_LENGTH) {
    fieldErrors.q = `Từ khóa tìm kiếm tối đa ${EXPORT_MAX_KEYWORD_LENGTH} ký tự.`;
  }

  return fieldErrors;
}

/**
 * Builds canonical query parameters for GET /api/v1/events/{id}/export, omitting blank/undefined filters.
 */
export function buildExportQueryParams(filters: EventAttendanceExportFilters): URLSearchParams {
  const query = new URLSearchParams();
  query.set('format', filters.format);

  const appendIfPresent = (key: string, value: string | undefined) => {
    const trimmed = value?.trim();
    if (trimmed) {
      query.set(key, trimmed);
    }
  };

  appendIfPresent('status', filters.status);
  appendIfPresent('attendance', filters.attendance);
  appendIfPresent('method', filters.method);
  appendIfPresent('classId', filters.classId);
  appendIfPresent('departmentId', filters.departmentId);
  appendIfPresent('q', filters.q);

  return query;
}

/**
 * Returns the canonical fallback filename matching backend Content-Disposition.
 */
export function defaultExportFilename(eventId: string, format: ExportFormat): string {
  return `event-${eventId}-attendance.${format}`;
}

function sanitizeDownloadFilename(rawName: string, fallback: string): string {
  const withoutControlsAndQuotes = Array.from(rawName)
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 0x20 && code !== 0x7f && ch !== '"';
    })
    .join('')
    .trim();
  if (!withoutControlsAndQuotes) {
    return fallback;
  }
  const segments = withoutControlsAndQuotes.split(/[/\\]/).filter(Boolean);
  const basename = segments[segments.length - 1]?.trim() ?? '';
  if (!basename || basename === '.' || basename === '..') {
    return fallback;
  }
  return basename;
}

/**
 * Extracts and sanitizes the filename from a Content-Disposition header (RFC 5987 or standard).
 */
export function parseContentDispositionFilename(
  header: string | null | undefined,
  fallback: string
): string {
  if (!header) {
    return fallback;
  }

  const extMatch = /filename\*\s*=\s*(?:"([^"]+)"|([^;]+))/i.exec(header);
  if (extMatch) {
    const rawValue = (extMatch[1] ?? extMatch[2] ?? '').trim();
    const encodedPart = rawValue.replace(/^utf-8''/i, '');
    try {
      const decoded = decodeURIComponent(encodedPart);
      return sanitizeDownloadFilename(decoded, fallback);
    } catch {
      return sanitizeDownloadFilename(encodedPart, fallback);
    }
  }

  const basicMatch = /filename\s*=\s*(?:"([^"]*)"|([^;]+))/i.exec(header);
  if (basicMatch) {
    const rawValue = basicMatch[1] ?? basicMatch[2] ?? '';
    return sanitizeDownloadFilename(rawValue, fallback);
  }

  return fallback;
}

/**
 * Parses the X-Export-Row-Count response header as a non-negative safe integer.
 */
export function parseExportRowCount(header: string | null | undefined): number | null {
  if (!header) {
    return null;
  }
  const trimmed = header.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  const count = Number(trimmed);
  return Number.isSafeInteger(count) && count >= 0 ? count : null;
}

function extractFieldErrors(apiError?: ApiError): Record<string, string> {
  const raw = apiError?.details?.fields;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === 'string' && value.trim().length > 0) {
      result[key] = value.trim();
    }
  }
  return result;
}

function formatShortTraceId(traceId?: string): string | null {
  const trimmed = traceId?.trim();
  if (!trimmed) {
    return null;
  }
  return trimmed.length > 8 ? trimmed.slice(0, 8) : trimmed;
}

/**
 * Maps export API errors into concise Vietnamese messages and per-field errors.
 */
export function describeExportApiError(err: unknown): {
  message: string;
  fieldErrors: Record<string, string>;
  code?: string;
} {
  const candidate = err as { status?: number; apiError?: ApiError } | null;
  const apiError = err instanceof ApiErrorException ? err.apiError : candidate?.apiError;
  const status = err instanceof ApiErrorException ? err.status : candidate?.status;

  if (!apiError && status === undefined) {
    return {
      message: 'Không thể xuất báo cáo điểm danh. Vui lòng kiểm tra kết nối và thử lại.',
      fieldErrors: {},
    };
  }

  const rawCode = apiError?.code?.trim();
  const code = rawCode && rawCode !== 'UNKNOWN_ERROR' ? rawCode : undefined;
  const fieldErrors = extractFieldErrors(apiError);

  if (code === 'FORBIDDEN' || status === 403) {
    return {
      code,
      fieldErrors,
      message: 'Bạn không có quyền xuất dữ liệu điểm danh (chỉ Ban tổ chức hoặc Quản trị hệ thống).',
    };
  }

  if (code === 'NOT_FOUND' || status === 404) {
    return {
      code,
      fieldErrors,
      message: 'Không tìm thấy sự kiện hoặc bạn không có quyền xuất dữ liệu cho sự kiện này.',
    };
  }

  if (
    code === 'UNAUTHENTICATED' ||
    code === 'SESSION_EXPIRED' ||
    code === 'SESSION_REVOKED' ||
    status === 401
  ) {
    return {
      code,
      fieldErrors,
      message: apiError?.message || 'Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại.',
    };
  }

  if (code === 'VALIDATION_FAILED' || status === 400) {
    const fieldMessages = Object.values(fieldErrors);
    const hasMaxRows = apiError?.details?.maxRows !== undefined;
    const baseMessage =
      apiError?.message ||
      (hasMaxRows
        ? 'Số lượng bản ghi xuất vượt quá giới hạn cho phép. Vui lòng thu hẹp bộ lọc.'
        : 'Tham số xuất báo cáo không hợp lệ.');
    const message =
      fieldMessages.length > 0 && !apiError?.message ? fieldMessages.join(' ') : baseMessage;
    return {
      code,
      fieldErrors,
      message,
    };
  }

  if (code === 'INTERNAL_ERROR' || (status !== undefined && status >= 500)) {
    const base = apiError?.message || 'Lỗi hệ thống máy chủ khi tạo tệp xuất báo cáo. Vui lòng thử lại sau.';
    const shortTraceId = formatShortTraceId(apiError?.traceId);
    return {
      code,
      fieldErrors,
      message: shortTraceId ? `${base} (Mã tra cứu: ${shortTraceId})` : base,
    };
  }

  return {
    code,
    fieldErrors,
    message: apiError?.message || 'Không thể xuất báo cáo điểm danh. Vui lòng thử lại.',
  };
}

/**
 * Produces human-readable Vietnamese descriptions for active filters in the export modal and confirmation banner.
 */
export function summarizeActiveExportFilters(
  filters: EventAttendanceExportFilters,
  classLabel?: string,
  departmentLabel?: string
): string[] {
  const parts: string[] = [];
  if (filters.status) {
    parts.push(`Đăng ký: ${STATUS_LABEL_MAP[filters.status] ?? filters.status}`);
  }
  if (filters.attendance) {
    parts.push(`Điểm danh: ${ATTENDANCE_LABEL_MAP[filters.attendance] ?? filters.attendance}`);
  }
  if (filters.method) {
    parts.push(`Phương thức: ${METHOD_LABEL_MAP[filters.method] ?? filters.method}`);
  }
  if (filters.classId?.trim()) {
    parts.push(`Lớp: ${classLabel || filters.classId.trim()}`);
  }
  if (filters.departmentId?.trim()) {
    parts.push(`Khoa: ${departmentLabel || filters.departmentId.trim()}`);
  }
  if (filters.q?.trim()) {
    parts.push(`Từ khóa: "${filters.q.trim()}"`);
  }
  return parts;
}

/**
 * Formats row counts using Vietnamese thousand separators for reconciliation feedback.
 */
export function formatRowCountVi(count: number): string {
  return count.toLocaleString('vi-VN');
}

/**
 * Triggers a browser download from an in-memory Blob using the server-supplied filename.
 */
export function triggerExportDownload(blob: Blob, filename: string): void {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return;
  }
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  if (typeof URL.revokeObjectURL === 'function') {
    setTimeout(() => {
      URL.revokeObjectURL(objectUrl);
    }, 0);
  }
}
