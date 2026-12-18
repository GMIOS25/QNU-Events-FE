import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiErrorException } from '../api/client';
import * as exportsApi from '../api/exports';
import { EventExportModal, type ExportableEventOption } from '../features/events/EventExportModal';
import type { EventAttendanceExportResult } from '../features/events/exportUtils';

vi.mock('../api/exports', () => ({
  exportEventAttendance: vi.fn(),
  fetchExportClasses: vi.fn(),
  fetchExportDepartments: vi.fn(),
}));

const SAMPLE_EVENTS: ExportableEventOption[] = [
  {
    id: 'evt-1',
    title: 'Hội thảo Khởi nghiệp 2026',
    status: 'PUBLISHED',
    registeredCount: 45,
    audienceClasses: [{ id: 'cls-fallback', code: 'K49FB', name: 'Lớp Fallback' }],
  },
  {
    id: 'evt-2',
    title: 'Ngày hội Việc làm QNU',
    status: 'CANCELLED',
    registeredCount: 12,
  },
];

function renderModal(
  props: Partial<React.ComponentProps<typeof EventExportModal>> = {}
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const onClose = props.onClose ?? vi.fn();

  const view = render(
    <QueryClientProvider client={queryClient}>
      <EventExportModal
        open={props.open ?? true}
        events={props.events ?? SAMPLE_EVENTS}
        initialEventId={props.initialEventId ?? 'evt-1'}
        initialFilters={props.initialFilters}
        sourceRowCount={props.sourceRowCount}
        onClose={onClose}
        onExportSuccess={props.onExportSuccess}
      />
    </QueryClientProvider>
  );

  return { ...view, onClose };
}

describe('EventExportModal [QE-63]', () => {
  let clickSpy: ReturnType<typeof vi.spyOn>;
  let createObjectURLSpy: ReturnType<typeof vi.fn>;
  let revokeObjectURLSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(exportsApi.exportEventAttendance).mockReset();
    vi.mocked(exportsApi.fetchExportClasses).mockReset().mockResolvedValue([
      { id: '11111111-1111-1111-1111-111111111111', code: 'K49CNTT1', name: 'CNTT K49 A', facultyName: 'CNTT' },
      { id: '22222222-2222-2222-2222-222222222222', code: 'K49SP1', name: 'Sư phạm K49 A', facultyName: 'SP' },
    ]);
    vi.mocked(exportsApi.fetchExportDepartments).mockReset().mockResolvedValue([
      { id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', code: 'CNTT', name: 'Khoa Công nghệ thông tin' },
      { id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', code: 'SP', name: 'Khoa Sư phạm' },
    ]);
    createObjectURLSpy = vi.fn(() => 'blob:mock-export');
    revokeObjectURLSpy = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      value: createObjectURLSpy,
      configurable: true,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      value: revokeObjectURLSpy,
      configurable: true,
    });
    clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders event selector when multiple events are supplied and fixed banner for a single event', async () => {
    const { unmount } = renderModal();
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAttribute('aria-labelledby');
    expect(dialog).toHaveAttribute('aria-describedby');

    expect(screen.getByLabelText('Sự kiện cần xuất')).toBeInTheDocument();
    expect(await screen.findByRole('option', { name: /K49CNTT1 — CNTT K49 A/ })).toBeInTheDocument();
    expect(screen.getByText(/Không bao gồm email cá nhân, CCCD, ngày sinh, tọa độ GPS/i)).toBeInTheDocument();
    unmount();

    renderModal({ events: [SAMPLE_EVENTS[1]], initialEventId: 'evt-2' });
    expect(screen.queryByLabelText('Sự kiện cần xuất')).not.toBeInTheDocument();
    expect(screen.getByText('Ngày hội Việc làm QNU')).toBeInTheDocument();
    expect(screen.getByText('Đã hủy', { selector: 'span' })).toBeInTheDocument();
  });

  it('falls back to selected event audienceClasses when /api/v1/classes fails', async () => {
    vi.mocked(exportsApi.fetchExportClasses).mockRejectedValueOnce(new Error('Network error'));
    renderModal({ events: [SAMPLE_EVENTS[0]], initialEventId: 'evt-1' });

    expect(await screen.findByRole('option', { name: 'K49FB — Lớp Fallback' })).toBeInTheDocument();
  });

  it('submits unified filters + XLSX/CSV format with departmentId and Vietnamese keyword and triggers download', async () => {
    const mockResult: EventAttendanceExportResult = {
      blob: new Blob([new Uint8Array([0x50, 0x4b, 0x03, 0x04])], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
      filename: 'event-evt-2-attendance.xlsx',
      rowCount: 28,
      format: 'xlsx',
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    };
    vi.mocked(exportsApi.exportEventAttendance).mockResolvedValueOnce(mockResult);

    renderModal();
    await screen.findByRole('option', { name: /K49CNTT1/ });
    await screen.findByRole('option', { name: /CNTT — Khoa Công nghệ thông tin/ });

    fireEvent.change(screen.getByLabelText('Sự kiện cần xuất'), { target: { value: 'evt-2' } });
    fireEvent.click(screen.getByRole('radio', { name: /Excel \(\.xlsx\)/i }));
    fireEvent.change(screen.getByLabelText('Trạng thái đăng ký'), { target: { value: 'REGISTERED' } });
    fireEvent.change(screen.getByLabelText('Trạng thái điểm danh'), { target: { value: 'ACCEPTED' } });
    fireEvent.change(screen.getByLabelText('Phương thức điểm danh'), { target: { value: 'GPS' } });
    fireEvent.change(screen.getByLabelText('Lớp sinh hoạt'), {
      target: { value: '11111111-1111-1111-1111-111111111111' },
    });
    fireEvent.change(screen.getByLabelText('Khoa / Đơn vị'), {
      target: { value: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' },
    });
    expect(screen.getByText('Khoa: CNTT — Khoa Công nghệ thông tin')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Tìm theo MSSV hoặc họ tên'), {
      target: { value: '  Nguyễn Văn Đạt  ' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Tải xuống báo cáo/i }));

    await waitFor(() =>
      expect(exportsApi.exportEventAttendance).toHaveBeenCalledWith(
        'evt-2',
        {
          format: 'xlsx',
          status: 'REGISTERED',
          attendance: 'ACCEPTED',
          method: 'GPS',
          classId: '11111111-1111-1111-1111-111111111111',
          departmentId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
          q: 'Nguyễn Văn Đạt',
        },
        expect.objectContaining({ signal: expect.any(AbortSignal) })
      )
    );

    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(/Đã xuất/i)).toHaveTextContent(
      'Đã xuất 28 dòng dữ liệu → event-evt-2-attendance.xlsx.'
    );
  });

  it('degrades gracefully when /api/v1/exports/departments fails and clears departmentId on reset', async () => {
    vi.mocked(exportsApi.fetchExportDepartments).mockRejectedValueOnce(new Error('Network down'));
    renderModal({
      initialFilters: { departmentId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' },
    });

    const deptSelect = screen.getByLabelText('Khoa / Đơn vị');
    expect(within(deptSelect).getAllByRole('option')).toHaveLength(1);
    expect(screen.getByText('Khoa: aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Đặt lại bộ lọc' }));
    expect(deptSelect).toHaveValue('');
    expect(screen.queryByText(/Khoa:/)).not.toBeInTheDocument();
  });

  it('keeps second export loading intact when an earlier cancelled request settles afterwards (F-03 race)', async () => {
    let resolveFirst!: (value: EventAttendanceExportResult) => void;
    let rejectFirst!: (reason?: unknown) => void;
    let resolveSecond!: (value: EventAttendanceExportResult) => void;
    let resolveThird!: (value: EventAttendanceExportResult) => void;

    vi.mocked(exportsApi.exportEventAttendance)
      .mockImplementationOnce(
        () =>
          new Promise<EventAttendanceExportResult>((resolve, reject) => {
            resolveFirst = resolve;
            rejectFirst = reject;
          })
      )
      .mockImplementationOnce(
        () =>
          new Promise<EventAttendanceExportResult>((resolve) => {
            resolveSecond = resolve;
          })
      )
      .mockImplementationOnce(
        () =>
          new Promise<EventAttendanceExportResult>((resolve, reject) => {
            resolveFirst = resolve;
            rejectFirst = reject;
          })
      )
      .mockImplementationOnce(
        () =>
          new Promise<EventAttendanceExportResult>((resolve) => {
            resolveThird = resolve;
          })
      );

    renderModal();

    // Variant A: Request 1 cancelled, Request 2 started immediately, stale Request 1 rejects later
    fireEvent.click(screen.getByRole('button', { name: /Tải xuống báo cáo/i }));
    await screen.findByText(/Đang tạo và tải báo cáo từ máy chủ/i);
    fireEvent.click(screen.getByRole('button', { name: 'Hủy tải xuống' }));

    fireEvent.click(screen.getByRole('button', { name: /Tải xuống báo cáo/i }));
    expect(screen.getByRole('button', { name: /Đang xuất báo cáo/i })).toBeDisabled();

    await act(async () => {
      rejectFirst(new Error('late network error after cancel'));
    });

    // Must STILL be loading Request 2 with no error banner!
    expect(screen.getByRole('button', { name: /Đang xuất báo cáo/i })).toBeDisabled();
    expect(screen.getByText(/Đang tạo và tải báo cáo từ máy chủ/i)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(clickSpy).not.toHaveBeenCalled();

    await act(async () => {
      resolveSecond({
        blob: new Blob(['ok-2']),
        filename: 'event-evt-1-attendance.csv',
        rowCount: 12,
        format: 'csv',
        contentType: 'text/csv;charset=UTF-8',
      });
    });

    expect(await screen.findByText(/Đã xuất/i)).toHaveTextContent(
      'Đã xuất 12 dòng dữ liệu → event-evt-1-attendance.csv.'
    );
    expect(clickSpy).toHaveBeenCalledTimes(1);

    // Variant B: Request 3 cancelled, Request 4 started immediately, stale Request 3 resolves later
    fireEvent.click(screen.getByRole('button', { name: /Tải xuống báo cáo/i }));
    await screen.findByText(/Đang tạo và tải báo cáo từ máy chủ/i);
    fireEvent.click(screen.getByRole('button', { name: 'Hủy tải xuống' }));

    fireEvent.click(screen.getByRole('button', { name: /Tải xuống báo cáo/i }));
    expect(screen.getByRole('button', { name: /Đang xuất báo cáo/i })).toBeDisabled();

    await act(async () => {
      resolveFirst({
        blob: new Blob(['stale-resolve']),
        filename: 'stale.csv',
        rowCount: 99,
        format: 'csv',
        contentType: 'text/csv;charset=UTF-8',
      });
    });

    expect(screen.getByRole('button', { name: /Đang xuất báo cáo/i })).toBeDisabled();
    expect(clickSpy).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveThird({
        blob: new Blob(['ok-4']),
        filename: 'event-evt-1-attendance.csv',
        rowCount: 44,
        format: 'csv',
        contentType: 'text/csv;charset=UTF-8',
      });
    });

    expect(await screen.findByText(/Đã xuất/i)).toHaveTextContent(
      'Đã xuất 44 dòng dữ liệu → event-evt-1-attendance.csv.'
    );
    expect(clickSpy).toHaveBeenCalledTimes(2);
  });

  it('handles empty dataset (X-Export-Row-Count: 0) with valid download and zero-row message', async () => {
    vi.mocked(exportsApi.exportEventAttendance).mockResolvedValueOnce({
      blob: new Blob(['\uFEFFSTT,MSSV\r\n'], { type: 'text/csv;charset=UTF-8' }),
      filename: 'event-evt-1-attendance.csv',
      rowCount: 0,
      format: 'csv',
      contentType: 'text/csv;charset=UTF-8',
    });

    renderModal();
    fireEvent.click(screen.getByRole('button', { name: /Tải xuống báo cáo/i }));

    expect(await screen.findByText(/Tập dữ liệu rỗng/i)).toHaveTextContent(
      'Tập dữ liệu rỗng (0 dòng khớp bộ lọc). Đã tải xuống tệp event-evt-1-attendance.csv chỉ gồm dòng tiêu đề 15 cột.'
    );
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });

  it('shows progress banner, disables double-click, supports cancellation, and formats large dataset row count (15.000)', async () => {
    let resolvePending!: (value: EventAttendanceExportResult) => void;
    vi.mocked(exportsApi.exportEventAttendance)
      .mockImplementationOnce(
        () =>
          new Promise<EventAttendanceExportResult>((resolve) => {
            resolvePending = resolve;
          })
      )
      .mockResolvedValueOnce({
        blob: new Blob(['ok']),
        filename: 'event-evt-1-attendance.csv',
        rowCount: 15000,
        format: 'csv',
        contentType: 'text/csv;charset=UTF-8',
      });

    renderModal();

    const submitBtn = screen.getByRole('button', { name: /Tải xuống báo cáo/i });
    fireEvent.click(submitBtn);

    expect(await screen.findByText(/Đang tạo và tải báo cáo từ máy chủ/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Đang xuất báo cáo/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Đóng' })).toBeDisabled();

    // Pressing Escape while exporting must NOT close the modal
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    // Abort in-flight request
    fireEvent.click(screen.getByRole('button', { name: 'Hủy tải xuống' }));
    const firstSignal = vi.mocked(exportsApi.exportEventAttendance).mock.calls[0]?.[2]?.signal;
    expect(firstSignal?.aborted).toBe(true);
    expect(await screen.findByText('Đã hủy lượt tải xuống báo cáo.')).toBeInTheDocument();

    // Resolve aborted promise silently without triggering download
    await act(async () => {
      resolvePending({
        blob: new Blob(['stale']),
        filename: 'stale.csv',
        rowCount: 1,
        format: 'csv',
        contentType: 'text/csv',
      });
    });
    expect(clickSpy).not.toHaveBeenCalled();

    // Trigger a fresh large export (15,000 rows)
    fireEvent.click(screen.getByRole('button', { name: /Tải xuống báo cáo/i }));
    const formattedLarge = (15000).toLocaleString('vi-VN');
    expect(await screen.findByText(/Đã xuất/i)).toHaveTextContent(
      `Đã xuất ${formattedLarge} dòng dữ liệu → event-evt-1-attendance.csv.`
    );
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });

  it('validates 200-char keyword limit on client and surfaces 400 maxRows, 403, and 404 server errors', async () => {
    vi.mocked(exportsApi.exportEventAttendance)
      .mockRejectedValueOnce(
        new ApiErrorException(400, {
          code: 'VALIDATION_FAILED',
          message: 'Số lượng bản ghi xuất vượt quá giới hạn cho phép (50000 dòng). Vui lòng thu hẹp bộ lọc.',
          details: { maxRows: 50000 },
        })
      )
      .mockRejectedValueOnce(
        new ApiErrorException(403, { code: 'FORBIDDEN', message: 'Forbidden' })
      )
      .mockRejectedValueOnce(
        new ApiErrorException(404, { code: 'NOT_FOUND', message: 'Not found' })
      );

    renderModal();

    const searchInput = screen.getByLabelText('Tìm theo MSSV hoặc họ tên');
    fireEvent.change(searchInput, { target: { value: 'a'.repeat(201) } });
    expect(searchInput).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('Từ khóa tìm kiếm tối đa 200 ký tự.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Tải xuống báo cáo/i }));
    expect(exportsApi.exportEventAttendance).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Đặt lại bộ lọc' }));
    expect(searchInput).toHaveValue('');

    // 400 maxRows
    fireEvent.click(screen.getByRole('button', { name: /Tải xuống báo cáo/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/vượt quá giới hạn cho phép \(50000 dòng\)/i);

    // 403 FORBIDDEN
    fireEvent.click(screen.getByRole('button', { name: /Tải xuống báo cáo/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/không có quyền xuất dữ liệu/i);

    // 404 NOT_FOUND
    fireEvent.click(screen.getByRole('button', { name: /Tải xuống báo cáo/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Không tìm thấy sự kiện/i);
  });

  it('shows source reconciliation match and mismatch notices when sourceRowCount is provided', async () => {
    vi.mocked(exportsApi.exportEventAttendance)
      .mockResolvedValueOnce({
        blob: new Blob(['ok']),
        filename: 'event-evt-1-attendance.csv',
        rowCount: 18,
        format: 'csv',
        contentType: 'text/csv',
      })
      .mockResolvedValueOnce({
        blob: new Blob(['ok']),
        filename: 'event-evt-1-attendance.csv',
        rowCount: 19,
        format: 'csv',
        contentType: 'text/csv',
      });

    renderModal({
      events: [SAMPLE_EVENTS[0]],
      initialEventId: 'evt-1',
      initialFilters: { status: 'REGISTERED' },
      sourceRowCount: 18,
    });

    fireEvent.click(screen.getByRole('button', { name: /Tải xuống báo cáo/i }));
    expect(
      await screen.findByText('Đối chiếu khớp với danh sách nguồn (18 dòng).')
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Tải xuống báo cáo/i }));
    expect(
      await screen.findByText(/Số dòng xuất \(19\) khác với danh sách nguồn đang hiển thị \(18\)/)
    ).toBeInTheDocument();
  });

  it('closes on Escape and restores focus back to the opener button on close', async () => {
    function Harness() {
      const [open, setOpen] = React.useState(false);
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Mở xuất
          </button>
          <EventExportModal
            open={open}
            events={[SAMPLE_EVENTS[0]]}
            initialEventId="evt-1"
            onClose={() => setOpen(false)}
          />
        </div>
      );
    }

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <Harness />
      </QueryClientProvider>
    );

    const opener = screen.getByRole('button', { name: 'Mở xuất' });
    opener.focus();
    fireEvent.click(opener);

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Xuất báo cáo điểm danh' })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(opener).toHaveFocus();
  });
});
