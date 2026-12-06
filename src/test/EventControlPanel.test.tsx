import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { EventCancelNotice, EventControlPanel } from '../features/events/EventControlPanel';
import { ApiErrorException } from '../api/client';
import * as eventsApi from '../api/events';
import type { EventDetail } from '../features/events/types';

vi.mock('../api/events', () => ({
  updateEventState: vi.fn(),
  cancelEvent: vi.fn(),
}));

// Trước hạn đăng ký và trước khung điểm danh của sự kiện mẫu.
const NOW = new Date('2026-12-18T00:00:00.000Z').getTime();
const WITHIN_ATTENDANCE = new Date('2026-12-20T08:00:00.000Z').getTime();
const REASON_MESSAGE = 'Lý do hủy sự kiện phải từ 10 đến 500 ký tự.';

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

// Giả lập trang chi tiết: panel nhận dữ liệu từ cache, như khi trang đọc useQuery(['event', id]).
const refetchDetail = vi.fn(async (event: EventDetail) => event);

function Host({ initial }: { initial: EventDetail }) {
  const { data } = useQuery({
    queryKey: ['event', initial.id],
    queryFn: () => refetchDetail(initial),
    initialData: initial,
    staleTime: Infinity,
  });
  return <EventControlPanel eventId={initial.id} event={data} />;
}

function renderPanel(initial: EventDetail = publishedEvent) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <Host initial={initial} />
    </QueryClientProvider>
  );
  return { ...view, queryClient };
}

function cancelButton() {
  return screen.getByRole('button', { name: 'Hủy sự kiện' });
}

function reasonInput() {
  return screen.getByLabelText(/Lý do hủy/);
}

describe('EventControlPanel [QE-32]', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    refetchDetail.mockImplementation(async (event) => event);
    vi.spyOn(Date, 'now').mockReturnValue(NOW);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows the state of both gates and offers no attendance action before the window', () => {
    renderPanel();

    expect(screen.getByRole('heading', { name: 'Bảng điều khiển sự kiện' })).toBeInTheDocument();
    expect(screen.getByText('Đang mở đăng ký')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Đóng đăng ký' })).toBeInTheDocument();
    expect(screen.getByText('Chưa đến giờ điểm danh')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /điểm danh/ })).not.toBeInTheDocument();
  });

  it('offers to close attendance only once the window has opened', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      renderPanel();

      expect(screen.getByText('Chưa đến giờ điểm danh')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /điểm danh/ })).not.toBeInTheDocument();

      vi.mocked(Date.now).mockReturnValue(new Date('2026-12-20T07:00:00.000Z').getTime());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000);
      });

      expect(screen.getByText('Đang điểm danh')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Đóng điểm danh' })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('closes attendance inside the window with the action the server accepts', async () => {
    vi.mocked(Date.now).mockReturnValue(WITHIN_ATTENDANCE);
    vi.mocked(eventsApi.updateEventState).mockResolvedValue({
      ...publishedEvent,
      attendanceManualState: 'CLOSED',
      attendanceOpen: false,
    });
    renderPanel();

    fireEvent.click(screen.getByRole('button', { name: 'Đóng điểm danh' }));

    expect(await screen.findByText('Đã đóng điểm danh')).toBeInTheDocument();
    expect(eventsApi.updateEventState).toHaveBeenCalledWith('evt-1', 'CLOSE_ATT');
    expect(screen.getByRole('button', { name: 'Mở lại điểm danh' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('sends the state action and switches to the state the server returns without any error', async () => {
    vi.mocked(eventsApi.updateEventState).mockResolvedValue({ ...publishedEvent, registrationClosedEarly: true, registrationOpen: false });
    renderPanel();

    fireEvent.click(screen.getByRole('button', { name: 'Đóng đăng ký' }));

    expect(await screen.findByText('Đã đóng đăng ký')).toBeInTheDocument();
    expect(eventsApi.updateEventState).toHaveBeenCalledWith('evt-1', 'CLOSE_REG');
    expect(screen.getByRole('button', { name: 'Mở đăng ký' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('reopens manually closed attendance with the automatic mode', async () => {
    const withinAttendance = new Date('2026-12-20T08:00:00.000Z').getTime();
    vi.mocked(Date.now).mockReturnValue(withinAttendance);
    vi.mocked(eventsApi.updateEventState).mockResolvedValue({ ...publishedEvent, attendanceManualState: 'AUTO', attendanceOpen: true });
    renderPanel({ ...publishedEvent, attendanceManualState: 'CLOSED' });

    fireEvent.click(screen.getByRole('button', { name: 'Mở lại điểm danh' }));

    expect(await screen.findByText('Đang điểm danh')).toBeInTheDocument();
    expect(eventsApi.updateEventState).toHaveBeenCalledWith('evt-1', 'AUTO_ATT');
    expect(refetchDetail).not.toHaveBeenCalled();
  });

  it('reopens registration that was closed early before the deadline', async () => {
    vi.mocked(eventsApi.updateEventState).mockResolvedValue(publishedEvent);
    renderPanel({ ...publishedEvent, registrationClosedEarly: true, registrationOpen: false });

    fireEvent.click(screen.getByRole('button', { name: 'Mở đăng ký' }));

    expect(await screen.findByText('Đang mở đăng ký')).toBeInTheDocument();
    expect(eventsApi.updateEventState).toHaveBeenCalledWith('evt-1', 'OPEN_REG');
    expect(screen.getByRole('button', { name: 'Đóng đăng ký' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('keeps showing the current state without any error when a repeated action changes nothing', async () => {
    const closedEarly = { ...publishedEvent, registrationClosedEarly: true, registrationOpen: false };
    vi.mocked(eventsApi.updateEventState).mockResolvedValue(closedEarly);
    renderPanel(closedEarly);

    fireEvent.click(screen.getByRole('button', { name: 'Mở đăng ký' }));

    await waitFor(() => expect(eventsApi.updateEventState).toHaveBeenCalledTimes(1));
    expect(eventsApi.updateEventState).toHaveBeenCalledWith('evt-1', 'OPEN_REG');
    expect(screen.getByText('Đã đóng đăng ký')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mở đăng ký' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(refetchDetail).not.toHaveBeenCalled();
  });

  it('says the event is full instead of open while seats run out', () => {
    renderPanel({ ...publishedEvent, remainingQuota: 0 });

    expect(screen.getByText('Đã hết suất đăng ký')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Đóng đăng ký' })).toBeInTheDocument();
  });

  it('keeps the state returned by the action when an older reload finishes afterwards', async () => {
    let resolveReload!: (event: EventDetail) => void;
    refetchDetail.mockImplementation(
      () =>
        new Promise<EventDetail>((resolve) => {
          resolveReload = resolve;
        })
    );
    const closedEarly = { ...publishedEvent, registrationClosedEarly: true, registrationOpen: false };
    vi.mocked(eventsApi.updateEventState).mockResolvedValue(closedEarly);
    const { queryClient } = renderPanel();
    void queryClient.refetchQueries({ queryKey: ['event', 'evt-1'] });
    await waitFor(() => expect(refetchDetail).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: 'Đóng đăng ký' }));
    await screen.findByText('Đã đóng đăng ký');

    resolveReload(publishedEvent);
    await waitFor(() => expect(queryClient.getQueryState(['event', 'evt-1'])?.fetchStatus).toBe('idle'));

    expect(screen.getByText('Đã đóng đăng ký')).toBeInTheDocument();
    expect(queryClient.getQueryData(['event', 'evt-1'])).toMatchObject({ registrationClosedEarly: true });
  });

  it('shows the server message when an action is rejected and asks for fresh event data', async () => {
    const serverMessage = 'Đã quá hạn đăng ký gốc nên không thể mở lại đăng ký.';
    vi.mocked(eventsApi.updateEventState).mockRejectedValue(
      new ApiErrorException(409, { code: 'REGISTRATION_CLOSED', message: serverMessage })
    );
    renderPanel({ ...publishedEvent, registrationClosedEarly: true, registrationOpen: false });

    fireEvent.click(screen.getByRole('button', { name: 'Mở đăng ký' }));

    expect((await screen.findByRole('alert')).textContent).toContain(serverMessage);
    await waitFor(() => expect(refetchDetail).toHaveBeenCalledTimes(1));
  });

  // Hạn đăng ký trùng giờ đóng điểm danh để tại thời điểm trong khung cả hai cổng đều còn thao tác được.
  const bothGatesOpen = { ...publishedEvent, registrationDeadline: '2026-12-20T09:15:00.000Z' };

  it('keeps the controls locked while a request is in flight', async () => {
    vi.mocked(Date.now).mockReturnValue(WITHIN_ATTENDANCE);
    let resolveAction!: (detail: EventDetail) => void;
    vi.mocked(eventsApi.updateEventState).mockReturnValue(
      new Promise<EventDetail>((resolve) => {
        resolveAction = resolve;
      })
    );
    renderPanel(bothGatesOpen);

    fireEvent.click(screen.getByRole('button', { name: 'Đóng đăng ký' }));

    await waitFor(() => expect(screen.getByRole('button', { name: 'Đóng điểm danh' })).toBeDisabled());
    expect(cancelButton()).toBeDisabled();

    resolveAction(bothGatesOpen);

    await waitFor(() => expect(screen.getByRole('button', { name: 'Đóng điểm danh' })).toBeEnabled());
  });

  it('spins only on the button that sent the request', async () => {
    vi.mocked(Date.now).mockReturnValue(WITHIN_ATTENDANCE);
    let resolveAction!: (detail: EventDetail) => void;
    vi.mocked(eventsApi.updateEventState).mockReturnValue(
      new Promise<EventDetail>((resolve) => {
        resolveAction = resolve;
      })
    );
    renderPanel(bothGatesOpen);

    fireEvent.click(screen.getByRole('button', { name: 'Đóng đăng ký' }));

    await waitFor(() => expect(screen.getByRole('button', { name: 'Đóng đăng ký' }).querySelector('.animate-spin')).not.toBeNull());
    expect(screen.getByRole('button', { name: 'Đóng điểm danh' }).querySelector('.animate-spin')).toBeNull();
    expect(cancelButton().querySelector('.animate-spin')).toBeNull();

    resolveAction(bothGatesOpen);

    await waitFor(() => expect(screen.getByRole('button', { name: 'Đóng điểm danh' })).toBeEnabled());
  });

  it('shows the fallback message and keeps the event data when a state request fails without a server response', async () => {
    vi.mocked(eventsApi.updateEventState).mockRejectedValue(new TypeError('Failed to fetch'));
    renderPanel();

    fireEvent.click(screen.getByRole('button', { name: 'Đóng đăng ký' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Không thể thay đổi trạng thái sự kiện.');
    expect(alert).not.toHaveTextContent('Failed to fetch');
    expect(screen.getByText('Đang mở đăng ký')).toBeInTheDocument();
    expect(refetchDetail).not.toHaveBeenCalled();
  });

  it('counts the characters of the cancel reason after trimming', () => {
    renderPanel();

    fireEvent.change(reasonInput(), { target: { value: '  Phòng họp bị sự cố điện.  ' } });

    expect(screen.getByText('24/500')).toBeInTheDocument();
  });

  it('refuses to cancel with a reason shorter than 10 characters and sends nothing', async () => {
    renderPanel();

    fireEvent.change(reasonInput(), { target: { value: 'Sự cố' } });
    fireEvent.click(cancelButton());

    expect(await screen.findByText(REASON_MESSAGE)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(eventsApi.cancelEvent).not.toHaveBeenCalled();
  });

  it('asks for confirmation naming the registered students before cancelling', async () => {
    vi.mocked(eventsApi.cancelEvent).mockResolvedValue({
      ...publishedEvent,
      status: 'CANCELLED',
      cancelReason: 'Phòng họp bị sự cố điện.',
      cancelledAt: '2026-12-18T00:00:00.000Z',
    });
    renderPanel();

    fireEvent.change(reasonInput(), { target: { value: '  Phòng họp bị sự cố điện.  ' } });
    fireEvent.click(cancelButton());

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Hành động này sẽ hủy sự kiện và thông báo tới 12 sinh viên đã đăng ký.');
    expect(eventsApi.cancelEvent).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy sự kiện' }));

    await waitFor(() => expect(eventsApi.cancelEvent).toHaveBeenCalledWith('evt-1', 'Phòng họp bị sự cố điện.'));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('keeps the event when the owner dismisses the confirmation', async () => {
    renderPanel();

    fireEvent.change(reasonInput(), { target: { value: 'Phòng họp bị sự cố điện.' } });
    fireEvent.click(cancelButton());
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Không hủy' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(eventsApi.cancelEvent).not.toHaveBeenCalled();
  });

  it('shows a rejected cancel reason under the reason field', async () => {
    vi.mocked(eventsApi.cancelEvent).mockRejectedValue(
      new ApiErrorException(400, { code: 'VALIDATION_FAILED', message: 'Thông tin không hợp lệ.', details: { fields: { reason: REASON_MESSAGE } } })
    );
    renderPanel();

    fireEvent.change(reasonInput(), { target: { value: 'Phòng họp bị sự cố điện.' } });
    fireEvent.click(cancelButton());
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Hủy sự kiện' }));

    expect(await screen.findByText(REASON_MESSAGE)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(reasonInput()).toHaveAttribute('aria-invalid', 'true');
  });

  it('shows the fallback message when a request fails without a server response', async () => {
    vi.mocked(eventsApi.cancelEvent).mockRejectedValue(new TypeError('Failed to fetch'));
    renderPanel();

    fireEvent.change(reasonInput(), { target: { value: 'Phòng họp bị sự cố điện.' } });
    fireEvent.click(cancelButton());
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Hủy sự kiện' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Không thể hủy sự kiện.');
    expect(alert).not.toHaveTextContent('Failed to fetch');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(refetchDetail).not.toHaveBeenCalled();
  });

  it('shows the server message and closes the dialog when the event can no longer be cancelled', async () => {
    const serverMessage = 'Sự kiện không ở trạng thái đã công bố.';
    vi.mocked(eventsApi.cancelEvent).mockRejectedValue(
      new ApiErrorException(409, { code: 'EVENT_NOT_PUBLISHED', message: serverMessage })
    );
    renderPanel();

    fireEvent.change(reasonInput(), { target: { value: 'Phòng họp bị sự cố điện.' } });
    fireEvent.click(cancelButton());
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Hủy sự kiện' }));

    expect((await screen.findByRole('alert')).textContent).toContain(serverMessage);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('EventCancelNotice [QE-32]', () => {
  it('shows that the event was cancelled with the reason and the time', () => {
    render(
      <EventCancelNotice
        event={{ ...publishedEvent, status: 'CANCELLED', cancelReason: 'Phòng họp bị sự cố điện.', cancelledAt: '2026-12-18T00:00:00.000Z' }}
      />
    );

    const notice = screen.getByText('Sự kiện đã bị hủy').closest('div');
    expect(notice).toHaveTextContent('Lý do: Phòng họp bị sự cố điện.');
    expect(notice).toHaveTextContent('07:00:00 18/12/2026');
  });

  it('still announces the cancellation when the server sends no reason or time', () => {
    render(<EventCancelNotice event={{ ...publishedEvent, status: 'CANCELLED', cancelReason: null, cancelledAt: null }} />);

    expect(screen.getByText('Sự kiện đã bị hủy')).toBeInTheDocument();
    expect(screen.queryByText(/Thời gian hủy/)).not.toBeInTheDocument();
  });
});
