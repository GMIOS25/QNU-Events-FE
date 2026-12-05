import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ProxyEvidenceUploader } from '../features/evidence/ProxyEvidenceUploader';
import { MAX_EVIDENCE_FILE_BYTES_EXCLUSIVE } from '../features/evidence/ImageUploader';
import * as eventsApi from '../api/events';
import { ApiErrorException } from '../api/client';

function makeFakeJpegFile(name = 'two-friends.jpg', sizeOverride?: number): File {
  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
  const file = new File([bytes], name, { type: 'image/jpeg' });
  if (sizeOverride !== undefined) {
    Object.defineProperty(file, 'size', { value: sizeOverride });
  }
  return file;
}

function renderWithQueryClient(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

describe('ProxyEvidenceUploader (QE-19 / QE-147)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    if (!URL.createObjectURL) {
      Object.defineProperty(URL, 'createObjectURL', {
        writable: true,
        value: vi.fn(() => 'blob:mock-proxy-preview'),
      });
    } else {
      vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-proxy-preview');
    }
    if (!URL.revokeObjectURL) {
      Object.defineProperty(URL, 'revokeObjectURL', {
        writable: true,
        value: vi.fn(),
      });
    } else {
      vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    }
  });

  it('1. Hiển thị badge Điểm danh thay (indigo), yêu cầu ảnh rõ mặt hai người và thông báo quyền riêng tư 150 ngày', () => {
    renderWithQueryClient(<ProxyEvidenceUploader eventId="evt-proxy-1" />);

    expect(screen.getByText(/Điểm danh thay \(Proxy\)/i)).toBeInTheDocument();
    expect(screen.getByText(/cả hai người/i)).toBeInTheDocument();
    expect(screen.getByText(/150 ngày/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Nộp minh chứng hộ/i })).toBeDisabled();
  });

  it('2. Chặn ảnh sai magic bytes, video MP4 và tệp đúng 5 MiB phía client mà không gọi API', async () => {
    const spy = vi.spyOn(eventsApi, 'submitProxyEvidence');
    renderWithQueryClient(<ProxyEvidenceUploader eventId="evt-proxy-1" />);
    const fileInput = screen.getByTestId('proxy-file-input');

    const fakeFile = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], 'fake.jpg', { type: 'image/jpeg' });
    fireEvent.change(fileInput, { target: { files: [fakeFile] } });
    await waitFor(() => {
      expect(screen.getByTestId('proxy-file-error')).toHaveTextContent(/JPEG\/PNG hợp lệ/i);
    });

    const videoFile = new File([new Uint8Array([0x00, 0x00, 0x00, 0x18])], 'clip.mp4', { type: 'video/mp4' });
    fireEvent.change(fileInput, { target: { files: [videoFile] } });
    await waitFor(() => {
      expect(screen.getByTestId('proxy-file-error')).toHaveTextContent(/JPEG hoặc PNG/i);
    });

    const fiveMiB = makeFakeJpegFile('5mib.jpg', MAX_EVIDENCE_FILE_BYTES_EXCLUSIVE);
    fireEvent.change(fileInput, { target: { files: [fiveMiB] } });
    await waitFor(() => {
      expect(screen.getByTestId('proxy-file-error')).toHaveTextContent(/nhỏ hơn 5 MB/i);
    });

    expect(spy).not.toHaveBeenCalled();
  });

  it('3. Nộp hộ thành công gửi studentCode (đã trim), file và Idempotency-Key -> hiển thị thẻ PENDING (không xanh lá) và nút Nộp hộ cho bạn khác', async () => {
    const submitSpy = vi.spyOn(eventsApi, 'submitProxyEvidence').mockResolvedValueOnce({
      attendanceId: 'att-p-1',
      evidenceId: 'ev-p-1',
      status: 'PENDING',
      isProxy: true,
    });
    const onSubmitted = vi.fn();

    renderWithQueryClient(<ProxyEvidenceUploader eventId="evt-proxy-1" onSubmitted={onSubmitted} />);

    fireEvent.change(screen.getByTestId('proxy-student-code-input'), {
      target: { value: '  4901040002  ' },
    });
    const jpeg = makeFakeJpegFile('with-friend.jpg');
    fireEvent.change(screen.getByTestId('proxy-file-input'), {
      target: { files: [jpeg] },
    });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Nộp minh chứng hộ/i })).toBeEnabled();
    });
    fireEvent.click(screen.getByRole('button', { name: /Nộp minh chứng hộ/i }));

    await waitFor(() => {
      expect(screen.getByTestId('proxy-submitted-card')).toBeInTheDocument();
    });
    expect(screen.getByText(/Đã nộp minh chứng hộ cho MSSV 4901040002/i)).toBeInTheDocument();
    expect(screen.getByText(/Chờ duyệt \(PENDING\)/i)).toBeInTheDocument();
    expect(submitSpy).toHaveBeenCalledTimes(1);
    expect(submitSpy.mock.calls[0][0]).toBe('evt-proxy-1');
    expect(submitSpy.mock.calls[0][1]).toBe('4901040002');
    expect(submitSpy.mock.calls[0][2]).toBe(jpeg);
    expect(submitSpy.mock.calls[0][3]).toBeTruthy();
    expect(onSubmitted).toHaveBeenCalledTimes(1);

    // Bấm Nộp hộ cho bạn khác -> reset về form trống
    fireEvent.click(screen.getByRole('button', { name: /Nộp hộ cho bạn khác/i }));
    expect(screen.getByTestId('proxy-student-code-input')).toHaveValue('');
    expect(screen.getByRole('button', { name: /Nộp minh chứng hộ/i })).toBeDisabled();
  });

  it('4. Giữ nguyên Idempotency-Key khi retry sau lỗi mạng; đổi MSSV hoặc đổi ảnh phát key mới', async () => {
    const submitSpy = vi
      .spyOn(eventsApi, 'submitProxyEvidence')
      .mockRejectedValueOnce(new TypeError('Network lost'))
      .mockRejectedValueOnce(new TypeError('Still offline'))
      .mockResolvedValueOnce({
        attendanceId: 'att-p-2',
        evidenceId: 'ev-p-2',
        status: 'PENDING',
        isProxy: true,
      });

    renderWithQueryClient(<ProxyEvidenceUploader eventId="evt-proxy-retry" />);

    fireEvent.change(screen.getByTestId('proxy-student-code-input'), {
      target: { value: '4901040002' },
    });
    fireEvent.change(screen.getByTestId('proxy-file-input'), {
      target: { files: [makeFakeJpegFile('first.jpg')] },
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Nộp minh chứng hộ/i })).toBeEnabled();
    });
    fireEvent.click(screen.getByRole('button', { name: /Nộp minh chứng hộ/i }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Gửi lại yêu cầu trước/i })).toBeEnabled();
    });

    // Retry cùng MSSV + cùng ảnh -> giữ nguyên key
    fireEvent.click(screen.getByRole('button', { name: /Gửi lại yêu cầu trước/i }));
    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledTimes(2);
    });
    expect(submitSpy.mock.calls[1][3]).toBe(submitSpy.mock.calls[0][3]);

    // Đổi MSSV sang bạn khác -> thoát retry mode và phát key mới
    fireEvent.change(screen.getByTestId('proxy-student-code-input'), {
      target: { value: '4901040003' },
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Nộp minh chứng hộ/i })).toBeEnabled();
    });
    fireEvent.click(screen.getByRole('button', { name: /Nộp minh chứng hộ/i }));

    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledTimes(3);
    });
    expect(submitSpy.mock.calls[2][1]).toBe('4901040003');
    expect(submitSpy.mock.calls[2][3]).not.toBe(submitSpy.mock.calls[0][3]);
  });

  it('5. Đổi ảnh nhanh khi B đang kiểm tra bất đồng bộ không gửi ảnh A cũ và không bị A chậm ghi đè B', async () => {
    const submitSpy = vi.spyOn(eventsApi, 'submitProxyEvidence').mockResolvedValueOnce({
      attendanceId: 'att-race',
      evidenceId: 'ev-race',
      status: 'PENDING',
      isProxy: true,
    });

    renderWithQueryClient(<ProxyEvidenceUploader eventId="evt-proxy-race" />);
    fireEvent.change(screen.getByTestId('proxy-student-code-input'), {
      target: { value: '4901040002' },
    });
    const fileInput = screen.getByTestId('proxy-file-input');

    // Chọn A hợp lệ
    fireEvent.change(fileInput, { target: { files: [makeFakeJpegFile('photo-A.jpg')] } });
    await waitFor(() => {
      expect(screen.getByTestId('proxy-preview-card')).toHaveTextContent('photo-A.jpg');
    });

    // Chọn B với slice().arrayBuffer() treo
    let resolveB!: (buf: ArrayBuffer) => void;
    const jpegHeader = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]).buffer;
    const fileB = makeFakeJpegFile('photo-B.jpg');
    vi.spyOn(fileB, 'slice').mockReturnValue({
      arrayBuffer: () =>
        new Promise<ArrayBuffer>((resolve) => {
          resolveB = resolve;
        }),
    } as unknown as Blob);

    fireEvent.change(fileInput, { target: { files: [fileB] } });

    expect(screen.queryByTestId('proxy-preview-card')).not.toBeInTheDocument();
    const checkingBtn = screen.getByRole('button', { name: /Đang kiểm tra ảnh/i });
    expect(checkingBtn).toBeDisabled();
    fireEvent.submit(screen.getByTestId('proxy-evidence-uploader'));
    expect(submitSpy).not.toHaveBeenCalled();

    resolveB(jpegHeader);
    await waitFor(() => {
      expect(screen.getByTestId('proxy-preview-card')).toHaveTextContent('photo-B.jpg');
      expect(screen.getByRole('button', { name: /Nộp minh chứng hộ/i })).toBeEnabled();
    });
    fireEvent.click(screen.getByRole('button', { name: /Nộp minh chứng hộ/i }));
    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledTimes(1);
    });
    expect(submitSpy.mock.calls[0][2].name).toBe('photo-B.jpg');
  });

  it('6. Ánh xạ thông báo rõ ràng cho SELF_PROXY_NOT_ALLOWED, 404 NOT_FOUND, 403 NOT_REGISTERED và 409 ALREADY_CHECKED_IN / VERSION_CONFLICT', async () => {
    const cases = [
      {
        status: 400,
        code: 'VALIDATION_FAILED',
        details: { reason: 'SELF_PROXY_NOT_ALLOWED' },
        expected: /Không thể tự điểm danh hộ cho chính mình/i,
      },
      {
        status: 404,
        code: 'NOT_FOUND',
        details: undefined,
        expected: /Không tìm thấy sinh viên đã đăng ký chính thức/i,
      },
      {
        status: 403,
        code: 'NOT_REGISTERED',
        details: { reason: 'TARGET_NOT_REGISTERED' },
        expected: /Sinh viên được điểm danh hộ chưa có suất đăng ký/i,
      },
      {
        status: 409,
        code: 'ALREADY_CHECKED_IN',
        details: undefined,
        expected: /đã được ghi nhận điểm danh hợp lệ/i,
      },
      {
        status: 409,
        code: 'VERSION_CONFLICT',
        details: undefined,
        expected: /đang chờ Ban cán sự duyệt/i,
      },
    ];

    for (const c of cases) {
      vi.spyOn(eventsApi, 'submitProxyEvidence').mockRejectedValueOnce(
        new ApiErrorException(c.status, {
          code: c.code,
          message: 'Server error',
          details: c.details,
        })
      );
      const { unmount } = renderWithQueryClient(<ProxyEvidenceUploader eventId={`evt-${c.code}`} />);
      fireEvent.change(screen.getByTestId('proxy-student-code-input'), {
        target: { value: '4901040002' },
      });
      fireEvent.change(screen.getByTestId('proxy-file-input'), {
        target: { files: [makeFakeJpegFile('p.jpg')] },
      });
      await waitFor(() => {
        expect(screen.getByRole('button', { name: /Nộp minh chứng hộ/i })).toBeEnabled();
      });
      fireEvent.click(screen.getByRole('button', { name: /Nộp minh chứng hộ/i }));
      await waitFor(() => {
        expect(screen.getByText(c.expected)).toBeInTheDocument();
      });
      unmount();
    }
  });
});
