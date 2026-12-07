import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { EventDetailPage } from '../features/events/EventDetailPage';
import { ToastProvider } from '../components/Toast';
import { ApiErrorException } from '../api/client';
import * as eventsApi from '../api/events';
import type { EventDetail } from '../features/events/types';

vi.mock('../api/events', () => ({
  fetchEvent: vi.fn(),
  previewEvent: vi.fn(),
  publishEvent: vi.fn(),
  fetchMyRegistration: vi.fn(),
  registerEvent: vi.fn(),
  cancelRegistration: vi.fn(),
  checkInQr: vi.fn(),
}));

vi.mock('../features/auth/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'owner-1', roles: ['EVENT_OWNER'] },
    hasRole: (role: string) => role === 'EVENT_OWNER',
  }),
}));

const draftEvent: EventDetail = {
  id: 'evt-draft',
  title: 'Hội thảo AI',
  location: 'Hội trường B',
  startAt: '2026-12-15T09:00:00Z',
  endAt: '2026-12-15T11:00:00Z',
  registrationDeadline: '2026-12-14T23:59:59Z',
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

// Khác version của sự kiện để phát hiện việc gửi nhầm version thay vì previewVersion.
const PREVIEW_VERSION = 7;

function renderDraftDetailPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <MemoryRouter initialEntries={['/events/evt-draft']}>
          <Routes>
            <Route path="/events/:id" element={<EventDetailPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>
  );
}

async function openPreviewModal() {
  fireEvent.click(await screen.findByRole('button', { name: /Xem trước & Công bố/i }));
  return screen.findByRole('button', { name: /Xác nhận công bố/i });
}

async function confirmAndPublish() {
  fireEvent.click(await screen.findByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: /Xác nhận công bố/i }));
}

describe('EventDetailPage publish flow [QE-65]', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(eventsApi.fetchEvent).mockResolvedValue(draftEvent);
    vi.mocked(eventsApi.previewEvent).mockResolvedValue({
      event: draftEvent,
      previewVersion: PREVIEW_VERSION,
    });
  });

  it('loads the preview and keeps publish disabled until the owner confirms', async () => {
    renderDraftDetailPage();
    const confirmButton = await openPreviewModal();

    expect(eventsApi.previewEvent).toHaveBeenCalledTimes(1);
    expect(eventsApi.previewEvent).toHaveBeenCalledWith('evt-draft');
    expect(confirmButton).toBeDisabled();
    expect(screen.getByRole('checkbox')).not.toBeChecked();

    fireEvent.click(confirmButton);

    expect(eventsApi.publishEvent).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('checkbox'));

    await waitFor(() => expect(confirmButton).toBeEnabled());
    expect(eventsApi.publishEvent).not.toHaveBeenCalled();
  });

  it('publishes exactly once with confirm: true and the previewVersion returned by preview', async () => {
    vi.mocked(eventsApi.publishEvent).mockResolvedValue({ ...draftEvent, status: 'PUBLISHED' });

    renderDraftDetailPage();
    await openPreviewModal();

    await confirmAndPublish();

    await waitFor(() => expect(screen.queryByRole('checkbox')).not.toBeInTheDocument());
    expect(eventsApi.publishEvent).toHaveBeenCalledTimes(1);
    expect(eventsApi.publishEvent).toHaveBeenCalledWith('evt-draft', {
      confirm: true,
      previewVersion: PREVIEW_VERSION,
    });
  });

  it.each([
    { code: 'PREVIEW_REQUIRED', message: 'Bạn cần xem trước sự kiện trước khi công bố.' },
    { code: 'PREVIEW_OUTDATED', message: 'Bản xem trước đã cũ do có sự thay đổi. Vui lòng xem trước lại.' },
  ])('shows "$message" when publish is rejected with $code', async ({ code, message }) => {
    const serverMessage = `Lỗi máy chủ: ${code}`;
    vi.mocked(eventsApi.publishEvent).mockRejectedValue(new ApiErrorException(409, { code, message: serverMessage }));

    renderDraftDetailPage();
    await openPreviewModal();

    await confirmAndPublish();

    const banner = await screen.findByRole('alert');
    expect(banner).toHaveTextContent(message);
    expect(banner).not.toHaveTextContent(serverMessage);
  });

  it('shows the preview error in a banner and does not offer to confirm the publish', async () => {
    const serverMessage = 'Bạn không có quyền xem trước sự kiện này.';
    vi.mocked(eventsApi.previewEvent).mockRejectedValue(
      new ApiErrorException(403, { code: 'FORBIDDEN', message: serverMessage })
    );

    renderDraftDetailPage();
    fireEvent.click(await screen.findByRole('button', { name: /Xem trước & Công bố/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(serverMessage);
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(eventsApi.publishEvent).not.toHaveBeenCalled();
  });

  it('shows GPS coordinates in preview modal, maps GPS_NOT_CONFIGURED error, and hides QR button for published GPS events [QE-55]', async () => {
    const gpsDraft: EventDetail = {
      ...draftEvent,
      attendanceMethod: 'GPS',
      gpsLat: 13.7589,
      gpsLng: 109.2183,
      allowedRadiusMeters: 75,
    };
    vi.mocked(eventsApi.fetchEvent).mockResolvedValue(gpsDraft);
    vi.mocked(eventsApi.previewEvent).mockResolvedValue({
      event: gpsDraft,
      previewVersion: PREVIEW_VERSION,
    });
    vi.mocked(eventsApi.publishEvent).mockRejectedValueOnce(
      new ApiErrorException(409, { code: 'GPS_NOT_CONFIGURED', message: 'Server raw' })
    );

    renderDraftDetailPage();
    await openPreviewModal();

    expect(screen.getByText(/Điểm danh GPS:/i)).toBeInTheDocument();
    expect(screen.getByText(/13\.758900/)).toBeInTheDocument();
    expect(screen.getByText(/75 m/)).toBeInTheDocument();

    await confirmAndPublish();

    const banner = await screen.findByRole('alert');
    expect(banner).toHaveTextContent('Sự kiện GPS chưa được cấu hình tọa độ tâm hoặc bán kính hợp lệ.');
    expect(screen.queryByRole('button', { name: /Màn hình chiếu QR/i })).not.toBeInTheDocument();
  });

  it('hides "Màn hình chiếu QR" button for a published GPS event [QE-55]', async () => {
    vi.mocked(eventsApi.fetchEvent).mockResolvedValue({
      ...draftEvent,
      status: 'PUBLISHED',
      attendanceMethod: 'GPS',
      gpsLat: 13.7589,
      gpsLng: 109.2183,
      allowedRadiusMeters: 60,
    });

    renderDraftDetailPage();

    expect(await screen.findByText('Hội thảo AI')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Màn hình chiếu QR/i })).not.toBeInTheDocument();
  });

  it('shows the organizer, fee, evidence deadline and pools in the preview [QE-12]', async () => {
    const richDraft: EventDetail = {
      ...draftEvent,
      bannerUrl: 'https://example.edu/banner.jpg',
      organizerUnit: 'Khoa Công nghệ thông tin',
      participationFee: 'Miễn phí',
      participationConditions: 'Sinh viên toàn trường',
      allowOfflineSync: false,
      evidenceDeadline: '2026-12-16T11:15:00Z',
      pools: [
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
        },
      ],
    };
    vi.mocked(eventsApi.fetchEvent).mockResolvedValue(richDraft);
    vi.mocked(eventsApi.previewEvent).mockResolvedValue({
      event: richDraft,
      previewVersion: PREVIEW_VERSION,
    });

    renderDraftDetailPage();
    await openPreviewModal();

    const modal = screen.getByRole('button', { name: /Xác nhận công bố/i }).closest('div.bg-white') as HTMLElement;
    const previewBanner = within(modal).getByRole('img', { name: 'Banner sự kiện' });
    expect(previewBanner).toHaveAttribute('src', 'https://example.edu/banner.jpg');

    const summary = screen.getByText(/Đơn vị tổ chức:/i).closest('div') as HTMLElement;
    expect(summary).toHaveTextContent('Khoa Công nghệ thông tin');
    expect(summary).toHaveTextContent('Miễn phí');
    expect(summary).toHaveTextContent('Điều kiện tham gia: Sinh viên toàn trường');
    expect(summary).toHaveTextContent('Điểm danh khi mất mạng: Không được phép');
    expect(summary).toHaveTextContent('Hạn nộp minh chứng:');
    expect(summary).toHaveTextContent('Lớp K49CNTT1 (30 suất)');
    expect(summary).toHaveTextContent('Toàn trường (20 suất)');
  });

  it('keeps the confirm controls outside the scrollable preview content [QE-12]', async () => {
    renderDraftDetailPage();
    const confirmButton = await openPreviewModal();

    const scrollArea = screen.getByText(/Chỉ tiêu:/i).closest('div.overflow-y-auto');

    expect(scrollArea).not.toBeNull();
    expect(scrollArea).not.toContainElement(screen.getByRole('checkbox'));
    expect(scrollArea).not.toContainElement(confirmButton);
  });

  it('renders evidence summary in preview modal for EVIDENCE attendance method [P1-3]', async () => {
    const evidenceDraft: EventDetail = {
      ...draftEvent,
      attendanceMethod: 'EVIDENCE',
    };
    vi.mocked(eventsApi.fetchEvent).mockResolvedValue(evidenceDraft);
    vi.mocked(eventsApi.previewEvent).mockResolvedValue({
      event: evidenceDraft,
      previewVersion: PREVIEW_VERSION,
    });

    renderDraftDetailPage();
    await openPreviewModal();

    expect(screen.getByText(/Điểm danh ảnh minh chứng:/i)).toBeInTheDocument();
    expect(screen.queryByText(/Chu kỳ mã QR:/i)).not.toBeInTheDocument();
  });
});
