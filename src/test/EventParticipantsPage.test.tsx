import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiErrorException } from '../api/client';
import { EventParticipantsPage } from '../features/events/EventParticipantsPage';
import * as eventsApi from '../api/events';
import type {
  EventDetail,
  EventParticipantItem,
  EventParticipantsPage as ParticipantsPage,
} from '../features/events/types';

vi.mock('../api/events', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/events')>();
  return {
    ...actual,
    fetchEvent: vi.fn(),
    fetchEventQr: vi.fn(),
    fetchEventParticipants: vi.fn(),
  };
});

type AttendanceMethod = EventDetail['attendanceMethod'];

const EVENT_ID = 'evt-218';
const EVENT_TITLE = 'Hội thảo An toàn Thông tin';
const PERSON_NAME = 'Nguyễn Văn A';
const SUMMARY_NAME = 'Tổng quan người tham gia';
const TOGGLE_NAME = 'Theo dõi người tham gia';
const CLOSE_NAME = 'Đóng bảng theo dõi';
const TABLE_NAME = 'Danh sách người tham gia';
const BACK_LINK_NAME = 'Quay lại chi tiết';
const QR_SCREEN_LINK_NAME = 'Màn hình chiếu QR';
const RETRY_BUTTON_NAME = 'Thử lại';
const EXPORT_BUTTON_NAME = 'Xuất báo cáo';
const QR_SCAN_HEADING = 'Quét mã QR bằng ứng dụng QNU-Events';
const DETAIL_PAGE_TEXT = 'Trang chi tiết sự kiện';
const QR_PAGE_TEXT = 'Trang mã QR';
const NOT_FOUND_MESSAGE = 'Không tìm thấy sự kiện hoặc bạn không phải chủ sự kiện này.';
const UNAVAILABLE_MESSAGE = 'Không tải được thông tin sự kiện.';
const LOADING_TEXT = 'Đang tải thông tin sự kiện…';
const HTTP_FORBIDDEN = 403;
const HTTP_SERVER_ERROR = 500;
const ONE_REQUEST = 1;
const TWO_REQUESTS = 2;
const CALLS_WITH_AUTO_RETRY_AND_MANUAL_RETRY = 3;
// Khoảng chờ mặc định trước khi một truy vấn bị lỗi được hỏi lại.
const RETRY_DELAY_MS = 1000;
const RETRIES_TO_SKIP = 3;
const LONGER_THAN_RETRY_DELAY_MS = RETRY_DELAY_MS * RETRIES_TO_SKIP;
// Thông báo sau một lần đổi trạng thái đến trễ một nhịp, và với timer giả chỉ hiện ra khi thời gian tiến, nên mỗi lần tua xong phải dọn thêm.
const SETTLE_STEP_MS = 1;
const FORBIDDEN_MESSAGE = 'Bạn không có quyền xem sự kiện này.';
const NETWORK_ERROR_MESSAGE = 'Failed to fetch';
const SERVER_ERROR_BODY = { code: 'INTERNAL_ERROR', message: 'Thông báo từ server.' };
const CLIENT_ERROR_BODY = { code: 'REFUSED', message: 'Thông báo từ server.' };
const CHECKED_IN_LABEL = 'Đã điểm danh';
const PAGE_SIZE = 20;
const FIRST_PAGE = 0;
const CHECKED_IN_COUNT = 12;
const PENDING_COUNT = 1;
const PEOPLE_HOLDING_A_SEAT = 38;
const PEOPLE_WAITING = 2;
const TOTAL_ELEMENTS = 1;
const TOTAL_PAGES = 1;
const HTTP_NOT_FOUND = 404;
const FIXTURE_QR_ROTATION_SECONDS = 10;
const FIXTURE_QR_GRACE_SECONDS = 3;
const FIXTURE_QUOTA_TOTAL = 100;
const FIXTURE_REGISTERED_COUNT = 40;
const FIXTURE_REMAINING_QUOTA = 60;
const FIXTURE_ACTIVITY_POINTS = 5;
const FIXTURE_VERSION = 1;

// Server trả danh sách người tham gia cho mọi phương thức điểm danh (A-QE75-01).
const METHODS_WITHOUT_QR_SCREEN: readonly AttendanceMethod[] = ['GPS', 'EVIDENCE'];

const methodText: Readonly<Record<AttendanceMethod, string>> = {
  DYNAMIC_QR: 'mã QR động',
  GPS: 'định vị GPS',
  EVIDENCE: 'minh chứng',
};

const eventOf = (attendanceMethod: AttendanceMethod): EventDetail => ({
  id: EVENT_ID,
  title: EVENT_TITLE,
  location: 'Hội trường A',
  startAt: '2026-12-24T01:00:00Z',
  endAt: '2026-12-24T04:00:00Z',
  registrationDeadline: '2026-12-23T16:59:59Z',
  attendanceOpenAt: '2026-12-24T00:45:00Z',
  attendanceCloseAt: '2026-12-24T04:15:00Z',
  attendanceMethod,
  qrRotationSeconds: FIXTURE_QR_ROTATION_SECONDS,
  qrGraceSeconds: FIXTURE_QR_GRACE_SECONDS,
  quotaTotal: FIXTURE_QUOTA_TOTAL,
  registeredCount: FIXTURE_REGISTERED_COUNT,
  remainingQuota: FIXTURE_REMAINING_QUOTA,
  registrationOpen: false,
  attendanceOpen: true,
  status: 'PUBLISHED',
  activityType: 'Workshop',
  activityPoints: FIXTURE_ACTIVITY_POINTS,
  ownerId: 'owner-1',
  audienceClassIds: ['cls-1'],
  version: FIXTURE_VERSION,
});

const participant: EventParticipantItem = {
  studentId: 'sv-1',
  studentCode: 'SV001',
  fullName: PERSON_NAME,
  className: 'K49CNTT1',
  status: 'REGISTERED',
  attendanceStatus: 'ACCEPTED',
  attendanceMethod: 'GPS',
  attendanceAt: '2026-12-24T01:02:03Z',
  registeredAt: '2026-12-10T01:00:00Z',
};

const participantsPage: ParticipantsPage = {
  content: [participant],
  totalElements: TOTAL_ELEMENTS,
  totalPages: TOTAL_PAGES,
  size: PAGE_SIZE,
  number: FIRST_PAGE,
  counters: {
    registered: PEOPLE_HOLDING_A_SEAT,
    waitingList: PEOPLE_WAITING,
    checkedIn: CHECKED_IN_COUNT,
    pendingEvidence: PENDING_COUNT,
  },
};

function renderParticipantsPage(): QueryClient {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[`/events/${EVENT_ID}/participants`]}>
        <Routes>
          <Route path="/events/:id/participants" element={<EventParticipantsPage />} />
          <Route path="/events/:id" element={<div>{DETAIL_PAGE_TEXT}</div>} />
          <Route path="/events/:id/qr" element={<div>{QR_PAGE_TEXT}</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
  return queryClient;
}

function checkedInCounter(): string | null {
  const summary = screen.getByRole('region', { name: SUMMARY_NAME });
  return within(summary).getByText(CHECKED_IN_LABEL).nextElementSibling?.textContent ?? null;
}

const serverError = (): ApiErrorException => new ApiErrorException(HTTP_SERVER_ERROR, SERVER_ERROR_BODY);
const clientError = (status: number): ApiErrorException =>
  new ApiErrorException(status, CLIENT_ERROR_BODY);
const networkError = (): Error => new TypeError(NETWORK_ERROR_MESSAGE);

async function settle(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(SETTLE_STEP_MS);
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(SETTLE_STEP_MS);
  });
}

async function advance(milliseconds: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(milliseconds);
  });
  await settle();
}

const RETRYABLE_FAILURES: readonly (readonly [string, () => Error])[] = [
  ['a server error', serverError],
  ['a network failure', networkError],
];

afterEach(() => {
  vi.useRealTimers();
});

describe('EventParticipantsPage [QE-218]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(eventsApi.fetchEventParticipants).mockResolvedValue(participantsPage);
  });

  it.each(METHODS_WITHOUT_QR_SCREEN)(
    'asks for the participants of a %s event and never asks for a QR code',
    async (attendanceMethod) => {
      vi.mocked(eventsApi.fetchEvent).mockResolvedValue(eventOf(attendanceMethod));
      renderParticipantsPage();

      await waitFor(() => expect(checkedInCounter()).toBe(String(CHECKED_IN_COUNT)));
      expect(screen.queryByText(LOADING_TEXT)).not.toBeInTheDocument();
      expect(eventsApi.fetchEventParticipants).toHaveBeenCalledWith(EVENT_ID, {
        page: FIRST_PAGE,
        size: PAGE_SIZE,
      });
      expect(eventsApi.fetchEventQr).not.toHaveBeenCalled();
      expect(screen.queryByText(QR_SCAN_HEADING)).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: QR_SCREEN_LINK_NAME })).not.toBeInTheDocument();
      expect(
        screen.getByText(`Sự kiện này điểm danh bằng ${methodText[attendanceMethod]}`)
      ).toBeInTheDocument();
    }
  );

  it('offers the QR screen when the event checks attendance with QR codes', async () => {
    vi.mocked(eventsApi.fetchEvent).mockResolvedValue(eventOf('DYNAMIC_QR'));
    renderParticipantsPage();

    const qrScreenLink = await screen.findByRole('link', { name: QR_SCREEN_LINK_NAME });
    expect(qrScreenLink).toHaveAttribute('href', `/events/${EVENT_ID}/qr`);
    expect(eventsApi.fetchEventQr).not.toHaveBeenCalled();
    expect(
      screen.getByText(`Sự kiện này điểm danh bằng ${methodText.DYNAMIC_QR}`)
    ).toBeInTheDocument();

    fireEvent.click(qrScreenLink);

    expect(await screen.findByText(QR_PAGE_TEXT)).toBeInTheDocument();
  });

  it('links back to the event detail page', async () => {
    vi.mocked(eventsApi.fetchEvent).mockResolvedValue(eventOf('GPS'));
    renderParticipantsPage();

    fireEvent.click(await screen.findByRole('link', { name: BACK_LINK_NAME }));

    expect(await screen.findByText(DETAIL_PAGE_TEXT)).toBeInTheDocument();
  });

  it('opens and closes the roster from the summary strip', async () => {
    vi.mocked(eventsApi.fetchEvent).mockResolvedValue(eventOf('EVIDENCE'));
    renderParticipantsPage();
    await screen.findByRole('heading', { name: EVENT_TITLE });

    fireEvent.click(screen.getByRole('button', { name: TOGGLE_NAME }));

    const table = await screen.findByRole('table', { name: TABLE_NAME });
    expect(within(table).getByText(PERSON_NAME)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: CLOSE_NAME }));

    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(checkedInCounter()).toBe(String(CHECKED_IN_COUNT));
  });

  it('shows a loading note until the event is known and does not ask for participants yet', async () => {
    vi.mocked(eventsApi.fetchEvent).mockReturnValue(new Promise(() => undefined));
    renderParticipantsPage();

    expect(await screen.findByText(LOADING_TEXT)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: SUMMARY_NAME })).not.toBeInTheDocument();
    expect(eventsApi.fetchEventParticipants).not.toHaveBeenCalled();
  });

  it('opens the roster export from the participants page', async () => {
    vi.mocked(eventsApi.fetchEvent).mockResolvedValue(eventOf('GPS'));
    renderParticipantsPage();
    await screen.findByRole('heading', { name: EVENT_TITLE });

    fireEvent.click(screen.getByRole('button', { name: TOGGLE_NAME }));
    fireEvent.click(await screen.findByRole('button', { name: EXPORT_BUTTON_NAME }));

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(EVENT_TITLE);
  });

  it.each<[number, string]>([
    [HTTP_FORBIDDEN, FORBIDDEN_MESSAGE],
    [HTTP_NOT_FOUND, NOT_FOUND_MESSAGE],
  ])('stops asking and explains when the server answers %s', async (status, message) => {
    vi.useFakeTimers();
    vi.mocked(eventsApi.fetchEvent).mockRejectedValue(clientError(status));
    renderParticipantsPage();
    await settle();

    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(screen.queryByText(LOADING_TEXT)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: RETRY_BUTTON_NAME })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: SUMMARY_NAME })).not.toBeInTheDocument();
    expect(eventsApi.fetchEventParticipants).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: BACK_LINK_NAME })).toHaveAttribute(
      'href',
      `/events/${EVENT_ID}`
    );

    await advance(LONGER_THAN_RETRY_DELAY_MS);

    expect(eventsApi.fetchEvent).toHaveBeenCalledTimes(ONE_REQUEST);
  });

  it.each(RETRYABLE_FAILURES)(
    'asks once more by itself after %s, then offers a retry',
    async (_, failure) => {
      vi.useFakeTimers();
      vi.mocked(eventsApi.fetchEvent)
        .mockRejectedValueOnce(failure())
        .mockRejectedValueOnce(failure())
        .mockResolvedValue(eventOf('GPS'));
      renderParticipantsPage();
      await settle();

      // Trong lúc chờ hỏi lại vẫn hiện ghi chú đang tải; thông báo lỗi chỉ hiện khi lần hỏi lại cũng thất bại.
      expect(eventsApi.fetchEvent).toHaveBeenCalledTimes(ONE_REQUEST);
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(screen.getByText(LOADING_TEXT)).toBeInTheDocument();

      await advance(RETRY_DELAY_MS);

      expect(eventsApi.fetchEvent).toHaveBeenCalledTimes(TWO_REQUESTS);
      expect(screen.getByRole('alert')).toHaveTextContent(UNAVAILABLE_MESSAGE);
      expect(screen.queryByText(LOADING_TEXT)).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: RETRY_BUTTON_NAME }));
      await settle();

      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(checkedInCounter()).toBe(String(CHECKED_IN_COUNT));
      expect(eventsApi.fetchEvent).toHaveBeenCalledTimes(CALLS_WITH_AUTO_RETRY_AND_MANUAL_RETRY);
    }
  );

  it('keeps the monitor when a background refresh of the event fails', async () => {
    vi.mocked(eventsApi.fetchEvent).mockResolvedValue(eventOf('GPS'));
    const queryClient = renderParticipantsPage();
    await waitFor(() => expect(checkedInCounter()).toBe(String(CHECKED_IN_COUNT)));

    vi.mocked(eventsApi.fetchEvent).mockRejectedValueOnce(clientError(HTTP_NOT_FOUND));
    // Làm mới sự kiện trong nền, như khi cửa sổ nhận lại tiêu điểm hoặc dữ liệu bị đánh dấu là cũ.
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ['event'] });
    });

    await waitFor(() => expect(eventsApi.fetchEvent).toHaveBeenCalledTimes(TWO_REQUESTS));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText(LOADING_TEXT)).not.toBeInTheDocument();
    expect(checkedInCounter()).toBe(String(CHECKED_IN_COUNT));
  });

  it('shows GPS suspicious warning details in the participants roster for a GPS event [QE-226]', async () => {
    vi.mocked(eventsApi.fetchEvent).mockResolvedValue({
      ...eventOf('GPS'),
      allowedRadiusMeters: 75,
    });
    vi.mocked(eventsApi.fetchEventParticipants).mockResolvedValue({
      ...participantsPage,
      content: [
        {
          ...participant,
          studentId: 'sv-gps-1',
          fullName: 'Đỗ GPS Bất Thường',
          attendanceMethod: 'GPS',
          suspiciousFlag: true,
          suspiciousReason: 'LOW_GPS_ACCURACY',
          checkinDistanceMeters: 58.4,
          gpsAccuracyMeters: 160,
        },
        {
          ...participant,
          studentId: 'sv-gps-2',
          fullName: 'Ngô GPS Hợp Lệ',
          attendanceMethod: 'GPS',
          suspiciousFlag: false,
          checkinDistanceMeters: 15,
          gpsAccuracyMeters: 10,
        },
      ],
      totalElements: 2,
    });

    renderParticipantsPage();
    await screen.findByRole('heading', { name: EVENT_TITLE });
    expect(screen.getByText(/Bán kính cho phép:\s*75\s*m/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: TOGGLE_NAME }));
    const table = await screen.findByRole('table', { name: TABLE_NAME });
    const rows = within(table).getAllByRole('row');
    const [, suspiciousRow, normalRow] = rows;

    expect(within(suspiciousRow).getByText('Vị trí cần kiểm tra')).toBeInTheDocument();
    expect(within(suspiciousRow).getByText(/58\.4\s*m/)).toBeInTheDocument();
    expect(within(suspiciousRow).getByText(/160\s*m/)).toBeInTheDocument();
    expect(within(suspiciousRow).getByText(/LOW_GPS_ACCURACY|Độ chính xác GPS thấp/i)).toBeInTheDocument();
    expect(within(normalRow).queryByText('Vị trí cần kiểm tra')).not.toBeInTheDocument();
  });
});
