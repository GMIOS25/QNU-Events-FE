import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AttendanceSlot } from '../features/attendance';
import * as eventsApi from '../api/events';
import { ApiErrorException } from '../api/client';
import type { EventDetail, MyAttendanceResponse } from '../features/events/types';

vi.mock('html5-qrcode', () => {
  return {
    Html5QrcodeScanner: vi.fn().mockImplementation(() => ({
      render: vi.fn(),
      clear: vi.fn().mockResolvedValue(undefined),
    })),
  };
});

const mockEvent: EventDetail = {
  id: 'evt-101',
  title: 'Hội thảo Công nghệ Phần mềm',
  location: 'Hội trường A',
  startAt: '2026-11-20T08:00:00Z',
  endAt: '2026-11-20T11:00:00Z',
  registrationDeadline: '2026-11-19T23:59:59Z',
  attendanceOpenAt: '2026-11-20T07:45:00Z',
  attendanceCloseAt: '2026-11-20T11:15:00Z',
  attendanceMethod: 'DYNAMIC_QR',
  qrRotationSeconds: 10,
  qrGraceSeconds: 3,
  quotaTotal: 100,
  registeredCount: 45,
  remainingQuota: 55,
  registrationOpen: false,
  attendanceOpen: true,
  status: 'PUBLISHED',
  activityType: 'Workshop',
  activityPoints: 5,
  ownerId: 'owner-99',
  audienceClassIds: ['cls-1'],
  version: 1,
};

function renderWithProviders(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      {ui}
    </QueryClientProvider>
  );
}

describe('AttendanceSlot Component (QE-54 3-attempt limit & confirmation counter)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
    sessionStorage.setItem('qnu_events_access_token', 'mock_jwt_token');
    sessionStorage.setItem(
      'qnu_events_user_info',
      JSON.stringify({
        id: 'std-202',
        fullName: 'Trần Văn Sinh Viên',
        roles: ['STUDENT'],
        classId: 'cls-1',
      })
    );
    vi.spyOn(eventsApi, 'fetchMyAttendance').mockResolvedValue({
      status: 'NOT_CHECKED_IN',
      acceptedAt: null,
      attemptCount: 0,
      maxAttempts: 3,
      remainingAttempts: 3,
      canRetry: true,
    });
  });

  it('1. Hiển thị mặc định bộ đếm lượt 0/3 và các nút khả dụng khi chưa thử', () => {
    renderWithProviders(<AttendanceSlot eventId="evt-101" event={mockEvent} />);

    const badge = screen.getByTestId('attempt-counter-badge');
    expect(badge).toBeInTheDocument();
    expect(badge).toHaveTextContent('Lượt gửi xác nhận: 0/3');
    expect(screen.getByRole('button', { name: /Quét mã QR bằng Camera/i })).toBeEnabled();
    expect(screen.getByRole('button', { name: /Gửi mã/i })).toBeDisabled(); // disable khi input rỗng
  });

  it('2. Cập nhật Lượt gửi xác nhận: 1/3 và hiển thị thông báo lỗi khi quét mã hết hạn', async () => {
    vi.spyOn(eventsApi, 'checkInQr').mockRejectedValueOnce(
      new ApiErrorException(422, {
        code: 'QR_EXPIRED',
        message: 'Mã QR đã hết hạn (xoay vòng 10 giây).',
        details: {
          method: 'DYNAMIC_QR',
          attemptCount: 1,
          maxAttempts: 3,
          remainingAttempts: 2,
          canRetry: true,
        },
      })
    );

    renderWithProviders(<AttendanceSlot eventId="evt-101" event={mockEvent} />);

    const input = screen.getByPlaceholderText(/Dán chuỗi token dự phòng/i);
    fireEvent.change(input, { target: { value: 'qr1.fake.expired.token' } });

    const submitBtn = screen.getByRole('button', { name: /Gửi mã/i });
    expect(submitBtn).toBeEnabled();
    fireEvent.click(submitBtn);

    await waitFor(() => {
      const badge = screen.getByTestId('attempt-counter-badge');
      expect(badge).toHaveTextContent('Lượt gửi xác nhận: 1/3');
    });

    expect(screen.getByText(/Mã QR đã hết hạn/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Quét mã QR bằng Camera/i })).toBeEnabled();
  });

  it('3. Khóa chức năng và hiển thị cảnh báo đỏ khi chạm trần 3/3 hoặc ATTEMPT_LIMIT_REACHED', async () => {
    vi.spyOn(eventsApi, 'checkInQr').mockRejectedValueOnce(
      new ApiErrorException(409, {
        code: 'ATTEMPT_LIMIT_REACHED',
        message: 'Bạn đã vượt quá số lần thử điểm danh cho phép (tối đa 3 lần).',
        details: {
          method: 'DYNAMIC_QR',
          attemptCount: 3,
          maxAttempts: 3,
          remainingAttempts: 0,
          canRetry: false,
        },
      })
    );

    renderWithProviders(<AttendanceSlot eventId="evt-101" event={mockEvent} />);

    const input = screen.getByPlaceholderText(/Dán chuỗi token dự phòng/i);
    fireEvent.change(input, { target: { value: 'qr1.third.failed.token' } });

    fireEvent.click(screen.getByRole('button', { name: /Gửi mã/i }));

    await waitFor(() => {
      const badge = screen.getByTestId('attempt-counter-badge');
      expect(badge).toHaveTextContent('Lượt gửi xác nhận: 3/3');
      expect(badge).toHaveTextContent('(Đã hết lượt)');
    });

    // Cảnh báo khóa hiển thị
    expect(screen.getByText(/Đã khóa chức năng điểm danh tự động/i)).toBeInTheDocument();
    expect(screen.getByText(/Bạn đã sử dụng hết 3\/3 lần thử quét mã QR/i)).toBeInTheDocument();

    // Các hành động quét và gửi mã bị disable hoàn toàn
    expect(screen.getByRole('button', { name: /Quét mã QR bằng Camera/i })).toBeDisabled();
    expect(screen.getByPlaceholderText(/Chức năng đã bị khóa/i)).toBeDisabled();
    expect(screen.getByRole('button', { name: /Gửi mã/i })).toBeDisabled();
  });

  it('4. Điểm danh thành công -> hiển thị trạng thái ACCEPTED và ẩn badge đếm lượt', async () => {
    vi.spyOn(eventsApi, 'checkInQr').mockResolvedValueOnce({
      status: 'ACCEPTED',
      acceptedAt: '2026-11-20T08:05:00Z',
    });

    const onCheckedInMock = vi.fn();
    renderWithProviders(
      <AttendanceSlot eventId="evt-101" event={mockEvent} onCheckedIn={onCheckedInMock} />
    );

    const input = screen.getByPlaceholderText(/Dán chuỗi token dự phòng/i);
    fireEvent.change(input, { target: { value: 'qr1.valid.token.123456' } });
    fireEvent.click(screen.getByRole('button', { name: /Gửi mã/i }));

    await waitFor(() => {
      expect(screen.getByText(/Điểm danh thành công!/i)).toBeInTheDocument();
    });

    expect(screen.getByText(/Thời gian xác nhận:/i)).toBeInTheDocument();
    expect(onCheckedInMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('attempt-counter-badge')).not.toBeInTheDocument();
  });

  it('5. Khôi phục bộ đếm lượt 2/3 từ server sau khi tải lại trang (F5) (BUG-09 / QE-98)', async () => {
    vi.spyOn(eventsApi, 'fetchMyAttendance').mockResolvedValueOnce({
      status: 'NOT_CHECKED_IN',
      acceptedAt: null,
      attemptCount: 2,
      maxAttempts: 3,
      remainingAttempts: 1,
      canRetry: true,
    });

    renderWithProviders(<AttendanceSlot eventId="evt-101" event={mockEvent} />);

    await waitFor(() => {
      expect(screen.getByTestId('attempt-counter-badge')).toHaveTextContent('Lượt gửi xác nhận: 2/3');
    });
    expect(screen.getByRole('button', { name: /Quét mã QR bằng Camera/i })).toBeEnabled();
  });

  it('6. Khôi phục trạng thái khóa 3/3 từ server sau khi tải lại trang (F5) (BUG-09 / QE-98)', async () => {
    vi.spyOn(eventsApi, 'fetchMyAttendance').mockResolvedValueOnce({
      status: 'NOT_CHECKED_IN',
      acceptedAt: null,
      attemptCount: 3,
      maxAttempts: 3,
      remainingAttempts: 0,
      canRetry: false,
    });

    renderWithProviders(<AttendanceSlot eventId="evt-101" event={mockEvent} />);

    await waitFor(() => {
      expect(screen.getByTestId('attempt-counter-badge')).toHaveTextContent('Lượt gửi xác nhận: 3/3');
      expect(screen.getByText(/Đã khóa chức năng điểm danh tự động/i)).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /Quét mã QR bằng Camera/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Gửi mã/i })).toBeDisabled();
  });

  it('7. Khôi phục trạng thái đã điểm danh ACCEPTED từ server sau khi tải lại trang (F5) (BUG-09 / QE-98)', async () => {
    vi.spyOn(eventsApi, 'fetchMyAttendance').mockResolvedValueOnce({
      status: 'ACCEPTED',
      acceptedAt: '2026-11-20T08:05:00Z',
      attemptCount: 1,
      maxAttempts: 3,
      remainingAttempts: 2,
      canRetry: false,
    });

    renderWithProviders(<AttendanceSlot eventId="evt-101" event={mockEvent} />);

    await waitFor(() => {
      expect(screen.getByText(/Điểm danh thành công!/i)).toBeInTheDocument();
    });
    expect(screen.queryByTestId('attempt-counter-badge')).not.toBeInTheDocument();
  });

  it('8. Tái sử dụng đúng Idempotency-Key khi retry QR sau lỗi mạng (QE-42 / QE-144)', async () => {
    const checkInSpy = vi
      .spyOn(eventsApi, 'checkInQr')
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce({
        status: 'ACCEPTED',
        acceptedAt: '2026-11-20T08:05:00Z',
      });

    renderWithProviders(<AttendanceSlot eventId="evt-101" event={mockEvent} />);

    const input = screen.getByPlaceholderText(/Dán chuỗi token dự phòng/i);
    fireEvent.change(input, { target: { value: 'qr1.evt-101.100.sig' } });
    fireEvent.click(screen.getByRole('button', { name: /Gửi mã/i }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Gửi lại yêu cầu trước/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Gửi lại yêu cầu trước/i }));

    await waitFor(() => {
      expect(screen.getByText(/Điểm danh thành công!/i)).toBeInTheDocument();
    });
    expect(checkInSpy).toHaveBeenCalledTimes(2);
    expect(checkInSpy.mock.calls[0][1]).toBe('qr1.evt-101.100.sig');
    expect(checkInSpy.mock.calls[0][2]).toBeTruthy();
    expect(checkInSpy.mock.calls[0][2]).toBe(checkInSpy.mock.calls[1][2]);
  });

  it('9. Khôi phục trạng thái PENDING (amber, không xanh lá) sau F5 và tự mở khung Evidence dự phòng khi hết 3 lượt (QE-42)', async () => {
    vi.spyOn(eventsApi, 'fetchMyAttendance').mockResolvedValueOnce({
      status: 'PENDING',
      acceptedAt: null,
      attemptCount: 3,
      maxAttempts: 3,
      remainingAttempts: 0,
      canRetry: false,
      evidenceId: 'ev-999',
      submittedAt: '2026-11-20T08:10:00Z',
    });

    renderWithProviders(<AttendanceSlot eventId="evt-101" event={mockEvent} />);

    await waitFor(() => {
      expect(screen.getByTestId('evidence-pending-card')).toBeInTheDocument();
    });
    expect(screen.getByText(/Đã nộp\. Đang chờ Ban cán sự duyệt/i)).toBeInTheDocument();
    expect(screen.queryByText(/Điểm danh thành công!/i)).not.toBeInTheDocument();
  });

  it('10. Khi F5 đang tải GET /attendance/me, khóa nộp ảnh Evidence cho tới khi trạng thái server tải xong', async () => {
    let resolveAttendance!: (val: MyAttendanceResponse | PromiseLike<MyAttendanceResponse>) => void;
    const pendingPromise = new Promise<MyAttendanceResponse>((resolve) => {
      resolveAttendance = resolve;
    });
    vi.spyOn(eventsApi, 'fetchMyAttendance').mockReturnValueOnce(pendingPromise);

    const evidenceEvent: EventDetail = {
      ...mockEvent,
      attendanceMethod: 'EVIDENCE',
    };
    renderWithProviders(<AttendanceSlot eventId="evt-101" event={evidenceEvent} />);

    // Đang loading -> file input bị disable
    expect(screen.getByTestId('evidence-file-input')).toBeDisabled();

    resolveAttendance({
      status: 'NOT_CHECKED_IN',
      acceptedAt: null,
      attemptCount: 0,
      maxAttempts: 3,
      remainingAttempts: 3,
      canRetry: true,
    });

    await waitFor(() => {
      expect(screen.getByTestId('evidence-file-input')).toBeEnabled();
    });
  });

  it('11. Sau khi Evidence replay trả PENDING nhưng GET /attendance/me refetch về REJECTED, UI hiển thị đúng trạng thái REJECTED thật của server', async () => {
    vi.spyOn(eventsApi, 'fetchMyAttendance')
      .mockResolvedValueOnce({
        status: 'NOT_CHECKED_IN',
        acceptedAt: null,
        attemptCount: 0,
        maxAttempts: 3,
        remainingAttempts: 3,
        canRetry: true,
      })
      .mockResolvedValueOnce({
        status: 'REJECTED',
        acceptedAt: null,
        attemptCount: 0,
        maxAttempts: 3,
        remainingAttempts: 3,
        canRetry: true,
        evidenceId: 'ev-777',
        rejectionReason: 'Ảnh bị mờ không rõ mặt',
      });
    vi.spyOn(eventsApi, 'submitEvidence').mockResolvedValueOnce({
      attendanceId: 'att-777',
      evidenceId: 'ev-777',
      status: 'PENDING',
    });

    const evidenceEvent: EventDetail = {
      ...mockEvent,
      attendanceMethod: 'EVIDENCE',
    };
    renderWithProviders(<AttendanceSlot eventId="evt-101" event={evidenceEvent} />);

    await waitFor(() => {
      expect(screen.getByTestId('evidence-file-input')).toBeEnabled();
    });

    const jpegFile = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])], 'proof.jpg', {
      type: 'image/jpeg',
    });
    fireEvent.change(screen.getByTestId('evidence-file-input'), {
      target: { files: [jpegFile] },
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Nộp ảnh minh chứng/i })).toBeEnabled();
    });
    fireEvent.click(screen.getByRole('button', { name: /Nộp ảnh minh chứng/i }));

    await waitFor(() => {
      expect(screen.getByTestId('evidence-rejected-card')).toBeInTheDocument();
    });
    expect(screen.getByText(/Ảnh bị mờ không rõ mặt/i)).toBeInTheDocument();
    expect(screen.queryByTestId('evidence-pending-card')).not.toBeInTheDocument();
  });

  it('12. Retry QR vẫn bấm được với đúng Idempotency-Key ngay cả khi cổng điểm danh vừa đóng (QE-144 P2)', async () => {
    const checkInSpy = vi
      .spyOn(eventsApi, 'checkInQr')
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce({
        status: 'ACCEPTED',
        acceptedAt: '2026-11-20T11:14:58Z',
      });

    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });

    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <AttendanceSlot eventId="evt-101" event={mockEvent} />
      </QueryClientProvider>
    );

    const input = screen.getByPlaceholderText(/Dán chuỗi token dự phòng/i);
    fireEvent.change(input, { target: { value: 'qr1.evt-101.999.sig' } });
    fireEvent.click(screen.getByRole('button', { name: /Gửi mã/i }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Gửi lại yêu cầu trước/i })).toBeEnabled();
    });

    // Cổng điểm danh vừa đóng ngay sau khi mất mạng
    rerender(
      <QueryClientProvider client={queryClient}>
        <AttendanceSlot eventId="evt-101" event={{ ...mockEvent, attendanceOpen: false }} />
      </QueryClientProvider>
    );

    // Quét mới / gửi mã mới bị khóa, nhưng nút Gửi lại yêu cầu trước VẪN khả dụng
    expect(screen.getByRole('button', { name: /Quét mã QR bằng Camera/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Gửi mã/i })).toBeDisabled();
    const retryBtn = screen.getByRole('button', { name: /Gửi lại yêu cầu trước/i });
    expect(retryBtn).toBeEnabled();

    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(screen.getByText(/Điểm danh thành công!/i)).toBeInTheDocument();
    });
    expect(checkInSpy).toHaveBeenCalledTimes(2);
    expect(checkInSpy.mock.calls[0][1]).toBe('qr1.evt-101.999.sig');
    expect(checkInSpy.mock.calls[1][2]).toBe(checkInSpy.mock.calls[0][2]);
  });

  it('13. Khi có retry QR treo và cổng vừa đóng, tự đọc lại GET /attendance/me để nhận trạng thái ACCEPTED đã lưu (QE-144 P2)', async () => {
    vi.spyOn(eventsApi, 'fetchMyAttendance')
      .mockResolvedValueOnce({
        status: 'NOT_CHECKED_IN',
        acceptedAt: null,
        attemptCount: 0,
        maxAttempts: 3,
        remainingAttempts: 3,
        canRetry: true,
      })
      .mockResolvedValueOnce({
        status: 'ACCEPTED',
        acceptedAt: '2026-11-20T11:14:59Z',
        attemptCount: 0,
        maxAttempts: 3,
        remainingAttempts: 3,
        canRetry: false,
      });
    vi.spyOn(eventsApi, 'checkInQr').mockRejectedValueOnce(new TypeError('Network lost'));

    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });

    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <AttendanceSlot eventId="evt-101" event={mockEvent} />
      </QueryClientProvider>
    );

    const input = screen.getByPlaceholderText(/Dán chuỗi token dự phòng/i);
    fireEvent.change(input, { target: { value: 'qr1.evt-101.1000.sig' } });
    fireEvent.click(screen.getByRole('button', { name: /Gửi mã/i }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Gửi lại yêu cầu trước/i })).toBeInTheDocument();
    });

    // Cổng vừa đóng -> FE tự invalidate my-attendance -> phát hiện BE đã ACCEPTED
    rerender(
      <QueryClientProvider client={queryClient}>
        <AttendanceSlot eventId="evt-101" event={{ ...mockEvent, attendanceOpen: false }} />
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByText(/Điểm danh thành công!/i)).toBeInTheDocument();
    });
  });
});
