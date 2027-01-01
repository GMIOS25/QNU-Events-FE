import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  EventParticipantsMonitor,
  PARTICIPANTS_REFRESH_INTERVAL_MS,
} from '../features/events/EventParticipantsMonitor';
import * as eventsApi from '../api/events';
import { ApiErrorException } from '../api/client';
import { formatTime } from '../lib/time';
import monitorSource from '../features/events/EventParticipantsMonitor.tsx?raw';
import type {
  EventParticipantItem,
  EventParticipantsPage,
  EventParticipantsQuery,
  ParticipantCounters,
} from '../features/events/types';

const EVENT_ID = 'evt-75-1';
const OTHER_EVENT_ID = 'evt-75-2';
const HTTP_FORBIDDEN = 403;
const HTTP_NOT_FOUND = 404;
const HTTP_SERVER_ERROR = 500;
const FIRST_PAGE = 0;
const SECOND_PAGE = 1;
const FIRST_PAGE_NUMBER = 1;
const SECOND_PAGE_NUMBER = 2;
const LAST_PAGE_NUMBER = 3;
const SINGLE_PAGE = 1;
const PAGE_SIZE = 20;
const TOTAL_PAGES = 3;
const TOTAL_ELEMENTS = 45;
const REGISTERED_COUNT = 38;
const WAITING_COUNT = 2;
const CHECKED_IN_COUNT = 12;
const CHECKED_IN_LATER_COUNT = 13;
const PENDING_COUNT = 1;
const WAIT_ORDER = 3;
const HEADER_ROWS = 1;
const PEOPLE = 3;
const EMPTY_DETAIL_LINES = 1;
const CALLS_AFTER_LOAD = 1;
const CALLS_AFTER_ONE_POLL = 2;
const CALLS_AFTER_TWO_POLLS = 3;
const RETRY_DELAY_MS = 1000;
const POLLS_TO_SKIP = 3;
const SEARCH_WAIT_MS = 1500;
const LONGER_THAN_DEBOUNCE_MS = 500;
const BRIEF_WAIT_MS = 5;
const EMPTY_CELL = '—';
const SUMMARY_NAME = 'Tổng quan người tham gia';
const PANEL_NAME = 'Người tham gia';
const TOGGLE_NAME = 'Theo dõi người tham gia';
const CLOSE_NAME = 'Đóng bảng theo dõi';
const RETRY_NAME = 'Thử lại';
const REFRESH_NAME = 'Làm mới danh sách';
const TABLE_NAME = 'Danh sách người tham gia';
const SEARCH_NAME = 'Tìm theo MSSV hoặc họ tên';
const STATUS_FILTER_NAME = 'Trạng thái đăng ký';
const ATTENDANCE_FILTER_NAME = 'Trạng thái điểm danh';
const PREVIOUS_PAGE_NAME = 'Trang trước';
const NEXT_PAGE_NAME = 'Trang sau';
const FIRST_PAGE_BUTTON_NAME = 'Về trang đầu';
const FORBIDDEN_MESSAGE = 'Bạn không có quyền xem danh sách người tham gia.';
const NOT_FOUND_MESSAGE = 'Không tìm thấy sự kiện hoặc bạn không phải chủ sự kiện này.';
const UNAVAILABLE_MESSAGE = 'Không tải được danh sách người tham gia.';
const STALE_MESSAGE = 'Chưa cập nhật được';
const LOADING_SUMMARY_TEXT = 'Đang tải số liệu…';
const QR_PLACEHOLDER = 'Mã QR dự phòng';
const EPOCH_LABEL = 'Cập nhật lúc 08:00';
// Hai mốc cách nhau 45 giây và khác phút, không trùng nhãn của mốc 0 để phân biệt được trong nhãn chỉ ghi giờ và phút.
const FIRST_ANSWER_AT = '2026-12-23T01:13:20Z';
const LATER_ANSWER_AT = '2026-12-23T01:14:05Z';
const UPDATE_LABEL_PREFIX = 'Cập nhật lúc';
const EFFECT_START = 'useEffect(() => {';
// Effect kết thúc bằng `}, [deps]);` nên dấu đóng luôn là `]);` dù danh sách deps rỗng hay không.
const EFFECT_END = ']);';
const SETTER_CALL = 'setLastLoaded(';
// Một khai báo không có dấu `(` nên chuỗi `setLastLoaded(` chỉ xuất hiện ở lời gọi: có một lời gọi thì chuỗi bị cắt thành hai phần.
const PARTS_AROUND_ONE_CALL = 2;
const updateLabelAt = (instant: string): string =>
  `${UPDATE_LABEL_PREFIX} ${formatTime(new Date(instant))}`;
const isUpdateLabel = (content: string): boolean => content.startsWith(UPDATE_LABEL_PREFIX);

const updateLabelText = (container: HTMLElement): string | undefined =>
  [...container.querySelectorAll('p')]
    .map((paragraph) => paragraph.textContent ?? '')
    .find(isUpdateLabel);

// Ghi lại mọi nhãn "Cập nhật lúc …" từng xuất hiện, kể cả nhãn chỉ hiện trong một lần commit rồi bị thay.
// Nhãn bị thay lấy từ bản ghi của MutationObserver nên không phụ thuộc hai lần commit có bị gộp trong một lượt báo hay không.
function watchUpdateLabels(container: HTMLElement): string[] {
  const shown: string[] = [];
  const remember = (label: string): void => {
    if (shown[shown.length - 1] !== label) shown.push(label);
  };
  const record = (mutations: MutationRecord[]): void => {
    mutations.forEach((mutation) => {
      if (typeof mutation.oldValue === 'string' && isUpdateLabel(mutation.oldValue)) {
        remember(mutation.oldValue);
      }
    });
    const current = updateLabelText(container);
    if (current !== undefined) remember(current);
  };
  new MutationObserver(record).observe(container, {
    subtree: true,
    childList: true,
    characterData: true,
    characterDataOldValue: true,
  });
  return shown;
}

function participant(overrides: Partial<EventParticipantItem> = {}): EventParticipantItem {
  return {
    studentId: 'sv-1',
    studentCode: 'SV001',
    fullName: 'Nguyễn Văn A',
    className: 'K49CNTT1',
    status: 'REGISTERED',
    attendanceStatus: 'ACCEPTED',
    attendanceMethod: 'DYNAMIC_QR',
    attendanceAt: '2026-12-18T01:02:03Z',
    registeredAt: '2026-12-10T01:00:00Z',
    ...overrides,
  };
}

function countersWith(overrides: Partial<ParticipantCounters> = {}): ParticipantCounters {
  return {
    registered: REGISTERED_COUNT,
    waitingList: WAITING_COUNT,
    checkedIn: CHECKED_IN_COUNT,
    pendingEvidence: PENDING_COUNT,
    ...overrides,
  };
}

function pageOf(
  content: EventParticipantItem[],
  overrides: Partial<EventParticipantsPage> = {}
): EventParticipantsPage {
  return {
    content,
    totalElements: content.length,
    totalPages: 1,
    size: PAGE_SIZE,
    number: FIRST_PAGE,
    counters: countersWith(),
    ...overrides,
  };
}

function pageLine(page: number): string {
  return `${TOTAL_ELEMENTS} người · Trang ${page} / ${TOTAL_PAGES}`;
}

// Mỗi lần được hỏi, server trả đúng trang được yêu cầu trong một danh sách ba trang.
function stubPagedRoster(): ReturnType<typeof vi.spyOn> {
  return vi.spyOn(eventsApi, 'fetchEventParticipants').mockImplementation(async (_eventId, query) =>
    pageOf([participant()], {
      number: query.page,
      totalPages: TOTAL_PAGES,
      totalElements: TOTAL_ELEMENTS,
    })
  );
}

const singlePersonPage = pageOf([participant()]);

// Cấu hình như `QueryClient` của ứng dụng (trừ số lần thử lại) để test phản ánh đúng hành vi thật.
function appLikeQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });
}

function monitorTree(queryClient: QueryClient, eventId: string): React.ReactElement {
  return (
    <QueryClientProvider client={queryClient}>
      <EventParticipantsMonitor eventId={eventId}>
        <p>{QR_PLACEHOLDER}</p>
      </EventParticipantsMonitor>
    </QueryClientProvider>
  );
}

function renderMonitor(): ReturnType<typeof render> {
  return render(monitorTree(appLikeQueryClient(), EVENT_ID));
}

function counterValue(label: string): string | null {
  const summary = screen.getByRole('region', { name: SUMMARY_NAME });
  return within(summary).getByText(label).nextElementSibling?.textContent ?? null;
}

function toggle(): HTMLElement {
  return screen.getByRole('button', { name: TOGGLE_NAME });
}

function lastQuery(): EventParticipantsQuery {
  const calls = vi.mocked(eventsApi.fetchEventParticipants).mock.calls;
  return calls[calls.length - 1][1];
}

// Thông báo sau một lần đổi trạng thái đến trễ một nhịp, và với timer giả chỉ hiện ra khi thời gian tiến, nên mỗi lần tua xong phải dọn thêm.
const SETTLE_STEP_MS = 1;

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

async function openRoster(): Promise<HTMLElement> {
  fireEvent.click(toggle());
  return screen.findByRole('table', { name: TABLE_NAME });
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('EventParticipantsMonitor: summary strip', () => {
  it('shows the four counters the server returned as soon as the page opens', async () => {
    vi.spyOn(eventsApi, 'fetchEventParticipants').mockResolvedValue(singlePersonPage);

    renderMonitor();

    await waitFor(() => expect(counterValue('Đã đăng ký')).toBe(String(REGISTERED_COUNT)));
    expect(counterValue('Danh sách chờ')).toBe(String(WAITING_COUNT));
    expect(counterValue('Đã điểm danh')).toBe(String(CHECKED_IN_COUNT));
    expect(counterValue('Chờ duyệt minh chứng')).toBe(String(PENDING_COUNT));
    expect(eventsApi.fetchEventParticipants).toHaveBeenCalledTimes(CALLS_AFTER_LOAD);
    expect(eventsApi.fetchEventParticipants).toHaveBeenCalledWith(EVENT_ID, {
      page: FIRST_PAGE,
      size: PAGE_SIZE,
    });
    expect(screen.getByText((content) => content.startsWith('Cập nhật lúc'))).toBeInTheDocument();
  });

  it('keeps the roster closed by default so student names stay off the projected screen', async () => {
    vi.spyOn(eventsApi, 'fetchEventParticipants').mockResolvedValue(singlePersonPage);

    renderMonitor();

    await waitFor(() => expect(counterValue('Đã đăng ký')).toBe(String(REGISTERED_COUNT)));
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByText('Nguyễn Văn A')).not.toBeInTheDocument();
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
  });

  it('opens the roster beside the QR code from the toggle and closes it from the panel', async () => {
    vi.spyOn(eventsApi, 'fetchEventParticipants').mockResolvedValue(singlePersonPage);

    renderMonitor();
    const table = await openRoster();

    expect(within(table).getByText('Nguyễn Văn A')).toBeInTheDocument();
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(QR_PLACEHOLDER)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: CLOSE_NAME }));

    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText(QR_PLACEHOLDER)).toBeInTheDocument();
  });

  it('returns keyboard focus to the toggle when the panel is closed', async () => {
    vi.spyOn(eventsApi, 'fetchEventParticipants').mockResolvedValue(singlePersonPage);

    renderMonitor();
    await openRoster();

    fireEvent.click(screen.getByRole('button', { name: CLOSE_NAME }));

    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(toggle()).toHaveFocus();
  });

  it('shows each person exactly as the server reported them', async () => {
    vi.spyOn(eventsApi, 'fetchEventParticipants').mockResolvedValue(
      pageOf([
        participant(),
        participant({
          studentId: 'sv-2',
          studentCode: null,
          fullName: 'Trần Thị B',
          className: null,
          attendanceStatus: 'PENDING',
          attendanceMethod: 'EVIDENCE',
        }),
        participant({
          studentId: 'sv-3',
          fullName: 'Lê Văn C',
          status: 'WAITING_LIST',
          waitOrder: WAIT_ORDER,
          attendanceStatus: 'NOT_CHECKED_IN',
          attendanceMethod: undefined,
          attendanceAt: undefined,
        }),
      ])
    );

    renderMonitor();
    const table = await openRoster();

    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(PEOPLE + HEADER_ROWS);
    const [, acceptedRow, pendingRow, waitingRow] = rows;
    expect(within(table).getAllByRole('columnheader').map((header) => header.textContent)).toEqual([
      'Sinh viên',
      'Đăng ký',
      'Điểm danh',
    ]);
    expect(within(acceptedRow).getByText('SV001 · K49CNTT1')).toBeInTheDocument();
    expect(within(acceptedRow).getByText('Đã đăng ký')).toBeInTheDocument();
    expect(within(acceptedRow).getByText('Đã điểm danh')).toBeInTheDocument();
    expect(within(acceptedRow).getByText((content) => content.includes('QR động'))).toBeInTheDocument();
    expect(within(pendingRow).getAllByText(EMPTY_CELL)).toHaveLength(EMPTY_DETAIL_LINES);
    expect(within(pendingRow).getByText('Chờ duyệt')).toBeInTheDocument();
    expect(within(pendingRow).queryByText('Đã điểm danh')).not.toBeInTheDocument();
    expect(within(waitingRow).getByText('Danh sách chờ')).toBeInTheDocument();
    expect(within(waitingRow).getByText(`Thứ tự chờ: ${WAIT_ORDER}`)).toBeInTheDocument();
    expect(within(waitingRow).getByText('Chưa điểm danh')).toBeInTheDocument();
  });

  it('shows amber GPS suspicious warning badge and details only when suspiciousFlag is true [QE-226]', async () => {
    vi.spyOn(eventsApi, 'fetchEventParticipants').mockResolvedValue(
      pageOf([
        participant({
          studentId: 'sv-gps-suspicious',
          fullName: 'Phạm Nghi Ngờ',
          attendanceMethod: 'GPS',
          suspiciousFlag: true,
          suspiciousReason: 'LOW_GPS_ACCURACY',
          checkinDistanceMeters: 42.5,
          gpsAccuracyMeters: 135,
        }),
        participant({
          studentId: 'sv-gps-clean',
          fullName: 'Hoàng Bình Thường',
          attendanceMethod: 'GPS',
          suspiciousFlag: false,
          suspiciousReason: null,
          checkinDistanceMeters: 18,
          gpsAccuracyMeters: 12,
        }),
      ])
    );

    renderMonitor();
    const table = await openRoster();
    const rows = within(table).getAllByRole('row');
    const [, suspiciousRow, cleanRow] = rows;

    const badge = within(suspiciousRow).getByText('Vị trí cần kiểm tra');
    expect(badge).toBeInTheDocument();
    expect(within(suspiciousRow).getByText(/42\.5\s*m/)).toBeInTheDocument();
    expect(within(suspiciousRow).getByText(/135\s*m/)).toBeInTheDocument();
    expect(within(suspiciousRow).getByText(/LOW_GPS_ACCURACY|Độ chính xác GPS thấp/i)).toBeInTheDocument();

    expect(within(cleanRow).queryByText('Vị trí cần kiểm tra')).not.toBeInTheDocument();
  });
});

describe('EventParticipantsMonitor: roster filters and paging', () => {
  it('sends the registration and attendance filters in uppercase and starts again from the first page', async () => {
    const fetchSpy = stubPagedRoster();

    renderMonitor();
    await openRoster();
    fireEvent.click(screen.getByRole('button', { name: NEXT_PAGE_NAME }));
    await waitFor(() => expect(lastQuery().page).toBe(SECOND_PAGE));

    fireEvent.change(screen.getByRole('combobox', { name: ATTENDANCE_FILTER_NAME }), {
      target: { value: 'NOT_CHECKED_IN' },
    });
    fireEvent.change(screen.getByRole('combobox', { name: STATUS_FILTER_NAME }), {
      target: { value: 'WAITING_LIST' },
    });

    await waitFor(() =>
      expect(fetchSpy).toHaveBeenLastCalledWith(EVENT_ID, {
        page: FIRST_PAGE,
        size: PAGE_SIZE,
        status: 'WAITING_LIST',
        attendance: 'NOT_CHECKED_IN',
      })
    );
    expect(counterValue('Đã đăng ký')).toBe(String(REGISTERED_COUNT));
  });

  it('sends the keyword once the owner stops typing and drops a blank keyword', async () => {
    const fetchSpy = vi.spyOn(eventsApi, 'fetchEventParticipants').mockResolvedValue(singlePersonPage);

    renderMonitor();
    await openRoster();
    const search = screen.getByRole('searchbox', { name: SEARCH_NAME });
    const callsBeforeTyping = fetchSpy.mock.calls.length;

    fireEvent.change(search, { target: { value: 'n' } });
    fireEvent.change(search, { target: { value: 'ng' } });
    fireEvent.change(search, { target: { value: 'ngu' } });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, BRIEF_WAIT_MS));
    });

    expect(fetchSpy).toHaveBeenCalledTimes(callsBeforeTyping);
    fireEvent.change(search, { target: { value: 'nguyen' } });
    await waitFor(() => expect(lastQuery().q).toBe('nguyen'), { timeout: SEARCH_WAIT_MS });

    fireEvent.change(search, { target: { value: '   ' } });

    await waitFor(() => expect(lastQuery()).not.toHaveProperty('q'), { timeout: SEARCH_WAIT_MS });
  });

  it('moves between pages and blocks the buttons at both ends', async () => {
    vi.useFakeTimers();
    const fetchSpy = stubPagedRoster();

    renderMonitor();
    await settle();
    fireEvent.click(toggle());
    await settle();
    const previousButton = (): HTMLElement => screen.getByRole('button', { name: PREVIOUS_PAGE_NAME });
    const nextButton = (): HTMLElement => screen.getByRole('button', { name: NEXT_PAGE_NAME });

    expect(screen.getByText(pageLine(FIRST_PAGE_NUMBER))).toBeInTheDocument();
    expect(previousButton()).toBeDisabled();

    fireEvent.click(nextButton());
    await settle();
    expect(screen.getByText(pageLine(SECOND_PAGE_NUMBER))).toBeInTheDocument();
    expect(previousButton()).toBeEnabled();

    // Trang đang mở không được đưa về trang đầu khi bộ đếm thời gian tìm kiếm kết thúc.
    await advance(LONGER_THAN_DEBOUNCE_MS);
    expect(screen.getByText(pageLine(SECOND_PAGE_NUMBER))).toBeInTheDocument();

    fireEvent.click(nextButton());
    await settle();
    expect(screen.getByText(pageLine(LAST_PAGE_NUMBER))).toBeInTheDocument();
    expect(nextButton()).toBeDisabled();

    fireEvent.click(previousButton());
    await settle();
    expect(screen.getByText(pageLine(SECOND_PAGE_NUMBER))).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenLastCalledWith(EVENT_ID, expect.objectContaining({ page: SECOND_PAGE }));
  });

  it('keeps the real update time on screen while another page is still loading', async () => {
    vi.useFakeTimers();
    const fetchSpy = vi.spyOn(eventsApi, 'fetchEventParticipants').mockImplementation(
      async (_eventId, query) =>
        query.page === SECOND_PAGE
          ? new Promise<EventParticipantsPage>(() => {})
          : pageOf([participant()], { totalPages: TOTAL_PAGES, totalElements: TOTAL_ELEMENTS })
    );

    renderMonitor();
    await settle();
    const updateLabel = (): string =>
      screen.getByText((content) => content.startsWith('Cập nhật lúc')).textContent ?? '';
    const loadedLabel = updateLabel();

    expect(loadedLabel).not.toBe(EPOCH_LABEL);
    fireEvent.click(toggle());
    await settle();
    fireEvent.click(screen.getByRole('button', { name: NEXT_PAGE_NAME }));
    await settle();

    expect(screen.getByText(pageLine(FIRST_PAGE_NUMBER))).toBeInTheDocument();
    expect(updateLabel()).toBe(loadedLabel);
    expect(fetchSpy).toHaveBeenLastCalledWith(EVENT_ID, expect.objectContaining({ page: SECOND_PAGE }));
  });

  it('keeps the refresh button usable while a background refresh is in flight', async () => {
    vi.useFakeTimers();
    vi.spyOn(eventsApi, 'fetchEventParticipants')
      .mockResolvedValueOnce(singlePersonPage)
      .mockImplementation(() => new Promise<EventParticipantsPage>(() => {}));

    renderMonitor();
    await settle();
    fireEvent.click(toggle());
    await settle();

    await advance(PARTICIPANTS_REFRESH_INTERVAL_MS);

    expect(screen.getByRole('button', { name: REFRESH_NAME })).toBeEnabled();
  });

  it('says so when nobody matches', async () => {
    vi.spyOn(eventsApi, 'fetchEventParticipants').mockResolvedValue(
      pageOf([], { totalElements: 0, totalPages: 0 })
    );

    renderMonitor();
    fireEvent.click(toggle());

    expect(await screen.findByText('Không có người tham gia')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('offers the first page when the page being shown has run empty', async () => {
    const fetchSpy = stubPagedRoster();

    renderMonitor();
    await openRoster();
    fireEvent.click(screen.getByRole('button', { name: NEXT_PAGE_NAME }));
    await screen.findByText(pageLine(SECOND_PAGE_NUMBER));
    fetchSpy.mockResolvedValue(
      pageOf([], { number: SECOND_PAGE, totalElements: REGISTERED_COUNT, totalPages: SINGLE_PAGE })
    );

    fireEvent.click(screen.getByRole('button', { name: REFRESH_NAME }));
    fireEvent.click(await screen.findByRole('button', { name: FIRST_PAGE_BUTTON_NAME }));

    await waitFor(() => expect(lastQuery().page).toBe(FIRST_PAGE));
  });
});

function serverFailure(): ApiErrorException {
  return new ApiErrorException(HTTP_SERVER_ERROR, { code: 'INTERNAL_ERROR', message: 'Lỗi máy chủ.' });
}

describe('EventParticipantsMonitor: errors and live refresh', () => {
  it.each<[number, string]>([
    [HTTP_FORBIDDEN, FORBIDDEN_MESSAGE],
    [HTTP_NOT_FOUND, NOT_FOUND_MESSAGE],
  ])('stops asking and explains when the server answers %s', async (status, message) => {
    vi.useFakeTimers();
    const fetchSpy = vi.spyOn(eventsApi, 'fetchEventParticipants').mockRejectedValue(
      new ApiErrorException(status, { code: 'REFUSED', message: 'Thông báo từ server.' })
    );

    renderMonitor();
    await settle();

    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(screen.queryByRole('button', { name: RETRY_NAME })).not.toBeInTheDocument();

    await advance(PARTICIPANTS_REFRESH_INTERVAL_MS * POLLS_TO_SKIP);

    expect(fetchSpy).toHaveBeenCalledTimes(CALLS_AFTER_LOAD);
  });

  it('tries once more after a server failure, then offers a retry', async () => {
    vi.useFakeTimers();
    const fetchSpy = vi.spyOn(eventsApi, 'fetchEventParticipants').mockRejectedValue(serverFailure());

    renderMonitor();
    await settle();

    expect(fetchSpy).toHaveBeenCalledTimes(CALLS_AFTER_LOAD);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    await advance(RETRY_DELAY_MS);

    expect(fetchSpy).toHaveBeenCalledTimes(CALLS_AFTER_ONE_POLL);
    expect(screen.getByRole('alert')).toHaveTextContent(UNAVAILABLE_MESSAGE);

    fetchSpy.mockResolvedValue(singlePersonPage);
    fireEvent.click(screen.getByRole('button', { name: RETRY_NAME }));
    await settle();

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(counterValue('Đã đăng ký')).toBe(String(REGISTERED_COUNT));
  });

  it('explains a refusal that arrives after the data was loaded and drops the useless retry', async () => {
    vi.useFakeTimers();
    vi.spyOn(eventsApi, 'fetchEventParticipants')
      .mockResolvedValueOnce(singlePersonPage)
      .mockRejectedValue(
        new ApiErrorException(HTTP_NOT_FOUND, { code: 'NOT_FOUND', message: 'Thông báo từ server.' })
      );

    renderMonitor();
    await settle();

    await advance(PARTICIPANTS_REFRESH_INTERVAL_MS);

    expect(screen.getByRole('alert')).toHaveTextContent(NOT_FOUND_MESSAGE);
    expect(screen.queryByRole('button', { name: RETRY_NAME })).not.toBeInTheDocument();
    expect(counterValue('Đã đăng ký')).toBe(String(REGISTERED_COUNT));
  });

  it('keeps the last numbers on screen when a refresh fails and recovers on retry', async () => {
    vi.useFakeTimers();
    const fetchSpy = vi
      .spyOn(eventsApi, 'fetchEventParticipants')
      .mockResolvedValueOnce(singlePersonPage)
      .mockRejectedValueOnce(serverFailure())
      .mockRejectedValueOnce(serverFailure())
      .mockResolvedValue(singlePersonPage);

    renderMonitor();
    await settle();
    expect(counterValue('Đã điểm danh')).toBe(String(CHECKED_IN_COUNT));

    await advance(PARTICIPANTS_REFRESH_INTERVAL_MS);
    await advance(RETRY_DELAY_MS);

    expect(fetchSpy).toHaveBeenCalledTimes(CALLS_AFTER_TWO_POLLS);
    expect(screen.getByRole('alert')).toHaveTextContent(STALE_MESSAGE);
    expect(counterValue('Đã điểm danh')).toBe(String(CHECKED_IN_COUNT));

    fetchSpy.mockResolvedValue(pageOf([participant()], { counters: countersWith({ checkedIn: CHECKED_IN_LATER_COUNT }) }));
    fireEvent.click(screen.getByRole('button', { name: RETRY_NAME }));
    await settle();

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(counterValue('Đã điểm danh')).toBe(String(CHECKED_IN_LATER_COUNT));
  });

  it('keeps the last numbers on screen when another page fails to load', async () => {
    vi.useFakeTimers();
    vi.spyOn(eventsApi, 'fetchEventParticipants')
      .mockResolvedValueOnce(
        pageOf([participant()], { totalPages: TOTAL_PAGES, totalElements: TOTAL_ELEMENTS })
      )
      .mockRejectedValue(serverFailure());

    renderMonitor();
    await settle();
    fireEvent.click(toggle());
    await settle();

    fireEvent.click(screen.getByRole('button', { name: NEXT_PAGE_NAME }));
    await advance(RETRY_DELAY_MS);

    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(
      within(screen.getByRole('complementary', { name: PANEL_NAME })).getByText(UNAVAILABLE_MESSAGE)
    ).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(STALE_MESSAGE);
    expect(counterValue('Đã đăng ký')).toBe(String(REGISTERED_COUNT));
  });

  it('does not pass off the numbers of an earlier event as those of the current one', async () => {
    vi.useFakeTimers();
    const pendingRejections: ((error: unknown) => void)[] = [];
    vi.spyOn(eventsApi, 'fetchEventParticipants')
      .mockResolvedValueOnce(singlePersonPage)
      .mockImplementationOnce(
        () => new Promise<EventParticipantsPage>((_resolve, reject) => pendingRejections.push(reject))
      )
      .mockRejectedValue(serverFailure());
    const queryClient = appLikeQueryClient();
    const view = render(monitorTree(queryClient, EVENT_ID));
    await settle();
    expect(counterValue('Đã đăng ký')).toBe(String(REGISTERED_COUNT));

    view.rerender(monitorTree(queryClient, OTHER_EVENT_ID));
    await settle();

    expect(screen.queryByText('Đã đăng ký')).not.toBeInTheDocument();
    expect(screen.getByText(LOADING_SUMMARY_TEXT)).toBeInTheDocument();

    await act(async () => {
      pendingRejections[0]?.(serverFailure());
    });
    await advance(RETRY_DELAY_MS);

    expect(screen.queryByText('Đã đăng ký')).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(UNAVAILABLE_MESSAGE);
  });

  it('asks the server again every five seconds and shows the new numbers', async () => {
    vi.useFakeTimers();
    const laterPage = pageOf([participant()], { counters: countersWith({ checkedIn: CHECKED_IN_LATER_COUNT }) });
    const fetchSpy = vi
      .spyOn(eventsApi, 'fetchEventParticipants')
      .mockResolvedValueOnce(singlePersonPage)
      .mockResolvedValue(laterPage);

    renderMonitor();
    await settle();
    expect(counterValue('Đã điểm danh')).toBe(String(CHECKED_IN_COUNT));

    await advance(PARTICIPANTS_REFRESH_INTERVAL_MS);

    expect(fetchSpy).toHaveBeenCalledTimes(CALLS_AFTER_ONE_POLL);
    expect(counterValue('Đã điểm danh')).toBe(String(CHECKED_IN_LATER_COUNT));

    await advance(PARTICIPANTS_REFRESH_INTERVAL_MS);

    expect(fetchSpy).toHaveBeenCalledTimes(CALLS_AFTER_TWO_POLLS);
  });

  it('stops asking while the tab is hidden and carries on when it is visible again', async () => {
    vi.useFakeTimers();
    const visibility = vi.spyOn(Document.prototype, 'visibilityState', 'get').mockReturnValue('visible');
    const fetchSpy = vi.spyOn(eventsApi, 'fetchEventParticipants').mockResolvedValue(singlePersonPage);

    renderMonitor();
    await settle();
    expect(fetchSpy).toHaveBeenCalledTimes(CALLS_AFTER_LOAD);

    visibility.mockReturnValue('hidden');
    fireEvent(document, new Event('visibilitychange'));
    await advance(PARTICIPANTS_REFRESH_INTERVAL_MS * POLLS_TO_SKIP);

    expect(fetchSpy).toHaveBeenCalledTimes(CALLS_AFTER_LOAD);

    visibility.mockReturnValue('visible');
    fireEvent(document, new Event('visibilitychange'));
    await advance(PARTICIPANTS_REFRESH_INTERVAL_MS);

    expect(fetchSpy.mock.calls.length).toBeGreaterThan(CALLS_AFTER_LOAD);
  });

  it('stops asking after the page is left', async () => {
    vi.useFakeTimers();
    const fetchSpy = vi.spyOn(eventsApi, 'fetchEventParticipants').mockResolvedValue(singlePersonPage);

    const view = renderMonitor();
    await settle();
    view.unmount();

    await advance(PARTICIPANTS_REFRESH_INTERVAL_MS * POLLS_TO_SKIP);

    expect(fetchSpy).toHaveBeenCalledTimes(CALLS_AFTER_LOAD);
  });
});

// QE-221 / BUG-FE-04: lần hỏi thành công gần nhất được ghi nhớ trong effect; các test dưới đây chặn tái diễn lỗi và chốt hành vi phải giữ.
describe('EventParticipantsMonitor: remembered last successful answer', () => {
  // Lỗi BUG-FE-04 không có biểu hiện bên ngoài nên test này đọc thẳng mã nguồn để chặn tái diễn.
  it('remembers the last successful answer in an effect instead of changing state while rendering', () => {
    const callAt = monitorSource.indexOf(SETTER_CALL);
    const effectAt = monitorSource.lastIndexOf(EFFECT_START, callAt);

    // Cả module chỉ có đúng một lời gọi; effect mở ngay trước lời gọi phải chưa đóng ở khoảng giữa hai chỗ.
    expect(monitorSource.split(SETTER_CALL)).toHaveLength(PARTS_AROUND_ONE_CALL);
    expect(effectAt).toBeGreaterThan(-1);
    expect(monitorSource.slice(effectAt, callAt)).not.toContain(EFFECT_END);
  });

  it('shows the time of the first answer straight away, without first showing the placeholder time', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(FIRST_ANSWER_AT));
    vi.spyOn(eventsApi, 'fetchEventParticipants').mockResolvedValue(singlePersonPage);

    const view = renderMonitor();
    const labelsShown = watchUpdateLabels(view.container);
    await settle();

    expect(labelsShown).toEqual([updateLabelAt(FIRST_ANSWER_AT)]);
  });

  it('keeps the time of the latest answer while another page is loading, even when the numbers did not change', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(FIRST_ANSWER_AT));
    // Mỗi lần hỏi trả đúng cùng một đối tượng nên thư viện giữ nguyên tham chiếu dữ liệu dù đã có lần hỏi mới.
    const unchangedPage = pageOf([participant()], {
      totalPages: TOTAL_PAGES,
      totalElements: TOTAL_ELEMENTS,
    });
    const fetchSpy = vi.spyOn(eventsApi, 'fetchEventParticipants').mockResolvedValue(unchangedPage);

    renderMonitor();
    await settle();
    vi.setSystemTime(new Date(LATER_ANSWER_AT));
    await advance(PARTICIPANTS_REFRESH_INTERVAL_MS);
    expect(fetchSpy).toHaveBeenCalledTimes(CALLS_AFTER_ONE_POLL);
    fireEvent.click(toggle());
    await settle();
    fetchSpy.mockImplementationOnce(() => new Promise<EventParticipantsPage>(() => {}));

    fireEvent.click(screen.getByRole('button', { name: NEXT_PAGE_NAME }));
    await settle();

    expect(screen.getByText(isUpdateLabel)).toHaveTextContent(updateLabelAt(LATER_ANSWER_AT));
  });
});
