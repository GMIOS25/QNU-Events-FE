import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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

  return {
    queryClient,
    ...render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>{ui}</AuthProvider>
      </QueryClientProvider>
    ),
  };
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

  it('shows closed registration state when event quota is full and deadline has passed', async () => {
    const pastDeadline = new Date(Date.now() - 86_400_000).toISOString();
    const fullExpiredEvent: EventDetail = {
      ...mockEvent,
      registeredCount: 50,
      remainingQuota: 0,
      registrationOpen: false,
      registrationDeadline: pastDeadline,
    };

    renderWithProviders(<RegistrationSlot eventId="evt-1" event={fullExpiredEvent} />);

    expect(await screen.findByText(/Đã hết thời hạn đăng ký sự kiện/i)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /Đăng ký giữ chỗ/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Đăng ký danh sách chờ/i })).not.toBeInTheDocument();
    });
  });

  it('shows organizer closed message when registrationClosedEarly is true even before deadline', async () => {
    const futureDeadline = new Date(Date.now() + 86_400_000).toISOString();
    const closedEarlyEvent: EventDetail = {
      ...mockEvent,
      registeredCount: 50,
      remainingQuota: 0,
      registrationOpen: false,
      registrationClosedEarly: true,
      registrationDeadline: futureDeadline,
    };

    renderWithProviders(<RegistrationSlot eventId="evt-1" event={closedEarlyEvent} />);

    expect(await screen.findByText(/Ban tổ chức đã đóng đăng ký sự kiện/i)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /Đăng ký giữ chỗ/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Đăng ký danh sách chờ/i })).not.toBeInTheDocument();
    });
  });

  it('shows waitlist CTA when quota is full before deadline and sends Idempotency-Key on click', async () => {
    const futureDeadline = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const fullOpenEvent: EventDetail = {
      ...mockEvent,
      registeredCount: 50,
      remainingQuota: 0,
      registrationOpen: false,
      registrationDeadline: futureDeadline,
    };

    const registerSpy = vi.spyOn(eventsApi, 'registerEvent').mockResolvedValueOnce({
      id: 'reg-w1',
      status: 'WAITING_LIST',
      poolId: 'pool-uuid-secret',
      waitOrder: 7,
      waitPosition: 3,
      alreadyRegistered: false,
    });

    renderWithProviders(<RegistrationSlot eventId="evt-1" event={fullOpenEvent} />);

    const waitlistBtn = await screen.findByRole('button', { name: /Đăng ký danh sách chờ/i });
    await waitFor(() => {
      expect(waitlistBtn).toBeEnabled();
    });

    fireEvent.click(waitlistBtn);

    await waitFor(() => {
      expect(registerSpy).toHaveBeenCalledTimes(1);
    });
    expect(registerSpy.mock.calls[0][0]).toBe('evt-1');
    expect(typeof registerSpy.mock.calls[0][1]).toBe('string');
    expect((registerSpy.mock.calls[0][1] as string).length).toBeGreaterThan(0);

    expect(await screen.findByText('Danh sách chờ')).toBeInTheDocument();
    expect(screen.getByText('Vị trí hàng chờ: #3')).toBeInTheDocument();
    expect(screen.getByText(/tự động đôn suất theo thứ tự FIFO/i)).toBeInTheDocument();
    expect(screen.queryByText(/pool-uuid-secret/i)).not.toBeInTheDocument();
  });

  it('renders WAITING_LIST status and waitPosition when loaded from fetchMyRegistration', async () => {
    vi.spyOn(eventsApi, 'fetchMyRegistration').mockResolvedValueOnce({
      id: 'reg-w2',
      status: 'WAITING_LIST',
      poolId: 'pool-uuid-2',
      waitOrder: 5,
      waitPosition: 2,
      waitingAt: '2026-12-04T02:00:00Z',
      registeredAt: '2026-12-04T02:00:00Z',
    });

    renderWithProviders(<RegistrationSlot eventId="evt-1" event={mockEvent} />);

    expect(await screen.findByText('Danh sách chờ')).toBeInTheDocument();
    expect(screen.getByTestId('waitlist-position-badge')).toHaveTextContent('Vị trí hàng chờ: #2');
    expect(screen.getByText(/Vào danh sách chờ lúc:/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Đăng ký/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/pool-uuid-2/i)).not.toBeInTheDocument();
  });

  it('falls back to waitOrder when waitPosition is null', async () => {
    vi.spyOn(eventsApi, 'fetchMyRegistration').mockResolvedValueOnce({
      id: 'reg-w3',
      status: 'WAITING_LIST',
      poolId: 'pool-uuid-3',
      waitOrder: 4,
      waitPosition: null,
      waitingAt: '2026-12-04T02:00:00Z',
      registeredAt: '2026-12-04T02:00:00Z',
    });

    renderWithProviders(<RegistrationSlot eventId="evt-1" event={mockEvent} />);

    expect(await screen.findByTestId('waitlist-position-badge')).toHaveTextContent('Vị trí hàng chờ: #4');
  });

  it('maps STUDENT_PENALIZED and REGISTRATION_CLOSED errors to Vietnamese banner messages', async () => {
    const registerSpy = vi
      .spyOn(eventsApi, 'registerEvent')
      .mockRejectedValueOnce(
        new ApiErrorException(403, {
          code: 'STUDENT_PENALIZED',
          message: 'Student penalized',
        })
      )
      .mockRejectedValueOnce(
        new ApiErrorException(409, {
          code: 'REGISTRATION_CLOSED',
          message: 'Registration closed',
        })
      );

    renderWithProviders(<RegistrationSlot eventId="evt-1" event={mockEvent} />);

    const btn = await screen.findByRole('button', { name: /Đăng ký giữ chỗ/i });
    await waitFor(() => expect(btn).toBeEnabled());

    fireEvent.click(btn);
    expect(
      await screen.findByText(/đang bị hạn chế đăng ký do vắng mặt \(no-show\)/i)
    ).toBeInTheDocument();

    fireEvent.click(btn);
    expect(
      await screen.findByText(/Đã hết thời hạn đăng ký hoặc Ban tổ chức đã đóng đăng ký sự kiện/i)
    ).toBeInTheDocument();
    expect(registerSpy).toHaveBeenCalledTimes(2);
  });

  it('reuses Idempotency-Key on transient 5xx failure and rotates key after 4xx error', async () => {
    const registerSpy = vi
      .spyOn(eventsApi, 'registerEvent')
      .mockRejectedValueOnce(
        new ApiErrorException(503, {
          code: 'INTERNAL_ERROR',
          message: 'Service unavailable',
        })
      )
      .mockRejectedValueOnce(
        new ApiErrorException(409, {
          code: 'REGISTRATION_CLOSED',
          message: 'Closed',
        })
      )
      .mockResolvedValueOnce({
        id: 'reg-ok',
        status: 'REGISTERED',
        poolId: 'pool-1',
        waitOrder: null,
        waitPosition: null,
        alreadyRegistered: false,
      });

    renderWithProviders(<RegistrationSlot eventId="evt-1" event={mockEvent} />);

    const btn = await screen.findByRole('button', { name: /Đăng ký giữ chỗ/i });
    await waitFor(() => expect(btn).toBeEnabled());

    // First click fails with 503 -> key is preserved
    fireEvent.click(btn);
    expect(await screen.findByText(/Service unavailable/i)).toBeInTheDocument();

    // Second click retries with the exact same key, then fails with 409 -> key is cleared
    fireEvent.click(btn);
    expect(
      await screen.findByText(/Đã hết thời hạn đăng ký hoặc Ban tổ chức đã đóng đăng ký sự kiện/i)
    ).toBeInTheDocument();

    // Third click gets a fresh key
    fireEvent.click(btn);
    expect(await screen.findByText(/Bạn đã giữ chỗ thành công/i)).toBeInTheDocument();

    expect(registerSpy).toHaveBeenCalledTimes(3);
    const key1 = registerSpy.mock.calls[0][1];
    const key2 = registerSpy.mock.calls[1][1];
    const key3 = registerSpy.mock.calls[2][1];
    expect(key1).toBeTruthy();
    expect(key2).toBe(key1);
    expect(key3).toBeTruthy();
    expect(key3).not.toBe(key1);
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
    expect(screen.getByTestId('waitlist-position-badge')).toHaveTextContent('Vị trí hàng chờ: #3');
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

    await waitFor(() => expect(registerSpy).toHaveBeenCalledWith('evt-1', expect.any(String)));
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

  it.each(['ACCEPTED', 'PENDING'] as const)(
    'hides cancel button when attendanceStatus is %s for REGISTERED student',
    async (attendanceStatus) => {
      const eventFuture: EventDetail = {
        ...mockEvent,
        startAt: new Date(Date.now() + 24 * 3600_000).toISOString(),
      };

      vi.spyOn(eventsApi, 'fetchMyRegistration').mockResolvedValue({
        id: 'reg-att-block',
        status: 'REGISTERED',
        registeredAt: new Date(Date.now() - 3600_000).toISOString(),
      });
      vi.spyOn(eventsApi, 'fetchMyAttendance').mockResolvedValue({
        status: attendanceStatus,
        acceptedAt: attendanceStatus === 'ACCEPTED' ? new Date().toISOString() : null,
        attemptCount: 1,
        maxAttempts: 3,
        remainingAttempts: 2,
        canRetry: false,
      });

      renderWithProviders(<RegistrationSlot eventId="evt-1" event={eventFuture} />);

      expect(await screen.findByText('Bạn đã giữ chỗ thành công!')).toBeInTheDocument();
      await waitFor(() => {
        expect(screen.queryByRole('button', { name: 'Hủy đăng ký' })).not.toBeInTheDocument();
      });
    }
  );

  it('allows REGISTERED student with REJECTED attendance to cancel and invalidates my-attendance', async () => {
    const eventFuture: EventDetail = {
      ...mockEvent,
      startAt: new Date(Date.now() + 24 * 3600_000).toISOString(),
    };

    vi.spyOn(eventsApi, 'fetchMyRegistration')
      .mockResolvedValueOnce({
        id: 'reg-rej-1',
        status: 'REGISTERED',
        registeredAt: new Date(Date.now() - 3600_000).toISOString(),
      })
      .mockResolvedValue({
        id: 'reg-rej-1',
        status: 'CANCELLED',
        registeredAt: new Date(Date.now() - 3600_000).toISOString(),
      });
    vi.spyOn(eventsApi, 'fetchMyAttendance').mockResolvedValue({
      status: 'REJECTED',
      acceptedAt: null,
      attemptCount: 1,
      maxAttempts: 3,
      remainingAttempts: 2,
      canRetry: true,
    });
    const cancelSpy = vi
      .spyOn(eventsApi, 'cancelRegistration')
      .mockResolvedValueOnce({ id: 'reg-rej-1', status: 'CANCELLED' });

    const { queryClient } = renderWithProviders(
      <RegistrationSlot eventId="evt-1" event={eventFuture} />
    );
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    const cancelBtn = await screen.findByRole('button', { name: 'Hủy đăng ký' });
    expect(cancelBtn).toBeEnabled();

    fireEvent.click(cancelBtn);
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận hủy' }));

    await waitFor(() => expect(cancelSpy).toHaveBeenCalledWith('evt-1'));
    expect(await screen.findByRole('status')).toHaveTextContent(
      /Đã hủy đăng ký thành công\. Suất của bạn đã được hoàn lại\./i
    );
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['my-registration', 'evt-1'] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['my-attendance', 'evt-1'] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['event', 'evt-1'] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['events'] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['history'] });
  });

  it.each([
    { status: 409, code: 'ALREADY_CHECKED_IN' },
    { status: 409, code: 'VERSION_CONFLICT' },
    { status: 404, code: 'NOT_FOUND' },
  ])(
    'triggers cache invalidation/refetch on $status $code cancel error',
    async ({ status, code }) => {
      const eventFuture: EventDetail = {
        ...mockEvent,
        startAt: new Date(Date.now() + 24 * 3600_000).toISOString(),
      };

      vi.spyOn(eventsApi, 'fetchMyRegistration').mockResolvedValue({
        id: 'reg-err-1',
        status: 'REGISTERED',
        registeredAt: new Date(Date.now() - 3600_000).toISOString(),
      });
      vi.spyOn(eventsApi, 'cancelRegistration').mockRejectedValueOnce(
        new ApiErrorException(status, { code, message: 'Raw server error' })
      );

      const { queryClient } = renderWithProviders(
        <RegistrationSlot eventId="evt-1" event={eventFuture} />
      );
      const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

      fireEvent.click(await screen.findByRole('button', { name: 'Hủy đăng ký' }));
      await screen.findByRole('dialog');
      fireEvent.click(screen.getByRole('button', { name: 'Xác nhận hủy' }));

      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(await screen.findByRole('alert')).toBeInTheDocument();
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['my-registration', 'evt-1'] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['my-attendance', 'evt-1'] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['event', 'evt-1'] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['events'] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['history'] });
    }
  );

  it('hides cancel button and cutoff notice once event has started (EVENT_STARTED)', async () => {
    const eventStarted: EventDetail = {
      ...mockEvent,
      startAt: new Date(Date.now() - 60_000).toISOString(),
    };

    vi.spyOn(eventsApi, 'fetchMyRegistration').mockResolvedValue({
      id: 'reg-started-1',
      status: 'REGISTERED',
      registeredAt: new Date(Date.now() - 48 * 3600_000).toISOString(),
    });

    renderWithProviders(<RegistrationSlot eventId="evt-1" event={eventStarted} />);

    expect(await screen.findByText('Bạn đã giữ chỗ thành công!')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hủy đăng ký' })).not.toBeInTheDocument();
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
  });

  it('generates a fresh Idempotency-Key across cancel -> re-register -> cancel cycles', async () => {
    vi.restoreAllMocks();
    const eventFuture: EventDetail = {
      ...mockEvent,
      startAt: new Date(Date.now() + 24 * 3600_000).toISOString(),
      registrationOpen: true,
      remainingQuota: 10,
    };
    let currentRegStatus: 'REGISTERED' | 'CANCELLED' = 'REGISTERED';
    const capturedKeys: { method: string; key: string | null }[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      const headers = new Headers(init?.headers);

      if (url.endsWith('/api/v1/auth/me')) {
        return new Response(
          JSON.stringify({
            id: 'std-1',
            loginId: 'sv001',
            fullName: 'Nguyễn Văn A',
            roles: ['STUDENT'],
            classId: 'cls-1',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.endsWith('/api/v1/events/evt-1/attendance/me')) {
        return new Response(
          JSON.stringify({
            status: 'NOT_CHECKED_IN',
            acceptedAt: null,
            attemptCount: 0,
            maxAttempts: 3,
            remainingAttempts: 3,
            canRetry: true,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.endsWith('/api/v1/events/evt-1/registrations/me') && method === 'GET') {
        return new Response(
          JSON.stringify({
            id: 'reg-cycle-1',
            status: currentRegStatus,
            registeredAt: new Date(Date.now() - 3600_000).toISOString(),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.endsWith('/api/v1/events/evt-1/registrations/me') && method === 'DELETE') {
        capturedKeys.push({ method, key: headers.get('Idempotency-Key') });
        currentRegStatus = 'CANCELLED';
        return new Response(
          JSON.stringify({ id: 'reg-cycle-1', status: 'CANCELLED' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.endsWith('/api/v1/events/evt-1/registrations') && method === 'POST') {
        capturedKeys.push({ method, key: headers.get('Idempotency-Key') });
        currentRegStatus = 'REGISTERED';
        return new Response(
          JSON.stringify({ id: 'reg-cycle-2', status: 'REGISTERED', alreadyRegistered: false }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response('{}', { status: 404, headers: { 'Content-Type': 'application/json' } });
    });

    renderWithProviders(<RegistrationSlot eventId="evt-1" event={eventFuture} />);

    // 1. Cancel initial REGISTERED registration
    fireEvent.click(await screen.findByRole('button', { name: 'Hủy đăng ký' }));
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận hủy' }));
    expect(await screen.findByRole('button', { name: /Đăng ký giữ chỗ/i })).toBeEnabled();

    // 2. Re-register after CANCELLED
    fireEvent.click(screen.getByRole('button', { name: /Đăng ký giữ chỗ/i }));
    const cancelBtn2 = await screen.findByRole('button', { name: 'Hủy đăng ký' });
    expect(cancelBtn2).toBeEnabled();

    // 3. Cancel again
    fireEvent.click(cancelBtn2);
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận hủy' }));
    await waitFor(() => expect(capturedKeys).toHaveLength(3));

    expect(capturedKeys.map((c) => c.method)).toEqual(['DELETE', 'POST', 'DELETE']);
    for (const entry of capturedKeys) {
      expect(entry.key).toBeTruthy();
    }
    expect(new Set(capturedKeys.map((c) => c.key)).size).toBe(3);
  });

  it('wires aria-labelledby/aria-describedby and restores trigger focus when ConfirmDialog closes', async () => {
    const eventFuture: EventDetail = {
      ...mockEvent,
      startAt: new Date(Date.now() + 24 * 3600_000).toISOString(),
    };
    vi.spyOn(eventsApi, 'fetchMyRegistration').mockResolvedValue({
      id: 'reg-a11y',
      status: 'REGISTERED',
      registeredAt: new Date(Date.now() - 3600_000).toISOString(),
    });

    renderWithProviders(<RegistrationSlot eventId="evt-1" event={eventFuture} />);

    const cancelTrigger = await screen.findByRole('button', { name: 'Hủy đăng ký' });
    cancelTrigger.focus();
    expect(document.activeElement).toBe(cancelTrigger);

    fireEvent.click(cancelTrigger);
    const dialog = await screen.findByRole('dialog');
    const labelledBy = dialog.getAttribute('aria-labelledby');
    const describedBy = dialog.getAttribute('aria-describedby');
    expect(labelledBy).toBeTruthy();
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(labelledBy!)).toHaveTextContent('Xác nhận hủy đăng ký');
    expect(document.getElementById(describedBy!)).toHaveTextContent(/Suất tham gia sẽ được hoàn lại/i);

    const keepBtn = screen.getByRole('button', { name: 'Giữ suất' });
    expect(document.activeElement).toBe(keepBtn);

    fireEvent.click(keepBtn);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(document.activeElement).toBe(cancelTrigger);
  });
});
