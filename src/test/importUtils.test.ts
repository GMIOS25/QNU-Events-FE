import { describe, it, expect } from 'vitest';
import { ApiErrorException } from '../api/client';
import {
  describeImportApiError,
  exportErrorsToCsv,
  MAX_IMPORT_FILE_BYTES,
  neutralizeCsvFormula,
  validateImportFile,
} from '../features/importer/importUtils';
import type { ImportRowError, ImportRowWarning } from '../features/importer/types';

function createSizedFile(name: string, sizeBytes: number, type = 'text/csv'): File {
  const file = new File(['x'], name, { type });
  Object.defineProperty(file, 'size', { value: sizeBytes });
  return file;
}

describe('validateImportFile', () => {
  it('accepts .csv and .xlsx files up to 10 MB inclusive', () => {
    expect(validateImportFile(createSizedFile('khoa.csv', 128, 'text/csv'))).toBeNull();
    expect(validateImportFile(createSizedFile('NGANH.XLSX', MAX_IMPORT_FILE_BYTES, ''))).toBeNull();
  });

  it('rejects missing, empty, oversized, and unsupported files', () => {
    expect(validateImportFile(null)).toMatch(/chọn tệp/i);
    expect(validateImportFile(createSizedFile('empty.csv', 0))).toMatch(/rỗng/i);
    expect(validateImportFile(createSizedFile('huge.xlsx', MAX_IMPORT_FILE_BYTES + 1))).toMatch(/10 MB/);
    expect(validateImportFile(createSizedFile('legacy.xls', 100))).toMatch(/\.csv hoặc \.xlsx/);
    expect(validateImportFile(createSizedFile('doc.pdf', 100, 'application/pdf'))).toMatch(
      /\.csv hoặc \.xlsx/
    );
  });
});

describe('describeImportApiError', () => {
  it('maps all FILE_* error codes and surfaces details.missingColumns', () => {
    expect(
      describeImportApiError(
        new ApiErrorException(400, { code: 'FILE_EMPTY', message: 'Empty' })
      )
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
  });

  it('handles HTTP 403/413/415/422 status fallbacks and non-API errors', () => {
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
    expect(describeImportApiError(new TypeError('Failed to fetch'), 'Dự phòng')).toBe('Dự phòng');
  });
});

describe('exportErrorsToCsv & neutralizeCsvFormula', () => {
  it('neutralizes all 6 spreadsheet formula triggers (=, +, -, @, \\t, \\r) before trimming', () => {
    expect(neutralizeCsvFormula('=CMD()')).toBe("'=CMD()");
    expect(neutralizeCsvFormula('+1+1')).toBe("'+1+1");
    expect(neutralizeCsvFormula('-1+1')).toBe("'-1+1");
    expect(neutralizeCsvFormula('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(neutralizeCsvFormula('\t=1+1')).toBe("'\t=1+1");
    expect(neutralizeCsvFormula('\r=1+1')).toBe("'\r=1+1");

    expect(neutralizeCsvFormula('000')).toBe('000');
    expect(neutralizeCsvFormula('[105] Khoa CNTT')).toBe('[105] Khoa CNTT');
    expect(neutralizeCsvFormula(null)).toBe('');
  });

  it('prepends UTF-8 BOM and exports sanitized error and warning rows in RFC 4180 CSV format', () => {
    const errors: ImportRowError[] = [
      {
        rowNumber: 2,
        identifier: '=105',
        field: 'DepartmentName',
        errorCode: 'ROW_FORMULA_INJECTION_DETECTED',
        rejectedValue: '=CMD|\' /C calc\'!A0',
        message: 'Chứa ký tự "công thức", không an toàn',
      },
      {
        rowNumber: 3,
        identifier: '+84123',
        field: '-field',
        errorCode: 'ROW_INVALID_CODE_FORMAT',
        rejectedValue: '@bad',
        message: 'Lỗi định dạng',
      },
      {
        rowNumber: 4,
        identifier: '\t105',
        field: '\rcol',
        errorCode: 'ROW_MISSING_REQUIRED_FIELD',
        rejectedValue: null,
        message: 'Thiếu trường bắt buộc',
      },
    ];

    const warnings: ImportRowWarning[] = [
      {
        rowNumber: 5,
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
    expect(lines).toHaveLength(5);
    expect(lines[0]).toBe('Loại,Dòng,Định danh,Trường,Mã,Giá trị,Thông báo');
    expect(lines[1]).toBe(
      `ERROR,2,'=105,DepartmentName,ROW_FORMULA_INJECTION_DETECTED,'=CMD|' /C calc'!A0,"Chứa ký tự ""công thức"", không an toàn"`
    );
    expect(lines[2]).toBe("ERROR,3,'+84123,'-field,ROW_INVALID_CODE_FORMAT,'@bad,Lỗi định dạng");
    expect(lines[3]).toBe('ERROR,4,\'\t105,"\'\rcol",ROW_MISSING_REQUIRED_FIELD,,Thiếu trường bắt buộc');
    expect(lines[4]).toBe(
      'WARNING,5,121,ClassStudentName,WARN_CLASS_NAME_SPELLING_DIFF,Kỹ thuật cơ khi động lực K48,Sai khác dấu tiếng Việt so với tên ngành'
    );
  });
});
