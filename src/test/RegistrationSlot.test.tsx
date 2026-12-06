import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from '../features/auth/AuthContext';
import { RegistrationSlot } from '../features/registration';
import { ApiErrorException } from '../api/client';
import * as eventsApi from '../api/events';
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
    expect(screen.queryByRole('button', { name: /Đăng ký/i })).not.toBeInTheDocument();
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
});
