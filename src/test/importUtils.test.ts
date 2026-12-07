import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ApiErrorException } from '../api/client';
import {
  ALLOWED_IMPORT_EXTENSIONS,
  buildErrorExportFileName,
  CATALOG_STEPS,
  countClassTransferBlockedErrors,
  describeImportApiError,
  downloadImportIssuesCsv,
  escapeCsvCell,
  exportErrorsToCsv,
  extractImportErrorCode,
  formatFileSize,
  IMPORT_MODE_OPTIONS,
  INVALIDATE_CLASSES_STEPS,
  MAX_IMPORT_FILE_BYTES,
  neutralizeCsvFormula,
  STUDENT_TEMPLATE_BASE_NAME,
  triggerBlobDownload,
  validateImportFile,
} from '../features/importer/importUtils';
import type { ImportReport, ImportRowError, ImportRowWarning } from '../features/importer/types';

function createSizedFile(name: string, sizeBytes: number, type = 'text/csv'): File {
  const file = new File(['x'], name, { type });
  Object.defineProperty(file, 'size', { value: sizeBytes });
  return file;
}

describe('importer constants & catalog steps', () => {
  it('exposes expected limits, template base name, and import mode options', () => {
    expect(MAX_IMPORT_FILE_BYTES).toBe(10 * 1024 * 1024);
    expect(ALLOWED_IMPORT_EXTENSIONS).toEqual(['.csv', '.xlsx']);
    expect(STUDENT_TEMPLATE_BASE_NAME).toBe('qnu-students-template');
    expect(IMPORT_MODE_OPTIONS.map((item) => item.value)).toEqual([
      'UPSERT',
      'CREATE_ONLY',
      'SKIP_EXISTING',
    ]);
  });

  it('defines 4 sequential catalog steps with hierarchy support only on specializations and classes', () => {
    expect(CATALOG_STEPS.map((step) => step.key)).toEqual([
      'departments',
      'specializations',
      'intake-programs',
      'classes',
    ]);
    expect(CATALOG_STEPS.map((step) => step.stepNumber)).toEqual([1, 2, 3, 4]);
    expect(CATALOG_STEPS.filter((step) => step.supportsHierarchyChange).map((step) => step.key)).toEqual([
      'specializations',
      'classes',
    ]);
    expect(Array.from(INVALIDATE_CLASSES_STEPS)).toEqual(['departments', 'classes']);
  });
});

describe('validateImportFile', () => {
  it('accepts .csv and .xlsx files (case-insensitive) from 1 byte up to 10 MB inclusive', () => {
    expect(validateImportFile(createSizedFile('sv_k46.csv', 1, 'text/csv'))).toBeNull();
    expect(validateImportFile(createSizedFile('khoa.csv', 128, 'text/csv'))).toBeNull();
    expect(validateImportFile(createSizedFile('STUDENTS.XLSX', MAX_IMPORT_FILE_BYTES, ''))).toBeNull();
    expect(validateImportFile(createSizedFile('NGANH.XLSX', MAX_IMPORT_FILE_BYTES, ''))).toBeNull();
  });

  it('rejects missing, empty, oversized, and unsupported files', () => {
    expect(validateImportFile(null)).toMatch(/chọn tệp/i);
    expect(validateImportFile(undefined)).toMatch(/chọn tệp/i);
    expect(validateImportFile(createSizedFile('empty.csv', 0))).toMatch(/rỗng/i);
    expect(validateImportFile(createSizedFile('huge.xlsx', MAX_IMPORT_FILE_BYTES + 1))).toMatch(/10 MB/);
    expect(validateImportFile(createSizedFile('legacy.xls', 100))).toMatch(/\.csv hoặc \.xlsx/);
    expect(validateImportFile(createSizedFile('doc.pdf', 100, 'application/pdf'))).toMatch(
      /\.csv hoặc \.xlsx/
    );
    expect(validateImportFile(createSizedFile('students.csv.exe', 100))).toMatch(/\.csv hoặc \.xlsx/);
  });
});

describe('extractImportErrorCode & describeImportApiError', () => {
  it('extracts canonical ApiError codes and ignores synthetic UNKNOWN_ERROR', () => {
    expect(
      extractImportErrorCode(
        new ApiErrorException(400, { code: 'FILE_MISSING_REQUIRED_COLUMNS', message: 'Missing' })
      )
    ).toBe('FILE_MISSING_REQUIRED_COLUMNS');
    expect(
      extractImportErrorCode({ apiError: { code: '  INTERNAL_ERROR  ', message: 'Boom' } })
    ).toBe('INTERNAL_ERROR');
    expect(
      extractImportErrorCode(new ApiErrorException(500, { code: 'UNKNOWN_ERROR', message: '' }))
    ).toBeNull();
    expect(extractImportErrorCode(new Error('network'))).toBeNull();
  });

  it('maps all FILE_* error codes and formats details.missingColumns & VALIDATION_FAILED fields', () => {
    expect(
      describeImportApiError(new ApiErrorException(400, { code: 'FILE_EMPTY', message: 'Empty' }))
    ).toMatch(/rỗng/i);

    expect(
      describeImportApiError(
        new ApiErrorException(400, { code: 'FILE_INVALID_ENCODING', message: 'Bad encoding' })
      )
    ).toMatch(/UTF-8/);

    expect(
      describeImportApiError(
        new ApiErrorException(400, { code: 'FILE_MALFORMED_CSV', message: 'Bad CSV' })
      )
    ).toMatch(/CSV không hợp lệ/);

    expect(
      describeImportApiError(
        new ApiErrorException(400, { code: 'FILE_CORRUPTED', message: 'Corrupt XLSX' })
      )
    ).toMatch(/Excel.*\.xlsx/i);

    expect(
      describeImportApiError(
        new ApiErrorException(400, {
          code: 'FILE_MISSING_REQUIRED_COLUMNS',
          message: 'Missing columns',
          details: { missingColumns: ['StudentID', 'StudentName'] },
        })
      )
    ).toBe('Tệp thiếu cột bắt buộc: StudentID, StudentName.');

    expect(
      describeImportApiError(
        new ApiErrorException(400, {
          code: 'FILE_MISSING_REQUIRED_COLUMNS',
          message: 'Missing columns',
          details: { missingColumns: ['DepartmentCode', 'DepartmentName'] },
        })
      )
    ).toBe('Tệp thiếu cột bắt buộc: DepartmentCode, DepartmentName.');

    expect(
      describeImportApiError(
        new ApiErrorException(400, {
          code: 'FILE_MISSING_REQUIRED_COLUMNS',
          message: 'Thiếu cột tối thiểu.',
        })
      )
    ).toBe('Thiếu cột tối thiểu.');

    expect(
      describeImportApiError(
        new ApiErrorException(413, { code: 'FILE_TOO_LARGE', message: 'Too large' })
      )
    ).toMatch(/10 MB/);

    expect(
      describeImportApiError(
        new ApiErrorException(415, { code: 'FILE_UNSUPPORTED_MEDIA_TYPE', message: 'Unsupported' })
      )
    ).toMatch(/\.csv hoặc \.xlsx/);

    expect(
      describeImportApiError(
        new ApiErrorException(422, { code: 'FILE_ROW_LIMIT_EXCEEDED', message: 'Too many rows' })
      )
    ).toMatch(/10\.000 dòng/);

    expect(
      describeImportApiError(
        new ApiErrorException(400, {
          code: 'VALIDATION_FAILED',
          message: 'Tham số không hợp lệ.',
          details: { fields: { format: "Chỉ chấp nhận 'csv' hoặc 'xlsx'." } },
        })
      )
    ).toBe("Tham số không hợp lệ. (Chỉ chấp nhận 'csv' hoặc 'xlsx'.)");
  });

  it('maps 401/403/413/415/422, 5xx with shortened traceId, and non-API fallback errors', () => {
    expect(
      describeImportApiError(
        new ApiErrorException(401, { code: 'SESSION_EXPIRED', message: '' })
      )
    ).toMatch(/hết hạn/i);
    expect(
      describeImportApiError(
        new ApiErrorException(401, { code: 'SESSION_REVOKED', message: '' })
      )
    ).toMatch(/thu hồi/i);
    expect(
      describeImportApiError(
        new ApiErrorException(401, { code: 'UNAUTHENTICATED', message: '' })
      )
    ).toMatch(/đăng nhập lại/i);
    expect(
      describeImportApiError(new ApiErrorException(403, { code: 'FORBIDDEN', message: 'Forbidden' }))
    ).toMatch(/SYSTEM_ADMIN/);
    expect(
      describeImportApiError(new ApiErrorException(413, { code: 'UNKNOWN_ERROR', message: '' }))
    ).toMatch(/10 MB/);
    expect(
      describeImportApiError(new ApiErrorException(415, { code: 'UNKNOWN_ERROR', message: '' }))
    ).toMatch(/\.csv hoặc \.xlsx/);
    expect(
      describeImportApiError(new ApiErrorException(422, { code: 'UNKNOWN_ERROR', message: '' }))
    ).toMatch(/10\.000 dòng/);

    expect(
      describeImportApiError(
        new ApiErrorException(500, {
          code: 'INTERNAL_ERROR',
          message: 'Đã xảy ra lỗi hệ thống.',
          traceId: '12345678-abcd-efgh-9999-000000000001',
        })
      )
    ).toBe('Đã xảy ra lỗi hệ thống. (Mã tra cứu: 12345678)');

    expect(
      describeImportApiError(
        new ApiErrorException(503, {
          code: 'UNKNOWN_ERROR',
          message: '',
          traceId: 'short',
        })
      )
    ).toMatch(/Mã tra cứu: short/);

    expect(describeImportApiError(new TypeError('Failed to fetch'), 'Dự phòng')).toBe('Dự phòng');
  });
});

describe('neutralizeCsvFormula, escapeCsvCell & exportErrorsToCsv', () => {
  it('neutralizes all 6 formula triggers (=, +, -, @, \\t, \\r) on both raw string and trimStart()', () => {
    expect(neutralizeCsvFormula('=CMD()')).toBe("'=CMD()");
    expect(neutralizeCsvFormula('+1+1')).toBe("'+1+1");
    expect(neutralizeCsvFormula('-1+1')).toBe("'-1+1");
    expect(neutralizeCsvFormula('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(neutralizeCsvFormula('\t=1+1')).toBe("'\t=1+1");
    expect(neutralizeCsvFormula('\r=1+1')).toBe("'\r=1+1");
    expect(neutralizeCsvFormula('\t105')).toBe("'\t105");
    expect(neutralizeCsvFormula('\rcol')).toBe("'\rcol");

    // Leading spaces before trigger must also be neutralized (trimStart check)
    expect(neutralizeCsvFormula('  =CMD()')).toBe("'  =CMD()");
    expect(neutralizeCsvFormula('  +1+1')).toBe("'  +1+1");
    expect(neutralizeCsvFormula('  -1+1')).toBe("'  -1+1");
    expect(neutralizeCsvFormula('  @SUM(A1)')).toBe("'  @SUM(A1)");

    // Leading zeros and bracketed catalog prefixes remain untouched
    expect(neutralizeCsvFormula('0151050001')).toBe('0151050001');
    expect(neutralizeCsvFormula('052205002025')).toBe('052205002025');
    expect(neutralizeCsvFormula('[105] Khoa CNTT')).toBe('[105] Khoa CNTT');
    expect(neutralizeCsvFormula(null)).toBe('');
    expect(neutralizeCsvFormula(undefined)).toBe('');
  });

  it('quotes RFC 4180 special characters after formula neutralization', () => {
    expect(escapeCsvCell('=CMD("a")')).toBe(`"'=CMD(""a"")"`);
    expect(escapeCsvCell('Số 08, Quy Nhơn')).toBe('"Số 08, Quy Nhơn"');
    expect(escapeCsvCell('0151050001')).toBe('0151050001');
  });

  it('prepends UTF-8 BOM, uses CRLF, preserves leading zeros, and sanitizes all error and warning rows', () => {
    const errors: ImportRowError[] = [
      {
        rowNumber: 3,
        identifier: '0151050001',
        field: 'StudentName',
        errorCode: 'ROW_FORMULA_INJECTION_DETECTED',
        rejectedValue: '=CMD|\' /C calc\'!A0',
        message: 'Chứa ký tự "công thức", không an toàn',
      },
      {
        rowNumber: 4,
        identifier: '+84123',
        field: '  -field',
        errorCode: 'ROW_INVALID_FIELD_FORMAT',
        rejectedValue: '@bad',
        message: 'Lỗi định dạng',
      },
      {
        rowNumber: 5,
        identifier: '\t4651050001',
        field: '\rEmail',
        errorCode: 'ROW_INVALID_EMAIL',
        rejectedValue: '  =HYPERLINK("http://evil")',
        message: 'Email không hợp lệ',
      },
    ];

    const warnings: ImportRowWarning[] = [
      {
        rowNumber: 12,
        identifier: '4951010001',
        field: 'IntakeProgramId',
        warningCode: 'WARN_MISSING_INTAKE_PROGRAM',
        value: '052205002025',
        message: 'Chưa có chương trình đào tạo',
      },
      {
        rowNumber: 13,
        identifier: '121',
        field: 'ClassStudentName',
        warningCode: 'WARN_CLASS_NAME_SPELLING_DIFF',
        value: 'Kỹ thuật cơ khi động lực K48',
        message: 'Sai khác dấu tiếng Việt so với tên ngành',
      },
    ];

    const csv = exportErrorsToCsv(errors, warnings);
    expect(csv.startsWith('\uFEFF')).toBe(true);

    const lines = csv.slice(1).split('\r\n');
    expect(lines).toHaveLength(6);
    expect(lines[0]).toBe('Loại,Dòng,Định danh,Trường,Mã,Giá trị,Thông báo');
    expect(lines[1]).toBe(
      `ERROR,3,0151050001,StudentName,ROW_FORMULA_INJECTION_DETECTED,'=CMD|' /C calc'!A0,"Chứa ký tự ""công thức"", không an toàn"`
    );
    expect(lines[2]).toBe("ERROR,4,'+84123,'  -field,ROW_INVALID_FIELD_FORMAT,'@bad,Lỗi định dạng");
    expect(lines[3]).toBe(
      `ERROR,5,'\t4651050001,"'\rEmail",ROW_INVALID_EMAIL,"'  =HYPERLINK(""http://evil"")",Email không hợp lệ`
    );
    expect(lines[4]).toBe(
      'WARNING,12,4951010001,IntakeProgramId,WARN_MISSING_INTAKE_PROGRAM,052205002025,Chưa có chương trình đào tạo'
    );
    expect(lines[5]).toBe(
      'WARNING,13,121,ClassStudentName,WARN_CLASS_NAME_SPELLING_DIFF,Kỹ thuật cơ khi động lực K48,Sai khác dấu tiếng Việt so với tên ngành'
    );
  });
});

describe('download helpers, class-transfer counter & file size formatter', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('builds deterministic issue CSV filename and triggers Blob download', () => {
    expect(buildErrorExportFileName({ entityType: 'STUDENT', fileName: 'sv_k46.xlsx' })).toBe(
      'sv_k46-import-issues.csv'
    );
    expect(buildErrorExportFileName({ entityType: 'STUDENT', fileName: '.csv' })).toBe(
      'student-import-issues.csv'
    );

    const createObjectURL = vi.fn(() => 'blob:mock-url');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
    vi.useFakeTimers();

    const clickSpy = vi.fn();
    const originalCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      const element = originalCreateElement(tagName);
      if (tagName === 'a') {
        element.click = clickSpy;
      }
      return element;
    });

    const report: ImportReport = {
      entityType: 'STUDENT',
      fileName: 'student-invalid-sample.csv',
      dryRun: true,
      importMode: 'UPSERT',
      processedAt: '2026-12-06T09:00:00Z',
      durationMs: 25,
      summary: {
        totalRows: 1,
        validRows: 0,
        createdCount: 0,
        updatedCount: 0,
        unchangedCount: 0,
        errorCount: 1,
        warningCount: 0,
      },
      errors: [
        {
          rowNumber: 2,
          identifier: '0151050001',
          field: 'StudentID',
          errorCode: 'ROW_INVALID_STUDENT_ID_FORMAT',
          rejectedValue: '015105000A',
          message: 'Sai định dạng MSSV',
        },
      ],
      warnings: [],
    };

    downloadImportIssuesCsv(report);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    vi.runAllTimers();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-url');
    vi.useRealTimers();

    triggerBlobDownload(new Blob(['ok']), 'qnu-students-template.csv');
    expect(clickSpy).toHaveBeenCalledTimes(2);
  });

  it('counts ROW_CLASS_CHANGE_REQUIRES_CONFIRMATION errors accurately', () => {
    expect(countClassTransferBlockedErrors(null)).toBe(0);
    expect(
      countClassTransferBlockedErrors({
        errors: [
          {
            rowNumber: 2,
            identifier: '4651050001',
            field: 'ClassStudentName',
            errorCode: 'ROW_CLASS_CHANGE_REQUIRES_CONFIRMATION',
            rejectedValue: 'CNTT 46B',
            message: 'Cần xác nhận đổi lớp',
          },
          {
            rowNumber: 3,
            identifier: '4651050002',
            field: 'Email',
            errorCode: 'ROW_INVALID_EMAIL',
            rejectedValue: '0',
            message: 'Sai email',
          },
          {
            rowNumber: 4,
            identifier: '4651050003',
            field: 'ClassId',
            errorCode: 'ROW_CLASS_CHANGE_REQUIRES_CONFIRMATION',
            rejectedValue: 'id',
            message: 'Cần xác nhận đổi lớp',
          },
        ],
      })
    ).toBe(2);
  });

  it('formats byte sizes cleanly', () => {
    expect(formatFileSize(0)).toBe('0 B');
    expect(formatFileSize(-10)).toBe('0 B');
    expect(formatFileSize(512)).toBe('512 B');
    expect(formatFileSize(1024)).toBe('1.0 KB');
    expect(formatFileSize(150 * 1024)).toBe('150 KB');
    expect(formatFileSize(2.5 * 1024 * 1024)).toBe('2.50 MB');
  });
});
