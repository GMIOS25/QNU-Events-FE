import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { EventQrPage } from '../features/events/EventQrPage';
import * as eventsApi from '../api/events';
import { ApiErrorException } from '../api/client';
import type { EventDetail } from '../features/events/types';

const mockEvent: EventDetail = {
  id: 'evt-qr-1',
  title: 'Hội thảo QR',
  location: 'Hội trường A',
  startAt: '2026-12-04T08:00:00Z',
  endAt: '2026-12-04T11:00:00Z',
  registrationDeadline: '2026-12-03T23:59:59Z',
  attendanceOpenAt: '2026-12-04T07:45:00Z',
  attendanceCloseAt: '2026-12-04T11:15:00Z',
  attendanceMethod: 'DYNAMIC_QR',
  qrRotationSeconds: 10,
  qrGraceSeconds: 3,
  quotaTotal: 100,
  registeredCount: 40,
  remainingQuota: 60,
  registrationOpen: false,
  attendanceOpen: false,
  status: 'PUBLISHED',
  activityType: 'Workshop',
  activityPoints: 5,
  ownerId: 'owner-1',
  audienceClassIds: ['cls-1'],
  version: 1,
};

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/events/evt-qr-1/qr']}>
        <Routes>
          <Route path="/events/:id/qr" element={<EventQrPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('EventQrPage (QE-42 / QE-144)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(eventsApi, 'fetchEvent').mockResolvedValue(mockEvent);
  });

  it('Dừng spinner xoay vòng và ẩn countdown khi API /qr trả lỗi 409 ATTENDANCE_NOT_OPEN', async () => {
    vi.spyOn(eventsApi, 'fetchEventQr').mockRejectedValueOnce(
      new ApiErrorException(409, {
        code: 'ATTENDANCE_NOT_OPEN',
        message: 'Chưa đến hoặc đã hết thời gian điểm danh.',
      })
    );

    const { container } = renderPage();

    await waitFor(() => {
      expect(screen.getByTestId('qr-status-stopped')).toBeInTheDocument();
    });

    expect(screen.getByText(/Đã dừng tự động làm mới/i)).toBeInTheDocument();
    expect(screen.queryByTestId('qr-status-active')).not.toBeInTheDocument();
    expect(container.querySelector('.animate-spin')).toBeNull();
    expect(screen.getByText(/Chưa đến hoặc đã hết thời gian điểm danh/i)).toBeInTheDocument();
    const refreshBtn = screen.getByRole('button', { name: /Làm mới ngay/i });
    expect(refreshBtn).toBeEnabled();
    expect(refreshBtn.className).toContain('!bg-slate-800');
    expect(refreshBtn.className).toContain('!text-slate-100');
  });

  it('Hiển thị mã QR, spinner và countdown khi API /qr trả 200 OK', async () => {
    vi.spyOn(eventsApi, 'fetchEvent').mockResolvedValueOnce({
      ...mockEvent,
      attendanceOpen: true,
    });
    vi.spyOn(eventsApi, 'fetchEventQr').mockResolvedValueOnce({
      token: 'qr1.evt-qr-1.100.validsig',
      epoch: 100,
      validUntil: new Date(Date.now() + 8000).toISOString(),
      rotationSeconds: 10,
      serverTime: new Date().toISOString(),
    });

    const { container } = renderPage();

    await waitFor(() => {
      expect(screen.getByText(/Epoch #100/i)).toBeInTheDocument();
    });
    expect(screen.getByTestId('qr-status-active')).toBeInTheDocument();
    expect(container.querySelector('.animate-spin')).not.toBeNull();
    expect(screen.getByText('qr1.evt-qr-1.100.validsig')).toBeInTheDocument();
    const copyBtn = screen.getByRole('button', { name: /Chép mã/i });
    expect(copyBtn.className).toContain('!bg-slate-800');
    expect(copyBtn.className).toContain('!text-slate-100');
  });

  it('Dừng spinner khi gặp 403 FORBIDDEN và nút Làm mới ngay vẫn gọi refetch', async () => {
    const qrSpy = vi
      .spyOn(eventsApi, 'fetchEventQr')
      .mockRejectedValueOnce(
        new ApiErrorException(403, { code: 'FORBIDDEN', message: 'Bạn không có quyền xem mã QR.' })
      )
      .mockRejectedValueOnce(
        new ApiErrorException(403, { code: 'FORBIDDEN', message: 'Bạn không có quyền xem mã QR.' })
      );

    const { container } = renderPage();

    await waitFor(() => {
      expect(screen.getByTestId('qr-status-stopped')).toBeInTheDocument();
    });
    expect(container.querySelector('.animate-spin')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Làm mới ngay/i }));

    await waitFor(() => {
      expect(qrSpy).toHaveBeenCalledTimes(2);
    });
  });

  it('Dọn sạch setInterval 1s ngay khi /qr chuyển từ 200 OK sang lỗi 409 dù qrData cũ vẫn nằm trong cache', async () => {
    const clearIntervalSpy = vi.spyOn(globalThis, 'clearInterval');
    vi.spyOn(eventsApi, 'fetchEvent').mockResolvedValueOnce({
      ...mockEvent,
      attendanceOpen: true,
    });
    vi.spyOn(eventsApi, 'fetchEventQr')
      .mockResolvedValueOnce({
        token: 'qr1.evt-qr-1.100.validsig',
        epoch: 100,
        validUntil: new Date(Date.now() + 8000).toISOString(),
        rotationSeconds: 10,
        serverTime: new Date().toISOString(),
      })
      .mockRejectedValueOnce(
        new ApiErrorException(409, {
          code: 'ATTENDANCE_NOT_OPEN',
          message: 'Đã hết thời gian điểm danh.',
        })
      );

    renderPage();

    await waitFor(() => {
      expect(screen.getByText(/Epoch #100/i)).toBeInTheDocument();
    });
    const clearCountBeforeError = clearIntervalSpy.mock.calls.length;

    fireEvent.click(screen.getByRole('button', { name: /Làm mới ngay/i }));

    await waitFor(() => {
      expect(screen.getByTestId('qr-status-stopped')).toBeInTheDocument();
    });
    expect(clearIntervalSpy.mock.calls.length).toBeGreaterThan(clearCountBeforeError);
  });
});
