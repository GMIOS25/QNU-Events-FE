import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ClassAssignmentsPage } from '../features/admin/ClassAssignmentsPage';
import { ToastProvider } from '../components/Toast';
import { ApiErrorException } from '../api/client';
import * as adminApi from '../api/admin';
import * as eventsApi from '../api/events';
import type { ClassAssignment, ClassAssignmentQueryParams } from '../features/admin/types';
import type { OrgClass, Page } from '../features/events/types';

vi.mock('../api/admin', () => ({
  assignClass: vi.fn(),
  fetchAdminUsers: vi.fn(),
  fetchClassAssignments: vi.fn(),
  revokeClassAssignment: vi.fn(),
}));

vi.mock('../api/events', () => ({
  fetchClasses: vi.fn(),
}));

const SV001_ID = 'ac4b5dbe-c2e4-4a2f-8ba7-263cc23e3386';
const SV003_ID = '8d57921a-e441-418c-9bbc-44826257a8ce';
const CVHT01_ID = '0b2d1a15-ae2c-4046-81e4-fd24ad0eb2c9';

const classes: OrgClass[] = [
  { id: 'cls-1', code: 'K49CNTT1', name: 'Công nghệ thông tin K49 A', facultyName: 'Công nghệ thông tin' },
  { id: 'cls-2', code: 'K49CNTT2', name: 'Công nghệ thông tin K49 B', facultyName: 'Công nghệ thông tin' },
];

const bcsAssignments: ClassAssignment[] = [
  { id: 'asg-1', userId: SV001_ID, classId: 'cls-1', assignedAt: '2026-12-05T09:00:00Z' },
  { id: 'asg-2', userId: SV003_ID, classId: 'cls-2', assignedAt: '2026-12-04T09:00:00Z' },
];

function pageOf(content: ClassAssignment[], totalPages = 1): Page<ClassAssignment> {
  return { content, totalElements: content.length, totalPages, size: 10, number: 0 };
}

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <ClassAssignmentsPage />
      </ToastProvider>
    </QueryClientProvider>
  );
}

function listCalls(): ClassAssignmentQueryParams[] {
  return vi.mocked(adminApi.fetchClassAssignments).mock.calls.map((call) => call[0]);
}

function classFilter() {
  return screen.getByRole('combobox', { name: 'Lọc theo lớp' });
}

function paginationText(): string | null {
  return (
    screen.getByText(
      (_, element) =>
        element !== null &&
        element.tagName === 'P' &&
        /^Trang \d+ \/ \d+ \(\d+ phân công\)$/.test(element.textContent)
    ).textContent ?? null
  );
}

describe('ClassAssignmentsPage component', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(eventsApi.fetchClasses).mockResolvedValue(classes);
    vi.mocked(adminApi.fetchClassAssignments).mockResolvedValue(pageOf(bcsAssignments));
  });

  it('loads the BCS assignments and shows the class of each row', async () => {
    renderPage();

    expect(await screen.findByText('ac4b5dbe…')).toBeInTheDocument();
    const table = within(screen.getByRole('table'));
    expect(table.getByText('K49CNTT1 (Công nghệ thông tin K49 A)')).toBeInTheDocument();
    expect(table.getByText('K49CNTT2 (Công nghệ thông tin K49 B)')).toBeInTheDocument();
    expect(table.getByText(/05\/12\/2026/)).toBeInTheDocument();
    expect(eventsApi.fetchClasses).toHaveBeenCalled();
    expect(listCalls()[0]).toEqual({ type: 'BCS', classId: undefined, page: 0, size: 10 });
  });

  it('returns to the last page that still has data when the current page becomes empty', async () => {
    vi.mocked(adminApi.fetchClassAssignments)
      .mockResolvedValueOnce({ content: bcsAssignments, totalElements: 11, totalPages: 2, size: 10, number: 0 })
      .mockResolvedValueOnce({ content: [], totalElements: 2, totalPages: 1, size: 10, number: 1 })
      .mockResolvedValue(pageOf(bcsAssignments));
    renderPage();
    await screen.findByText('ac4b5dbe…');

    fireEvent.click(screen.getByRole('button', { name: 'Sau' }));

    await waitFor(() =>
      expect(listCalls()).toEqual([
        { type: 'BCS', classId: undefined, page: 0, size: 10 },
        { type: 'BCS', classId: undefined, page: 1, size: 10 },
        { type: 'BCS', classId: undefined, page: 0, size: 10 },
      ])
    );
    expect(await screen.findByText('8d57921a…')).toBeInTheDocument();
    expect(screen.queryByText('Chưa có phân công nào')).not.toBeInTheDocument();
  });

  it('steps back to the previous page after revoking the last row of the last page', async () => {
    vi.mocked(adminApi.fetchClassAssignments)
      .mockResolvedValueOnce({ content: bcsAssignments, totalElements: 11, totalPages: 2, size: 10, number: 0 })
      .mockResolvedValueOnce({ content: [bcsAssignments[1]], totalElements: 11, totalPages: 2, size: 10, number: 1 })
      .mockResolvedValueOnce({ content: [], totalElements: 10, totalPages: 1, size: 10, number: 1 })
      .mockResolvedValue(pageOf(bcsAssignments));
    vi.mocked(adminApi.revokeClassAssignment).mockResolvedValue();
    renderPage();
    await screen.findByText('ac4b5dbe…');

    fireEvent.click(screen.getByRole('button', { name: 'Sau' }));
    await waitFor(() => expect(paginationText()).toBe('Trang 2 / 2 (11 phân công)'));

    fireEvent.click(screen.getByRole('button', { name: 'Thu hồi' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Thu hồi' }));

    await waitFor(() => expect(adminApi.revokeClassAssignment).toHaveBeenCalledWith('BCS', 'asg-2'));
    expect(await screen.findByText('ac4b5dbe…')).toBeInTheDocument();
    expect(listCalls()).toEqual([
      { type: 'BCS', classId: undefined, page: 0, size: 10 },
      { type: 'BCS', classId: undefined, page: 1, size: 10 },
      { type: 'BCS', classId: undefined, page: 1, size: 10 },
      { type: 'BCS', classId: undefined, page: 0, size: 10 },
    ]);
  });

  it('shows the page returned by the server when the requested page no longer has data', async () => {
    let totalPages = 3;
    vi.mocked(adminApi.fetchClassAssignments).mockImplementation(async (params) => {
      if (params.page === 2 && totalPages === 3) {
        totalPages = 2;
        return { content: [], totalElements: 11, totalPages, size: 10, number: 2 };
      }
      return {
        content: params.page === 0 ? bcsAssignments : [bcsAssignments[1]],
        totalElements: totalPages === 3 ? 21 : 11,
        totalPages,
        size: 10,
        number: params.page ?? 0,
      };
    });
    renderPage();
    await screen.findByText('ac4b5dbe…');

    fireEvent.click(screen.getByRole('button', { name: 'Sau' }));
    await waitFor(() => expect(paginationText()).toBe('Trang 2 / 3 (21 phân công)'));
    fireEvent.click(screen.getByRole('button', { name: 'Sau' }));

    await waitFor(() => expect(paginationText()).toBe('Trang 2 / 2 (11 phân công)'));
    expect(screen.queryByText('ac4b5dbe…')).not.toBeInTheDocument();
    expect(screen.getByText('8d57921a…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Trước' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Sau' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Trước' }));

    expect(await screen.findByText('ac4b5dbe…')).toBeInTheDocument();
  });

  it('switches to the advisor list when the CVHT tab is selected', async () => {
    renderPage();
    await screen.findByText('ac4b5dbe…');

    fireEvent.click(screen.getByRole('tab', { name: 'Cố vấn học tập' }));

    await waitFor(() =>
      expect(listCalls()).toContainEqual({ type: 'ADVISOR', classId: undefined, page: 0, size: 10 })
    );
    expect(
      screen.getByRole('tab', { name: 'Cố vấn học tập', selected: true })
    ).toBeInTheDocument();
  });

  it('filters the list by class and can reset the filter', async () => {
    renderPage();
    await screen.findByText('ac4b5dbe…');

    fireEvent.change(classFilter(), { target: { value: 'cls-2' } });

    await waitFor(() =>
      expect(listCalls()).toContainEqual({ type: 'BCS', classId: 'cls-2', page: 0, size: 10 })
    );

    fireEvent.click(screen.getByRole('button', { name: 'Đặt lại' }));

    await waitFor(() => expect(listCalls()).toHaveLength(3));
    expect(listCalls()[2]).toEqual({ type: 'BCS', classId: undefined, page: 0, size: 10 });
  });

  it('paginates with the Trước and Sau buttons', async () => {
    vi.mocked(adminApi.fetchClassAssignments).mockImplementation(async (params) => ({
      content: params.page === 0 ? bcsAssignments : [bcsAssignments[0]],
      totalElements: 11,
      totalPages: 2,
      size: 10,
      number: params.page ?? 0,
    }));
    renderPage();
    await screen.findByText('ac4b5dbe…');

    expect(paginationText()).toBe('Trang 1 / 2 (11 phân công)');
    expect(screen.getByRole('button', { name: 'Trước' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Sau' }));

    await waitFor(() => expect(paginationText()).toBe('Trang 2 / 2 (11 phân công)'));
    expect(listCalls()).toContainEqual({ type: 'BCS', classId: undefined, page: 1, size: 10 });
    expect(screen.getByRole('button', { name: 'Sau' })).toBeDisabled();
  });

  it('revokes an assignment only after confirmation and removes the row', async () => {
    vi.mocked(adminApi.fetchClassAssignments)
      .mockResolvedValueOnce(pageOf(bcsAssignments))
      .mockResolvedValue(pageOf([bcsAssignments[1]]));
    renderPage();
    await screen.findByText('ac4b5dbe…');

    fireEvent.click(screen.getAllByRole('button', { name: 'Thu hồi' })[0]);

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Thu hồi phân công')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy' }));
    expect(adminApi.revokeClassAssignment).not.toHaveBeenCalled();

    fireEvent.click(screen.getAllByRole('button', { name: 'Thu hồi' })[0]);
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Thu hồi' }));

    await waitFor(() => expect(adminApi.revokeClassAssignment).toHaveBeenCalledWith('BCS', 'asg-1'));
    await waitFor(() => expect(screen.queryByText('ac4b5dbe…')).not.toBeInTheDocument());
    expect(screen.getByText('8d57921a…')).toBeInTheDocument();
    expect(await screen.findByText('Đã thu hồi phân công Ban cán sự lớp.')).toBeInTheDocument();
  });

  it('shows the server reason and reloads the list when revoking fails', async () => {
    vi.mocked(adminApi.revokeClassAssignment).mockRejectedValue(
      new ApiErrorException(404, { code: 'NOT_FOUND', message: 'Không tìm thấy phân công.' })
    );
    renderPage();
    await screen.findByText('ac4b5dbe…');

    fireEvent.click(screen.getAllByRole('button', { name: 'Thu hồi' })[0]);
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Thu hồi' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Không tìm thấy phân công.');
    expect(await screen.findByRole('status')).toHaveTextContent('Không tìm thấy phân công.');
    await waitFor(() => expect(adminApi.fetchClassAssignments).toHaveBeenCalledTimes(2));
  });

  it('refreshes the list after a successful assignment from the form', async () => {
    vi.mocked(adminApi.fetchAdminUsers).mockResolvedValue({
      content: [
        {
          id: CVHT01_ID,
          loginId: 'cvht01',
          fullName: 'Nguyễn Cố Vấn 01',
          studentCode: null,
          email: 'cvht01@qnu.edu.vn',
          classId: null,
          className: null,
          roles: ['CVHT'],
          status: 'ACTIVE',
          unitId: null,
          unitName: null,
          updatedAt: '2026-12-05T08:00:00Z',
          lastChange: null,
        },
      ],
      totalElements: 1,
      totalPages: 1,
      size: 10,
      number: 0,
    });
    vi.mocked(adminApi.assignClass).mockResolvedValue({
      id: 'asg-3',
      userId: CVHT01_ID,
      classId: 'cls-1',
      assignedAt: '2026-12-05T10:00:00Z',
    });
    renderPage();
    await screen.findByText('ac4b5dbe…');

    fireEvent.change(screen.getByRole('searchbox', { name: /Người dùng/i }), {
      target: { value: 'cvht01' },
    });
    fireEvent.click(await screen.findByRole('option', { name: /Nguyễn Cố Vấn 01/i }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Lớp' }), { target: { value: 'cls-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gán' }));

    await waitFor(() =>
      expect(adminApi.assignClass).toHaveBeenCalledWith('BCS', { userId: CVHT01_ID, classId: 'cls-1' })
    );
    await waitFor(() => expect(adminApi.fetchClassAssignments).toHaveBeenCalledTimes(2));
  });

  it('shows an empty state when the type has no assignments', async () => {
    vi.mocked(adminApi.fetchClassAssignments).mockResolvedValue(pageOf([]));
    renderPage();

    expect(await screen.findByText('Chưa có phân công nào')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('shows an error with a retry when the list cannot be loaded', async () => {
    vi.mocked(adminApi.fetchClassAssignments).mockRejectedValueOnce(
      new ApiErrorException(500, { code: 'INTERNAL_ERROR', message: 'Lỗi máy chủ.' })
    );
    renderPage();

    expect(await screen.findByText('Không thể tải danh sách phân công.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));

    expect(await screen.findByText('ac4b5dbe…')).toBeInTheDocument();
    expect(adminApi.fetchClassAssignments).toHaveBeenCalledTimes(2);
  });

  it('warns with a retry when the class list cannot be loaded', async () => {
    vi.mocked(eventsApi.fetchClasses).mockRejectedValueOnce(
      new ApiErrorException(403, { code: 'FORBIDDEN', message: 'Không có quyền.' })
    );
    renderPage();

    expect(await screen.findByText('Không tải được danh sách lớp.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));

    await waitFor(() => expect(eventsApi.fetchClasses).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText('Không tải được danh sách lớp.')).not.toBeInTheDocument());
  });
});
