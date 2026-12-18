import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from '../features/auth/AuthContext';
import { StudentRestrictionBanner } from '../features/restrictions/StudentRestrictionBanner';
import { RegistrationSlot } from '../features/registration';
import { EventsPage } from '../features/events/EventsPage';
import { ApiErrorException } from '../api/client';
import * as restrictionsApi from '../api/restrictions';
import * as eventsApi from '../api/events';
import { formatDateTime } from '../lib/time';
import type { EventDetail } from '../features/events/types';
import type { StudentRestrictionDto } from '../features/restrictions/types';

const RESTRICTION_ID = '11111111-2222-3333-4444-555555555555';
const SOURCE_EVENT_ID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeee1';
const BANNED_UNTIL = new Date(Date.now() + 7 * 24 * 3600_000).toISOString();
const EXTENDED_BANNED_UNTIL = new Date(Date.now() + 7 * 24 * 3600_000 + 2 * 3600_000).toISOString();
const CREATED_AT = new Date(Date.now() - 60_000).toISOString();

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

function makeRestriction(
  overrides: Partial<StudentRestrictionDto> = {}
): StudentRestrictionDto {
  return {
    id: RESTRICTION_ID,
    studentId: studentUser.id,
    sourceEventId: SOURCE_EVENT_ID,
    sourceEventTitle: 'Hội thảo Khoa học Công nghệ',
    bannedUntil: BANNED_UNTIL,
    status: 'ACTIVE',
    pausedByAppealId: null,
    liftedBy: null,
    liftedReason: null,
    liftedAt: null,
    createdAt: CREATED_AT,
    ...overrides,
  };
}

function seedAuthSession(roles: string[] = ['STUDENT']) {
  const user = { ...studentUser, roles };
  sessionStorage.setItem('qnu_events_access_token', 'mock_token');
  sessionStorage.setItem('qnu_events_user_info', JSON.stringify(user));
  vi.spyOn(globalThis, 'fetch').mockImplementation(
    async () =>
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
  return {
    queryClient,
    ...render(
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
    ),
  };
}

describe('StudentRestrictionBanner & R9 server-authoritative flow [QE-14]', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
    localStorage.clear();
    seedAuthSession(['STUDENT']);
    vi.spyOn(restrictionsApi, 'fetchMyRestrictions').mockResolvedValue([]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders active 7-day warning banner from GET /api/v1/me/restrictions with countdown, copyable id, and links', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    vi.spyOn(restrictionsApi, 'fetchMyRestrictions').mockResolvedValue([makeRestriction()]);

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

  it('hides banner immediately when EVENT_OWNER lifts restriction (even on fresh tab/mount) [R9 Blocker #1]', async () => {
    const fetchMock = vi
      .spyOn(restrictionsApi, 'fetchMyRestrictions')
      .mockResolvedValueOnce([makeRestriction()])
      .mockResolvedValueOnce([]);

    const { unmount } = renderWithAppProviders(<StudentRestrictionBanner context="events" />);
    expect(await screen.findByTestId('student-restriction-banner')).toBeInTheDocument();
    unmount();

    // Fresh mount (e.g. new tab / re-login) fetches GET /api/v1/me/restrictions -> []
    renderWithAppProviders(<StudentRestrictionBanner context="events" />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId('student-restriction-banner')).not.toBeInTheDocument();
    expect(screen.queryByTestId('student-restriction-paused-banner')).not.toBeInTheDocument();
  });

  it('shows PAUSED banner, transitions to ACTIVE with extended bannedUntil on REJECTED (A-REV-15), and hides on ACCEPTED [R9 Blocker #2]', async () => {
    const fetchMock = vi
      .spyOn(restrictionsApi, 'fetchMyRestrictions')
      .mockResolvedValueOnce([
        makeRestriction({
          status: 'PAUSED',
          sourceEventTitle: 'Hội thảo nguồn',
          pausedByAppealId: 'appeal-1',
        }),
      ])
      .mockResolvedValueOnce([
        makeRestriction({
          status: 'ACTIVE',
          sourceEventTitle: 'Hội thảo nguồn',
          pausedByAppealId: null,
          bannedUntil: EXTENDED_BANNED_UNTIL,
        }),
      ])
      .mockResolvedValueOnce([]);

    const first = renderWithAppProviders(<StudentRestrictionBanner context="events" />);
    const pausedBanner = await screen.findByTestId('student-restriction-paused-banner');
    expect(pausedBanner).toHaveTextContent('Đang tạm dừng');
    expect(pausedBanner).toHaveTextContent('Hội thảo nguồn');
    expect(screen.queryByTestId('student-restriction-banner')).not.toBeInTheDocument();
    first.unmount();

    // Appeal REJECTED -> BE extends bannedUntil and sets status back to ACTIVE
    const second = renderWithAppProviders(<StudentRestrictionBanner context="events" />);
    const activeBanner = await screen.findByTestId('student-restriction-banner');
    expect(activeBanner).toHaveTextContent(formatDateTime(EXTENDED_BANNED_UNTIL));
    second.unmount();

    // Appeal ACCEPTED -> server excludes lifted restriction -> []
    renderWithAppProviders(<StudentRestrictionBanner context="events" />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    expect(screen.queryByTestId('student-restriction-banner')).not.toBeInTheDocument();
    expect(screen.queryByTestId('student-restriction-paused-banner')).not.toBeInTheDocument();
  });

  it('keeps PAUSED banner visible after 201 Created and 200 alreadyRegistered registration successes [R9 Blocker #3]', async () => {
    const pausedRestriction = makeRestriction({
      status: 'PAUSED',
      sourceEventTitle: 'Sự kiện bị vắng',
      pausedByAppealId: 'appeal-1',
    });
    const fetchMock = vi
      .spyOn(restrictionsApi, 'fetchMyRestrictions')
      .mockResolvedValue([pausedRestriction]);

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
      .mockResolvedValueOnce({
        id: 'reg-created',
        status: 'REGISTERED',
        alreadyRegistered: false,
      })
      .mockResolvedValueOnce({
        id: 'reg-replay',
        status: 'REGISTERED',
        alreadyRegistered: true,
      });

    const first = renderWithAppProviders(
      <div>
        <StudentRestrictionBanner context="event-detail" />
        <RegistrationSlot eventId="evt-target" event={mockEvent} />
      </div>,
      '/events/evt-target'
    );

    expect(await screen.findByTestId('student-restriction-paused-banner')).toBeInTheDocument();
    const callsBeforeRegister = fetchMock.mock.calls.length;

    const registerBtn = await screen.findByRole('button', { name: /Đăng ký giữ chỗ/i });
    await waitFor(() => expect(registerBtn).toBeEnabled());
    fireEvent.click(registerBtn);

    expect(await screen.findByText(/Bạn đã đăng ký giữ chỗ thành công!/i)).toBeInTheDocument();
    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(callsBeforeRegister));
    expect(screen.getByTestId('student-restriction-paused-banner')).toBeInTheDocument();
    first.unmount();

    // Replay / 200 OK alreadyRegistered === true case
    const callsBeforeReplay = fetchMock.mock.calls.length;
    renderWithAppProviders(
      <div>
        <StudentRestrictionBanner context="event-detail" />
        <RegistrationSlot eventId="evt-target" event={mockEvent} />
      </div>,
      '/events/evt-target'
    );
    expect(await screen.findByTestId('student-restriction-paused-banner')).toBeInTheDocument();
    const replayBtn = await screen.findByRole('button', { name: /Đăng ký giữ chỗ/i });
    await waitFor(() => expect(replayBtn).toBeEnabled());
    fireEvent.click(replayBtn);

    expect(await screen.findByText(/Bạn đã đăng ký giữ chỗ thành công!/i)).toBeInTheDocument();
    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(callsBeforeReplay));
    expect(screen.getByTestId('student-restriction-paused-banner')).toBeInTheDocument();
  });

  it('ignores skewed browser clock ahead of server bannedUntil and trusts server ACTIVE status [R9 Blocker #4]', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(Date.parse(BANNED_UNTIL) + 10 * 24 * 3600_000));

    vi.spyOn(restrictionsApi, 'fetchMyRestrictions').mockResolvedValue([makeRestriction()]);

    renderWithAppProviders(<StudentRestrictionBanner context="events" />);

    const banner = await screen.findByTestId('student-restriction-banner');
    expect(banner).toHaveTextContent(RESTRICTION_ID);
    expect(banner).toHaveTextContent(formatDateTime(BANNED_UNTIL));
  });

  it('surfaces STUDENT_PENALIZED details in RegistrationSlot, refreshes banner from server, and clears after lift', async () => {
    const fetchMock = vi
      .spyOn(restrictionsApi, 'fetchMyRestrictions')
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([makeRestriction()])
      .mockResolvedValueOnce([]);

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
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(screen.queryByTestId('student-restriction-banner')).not.toBeInTheDocument();
    });
  });

  it('hides banner and avoids fetching in OWNER perspective or for non-STUDENT accounts', async () => {
    seedAuthSession(['EVENT_OWNER', 'STUDENT']);
    vi.spyOn(eventsApi, 'fetchEvents').mockResolvedValue({
      content: [],
      totalElements: 0,
      totalPages: 0,
      size: 12,
      number: 0,
    });
    const fetchMock = vi
      .spyOn(restrictionsApi, 'fetchMyRestrictions')
      .mockResolvedValue([makeRestriction({ sourceEventTitle: 'Sự kiện bị vắng' })]);

    const dual = renderWithAppProviders(<EventsPage />, '/events');

    await screen.findByRole('group', { name: 'Góc nhìn' });
    expect(screen.queryByTestId('student-restriction-banner')).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Sinh viên' }));

    const banner = await screen.findByTestId('student-restriction-banner');
    expect(banner).toHaveTextContent('Sự kiện bị vắng');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    dual.unmount();

    fetchMock.mockClear();
    seedAuthSession(['EVENT_OWNER']);
    renderWithAppProviders(<StudentRestrictionBanner context="events" />);
    await waitFor(() => expect(fetchMock).not.toHaveBeenCalled());
  });
});
