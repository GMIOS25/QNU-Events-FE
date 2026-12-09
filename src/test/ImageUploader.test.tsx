import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ImageUploader, MAX_EVIDENCE_FILE_BYTES_EXCLUSIVE } from '../features/evidence/ImageUploader';
import * as eventsApi from '../api/events';
import { ApiErrorException } from '../api/client';

function renderWithQueryClient(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

function makeFakeJpegFile(name = 'proof.jpg', sizeOverride?: number): File {
  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
  const file = new File([bytes], name, { type: 'image/jpeg' });
  if (sizeOverride !== undefined) {
    Object.defineProperty(file, 'size', { value: sizeOverride });
  }
  return file;
}

describe('ImageUploader (QE-42 / QE-144)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('1. Hiển thị thông báo quyền riêng tư trước khi nộp ảnh (NFR-SEC-011)', () => {
    renderWithQueryClient(<ImageUploader eventId="evt-1" />);

    expect(screen.getByText(/Quyền riêng tư:/i)).toBeInTheDocument();
    expect(screen.getByText(/150 ngày/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Nộp ảnh minh chứng/i })).toBeDisabled();
  });

  it('2. Chặn file giả mạo magic bytes và file đúng 5 MiB ngay phía client mà không gọi API', async () => {
    const submitSpy = vi.spyOn(eventsApi, 'submitEvidence');
    renderWithQueryClient(<ImageUploader eventId="evt-1" />);

    const input = screen.getByTestId('evidence-file-input');

    // File giả mạo (.jpg nhưng nội dung text)
    const fakeJpg = new File(['not a real jpeg'], 'fake.jpg', { type: 'image/jpeg' });
    fireEvent.change(input, { target: { files: [fakeJpg] } });
    await waitFor(() => {
      expect(screen.getByTestId('evidence-field-error')).toHaveTextContent(/JPEG\/PNG hợp lệ/i);
    });

    // File đúng biên 5 MiB (5_242_880 bytes)
    const fiveMiBFile = makeFakeJpegFile('5mb.jpg', MAX_EVIDENCE_FILE_BYTES_EXCLUSIVE);
    fireEvent.change(input, { target: { files: [fiveMiBFile] } });
    await waitFor(() => {
      expect(screen.getByTestId('evidence-field-error')).toHaveTextContent(/nhỏ hơn 5 MB/i);
    });

    expect(submitSpy).not.toHaveBeenCalled();
  });

  it('3. Nộp ảnh JPEG hợp lệ thành công và gọi onSubmitted với PENDING', async () => {
    const submitSpy = vi.spyOn(eventsApi, 'submitEvidence').mockResolvedValueOnce({
      attendanceId: 'att-1',
      evidenceId: 'ev-1',
      status: 'PENDING',
    });
    const onSubmitted = vi.fn();

    renderWithQueryClient(<ImageUploader eventId="evt-1" onSubmitted={onSubmitted} />);

    const validJpeg = makeFakeJpegFile('valid.jpg');
    fireEvent.change(screen.getByTestId('evidence-file-input'), {
      target: { files: [validJpeg] },
    });

    await waitFor(() => {
      expect(screen.getByTestId('evidence-preview-card')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Nộp ảnh minh chứng/i }));

    await waitFor(() => {
      expect(onSubmitted).toHaveBeenCalledWith({
        attendanceId: 'att-1',
        evidenceId: 'ev-1',
        status: 'PENDING',
      });
    });
    expect(submitSpy).toHaveBeenCalledTimes(1);
    expect(submitSpy.mock.calls[0][0]).toBe('evt-1');
    expect(submitSpy.mock.calls[0][2]).toBeTruthy();
  });

  it('4. Giữ nguyên Idempotency-Key khi bấm Gửi lại yêu cầu trước sau lỗi mạng', async () => {
    const submitSpy = vi
      .spyOn(eventsApi, 'submitEvidence')
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce({
        attendanceId: 'att-2',
        evidenceId: 'ev-2',
        status: 'PENDING',
      });
    const onSubmitted = vi.fn();

    renderWithQueryClient(<ImageUploader eventId="evt-1" onSubmitted={onSubmitted} />);

    const validJpeg = makeFakeJpegFile('retry.jpg');
    fireEvent.change(screen.getByTestId('evidence-file-input'), {
      target: { files: [validJpeg] },
    });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Nộp ảnh minh chứng/i })).toBeEnabled();
    });

    fireEvent.click(screen.getByRole('button', { name: /Nộp ảnh minh chứng/i }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Gửi lại yêu cầu trước/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Gửi lại yêu cầu trước/i }));

    await waitFor(() => {
      expect(onSubmitted).toHaveBeenCalledTimes(1);
    });
    expect(submitSpy).toHaveBeenCalledTimes(2);
    expect(submitSpy.mock.calls[0][2]).toBe(submitSpy.mock.calls[1][2]);
  });

  it('5. Hiển thị thông báo lỗi 422 INVALID_EVIDENCE_FILE từ server và không giữ retry key cũ', async () => {
    vi.spyOn(eventsApi, 'submitEvidence').mockRejectedValueOnce(
      new ApiErrorException(422, {
        code: 'INVALID_EVIDENCE_FILE',
        message: 'Tệp minh chứng không hợp lệ.',
      })
    );

    renderWithQueryClient(<ImageUploader eventId="evt-1" />);

    fireEvent.change(screen.getByTestId('evidence-file-input'), {
      target: { files: [makeFakeJpegFile('corrupt.jpg')] },
    });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Nộp ảnh minh chứng/i })).toBeEnabled();
    });

    fireEvent.click(screen.getByRole('button', { name: /Nộp ảnh minh chứng/i }));

    await waitFor(() => {
      expect(screen.getByText(/Ảnh không hợp lệ/i)).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /Gửi lại yêu cầu trước/i })).not.toBeInTheDocument();
  });

  it('6. Đổi sang ảnh khác sẽ phát Idempotency-Key mới thay vì tái dùng key cũ', async () => {
    const submitSpy = vi
      .spyOn(eventsApi, 'submitEvidence')
      .mockRejectedValueOnce(new TypeError('Network error'))
      .mockResolvedValueOnce({
        attendanceId: 'att-3',
        evidenceId: 'ev-3',
        status: 'PENDING',
      });

    renderWithQueryClient(<ImageUploader eventId="evt-1" />);

    fireEvent.change(screen.getByTestId('evidence-file-input'), {
      target: { files: [makeFakeJpegFile('first.jpg')] },
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Nộp ảnh minh chứng/i })).toBeEnabled();
    });
    fireEvent.click(screen.getByRole('button', { name: /Nộp ảnh minh chứng/i }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Gửi lại yêu cầu trước/i })).toBeInTheDocument();
    });

    // Đổi sang ảnh khác -> nút retry biến mất, gửi mới tạo Idempotency-Key mới
    fireEvent.change(screen.getByTestId('evidence-file-input'), {
      target: { files: [makeFakeJpegFile('second.jpg')] },
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Nộp ảnh minh chứng/i })).toBeEnabled();
    });
    fireEvent.click(screen.getByRole('button', { name: /Nộp ảnh minh chứng/i }));

    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledTimes(2);
    });
    expect(submitSpy.mock.calls[0][2]).not.toBe(submitSpy.mock.calls[1][2]);
  });

  it('7. Khi nhận lỗi 409 (ALREADY_CHECKED_IN / VERSION_CONFLICT), tự invalidate my-attendance để tải lại trạng thái', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    vi.spyOn(eventsApi, 'submitEvidence').mockRejectedValueOnce(
      new ApiErrorException(409, {
        code: 'ALREADY_CHECKED_IN',
        message: 'Bạn đã điểm danh sự kiện này rồi.',
      })
    );

    render(
      <QueryClientProvider client={queryClient}>
        <ImageUploader eventId="evt-409" />
      </QueryClientProvider>
    );

    fireEvent.change(screen.getByTestId('evidence-file-input'), {
      target: { files: [makeFakeJpegFile('dup.jpg')] },
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Nộp ảnh minh chứng/i })).toBeEnabled();
    });
    fireEvent.click(screen.getByRole('button', { name: /Nộp ảnh minh chứng/i }));

    await waitFor(() => {
      expect(screen.getByText(/Bạn đã điểm danh hợp lệ cho sự kiện này rồi/i)).toBeInTheDocument();
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['my-attendance', 'evt-409'] });
  });

  it('8. Chấp nhận ảnh PNG hợp lệ (magic bytes 89 50 4E 47) và gửi thành công', async () => {
    const submitSpy = vi.spyOn(eventsApi, 'submitEvidence').mockResolvedValueOnce({
      attendanceId: 'att-png',
      evidenceId: 'ev-png',
      status: 'PENDING',
    });
    const onSubmitted = vi.fn();
    renderWithQueryClient(<ImageUploader eventId="evt-png" onSubmitted={onSubmitted} />);

    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
    const pngFile = new File([pngBytes], 'proof.png', { type: 'image/png' });
    fireEvent.change(screen.getByTestId('evidence-file-input'), {
      target: { files: [pngFile] },
    });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Nộp ảnh minh chứng/i })).toBeEnabled();
    });
    fireEvent.click(screen.getByRole('button', { name: /Nộp ảnh minh chứng/i }));

    await waitFor(() => {
      expect(onSubmitted).toHaveBeenCalledWith({
        attendanceId: 'att-png',
        evidenceId: 'ev-png',
        status: 'PENDING',
      });
    });
    expect(submitSpy).toHaveBeenCalledTimes(1);
  });

  it('9. Chặn video MP4 và tệp rỗng (0 byte) phía client mà không gọi API', async () => {
    const submitSpy = vi.spyOn(eventsApi, 'submitEvidence');
    renderWithQueryClient(<ImageUploader eventId="evt-1" />);
    const input = screen.getByTestId('evidence-file-input');

    const mp4File = new File([new Uint8Array([0x00, 0x00, 0x00, 0x18])], 'clip.mp4', { type: 'video/mp4' });
    fireEvent.change(input, { target: { files: [mp4File] } });
    await waitFor(() => {
      expect(screen.getByTestId('evidence-field-error')).toHaveTextContent(/JPEG hoặc PNG/i);
    });

    const emptyFile = new File([], 'empty.jpg', { type: 'image/jpeg' });
    fireEvent.change(input, { target: { files: [emptyFile] } });
    await waitFor(() => {
      expect(screen.getByTestId('evidence-field-error')).toHaveTextContent(/rỗng/i);
    });

    expect(submitSpy).not.toHaveBeenCalled();
  });

  it('10. Nút Xóa gỡ ảnh đã chọn, ẩn preview và vô hiệu hóa nút nộp', async () => {
    renderWithQueryClient(<ImageUploader eventId="evt-1" />);

    fireEvent.change(screen.getByTestId('evidence-file-input'), {
      target: { files: [makeFakeJpegFile('removable.jpg')] },
    });
    await waitFor(() => {
      expect(screen.getByTestId('evidence-preview-card')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Xóa ảnh đã chọn/i }));

    expect(screen.queryByTestId('evidence-preview-card')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Nộp ảnh minh chứng/i })).toBeDisabled();
  });

  it('11. Ánh xạ thông báo rõ ràng cho 409 VERSION_CONFLICT, 409 ATTENDANCE_NOT_OPEN và 403 NOT_REGISTERED', async () => {
    const cases = [
      { status: 409, code: 'VERSION_CONFLICT', expected: /đang chờ Ban cán sự duyệt/i },
      { status: 409, code: 'ATTENDANCE_NOT_OPEN', expected: /quá thời hạn nộp minh chứng/i },
      { status: 403, code: 'NOT_REGISTERED', expected: /chưa có suất đăng ký chính thức/i },
    ];

    for (const c of cases) {
      vi.spyOn(eventsApi, 'submitEvidence').mockRejectedValueOnce(
        new ApiErrorException(c.status, { code: c.code, message: 'Server message' })
      );
      const { unmount } = renderWithQueryClient(<ImageUploader eventId={`evt-${c.code}`} />);
      fireEvent.change(screen.getByTestId('evidence-file-input'), {
        target: { files: [makeFakeJpegFile('proof.jpg')] },
      });
      await waitFor(() => {
        expect(screen.getByRole('button', { name: /Nộp ảnh minh chứng/i })).toBeEnabled();
      });
      fireEvent.click(screen.getByRole('button', { name: /Nộp ảnh minh chứng/i }));
      await waitFor(() => {
        expect(screen.getByText(c.expected)).toBeInTheDocument();
      });
      unmount();
    }
  });

  it('12. Chọn ảnh A -> chọn ảnh B -> bấm nộp trước khi B kiểm tra xong không gửi ảnh A cũ (P1)', async () => {
    const submitSpy = vi.spyOn(eventsApi, 'submitEvidence').mockResolvedValueOnce({
      attendanceId: 'att-b',
      evidenceId: 'ev-b',
      status: 'PENDING',
    });

    renderWithQueryClient(<ImageUploader eventId="evt-race-1" />);
    const input = screen.getByTestId('evidence-file-input');

    // Bước 1: Chọn ảnh A và chờ kiểm tra xong -> nút nộp bật
    const fileA = makeFakeJpegFile('photo-A.jpg');
    fireEvent.change(input, { target: { files: [fileA] } });
    await waitFor(() => {
      expect(screen.getByTestId('evidence-preview-card')).toHaveTextContent('photo-A.jpg');
      expect(screen.getByRole('button', { name: /Nộp ảnh minh chứng/i })).toBeEnabled();
    });

    // Bước 2: Chọn ảnh B với arrayBuffer() bị giữ chưa resolve (đang kiểm tra bất đồng bộ)
    let resolveB!: (buf: ArrayBuffer) => void;
    const jpegHeader = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]).buffer;
    const fileB = makeFakeJpegFile('photo-B.jpg');
    vi.spyOn(fileB, 'slice').mockReturnValue({
      arrayBuffer: () =>
        new Promise<ArrayBuffer>((resolve) => {
          resolveB = resolve;
        }),
    } as unknown as Blob);

    fireEvent.change(input, { target: { files: [fileB] } });

    // Trong lúc B đang kiểm tra: preview A bị xóa, nút nộp bị khóa, submit form KHÔNG gửi A
    expect(screen.queryByTestId('evidence-preview-card')).not.toBeInTheDocument();
    const submitBtnDuringCheck = screen.getByRole('button', { name: /Đang kiểm tra ảnh/i });
    expect(submitBtnDuringCheck).toBeDisabled();
    fireEvent.click(submitBtnDuringCheck);
    fireEvent.submit(screen.getByTestId('evidence-uploader'));
    expect(submitSpy).not.toHaveBeenCalled();

    // Bước 3: B kiểm tra xong -> nút nộp bật lại và nộp sẽ gửi đúng ảnh B
    resolveB(jpegHeader);
    await waitFor(() => {
      expect(screen.getByTestId('evidence-preview-card')).toHaveTextContent('photo-B.jpg');
      expect(screen.getByRole('button', { name: /Nộp ảnh minh chứng/i })).toBeEnabled();
    });

    fireEvent.click(screen.getByRole('button', { name: /Nộp ảnh minh chứng/i }));
    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledTimes(1);
    });
    expect(submitSpy.mock.calls[0][1].name).toBe('photo-B.jpg');
  });

  it('13. Hai lần chọn liên tiếp hoàn tất sai thứ tự (A xong sau B) chỉ áp dụng kết quả của B mới nhất (P1)', async () => {
    const submitSpy = vi.spyOn(eventsApi, 'submitEvidence').mockResolvedValueOnce({
      attendanceId: 'att-b2',
      evidenceId: 'ev-b2',
      status: 'PENDING',
    });

    renderWithQueryClient(<ImageUploader eventId="evt-race-2" />);
    const input = screen.getByTestId('evidence-file-input');

    let resolveA!: (buf: ArrayBuffer) => void;
    const badHeader = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]).buffer; // %PDF (invalid)
    const fileA = makeFakeJpegFile('slow-A.jpg');
    vi.spyOn(fileA, 'slice').mockReturnValue({
      arrayBuffer: () =>
        new Promise<ArrayBuffer>((resolve) => {
          resolveA = resolve;
        }),
    } as unknown as Blob);

    const fileB = makeFakeJpegFile('fast-B.jpg');

    // Chọn A (chậm) rồi chọn ngay B (nhanh)
    fireEvent.change(input, { target: { files: [fileA] } });
    fireEvent.change(input, { target: { files: [fileB] } });

    await waitFor(() => {
      expect(screen.getByTestId('evidence-preview-card')).toHaveTextContent('fast-B.jpg');
      expect(screen.getByRole('button', { name: /Nộp ảnh minh chứng/i })).toBeEnabled();
    });

    // Bây giờ A mới hoàn tất muộn với kết quả lỗi -> KHÔNG được ghi đè preview/lỗi của B
    resolveA(badHeader);
    await new Promise((r) => setTimeout(r, 20));

    expect(screen.queryByTestId('evidence-field-error')).not.toBeInTheDocument();
    expect(screen.getByTestId('evidence-preview-card')).toHaveTextContent('fast-B.jpg');

    fireEvent.click(screen.getByRole('button', { name: /Nộp ảnh minh chứng/i }));
    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledTimes(1);
    });
    expect(submitSpy.mock.calls[0][1].name).toBe('fast-B.jpg');
  });

  it('14. Submit trực tiếp form (nhấn Enter) khi đang có pendingSubmission vẫn tái sử dụng đúng Idempotency-Key cũ', async () => {
    const submitSpy = vi
      .spyOn(eventsApi, 'submitEvidence')
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce({
        attendanceId: 'att-enter-retry',
        evidenceId: 'ev-enter-retry',
        status: 'PENDING',
      });

    renderWithQueryClient(<ImageUploader eventId="evt-enter-retry" />);

    fireEvent.change(screen.getByTestId('evidence-file-input'), {
      target: { files: [makeFakeJpegFile('enter-retry.jpg')] },
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Nộp ảnh minh chứng/i })).toBeEnabled();
    });
    fireEvent.click(screen.getByRole('button', { name: /Nộp ảnh minh chứng/i }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Gửi lại yêu cầu trước/i })).toBeEnabled();
    });

    // Submit form trực tiếp thay vì click nút Retry -> vẫn phải dùng lại đúng key cũ
    fireEvent.submit(screen.getByTestId('evidence-uploader'));

    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledTimes(2);
    });
    expect(submitSpy.mock.calls[1][2]).toBe(submitSpy.mock.calls[0][2]);
  });

  it('15. Input file gắn aria-invalid và aria-describedby trỏ tới thông báo lỗi fieldError (A11y)', async () => {
    renderWithQueryClient(<ImageUploader eventId="evt-a11y" />);
    const input = screen.getByTestId('evidence-file-input');

    expect(input).toHaveAttribute('aria-invalid', 'false');
    expect(input).not.toHaveAttribute('aria-describedby');

    const badFile = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], 'fake.jpg', {
      type: 'image/jpeg',
    });
    fireEvent.change(input, { target: { files: [badFile] } });

    await waitFor(() => {
      expect(screen.getByTestId('evidence-field-error')).toBeInTheDocument();
    });
    const errorEl = screen.getByTestId('evidence-field-error');
    expect(errorEl.id).toBeTruthy();
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-describedby', errorEl.id);

    // Chọn ảnh hợp lệ -> xóa aria-invalid & aria-describedby
    fireEvent.change(input, { target: { files: [makeFakeJpegFile('good.jpg')] } });
    await waitFor(() => {
      expect(screen.queryByTestId('evidence-field-error')).not.toBeInTheDocument();
    });
    expect(input).toHaveAttribute('aria-invalid', 'false');
    expect(input).not.toHaveAttribute('aria-describedby');
  });
});
