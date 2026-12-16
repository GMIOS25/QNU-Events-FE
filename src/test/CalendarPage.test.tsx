import { render, screen, fireEvent, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { CalendarPage } from '../features/events/CalendarPage';
import * as eventsApi from '../api/events';
import { ApiErrorException } from '../api/client';
import type { CalendarEventItem, CalendarQuery } from '../features/events/types';

const DAYS_PER_WEEK = 7;
const DAYS_IN_MONTH_GRID = 42;
const CAMP_DURATION_DAYS = 3;
const EVENT_POINTS = 5;
const HTTP_BAD_REQUEST = 400;
// Mặc định của app là thử lại một lần; test tắt đi để lỗi hiện ra ngay, riêng test nào cần thì bật lại.
const APP_RETRY_COUNT = 1;
const TOOLBAR_BUTTONS = ['Tuần', 'Tháng', 'Tuần trước', 'Hôm nay', 'Tuần sau'];

const session = vi.hoisted(() => ({ roles: ['STUDENT'] as string[] }));

vi.mock('../api/events', () => ({
  fetchCalendar: vi.fn(),
}));

vi.mock('../features/auth/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'user-1', roles: session.roles, classId: 'cls-1' },
    hasRole: (role: string) => session.roles.includes(role),
  }),
}));

const vn = (text: string): string => new Date(text).toISOString();

const item = (
  id: string,
  title: string,
  startAt: string,
  endAt: string,
  extra: Partial<CalendarEventItem> = {}
): CalendarEventItem => ({
  id,
  title,
  location: 'Hội trường B',
  startAt: vn(startAt),
  endAt: vn(endAt),
  status: 'PUBLISHED',
  activityType: 'Hội thảo học thuật',
  activityPoints: EVENT_POINTS,
  cancelReason: null,
  myRegistrationStatus: null,
  ...extra,
});

const seminar = item('evt-ai', 'Hội thảo Trí tuệ Nhân tạo', '2026-12-15T08:00:00+07:00', '2026-12-15T11:30:00+07:00', {
  myRegistrationStatus: 'REGISTERED',
});
const waiting = item(
  'evt-waiting',
  'Cuộc thi Lập trình',
  '2026-12-15T14:00:00+07:00',
  '2026-12-15T17:00:00+07:00',
  { myRegistrationStatus: 'WAITING_LIST' }
);
const cancelled = item(
  'evt-cancelled',
  'Ngày hội việc làm',
  '2026-12-16T13:00:00+07:00',
  '2026-12-16T17:00:00+07:00',
  { status: 'CANCELLED', cancelReason: 'Phòng họp bị sự cố điện.' }
);
const camp = item('evt-camp', 'Trại kỹ năng', '2026-12-18T18:00:00+07:00', '2026-12-20T10:00:00+07:00');
const draft = item('evt-draft', 'Sự kiện còn bản nháp', '2026-12-17T09:00:00+07:00', '2026-12-17T10:00:00+07:00', {
  status: 'DRAFT',
});

// Thứ Tư 16/12/2026, 08:00 giờ Việt Nam.
const NOW = new Date('2026-12-16T08:00:00+07:00');
const WEEK_OF_14 = { view: 'WEEK', from: '2026-12-13T17:00:00.000Z', to: '2026-12-20T17:00:00.000Z' };
const DECEMBER = { view: 'MONTH', from: '2026-11-29T17:00:00.000Z', to: '2027-01-10T17:00:00.000Z' };

function renderCalendar(withoutAppRetry = true) {
  // Trang tự quyết định số lần thử lại cho lỗi mạng; đặt retryDelay = 0 để lần thử lại đó xảy ra ngay.
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: withoutAppRetry ? false : APP_RETRY_COUNT, retryDelay: 0 } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <CalendarPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

const lastRequest = (): CalendarQuery | undefined => vi.mocked(eventsApi.fetchCalendar).mock.calls.at(-1)?.[0];
const day = (name: string) => screen.getByRole('region', { name });
const buttonNames = (): string[] =>
  screen.getAllByRole('button').map((button) => button.getAttribute('aria-label') ?? button.textContent ?? '');

// Khớp nhãn khoảng thời gian đang xem, ví dụ "14/12/2026 – 20/12/2026" hoặc "Tháng 12/2026"; không khớp nút "Tháng".
// https://regex101.com/?flavor=javascript&regex=%5E%5Cd%7B2%7D%5C%2F%5Cd%7B2%7D%5C%2F%5Cd%7B4%7D%20%E2%80%93%20%7C%5ETh%C3%A1ng%20%5Cd%7B1%2C2%7D%5C%2F%5Cd%7B4%7D%24&flags=gm&testString=14%2F12%2F2026%20%E2%80%93%2020%2F12%2F2026%0ATh%C3%A1ng%2012%2F2026%0ATh%C3%A1ng
const rangeLabel = () => screen.getByText(/^\d{2}\/\d{2}\/\d{4} – |^Tháng \d{1,2}\/\d{4}$/);

describe('CalendarPage [QE-105]', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    sessionStorage.clear();
    session.roles = ['STUDENT'];
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    vi.mocked(eventsApi.fetchCalendar).mockResolvedValue([]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens on the current week and asks for it from Monday in Vietnam time', async () => {
    vi.mocked(eventsApi.fetchCalendar).mockResolvedValue([seminar]);
    renderCalendar();

    expect(await screen.findByText('Hội thảo Trí tuệ Nhân tạo')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Lịch sự kiện' })).toBeInTheDocument();
    expect(lastRequest()).toEqual(WEEK_OF_14);
    expect(rangeLabel()).toHaveTextContent('14/12/2026 – 20/12/2026');
    expect(screen.getAllByRole('region')).toHaveLength(DAYS_PER_WEEK);
    expect(day('Thứ Hai, 14/12/2026')).toBeInTheDocument();
    expect(day('Chủ nhật, 20/12/2026')).toBeInTheDocument();
  });

  it('moves a week at a time and comes back to today', async () => {
    renderCalendar();
    await screen.findByText('Không có sự kiện trong khoảng này');

    fireEvent.click(screen.getByRole('button', { name: 'Tuần sau' }));

    expect(await screen.findByText('21/12/2026 – 27/12/2026')).toBeInTheDocument();
    expect(lastRequest()).toMatchObject({ view: 'WEEK', from: '2026-12-20T17:00:00.000Z' });

    fireEvent.click(screen.getByRole('button', { name: 'Tuần trước' }));
    expect(await screen.findByText('14/12/2026 – 20/12/2026')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Tuần sau' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tuần sau' }));
    await screen.findByText('28/12/2026 – 03/01/2027');

    fireEvent.click(screen.getByRole('button', { name: 'Hôm nay' }));

    expect(await screen.findByText('14/12/2026 – 20/12/2026')).toBeInTheDocument();
  });

  it('switches to the six-week month grid and steps through months', async () => {
    renderCalendar();
    await screen.findByText('Không có sự kiện trong khoảng này');

    fireEvent.click(screen.getByRole('button', { name: 'Tháng' }));

    expect(await screen.findByText('Tháng 12/2026')).toBeInTheDocument();
    expect(lastRequest()).toEqual(DECEMBER);
    expect(await screen.findAllByRole('region')).toHaveLength(DAYS_IN_MONTH_GRID);
    expect(day('Thứ Hai, 30/11/2026')).toBeInTheDocument();
    expect(day('Chủ nhật, 10/01/2027')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Tháng sau' }));
    expect(await screen.findByText('Tháng 01/2027')).toBeInTheDocument();
    expect(lastRequest()).toMatchObject({ view: 'MONTH', from: '2026-12-27T17:00:00.000Z' });

    fireEvent.click(screen.getByRole('button', { name: 'Tháng trước' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tháng trước' }));
    expect(await screen.findByText('Tháng 11/2026')).toBeInTheDocument();

    // Đang xem tháng 11 nên lịch tuần mở ra tuần chứa ngày 16/11 (thứ Hai).
    fireEvent.click(screen.getByRole('button', { name: 'Tuần' }));
    await screen.findByText('16/11/2026 – 22/11/2026');
    expect(lastRequest()).toMatchObject({ view: 'WEEK', from: '2026-11-15T17:00:00.000Z' });
  });

  it('dims the days that belong to the neighbouring months', async () => {
    renderCalendar();
    await screen.findByText('Không có sự kiện trong khoảng này');

    fireEvent.click(screen.getByRole('button', { name: 'Tháng' }));
    await screen.findAllByRole('region');

    expect(day('Thứ Hai, 30/11/2026').className).toContain('bg-slate-50');
    expect(day('Thứ Hai, 30/11/2026').className).not.toContain('bg-white');
    expect(day('Thứ Ba, 01/12/2026').className).toContain('bg-white');
    expect(day('Thứ Ba, 01/12/2026').className).not.toContain('bg-slate-50');
    expect(day('Chủ nhật, 10/01/2027').className).toContain('bg-slate-50');
  });

  it('says so when the range has no event, keeps the days on screen and announces it', async () => {
    renderCalendar();

    expect(await screen.findByText('Không có sự kiện trong khoảng này')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Không có sự kiện trong khoảng này');
    expect(screen.getAllByRole('region')).toHaveLength(DAYS_PER_WEEK);
    expect(within(day('Thứ Tư, 16/12/2026')).queryByRole('listitem')).not.toBeInTheDocument();
  });

  it('shows that it is loading while the calendar is fetched', async () => {
    vi.mocked(eventsApi.fetchCalendar).mockReturnValue(new Promise(() => undefined));
    renderCalendar();

    expect(await screen.findByRole('status')).toHaveTextContent('Đang tải lịch sự kiện...');
  });

  it('shows the server message and loads again when asked to retry', async () => {
    vi.mocked(eventsApi.fetchCalendar).mockRejectedValueOnce(
      new ApiErrorException(HTTP_BAD_REQUEST, {
        code: 'VALIDATION_FAILED',
        message: 'Lịch WEEK chỉ tra được tối đa 7 ngày.',
      })
    );
    renderCalendar();

    expect(await screen.findByRole('alert')).toHaveTextContent('Lịch WEEK chỉ tra được tối đa 7 ngày.');
    expect(screen.getByRole('alert')).toHaveTextContent('Mã lỗi: VALIDATION_FAILED');
    vi.mocked(eventsApi.fetchCalendar).mockResolvedValue([seminar]);

    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));

    expect(await screen.findByText('Hội thảo Trí tuệ Nhân tạo')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('does not retry a window the server rejects, even with the app default of one retry', async () => {
    vi.mocked(eventsApi.fetchCalendar).mockRejectedValue(
      new ApiErrorException(HTTP_BAD_REQUEST, {
        code: 'VALIDATION_FAILED',
        message: 'Lịch WEEK chỉ tra được tối đa 7 ngày.',
      })
    );
    renderCalendar(false);

    expect(await screen.findByRole('alert')).toHaveTextContent('Lịch WEEK chỉ tra được tối đa 7 ngày.');
    expect(eventsApi.fetchCalendar).toHaveBeenCalledTimes(1);
  });

  it('falls back to a plain message when the calendar cannot be reached at all', async () => {
    // Mất kết nối kéo dài qua cả lần thử lại dành cho lỗi mạng.
    vi.mocked(eventsApi.fetchCalendar).mockRejectedValue(new TypeError('Failed to fetch'));
    renderCalendar();

    expect(await screen.findByRole('alert')).toHaveTextContent('Không thể tải lịch sự kiện.');
    expect(eventsApi.fetchCalendar).toHaveBeenCalledTimes(APP_RETRY_COUNT + 1);
  });

  it('keeps the loaded days on screen when refreshing them fails later', async () => {
    vi.mocked(eventsApi.fetchCalendar)
      .mockRejectedValue(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce([seminar])
      .mockResolvedValueOnce([]);
    renderCalendar();
    await screen.findByText('Hội thảo Trí tuệ Nhân tạo');

    fireEvent.click(screen.getByRole('button', { name: 'Tuần sau' }));
    await screen.findByText('Không có sự kiện trong khoảng này');
    fireEvent.click(screen.getByRole('button', { name: 'Tuần trước' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Không thể tải lịch sự kiện.');
    expect(screen.getByText('Hội thảo Trí tuệ Nhân tạo')).toBeInTheDocument();
    expect(screen.queryByText('Không có sự kiện trong khoảng này')).not.toBeInTheDocument();
  });

  it('shows time, place and the registration status of an event', async () => {
    vi.mocked(eventsApi.fetchCalendar).mockResolvedValue([seminar, waiting]);
    renderCalendar();
    await screen.findByText('Hội thảo Trí tuệ Nhân tạo');

    const tuesday = day('Thứ Ba, 15/12/2026');
    const seminarCard = within(tuesday).getByText('Hội thảo Trí tuệ Nhân tạo').closest('li')!;
    expect(within(seminarCard).getByText('08:00 – 11:30')).toBeInTheDocument();
    expect(within(seminarCard).getByText('Hội trường B')).toBeInTheDocument();
    expect(within(seminarCard).getByText('Đã đăng ký')).toBeInTheDocument();

    const waitingCard = within(tuesday).getByText('Cuộc thi Lập trình').closest('li')!;
    expect(within(waitingCard).getByText('14:00 – 17:00')).toBeInTheDocument();
    expect(within(waitingCard).getByText('Danh sách chờ')).toBeInTheDocument();
  });

  it('links an event to its detail page', async () => {
    vi.mocked(eventsApi.fetchCalendar).mockResolvedValue([seminar]);
    renderCalendar();
    await screen.findByText('Hội thảo Trí tuệ Nhân tạo');

    expect(screen.getByRole('link', { name: 'Hội thảo Trí tuệ Nhân tạo' })).toHaveAttribute(
      'href',
      '/events/evt-ai'
    );
  });

  it('marks a cancelled event, gives its reason and leaves only the toolbar buttons on the page', async () => {
    vi.mocked(eventsApi.fetchCalendar).mockResolvedValue([cancelled]);
    renderCalendar();
    const title = await screen.findByText('Ngày hội việc làm');

    const card = title.closest('li')!;
    expect(title.className).toContain('line-through');
    expect(within(card).getByText('Đã hủy')).toBeInTheDocument();
    expect(within(card).getByText('Lý do: Phòng họp bị sự cố điện.')).toBeInTheDocument();
    expect(within(card).queryByRole('button')).not.toBeInTheDocument();
    expect(buttonNames()).toEqual(TOOLBAR_BUTTONS);
  });

  it('does not link a cancelled event for a student, because the server has no detail page for it', async () => {
    vi.mocked(eventsApi.fetchCalendar).mockResolvedValue([cancelled]);
    renderCalendar();

    const title = await screen.findByText('Ngày hội việc làm');

    expect(title.tagName).toBe('SPAN');
    expect(screen.queryByRole('link', { name: 'Ngày hội việc làm' })).not.toBeInTheDocument();
  });

  it('still links a cancelled event for its owner', async () => {
    session.roles = ['EVENT_OWNER'];
    vi.mocked(eventsApi.fetchCalendar).mockResolvedValue([cancelled]);
    renderCalendar();
    await screen.findByText('Ngày hội việc làm');

    expect(screen.getByRole('link', { name: 'Ngày hội việc làm' })).toHaveAttribute(
      'href',
      '/events/evt-cancelled'
    );
  });

  it('repeats a multi-day event on every day it covers and says when it ends', async () => {
    vi.mocked(eventsApi.fetchCalendar).mockResolvedValue([camp]);
    renderCalendar();
    await screen.findAllByText('Trại kỹ năng');

    expect(screen.getAllByText('Trại kỹ năng')).toHaveLength(CAMP_DURATION_DAYS);
    expect(within(day('Thứ Sáu, 18/12/2026')).getByText('18:00 → 10:00 20/12')).toBeInTheDocument();
    expect(within(day('Thứ Bảy, 19/12/2026')).getByText('Cả ngày')).toBeInTheDocument();
    expect(within(day('Chủ nhật, 20/12/2026')).getByText('→ 10:00')).toBeInTheDocument();
    expect(within(day('Thứ Năm, 17/12/2026')).queryByText('Trại kỹ năng')).not.toBeInTheDocument();
  });

  it('marks the current day', async () => {
    renderCalendar();
    await screen.findByText('Không có sự kiện trong khoảng này');

    expect(day('Thứ Tư, 16/12/2026')).toHaveAttribute('aria-current', 'date');
    expect(day('Thứ Ba, 15/12/2026')).not.toHaveAttribute('aria-current');
  });

  it('sends no perspective for an account with a single role and shows no switch', async () => {
    renderCalendar();
    await screen.findByText('Không có sự kiện trong khoảng này');

    expect(lastRequest()).toEqual(WEEK_OF_14);
    expect(screen.queryByRole('group', { name: 'Góc nhìn' })).not.toBeInTheDocument();
  });

  it('offers the switch to an account that owns events and is a student, and asks again in the chosen view', async () => {
    session.roles = ['EVENT_OWNER', 'STUDENT'];
    vi.mocked(eventsApi.fetchCalendar).mockResolvedValue([draft, seminar]);
    renderCalendar();
    await screen.findByText('Sự kiện còn bản nháp');

    expect(screen.getByRole('button', { name: 'Chủ sự kiện' })).toHaveAttribute('aria-pressed', 'true');
    expect(lastRequest()).toEqual({ ...WEEK_OF_14, as: 'OWNER' });
    expect(screen.getByText('Bản nháp')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Sinh viên' }));

    expect(await screen.findByText('Hội thảo Trí tuệ Nhân tạo')).toBeInTheDocument();
    expect(lastRequest()).toEqual({ ...WEEK_OF_14, as: 'STUDENT' });
  });

  it('lets an event owner who also advises classes see the advisor calendar, without links to details', async () => {
    session.roles = ['EVENT_OWNER', 'CVHT'];
    vi.mocked(eventsApi.fetchCalendar).mockResolvedValue([seminar]);
    renderCalendar();
    await screen.findByText('Hội thảo Trí tuệ Nhân tạo');

    fireEvent.click(screen.getByRole('button', { name: 'Cố vấn học tập' }));

    expect(await screen.findByRole('note')).toHaveTextContent('chưa mở được trang chi tiết sự kiện');
    expect(lastRequest()).toEqual({ ...WEEK_OF_14, as: 'CVHT' });
    const title = await screen.findByText('Hội thảo Trí tuệ Nhân tạo');
    expect(title.tagName).toBe('SPAN');
    expect(screen.queryByRole('link', { name: 'Hội thảo Trí tuệ Nhân tạo' })).not.toBeInTheDocument();
  });

  it('keeps the advisor calendar without links for an advisor-only account', async () => {
    session.roles = ['CVHT'];
    vi.mocked(eventsApi.fetchCalendar).mockResolvedValue([seminar]);
    renderCalendar();
    await screen.findByText('Hội thảo Trí tuệ Nhân tạo');

    expect(lastRequest()).toEqual(WEEK_OF_14);
    expect(screen.getByRole('note')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Hội thảo Trí tuệ Nhân tạo' })).not.toBeInTheDocument();
  });

  it('tells an account without any calendar role that it cannot see the calendar', async () => {
    session.roles = ['SYSTEM_ADMIN'];
    renderCalendar();

    expect(await screen.findByRole('note')).toHaveTextContent('không có quyền xem lịch sự kiện');
    expect(eventsApi.fetchCalendar).not.toHaveBeenCalled();
  });
});
