import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiErrorException, setOnUnauthorizedHandler, setTokenProvider } from '../api/client';
import { exportEventAttendance, fetchAdminExportEvents, fetchExportClasses, fetchExportDepartments } from '../api/exports';
import {
  APPROVED_EXPORT_COLUMNS,
  buildExportQueryParams,
  canExportEventAttendance,
  defaultExportFilename,
  describeExportApiError,
  formatRowCountVi,
  parseContentDispositionFilename,
  parseExportRowCount,
  summarizeActiveExportFilters,
  triggerExportDownload,
  validateExportFilters,
} from '../features/events/exportUtils';

describe('exports API & exportUtils [QE-63]', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    setTokenProvider(() => 'owner-token');
    setOnUnauthorizedHandler(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('builds query parameters cleanly, omitting blank fields and preserving Vietnamese q', () => {
    const query = buildExportQueryParams({
      format: 'xlsx',
      status: 'REGISTERED',
      attendance: 'ACCEPTED',
      method: 'DYNAMIC_QR',
      classId: '11111111-1111-1111-1111-111111111111',
      departmentId: '   ',
      q: '  Nguyễn Văn   ',
    });

    expect(query.get('format')).toBe('xlsx');
    expect(query.get('status')).toBe('REGISTERED');
    expect(query.get('attendance')).toBe('ACCEPTED');
    expect(query.get('method')).toBe('DYNAMIC_QR');
    expect(query.get('classId')).toBe('11111111-1111-1111-1111-111111111111');
    expect(query.has('departmentId')).toBe(false);
    expect(query.get('q')).toBe('Nguyễn Văn');
  });

  it('exports CSV with UTF-8 BOM, Vietnamese text, and leading-zero MSSV intact while parsing headers', async () => {
    const csvText =
      '\uFEFFSTT,Mã sự kiện,Tên sự kiện,Loại hoạt động,MSSV,Họ và tên\r\n' +
      "1,evt-1,Hội thảo Tiếng Việt,Hội thảo,0123456789,Nguyễn Thị Ánh Tuyết\r\n" +
      "2,evt-1,Hội thảo Tiếng Việt,Hội thảo,0987654321,'=CMD()\r\n";
    const encoder = new TextEncoder();
    const csvBytes = encoder.encode(csvText);
    let capturedUrl = '';
    let capturedAuth: string | null = null;
    let capturedSignal: AbortSignal | null | undefined;

    vi.spyOn(globalThis, 'fetch').mockImplementationOnce(async (input, init) => {
      capturedUrl = typeof input === 'string' ? input : input.toString();
      capturedAuth = new Headers(init?.headers).get('Authorization');
      capturedSignal = init?.signal;
      return new Response(csvBytes, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv;charset=UTF-8',
          'Content-Disposition': 'attachment; filename="event-evt-1-attendance.csv"',
          'X-Export-Row-Count': '2',
        },
      });
    });

    const controller = new AbortController();
    const result = await exportEventAttendance(
      'evt-1',
      {
        format: 'csv',
        status: 'REGISTERED',
        q: 'Nguyễn',
      },
      { signal: controller.signal }
    );

    expect(capturedUrl).toBe(
      '/api/v1/events/evt-1/export?format=csv&status=REGISTERED&q=Nguy%E1%BB%85n'
    );
    expect(capturedAuth).toBe('Bearer owner-token');
    expect(capturedSignal).toBe(controller.signal);
    expect(result.filename).toBe('event-evt-1-attendance.csv');
    expect(result.rowCount).toBe(2);
    expect(result.format).toBe('csv');
    expect(result.contentType).toContain('text/csv');

    const decodedBytes = new Uint8Array(await result.blob.arrayBuffer());
    expect(decodedBytes.slice(0, 3)).toEqual(new Uint8Array([0xef, 0xbb, 0xbf]));
    const decodedText = new TextDecoder('utf-8').decode(decodedBytes);
    expect(decodedText).toContain('0123456789,Nguyễn Thị Ánh Tuyết');
    expect(decodedText).toContain("'=CMD()");
  });

  it('exports XLSX binary blob and supports zero-row and large-dataset X-Export-Row-Count headers', async () => {
    const xlsxSignature = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(xlsxSignature, {
          status: 200,
          headers: {
            'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition': "attachment; filename*=UTF-8''bao-cao%20ti%E1%BA%BFng%20Vi%E1%BB%87t.xlsx",
            'X-Export-Row-Count': '0',
          },
        })
      )
      .mockResolvedValueOnce(
        new Response(xlsxSignature, {
          status: 200,
          headers: {
            'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'X-Export-Row-Count': '15000',
          },
        })
      );

    const emptyResult = await exportEventAttendance('evt-empty', { format: 'xlsx' });
    expect(emptyResult.filename).toBe('bao-cao tiếng Việt.xlsx');
    expect(emptyResult.rowCount).toBe(0);
    expect(new Uint8Array(await emptyResult.blob.arrayBuffer())).toEqual(xlsxSignature);

    const largeResult = await exportEventAttendance('evt-large', { format: 'xlsx' });
    expect(largeResult.filename).toBe('event-evt-large-attendance.xlsx');
    expect(largeResult.rowCount).toBe(15000);
  });

  it('propagates ApiErrorException on 400/401/403/404/500 export responses and fetches classes', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            code: 'VALIDATION_FAILED',
            message: 'Số lượng bản ghi xuất vượt quá giới hạn cho phép (50000 dòng).',
            details: { maxRows: 50000 },
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: 'FORBIDDEN', message: 'Forbidden' }), {
          status: 403,
          headers: { 'Content-Type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: 'NOT_FOUND', message: 'Not found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([{ id: 'c1', code: 'K49CNTT1', name: 'CNTT K49A', facultyName: 'CNTT' }]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([{ id: 'd1', code: 'CNTT', name: 'Khoa Công nghệ thông tin' }]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            content: [
              {
                id: 'evt-admin-1',
                title: 'Hội thảo AI QNU',
                status: 'PUBLISHED',
                startAt: '2026-12-20T07:00:00Z',
                endAt: '2026-12-20T09:00:00Z',
                location: 'Hội trường A',
                activityType: 'Hội thảo khoa học',
                activityPoints: 5,
                quotaTotal: 100,
                registeredCount: 55,
              },
            ],
            totalElements: 1,
            totalPages: 1,
            size: 12,
            number: 0,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

    await expect(exportEventAttendance('evt-1', { format: 'csv' })).rejects.toMatchObject({
      status: 400,
      apiError: { code: 'VALIDATION_FAILED', details: { maxRows: 50000 } },
    });
    await expect(exportEventAttendance('evt-1', { format: 'csv' })).rejects.toMatchObject({
      status: 403,
      apiError: { code: 'FORBIDDEN' },
    });
    await expect(exportEventAttendance('evt-other', { format: 'csv' })).rejects.toMatchObject({
      status: 404,
      apiError: { code: 'NOT_FOUND' },
    });

    const classes = await fetchExportClasses();
    expect(classes).toEqual([
      { id: 'c1', code: 'K49CNTT1', name: 'CNTT K49A', facultyName: 'CNTT' },
    ]);

    const departments = await fetchExportDepartments();
    expect(departments).toEqual([
      { id: 'd1', code: 'CNTT', name: 'Khoa Công nghệ thông tin' },
    ]);

    const adminEvents = await fetchAdminExportEvents({
      q: '  Hội thảo  ',
      status: 'PUBLISHED',
      page: 0,
      size: 12,
    });
    expect(adminEvents.totalElements).toBe(1);
    expect(adminEvents.content[0]?.id).toBe('evt-admin-1');
  });

  it('evaluates RBAC visibility helper across all roles and dual-role perspectives', () => {
    expect(canExportEventAttendance(['EVENT_OWNER'], true)).toBe(true);
    expect(canExportEventAttendance(['EVENT_OWNER'], false)).toBe(false);
    expect(canExportEventAttendance(['SYSTEM_ADMIN'], false)).toBe(true);
    expect(canExportEventAttendance(['SYSTEM_ADMIN'], true)).toBe(true);
    expect(canExportEventAttendance(['EVENT_OWNER', 'STUDENT'], true)).toBe(true);
    expect(canExportEventAttendance(['EVENT_OWNER', 'STUDENT'], false)).toBe(false);
    expect(canExportEventAttendance(['STUDENT'], false)).toBe(false);
    expect(canExportEventAttendance(['CLASS_REPRESENTATIVE'], false)).toBe(false);
    expect(canExportEventAttendance(['CVHT'], false)).toBe(false);
    expect(canExportEventAttendance([], true)).toBe(false);
    expect(canExportEventAttendance(null, true)).toBe(false);
  });

  it('validates format and 200-char keyword ceiling, and parses Content-Disposition & row-count safely', () => {
    expect(validateExportFilters({ format: 'csv', q: 'a'.repeat(200) })).toEqual({});
    expect(validateExportFilters({ format: 'csv', q: '  ' + 'a'.repeat(200) + '  ' })).toEqual({});
    expect(validateExportFilters({ format: 'csv', q: 'a'.repeat(201) })).toEqual({
      q: 'Từ khóa tìm kiếm tối đa 200 ký tự.',
    });
    expect(validateExportFilters({ format: 'pdf' as 'csv' })).toEqual({
      format: "Định dạng xuất chỉ hỗ trợ 'csv' hoặc 'xlsx'.",
    });

    const fallback = defaultExportFilename('evt-1', 'csv');
    expect(fallback).toBe('event-evt-1-attendance.csv');
    expect(parseContentDispositionFilename('attachment; filename="../../evil.csv"', fallback)).toBe(
      'evil.csv'
    );
    expect(parseContentDispositionFilename('attachment; filename=".."', fallback)).toBe(fallback);
    expect(parseContentDispositionFilename('attachment; filename=plain.xlsx', fallback)).toBe(
      'plain.xlsx'
    );
    expect(parseContentDispositionFilename(null, fallback)).toBe(fallback);

    expect(parseExportRowCount('0')).toBe(0);
    expect(parseExportRowCount(' 15000 ')).toBe(15000);
    expect(parseExportRowCount('-1')).toBeNull();
    expect(parseExportRowCount('abc')).toBeNull();
    expect(parseExportRowCount(null)).toBeNull();
  });

  it('maps API errors, summarizes filters, formats row counts, and triggers safe Blob download', () => {
    expect(
      describeExportApiError(new ApiErrorException(403, { code: 'FORBIDDEN', message: 'Denied' }))
    ).toMatchObject({
      code: 'FORBIDDEN',
      message: expect.stringMatching(/không có quyền xuất dữ liệu/i),
    });

    expect(
      describeExportApiError(new ApiErrorException(404, { code: 'NOT_FOUND', message: 'Missing' }))
    ).toMatchObject({
      code: 'NOT_FOUND',
      message: expect.stringMatching(/Không tìm thấy sự kiện/i),
    });

    expect(
      describeExportApiError(
        new ApiErrorException(401, { code: 'SESSION_EXPIRED', message: 'Phiên đã hết hạn.' })
      )
    ).toMatchObject({
      code: 'SESSION_EXPIRED',
      message: 'Phiên đã hết hạn.',
    });

    expect(
      describeExportApiError(
        new ApiErrorException(400, {
          code: 'VALIDATION_FAILED',
          message: 'Tham số không hợp lệ.',
          details: { fields: { q: 'Từ khóa tối đa 200 ký tự.' } },
        })
      )
    ).toEqual({
      code: 'VALIDATION_FAILED',
      message: 'Tham số không hợp lệ.',
      fieldErrors: { q: 'Từ khóa tối đa 200 ký tự.' },
    });

    expect(
      describeExportApiError(
        new ApiErrorException(500, {
          code: 'INTERNAL_ERROR',
          message: 'Lỗi hệ thống.',
          traceId: 'abcdef12-3456-7890',
        })
      )
    ).toEqual({
      code: 'INTERNAL_ERROR',
      message: 'Lỗi hệ thống. (Mã tra cứu: abcdef12)',
      fieldErrors: {},
    });

    expect(describeExportApiError(new Error('Network down')).message).toMatch(/kiểm tra kết nối/i);

    expect(
      summarizeActiveExportFilters(
        {
          format: 'csv',
          status: 'NO_SHOW',
          attendance: 'NOT_CHECKED_IN',
          method: 'OFFLINE_GPS',
          classId: 'cls-1',
          departmentId: 'dept-1',
          q: '465105',
        },
        'K49CNTT1',
        'CNTT — Khoa Công nghệ thông tin'
      )
    ).toEqual([
      'Đăng ký: Vắng mặt (no-show)',
      'Điểm danh: Chưa điểm danh',
      'Phương thức: GPS ngoại tuyến',
      'Lớp: K49CNTT1',
      'Khoa: CNTT — Khoa Công nghệ thông tin',
      'Từ khóa: "465105"',
    ]);

    expect(APPROVED_EXPORT_COLUMNS).toHaveLength(15);
    expect(formatRowCountVi(15000)).toBe((15000).toLocaleString('vi-VN'));

    vi.useFakeTimers();
    const createObjectURL = vi.fn(() => 'blob:export-url');
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectURL, configurable: true });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    triggerExportDownload(new Blob(['ok']), 'event-1-attendance.csv');
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    vi.runAllTimers();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:export-url');
  });
});
