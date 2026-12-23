import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { EventDetailPage } from '../features/events/EventDetailPage';
import { perspectiveStorageKey } from '../features/events/perspective';
import { ToastProvider } from '../components/Toast';
import { ApiErrorException } from '../api/client';
import * as eventsApi from '../api/events';
import type { EventDetail } from '../features/events/types';

const session = vi.hoisted(() => ({ roles: ['EVENT_OWNER', 'STUDENT'] as string[] }));

vi.mock('../api/events', () => ({
  fetchEvent: vi.fn(),
  deleteEvent: vi.fn(),
  previewEvent: vi.fn(),
  publishEvent: vi.fn(),
  updateEventState: vi.fn(),
  cancelEvent: vi.fn(),
  fetchMyRegistration: vi.fn(),
  fetchMyAttendance: vi.fn(),
}));

vi.mock('../features/auth/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'user-1', roles: session.roles, classId: 'cls-1' },
    hasRole: (role: string) => session.roles.includes(role),
  }),
}));

const draft: EventDetail = {
  id: 'evt-1',
  title: 'Hội thảo Khởi nghiệp',
  location: 'Hội trường B',
  startAt: '2026-12-20T07:00:00.000Z',
  endAt: '2026-12-20T09:00:00.000Z',
  registrationDeadline: '2026-12-19T16:59:00.000Z',
  attendanceOpenAt: '2026-12-20T06:45:00.000Z',
  attendanceCloseAt: '2026-12-20T09:15:00.000Z',
  attendanceMethod: 'DYNAMIC_QR',
  qrRotationSeconds: 10,
  qrGraceSeconds: 3,
  quotaTotal: 50,
  registeredCount: 0,
  remainingQuota: 50,
  registrationOpen: false,
  attendanceOpen: false,
  status: 'DRAFT',
  activityType: 'Hội thảo học thuật',
  activityPoints: 10,
  ownerId: 'user-1',
  audienceClassIds: ['cls-1'],
  audienceClasses: [{ id: 'cls-1', code: 'K49CNTT1', name: 'Công nghệ thông tin K49 A' }],
  version: 0,
};

// Server trả cho góc nhìn sinh viên: không có cờ dành cho chủ sự kiện, có kết quả đủ điều kiện của lớp mình.
const publishedForOwner: EventDetail = {
  ...draft,
  status: 'PUBLISHED',
  registeredCount: 12,
  remainingQuota: 38,
  registrationOpen: true,
  registrationClosedEarly: false,
  attendanceManualState: 'AUTO',
  hasRegistrations: true,
  version: 1,
};

const publishedForStudent: EventDetail = {
  ...publishedForOwner,
  hasRegistrations: undefined,
  myRegistrationStatus: null,
  eligible: true,
};

function renderDetailPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });

  const view = render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <MemoryRouter initialEntries={['/events/evt-1']}>
          <Routes>
            <Route path="/events" element={<p>Danh sách sự kiện</p>} />
            <Route path="/events/:id" element={<EventDetailPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>
  );
  return { ...view, queryClient };
}

const fetchEventCalls = () => vi.mocked(eventsApi.fetchEvent).mock.calls;

describe('EventDetailPage perspective switch [QE-102]', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    sessionStorage.clear();
    session.roles = ['EVENT_OWNER', 'STUDENT'];
    vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-12-18T00:00:00.000Z').getTime());
    vi.mocked(eventsApi.fetchMyRegistration).mockResolvedValue({ id: '', status: 'NONE', registeredAt: '' });
    vi.mocked(eventsApi.fetchMyAttendance).mockResolvedValue({
      status: 'NOT_CHECKED_IN',
      acceptedAt: null,
      attemptCount: 0,
      maxAttempts: 3,
      remainingAttempts: 3,
      canRetry: true,
    });
    vi.mocked(eventsApi.fetchEvent).mockImplementation(async (_id, as) =>
      as === 'STUDENT' ? publishedForStudent : publishedForOwner
    );
  });

  it('opens the owner view for an account that has both roles', async () => {
    renderDetailPage();

    expect(await screen.findByRole('heading', { name: 'Bảng điều khiển sự kiện' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Chỉnh sửa/ })).toHaveAttribute('href', '/events/evt-1/edit');
    expect(screen.getByRole('group', { name: 'Góc nhìn' })).toBeInTheDocument();
    expect(fetchEventCalls()).toEqual([['evt-1', 'OWNER']]);
  });

  it('shows the student view without the owner controls until the owner switches back', async () => {
    renderDetailPage();
    await screen.findByRole('heading', { name: 'Bảng điều khiển sự kiện' });

    fireEvent.click(screen.getByRole('button', { name: 'Sinh viên' }));

    expect(await screen.findByText('✓ Lớp bạn đủ điều kiện tham gia')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Bảng điều khiển sự kiện' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Chỉnh sửa/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Màn hình chiếu QR' })).not.toBeInTheDocument();
    expect(fetchEventCalls()).toEqual([
      ['evt-1', 'OWNER'],
      ['evt-1', 'STUDENT'],
    ]);

    fireEvent.click(screen.getByRole('button', { name: 'Chủ sự kiện' }));

    expect(await screen.findByRole('heading', { name: 'Bảng điều khiển sự kiện' })).toBeInTheDocument();
    expect(fetchEventCalls()).toEqual([
      ['evt-1', 'OWNER'],
      ['evt-1', 'STUDENT'],
      ['evt-1', 'OWNER'],
    ]);
  });

  it('explains why a draft is missing in the student view and lets the owner switch back', async () => {
    vi.mocked(eventsApi.fetchEvent).mockImplementation(async (_id, as) => {
      if (as === 'STUDENT') {
        throw new ApiErrorException(404, { code: 'NOT_FOUND', message: 'Không tìm thấy sự kiện.' });
      }
      return draft;
    });
    renderDetailPage();
    await screen.findByRole('button', { name: /Xem trước & Công bố/ });

    fireEvent.click(screen.getByRole('button', { name: 'Sinh viên' }));

    expect(
      await screen.findByText('Không tìm thấy sự kiện hoặc bạn không có quyền xem sự kiện này.')
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Góc nhìn sinh viên chỉ thấy sự kiện đã công bố dành cho lớp của bạn/)
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Chủ sự kiện' }));

    expect(await screen.findByRole('heading', { name: draft.title })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Xem trước & Công bố/ })).toBeInTheDocument();
  });

  it('does not blame the student view when an event is missing to an account with a single role', async () => {
    session.roles = ['STUDENT'];
    vi.mocked(eventsApi.fetchEvent).mockRejectedValue(
      new ApiErrorException(404, { code: 'NOT_FOUND', message: 'Không tìm thấy sự kiện.' })
    );
    renderDetailPage();

    expect(
      await screen.findByText('Không tìm thấy sự kiện hoặc bạn không có quyền xem sự kiện này.')
    ).toBeInTheDocument();
    expect(screen.queryByText(/Góc nhìn sinh viên chỉ thấy/)).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Góc nhìn' })).not.toBeInTheDocument();
  });

  it('applies a control action to the view that is on screen', async () => {
    const closedEarly = { ...publishedForOwner, registrationClosedEarly: true, registrationOpen: false };
    vi.mocked(eventsApi.updateEventState).mockResolvedValue(closedEarly);
    renderDetailPage();
    await screen.findByRole('heading', { name: 'Bảng điều khiển sự kiện' });

    fireEvent.click(screen.getByRole('button', { name: 'Đóng đăng ký' }));

    expect(await screen.findByText('Đã đóng đăng ký')).toBeInTheDocument();
    expect(eventsApi.updateEventState).toHaveBeenCalledWith('evt-1', 'CLOSE_REG');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    // Dữ liệu server trả đã là mới nhất nên thay vào cache, không tải lại.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Mở đăng ký' })).toBeEnabled());
    expect(fetchEventCalls()).toEqual([['evt-1', 'OWNER']]);
  });

  it('keeps the owner view in the cache entry that the edit form and the QR page read', async () => {
    const closedEarly = { ...publishedForOwner, registrationClosedEarly: true, registrationOpen: false };
    vi.mocked(eventsApi.updateEventState).mockResolvedValue(closedEarly);
    const { queryClient } = renderDetailPage();
    await screen.findByRole('heading', { name: 'Bảng điều khiển sự kiện' });

    fireEvent.click(screen.getByRole('button', { name: 'Đóng đăng ký' }));

    await screen.findByText('Đã đóng đăng ký');
    // Trang sửa và trang QR đọc mục không gắn góc nhìn; chúng phải thấy ngay trạng thái vừa đổi.
    expect(queryClient.getQueryData(['event', 'evt-1'])).toMatchObject({ registrationClosedEarly: true });
    expect(queryClient.getQueryData(['event', 'evt-1', 'OWNER'])).toBeUndefined();
  });

  it('keeps keyboard focus on the switch while the other view is loading', async () => {
    let resolveStudentView!: (event: EventDetail) => void;
    vi.mocked(eventsApi.fetchEvent).mockImplementation(async (_id, as) => {
      if (as === 'STUDENT') {
        return new Promise<EventDetail>((resolve) => {
          resolveStudentView = resolve;
        });
      }
      return publishedForOwner;
    });
    renderDetailPage();
    const studentButton = await screen.findByRole('button', { name: 'Sinh viên' });
    studentButton.focus();

    fireEvent.click(studentButton);

    await waitFor(() => expect(fetchEventCalls()).toHaveLength(2));
    expect(screen.getByText('Đang tải thông tin sự kiện...')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Chỉnh sửa/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sinh viên' })).toHaveFocus();

    resolveStudentView(publishedForStudent);

    expect(await screen.findByText('✓ Lớp bạn đủ điều kiện tham gia')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sinh viên' })).toHaveFocus();
  });

  it('reloads the view that is on screen when the server rejects an action', async () => {
    vi.mocked(eventsApi.updateEventState).mockRejectedValue(
      new ApiErrorException(409, { code: 'REGISTRATION_CLOSED', message: 'Đã quá hạn đăng ký gốc nên không thể mở lại đăng ký.' })
    );
    vi.mocked(eventsApi.fetchEvent).mockResolvedValue({
      ...publishedForOwner,
      registrationClosedEarly: true,
      registrationOpen: false,
    });
    renderDetailPage();
    await screen.findByRole('button', { name: 'Mở đăng ký' });

    fireEvent.click(screen.getByRole('button', { name: 'Mở đăng ký' }));

    expect((await screen.findByRole('alert')).textContent).toContain('Đã quá hạn đăng ký gốc');
    // Chỉ tải lại đúng góc nhìn đang mở.
    await waitFor(() => expect(fetchEventCalls()).toEqual([['evt-1', 'OWNER'], ['evt-1', 'OWNER']]));
  });

  it('offers registration and attendance only in the student view', async () => {
    const gps = { attendanceMethod: 'GPS' as const, attendanceOpen: true, gpsLat: 13.7589, gpsLng: 109.2183, allowedRadiusMeters: 60 };
    vi.mocked(eventsApi.fetchEvent).mockImplementation(async (_id, as) =>
      as === 'STUDENT' ? { ...publishedForStudent, ...gps, gpsLat: null, gpsLng: null } : { ...publishedForOwner, ...gps }
    );
    renderDetailPage();
    await screen.findByRole('heading', { name: 'Bảng điều khiển sự kiện' });

    expect(screen.getByText(/Chế độ quản lý: Sinh viên thuộc lớp được mời/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Đăng ký giữ chỗ/i })).not.toBeInTheDocument();
    expect(screen.queryByTestId('gps-attendance-panel')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Sinh viên' }));

    expect(await screen.findByTestId('gps-attendance-panel')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /Đăng ký giữ chỗ/i })).toBeInTheDocument();
  });

  it('gives an account with a single role no switch and leaves its request as before', async () => {
    session.roles = ['EVENT_OWNER'];
    sessionStorage.setItem(perspectiveStorageKey('user-1'), 'STUDENT');
    vi.mocked(eventsApi.fetchEvent).mockResolvedValue(publishedForOwner);
    renderDetailPage();

    expect(await screen.findByRole('heading', { name: 'Bảng điều khiển sự kiện' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Góc nhìn' })).not.toBeInTheDocument();
    expect(fetchEventCalls()).toEqual([['evt-1', undefined]]);
  });

  it('keeps the cancel dialog usable in the owner view', async () => {
    renderDetailPage();
    const panel = await screen.findByRole('region', { name: 'Bảng điều khiển sự kiện' });
    fireEvent.change(within(panel).getByLabelText(/Lý do hủy/), { target: { value: 'Phòng họp bị sự cố điện.' } });

    fireEvent.click(within(panel).getByRole('button', { name: 'Hủy sự kiện' }));

    expect(await screen.findByRole('dialog')).toHaveTextContent('thông báo tới 12 sinh viên đã đăng ký');
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Không hủy' })).toBeEnabled();
  });
});
