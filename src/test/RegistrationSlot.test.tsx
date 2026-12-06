import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from '../features/auth/AuthContext';
import { RegistrationSlot } from '../features/registration';
import { ApiErrorException } from '../api/client';
import * as eventsApi from '../api/events';
import { formatDateTime } from '../lib/time';
import type { EventDetail } from '../features/events/types';

const mockEvent: EventDetail = {
  id: 'evt-1',
  title: 'Hội thảo AI',
  location: 'Hội trường B',
  startAt: '2026-11-15T09:00:00Z',
  endAt: '2026-11-15T11:00:00Z',
  registrationDeadline: '2026-11-14T23:59:59Z',
  attendanceOpenAt: '2026-11-15T08:45:00Z',
  attendanceCloseAt: '2026-11-15T11:15:00Z',
  attendanceMethod: 'DYNAMIC_QR',
  qrRotationSeconds: 10,
  qrGraceSeconds: 3,
  quotaTotal: 50,
  registeredCount: 10,
  remainingQuota: 40,
  registrationOpen: true,
  attendanceOpen: false,
  status: 'PUBLISHED',
  activityType: 'Hội thảo',
  activityPoints: 5,
  ownerId: 'owner-1',
  audienceClassIds: ['cls-1'],
  version: 1,
};

function renderWithProviders(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>{ui}</AuthProvider>
    </QueryClientProvider>
  );
}

describe('RegistrationSlot component', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
    localStorage.clear();
    sessionStorage.setItem('qnu_events_access_token', 'mock_token');
    sessionStorage.setItem(
      'qnu_events_user_info',
      JSON.stringify({
        id: 'std-1',
        loginId: 'sv001',
        fullName: 'Nguyễn Văn A',
        roles: ['STUDENT'],
        classId: 'cls-1',
      })
    );
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          id: 'std-1',
          loginId: 'sv001',
          fullName: 'Nguyễn Văn A',
          roles: ['STUDENT'],
          classId: 'cls-1',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    vi.spyOn(eventsApi, 'fetchMyRegistration').mockRejectedValue(new Error('NOT_FOUND'));
    vi.spyOn(eventsApi, 'fetchMyAttendance').mockResolvedValue({
      status: 'NOT_CHECKED_IN',
      acceptedAt: null,
      attemptCount: 0,
      maxAttempts: 3,
      remainingAttempts: 3,
      canRetry: true,
    });
  });

  it('renders quota summary and register button for students', async () => {
    renderWithProviders(<RegistrationSlot eventId="evt-1" event={mockEvent} />);

    expect(await screen.findByText(/Suất tham gia sự kiện/i)).toBeInTheDocument();
    expect(screen.getByText(/Đã đăng ký 10\/50 chỗ/i)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Đăng ký giữ chỗ/i })).toBeEnabled();
    });
  });

  it('shows closed registration state when event quota is full', async () => {
    const fullEvent: EventDetail = {
      ...mockEvent,
      registeredCount: 50,
      remainingQuota: 0,
      registrationOpen: false,
    };

    renderWithProviders(<RegistrationSlot eventId="evt-1" event={fullEvent} />);

    expect(await screen.findByText(/Sự kiện đã hết suất tham gia/i)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /Đăng ký giữ chỗ/i })).not.toBeInTheDocument();
    });
  });

  it('shows unpublished state when event is DRAFT or CANCELLED (BUG-10)', async () => {
    const draftEvent: EventDetail = {
      ...mockEvent,
      status: 'DRAFT',
      registrationOpen: false,
    };

    renderWithProviders(<RegistrationSlot eventId="evt-1" event={draftEvent} />);

    expect(await screen.findByText(/Sự kiện chưa được công bố hoặc đã hủy/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Đăng ký giữ chỗ/i })).not.toBeInTheDocument();
  });

  it('hides register action when student is not eligible (QE-37)', async () => {
    const ineligibleEvent: EventDetail = { ...mockEvent, eligible: false };

    renderWithProviders(<RegistrationSlot eventId="evt-1" event={ineligibleEvent} />);

    expect(await screen.findByText(/Sự kiện không áp dụng cho lớp của bạn/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Đăng ký giữ chỗ/i })).not.toBeInTheDocument();
  });

  // ===================== QE-40: Cancel Registration & Waitlist =====================

  it('allows REGISTERED student before 12h cutoff to open dialog, dismiss, and confirm cancellation', async () => {
    const startAt = new Date(Date.now() + 24 * 3600_000).toISOString();
    const eventFuture: EventDetail = { ...mockEvent, startAt };
    const registeredAt = new Date(Date.now() - 3600_000).toISOString();

    vi.spyOn(eventsApi, 'fetchMyRegistration')
      .mockResolvedValueOnce({
        id: 'reg-1',
        status: 'REGISTERED',
        registeredAt,
      })
      .mockResolvedValue({
        id: 'reg-1',
        status: 'CANCELLED',
        registeredAt,
      });
    const cancelSpy = vi
      .spyOn(eventsApi, 'cancelRegistration')
      .mockResolvedValueOnce({ id: 'reg-1', status: 'CANCELLED' });
    const onCancelled = vi.fn();

    renderWithProviders(
      <RegistrationSlot eventId="evt-1" event={eventFuture} onCancelled={onCancelled} />
    );

    const cancelBtn = await screen.findByRole('button', { name: 'Hủy đăng ký' });
    expect(cancelBtn).toBeEnabled();

    // Open confirm dialog
    fireEvent.click(cancelBtn);
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Xác nhận hủy đăng ký');
    expect(dialog).toHaveTextContent(/Suất tham gia sẽ được hoàn lại.*danh sách chờ/i);

    // Dismiss dialog without calling API
    fireEvent.click(screen.getByRole('button', { name: 'Giữ suất' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(cancelSpy).not.toHaveBeenCalled();

    // Re-open and confirm cancellation
    fireEvent.click(screen.getByRole('button', { name: 'Hủy đăng ký' }));
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận hủy' }));

    await waitFor(() => expect(cancelSpy).toHaveBeenCalledWith('evt-1'));
    expect(onCancelled).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('status')).toHaveTextContent(
      /Đã hủy đăng ký thành công\. Suất của bạn đã được hoàn lại\./i
    );
  });

  it('disables cancel button and shows 12h cutoff notice for REGISTERED within 12h of startAt', async () => {
    const startMs = Date.now() + 6 * 3600_000;
    const cutoffText = formatDateTime(new Date(startMs - 12 * 3600_000));
    const eventSoon: EventDetail = {
      ...mockEvent,
      startAt: new Date(startMs).toISOString(),
    };

    vi.spyOn(eventsApi, 'fetchMyRegistration').mockResolvedValue({
      id: 'reg-2',
      status: 'REGISTERED',
      registeredAt: new Date(Date.now() - 3600_000).toISOString(),
    });

    renderWithProviders(<RegistrationSlot eventId="evt-1" event={eventSoon} />);

    const cancelBtn = await screen.findByRole('button', { name: 'Hủy đăng ký' });
    expect(cancelBtn).toBeDisabled();

    const note = screen.getByRole('note');
    expect(note).toHaveTextContent(/Không thể hủy đăng ký — đã quá mốc 12 giờ trước khi sự kiện bắt đầu/i);
    expect(note).toHaveTextContent(cutoffText);
  });

  it('handles 409 CANCELLATION_CUTOFF_PASSED by closing dialog, showing ErrorBanner, and switching to cutoff-blocked state', async () => {
    const startMs = Date.now() + 24 * 3600_000;
    const eventFuture: EventDetail = {
      ...mockEvent,
      startAt: new Date(startMs).toISOString(),
    };

    vi.spyOn(eventsApi, 'fetchMyRegistration').mockResolvedValue({
      id: 'reg-3',
      status: 'REGISTERED',
      registeredAt: new Date(Date.now() - 3600_000).toISOString(),
    });
    vi.spyOn(eventsApi, 'cancelRegistration').mockRejectedValueOnce(
      new ApiErrorException(409, { code: 'CANCELLATION_CUTOFF_PASSED', message: 'Raw server error' })
    );

    renderWithProviders(<RegistrationSlot eventId="evt-1" event={eventFuture} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Hủy đăng ký' }));
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận hủy' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const banner = await screen.findByRole('alert');
    expect(banner).toHaveTextContent(
      'Đã quá mốc 12 giờ trước khi sự kiện bắt đầu nên bạn không thể hủy đăng ký.'
    );

    expect(screen.getByRole('button', { name: 'Hủy đăng ký' })).toBeDisabled();
    expect(screen.getByRole('note')).toHaveTextContent(
      /Không thể hủy đăng ký — đã quá mốc 12 giờ trước khi sự kiện bắt đầu/i
    );
  });

  it.each([
    {
      code: 'ALREADY_CHECKED_IN',
      expectedText: 'Bạn đã điểm danh thành công cho sự kiện này nên không thể hủy đăng ký.',
    },
    {
      code: 'VERSION_CONFLICT',
      expectedText:
        'Không thể hủy đăng ký ở trạng thái hiện tại (đang chờ duyệt minh chứng hoặc đã ghi nhận vắng mặt).',
    },
  ])(
    'handles 409 $code by closing dialog and rendering Vietnamese ErrorBanner',
    async ({ code, expectedText }) => {
      const eventFuture: EventDetail = {
        ...mockEvent,
        startAt: new Date(Date.now() + 24 * 3600_000).toISOString(),
      };

      vi.spyOn(eventsApi, 'fetchMyRegistration').mockResolvedValue({
        id: 'reg-4',
        status: 'REGISTERED',
        registeredAt: new Date(Date.now() - 3600_000).toISOString(),
      });
      vi.spyOn(eventsApi, 'cancelRegistration').mockRejectedValueOnce(
        new ApiErrorException(409, { code, message: 'Raw conflict' })
      );

      renderWithProviders(<RegistrationSlot eventId="evt-1" event={eventFuture} />);

      fireEvent.click(await screen.findByRole('button', { name: 'Hủy đăng ký' }));
      await screen.findByRole('dialog');
      fireEvent.click(screen.getByRole('button', { name: 'Xác nhận hủy' }));

      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      const banner = await screen.findByRole('alert');
      expect(banner).toHaveTextContent(expectedText);
    }
  );

  it('keeps cancel enabled for WAITING_LIST even within 12h cutoff and opens waitlist dialog', async () => {
    const eventVerySoon: EventDetail = {
      ...mockEvent,
      startAt: new Date(Date.now() + 2 * 3600_000).toISOString(),
    };
    const waitingAt = new Date(Date.now() - 1800_000).toISOString();

    vi.spyOn(eventsApi, 'fetchMyRegistration')
      .mockResolvedValueOnce({
        id: 'reg-w1',
        status: 'WAITING_LIST',
        waitPosition: 3,
        waitingAt,
        registeredAt: waitingAt,
      })
      .mockResolvedValue({
        id: 'reg-w1',
        status: 'CANCELLED',
        registeredAt: waitingAt,
      });
    const cancelSpy = vi
      .spyOn(eventsApi, 'cancelRegistration')
      .mockResolvedValueOnce({ id: 'reg-w1', status: 'CANCELLED' });

    renderWithProviders(<RegistrationSlot eventId="evt-1" event={eventVerySoon} />);

    expect(await screen.findByText('Danh sách chờ')).toBeInTheDocument();
    expect(screen.getByText(/Vị trí hiện tại: #3/i)).toBeInTheDocument();
    expect(screen.getByText(/miễn mốc 12 giờ/i)).toBeInTheDocument();

    const cancelBtn = screen.getByRole('button', { name: 'Hủy đăng ký' });
    expect(cancelBtn).toBeEnabled();

    fireEvent.click(cancelBtn);
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Xác nhận rời danh sách chờ');
    expect(dialog).toHaveTextContent(/mất vị trí FIFO hiện tại/i);

    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận hủy' }));

    await waitFor(() => expect(cancelSpy).toHaveBeenCalledWith('evt-1'));
    expect(await screen.findByRole('status')).toHaveTextContent('Đã rời danh sách chờ thành công.');
  });

  it('shows cancelled notice for CANCELLED registration and allows re-registering when open', async () => {
    const eventFuture: EventDetail = {
      ...mockEvent,
      startAt: new Date(Date.now() + 24 * 3600_000).toISOString(),
      registrationOpen: true,
      remainingQuota: 10,
    };

    vi.spyOn(eventsApi, 'fetchMyRegistration')
      .mockResolvedValueOnce({
        id: 'reg-c1',
        status: 'CANCELLED',
        registeredAt: new Date(Date.now() - 3600_000).toISOString(),
      })
      .mockResolvedValue({
        id: 'reg-c2',
        status: 'REGISTERED',
        registeredAt: new Date().toISOString(),
      });
    const registerSpy = vi.spyOn(eventsApi, 'registerEvent').mockResolvedValueOnce({
      id: 'reg-c2',
      status: 'REGISTERED',
      alreadyRegistered: false,
    });

    renderWithProviders(<RegistrationSlot eventId="evt-1" event={eventFuture} />);

    expect(await screen.findByText('Đã hủy')).toBeInTheDocument();
    expect(screen.getByText(/Bạn đã hủy đăng ký sự kiện này trước đó\./i)).toBeInTheDocument();

    const registerBtn = screen.getByRole('button', { name: /Đăng ký giữ chỗ/i });
    expect(registerBtn).toBeEnabled();
    fireEvent.click(registerBtn);

    await waitFor(() => expect(registerSpy).toHaveBeenCalledWith('evt-1'));
    expect(await screen.findByRole('status')).toHaveTextContent('Bạn đã đăng ký giữ chỗ thành công!');
  });

  it('shows NO_SHOW status without cancel or re-register action', async () => {
    const eventPast: EventDetail = {
      ...mockEvent,
      startAt: new Date(Date.now() - 3600_000).toISOString(),
      registrationOpen: true,
    };

    vi.spyOn(eventsApi, 'fetchMyRegistration').mockResolvedValue({
      id: 'reg-n1',
      status: 'NO_SHOW',
      registeredAt: new Date(Date.now() - 48 * 3600_000).toISOString(),
    });

    renderWithProviders(<RegistrationSlot eventId="evt-1" event={eventPast} />);

    expect(await screen.findByText('Vắng mặt (no-show)')).toBeInTheDocument();
    expect(
      screen.getByText(/Bạn đã được ghi nhận vắng mặt \(no-show\) cho sự kiện này\./i)
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hủy đăng ký' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Đăng ký giữ chỗ/i })).not.toBeInTheDocument();
  });
});
