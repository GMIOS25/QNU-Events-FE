import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { HistoryPage } from '../features/history';
import { ApiErrorException } from '../api/client';
import { formatDateTime } from '../lib/time';
import * as eventsApi from '../api/events';
import * as appealsApi from '../api/appeals';
import * as reviewApi from '../features/evidence/reviewApi';
import type { HistoryItem, Page } from '../features/events/types';

vi.mock('../api/appeals', () => ({
  fetchMyAppeals: vi.fn(),
  submitAppeal: vi.fn(),
  escalateAppeal: vi.fn(),
}));

vi.mock('../features/evidence/reviewApi', () => ({
  fetchEvidenceFileBlob: vi.fn(),
}));

vi.mock('../api/events', () => ({
  fetchMyAttendance: vi.fn(),
  fetchHistory: vi.fn(),
  fetchAllHistory: vi.fn(),
  cancelRegistration: vi.fn(),
}));

// KPI dùng fetchAllHistory; trong test cho nó đi qua fetchHistory (đã mock) để mỗi test chỉ cần
// cấu hình một nguồn dữ liệu. Logic duyệt nhiều trang được test riêng ở historyApi.test.ts.
function delegateFetchAllHistoryToFetchHistory() {
  vi.mocked(eventsApi.fetchAllHistory).mockImplementation(async () => {
    const page = await eventsApi.fetchHistory({ page: 0, size: 100 });
    return page.content;
  });
}

function renderHistoryPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  const utils = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <HistoryPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
  return { ...utils, queryClient };
}

function pageOf(items: HistoryItem[]): Page<HistoryItem> {
  return { content: items, totalElements: items.length, totalPages: 1, size: 20, number: 0 };
}

describe('HistoryPage component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delegateFetchAllHistoryToFetchHistory();
  });

  it('renders empty state when student has no event registrations', async () => {
    const emptyPage: Page<HistoryItem> = {
      content: [],
      totalElements: 0,
      totalPages: 0,
      size: 20,
      number: 0,
    };
    vi.mocked(eventsApi.fetchHistory).mockResolvedValue(emptyPage);

    renderHistoryPage();

    expect(await screen.findByText(/Bạn chưa có lịch sử sự kiện nào/i)).toBeInTheDocument();
    expect(screen.getByText(/Khám phá sự kiện/i)).toBeInTheDocument();
  });

  it('renders registered and attended events with points calculation', async () => {
    const mockHistory: HistoryItem[] = [
      {
        eventId: 'evt-1',
        title: 'Hội thảo Trí tuệ Nhân tạo',
        startAt: '2026-11-15T09:00:00Z',
        location: 'Hội trường B',
        registrationStatus: 'REGISTERED',
        registeredAt: '2026-11-10T08:00:00Z',
        attendanceStatus: 'ACCEPTED',
        attendanceAt: '2026-11-15T09:10:00Z',
        method: 'DYNAMIC_QR',
        activityType: 'Hội thảo',
        activityPoints: 10,
      },
      {
        eventId: 'evt-2',
        title: 'Ngày hội Tình nguyện',
        startAt: '2026-11-20T08:00:00Z',
        location: 'Sân trường',
        registrationStatus: 'REGISTERED',
        registeredAt: '2026-11-11T10:00:00Z',
        attendanceStatus: 'NOT_CHECKED_IN',
        method: 'DYNAMIC_QR',
        activityType: 'Tình nguyện',
        activityPoints: 5,
      },
    ];

    const mockPage: Page<HistoryItem> = {
      content: mockHistory,
      totalElements: 2,
      totalPages: 1,
      size: 20,
      number: 0,
    };

    vi.mocked(eventsApi.fetchHistory).mockResolvedValue(mockPage);

    renderHistoryPage();

    // Check titles
    expect(await screen.findByText('Hội thảo Trí tuệ Nhân tạo')).toBeInTheDocument();
    expect(screen.getByText('Ngày hội Tình nguyện')).toBeInTheDocument();

    // Check KPIs: 2 registered, 1 attended, +10 points
    expect(screen.getByText('2')).toBeInTheDocument(); // total registered
    expect(screen.getByText('1')).toBeInTheDocument(); // total attended
    expect(screen.getByText('+10 đ')).toBeInTheDocument(); // accumulated points

    // Check status badges:
    // 'Đã điểm danh': 1 in KPI card, 1 in filter dropdown option, 1 in event item badge
    expect(screen.getAllByText('Đã điểm danh')).toHaveLength(3);
    // 'Chưa điểm danh': 1 in filter dropdown option, 1 in event item badge
    expect(screen.getAllByText('Chưa điểm danh')).toHaveLength(2);
  });

  it('filters history by attendance status and supports pagination', async () => {
    const pagedResponse: Page<HistoryItem> = {
      content: [
        {
          eventId: 'evt-1',
          title: 'Hội thảo Kỹ thuật Phần mềm',
          startAt: '2026-11-15T09:00:00Z',
          location: 'Hội trường B',
          registrationStatus: 'REGISTERED',
          registeredAt: '2026-11-10T08:00:00Z',
          attendanceStatus: 'ACCEPTED',
          attendanceAt: '2026-11-15T09:10:00Z',
          method: 'DYNAMIC_QR',
          activityType: 'Hội thảo',
          activityPoints: 10,
        },
      ],
      totalElements: 25,
      totalPages: 2,
      size: 20,
      number: 0,
    };

    vi.mocked(eventsApi.fetchHistory).mockResolvedValue(pagedResponse);

    renderHistoryPage();

    expect(await screen.findByText('Hội thảo Kỹ thuật Phần mềm')).toBeInTheDocument();
    expect(screen.getByText(/Trang/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Sau/i })).toBeInTheDocument();

    // Trigger filter change
    const select = screen.getByLabelText(/Trạng thái điểm danh/i);
    fireEvent.change(select, { target: { value: 'ACCEPTED' } });

    expect(eventsApi.fetchHistory).toHaveBeenCalledWith(
      expect.objectContaining({
        attendanceStatus: 'ACCEPTED',
        page: 0,
      })
    );
  });

  it('controls semester dropdown based on academicYear and includes Semester 3 (Summer)', async () => {
    const emptyPage: Page<HistoryItem> = {
      content: [],
      totalElements: 0,
      totalPages: 0,
      size: 20,
      number: 0,
    };
    vi.mocked(eventsApi.fetchHistory).mockResolvedValue(emptyPage);

    renderHistoryPage();

    const semesterSelect = screen.getByLabelText(/Học kỳ/i) as HTMLSelectElement;
    expect(semesterSelect).toBeDisabled();
    expect(screen.getByText(/Cần nhập năm học/i)).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /Học kỳ 3 \(Hè\)/i })).toBeInTheDocument();

    // Type academic year
    const yearInput = screen.getByLabelText(/Năm học/i);
    fireEvent.change(yearInput, { target: { value: '2026-2027' } });

    expect(semesterSelect).not.toBeDisabled();
    expect(screen.queryByText(/Cần nhập năm học/i)).not.toBeInTheDocument();
  });

  it('renders error state with retry button on API failure', async () => {
    vi.mocked(eventsApi.fetchHistory).mockRejectedValueOnce(new Error('Network error'));

    renderHistoryPage();

    expect(await screen.findByText(/Không thể tải dữ liệu lịch sử sự kiện/i)).toBeInTheDocument();
    const retryBtn = screen.getByRole('button', { name: /Thử lại/i });
    expect(retryBtn).toBeInTheDocument();

    // When clicking retry, both queries (pageData and summaryData) are refetched
    fireEvent.click(retryBtn);
    expect(eventsApi.fetchHistory).toHaveBeenCalledTimes(4); // 2 initial + 2 retried
  });

  it('shows registration status separately from attendance status (REQ-REV-008)', async () => {
    vi.mocked(eventsApi.fetchHistory).mockResolvedValue(
      pageOf([
        {
          eventId: 'evt-cancelled',
          title: 'Sự kiện đã hủy đăng ký',
          startAt: '2026-11-20T08:00:00Z',
          location: 'Phòng A1',
          registrationStatus: 'CANCELLED',
          registeredAt: '2026-11-10T08:00:00Z',
          attendanceStatus: 'NOT_CHECKED_IN',
          method: 'DYNAMIC_QR',
          activityType: 'Hội thảo',
          activityPoints: 7,
        },
      ])
    );

    renderHistoryPage();

    expect(await screen.findByText('Sự kiện đã hủy đăng ký')).toBeInTheDocument();
    expect(screen.getByText('Đã hủy')).toBeInTheDocument();
    expect(screen.getByText('Đăng ký:')).toBeInTheDocument();
    expect(screen.getByText('Điểm danh:')).toBeInTheDocument();
    // Chưa điểm danh hợp lệ thì không hiển thị như điểm đã đạt (không có dấu +)
    expect(screen.getByText('7 điểm (Hội thảo)')).toBeInTheDocument();
    expect(screen.queryByText('+7 điểm (Hội thảo)')).not.toBeInTheDocument();
    // Không hiện phương thức khi chưa có điểm danh
    expect(screen.queryByText(/QR động/)).not.toBeInTheDocument();
  });

  it('shows attendance method and time only for accepted attendance (REQ-REV-009)', async () => {
    vi.mocked(eventsApi.fetchHistory).mockResolvedValue(
      pageOf([
        {
          eventId: 'evt-accepted',
          title: 'Sự kiện đã điểm danh',
          startAt: '2026-11-15T09:00:00Z',
          location: 'Hội trường B',
          registrationStatus: 'REGISTERED',
          registeredAt: '2026-11-10T08:00:00Z',
          attendanceStatus: 'ACCEPTED',
          attendanceAt: '2026-11-15T09:10:00Z',
          method: 'DYNAMIC_QR',
          activityType: 'Hội thảo',
          activityPoints: 10,
        },
      ])
    );

    renderHistoryPage();

    expect(await screen.findByText(/Điểm danh lúc:.*QR động/)).toBeInTheDocument();
    expect(screen.getByText(/Đăng ký lúc:/)).toBeInTheDocument();
    expect(screen.getByText('+10 điểm (Hội thảo)')).toBeInTheDocument();
  });

  it('refreshes KPI summary when history queries are invalidated after check-in/registration', async () => {
    vi.mocked(eventsApi.fetchHistory).mockResolvedValue(pageOf([]));

    const { queryClient } = renderHistoryPage();
    await screen.findByText(/Bạn chưa có lịch sử sự kiện nào/i);

    const summaryCalls = () => vi.mocked(eventsApi.fetchAllHistory).mock.calls.length;
    expect(summaryCalls()).toBe(1);

    // AttendanceSlot / RegistrationSlot gọi đúng lệnh này khi thành công
    await queryClient.invalidateQueries({ queryKey: ['history'] });

    expect(summaryCalls()).toBe(2);
  });

  // ===================== QE-153 / QE-154: Evidence & Appeal, KPI =====================

  const baseItem: HistoryItem = {
    eventId: 'evt-base',
    title: 'Sự kiện mẫu',
    startAt: '2026-11-20T08:00:00Z',
    location: 'Hội trường A',
    registrationStatus: 'REGISTERED',
    registeredAt: '2026-11-10T08:00:00Z',
    attendanceStatus: 'NOT_CHECKED_IN',
    method: 'EVIDENCE',
    activityType: 'Tình nguyện',
    activityPoints: 8,
  };

  it('[QE-154] PENDING evidence is not presented as accepted attendance', async () => {
    vi.mocked(eventsApi.fetchHistory).mockResolvedValue(
      pageOf([
        {
          ...baseItem,
          eventId: 'evt-pending',
          title: 'Sự kiện chờ duyệt minh chứng',
          attendanceStatus: 'PENDING',
          attendanceAt: '2026-11-20T09:00:00Z',
          evidenceStatus: 'PENDING',
        },
      ])
    );

    renderHistoryPage();

    expect(await screen.findByText('Sự kiện chờ duyệt minh chứng')).toBeInTheDocument();
    // Badge điểm danh là "Chờ duyệt", không phải "Đã điểm danh"
    const attendanceLabel = screen.getByText('Điểm danh:').parentElement!;
    expect(attendanceLabel).toHaveTextContent('Chờ duyệt');
    expect(attendanceLabel).not.toHaveTextContent('Đã điểm danh');
    expect(screen.getByTestId('evidence-status')).toHaveTextContent('Minh chứng đang chờ duyệt');
    // Không hiện "Điểm danh lúc" (dành cho ACCEPTED) và không có điểm "+"
    expect(screen.queryByText(/Điểm danh lúc:/)).not.toBeInTheDocument();
    expect(screen.getByText(/Ghi nhận lúc:/)).toBeInTheDocument();
    expect(screen.queryByText('+8 điểm (Tình nguyện)')).not.toBeInTheDocument();
    expect(screen.getByText('8 điểm (Tình nguyện)')).toBeInTheDocument();
    // KPI: không tính PENDING vào "Đã điểm danh" và điểm
    expect(screen.getByText('+0 đ')).toBeInTheDocument();
  });

  it('[QE-153] shows rejected evidence with reason and appeal status with round', async () => {
    vi.mocked(eventsApi.fetchHistory).mockResolvedValue(
      pageOf([
        {
          ...baseItem,
          eventId: 'evt-rejected',
          title: 'Sự kiện minh chứng bị từ chối',
          attendanceStatus: 'REJECTED',
          evidenceStatus: 'REJECTED',
          evidenceRejectionReason: 'Ảnh không rõ mặt',
          appealStatus: 'PENDING',
          appealRound: 2,
        },
      ])
    );

    renderHistoryPage();

    expect(await screen.findByText('Sự kiện minh chứng bị từ chối')).toBeInTheDocument();
    expect(screen.getByText('Điểm danh:').parentElement!).toHaveTextContent('Bị từ chối');
    expect(screen.getByTestId('evidence-status')).toHaveTextContent('Minh chứng bị từ chối');
    expect(screen.getByText('Lý do từ chối: Ảnh không rõ mặt')).toBeInTheDocument();
    expect(screen.getByTestId('appeal-status')).toHaveTextContent('Khiếu nại vòng 2: đang xử lý');
  });

  it('[QE-153] hides evidence/appeal block when the optional fields are absent', async () => {
    vi.mocked(eventsApi.fetchHistory).mockResolvedValue(pageOf([{ ...baseItem, title: 'Sự kiện không minh chứng' }]));

    renderHistoryPage();

    expect(await screen.findByText('Sự kiện không minh chứng')).toBeInTheDocument();
    expect(screen.queryByTestId('evidence-status')).not.toBeInTheDocument();
    expect(screen.queryByTestId('appeal-status')).not.toBeInTheDocument();
    expect(screen.queryByText(/Lý do từ chối/)).not.toBeInTheDocument();
  });

  it('[QE-153] offers PENDING and REJECTED attendance filters', async () => {
    vi.mocked(eventsApi.fetchHistory).mockResolvedValue(pageOf([]));

    renderHistoryPage();
    await screen.findByText(/Bạn chưa có lịch sử sự kiện nào/i);

    fireEvent.change(screen.getByLabelText(/Trạng thái điểm danh/i), { target: { value: 'PENDING' } });
    expect(eventsApi.fetchHistory).toHaveBeenCalledWith(
      expect.objectContaining({ attendanceStatus: 'PENDING', page: 0 })
    );

    fireEvent.change(screen.getByLabelText(/Trạng thái điểm danh/i), { target: { value: 'REJECTED' } });
    expect(eventsApi.fetchHistory).toHaveBeenCalledWith(
      expect.objectContaining({ attendanceStatus: 'REJECTED', page: 0 })
    );
  });

  it('[QE-153] KPI excludes CANCELLED registrations and counts only ACCEPTED attendance', async () => {
    vi.mocked(eventsApi.fetchHistory).mockResolvedValue(
      pageOf([
        { ...baseItem, eventId: 'e1', title: 'E1', attendanceStatus: 'ACCEPTED', activityPoints: 10 },
        { ...baseItem, eventId: 'e2', title: 'E2', attendanceStatus: 'PENDING', activityPoints: 5 },
        { ...baseItem, eventId: 'e3', title: 'E3', registrationStatus: 'CANCELLED', activityPoints: 7 },
      ])
    );

    renderHistoryPage();
    expect(await screen.findByText('E1')).toBeInTheDocument();

    // Nhãn KPI là thẻ <p>; cùng chữ còn xuất hiện ở badge/option nên lọc theo thẻ
    const kpiValue = (label: string) =>
      screen.getAllByText(label).find((el) => el.tagName === 'P')?.nextElementSibling?.textContent;
    expect(kpiValue('Đã đăng ký')).toBe('2'); // E1 + E2, bỏ E3 CANCELLED
    expect(kpiValue('Đã điểm danh')).toBe('1'); // chỉ E1 ACCEPTED
    expect(kpiValue('Điểm tích lũy')).toBe('+10 đ'); // không cộng PENDING (5) hay CANCELLED (7)
  });

  // ===================== QE-156: nút khiếu nại trên lịch sử =====================

  it('[QE-156] shows "Gửi khiếu nại" only for started, not-accepted events without an appeal', async () => {
    vi.mocked(eventsApi.fetchHistory).mockResolvedValue(
      pageOf([
        { ...baseItem, eventId: 'past', title: 'Đã qua chưa điểm danh', startAt: '2026-01-01T00:00:00Z' },
        { ...baseItem, eventId: 'ok', title: 'Đã điểm danh', startAt: '2026-01-01T00:00:00Z', attendanceStatus: 'ACCEPTED' },
        { ...baseItem, eventId: 'future', title: 'Sắp diễn ra', startAt: '2999-01-01T00:00:00Z' },
      ])
    );

    renderHistoryPage();
    expect(await screen.findByText('Đã qua chưa điểm danh')).toBeInTheDocument();

    expect(screen.getAllByRole('button', { name: 'Gửi khiếu nại' })).toHaveLength(1);
  });

  it('[QE-156] opens the appeal modal with the timeline for an existing appeal', async () => {
    vi.mocked(eventsApi.fetchHistory).mockResolvedValue(
      pageOf([
        {
          ...baseItem,
          eventId: 'appealed',
          title: 'Sự kiện đang khiếu nại',
          startAt: '2026-01-01T00:00:00Z',
          appealStatus: 'PENDING',
          appealRound: 1,
        },
      ])
    );
    vi.mocked(appealsApi.fetchMyAppeals).mockResolvedValue({
      content: [
        {
          id: 'ap-1',
          eventId: 'appealed',
          eventTitle: 'Sự kiện đang khiếu nại',
          round: 1,
          category: 'ATTENDANCE_MISSING',
          assignedRole: 'CVHT',
          status: 'PENDING',
          reason: 'Tôi có mặt nhưng quét lỗi',
          t0At: '2026-01-01T00:00:00Z',
          deadlineAt: '2026-01-06T16:59:59Z',
          createdAt: '2026-01-02T00:00:00Z',
          canEscalate: false,
        },
      ],
      totalElements: 1,
      totalPages: 1,
      size: 10,
      number: 0,
    });

    renderHistoryPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Xem khiếu nại' }));

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(await screen.findByTestId('appeal-r1-decision')).toHaveTextContent('Đang chờ xử lý');
    expect(appealsApi.fetchMyAppeals).toHaveBeenCalledWith({ eventId: 'appealed', size: 10 });

    fireEvent.click(screen.getByRole('button', { name: 'Đóng' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  // ===================== QE-40: Hủy đăng ký trên HistoryPage =====================

  it('[QE-40] cancels an upcoming REGISTERED event (>12h) via confirm dialog and shows success notice', async () => {
    const futureItem: HistoryItem = {
      ...baseItem,
      eventId: 'evt-cancel-ok',
      title: 'Hội thảo sắp diễn ra (>12h)',
      startAt: new Date(Date.now() + 24 * 3600_000).toISOString(),
      registrationStatus: 'REGISTERED',
      attendanceStatus: 'NOT_CHECKED_IN',
    };
    vi.mocked(eventsApi.fetchHistory).mockResolvedValue(pageOf([futureItem]));
    vi.mocked(eventsApi.cancelRegistration).mockResolvedValueOnce({
      id: 'reg-cancel-1',
      status: 'CANCELLED',
    });

    renderHistoryPage();

    const cancelBtn = await screen.findByRole('button', { name: 'Hủy đăng ký' });
    expect(cancelBtn).toBeEnabled();

    fireEvent.click(cancelBtn);
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Xác nhận hủy đăng ký');
    expect(dialog).toHaveTextContent('Hội thảo sắp diễn ra (>12h)');

    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận hủy' }));

    await waitFor(() =>
      expect(eventsApi.cancelRegistration).toHaveBeenCalledWith('evt-cancel-ok')
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByRole('status')).toHaveTextContent('Đã hủy đăng ký thành công.');
  });

  it('[QE-40] disables cancel button and shows 12h cutoff timestamp for upcoming REGISTERED (<12h)', async () => {
    const startMs = Date.now() + 6 * 3600_000;
    const cutoffText = formatDateTime(new Date(startMs - 12 * 3600_000));
    const soonItem: HistoryItem = {
      ...baseItem,
      eventId: 'evt-cutoff',
      title: 'Sự kiện sắp bắt đầu (<12h)',
      startAt: new Date(startMs).toISOString(),
      registrationStatus: 'REGISTERED',
      attendanceStatus: 'NOT_CHECKED_IN',
    };
    vi.mocked(eventsApi.fetchHistory).mockResolvedValue(pageOf([soonItem]));

    renderHistoryPage();

    expect(await screen.findByText('Sự kiện sắp bắt đầu (<12h)')).toBeInTheDocument();
    const cancelBtn = screen.getByRole('button', { name: 'Hủy đăng ký' });
    expect(cancelBtn).toBeDisabled();
    expect(screen.getByText(`Đã quá mốc hủy 12h (${cutoffText})`)).toBeInTheDocument();
  });

  it('[QE-40] keeps cancel enabled for WAITING_LIST within 12h cutoff and handles cancel confirmation', async () => {
    const waitlistItem: HistoryItem = {
      ...baseItem,
      eventId: 'evt-waitlist',
      title: 'Sự kiện đang chờ suất (<12h)',
      startAt: new Date(Date.now() + 2 * 3600_000).toISOString(),
      registrationStatus: 'WAITING_LIST',
      attendanceStatus: 'NOT_CHECKED_IN',
    };
    vi.mocked(eventsApi.fetchHistory).mockResolvedValue(pageOf([waitlistItem]));
    vi.mocked(eventsApi.cancelRegistration).mockResolvedValueOnce({
      id: 'reg-wait-1',
      status: 'CANCELLED',
    });

    renderHistoryPage();

    const cancelBtn = await screen.findByRole('button', { name: 'Hủy đăng ký' });
    expect(cancelBtn).toBeEnabled();

    fireEvent.click(cancelBtn);
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Xác nhận rời danh sách chờ');

    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận hủy' }));

    await waitFor(() =>
      expect(eventsApi.cancelRegistration).toHaveBeenCalledWith('evt-waitlist')
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByRole('status')).toHaveTextContent('Đã rời danh sách chờ thành công.');
  });

  it('[QE-40] shows ErrorBanner and marks row cutoff-blocked when BE rejects cancel with 409 CANCELLATION_CUTOFF_PASSED', async () => {
    const startMs = Date.now() + 24 * 3600_000;
    const cutoffText = formatDateTime(new Date(startMs - 12 * 3600_000));
    const item: HistoryItem = {
      ...baseItem,
      eventId: 'evt-server-cutoff',
      title: 'Sự kiện lệch giờ máy chủ',
      startAt: new Date(startMs).toISOString(),
      registrationStatus: 'REGISTERED',
      attendanceStatus: 'NOT_CHECKED_IN',
    };
    vi.mocked(eventsApi.fetchHistory).mockResolvedValue(pageOf([item]));
    vi.mocked(eventsApi.cancelRegistration).mockRejectedValueOnce(
      new ApiErrorException(409, { code: 'CANCELLATION_CUTOFF_PASSED', message: 'Raw' })
    );

    renderHistoryPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Hủy đăng ký' }));
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận hủy' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Đã quá mốc 12 giờ trước khi sự kiện bắt đầu nên bạn không thể hủy đăng ký.'
    );
    expect(screen.getByRole('button', { name: 'Hủy đăng ký' })).toBeDisabled();
    expect(screen.getByText(`Đã quá mốc hủy 12h (${cutoffText})`)).toBeInTheDocument();
  });

  it('[QE-40] allows REGISTERED with REJECTED attendance to show cancel button and cancel cleanly', async () => {
    const rejectedItem: HistoryItem = {
      ...baseItem,
      eventId: 'evt-rejected-cancel',
      title: 'Sự kiện minh chứng bị từ chối (>12h)',
      startAt: new Date(Date.now() + 24 * 3600_000).toISOString(),
      registrationStatus: 'REGISTERED',
      attendanceStatus: 'REJECTED',
      evidenceStatus: 'REJECTED',
      evidenceRejectionReason: 'Ảnh mờ',
    };
    vi.mocked(eventsApi.fetchHistory).mockResolvedValue(pageOf([rejectedItem]));
    vi.mocked(eventsApi.cancelRegistration).mockResolvedValueOnce({
      id: 'reg-rej-hist',
      status: 'CANCELLED',
    });

    const { queryClient } = renderHistoryPage();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    const cancelBtn = await screen.findByRole('button', { name: 'Hủy đăng ký' });
    expect(cancelBtn).toBeEnabled();

    fireEvent.click(cancelBtn);
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận hủy' }));

    await waitFor(() =>
      expect(eventsApi.cancelRegistration).toHaveBeenCalledWith('evt-rejected-cancel')
    );
    expect(await screen.findByRole('status')).toHaveTextContent('Đã hủy đăng ký thành công.');
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['my-attendance', 'evt-rejected-cancel'] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['my-registration', 'evt-rejected-cancel'] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['event', 'evt-rejected-cancel'] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['events'] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['history'] });
  });

  it('[QE-40] keeps cancel enabled for WAITING_LIST even after startAt and hides cancel for started REGISTERED', async () => {
    const waitlistPastStart: HistoryItem = {
      ...baseItem,
      eventId: 'evt-wl-past',
      title: 'Danh sách chờ đã quá giờ bắt đầu',
      startAt: new Date(Date.now() - 3600_000).toISOString(),
      registrationStatus: 'WAITING_LIST',
      attendanceStatus: 'NOT_CHECKED_IN',
    };
    const registeredPastStart: HistoryItem = {
      ...baseItem,
      eventId: 'evt-reg-past',
      title: 'Đã đăng ký đã quá giờ bắt đầu',
      startAt: new Date(Date.now() - 3600_000).toISOString(),
      registrationStatus: 'REGISTERED',
      attendanceStatus: 'NOT_CHECKED_IN',
    };
    vi.mocked(eventsApi.fetchHistory).mockResolvedValue(
      pageOf([waitlistPastStart, registeredPastStart])
    );

    renderHistoryPage();

    expect(await screen.findByText('Danh sách chờ đã quá giờ bắt đầu')).toBeInTheDocument();
    expect(screen.getByText('Đã đăng ký đã quá giờ bắt đầu')).toBeInTheDocument();
    // Only the WAITING_LIST row renders a cancel button; started REGISTERED row hides both button and cutoff badge
    const cancelButtons = screen.getAllByRole('button', { name: 'Hủy đăng ký' });
    expect(cancelButtons).toHaveLength(1);
    expect(cancelButtons[0]).toBeEnabled();
    expect(screen.queryByText(/Đã quá mốc hủy 12h/i)).not.toBeInTheDocument();
  });

  it.each([
    { status: 409, code: 'ALREADY_CHECKED_IN' },
    { status: 409, code: 'VERSION_CONFLICT' },
    { status: 404, code: 'NOT_FOUND' },
  ])(
    '[QE-40] triggers history and event/attendance cache refetch when BE returns $status $code',
    async ({ status, code }) => {
      const futureItem: HistoryItem = {
        ...baseItem,
        eventId: 'evt-refetch',
        title: 'Sự kiện đồng bộ lại dữ liệu',
        startAt: new Date(Date.now() + 24 * 3600_000).toISOString(),
        registrationStatus: 'REGISTERED',
        attendanceStatus: 'NOT_CHECKED_IN',
      };
      vi.mocked(eventsApi.fetchHistory).mockResolvedValue(pageOf([futureItem]));
      vi.mocked(eventsApi.cancelRegistration).mockRejectedValueOnce(
        new ApiErrorException(status, { code, message: 'Raw server error' })
      );

      const { queryClient } = renderHistoryPage();
      const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

      fireEvent.click(await screen.findByRole('button', { name: 'Hủy đăng ký' }));
      await screen.findByRole('dialog');
      fireEvent.click(screen.getByRole('button', { name: 'Xác nhận hủy' }));

      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(await screen.findByRole('alert')).toBeInTheDocument();
      await waitFor(() =>
        expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['history'] })
      );
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['my-registration', 'evt-refetch'] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['my-attendance', 'evt-refetch'] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['event', 'evt-refetch'] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['events'] });
      expect(vi.mocked(eventsApi.fetchHistory).mock.calls.length).toBeGreaterThanOrEqual(3);
    }
  );
  // ===================== QE-162: SV xem minh chứng của chính mình =====================
  // evidenceId lấy thẳng từ HistoryItem (BE PR #88), không gọi /attendance/me (review FE #37)

  it('[QE-162] shows "Xem minh chứng" only for rows that carry an evidenceId', async () => {
    vi.mocked(eventsApi.fetchHistory).mockResolvedValue(
      pageOf([
        { ...baseItem, eventId: 'with-ev', title: 'Có minh chứng', evidenceStatus: 'PENDING', evidenceId: 'ev-1', attendanceStatus: 'PENDING' },
        { ...baseItem, eventId: 'no-ev', title: 'Không minh chứng' },
      ])
    );

    renderHistoryPage();
    expect(await screen.findByText('Có minh chứng')).toBeInTheDocument();

    expect(screen.getAllByRole('button', { name: 'Xem minh chứng' })).toHaveLength(1);
  });

  it('[QE-162] opens an ACCEPTED evidence directly from HistoryItem.evidenceId without calling /attendance/me', async () => {
    globalThis.URL.createObjectURL = vi.fn(() => 'blob:mine');
    globalThis.URL.revokeObjectURL = vi.fn();
    vi.mocked(eventsApi.fetchHistory).mockResolvedValue(
      pageOf([
        {
          ...baseItem,
          eventId: 'evt-acc',
          title: 'Minh chứng đã duyệt',
          attendanceStatus: 'ACCEPTED',
          evidenceStatus: 'ACCEPTED',
          evidenceId: 'ev-accepted',
        },
      ])
    );
    vi.mocked(reviewApi.fetchEvidenceFileBlob).mockResolvedValue(new Blob(['x'], { type: 'image/jpeg' }));

    renderHistoryPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Xem minh chứng' }));

    expect(await screen.findByRole('dialog')).toHaveTextContent('Minh chứng của tôi');
    expect(screen.getByTestId('my-evidence-status')).toHaveTextContent('Đã được duyệt');
    expect(await screen.findByAltText('Ảnh minh chứng của tôi')).toHaveAttribute('src', 'blob:mine');
    expect(reviewApi.fetchEvidenceFileBlob).toHaveBeenCalledWith('ev-accepted', expect.any(AbortSignal));
    expect(eventsApi.fetchMyAttendance).not.toHaveBeenCalled();
  });

  it('[QE-162] shows the rejection reason and closes with Escape', async () => {
    globalThis.URL.createObjectURL = vi.fn(() => 'blob:rejected');
    globalThis.URL.revokeObjectURL = vi.fn();
    vi.mocked(eventsApi.fetchHistory).mockResolvedValue(
      pageOf([
        {
          ...baseItem,
          eventId: 'evt-rej',
          title: 'Sự kiện bị từ chối',
          registrationStatus: 'CANCELLED',
          attendanceStatus: 'REJECTED',
          evidenceStatus: 'REJECTED',
          evidenceId: 'ev-rej',
          evidenceRejectionReason: 'Ảnh mờ',
        },
      ])
    );
    vi.mocked(reviewApi.fetchEvidenceFileBlob).mockResolvedValue(new Blob(['x'], { type: 'image/png' }));

    renderHistoryPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Xem minh chứng' }));

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Lý do từ chối: Ảnh mờ');

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
