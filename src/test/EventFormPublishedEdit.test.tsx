import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { EventFormPage } from '../features/events/EventFormPage';
import { ApiErrorException } from '../api/client';
import * as eventsApi from '../api/events';
import type { EventDetail, OrgClass } from '../features/events/types';

vi.mock('../api/events', () => ({
  fetchEvent: vi.fn(),
  createEvent: vi.fn(),
  updateEvent: vi.fn(),
  fetchClasses: vi.fn(),
  fetchActivityCategories: vi.fn(),
}));

const classes: OrgClass[] = [
  { id: 'cls-1', code: 'K49CNTT1', name: 'Công nghệ thông tin K49 A', facultyName: 'Công nghệ thông tin' },
  { id: 'cls-2', code: 'K49CNTT2', name: 'Công nghệ thông tin K49 B', facultyName: 'Công nghệ thông tin' },
];

const publishedEvent: EventDetail = {
  id: 'evt-1',
  title: 'Hội thảo AI',
  description: 'Nội dung cũ',
  location: 'Hội trường B',
  // Giây lẻ cố ý: ô nhập thời gian của form chỉ giữ đến phút.
  startAt: '2026-12-15T09:00:37.000Z',
  endAt: '2026-12-15T11:00:00.000Z',
  registrationDeadline: '2026-12-14T23:59:00.000Z',
  attendanceOpenAt: '2026-12-15T08:45:00.000Z',
  attendanceCloseAt: '2026-12-15T11:15:00.000Z',
  attendanceMethod: 'DYNAMIC_QR',
  qrRotationSeconds: 10,
  qrGraceSeconds: 3,
  quotaTotal: 50,
  registeredCount: 32,
  remainingQuota: 18,
  registrationOpen: true,
  attendanceOpen: false,
  status: 'PUBLISHED',
  activityType: 'Hội thảo khoa học',
  activityPoints: 5,
  ownerId: 'owner-1',
  audienceClassIds: ['cls-1'],
  version: 3,
  bannerUrl: 'https://example.edu/banner.jpg',
  organizerUnit: 'Khoa CNTT',
  participationConditions: 'Sinh viên toàn trường.',
  participationFee: 'Miễn phí',
  allowOfflineSync: false,
  pools: [
    {
      id: 'pool-1',
      scopeType: 'LOP',
      scopeRef: 'K49CNTT1',
      capacity: 30,
      used: 12,
      priority: 1,
      allowOverflow: false,
      isMandatory: true,
      reservedUntil: '2026-12-14T16:00:00.000Z',
    },
    { id: 'pool-2', scopeType: 'ALL', scopeRef: 'ALL', capacity: 20, used: 20, priority: 2, allowOverflow: true, isMandatory: false },
  ],
  hasRegistrations: true,
};

const publishedWithoutRegistrations: EventDetail = {
  ...publishedEvent,
  registeredCount: 0,
  remainingQuota: 50,
  pools: publishedEvent.pools?.map((pool) => ({ ...pool, used: 0 })),
  hasRegistrations: false,
};

function Destination() {
  const location = useLocation();
  return <h2>Đã đến: {location.pathname}</h2>;
}

function renderEditPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/events/evt-1/edit']}>
        <Routes>
          <Route path="/events/:id/edit" element={<EventFormPage />} />
          <Route path="/events/:id" element={<Destination />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

async function openForm(event: EventDetail = publishedEvent) {
  vi.mocked(eventsApi.fetchEvent).mockResolvedValue(event);
  renderEditPage();
  expect(await screen.findByRole('heading', { name: 'Chỉnh sửa sự kiện' })).toBeInTheDocument();
  return screen.findByDisplayValue(event.title);
}

const saveButton = () => screen.getByRole('button', { name: /Lưu thay đổi/i });
const pool = (number: number) => within(screen.getByRole('group', { name: `Pool ${number}` }));
const capacityInput = (number: number) => pool(number).getByRole('spinbutton', { name: 'Sức chứa' });

async function editTitle(value: string) {
  fireEvent.change(await screen.findByLabelText(/Tiêu đề sự kiện/), { target: { value } });
  return value;
}

describe('EventFormPage while the published event has registrations [QE-102]', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(eventsApi.fetchClasses).mockResolvedValue(classes);
    vi.mocked(eventsApi.fetchActivityCategories).mockResolvedValue([]);
    vi.mocked(eventsApi.updateEvent).mockResolvedValue({ ...publishedEvent, version: 4 });
  });

  it('locks every field except the title, description, quota and pool capacities', async () => {
    await openForm();

    const lockedControls = [
      screen.getByLabelText(/Địa điểm tổ chức/),
      screen.getByLabelText(/Thời gian bắt đầu sự kiện/),
      screen.getByLabelText(/Thời gian kết thúc sự kiện/),
      screen.getByLabelText(/Hạn chót sinh viên đăng ký giữ chỗ/),
      screen.getByLabelText(/Mở cửa sổ điểm danh/),
      screen.getByLabelText(/Đóng cửa sổ điểm danh/),
      screen.getByLabelText(/Hạn nộp minh chứng/),
      screen.getByRole('radio', { name: /QR Động/i }),
      screen.getByRole('radio', { name: /Vị trí GPS/i }),
      screen.getByRole('checkbox', { name: /Cho phép điểm danh ngoại tuyến/ }),
      screen.getByLabelText(/Đường dẫn banner/),
      screen.getByLabelText(/Đơn vị tổ chức/),
      screen.getByLabelText(/Phí tham gia/),
      screen.getByLabelText(/Điều kiện tham gia/),
      screen.getByRole('combobox', { name: /Loại hoạt động rèn luyện/ }),
      screen.getByLabelText(/Điểm rèn luyện cộng thêm/),
      screen.getByRole('checkbox', { name: /K49CNTT1/ }),
      screen.getByRole('checkbox', { name: /K49CNTT2/ }),
      screen.getByRole('button', { name: 'Chọn tất cả các lớp' }),
      pool(1).getByRole('combobox', { name: 'Phạm vi' }),
      pool(1).getByRole('combobox', { name: 'Lớp' }),
      pool(1).getByRole('spinbutton', { name: 'Thứ tự ưu tiên' }),
      pool(1).getByLabelText('Hạn giữ chỗ (tùy chọn)'),
      pool(1).getByRole('checkbox', { name: 'Pool bắt buộc' }),
      pool(1).getByRole('checkbox', { name: 'Cho phép mượn chỗ' }),
      pool(2).getByRole('combobox', { name: 'Phạm vi' }),
      pool(2).getByRole('spinbutton', { name: 'Thứ tự ưu tiên' }),
      pool(2).getByRole('checkbox', { name: 'Cho phép mượn chỗ' }),
    ];
    for (const control of lockedControls) expect(control).toBeDisabled();

    expect(screen.getByLabelText(/Tiêu đề sự kiện/)).toBeEnabled();
    expect(screen.getByPlaceholderText(/Mô tả tóm tắt/)).toBeEnabled();
    expect(screen.getByLabelText(/Chỉ tiêu số lượng tham gia/)).toBeEnabled();
    expect(capacityInput(1)).toBeEnabled();
    expect(capacityInput(2)).toBeEnabled();

    expect(screen.getByRole('button', { name: 'Chọn tất cả các lớp' })).toHaveTextContent('Chọn tất cả các lớp');
  });

  it('offers no way to add or remove a pool', async () => {
    await openForm();

    expect(screen.queryByRole('button', { name: 'Thêm pool' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Xóa pool/ })).not.toBeInTheDocument();
  });

  it('names each locked section so a screen reader tells what is locked', async () => {
    await openForm();

    for (const name of [
      'Thông tin mở rộng',
      'Lịch trình & Đăng ký',
      'Điểm rèn luyện & Loại hoạt động',
      'Lớp đối tượng được mời tham gia',
    ]) {
      expect(screen.getByRole('group', { name })).toBeInTheDocument();
    }
    expect(within(screen.getByRole('group', { name: 'Lịch trình & Đăng ký' })).getByLabelText(/Thời gian bắt đầu sự kiện/)).toBeDisabled();
  });

  it('tells the owner what can still be edited and marks the locked sections', async () => {
    await openForm();

    expect(screen.getByRole('note')).toHaveTextContent(
      'Sự kiện đã có sinh viên đăng ký nên chỉ sửa được tiêu đề, mô tả, tổng số chỗ và sức chứa từng pool. Các thông tin khác đã khóa.'
    );
    expect(screen.getAllByText('Đã khóa')).toHaveLength(4);
  });

  it('sends the edited fields together with the stored values of the locked ones', async () => {
    await openForm();
    await editTitle('Hội thảo AI (sửa)');
    fireEvent.change(screen.getByPlaceholderText(/Mô tả tóm tắt/), { target: { value: 'Nội dung mới' } });
    fireEvent.change(screen.getByLabelText(/Chỉ tiêu số lượng tham gia/), { target: { value: '60' } });

    fireEvent.click(saveButton());

    await waitFor(() => expect(eventsApi.updateEvent).toHaveBeenCalledTimes(1));
    expect(vi.mocked(eventsApi.updateEvent).mock.calls[0][1]).toEqual({
      version: 3,
      title: 'Hội thảo AI (sửa)',
      description: 'Nội dung mới',
      quotaTotal: 60,
      location: 'Hội trường B',
      startAt: '2026-12-15T09:00:37.000Z',
      endAt: '2026-12-15T11:00:00.000Z',
      registrationDeadline: '2026-12-14T23:59:00.000Z',
      attendanceOpenAt: '2026-12-15T08:45:00.000Z',
      attendanceCloseAt: '2026-12-15T11:15:00.000Z',
      attendanceMethod: 'DYNAMIC_QR',
      audienceClassIds: ['cls-1'],
      activityType: 'Hội thảo khoa học',
      activityPoints: 5,
      bannerUrl: 'https://example.edu/banner.jpg',
      organizerUnit: 'Khoa CNTT',
      participationConditions: 'Sinh viên toàn trường.',
      participationFee: 'Miễn phí',
      allowOfflineSync: false,
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('sends every pool with its stored structure when one capacity changes', async () => {
    await openForm();
    await editTitle('Hội thảo AI (sửa)');
    fireEvent.change(capacityInput(1), { target: { value: '25' } });

    fireEvent.click(saveButton());

    await waitFor(() => expect(eventsApi.updateEvent).toHaveBeenCalledTimes(1));
    expect(vi.mocked(eventsApi.updateEvent).mock.calls[0][1].pools).toEqual([
      {
        scopeType: 'LOP',
        scopeRef: 'K49CNTT1',
        capacity: 25,
        priority: 1,
        allowOverflow: false,
        isMandatory: true,
        reservedUntil: '2026-12-14T16:00:00.000Z',
      },
      { scopeType: 'ALL', capacity: 20, priority: 2, allowOverflow: true, isMandatory: false },
    ]);
  });

  it('leaves the pools out of the request while no capacity changes', async () => {
    await openForm();
    await editTitle('Hội thảo AI (sửa)');

    fireEvent.click(saveButton());

    await waitFor(() => expect(eventsApi.updateEvent).toHaveBeenCalledTimes(1));
    expect(vi.mocked(eventsApi.updateEvent).mock.calls[0][1]).not.toHaveProperty('pools');
  });

  it('refuses a pool capacity below the seats already granted before sending', async () => {
    await openForm();
    await editTitle('Hội thảo AI (sửa)');
    fireEvent.change(capacityInput(2), { target: { value: '19' } });

    fireEvent.click(saveButton());

    expect(
      await pool(2).findByText('Sức chứa pool không được thấp hơn số suất đã cấp (20).')
    ).toBeInTheDocument();
    expect(capacityInput(2)).toHaveAttribute('aria-invalid', 'true');
    expect(eventsApi.updateEvent).not.toHaveBeenCalled();
  });

  it('refuses a quota below the number of registered students before sending', async () => {
    await openForm({ ...publishedEvent, pools: [] });
    await editTitle('Hội thảo AI (sửa)');
    fireEvent.change(screen.getByLabelText(/Chỉ tiêu số lượng tham gia/), { target: { value: '31' } });

    fireEvent.click(saveButton());

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Tổng số chỗ không được thấp hơn số người đã đăng ký (32).'
    );
    expect(eventsApi.updateEvent).not.toHaveBeenCalled();
  });

  it('still refuses a quota below the total pool capacity', async () => {
    await openForm();
    await editTitle('Hội thảo AI (sửa)');
    fireEvent.change(screen.getByLabelText(/Chỉ tiêu số lượng tham gia/), { target: { value: '45' } });

    fireEvent.click(saveButton());

    expect(
      await screen.findByText('Tổng sức chứa các pool (50) không được vượt tổng số chỗ (45).')
    ).toBeInTheDocument();
    expect(eventsApi.updateEvent).not.toHaveBeenCalled();
  });

  it('refuses a title that is too short before sending', async () => {
    await openForm();
    await editTitle('AI');

    fireEvent.click(saveButton());

    expect((await screen.findByRole('alert')).textContent).toBe('Tiêu đề sự kiện phải từ 3 ký tự trở lên.');
    expect(eventsApi.updateEvent).not.toHaveBeenCalled();
  });

  it('names the locked fields the server refused', async () => {
    const serverMessage =
      'Sự kiện đã có đăng ký nên chỉ sửa được tiêu đề, mô tả và sức chứa; không đổi được giờ, địa điểm, lớp đối tượng và các cấu hình khác.';
    vi.mocked(eventsApi.updateEvent).mockRejectedValue(
      new ApiErrorException(409, { code: 'VERSION_CONFLICT', message: serverMessage, details: { fields: ['startAt', 'pools[1].priority'] } })
    );
    await openForm();
    await editTitle('Hội thảo AI (sửa)');

    fireEvent.click(saveButton());

    const banner = await screen.findByRole('alert');
    expect(banner.textContent).toBe(
      `${serverMessage} (Các trường không được sửa: Thời gian bắt đầu sự kiện, Thứ tự ưu tiên của pool Toàn trường.)`
    );
    expect(eventsApi.updateEvent).toHaveBeenCalledTimes(1);
  });

  it('shows a capacity error of the server under that pool', async () => {
    vi.mocked(eventsApi.updateEvent).mockRejectedValue(
      new ApiErrorException(400, {
        code: 'VALIDATION_FAILED',
        message: 'Thông tin sự kiện không hợp lệ.',
        details: { fields: { 'pools[0].capacity': 'Sức chứa pool không được thấp hơn số suất đã cấp (12).' } },
      })
    );
    await openForm();
    await editTitle('Hội thảo AI (sửa)');
    fireEvent.change(capacityInput(1), { target: { value: '5' } });

    fireEvent.click(saveButton());

    expect(await pool(1).findByText('Sức chứa pool không được thấp hơn số suất đã cấp (12).')).toBeInTheDocument();
    expect(capacityInput(1)).toHaveAttribute('aria-invalid', 'true');
  });

  it('keeps the form and shows the server message when a non-API error happens', async () => {
    vi.mocked(eventsApi.updateEvent).mockRejectedValue(new TypeError('Failed to fetch'));
    await openForm();
    await editTitle('Hội thảo AI (sửa)');

    fireEvent.click(saveButton());

    const banner = await screen.findByRole('alert');
    expect(banner.textContent).toBe('Không thể lưu sự kiện.');
    expect(saveButton()).toBeEnabled();
  });
});

describe('EventFormPage while the published event has no registration [QE-102]', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(eventsApi.fetchClasses).mockResolvedValue(classes);
    vi.mocked(eventsApi.fetchActivityCategories).mockResolvedValue([]);
    vi.mocked(eventsApi.updateEvent).mockResolvedValue({
      ...publishedWithoutRegistrations,
      status: 'DRAFT',
      registrationOpen: false,
      version: 4,
    });
  });

  it('keeps every field editable and warns that saving returns the event to a draft', async () => {
    await openForm(publishedWithoutRegistrations);

    expect(screen.getByLabelText(/Địa điểm tổ chức/)).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Chọn tất cả các lớp' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Thêm pool' })).toBeEnabled();
    expect(screen.queryByText('Đã khóa')).not.toBeInTheDocument();
    expect(screen.getByRole('note')).toHaveTextContent(
      'Sự kiện đã công bố nhưng chưa có sinh viên đăng ký nên bạn sửa được mọi thông tin. Lưu thay đổi sẽ đưa sự kiện về trạng thái bản nháp: sinh viên tạm thời không thấy sự kiện cho tới khi bạn xem trước và công bố lại.'
    );
  });

  it('asks before saving because the event goes back to a draft', async () => {
    await openForm(publishedWithoutRegistrations);
    await editTitle('Hội thảo AI (sửa)');

    fireEvent.click(saveButton());

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Lưu thay đổi và đưa sự kiện về bản nháp?');
    expect(eventsApi.updateEvent).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu và về bản nháp' }));

    await waitFor(() => expect(eventsApi.updateEvent).toHaveBeenCalledTimes(1));
    expect(vi.mocked(eventsApi.updateEvent).mock.calls[0][1]).toMatchObject({
      title: 'Hội thảo AI (sửa)',
      version: 3,
      startAt: '2026-12-15T09:00:00.000Z',
      pools: [
        {
          scopeType: 'LOP',
          scopeRef: 'K49CNTT1',
          capacity: 30,
          priority: 1,
          allowOverflow: false,
          isMandatory: true,
          reservedUntil: '2026-12-14T16:00:00.000Z',
        },
        { scopeType: 'ALL', capacity: 20, priority: 2, allowOverflow: true, isMandatory: false },
      ],
    });
    expect(await screen.findByRole('heading', { name: 'Đã đến: /events/evt-1' })).toBeInTheDocument();
  });

  it('keeps the event published when the owner backs out of the confirmation', async () => {
    await openForm(publishedWithoutRegistrations);
    await editTitle('Hội thảo AI (sửa)');

    fireEvent.click(saveButton());
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Không lưu' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(eventsApi.updateEvent).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/Tiêu đề sự kiện/)).toHaveValue('Hội thảo AI (sửa)');
    expect(saveButton()).toBeEnabled();
  });

  it('closes the confirmation and shows the error when the server rejects the change', async () => {
    const serverMessage = 'Dữ liệu đã bị thay đổi bởi người khác, vui lòng tải lại.';
    vi.mocked(eventsApi.updateEvent).mockRejectedValue(
      new ApiErrorException(409, { code: 'VERSION_CONFLICT', message: serverMessage })
    );
    await openForm(publishedWithoutRegistrations);
    await editTitle('Hội thảo AI (sửa)');

    fireEvent.click(saveButton());
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Lưu và về bản nháp' }));

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Dữ liệu sự kiện đã bị thay đổi bởi người khác. Vui lòng tải lại trang và thử lại.'
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('EventFormPage for a cancelled event [QE-102]', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(eventsApi.fetchClasses).mockResolvedValue(classes);
    vi.mocked(eventsApi.fetchActivityCategories).mockResolvedValue([]);
  });

  it('refuses to open the form of a cancelled event', async () => {
    vi.mocked(eventsApi.fetchEvent).mockResolvedValue({
      ...publishedEvent,
      status: 'CANCELLED',
      cancelReason: 'Phòng họp bị sự cố điện.',
    });
    renderEditPage();

    expect(await screen.findByText('Sự kiện đã hủy nên không thể chỉnh sửa.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Chỉnh sửa sự kiện' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Lưu thay đổi/i })).not.toBeInTheDocument();
    expect(eventsApi.updateEvent).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('link', { name: /Quay lại chi tiết sự kiện/ }));

    expect(await screen.findByRole('heading', { name: 'Đã đến: /events/evt-1' })).toBeInTheDocument();
  });
});
