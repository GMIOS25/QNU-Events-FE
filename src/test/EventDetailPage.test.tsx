import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { EventDetailPage } from '../features/events/EventDetailPage';
import { ToastProvider } from '../components/Toast';
import * as eventsApi from '../api/events';
import type { EventDetail } from '../features/events/types';

vi.mock('../api/events', () => ({
  fetchEvent: vi.fn(),
  previewEvent: vi.fn(),
  publishEvent: vi.fn(),
  fetchMyRegistration: vi.fn().mockResolvedValue({ status: 'NONE' }),
  registerEvent: vi.fn(),
  cancelRegistration: vi.fn(),
  fetchMyAttendance: vi.fn().mockResolvedValue({
    status: 'NOT_CHECKED_IN',
    acceptedAt: null,
    attemptCount: 0,
    maxAttempts: 3,
    remainingAttempts: 3,
    canRetry: true,
  }),
}));

vi.mock('../features/auth/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'student-1', roles: ['STUDENT'], classId: 'k49-cntt1' },
    hasRole: (role: string) => role === 'STUDENT',
  }),
}));

function renderEventDetailPage(eventId = 'evt-123') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <MemoryRouter initialEntries={[`/events/${eventId}`]}>
          <Routes>
            <Route path="/events/:id" element={<EventDetailPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>
  );
}

describe('EventDetailPage component [QE-31]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const mockDetail: EventDetail = {
    id: 'evt-123',
    title: 'Hội thảo Khởi nghiệp Đổi mới Sáng tạo',
    description: 'Chi tiết về buổi hội thảo dành cho sinh viên.',
    location: 'Hội trường B',
    startAt: '2026-11-25T09:00:00Z',
    endAt: '2026-11-25T11:00:00Z',
    registrationDeadline: '2026-11-24T23:59:00Z',
    attendanceOpenAt: '2026-11-25T08:45:00Z',
    attendanceCloseAt: '2026-11-25T11:15:00Z',
    attendanceMethod: 'DYNAMIC_QR',
    qrRotationSeconds: 10,
    qrGraceSeconds: 3,
    quotaTotal: 120,
    registeredCount: 45,
    remainingQuota: 75,
    registrationOpen: true,
    attendanceOpen: false,
    myRegistrationStatus: null,
    status: 'PUBLISHED',
    activityType: 'Hội thảo học thuật',
    activityPoints: 10,
    ownerId: 'owner-1',
    audienceClassIds: ['k49-cntt1'],
    version: 1,
  };

  it('renders all key facts: time, location, deadline, attendance window, quota, and audience (AC2)', async () => {
    vi.mocked(eventsApi.fetchEvent).mockResolvedValueOnce(mockDetail);

    renderEventDetailPage();

    // Title and description
    expect(await screen.findByText('Hội thảo Khởi nghiệp Đổi mới Sáng tạo')).toBeInTheDocument();
    expect(screen.getByText('Chi tiết về buổi hội thảo dành cho sinh viên.')).toBeInTheDocument();

    // Key facts labels
    expect(screen.getByText('Thời gian diễn ra')).toBeInTheDocument();
    expect(screen.getByText('Địa điểm')).toBeInTheDocument();
    expect(screen.getByText('Hạn chót đăng ký')).toBeInTheDocument();
    expect(screen.getByText('Cửa sổ điểm danh QR')).toBeInTheDocument();
    expect(screen.getByText('Quy mô sự kiện')).toBeInTheDocument();
    expect(screen.getByText('Đối tượng tham gia')).toBeInTheDocument();

    // Values
    expect(screen.getByText('Hội trường B')).toBeInTheDocument();
    expect(screen.getByText('45/120 suất (còn 75 chỗ)')).toBeInTheDocument();
    expect(screen.getByText(/Dành cho các lớp được phân công/i)).toBeInTheDocument();
  });

  it('shows error banner when event is cancelled, not found or inaccessible (AC4)', async () => {
    vi.mocked(eventsApi.fetchEvent).mockRejectedValueOnce({
      apiError: { code: 'NOT_FOUND', message: 'Tài nguyên không tồn tại.' },
    });

    renderEventDetailPage('evt-cancelled');

    expect(
      await screen.findByText('Không tìm thấy sự kiện hoặc bạn không có quyền xem sự kiện này.')
    ).toBeInTheDocument();
  });

  it('renders audienceClasses code tags and eligible status when available (QE-37)', async () => {
    const detailWithAudienceClasses: EventDetail = {
      ...mockDetail,
      audienceClasses: [
        { id: 'c-1', code: 'K49CNTT1', name: 'Công nghệ thông tin K49 A' },
        { id: 'c-2', code: 'K49CNTT2', name: 'Công nghệ thông tin K49 B' },
      ],
      eligible: true,
    };
    vi.mocked(eventsApi.fetchEvent).mockResolvedValueOnce(detailWithAudienceClasses);

    renderEventDetailPage();

    expect(await screen.findByText('K49CNTT1')).toBeInTheDocument();
    expect(screen.getByText('K49CNTT2')).toBeInTheDocument();
    expect(screen.getByText(/Lớp bạn đủ điều kiện tham gia/i)).toBeInTheDocument();
  });

  it('keeps block elements out of the paragraphs in the fact tiles [QE-12]', async () => {
    vi.mocked(eventsApi.fetchEvent).mockResolvedValueOnce({
      ...mockDetail,
      audienceClasses: [{ id: 'c-1', code: 'K49CNTT1', name: 'Công nghệ thông tin K49 A' }],
      eligible: true,
    });

    const { container } = renderEventDetailPage();
    await screen.findByText('K49CNTT1');

    expect(container.querySelectorAll('p div, p p')).toHaveLength(0);
    expect(screen.getByText(/Lớp bạn đủ điều kiện tham gia/i)).toBeInTheDocument();
  });

  it('renders GPS attendance window label and GPS check-in slot for published GPS events [QE-55]', async () => {
    const gpsDetail: EventDetail = {
      ...mockDetail,
      attendanceMethod: 'GPS',
      gpsLat: 13.7589,
      gpsLng: 109.2183,
      allowedRadiusMeters: 60,
      attendanceOpen: true,
    };
    vi.mocked(eventsApi.fetchEvent).mockResolvedValueOnce(gpsDetail);

    renderEventDetailPage();

    expect(await screen.findByText('Cửa sổ điểm danh GPS')).toBeInTheDocument();
    expect(screen.getByTestId('gps-attendance-panel')).toBeInTheDocument();
  });

  it('renders the optional metadata and the quota pools of the event [QE-12]', async () => {
    vi.mocked(eventsApi.fetchEvent).mockResolvedValueOnce({
      ...mockDetail,
      bannerUrl: 'https://example.edu/banner.jpg',
      organizerUnit: 'Khoa Công nghệ thông tin',
      participationConditions: 'Sinh viên toàn trường. Mang thẻ sinh viên.',
      participationFee: 'Miễn phí',
      allowOfflineSync: false,
      evidenceDeadline: '2026-11-26T11:15:00Z',
      pools: [
        {
          id: 'pool-1',
          scopeType: 'LOP',
          scopeRef: 'K49CNTT1',
          capacity: 30,
          used: 12,
          priority: 1,
          allowOverflow: false,
          isMandatory: true,
          reservedUntil: '2026-11-24T16:00:00.000Z',
        },
        {
          id: 'pool-2',
          scopeType: 'ALL',
          scopeRef: 'ALL',
          capacity: 90,
          used: 20,
          priority: 2,
          allowOverflow: true,
          isMandatory: false,
        },
      ],
    });

    renderEventDetailPage();
    await screen.findByText(mockDetail.title);

    const banner = screen.getByRole('img', { name: 'Banner sự kiện' });
    expect(banner).toHaveAttribute('src', 'https://example.edu/banner.jpg');
    expect(banner).toHaveAttribute('referrerpolicy', 'no-referrer');
    expect(banner).toHaveAttribute('loading', 'lazy');
    expect(screen.getByText('Đơn vị tổ chức')).toBeInTheDocument();
    expect(screen.getByText('Khoa Công nghệ thông tin')).toBeInTheDocument();
    expect(screen.getByText('Phí tham gia')).toBeInTheDocument();
    expect(screen.getByText('Miễn phí')).toBeInTheDocument();
    expect(screen.getByText('Điều kiện tham gia')).toBeInTheDocument();
    expect(screen.getByText('Sinh viên toàn trường. Mang thẻ sinh viên.')).toBeInTheDocument();
    expect(screen.getByText('Hạn nộp minh chứng')).toBeInTheDocument();
    expect(screen.getByText('Điểm danh khi mất mạng')).toBeInTheDocument();
    expect(screen.getByText('Không được phép')).toBeInTheDocument();

    const rows = within(screen.getByRole('table', { name: 'Các pool giữ chỗ' })).getAllByRole('row');
    expect(rows).toHaveLength(3);
    expect(rows[1]).toHaveTextContent('Lớp K49CNTT1');
    expect(rows[1]).toHaveTextContent('12/30');
    expect(rows[1]).toHaveTextContent('Pool bắt buộc');
    expect(rows[1]).toHaveTextContent('Giữ chỗ tới');
    expect(rows[2]).toHaveTextContent('Toàn trường');
    expect(rows[2]).toHaveTextContent('20/90');
    expect(rows[2]).toHaveTextContent('Được mượn chỗ');
    expect(rows[2]).not.toHaveTextContent('Pool bắt buộc');
  });

  it('hides the banner image when it cannot be loaded', async () => {
    vi.mocked(eventsApi.fetchEvent).mockResolvedValueOnce({
      ...mockDetail,
      bannerUrl: 'https://example.edu/banner.jpg',
    });

    renderEventDetailPage();
    const banner = await screen.findByRole('img', { name: 'Banner sự kiện' });

    fireEvent.error(banner);

    await waitFor(() =>
      expect(screen.queryByRole('img', { name: 'Banner sự kiện' })).not.toBeInTheDocument()
    );
  });

  it('renders no metadata or pool section while the event has none', async () => {
    vi.mocked(eventsApi.fetchEvent).mockResolvedValueOnce(mockDetail);

    renderEventDetailPage();
    await screen.findByText(mockDetail.title);

    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.queryByText('Đơn vị tổ chức')).not.toBeInTheDocument();
    expect(screen.queryByText('Điều kiện tham gia')).not.toBeInTheDocument();
    expect(screen.queryByText('Hạn nộp minh chứng')).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByText('Điểm danh khi mất mạng')).toBeInTheDocument();
    expect(screen.getByText('Được phép')).toBeInTheDocument();
  });

  it('renders evidence attendance window label for EVIDENCE events [P1-3]', async () => {
    vi.mocked(eventsApi.fetchEvent).mockResolvedValueOnce({
      ...mockDetail,
      attendanceMethod: 'EVIDENCE',
    });

    renderEventDetailPage();

    expect(await screen.findByText('Cửa sổ điểm danh minh chứng')).toBeInTheDocument();
    expect(screen.queryByText('Cửa sổ điểm danh QR')).not.toBeInTheDocument();
  });
});

