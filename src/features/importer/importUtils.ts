import { ApiErrorException, type ApiError } from '../../api/client';
import type {
  CatalogEntityKey,
  CatalogStepConfig,
  ImportMode,
  ImportReport,
  ImportRowError,
  ImportRowWarning,
} from './types';

export const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024;
export const ALLOWED_IMPORT_EXTENSIONS = ['.csv', '.xlsx'] as const;

const FORMULA_TRIGGER_REGEX = /^[=+\-@\t\r]/;

export const CATALOG_STEPS: readonly CatalogStepConfig[] = [
  {
    key: 'departments',
    stepNumber: 1,
    title: 'Bước 1: Khoa / Đơn vị',
    shortLabel: '1. Khoa',
    entityType: 'DEPARTMENT',
    description:
      'Nhập danh mục Khoa/Đơn vị (hỗ trợ quan hệ cha-con 2 lượt trong cùng tệp và tự động chuẩn hóa tiền tố [mã]).',
    supportsHierarchyChange: false,
    templateBaseName: 'qnu-departments-template',
    requiredColumnsHint: 'Bắt buộc: DepartmentCode, DepartmentName. Tùy chọn: DepartmentId, Parent, ParentID.',
  },
  {
    key: 'specializations',
    stepNumber: 2,
    title: 'Bước 2: Ngành / Chuyên ngành',
    shortLabel: '2. Ngành',
    entityType: 'SPECIALIZATION',
    description:
      'Nhập danh mục Ngành/Chuyên ngành gắn với Khoa (hỗ trợ 19 cột gốc hoặc mẫu rút gọn và phân cấp ngành cha-con).',
    supportsHierarchyChange: true,
    hierarchyChangeLabel: 'Cho phép điều chỉnh Khoa quản lý của Ngành đang có dữ liệu phụ thuộc',
    hierarchyChangeWarning:
      'Cảnh báo: Thay đổi Khoa quản lý của Ngành đã có Lớp hoặc Sinh viên sẽ ghi nhận nhật ký kiểm tra (ORG_HIERARCHY_CHANGE).',
    templateBaseName: 'qnu-specializations-template',
    requiredColumnsHint:
      'Bắt buộc: SpecializationCode, SpecializationName và DepartmentCode hoặc DepartmentId.',
  },
  {
    key: 'intake-programs',
    stepNumber: 3,
    title: 'Bước 3: Khóa / CTĐT',
    shortLabel: '3. Khóa / CTĐT',
    entityType: 'INTAKE_PROGRAM',
    description:
      'Nhập Khóa học & Chương trình đào tạo liên kết giữa Ngành và Khoa (tự tính StartYear = 1977 + IntakeNo nếu để trống).',
    supportsHierarchyChange: false,
    templateBaseName: 'qnu-intake-programs-template',
    requiredColumnsHint:
      'Bắt buộc: IntakeProgramCode, IntakeProgramName, IntakeNo, SpecializationCode, DepartmentCode.',
  },
  {
    key: 'classes',
    stepNumber: 4,
    title: 'Bước 4: Lớp sinh hoạt',
    shortLabel: '4. Lớp',
    entityType: 'CLASS',
    description:
      'Nhập danh mục Lớp sinh hoạt vào org_class (tự sinh ClassCode chuẩn nếu để trống, bảo toàn ClassId cho bước nhập Sinh viên).',
    supportsHierarchyChange: true,
    hierarchyChangeLabel: 'Cho phép điều chỉnh Khoa / Ngành của Lớp đã có sinh viên hoặc sự kiện',
    hierarchyChangeWarning:
      'Cảnh báo: Đổi Khoa hoặc Ngành của Lớp đang có Sinh viên hoặc Event Audience sẽ ảnh hưởng phạm vi phân quyền và ghi nhật ký kiểm tra.',
    templateBaseName: 'qnu-classes-template',
    requiredColumnsHint:
      'Bắt buộc: ClassStudentName, SpecializationCode, IntakeNo và DepartmentCode hoặc FacultyName.',
  },
] as const;

export const IMPORT_MODE_OPTIONS: ReadonlyArray<{
  value: ImportMode;
  label: string;
  description: string;
}> = [
  {
    value: 'UPSERT',
    label: 'Cập nhật & thêm mới (UPSERT)',
    description: 'Thêm bản ghi mới và cập nhật bản ghi đã tồn tại nếu có thay đổi.',
  },
  {
    value: 'CREATE_ONLY',
    label: 'Chỉ thêm mới (CREATE_ONLY)',
    description: 'Báo lỗi các dòng đã tồn tại trong hệ thống, chỉ chèn bản ghi mới.',
  },
  {
    value: 'SKIP_EXISTING',
    label: 'Bỏ qua đã tồn tại (SKIP_EXISTING)',
    description: 'Giữ nguyên bản ghi đã có trong hệ thống và chỉ thêm bản ghi chưa tồn tại.',
  },
];

export const INVALIDATE_CLASSES_STEPS = new Set<CatalogEntityKey>(['departments', 'classes']);

/**
 * Validates file extension (.csv / .xlsx), non-empty size, and <= 10 MB limit on the client.
 */
export function validateImportFile(file: File | null | undefined): string | null {
  if (!file) {
    return 'Vui lòng chọn tệp .csv hoặc .xlsx để tải lên.';
  }

  const normalizedName = file.name.trim().toLowerCase();
  const hasSupportedExt = ALLOWED_IMPORT_EXTENSIONS.some((ext) => normalizedName.endsWith(ext));
  if (!hasSupportedExt) {
    return 'Định dạng tệp không được hỗ trợ. Chỉ chấp nhận .csv hoặc .xlsx.';
  }

  if (file.size <= 0) {
    return 'Tệp tải lên đang rỗng (0 byte). Vui lòng chọn tệp có dữ liệu.';
  }

  if (file.size > MAX_IMPORT_FILE_BYTES) {
    return 'Kích thước tệp vượt quá giới hạn tối đa 10 MB.';
  }

  return null;
}

function extractMissingColumns(apiError?: ApiError): string[] {
  const raw = apiError?.details?.missingColumns;
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.filter((col): col is string => typeof col === 'string' && col.trim().length > 0);
}

function extractFieldErrors(apiError?: ApiError): string[] {
  const raw = apiError?.details?.fields;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return [];
  }
  return Object.values(raw as Record<string, unknown>).filter(
    (reason): reason is string => typeof reason === 'string' && reason.trim().length > 0
  );
}

/**
 * Maps import API failures (FILE_*, missingColumns, 401/403/413/415/422) into clear Vietnamese messages.
 */
export function describeImportApiError(
  err: unknown,
  fallback = 'Không thể xử lý yêu cầu nhập dữ liệu.'
): string {
  const candidate = err as { status?: number; apiError?: ApiError } | null;
  const apiError = err instanceof ApiErrorException ? err.apiError : candidate?.apiError;
  const status = err instanceof ApiErrorException ? err.status : candidate?.status;

  if (!apiError && status === undefined) {
    return fallback;
  }

  const code = apiError?.code;

  switch (code) {
    case 'FILE_EMPTY':
      return 'Tệp tải lên rỗng hoặc không có dòng dữ liệu hợp lệ.';
    case 'FILE_INVALID_ENCODING':
      return 'Tệp CSV không đúng bảng mã UTF-8. Vui lòng lưu tệp theo chuẩn UTF-8.';
    case 'FILE_MALFORMED_CSV':
      return 'Cấu trúc tệp CSV không hợp lệ (kiểm tra dấu nháy kép hoặc dấu phân cách cột).';
    case 'FILE_CORRUPTED':
      return 'Tệp Excel (.xlsx) bị hỏng hoặc không có trang tính hợp lệ.';
    case 'FILE_MISSING_REQUIRED_COLUMNS': {
      const missingCols = extractMissingColumns(apiError);
      if (missingCols.length > 0) {
        return `Tệp thiếu cột bắt buộc: ${missingCols.join(', ')}.`;
      }
      return apiError?.message || 'Tệp thiếu các cột bắt buộc theo biểu mẫu.';
    }
    case 'FILE_TOO_LARGE':
      return 'Kích thước tệp vượt quá giới hạn tối đa 10 MB.';
    case 'FILE_UNSUPPORTED_MEDIA_TYPE':
      return 'Định dạng tệp hoặc loại nội dung không được hỗ trợ. Chỉ chấp nhận .csv hoặc .xlsx.';
    case 'FILE_ROW_LIMIT_EXCEEDED':
      return 'Số dòng dữ liệu vượt quá giới hạn tối đa 10.000 dòng mỗi lần nhập.';
    case 'FORBIDDEN':
      return 'Bạn không có quyền Quản trị hệ thống (SYSTEM_ADMIN) để thực hiện nhập dữ liệu.';
    case 'UNAUTHENTICATED':
    case 'SESSION_EXPIRED':
    case 'SESSION_REVOKED':
      return apiError?.message || 'Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại.';
    case 'VALIDATION_FAILED': {
      const base = apiError?.message || 'Tham số yêu cầu không hợp lệ.';
      const fieldReasons = extractFieldErrors(apiError);
      return fieldReasons.length > 0 ? `${base} (${fieldReasons.join(' ')})` : base;
    }
    default:
      break;
  }

  if (status === 403) {
    return 'Bạn không có quyền Quản trị hệ thống (SYSTEM_ADMIN) để thực hiện nhập dữ liệu.';
  }
  if (status === 413) {
    return 'Kích thước tệp vượt quá giới hạn tối đa 10 MB.';
  }
  if (status === 415) {
    return 'Định dạng tệp hoặc loại nội dung không được hỗ trợ. Chỉ chấp nhận .csv hoặc .xlsx.';
  }
  if (status === 422) {
    return apiError?.message || 'Số dòng dữ liệu vượt quá giới hạn tối đa 10.000 dòng mỗi lần nhập.';
  }
  if (status === 401) {
    return apiError?.message || 'Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại.';
  }

  return apiError?.message || fallback;
}

/**
 * Neutralizes spreadsheet formula injection by prefixing an apostrophe before values
 * starting with `=`, `+`, `-`, `@`, `\t`, or `\r` (checked prior to trimming).
 */
export function neutralizeCsvFormula(value: string | number | null | undefined): string {
  if (value === null || value === undefined) {
    return '';
  }
  const text = String(value);
  if (text.length > 0 && FORMULA_TRIGGER_REGEX.test(text)) {
    return `'${text}`;
  }
  return text;
}

/**
 * Applies formula-injection neutralization and RFC 4180 CSV quoting.
 */
export function escapeCsvCell(value: string | number | null | undefined): string {
  const safe = neutralizeCsvFormula(value);
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replaceAll('"', '""')}"`;
  }
  return safe;
}

/**
 * Serializes import row errors (and optional warnings) into a UTF-8 BOM CSV string
 * with spreadsheet formula injection neutralization on every cell.
 */
export function exportErrorsToCsv(
  errors: readonly ImportRowError[],
  warnings: readonly ImportRowWarning[] = []
): string {
  const headers = ['Loại', 'Dòng', 'Định danh', 'Trường', 'Mã', 'Giá trị', 'Thông báo'];
  const lines: string[] = [headers.map(escapeCsvCell).join(',')];

  for (const err of errors) {
    const cells = [
      'ERROR',
      err.rowNumber,
      err.identifier,
      err.field,
      err.errorCode,
      err.rejectedValue,
      err.message,
    ];
    lines.push(cells.map(escapeCsvCell).join(','));
  }

  for (const warn of warnings) {
    const cells = [
      'WARNING',
      warn.rowNumber,
      warn.identifier,
      warn.field,
      warn.warningCode,
      warn.value,
      warn.message,
    ];
    lines.push(cells.map(escapeCsvCell).join(','));
  }

  return `\uFEFF${lines.join('\r\n')}`;
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return;
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  if (typeof URL.revokeObjectURL === 'function') {
    setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 0);
  }
}

export function buildErrorExportFileName(report: Pick<ImportReport, 'entityType' | 'fileName'>): string {
  const baseName = report.fileName.replace(/\.[^.]+$/, '') || report.entityType.toLowerCase();
  return `${baseName}-import-issues.csv`;
}

export function downloadImportIssuesCsv(report: ImportReport): void {
  const csv = exportErrorsToCsv(report.errors, report.warnings);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  triggerBlobDownload(blob, buildErrorExportFileName(report));
}
