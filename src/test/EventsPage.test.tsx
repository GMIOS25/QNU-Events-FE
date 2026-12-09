import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { EventsPage } from '../features/events/EventsPage';
import * as eventsApi from '../api/events';
import type { EventSummary, Page } from '../features/events/types';

vi.mock('../api/events', () => ({
  fetchEvents: vi.fn(),
}));

vi.mock('../features/auth/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'student-1', roles: ['STUDENT'], classId: 'k49-cntt1' },
    hasRole: (role: string) => role === 'STUDENT',
  }),
}));

function renderEventsPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <EventsPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('EventsPage component [QE-31]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const mockEvents: EventSummary[] = [
    {
      id: 'evt-1',
      title: 'Hội thảo Trí tuệ Nhân tạo',
      location: 'Hội trường B',
      startAt: '2026-11-25T09:00:00Z',
      endAt: '2026-11-25T11:00:00Z',
      quotaTotal: 100,
      registeredCount: 40,
      remainingQuota: 60,
      registrationOpen: true,
      attendanceOpen: false,
      myRegistrationStatus: null,
      status: 'PUBLISHED',
      activityType: 'Hội thảo học thuật',
      activityPoints: 10,
    },
    {
      id: 'evt-2',
      title: 'Ngày hội Hiến máu Tình nguyện',
      location: 'Sân trường',
      startAt: '2026-11-28T07:30:00Z',
      endAt: '2026-11-28T11:30:00Z',
      quotaTotal: 50,
      registeredCount: 50,
      remainingQuota: 0,
      registrationOpen: false,
      attendanceOpen: false,
      myRegistrationStatus: 'REGISTERED',
      status: 'PUBLISHED',
      activityType: 'Tình nguyện xã hội',
      activityPoints: 15,
    },
  ];

  it('renders published events with quota, points and registration status (AC1, AC5)', async () => {
    const pageResponse: Page<EventSummary> = {
      content: mockEvents,
      totalElements: 2,
      totalPages: 1,
      size: 12,
      number: 0,
    };
    vi.mocked(eventsApi.fetchEvents).mockResolvedValueOnce(pageResponse);

    renderEventsPage();

    // Check titles
    expect(await screen.findByText('Hội thảo Trí tuệ Nhân tạo')).toBeInTheDocument();
    expect(screen.getByText('Ngày hội Hiến máu Tình nguyện')).toBeInTheDocument();

    // Check activity type and points
    expect(screen.getByText('+10 đ • Hội thảo học thuật')).toBeInTheDocument();
    expect(screen.getByText('+15 đ • Tình nguyện xã hội')).toBeInTheDocument();

    // Check quota info
    expect(screen.getByText('40/100 suất (còn 60 chỗ)')).toBeInTheDocument();
    expect(screen.getByText('50/50 suất (còn 0 chỗ)')).toBeInTheDocument();

    // Check registration status
    expect(screen.getByText('Đang mở đăng ký')).toBeInTheDocument();
    expect(screen.getByText('✓ Bạn đã giữ chỗ')).toBeInTheDocument();
  });

  it('renders WAITING_LIST status label on event card footer [QE-126]', async () => {
    const waitlistEvent: EventSummary = {
      ...mockEvents[1],
      id: 'evt-wait',
      title: 'Workshop Cloud Native',
      myRegistrationStatus: 'WAITING_LIST',
    };
    const pageResponse: Page<EventSummary> = {
      content: [waitlistEvent],
      totalElements: 1,
      totalPages: 1,
      size: 12,
      number: 0,
    };
    vi.mocked(eventsApi.fetchEvents).mockResolvedValueOnce(pageResponse);

    renderEventsPage();

    expect(await screen.findByText('Workshop Cloud Native')).toBeInTheDocument();
    expect(screen.getByText('⏳ Đang trong danh sách chờ')).toBeInTheDocument();
  });

  it('renders waitlist-open footer label when quota is full within registration window and closed label when closed early or expired', async () => {
    const futureDeadline = new Date(Date.now() + 86_400_000).toISOString();
    const pastDeadline = new Date(Date.now() - 86_400_000).toISOString();

    const fullOpenWaitlistByFlag: EventSummary = {
      ...mockEvents[1],
      id: 'evt-full-flag',
      title: 'Sự kiện hết suất còn mở flag',
      myRegistrationStatus: null,
      remainingQuota: 0,
      registrationOpen: true,
    };
    const fullOpenWaitlistByDeadline: EventSummary = {
      ...mockEvents[1],
      id: 'evt-full-deadline',
      title: 'Sự kiện hết suất còn hạn',
      myRegistrationStatus: null,
      remainingQuota: 0,
      registrationOpen: false,
      registrationDeadline: futureDeadline,
    };
    const fullClosedEarly: EventSummary = {
      ...mockEvents[1],
      id: 'evt-full-closed-early',
      title: 'Sự kiện đóng sớm',
      myRegistrationStatus: null,
      remainingQuota: 0,
      registrationOpen: false,
      registrationClosedEarly: true,
      registrationDeadline: futureDeadline,
    };
    const fullExpired: EventSummary = {
      ...mockEvents[1],
      id: 'evt-full-expired',
      title: 'Sự kiện hết hạn',
      myRegistrationStatus: null,
      remainingQuota: 0,
      registrationOpen: false,
      registrationDeadline: pastDeadline,
    };

    const pageResponse: Page<EventSummary> = {
      content: [fullOpenWaitlistByFlag, fullOpenWaitlistByDeadline, fullClosedEarly, fullExpired],
      totalElements: 4,
      totalPages: 1,
      size: 12,
      number: 0,
    };
    vi.mocked(eventsApi.fetchEvents).mockResolvedValueOnce(pageResponse);

    renderEventsPage();

    expect(await screen.findByText('Sự kiện hết suất còn mở flag')).toBeInTheDocument();
    expect(screen.getAllByText('Hết suất · Mở hàng chờ')).toHaveLength(2);
    expect(screen.getAllByText('Đã đóng đăng ký')).toHaveLength(2);
  });

  it('filters events by activityType and resets filters (AC3)', async () => {
    const pageResponse: Page<EventSummary> = {
      content: [mockEvents[0]],
      totalElements: 1,
      totalPages: 1,
      size: 12,
      number: 0,
    };
    vi.mocked(eventsApi.fetchEvents).mockResolvedValue(pageResponse);

    renderEventsPage();

    expect(await screen.findByText('Hội thảo Trí tuệ Nhân tạo')).toBeInTheDocument();

    // Verify COMMON_ACTIVITY_TYPES includes default activity type 'Hội thảo khoa học'
    const select = screen.getByLabelText(/Loại hoạt động/i);
    expect(screen.getByRole('option', { name: 'Hội thảo khoa học' })).toBeInTheDocument();

    // Change activity type filter
    fireEvent.change(select, { target: { value: 'Hội thảo học thuật' } });

    expect(eventsApi.fetchEvents).toHaveBeenCalledWith(
      expect.objectContaining({
        activityType: 'Hội thảo học thuật',
        page: 0,
      })
    );

    // Reset button should appear
    const resetButton = screen.getByRole('button', { name: /Đặt lại/i });
    expect(resetButton).toBeInTheDocument();
    fireEvent.click(resetButton);

    expect(eventsApi.fetchEvents).toHaveBeenCalledWith(
      expect.objectContaining({
        activityType: undefined,
        page: 0,
      })
    );
  });

  it('displays empty state when no events match filters', async () => {
    const emptyResponse: Page<EventSummary> = {
      content: [],
      totalElements: 0,
      totalPages: 0,
      size: 12,
      number: 0,
    };
    vi.mocked(eventsApi.fetchEvents).mockResolvedValueOnce(emptyResponse);

    renderEventsPage();

    expect(await screen.findByText(/Chưa có sự kiện dành cho lớp bạn/i)).toBeInTheDocument();
  });

  it('supports pagination controls when totalPages > 1', async () => {
    const pagedResponse: Page<EventSummary> = {
      content: [mockEvents[0]],
      totalElements: 25,
      totalPages: 3,
      size: 12,
      number: 0,
    };
    vi.mocked(eventsApi.fetchEvents).mockResolvedValue(pagedResponse);

    renderEventsPage();

    expect(await screen.findByText(/Trang/)).toBeInTheDocument();
    const nextButton = screen.getByRole('button', { name: /Sau/i });
    const prevButton = screen.getByRole('button', { name: /Trước/i });

    expect(prevButton).toBeDisabled();
    expect(nextButton).not.toBeDisabled();

    fireEvent.click(nextButton);
    expect(eventsApi.fetchEvents).toHaveBeenCalledWith(
      expect.objectContaining({
        page: 1,
      })
    );
  });
});

