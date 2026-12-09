import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { EventDetailPage } from '../features/events/EventDetailPage';
import { ToastProvider } from '../components/Toast';
import { ApiErrorException } from '../api/client';
import * as eventsApi from '../api/events';
import type { EventDetail } from '../features/events/types';

const session = vi.hoisted(() => ({ role: 'EVENT_OWNER' }));

vi.mock('../api/events', () => ({
  fetchEvent: vi.fn(),
  previewEvent: vi.fn(),
  publishEvent: vi.fn(),
  updateEventState: vi.fn(),
  cancelEvent: vi.fn(),
  fetchMyRegistration: vi.fn(),
  fetchMyAttendance: vi.fn(),
}));

vi.mock('../features/auth/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'user-1', roles: [session.role] },
    hasRole: (role: string) => role === session.role,
  }),
}));

const publishedEvent: EventDetail = {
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
  registeredCount: 12,
  remainingQuota: 38,
  registrationOpen: true,
  attendanceOpen: false,
  attendanceManualState: 'AUTO',
  registrationClosedEarly: false,
  status: 'PUBLISHED',
  activityType: 'Hội thảo học thuật',
  activityPoints: 10,
  ownerId: 'owner-1',
  audienceClassIds: ['cls-1'],
  version: 1,
};

const cancelledEvent: EventDetail = {
  ...publishedEvent,
  status: 'CANCELLED',
  registrationOpen: false,
  cancelReason: 'Phòng họp bị sự cố điện.',
  cancelledAt: '2026-12-18T00:00:00.000Z',
};

function renderDetailPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <MemoryRouter initialEntries={['/events/evt-1']}>
          <Routes>
            <Route path="/events/:id" element={<EventDetailPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>
  );
}

describe('EventDetailPage event controls [QE-32]', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-12-18T00:00:00.000Z').getTime());
    session.role = 'EVENT_OWNER';
    vi.mocked(eventsApi.fetchEvent).mockResolvedValue(publishedEvent);
    vi.mocked(eventsApi.fetchMyRegistration).mockResolvedValue({ id: '', status: 'NONE', registeredAt: '' });
  });

  async function openCancellationDialog() {
    await screen.findByRole('heading', { name: 'Bảng điều khiển sự kiện' });
    fireEvent.change(screen.getByLabelText(/Lý do hủy/), { target: { value: 'Phòng họp bị sự cố điện.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Hủy sự kiện' }));
    return screen.findByRole('dialog');
  }

  it('shows the control panel to the owner of a published event', async () => {
    renderDetailPage();

    expect(await screen.findByRole('heading', { name: 'Bảng điều khiển sự kiện' })).toBeInTheDocument();
    expect(screen.getByText('Đang mở đăng ký')).toBeInTheDocument();
    expect(screen.getByText('Chưa đến giờ điểm danh')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Màn hình chiếu QR' })).toBeInTheDocument();
  });

  it('hides the control panel from a student', async () => {
    session.role = 'STUDENT';
    renderDetailPage();

    expect(await screen.findByRole('heading', { name: publishedEvent.title })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Bảng điều khiển sự kiện' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hủy sự kiện' })).not.toBeInTheDocument();
  });

  it('hides the control panel while the event is still a draft', async () => {
    vi.mocked(eventsApi.fetchEvent).mockResolvedValue({ ...publishedEvent, status: 'DRAFT', registrationOpen: false });
    renderDetailPage();

    expect(await screen.findByRole('button', { name: /Xem trước & Công bố/ })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Bảng điều khiển sự kiện' })).not.toBeInTheDocument();
  });

  it('shows why and when the event was cancelled instead of any control', async () => {
    vi.mocked(eventsApi.fetchEvent).mockResolvedValue(cancelledEvent);
    renderDetailPage();

    const notice = (await screen.findByText('Sự kiện đã bị hủy')).closest('div');
    expect(notice).toHaveTextContent('Lý do: Phòng họp bị sự cố điện.');
    expect(notice).toHaveTextContent('Thời gian hủy: 07:00:00 18/12/2026');
    expect(screen.getByText('Đã hủy')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Bảng điều khiển sự kiện' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Màn hình chiếu QR' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Chế độ quản lý/)).not.toBeInTheDocument();
  });

  it('tells a student that a cancelled event is not available', async () => {
    session.role = 'STUDENT';
    vi.mocked(eventsApi.fetchEvent).mockRejectedValue(
      new ApiErrorException(404, { code: 'NOT_FOUND', message: 'Không tìm thấy sự kiện.' })
    );
    renderDetailPage();

    expect(
      await screen.findByText('Không tìm thấy sự kiện hoặc bạn không có quyền xem sự kiện này.')
    ).toBeInTheDocument();
  });

  it('turns the page into the cancelled state after the owner confirms the cancellation', async () => {
    vi.mocked(eventsApi.cancelEvent).mockResolvedValue(cancelledEvent);
    renderDetailPage();
    const dialog = await openCancellationDialog();
    expect(dialog).toHaveTextContent('thông báo tới 12 sinh viên đã đăng ký');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy sự kiện' }));

    expect(await screen.findByText('Sự kiện đã bị hủy')).toBeInTheDocument();
    expect(eventsApi.cancelEvent).toHaveBeenCalledWith('evt-1', 'Phòng họp bị sự cố điện.');
    expect(screen.queryByRole('heading', { name: 'Bảng điều khiển sự kiện' })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('Đã hủy')).toBeInTheDocument());
  });

  it('moves the keyboard focus to the cancellation notice once the dialog closes', async () => {
    vi.mocked(eventsApi.cancelEvent).mockResolvedValue(cancelledEvent);
    renderDetailPage();
    const dialog = await openCancellationDialog();
    const confirmButton = within(dialog).getByRole('button', { name: 'Hủy sự kiện' });
    confirmButton.focus();
    fireEvent.click(confirmButton);

    const notice = await screen.findByRole('status');
    expect(notice).toHaveFocus();
    expect(notice).toHaveTextContent('Sự kiện đã bị hủy');
  });

  it('keeps the controls and the typed reason when the network drops while cancelling', async () => {
    const offline = new TypeError('Failed to fetch');
    vi.mocked(eventsApi.fetchEvent).mockResolvedValueOnce(publishedEvent).mockRejectedValue(offline);
    vi.mocked(eventsApi.cancelEvent).mockRejectedValue(offline);
    renderDetailPage();
    const dialog = await openCancellationDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy sự kiện' }));

    expect((await screen.findByRole('alert')).textContent).toContain('Không thể hủy sự kiện.');
    expect(screen.getByRole('heading', { name: 'Bảng điều khiển sự kiện' })).toBeInTheDocument();
    expect(screen.getByLabelText(/Lý do hủy/)).toHaveValue('Phòng họp bị sự cố điện.');
  });

  it('keeps the controls when the network drops while changing the event state', async () => {
    vi.mocked(eventsApi.fetchEvent)
      .mockResolvedValueOnce(publishedEvent)
      .mockRejectedValue(new TypeError('Failed to fetch'));
    vi.mocked(eventsApi.updateEventState).mockRejectedValue(new TypeError('Failed to fetch'));
    renderDetailPage();
    await screen.findByRole('heading', { name: 'Bảng điều khiển sự kiện' });

    fireEvent.click(screen.getByRole('button', { name: 'Đóng đăng ký' }));

    expect((await screen.findByRole('alert')).textContent).toContain('Không thể thay đổi trạng thái sự kiện.');
    expect(screen.getByRole('heading', { name: 'Bảng điều khiển sự kiện' })).toBeInTheDocument();
  });
});
