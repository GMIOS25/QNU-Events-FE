import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { EventFormPage } from '../features/events/EventFormPage';
import { ApiErrorException } from '../api/client';
import * as eventsApi from '../api/events';
import { COMMON_ACTIVITY_TYPES } from '../features/events/types';
import type { EventDetail, EventPool, OrgClass } from '../features/events/types';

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

const categories = [
  { code: 'SCIENCE_SEMINAR', name: 'Hội thảo khoa học', defaultPoints: 5 },
  { code: 'WORKSHOP', name: 'Workshop', defaultPoints: 3 },
];

const savedEvent: EventDetail = {
  id: 'evt-1',
  title: 'Hội thảo AI',
  description: 'Nội dung mô tả',
  location: 'Hội trường B',
  startAt: '2026-12-15T09:00:00Z',
  endAt: '2026-12-15T11:00:00Z',
  registrationDeadline: '2026-12-14T23:59:00Z',
  attendanceOpenAt: '2026-12-15T08:45:00Z',
  attendanceCloseAt: '2026-12-15T11:15:00Z',
  attendanceMethod: 'DYNAMIC_QR',
  qrRotationSeconds: 10,
  qrGraceSeconds: 3,
  quotaTotal: 50,
  registeredCount: 0,
  remainingQuota: 50,
  registrationOpen: false,
  attendanceOpen: false,
  status: 'DRAFT',
  activityType: 'Hội thảo khoa học',
  activityPoints: 5,
  ownerId: 'owner-1',
  audienceClassIds: ['cls-1'],
  version: 3,
};

const savedPools: EventPool[] = [
  {
    id: 'pool-1',
    scopeType: 'LOP',
    scopeRef: 'K49CNTT1',
    capacity: 30,
    used: 0,
    priority: 1,
    allowOverflow: false,
    isMandatory: false,
  },
  {
    id: 'pool-2',
    scopeType: 'ALL',
    scopeRef: 'ALL',
    capacity: 20,
    used: 0,
    priority: 2,
    allowOverflow: true,
    isMandatory: false,
    reservedUntil: '2026-12-14T16:00:00.000Z',
  },
];

const CAPACITY_ERROR = 'Sức chứa pool tối thiểu là 1.';
const SCOPE_REQUIRED_ERROR = 'Phạm vi pool là bắt buộc.';
const DUPLICATE_SCOPE_ERROR = 'Trùng phạm vi với một pool khác trong cùng sự kiện.';
const TOTAL_CAPACITY_ERROR = 'Tổng sức chứa các pool (51) không được vượt tổng số chỗ (50).';

function renderPageAt(path: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  const view = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/events/new" element={<EventFormPage />} />
          <Route path="/events/:id/edit" element={<EventFormPage />} />
          <Route path="*" element={null} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );

  return { queryClient, ...view };
}

async function openCreatePage() {
  renderPageAt('/events/new');
  expect(await screen.findByRole('heading', { name: 'Tạo sự kiện mới' })).toBeInTheDocument();
  await screen.findByRole('checkbox', { name: 'K49CNTT1 (Công nghệ thông tin K49 A)' });
}

async function openEditPage() {
  renderPageAt('/events/evt-1/edit');
  expect(await screen.findByRole('heading', { name: 'Chỉnh sửa sự kiện' })).toBeInTheDocument();
  await screen.findByDisplayValue(savedEvent.title);
}

function fillRequiredFields() {
  fireEvent.change(screen.getByLabelText(/^Tiêu đề sự kiện/), { target: { value: 'Hội thảo AI' } });
  fireEvent.change(screen.getByLabelText(/^Địa điểm tổ chức/), { target: { value: 'Hội trường B' } });
  fireEvent.change(screen.getByLabelText(/^Thời gian bắt đầu sự kiện/), {
    target: { value: '2026-12-15T14:00' },
  });
  fireEvent.change(screen.getByLabelText(/^Thời gian kết thúc sự kiện/), {
    target: { value: '2026-12-15T16:00' },
  });
  fireEvent.change(screen.getByLabelText(/^Hạn chót sinh viên đăng ký giữ chỗ/), {
    target: { value: '2026-12-14T23:59' },
  });
  fireEvent.change(screen.getByLabelText(/^Mở cửa sổ điểm danh QR/), {
    target: { value: '2026-12-15T13:45' },
  });
  fireEvent.change(screen.getByLabelText(/^Đóng cửa sổ điểm danh QR/), {
    target: { value: '2026-12-15T16:15' },
  });
  fireEvent.click(screen.getByRole('checkbox', { name: 'K49CNTT1 (Công nghệ thông tin K49 A)' }));
}

function submitForm() {
  fireEvent.submit(screen.getByRole('button', { name: /Tạo bản nháp sự kiện|Lưu thay đổi/ }).closest('form')!);
}

function activityTypeSelect() {
  return screen.getByRole('combobox', { name: 'Loại hoạt động rèn luyện' });
}

function activityTypeOptions() {
  return within(activityTypeSelect())
    .getAllByRole('option')
    .map((option) => option.textContent);
}

function resetApiMocks(event: EventDetail = savedEvent) {
  vi.resetAllMocks();
  vi.mocked(eventsApi.fetchEvent).mockResolvedValue(event);
  vi.mocked(eventsApi.fetchClasses).mockResolvedValue(classes);
  vi.mocked(eventsApi.fetchActivityCategories).mockResolvedValue(categories);
  vi.mocked(eventsApi.createEvent).mockResolvedValue({ ...savedEvent, id: 'evt-new' });
  vi.mocked(eventsApi.updateEvent).mockResolvedValue({ ...savedEvent, version: 4 });
}

describe('EventFormPage activity categories [QE-12]', () => {
  beforeEach(() => {
    resetApiMocks();
  });

  it('lists the activity categories of the server and sends the selected name', async () => {
    await openCreatePage();
    await waitFor(() => expect(activityTypeOptions()).toEqual(['Hội thảo khoa học', 'Workshop']));

    fireEvent.change(activityTypeSelect(), { target: { value: 'Workshop' } });
    fillRequiredFields();
    submitForm();

    await waitFor(() => expect(eventsApi.createEvent).toHaveBeenCalledTimes(1));
    expect(eventsApi.createEvent).toHaveBeenCalledWith(expect.objectContaining({ activityType: 'Workshop' }));
  });

  it('falls back to the built-in list while the categories cannot be loaded', async () => {
    vi.mocked(eventsApi.fetchActivityCategories).mockRejectedValue(new Error('mạng lỗi'));

    const { queryClient } = renderPageAt('/events/new');
    expect(await screen.findByRole('heading', { name: 'Tạo sự kiện mới' })).toBeInTheDocument();
    // Chỉ kết luận sau khi request đã thất bại hẳn, không phải khi còn đang tải.
    await waitFor(() => expect(queryClient.getQueryState(['activity-categories'])?.status).toBe('error'));

    expect(activityTypeOptions()).toEqual([...COMMON_ACTIVITY_TYPES]);
  });

  it('uses the first category of the server when the built-in default is not one of them', async () => {
    vi.mocked(eventsApi.fetchActivityCategories).mockResolvedValue([
      { code: 'WORKSHOP', name: 'Workshop', defaultPoints: 3 },
    ]);

    await openCreatePage();
    await waitFor(() => expect(activityTypeOptions()).toEqual(['Workshop']));
    expect(activityTypeSelect()).toHaveValue('Workshop');

    fillRequiredFields();
    submitForm();

    await waitFor(() => expect(eventsApi.createEvent).toHaveBeenCalledTimes(1));
    expect(eventsApi.createEvent).toHaveBeenCalledWith(expect.objectContaining({ activityType: 'Workshop' }));
  });

  it('keeps a stored activity type that is not a category as an option', async () => {
    vi.mocked(eventsApi.fetchEvent).mockResolvedValue({
      ...savedEvent,
      activityType: 'Hội thảo chuyên ngành cũ',
    });

    await openEditPage();
    await waitFor(() =>
      expect(activityTypeOptions()).toEqual([
        'Hội thảo chuyên ngành cũ',
        'Hội thảo khoa học',
        'Workshop',
      ])
    );
    expect(activityTypeSelect()).toHaveValue('Hội thảo chuyên ngành cũ');
  });
});

describe('EventFormPage optional metadata [QE-12]', () => {
  beforeEach(() => {
    resetApiMocks();
  });

  it('sends the optional metadata that was filled in and trims it', async () => {
    await openCreatePage();
    fillRequiredFields();
    fireEvent.change(screen.getByLabelText(/^Đường dẫn banner/), {
      target: { value: '  https://example.edu/banner.png  ' },
    });
    fireEvent.change(screen.getByLabelText(/^Đơn vị tổ chức/), {
      target: { value: ' Khoa Công nghệ thông tin ' },
    });
    fireEvent.change(screen.getByLabelText(/^Phí tham gia/), { target: { value: 'Miễn phí' } });
    fireEvent.change(screen.getByLabelText(/^Điều kiện tham gia/), {
      target: { value: 'Sinh viên toàn trường' },
    });
    fireEvent.change(screen.getByLabelText(/^Hạn nộp minh chứng/), {
      target: { value: '2026-12-16T16:15' },
    });
    submitForm();

    await waitFor(() => expect(eventsApi.createEvent).toHaveBeenCalledTimes(1));
    expect(eventsApi.createEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        bannerUrl: 'https://example.edu/banner.png',
        organizerUnit: 'Khoa Công nghệ thông tin',
        participationFee: 'Miễn phí',
        participationConditions: 'Sinh viên toàn trường',
        evidenceDeadline: new Date('2026-12-16T16:15').toISOString(),
        allowOfflineSync: true,
      })
    );
  });

  it('leaves the optional fields out of the request while they are empty', async () => {
    await openCreatePage();
    fillRequiredFields();
    submitForm();

    await waitFor(() => expect(eventsApi.createEvent).toHaveBeenCalledTimes(1));
    const payload = vi.mocked(eventsApi.createEvent).mock.calls[0][0];
    expect(payload).not.toHaveProperty('bannerUrl');
    expect(payload).not.toHaveProperty('organizerUnit');
    expect(payload).not.toHaveProperty('participationConditions');
    expect(payload).not.toHaveProperty('participationFee');
    expect(payload).not.toHaveProperty('evidenceDeadline');
  });

  it('turns offline attendance off when the switch is unchecked', async () => {
    await openCreatePage();
    const offlineSwitch = screen.getByRole('checkbox', { name: /^Cho phép điểm danh ngoại tuyến/ });
    expect(offlineSwitch).toBeChecked();

    fireEvent.click(offlineSwitch);
    fillRequiredFields();
    submitForm();

    await waitFor(() => expect(eventsApi.createEvent).toHaveBeenCalledTimes(1));
    expect(eventsApi.createEvent).toHaveBeenCalledWith(expect.objectContaining({ allowOfflineSync: false }));
  });

  it.each([
    'ftp://example.edu/banner.png',
    'https:///banner.png',
    'example.edu/banner.png',
    'https://example.edu/banner image.png',
  ])(
    'rejects the banner address "%s" before sending',
    async (bannerUrl) => {
      await openCreatePage();
      fillRequiredFields();
      fireEvent.change(screen.getByLabelText(/^Đường dẫn banner/), { target: { value: bannerUrl } });
      submitForm();

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Đường dẫn banner phải là địa chỉ http:// hoặc https://.'
      );
      expect(eventsApi.createEvent).not.toHaveBeenCalled();
    }
  );

  it('rejects an evidence deadline before the attendance close time before sending', async () => {
    await openCreatePage();
    fillRequiredFields();
    fireEvent.change(screen.getByLabelText(/^Hạn nộp minh chứng/), {
      target: { value: '2026-12-15T16:00' },
    });
    submitForm();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Hạn nộp minh chứng phải lớn hơn hoặc bằng thời gian đóng điểm danh.'
    );
    expect(eventsApi.createEvent).not.toHaveBeenCalled();
  });

  it('rejects a title longer than 255 characters before sending', async () => {
    await openCreatePage();
    fillRequiredFields();
    fireEvent.change(screen.getByLabelText(/^Tiêu đề sự kiện/), { target: { value: 'a'.repeat(256) } });
    submitForm();

    expect(await screen.findByRole('alert')).toHaveTextContent('Tiêu đề sự kiện không vượt quá 255 ký tự.');
    expect(eventsApi.createEvent).not.toHaveBeenCalled();
  });

  it('loads the optional metadata of an existing event into the form', async () => {
    vi.mocked(eventsApi.fetchEvent).mockResolvedValue({
      ...savedEvent,
      bannerUrl: 'https://example.edu/banner.png',
      organizerUnit: 'Khoa Công nghệ thông tin',
      participationConditions: 'Sinh viên toàn trường',
      participationFee: 'Miễn phí',
      allowOfflineSync: false,
      evidenceDeadline: '2026-12-16T09:15:00.000Z',
    });

    await openEditPage();

    expect(screen.getByLabelText(/^Đường dẫn banner/)).toHaveValue('https://example.edu/banner.png');
    expect(screen.getByLabelText(/^Đơn vị tổ chức/)).toHaveValue('Khoa Công nghệ thông tin');
    expect(screen.getByLabelText(/^Điều kiện tham gia/)).toHaveValue('Sinh viên toàn trường');
    expect(screen.getByLabelText(/^Phí tham gia/)).toHaveValue('Miễn phí');
    expect(screen.getByRole('checkbox', { name: /^Cho phép điểm danh ngoại tuyến/ })).not.toBeChecked();
    const deadlineInput = screen.getByLabelText(/^Hạn nộp minh chứng/) as HTMLInputElement;
    expect(new Date(deadlineInput.value).toISOString()).toBe('2026-12-16T09:15:00.000Z');
  });
});

function addPool() {
  fireEvent.click(screen.getByRole('button', { name: 'Thêm pool' }));
  const groups = screen.getAllByRole('group', { name: /^Pool \d+$/ });
  return groups[groups.length - 1];
}

function saveButton() {
  return screen.getByRole('button', { name: /Tạo bản nháp sự kiện|Lưu thay đổi/ });
}

describe('EventFormPage quota pools [QE-12]', () => {
  beforeEach(() => {
    resetApiMocks();
  });

  it('sends the pools added to the form with numbers and booleans', async () => {
    await openCreatePage();
    fillRequiredFields();

    const first = addPool();
    fireEvent.change(within(first).getByRole('combobox', { name: 'Lớp' }), {
      target: { value: 'K49CNTT1' },
    });
    fireEvent.change(within(first).getByRole('spinbutton', { name: 'Sức chứa' }), {
      target: { value: '30' },
    });
    fireEvent.click(within(first).getByRole('checkbox', { name: 'Pool bắt buộc' }));

    const second = addPool();
    fireEvent.change(within(second).getByRole('combobox', { name: 'Phạm vi' }), {
      target: { value: 'ALL' },
    });
    fireEvent.change(within(second).getByRole('spinbutton', { name: 'Sức chứa' }), {
      target: { value: '20' },
    });
    fireEvent.click(within(second).getByRole('checkbox', { name: 'Cho phép mượn chỗ' }));
    fireEvent.change(within(second).getByLabelText('Hạn giữ chỗ (tùy chọn)'), {
      target: { value: '2026-12-14T23:59' },
    });

    expect(screen.getByText('Tổng sức chứa: 50 / 50 suất')).toBeInTheDocument();
    submitForm();

    await waitFor(() => expect(eventsApi.createEvent).toHaveBeenCalledTimes(1));
    expect(eventsApi.createEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        pools: [
          {
            scopeType: 'LOP',
            scopeRef: 'K49CNTT1',
            capacity: 30,
            priority: 1,
            allowOverflow: false,
            isMandatory: true,
          },
          {
            scopeType: 'ALL',
            capacity: 20,
            priority: 2,
            allowOverflow: true,
            isMandatory: false,
            reservedUntil: new Date('2026-12-14T23:59').toISOString(),
          },
        ],
      })
    );
  });

  it('sends an empty pools list when no pool is added', async () => {
    await openCreatePage();
    fillRequiredFields();
    submitForm();

    await waitFor(() => expect(eventsApi.createEvent).toHaveBeenCalledTimes(1));
    expect(eventsApi.createEvent).toHaveBeenCalledWith(expect.objectContaining({ pools: [] }));
  });

  it('offers only the classes chosen as the audience to a class pool', async () => {
    await openCreatePage();
    fillRequiredFields();
    fireEvent.click(screen.getByRole('checkbox', { name: 'K49CNTT2 (Công nghệ thông tin K49 B)' }));

    const classSelect = within(addPool()).getByRole('combobox', { name: 'Lớp' });

    expect(within(classSelect).getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Chọn lớp…',
      'K49CNTT1 (Công nghệ thông tin K49 A)',
      'K49CNTT2 (Công nghệ thông tin K49 B)',
    ]);

    fireEvent.click(screen.getByRole('checkbox', { name: 'K49CNTT1 (Công nghệ thông tin K49 A)' }));

    expect(within(classSelect).getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Chọn lớp…',
      'K49CNTT2 (Công nghệ thông tin K49 B)',
    ]);
  });

  it('blocks submitting while the total pool capacity exceeds the quota', async () => {
    await openCreatePage();
    fillRequiredFields();
    const first = addPool();
    fireEvent.change(within(first).getByRole('combobox', { name: 'Lớp' }), {
      target: { value: 'K49CNTT1' },
    });
    fireEvent.change(within(first).getByRole('spinbutton', { name: 'Sức chứa' }), {
      target: { value: '30' },
    });
    const second = addPool();
    fireEvent.change(within(second).getByRole('combobox', { name: 'Phạm vi' }), {
      target: { value: 'ALL' },
    });
    fireEvent.change(within(second).getByRole('spinbutton', { name: 'Sức chứa' }), {
      target: { value: '21' },
    });
    submitForm();

    expect(await screen.findByRole('alert')).toHaveTextContent(TOTAL_CAPACITY_ERROR);
    expect(screen.getByText('Tổng sức chứa: 51 / 50 suất (vượt chỉ tiêu)')).toBeInTheDocument();
    expect(eventsApi.createEvent).not.toHaveBeenCalled();
  });

  it('drops the total capacity message once the quota is raised', async () => {
    await openCreatePage();
    fillRequiredFields();
    const pool = addPool();
    fireEvent.change(within(pool).getByRole('combobox', { name: 'Phạm vi' }), {
      target: { value: 'ALL' },
    });
    fireEvent.change(within(pool).getByRole('spinbutton', { name: 'Sức chứa' }), {
      target: { value: '51' },
    });
    submitForm();

    expect(await screen.findByRole('alert')).toHaveTextContent(TOTAL_CAPACITY_ERROR);

    fireEvent.change(screen.getByLabelText(/^Chỉ tiêu số lượng tham gia/), {
      target: { value: '60' },
    });

    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(screen.getByText('Tổng sức chứa: 51 / 60 suất')).toBeInTheDocument();
  });

  it('clears the class error of a pool once its class is chosen as audience again', async () => {
    const secondClass = 'K49CNTT2 (Công nghệ thông tin K49 B)';
    const classError = 'Mã lớp K49CNTT2 không nằm trong danh sách lớp đối tượng của sự kiện.';
    await openCreatePage();
    fillRequiredFields();
    fireEvent.click(screen.getByRole('checkbox', { name: secondClass }));
    const pool = addPool();
    fireEvent.change(within(pool).getByRole('combobox', { name: 'Lớp' }), {
      target: { value: 'K49CNTT2' },
    });
    fireEvent.change(within(pool).getByRole('spinbutton', { name: 'Sức chứa' }), {
      target: { value: '10' },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: secondClass }));
    submitForm();

    expect(await within(pool).findByText(classError)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox', { name: secondClass }));

    await waitFor(() => expect(within(pool).queryByText(classError)).not.toBeInTheDocument());
    expect(eventsApi.createEvent).not.toHaveBeenCalled();
  });

  it('shows the error of each invalid pool under that pool and sends nothing', async () => {
    await openCreatePage();
    fillRequiredFields();
    const pool = addPool();
    submitForm();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Thông tin pool giữ chỗ chưa hợp lệ. Xem các trường được đánh dấu bên dưới.'
    );
    expect(within(pool).getByText(SCOPE_REQUIRED_ERROR)).toBeInTheDocument();
    expect(within(pool).getByText(CAPACITY_ERROR)).toBeInTheDocument();
    expect(eventsApi.createEvent).not.toHaveBeenCalled();

    fireEvent.change(within(pool).getByRole('spinbutton', { name: 'Sức chứa' }), {
      target: { value: '5' },
    });

    await waitFor(() => expect(within(pool).queryByText(CAPACITY_ERROR)).not.toBeInTheDocument());
  });

  it('marks the second of two whole-university pools and sends nothing', async () => {
    await openCreatePage();
    fillRequiredFields();
    for (const pool of [addPool(), addPool()]) {
      fireEvent.change(within(pool).getByRole('combobox', { name: 'Phạm vi' }), {
        target: { value: 'ALL' },
      });
      fireEvent.change(within(pool).getByRole('spinbutton', { name: 'Sức chứa' }), {
        target: { value: '10' },
      });
    }
    submitForm();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Thông tin pool giữ chỗ chưa hợp lệ. Xem các trường được đánh dấu bên dưới.'
    );
    expect(
      within(screen.getByRole('group', { name: 'Pool 2' })).getByText(DUPLICATE_SCOPE_ERROR)
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('group', { name: 'Pool 1' })).queryByText(DUPLICATE_SCOPE_ERROR)
    ).not.toBeInTheDocument();
    expect(eventsApi.createEvent).not.toHaveBeenCalled();
  });

  it('reloads the saved pools when editing and sends all of them back', async () => {
    vi.mocked(eventsApi.fetchEvent).mockResolvedValue({ ...savedEvent, pools: savedPools });

    await openEditPage();

    const first = screen.getByRole('group', { name: 'Pool 1' });
    expect(within(first).getByRole('combobox', { name: 'Lớp' })).toHaveValue('K49CNTT1');
    expect(within(first).getByRole('spinbutton', { name: 'Sức chứa' })).toHaveValue(30);
    const second = screen.getByRole('group', { name: 'Pool 2' });
    expect(within(second).getByRole('combobox', { name: 'Phạm vi' })).toHaveValue('ALL');
    expect(within(second).getByRole('checkbox', { name: 'Cho phép mượn chỗ' })).toBeChecked();
    expect(screen.getByText('Tổng sức chứa: 50 / 50 suất')).toBeInTheDocument();

    fireEvent.click(saveButton());

    await waitFor(() => expect(eventsApi.updateEvent).toHaveBeenCalledTimes(1));
    expect(eventsApi.updateEvent).toHaveBeenCalledWith(
      'evt-1',
      expect.objectContaining({
        version: 3,
        pools: [
          {
            scopeType: 'LOP',
            scopeRef: 'K49CNTT1',
            capacity: 30,
            priority: 1,
            allowOverflow: false,
            isMandatory: false,
          },
          {
            scopeType: 'ALL',
            capacity: 20,
            priority: 2,
            allowOverflow: true,
            isMandatory: false,
            reservedUntil: '2026-12-14T16:00:00.000Z',
          },
        ],
      })
    );
  });
});

const POOL_CAPACITY_REJECTION = new ApiErrorException(400, {
  code: 'VALIDATION_FAILED',
  message: 'Thông tin sự kiện không hợp lệ.',
  details: { fields: { 'pools[1].capacity': CAPACITY_ERROR } },
});

describe('EventFormPage pool errors from the server [QE-12]', () => {
  beforeEach(() => {
    resetApiMocks({ ...savedEvent, pools: savedPools });
  });

  it('shows the error of a pool under that pool', async () => {
    vi.mocked(eventsApi.updateEvent).mockRejectedValue(
      new ApiErrorException(400, {
        code: 'VALIDATION_FAILED',
        message: 'Thông tin sự kiện không hợp lệ.',
        details: { fields: { 'pools[1].capacity': CAPACITY_ERROR, pools: TOTAL_CAPACITY_ERROR } },
      })
    );

    await openEditPage();
    fireEvent.click(saveButton());

    const banner = await screen.findByRole('alert');
    expect(banner).toHaveTextContent(TOTAL_CAPACITY_ERROR);
    expect(banner).not.toHaveTextContent('pools[1]');
    expect(
      within(screen.getByRole('group', { name: 'Pool 2' })).getByText(CAPACITY_ERROR)
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('group', { name: 'Pool 1' })).queryByText(CAPACITY_ERROR)
    ).not.toBeInTheDocument();
  });

  it('clears the pool errors of the server once the pools are edited', async () => {
    vi.mocked(eventsApi.updateEvent).mockRejectedValue(POOL_CAPACITY_REJECTION);

    await openEditPage();
    const second = screen.getByRole('group', { name: 'Pool 2' });
    fireEvent.click(saveButton());
    expect(await within(second).findByText(CAPACITY_ERROR)).toBeInTheDocument();

    fireEvent.change(within(second).getByRole('spinbutton', { name: 'Sức chứa' }), {
      target: { value: '25' },
    });

    await waitFor(() => expect(within(second).queryByText(CAPACITY_ERROR)).not.toBeInTheDocument());
  });

  it('drops the pool errors of an earlier failure when a later one is not about pools', async () => {
    const conflictMessage = 'Sự kiện đã có pool được cấp suất nên không thể thay đổi danh sách pool.';
    vi.mocked(eventsApi.updateEvent)
      .mockRejectedValueOnce(POOL_CAPACITY_REJECTION)
      .mockRejectedValueOnce(
        new ApiErrorException(409, { code: 'VERSION_CONFLICT', message: conflictMessage })
      );

    await openEditPage();
    const second = screen.getByRole('group', { name: 'Pool 2' });
    fireEvent.click(saveButton());
    expect(await within(second).findByText(CAPACITY_ERROR)).toBeInTheDocument();

    fireEvent.click(saveButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(conflictMessage);
    await waitFor(() => expect(within(second).queryByText(CAPACITY_ERROR)).not.toBeInTheDocument());
  });

  it('shows the server reason when the pools of the event are already in use', async () => {
    vi.mocked(eventsApi.updateEvent).mockRejectedValue(
      new ApiErrorException(409, {
        code: 'VERSION_CONFLICT',
        message: 'Sự kiện đã có pool được cấp suất nên không thể thay đổi danh sách pool.',
      })
    );

    await openEditPage();
    fireEvent.click(saveButton());

    const banner = await screen.findByRole('alert');
    expect(banner).toHaveTextContent(
      'Sự kiện đã có pool được cấp suất nên không thể thay đổi danh sách pool.'
    );
    expect(banner).not.toHaveTextContent('đã bị thay đổi bởi người khác');
  });
});
