import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EventDetailPage } from '../features/events/EventDetailPage';
import { ToastProvider } from '../components/Toast';
import { perspectiveStorageKey } from '../features/events/perspective';
import * as eventsApi from '../api/events';
import type { EventDetail, EventPerspective } from '../features/events/types';

const mocks = vi.hoisted(() => {
  const maxAttempts = 3;
  return {
    session: { userId: 'user-1', roles: ['EVENT_OWNER'] as string[] },
    notCheckedIn: {
      status: 'NOT_CHECKED_IN' as const,
      acceptedAt: null,
      attemptCount: 0,
      maxAttempts,
      remainingAttempts: maxAttempts,
      canRetry: true,
    },
  };
});
const session = mocks.session;

vi.mock('../api/events', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/events')>();
  return {
    ...actual,
    fetchEvent: vi.fn(),
    fetchMyRegistration: vi.fn().mockResolvedValue({ id: '', status: 'NONE', registeredAt: '' }),
    fetchMyAttendance: vi.fn().mockResolvedValue(mocks.notCheckedIn),
  };
});

vi.mock('../features/auth/AuthContext', () => ({
  useAuth: () => ({
    user: { id: mocks.session.userId, roles: mocks.session.roles },
    hasRole: (role: string) => mocks.session.roles.includes(role),
  }),
}));

type AttendanceMethod = EventDetail['attendanceMethod'];

const MONITOR_BUTTON_NAME = 'Theo dõi người tham gia';
const QR_BUTTON_NAME = 'Màn hình chiếu QR';
const EXPORT_BUTTON_NAME = 'Xuất điểm danh';
const PARTICIPANTS_PAGE_TEXT = 'Trang theo dõi người tham gia';
const OWNER_ROLES: readonly string[] = ['EVENT_OWNER'];
const OWNER_AND_STUDENT_ROLES: readonly string[] = ['EVENT_OWNER', 'STUDENT'];
const STUDENT_VIEW: EventPerspective = 'STUDENT';
const OWNER_VIEW: EventPerspective = 'OWNER';

// Server trả danh sách người tham gia cho mọi phương thức điểm danh (A-QE75-01), nên mọi sự kiện đã công bố đều có lối vào.
const METHODS_WITHOUT_QR_SCREEN: readonly AttendanceMethod[] = ['GPS', 'EVIDENCE'];

const FIXTURE_QR_ROTATION_SECONDS = 10;
const FIXTURE_QR_GRACE_SECONDS = 3;
const FIXTURE_QUOTA_TOTAL = 50;
const FIXTURE_REGISTERED_COUNT = 12;
const FIXTURE_REMAINING_QUOTA = 38;
const FIXTURE_ACTIVITY_POINTS = 10;

const publishedEvent: EventDetail = {
  id: 'evt-1',
  title: 'Hội thảo Khởi nghiệp',
  location: 'Hội trường B',
  startAt: '2026-12-20T07:00:00.000Z',
  endAt: '2026-12-20T09:00:00.000Z',
  registrationDeadline: '2026-12-19T16:59:00.000Z',
  attendanceOpenAt: '2026-12-20T06:45:00.000Z',
  attendanceCloseAt: '2026-12-20T09:15:00.000Z',
  attendanceMethod: 'GPS',
  qrRotationSeconds: FIXTURE_QR_ROTATION_SECONDS,
  qrGraceSeconds: FIXTURE_QR_GRACE_SECONDS,
  quotaTotal: FIXTURE_QUOTA_TOTAL,
  registeredCount: FIXTURE_REGISTERED_COUNT,
  remainingQuota: FIXTURE_REMAINING_QUOTA,
  registrationOpen: true,
  attendanceOpen: false,
  status: 'PUBLISHED',
  activityType: 'Hội thảo học thuật',
  activityPoints: FIXTURE_ACTIVITY_POINTS,
  ownerId: 'owner-1',
  audienceClassIds: ['cls-1'],
  version: 1,
};

function renderDetailPage(): void {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>
        <MemoryRouter initialEntries={['/events/evt-1']}>
          <Routes>
            <Route path="/events/:id" element={<EventDetailPage />} />
            <Route
              path="/events/:id/participants"
              element={<div>{PARTICIPANTS_PAGE_TEXT}</div>}
            />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>
  );
}

describe('entry to the participants page on the event detail page [QE-218]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    session.roles = [...OWNER_ROLES];
    sessionStorage.clear();
  });

  it.each(METHODS_WITHOUT_QR_SCREEN)(
    'offers the participants page to the owner of a published %s event',
    async (attendanceMethod) => {
      vi.mocked(eventsApi.fetchEvent).mockResolvedValue({ ...publishedEvent, attendanceMethod });
      renderDetailPage();

      const monitorButton = await screen.findByRole('button', { name: MONITOR_BUTTON_NAME });
      expect(screen.queryByRole('button', { name: QR_BUTTON_NAME })).not.toBeInTheDocument();

      fireEvent.click(monitorButton);

      expect(await screen.findByText(PARTICIPANTS_PAGE_TEXT)).toBeInTheDocument();
    }
  );

  it('offers both the participants page and the QR screen to the owner of a published QR event', async () => {
    vi.mocked(eventsApi.fetchEvent).mockResolvedValue({ ...publishedEvent, attendanceMethod: 'DYNAMIC_QR' });
    renderDetailPage();

    expect(await screen.findByRole('button', { name: MONITOR_BUTTON_NAME })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: QR_BUTTON_NAME })).toBeInTheDocument();
  });

  it.each(['DRAFT', 'CANCELLED'] as const)('hides the entry while the event is %s', async (status) => {
    vi.mocked(eventsApi.fetchEvent).mockResolvedValue({ ...publishedEvent, status });
    renderDetailPage();

    expect(await screen.findByText(publishedEvent.title)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: MONITOR_BUTTON_NAME })).not.toBeInTheDocument();
  });

  it.each([
    ['a student', ['STUDENT']],
    ['an advisor', ['CVHT']],
  ])('hides the entry from %s', async (_, roles) => {
    session.roles = roles;
    vi.mocked(eventsApi.fetchEvent).mockResolvedValue(publishedEvent);
    renderDetailPage();

    expect(await screen.findByText(publishedEvent.title)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: MONITOR_BUTTON_NAME })).not.toBeInTheDocument();
  });

  it('hides the entry from an owner who is also a student while in the student view', async () => {
    session.roles = [...OWNER_AND_STUDENT_ROLES];
    sessionStorage.setItem(perspectiveStorageKey(session.userId), STUDENT_VIEW);
    vi.mocked(eventsApi.fetchEvent).mockResolvedValue(publishedEvent);
    renderDetailPage();

    expect(await screen.findByText(publishedEvent.title)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: MONITOR_BUTTON_NAME })).not.toBeInTheDocument();
  });

  it('offers the entry to an owner who is also a student while in the owner view', async () => {
    session.roles = [...OWNER_AND_STUDENT_ROLES];
    sessionStorage.setItem(perspectiveStorageKey(session.userId), OWNER_VIEW);
    vi.mocked(eventsApi.fetchEvent).mockResolvedValue(publishedEvent);
    renderDetailPage();

    expect(await screen.findByRole('button', { name: MONITOR_BUTTON_NAME })).toBeInTheDocument();
  });

  it('hides the entry from a system admin, who only exports attendance on this page', async () => {
    session.roles = ['SYSTEM_ADMIN'];
    vi.mocked(eventsApi.fetchEvent).mockResolvedValue(publishedEvent);
    renderDetailPage();

    expect(await screen.findByRole('button', { name: EXPORT_BUTTON_NAME })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: MONITOR_BUTTON_NAME })).not.toBeInTheDocument();
  });
});
