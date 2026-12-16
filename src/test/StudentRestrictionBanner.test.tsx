import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from '../features/auth/AuthContext';
import { StudentRestrictionBanner } from '../features/restrictions/StudentRestrictionBanner';
import { RegistrationSlot } from '../features/registration';
import { EventsPage } from '../features/events/EventsPage';
import { ApiErrorException } from '../api/client';
import * as notificationsApi from '../api/notifications';
import * as appealsApi from '../api/appeals';
import * as eventsApi from '../api/events';
import { formatDateTime } from '../lib/time';
import type { EventDetail } from '../features/events/types';

const RESTRICTION_ID = '11111111-2222-3333-4444-555555555555';
const SOURCE_EVENT_ID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeee1';
const BANNED_UNTIL = new Date(Date.now() + 7 * 24 * 3600_000).toISOString();

const studentUser = {
  id: 'std-1',
  loginId: 'sv001',
  fullName: 'Nguyễn Văn A',
  roles: ['STUDENT'] as const,
  classId: 'cls-1',
};

const mockEvent: EventDetail = {
  id: 'evt-target',
  title: 'Hội thảo Nghề nghiệp QNU',
  location: 'Hội trường A',
  startAt: new Date(Date.now() + 48 * 3600_000).toISOString(),
  endAt: new Date(Date.now() + 50 * 3600_000).toISOString(),
  registrationDeadline: new Date(Date.now() + 24 * 3600_000).toISOString(),
  attendanceOpenAt: new Date(Date.now() + 47 * 3600_000).toISOString(),
  attendanceCloseAt: new Date(Date.now() + 50 * 3600_000).toISOString(),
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

function seedAuthSession(roles: string[] = ['STUDENT']) {
  const user = { ...studentUser, roles };
  sessionStorage.setItem('qnu_events_access_token', 'mock_token');
  sessionStorage.setItem('qnu_events_user_info', JSON.stringify(user));
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    new Response(JSON.stringify(user), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  );
}

function renderWithAppProviders(ui: React.ReactElement, initialEntry = '/events') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <AuthProvider>
          <Routes>
            <Route path="/events" element={ui} />
            <Route path="/events/:id" element={ui} />
            <Route path="/history" element={<div>Trang lịch sử</div>} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('StudentRestrictionBanner & STUDENT_PENALIZED integration [QE-14]', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
    localStorage.clear();
    seedAuthSession(['STUDENT']);
    vi.spyOn(appealsApi, 'fetchMyAppeals').mockResolvedValue({
      content: [],
      totalElements: 0,
      totalPages: 0,
      size: 50,
      number: 0,
    });
    vi.spyOn(notificationsApi, 'fetchMyNotifications').mockResolvedValue({
      content: [],
      totalElements: 0,
      totalPages: 0,
      size: 50,
      number: 0,
      unreadCount: 0,
    });
  });

  it('renders active 7-day warning banner from NOTIFY_NO_SHOW_RESTRICTED with countdown, copyable id, and links', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    vi.spyOn(notificationsApi, 'fetchMyNotifications').mockResolvedValue({
      content: [
        {
          id: 'notif-1',
          type: 'NOTIFY_NO_SHOW_RESTRICTED',
          title: 'Cảnh báo hạn chế đăng ký do vắng mặt',
          body: 'Bạn bị hạn chế 7 ngày.',
          payload: {
            eventId: SOURCE_EVENT_ID,
            eventTitle: 'Hội thảo Khoa học Công nghệ',
            restrictionId: RESTRICTION_ID,
            restrictionDays: 7,
            bannedUntil: BANNED_UNTIL,
          },
          readAt: null,
          createdAt: new Date(Date.now() - 60_000).toISOString(),
        },
      ],
      totalElements: 1,
      totalPages: 1,
      size: 50,
      number: 0,
      unreadCount: 1,
    });

    renderWithAppProviders(<StudentRestrictionBanner context="events" />);

    const banner = await screen.findByTestId('student-restriction-banner');
    expect(banner).toHaveTextContent('Đang bị hạn chế');
    expect(banner).toHaveTextContent(formatDateTime(BANNED_UNTIL));
    expect(banner).toHaveTextContent(RESTRICTION_ID);
    expect(screen.getByTestId('restriction-countdown')).toHaveTextContent(/Còn /);
    expect(screen.getByRole('link', { name: /Hội thảo Khoa học Công nghệ/i })).toHaveAttribute(
      'href',
      `/events/${SOURCE_EVENT_ID}`
    );
    expect(screen.getByRole('link', { name: /Gửi khiếu nại \/ Xin miễn phạt/i })).toHaveAttribute(
      'href',
      '/history'
    );

    fireEvent.click(screen.getByRole('button', { name: /Sao chép mã/i }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(RESTRICTION_ID));
    expect(await screen.findByRole('button', { name: /Đã sao chép/i })).toBeInTheDocument();
  });

  it('shows PAUSED banner when a PENDING appeal exists for sourceEventId, and hides banner when ACCEPTED', async () => {
    vi.spyOn(notificationsApi, 'fetchMyNotifications').mockResolvedValue({
      content: [
        {
          id: 'notif-1',
          type: 'NOTIFY_NO_SHOW_RESTRICTED',
          title: 'Cảnh báo',
          body: 'Bị khóa 7 ngày.',
          payload: {
            eventId: SOURCE_EVENT_ID,
            eventTitle: 'Hội thảo nguồn',
            restrictionId: RESTRICTION_ID,
            restrictionDays: 7,
            bannedUntil: BANNED_UNTIL,
          },
          readAt: null,
          createdAt: new Date(Date.now() - 120_000).toISOString(),
        },
      ],
      totalElements: 1,
      totalPages: 1,
      size: 50,
      number: 0,
      unreadCount: 1,
    });

    vi.spyOn(appealsApi, 'fetchMyAppeals').mockResolvedValue({
      content: [
        {
          id: 'appeal-1',
          eventId: SOURCE_EVENT_ID,
          eventTitle: 'Hội thảo nguồn',
          round: 1,
          category: 'NO_SHOW_WAIVER',
          assignedRole: 'EVENT_OWNER',
          status: 'PENDING',
          reason: 'Em bị ốm có giấy xác nhận.',
          t0At: new Date().toISOString(),
          deadlineAt: BANNED_UNTIL,
          createdAt: new Date().toISOString(),
          canEscalate: false,
        },
      ],
      totalElements: 1,
      totalPages: 1,
      size: 50,
      number: 0,
    });

    const { unmount } = renderWithAppProviders(<StudentRestrictionBanner context="events" />);

    const pausedBanner = await screen.findByTestId('student-restriction-paused-banner');
    expect(pausedBanner).toHaveTextContent('Đang tạm dừng');
    expect(pausedBanner).toHaveTextContent('Hội thảo nguồn');
    expect(screen.queryByTestId('student-restriction-banner')).not.toBeInTheDocument();
    unmount();

    vi.spyOn(appealsApi, 'fetchMyAppeals').mockResolvedValue({
      content: [
        {
          id: 'appeal-1',
          eventId: SOURCE_EVENT_ID,
          eventTitle: 'Hội thảo nguồn',
          round: 1,
          category: 'NO_SHOW_WAIVER',
          assignedRole: 'EVENT_OWNER',
          status: 'ACCEPTED',
          reason: 'Em bị ốm có giấy xác nhận.',
          t0At: new Date().toISOString(),
          deadlineAt: BANNED_UNTIL,
          createdAt: new Date().toISOString(),
          canEscalate: false,
        },
      ],
      totalElements: 1,
      totalPages: 1,
      size: 50,
      number: 0,
    });

    renderWithAppProviders(<StudentRestrictionBanner context="events" />);
    await waitFor(() => expect(appealsApi.fetchMyAppeals).toHaveBeenCalled());
    expect(screen.queryByTestId('student-restriction-banner')).not.toBeInTheDocument();
    expect(screen.queryByTestId('student-restriction-paused-banner')).not.toBeInTheDocument();
  });

  it('surfaces STUDENT_PENALIZED details in RegistrationSlot, activates banner, and clears it after successful registration', async () => {
    vi.spyOn(eventsApi, 'fetchMyRegistration').mockRejectedValue(new Error('NOT_FOUND'));
    vi.spyOn(eventsApi, 'fetchMyAttendance').mockResolvedValue({
      status: 'NOT_CHECKED_IN',
      acceptedAt: null,
      attemptCount: 0,
      maxAttempts: 3,
      remainingAttempts: 3,
      canRetry: true,
    });
    vi.spyOn(eventsApi, 'registerEvent')
      .mockRejectedValueOnce(
        new ApiErrorException(403, {
          code: 'STUDENT_PENALIZED',
          message: 'Student penalized',
          details: {
            restrictionId: RESTRICTION_ID,
            sourceEventId: SOURCE_EVENT_ID,
            bannedUntil: BANNED_UNTIL,
          },
        })
      )
      .mockResolvedValueOnce({
        id: 'reg-ok',
        status: 'REGISTERED',
        alreadyRegistered: false,
      });

    renderWithAppProviders(
      <div>
        <StudentRestrictionBanner context="event-detail" />
        <RegistrationSlot eventId="evt-target" event={mockEvent} />
      </div>,
      '/events/evt-target'
    );

    const registerBtn = await screen.findByRole('button', { name: /Đăng ký giữ chỗ/i });
    await waitFor(() => expect(registerBtn).toBeEnabled());

    fireEvent.click(registerBtn);

    const errorText = await screen.findByText(
      /Tài khoản của bạn đang bị hạn chế đăng ký do vắng mặt \(no-show\)/i
    );
    const errorBanner = errorText.closest('[role="alert"]');
    expect(errorBanner).not.toBeNull();
    expect(errorBanner).toHaveTextContent(formatDateTime(BANNED_UNTIL));
    expect(screen.getByTestId('penalized-details-strip')).toHaveTextContent(RESTRICTION_ID);

    const restrictionBanner = await screen.findByTestId('student-restriction-banner');
    expect(restrictionBanner).toHaveTextContent(RESTRICTION_ID);
    expect(restrictionBanner).toHaveTextContent(formatDateTime(BANNED_UNTIL));

    // After owner lifts restriction on BE, student retries clicking register and succeeds
    fireEvent.click(registerBtn);
    expect(await screen.findByText(/Bạn đã đăng ký giữ chỗ thành công!/i)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByTestId('student-restriction-banner')).not.toBeInTheDocument();
    });
  });

  it('hides the restriction banner in OWNER perspective and shows it in STUDENT perspective for dual-role users', async () => {
    seedAuthSession(['EVENT_OWNER', 'STUDENT']);
    vi.spyOn(eventsApi, 'fetchEvents').mockResolvedValue({
      content: [],
      totalElements: 0,
      totalPages: 0,
      size: 12,
      number: 0,
    });
    vi.spyOn(notificationsApi, 'fetchMyNotifications').mockResolvedValue({
      content: [
        {
          id: 'notif-1',
          type: 'NOTIFY_NO_SHOW_RESTRICTED',
          title: 'Cảnh báo',
          body: 'Bị khóa 7 ngày.',
          payload: {
            eventId: SOURCE_EVENT_ID,
            eventTitle: 'Sự kiện bị vắng',
            restrictionId: RESTRICTION_ID,
            restrictionDays: 7,
            bannedUntil: BANNED_UNTIL,
          },
          readAt: null,
          createdAt: new Date(Date.now() - 60_000).toISOString(),
        },
      ],
      totalElements: 1,
      totalPages: 1,
      size: 50,
      number: 0,
      unreadCount: 1,
    });

    renderWithAppProviders(<EventsPage />, '/events');

    await screen.findByRole('group', { name: 'Góc nhìn' });
    expect(screen.queryByTestId('student-restriction-banner')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Sinh viên' }));

    const banner = await screen.findByTestId('student-restriction-banner');
    expect(banner).toHaveTextContent('Sự kiện bị vắng');
  });
});
