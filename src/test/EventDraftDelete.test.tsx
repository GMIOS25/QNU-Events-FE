import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { EventDetailPage } from '../features/events/EventDetailPage';
import { ToastProvider } from '../components/Toast';
import { ApiErrorException } from '../api/client';
import * as eventsApi from '../api/events';
import type { EventDetail } from '../features/events/types';

const session = vi.hoisted(() => ({ role: 'EVENT_OWNER' }));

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
    user: { id: 'user-1', roles: [session.role] },
    hasRole: (role: string) => role === session.role,
  }),
}));

const draftEvent: EventDetail = {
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
  ownerId: 'owner-1',
  audienceClassIds: ['cls-1'],
  version: 0,
};

const publishedEvent: EventDetail = {
  ...draftEvent,
  status: 'PUBLISHED',
  registeredCount: 12,
  remainingQuota: 38,
  registrationOpen: true,
  registrationClosedEarly: false,
  attendanceManualState: 'AUTO',
  hasRegistrations: true,
  publishedAt: '2026-12-10T00:00:00.000Z',
  version: 1,
};

const cancelledEvent: EventDetail = {
  ...publishedEvent,
  status: 'CANCELLED',
  registrationOpen: false,
  cancelReason: 'Phòng họp bị sự cố điện.',
  cancelledAt: '2026-12-18T00:00:00.000Z',
};

function Destination() {
  const location = useLocation();
  return <h2>Đã đến: {location.pathname}</h2>;
}

function renderDetailPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });

  const view = render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <MemoryRouter initialEntries={['/events/evt-1']}>
          <Routes>
            <Route path="/events" element={<Destination />} />
            <Route path="/events/:id/edit" element={<Destination />} />
            <Route path="/events/:id" element={<EventDetailPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>
  );
  return { ...view, queryClient };
}

const editLink = () => screen.queryByRole('link', { name: /Chỉnh sửa/ });
const deleteButton = () => screen.queryByRole('button', { name: 'Xóa sự kiện' });

describe('EventDetailPage edit entry [QE-102]', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    session.role = 'EVENT_OWNER';
    vi.mocked(eventsApi.fetchMyRegistration).mockResolvedValue({ id: '', status: 'NONE', registeredAt: '' });
  });

  it('offers to edit a published event, with or without registrations', async () => {
    for (const hasRegistrations of [true, false]) {
      vi.mocked(eventsApi.fetchEvent).mockResolvedValue({ ...publishedEvent, hasRegistrations });
      const view = renderDetailPage();

      expect(await screen.findByRole('heading', { name: publishedEvent.title })).toBeInTheDocument();
      expect(editLink()).toHaveAttribute('href', '/events/evt-1/edit');

      view.unmount();
    }
  });

  it('offers no way to edit a cancelled event', async () => {
    vi.mocked(eventsApi.fetchEvent).mockResolvedValue(cancelledEvent);
    renderDetailPage();

    expect(await screen.findByText('Sự kiện đã bị hủy')).toBeInTheDocument();
    expect(editLink()).not.toBeInTheDocument();
  });

  it('hides the edit entry from a student', async () => {
    session.role = 'STUDENT';
    vi.mocked(eventsApi.fetchEvent).mockResolvedValue(publishedEvent);
    renderDetailPage();

    expect(await screen.findByRole('heading', { name: publishedEvent.title })).toBeInTheDocument();
    expect(editLink()).not.toBeInTheDocument();
  });
});

describe('EventDetailPage delete draft [QE-102]', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    session.role = 'EVENT_OWNER';
    vi.mocked(eventsApi.fetchMyRegistration).mockResolvedValue({ id: '', status: 'NONE', registeredAt: '' });
  });

  it('offers to delete only a draft', async () => {
    vi.mocked(eventsApi.fetchEvent).mockResolvedValue(publishedEvent);
    const view = renderDetailPage();
    expect(await screen.findByRole('heading', { name: publishedEvent.title })).toBeInTheDocument();
    expect(deleteButton()).not.toBeInTheDocument();
    view.unmount();

    vi.mocked(eventsApi.fetchEvent).mockResolvedValue(cancelledEvent);
    const cancelled = renderDetailPage();
    expect(await screen.findByText('Sự kiện đã bị hủy')).toBeInTheDocument();
    expect(deleteButton()).not.toBeInTheDocument();
    cancelled.unmount();

    vi.mocked(eventsApi.fetchEvent).mockResolvedValue(draftEvent);
    renderDetailPage();
    expect(await screen.findByRole('button', { name: /Xem trước & Công bố/ })).toBeInTheDocument();
    expect(deleteButton()).toBeInTheDocument();
  });

  it('deletes the draft only after the owner confirms', async () => {
    vi.mocked(eventsApi.fetchEvent).mockResolvedValue(draftEvent);
    vi.mocked(eventsApi.deleteEvent).mockResolvedValue(undefined);
    const { queryClient } = renderDetailPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Xóa sự kiện' }));

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Xóa bản nháp sự kiện?');
    expect(dialog).toHaveTextContent(`Hành động này xóa vĩnh viễn sự kiện "${draftEvent.title}".`);
    expect(dialog).toHaveTextContent('Bạn không thể hoàn tác.');
    expect(eventsApi.deleteEvent).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Xóa sự kiện' }));

    expect(await screen.findByRole('heading', { name: 'Đã đến: /events' })).toBeInTheDocument();
    expect(await screen.findByText(`Đã xóa bản nháp "${draftEvent.title}".`)).toBeInTheDocument();
    expect(eventsApi.deleteEvent).toHaveBeenCalledTimes(1);
    expect(eventsApi.deleteEvent).toHaveBeenCalledWith('evt-1');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(queryClient.getQueryData(['event', 'evt-1'])).toBeUndefined();
  });

  it('keeps the draft when the owner dismisses the confirmation', async () => {
    vi.mocked(eventsApi.fetchEvent).mockResolvedValue(draftEvent);
    renderDetailPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Xóa sự kiện' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Không xóa' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(eventsApi.deleteEvent).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: draftEvent.title })).toBeInTheDocument();
    expect(screen.queryByText(/Đã xóa bản nháp/)).not.toBeInTheDocument();
  });

  it('shows the server message and reloads the event when the server refuses to delete', async () => {
    const serverMessage =
      'Chỉ có thể xóa sự kiện ở trạng thái bản nháp; sự kiện đã công bố phải hủy thay vì xóa.';
    vi.mocked(eventsApi.fetchEvent).mockResolvedValue(draftEvent);
    vi.mocked(eventsApi.deleteEvent).mockRejectedValue(
      new ApiErrorException(409, { code: 'VERSION_CONFLICT', message: serverMessage, details: { status: 'PUBLISHED' } })
    );
    renderDetailPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Xóa sự kiện' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Xóa sự kiện' }));

    expect((await screen.findByRole('alert')).textContent).toBe(serverMessage);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(eventsApi.fetchEvent).toHaveBeenCalledTimes(2));
  });

  it('keeps the page and shows a fallback message when the network drops', async () => {
    vi.mocked(eventsApi.fetchEvent).mockResolvedValue(draftEvent);
    vi.mocked(eventsApi.deleteEvent).mockRejectedValue(new TypeError('Failed to fetch'));
    renderDetailPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Xóa sự kiện' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Xóa sự kiện' }));

    expect((await screen.findByRole('alert')).textContent).toBe('Không thể xóa sự kiện.');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: draftEvent.title })).toBeInTheDocument();
    expect(deleteButton()).toBeEnabled();
    expect(eventsApi.fetchEvent).toHaveBeenCalledTimes(1);
  });

  it('returns to the list without a success message when the event is already gone', async () => {
    vi.mocked(eventsApi.fetchEvent).mockResolvedValue(draftEvent);
    vi.mocked(eventsApi.deleteEvent).mockRejectedValue(
      new ApiErrorException(404, { code: 'NOT_FOUND', message: 'Không tìm thấy sự kiện.' })
    );
    renderDetailPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Xóa sự kiện' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Xóa sự kiện' }));

    expect(await screen.findByRole('heading', { name: 'Đã đến: /events' })).toBeInTheDocument();
    expect(screen.queryByText(/Đã xóa bản nháp/)).not.toBeInTheDocument();
  });
});
