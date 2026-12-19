import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components/Toast';
import * as eventsApi from '../api/events';
import * as exportsApi from '../api/exports';
import { EventDetailPage } from '../features/events/EventDetailPage';
import { EventParticipantsMonitor } from '../features/events/EventParticipantsMonitor';
import { EventsPage } from '../features/events/EventsPage';
import type { EventDetail, EventParticipantsPage, EventSummary, Page } from '../features/events/types';

const session = vi.hoisted(() => ({ roles: ['EVENT_OWNER'] as string[] }));

vi.mock('../api/events', () => ({
  fetchEvents: vi.fn(),
  fetchEvent: vi.fn(),
  deleteEvent: vi.fn(),
  previewEvent: vi.fn(),
  publishEvent: vi.fn(),
  updateEventState: vi.fn(),
  cancelEvent: vi.fn(),
  fetchMyRegistration: vi.fn(),
  fetchMyAttendance: vi.fn(),
  fetchEventParticipants: vi.fn(),
}));

vi.mock('../api/exports', () => ({
  exportEventAttendance: vi.fn(),
  fetchExportClasses: vi.fn(),
  fetchExportDepartments: vi.fn(),
}));

vi.mock('../features/auth/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'user-1', roles: session.roles, classId: 'cls-1' },
    hasRole: (role: string) => session.roles.includes(role),
  }),
}));

const EVENT_SUMMARY: EventSummary = {
  id: 'evt-1',
  title: 'Hội thảo An toàn Thông tin',
  location: 'Hội trường A',
  startAt: '2026-12-20T07:00:00.000Z',
  endAt: '2026-12-20T09:00:00.000Z',
  quotaTotal: 100,
  registeredCount: 30,
  remainingQuota: 70,
  registrationOpen: true,
  attendanceOpen: false,
  status: 'PUBLISHED',
  activityType: 'Hội thảo khoa học',
  activityPoints: 10,
};

const EVENT_DETAIL: EventDetail = {
  ...EVENT_SUMMARY,
  description: 'Mô tả sự kiện',
  registrationDeadline: '2026-12-19T16:59:00.000Z',
  attendanceOpenAt: '2026-12-20T06:45:00.000Z',
  attendanceCloseAt: '2026-12-20T09:15:00.000Z',
  attendanceMethod: 'DYNAMIC_QR',
  qrRotationSeconds: 10,
  qrGraceSeconds: 3,
  ownerId: 'user-1',
  audienceClassIds: ['cls-1'],
  audienceClasses: [{ id: 'cls-1', code: 'K49CNTT1', name: 'CNTT K49A' }],
  version: 1,
};

function makeEventsPage(content: EventSummary[] = [EVENT_SUMMARY]): Page<EventSummary> {
  return {
    content,
    totalElements: content.length,
    totalPages: content.length ? 1 : 0,
    size: 12,
    number: 0,
  };
}

function renderEvents() {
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

function renderDetail() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <MemoryRouter initialEntries={['/events/evt-1']}>
          <Routes>
            <Route path="/events/:id" element={<EventDetailPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>
  );
}

describe('Attendance export RBAC & screen integration [QE-63]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    session.roles = ['EVENT_OWNER'];
    vi.mocked(eventsApi.fetchEvents).mockResolvedValue(makeEventsPage());
    vi.mocked(eventsApi.fetchEvent).mockResolvedValue(EVENT_DETAIL);
    vi.mocked(eventsApi.fetchMyRegistration).mockResolvedValue({
      id: '',
      status: 'NONE',
      registeredAt: '',
    });
    vi.mocked(eventsApi.fetchMyAttendance).mockResolvedValue({
      status: 'NOT_CHECKED_IN',
      acceptedAt: null,
      attemptCount: 0,
      maxAttempts: 3,
      remainingAttempts: 3,
      canRetry: true,
    });
    vi.mocked(exportsApi.fetchExportClasses).mockResolvedValue([
      { id: 'cls-1', code: 'K49CNTT1', name: 'CNTT K49A', facultyName: 'CNTT' },
    ]);
    vi.mocked(exportsApi.fetchExportDepartments).mockResolvedValue([]);
  });

  it('shows Export buttons on EventsPage for EVENT_OWNER and SYSTEM_ADMIN, and hides them for STUDENT/BCS/CVHT', async () => {
    const { unmount } = renderEvents();
    expect(await screen.findByText('Hội thảo An toàn Thông tin')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Xuất điểm danh' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Xuất điểm danh: Hội thảo An toàn Thông tin' })).toBeInTheDocument();
    unmount();

    session.roles = ['SYSTEM_ADMIN'];
    const adminView = renderEvents();
    expect(await screen.findByText('Hội thảo An toàn Thông tin')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Xuất điểm danh' })).toBeEnabled();
    expect(
      screen.getByRole('button', { name: 'Xuất điểm danh: Hội thảo An toàn Thông tin' })
    ).toBeInTheDocument();
    adminView.unmount();

    for (const disallowedRole of ['STUDENT', 'CLASS_REPRESENTATIVE', 'CVHT']) {
      session.roles = [disallowedRole];
      const view = renderEvents();
      expect(await screen.findByText('Hội thảo An toàn Thông tin')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Xuất điểm danh/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Xuất$/ })).not.toBeInTheDocument();
      view.unmount();
    }
  });

  it('hides Export buttons on EventsPage and EventDetailPage when dual-role user switches to STUDENT view', async () => {
    session.roles = ['EVENT_OWNER', 'STUDENT'];

    const listView = renderEvents();
    expect(await screen.findByRole('button', { name: 'Xuất điểm danh' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Sinh viên' }));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /Xuất điểm danh/ })).not.toBeInTheDocument()
    );
    listView.unmount();

    sessionStorage.clear();
    const detailView = renderDetail();
    expect(await screen.findByRole('button', { name: 'Xuất điểm danh' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Sinh viên' }));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Xuất điểm danh' })).not.toBeInTheDocument()
    );
    detailView.unmount();
  });

  it('shows Export button on EventDetailPage across DRAFT, PUBLISHED, and CANCELLED events for EVENT_OWNER and opens modal', async () => {
    for (const status of ['DRAFT', 'PUBLISHED', 'CANCELLED'] as const) {
      vi.mocked(eventsApi.fetchEvent).mockResolvedValueOnce({
        ...EVENT_DETAIL,
        status,
        cancelReason: status === 'CANCELLED' ? 'Bão lớn tạm hoãn' : null,
      });

      const view = renderDetail();
      const exportBtn = await screen.findByRole('button', { name: 'Xuất điểm danh' });
      fireEvent.click(exportBtn);

      const dialog = await screen.findByRole('dialog');
      expect(dialog).toHaveTextContent('Hội thảo An toàn Thông tin');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Đóng' }));
      view.unmount();
    }
  });

  it('carries active roster filters and sourceRowCount when opened from EventParticipantsMonitor', async () => {
    const participantsPage: EventParticipantsPage = {
      content: [
        {
          studentId: 'sv-1',
          studentCode: '4651050001',
          fullName: 'Võ Hoài An',
          className: 'K49CNTT1',
          status: 'REGISTERED',
          attendanceStatus: 'ACCEPTED',
          attendanceMethod: 'DYNAMIC_QR',
          attendanceAt: '2026-12-20T07:10:00Z',
          registeredAt: '2026-12-10T01:00:00Z',
        },
      ],
      totalElements: 17,
      totalPages: 1,
      size: 20,
      number: 0,
      counters: {
        registered: 30,
        waitingList: 2,
        checkedIn: 17,
        pendingEvidence: 0,
      },
    };
    vi.mocked(eventsApi.fetchEventParticipants).mockResolvedValue(participantsPage);
    vi.mocked(exportsApi.exportEventAttendance).mockResolvedValueOnce({
      blob: new Blob(['ok']),
      filename: 'event-evt-1-attendance.csv',
      rowCount: 17,
      format: 'csv',
      contentType: 'text/csv',
    });
    Object.defineProperty(URL, 'createObjectURL', {
      value: vi.fn(() => 'blob:roster'),
      configurable: true,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      value: vi.fn(),
      configurable: true,
    });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <EventParticipantsMonitor eventId="evt-1" eventTitle="Hội thảo An toàn Thông tin">
          <div>QR</div>
        </EventParticipantsMonitor>
      </QueryClientProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Theo dõi người tham gia' }));
    await screen.findByRole('heading', { name: 'Người tham gia' });

    fireEvent.change(screen.getByLabelText('Trạng thái đăng ký'), { target: { value: 'REGISTERED' } });
    fireEvent.change(screen.getByLabelText('Trạng thái điểm danh'), { target: { value: 'ACCEPTED' } });
    fireEvent.change(screen.getByLabelText('Tìm theo MSSV hoặc họ tên'), {
      target: { value: 'Hoài An' },
    });

    await waitFor(() =>
      expect(eventsApi.fetchEventParticipants).toHaveBeenCalledWith(
        'evt-1',
        expect.objectContaining({
          status: 'REGISTERED',
          attendance: 'ACCEPTED',
          q: 'Hoài An',
        })
      )
    );

    fireEvent.click(screen.getByRole('button', { name: 'Xuất báo cáo' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('Trạng thái đăng ký')).toHaveValue('REGISTERED');
    expect(within(dialog).getByLabelText('Trạng thái điểm danh')).toHaveValue('ACCEPTED');
    expect(within(dialog).getByLabelText('Tìm theo MSSV hoặc họ tên')).toHaveValue('Hoài An');

    fireEvent.click(within(dialog).getByRole('button', { name: /Tải xuống báo cáo/i }));

    await waitFor(() =>
      expect(exportsApi.exportEventAttendance).toHaveBeenCalledWith(
        'evt-1',
        expect.objectContaining({
          format: 'csv',
          status: 'REGISTERED',
          attendance: 'ACCEPTED',
          q: 'Hoài An',
        }),
        expect.any(Object)
      )
    );
    expect(
      await within(dialog).findByText('Đối chiếu khớp với danh sách nguồn (17 dòng).')
    ).toBeInTheDocument();
  });

  it('drops stale debounced keyword and omits stale sourceRowCount when search is cleared before debounce settles', async () => {
    const participantsPage: EventParticipantsPage = {
      content: [],
      totalElements: 5,
      totalPages: 1,
      size: 20,
      number: 0,
      counters: { registered: 30, waitingList: 0, checkedIn: 5, pendingEvidence: 0 },
    };
    vi.mocked(eventsApi.fetchEventParticipants).mockResolvedValue(participantsPage);
    vi.mocked(exportsApi.exportEventAttendance).mockResolvedValueOnce({
      blob: new Blob(['ok']),
      filename: 'event-evt-1-attendance.csv',
      rowCount: 30,
      format: 'csv',
      contentType: 'text/csv',
    });
    Object.defineProperty(URL, 'createObjectURL', {
      value: vi.fn(() => 'blob:cleared-kw'),
      configurable: true,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      value: vi.fn(),
      configurable: true,
    });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <EventParticipantsMonitor eventId="evt-1" eventTitle="Hội thảo An toàn Thông tin">
          <div>QR</div>
        </EventParticipantsMonitor>
      </QueryClientProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Theo dõi người tham gia' }));
    await screen.findByRole('heading', { name: 'Người tham gia' });

    fireEvent.change(screen.getByLabelText('Trạng thái đăng ký'), { target: { value: 'REGISTERED' } });
    const searchInput = screen.getByLabelText('Tìm theo MSSV hoặc họ tên');
    fireEvent.change(searchInput, { target: { value: 'Hoài An' } });

    await waitFor(() =>
      expect(eventsApi.fetchEventParticipants).toHaveBeenCalledWith(
        'evt-1',
        expect.objectContaining({ status: 'REGISTERED', q: 'Hoài An' })
      )
    );

    // Clear search input and immediately open Export before 300ms debounce fires
    fireEvent.change(searchInput, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xuất báo cáo' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('Tìm theo MSSV hoặc họ tên')).toHaveValue('');

    fireEvent.click(within(dialog).getByRole('button', { name: /Tải xuống báo cáo/i }));

    await waitFor(() =>
      expect(exportsApi.exportEventAttendance).toHaveBeenCalledWith(
        'evt-1',
        expect.objectContaining({
          format: 'csv',
          status: 'REGISTERED',
          q: undefined,
        }),
        expect.any(Object)
      )
    );
    expect(await within(dialog).findByText(/Đã xuất/i)).toBeInTheDocument();
    expect(within(dialog).queryByText(/danh sách nguồn/i)).not.toBeInTheDocument();
  });

  it('omits stale sourceRowCount when roster is showing placeholder data during filter transition', async () => {
    const initialPage: EventParticipantsPage = {
      content: [],
      totalElements: 17,
      totalPages: 1,
      size: 20,
      number: 0,
      counters: { registered: 17, waitingList: 3, checkedIn: 10, pendingEvidence: 0 },
    };
    let resolveNext!: (page: EventParticipantsPage) => void;
    vi.mocked(eventsApi.fetchEventParticipants)
      .mockResolvedValueOnce(initialPage)
      .mockResolvedValueOnce(initialPage)
      .mockImplementationOnce(
        () =>
          new Promise<EventParticipantsPage>((resolve) => {
            resolveNext = resolve;
          })
      );
    vi.mocked(exportsApi.exportEventAttendance).mockResolvedValueOnce({
      blob: new Blob(['ok']),
      filename: 'event-evt-1-attendance.csv',
      rowCount: 3,
      format: 'csv',
      contentType: 'text/csv',
    });
    Object.defineProperty(URL, 'createObjectURL', {
      value: vi.fn(() => 'blob:placeholder'),
      configurable: true,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      value: vi.fn(),
      configurable: true,
    });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <EventParticipantsMonitor eventId="evt-1" eventTitle="Hội thảo An toàn Thông tin">
          <div>QR</div>
        </EventParticipantsMonitor>
      </QueryClientProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Theo dõi người tham gia' }));
    await screen.findByRole('heading', { name: 'Người tham gia' });

    fireEvent.change(screen.getByLabelText('Trạng thái đăng ký'), { target: { value: 'REGISTERED' } });
    await waitFor(() =>
      expect(eventsApi.fetchEventParticipants).toHaveBeenCalledWith(
        'evt-1',
        expect.objectContaining({ status: 'REGISTERED' })
      )
    );

    // Switch to WAITING_LIST while fetch stays pending (placeholderData active -> previous totalElements=17)
    fireEvent.change(screen.getByLabelText('Trạng thái đăng ký'), { target: { value: 'WAITING_LIST' } });
    await waitFor(() =>
      expect(eventsApi.fetchEventParticipants).toHaveBeenCalledWith(
        'evt-1',
        expect.objectContaining({ status: 'WAITING_LIST' })
      )
    );

    fireEvent.click(screen.getByRole('button', { name: 'Xuất báo cáo' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /Tải xuống báo cáo/i }));

    await waitFor(() =>
      expect(exportsApi.exportEventAttendance).toHaveBeenCalledWith(
        'evt-1',
        expect.objectContaining({ status: 'WAITING_LIST' }),
        expect.any(Object)
      )
    );
    expect(await within(dialog).findByText(/Đã xuất/i)).toBeInTheDocument();
    expect(within(dialog).queryByText(/danh sách nguồn/i)).not.toBeInTheDocument();

    resolveNext({
      ...initialPage,
      totalElements: 3,
    });
  });
});
