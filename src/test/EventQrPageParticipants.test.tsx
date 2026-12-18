import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { EventQrPage } from '../features/events/EventQrPage';
import * as eventsApi from '../api/events';
import type { EventDetail, EventParticipantItem, EventParticipantsPage } from '../features/events/types';

const EVENT_ID = 'evt-qr-75';
const QR_TOKEN = 'qr1.evt-qr-75.100.validsig';
const QR_EPOCH = 100;
const ROTATION_SECONDS = 10;
const VALID_SECONDS = 8;
const MS_PER_SECOND = 1000;
const PAGE_SIZE = 20;
const FIRST_PAGE = 0;
const CHECKED_IN_COUNT = 12;
const PENDING_COUNT = 1;
const QR_GRACE_SECONDS = 3;
const QUOTA_TOTAL = 100;
const REGISTERED_COUNT = 40;
const REMAINING_QUOTA = 60;
const ACTIVITY_POINTS = 5;
const PEOPLE_HOLDING_A_SEAT = 38;
const PEOPLE_WAITING = 2;
const SUMMARY_NAME = 'Tổng quan người tham gia';
const TOGGLE_NAME = 'Theo dõi người tham gia';
const CLOSE_NAME = 'Đóng bảng theo dõi';
const PERSON_NAME = 'Nguyễn Văn A';
const EPOCH_TEXT = 'Epoch #100';

const mockEvent: EventDetail = {
  id: EVENT_ID,
  title: 'Hội thảo QR',
  location: 'Hội trường A',
  startAt: '2026-12-18T08:00:00Z',
  endAt: '2026-12-18T11:00:00Z',
  registrationDeadline: '2026-12-17T23:59:59Z',
  attendanceOpenAt: '2026-12-18T07:45:00Z',
  attendanceCloseAt: '2026-12-18T11:15:00Z',
  attendanceMethod: 'DYNAMIC_QR',
  qrRotationSeconds: ROTATION_SECONDS,
  qrGraceSeconds: QR_GRACE_SECONDS,
  quotaTotal: QUOTA_TOTAL,
  registeredCount: REGISTERED_COUNT,
  remainingQuota: REMAINING_QUOTA,
  registrationOpen: false,
  attendanceOpen: true,
  status: 'PUBLISHED',
  activityType: 'Workshop',
  activityPoints: ACTIVITY_POINTS,
  ownerId: 'owner-1',
  audienceClassIds: ['cls-1'],
  version: 1,
};

const participant: EventParticipantItem = {
  studentId: 'sv-1',
  studentCode: 'SV001',
  fullName: PERSON_NAME,
  className: 'K49CNTT1',
  status: 'REGISTERED',
  attendanceStatus: 'ACCEPTED',
  attendanceMethod: 'DYNAMIC_QR',
  attendanceAt: '2026-12-18T01:02:03Z',
  registeredAt: '2026-12-10T01:00:00Z',
};

const participantsPage: EventParticipantsPage = {
  content: [participant],
  totalElements: 1,
  totalPages: 1,
  size: PAGE_SIZE,
  number: FIRST_PAGE,
  counters: {
    registered: PEOPLE_HOLDING_A_SEAT,
    waitingList: PEOPLE_WAITING,
    checkedIn: CHECKED_IN_COUNT,
    pendingEvidence: PENDING_COUNT,
  },
};

function renderQrPage(): void {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[`/events/${EVENT_ID}/qr`]}>
        <Routes>
          <Route path="/events/:id/qr" element={<EventQrPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

function checkedInCounter(): string | null {
  const summary = screen.getByRole('region', { name: SUMMARY_NAME });
  return within(summary).getByText('Đã điểm danh').nextElementSibling?.textContent ?? null;
}

describe('EventQrPage with the participants monitor [QE-75]', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(eventsApi, 'fetchEvent').mockResolvedValue(mockEvent);
    vi.spyOn(eventsApi, 'fetchEventQr').mockResolvedValue({
      token: QR_TOKEN,
      epoch: QR_EPOCH,
      validUntil: new Date(Date.now() + VALID_SECONDS * MS_PER_SECOND).toISOString(),
      rotationSeconds: ROTATION_SECONDS,
      serverTime: new Date().toISOString(),
    });
    vi.spyOn(eventsApi, 'fetchEventParticipants').mockResolvedValue(participantsPage);
  });

  it('asks for the participants as soon as the QR page opens, without hiding the QR code', async () => {
    renderQrPage();

    await waitFor(() => expect(checkedInCounter()).toBe(String(CHECKED_IN_COUNT)));
    expect(eventsApi.fetchEventParticipants).toHaveBeenCalledWith(EVENT_ID, {
      page: FIRST_PAGE,
      size: PAGE_SIZE,
    });
    expect(screen.getByText((content) => content.includes(EPOCH_TEXT))).toBeInTheDocument();
    expect(screen.getByText(QR_TOKEN)).toBeInTheDocument();
  });

  it('opens the roster from the summary strip and closes it without disturbing the QR code', async () => {
    renderQrPage();
    await waitFor(() => expect(checkedInCounter()).toBe(String(CHECKED_IN_COUNT)));

    fireEvent.click(screen.getByRole('button', { name: TOGGLE_NAME }));

    const table = await screen.findByRole('table', { name: 'Danh sách người tham gia' });
    expect(within(table).getByText(PERSON_NAME)).toBeInTheDocument();
    expect(screen.getByText(QR_TOKEN)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: CLOSE_NAME }));

    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByText(QR_TOKEN)).toBeInTheDocument();
    expect(checkedInCounter()).toBe(String(CHECKED_IN_COUNT));
  });
});
