import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiErrorException } from '../api/client';
import * as exportsApi from '../api/exports';
import { AdminExportPage } from '../features/events/AdminExportPage';

vi.mock('../api/exports', () => ({
  exportEventAttendance: vi.fn(),
  fetchAdminExportEvents: vi.fn(),
  fetchExportClasses: vi.fn(),
  fetchExportDepartments: vi.fn(),
}));

const PAGE_0: exportsApi.AdminExportEventItem[] = [
  {
    id: 'evt-pub-1',
    title: 'Hội thảo Khoa học Công nghệ 2026',
    status: 'PUBLISHED',
    startAt: '2026-12-20T07:00:00Z',
    endAt: '2026-12-20T09:00:00Z',
    location: 'Hội trường A',
    activityType: 'Hội thảo khoa học',
    activityPoints: 5,
    quotaTotal: 200,
    registeredCount: 150,
  },
  {
    id: 'evt-draft-2',
    title: 'Tập huấn Kỹ năng Mềm (Nháp)',
    status: 'DRAFT',
    startAt: '2026-12-22T08:00:00Z',
    endAt: '2026-12-22T10:00:00Z',
    location: 'Phòng B201',
    activityType: 'Workshop',
    activityPoints: 3,
    quotaTotal: 80,
    registeredCount: 0,
  },
];

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <AdminExportPage />
    </QueryClientProvider>
  );
}

describe('AdminExportPage [QE-63]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(exportsApi.fetchAdminExportEvents).mockReset().mockResolvedValue({
      content: PAGE_0,
      totalElements: 2,
      totalPages: 1,
      size: 12,
      number: 0,
    });
    vi.mocked(exportsApi.fetchExportClasses).mockReset().mockResolvedValue([
      { id: 'cls-1', code: 'K49CNTT1', name: 'CNTT K49A', facultyName: 'Khoa CNTT' },
    ]);
    vi.mocked(exportsApi.fetchExportDepartments).mockReset().mockResolvedValue([
      { id: 'dept-1', code: 'CNTT', name: 'Khoa Công nghệ thông tin' },
    ]);
    vi.mocked(exportsApi.exportEventAttendance).mockReset();

    Object.defineProperty(URL, 'createObjectURL', {
      value: vi.fn(() => 'blob:admin-export'),
      configurable: true,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      value: vi.fn(),
      configurable: true,
    });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  });

  it('lists events across statuses, supports search/status filters and pagination, and exports with departmentId', async () => {
    vi.mocked(exportsApi.fetchAdminExportEvents)
      .mockResolvedValueOnce({
        content: PAGE_0,
        totalElements: 14,
        totalPages: 2,
        size: 12,
        number: 0,
      })
      .mockResolvedValueOnce({
        content: [
          {
            ...PAGE_0[0],
            id: 'evt-page-2',
            title: 'Sự kiện trang 2',
          },
        ],
        totalElements: 14,
        totalPages: 2,
        size: 12,
        number: 1,
      })
      .mockResolvedValue({
        content: [PAGE_0[1]],
        totalElements: 1,
        totalPages: 1,
        size: 12,
        number: 0,
      });

    vi.mocked(exportsApi.exportEventAttendance).mockResolvedValueOnce({
      blob: new Blob([new Uint8Array([0x50, 0x4b, 0x03, 0x04])]),
      filename: 'event-evt-draft-2-attendance.xlsx',
      rowCount: 4,
      format: 'xlsx',
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });

    renderPage();
    expect(await screen.findByText('Hội thảo Khoa học Công nghệ 2026')).toBeInTheDocument();
    expect(screen.getByText('Tập huấn Kỹ năng Mềm (Nháp)')).toBeInTheDocument();

    // Paginate to page 2
    fireEvent.click(screen.getByRole('button', { name: 'Sau' }));
    expect(await screen.findByText('Sự kiện trang 2')).toBeInTheDocument();
    expect(exportsApi.fetchAdminExportEvents).toHaveBeenLastCalledWith({
      q: undefined,
      status: undefined,
      page: 1,
      size: 12,
    });

    // Filter by status + keyword
    fireEvent.change(screen.getByLabelText('Trạng thái sự kiện'), { target: { value: 'DRAFT' } });
    fireEvent.change(screen.getByLabelText('Tìm kiếm sự kiện theo tên tiêu đề'), {
      target: { value: 'Kỹ năng' },
    });

    await waitFor(() =>
      expect(exportsApi.fetchAdminExportEvents).toHaveBeenLastCalledWith({
        q: 'Kỹ năng',
        status: 'DRAFT',
        page: 0,
        size: 12,
      })
    );

    // Open export modal for the filtered event
    fireEvent.click(screen.getByRole('button', { name: 'Xuất điểm danh: Tập huấn Kỹ năng Mềm (Nháp)' }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByRole('option', { name: /CNTT — Khoa Công nghệ thông tin/ });

    fireEvent.click(within(dialog).getByRole('radio', { name: /Excel \(\.xlsx\)/i }));
    fireEvent.change(within(dialog).getByLabelText('Khoa / Đơn vị'), {
      target: { value: 'dept-1' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: /Tải xuống báo cáo/i }));

    await waitFor(() =>
      expect(exportsApi.exportEventAttendance).toHaveBeenCalledWith(
        'evt-draft-2',
        expect.objectContaining({
          format: 'xlsx',
          departmentId: 'dept-1',
        }),
        expect.any(Object)
      )
    );
    expect(await within(dialog).findByText(/Đã xuất/i)).toHaveTextContent(
      'Đã xuất 4 dòng dữ liệu → event-evt-draft-2-attendance.xlsx.'
    );
  });

  it('renders empty state (with reset when filtered) and error retry state', async () => {
    vi.mocked(exportsApi.fetchAdminExportEvents)
      .mockRejectedValueOnce(
        new ApiErrorException(500, { code: 'INTERNAL_ERROR', message: 'Lỗi tải danh sách sự kiện.' })
      )
      .mockResolvedValueOnce({
        content: [],
        totalElements: 0,
        totalPages: 0,
        size: 12,
        number: 0,
      });

    renderPage();
    expect(await screen.findByRole('alert')).toHaveTextContent('Lỗi tải danh sách sự kiện.');
    expect(screen.getByRole('button', { name: 'Xuất điểm danh' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByText('Chưa có sự kiện nào trong hệ thống')).toBeInTheDocument();
  });
});
