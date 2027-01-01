import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '../components/Toast';
import { AuthProvider } from '../features/auth/AuthContext';
import { EvidenceReviewPage } from '../features/evidence/EvidenceReviewPage';
import { ApiErrorException } from '../api/client';
import * as reviewApi from '../features/evidence/reviewApi';
import * as eventsApi from '../api/events';
import type { EvidenceReviewItem } from '../features/evidence/types';
import type { Page } from '../features/events/types';

vi.mock('../features/evidence/reviewApi', () => ({
  fetchReviewEvidences: vi.fn(),
  fetchReviewEvidenceEvents: vi.fn(),
  approveEvidence: vi.fn(),
  rejectEvidence: vi.fn(),
  fetchEvidenceFileBlob: vi.fn(),
}));

vi.mock('../api/events', () => ({
  fetchEvents: vi.fn(),
}));

const pendingSelfItem: EvidenceReviewItem = {
  id: 'ev-1',
  attendanceId: 'att-1',
  eventId: 'evt-1',
  eventTitle: 'Hội thảo Khoa học 2026',
  studentId: 'stu-1',
  studentCode: '4901040001',
  studentFullName: 'Trần Sinh Viên 1',
  classId: 'cls-1',
  classCode: 'K49CNTT1',
  className: 'K49 Công nghệ thông tin 1',
  submittedById: 'stu-1',
  submittedByStudentCode: '4901040001',
  submittedByFullName: 'Trần Sinh Viên 1',
  isProxy: false,
  method: 'EVIDENCE',
  status: 'PENDING',
  mimeType: 'image/jpeg',
  fileSizeBytes: 120_000,
  submittedAt: '2026-12-05T07:30:00Z',
  reviewedById: null,
  reviewedByFullName: null,
  reviewedAt: null,
  rejectionReason: null,
};

const pendingProxyItem: EvidenceReviewItem = {
  ...pendingSelfItem,
  id: 'ev-2',
  attendanceId: 'att-2',
  studentId: 'stu-2',
  studentCode: '4901040002',
  studentFullName: 'Lê Sinh Viên 2',
  submittedById: 'stu-1',
  submittedByStudentCode: '4901040001',
  submittedByFullName: 'Trần Sinh Viên 1',
  isProxy: true,
  method: 'PROXY_EVIDENCE',
};

const acceptedItem: EvidenceReviewItem = {
  ...pendingSelfItem,
  id: 'ev-3',
  status: 'ACCEPTED',
  reviewedById: 'bcs-1',
  reviewedByFullName: 'Nguyễn Ban Cán Sự',
  reviewedAt: '2026-12-05T08:00:00Z',
};

const rejectedItem: EvidenceReviewItem = {
  ...pendingSelfItem,
  id: 'ev-4',
  status: 'REJECTED',
  reviewedById: 'bcs-1',
  reviewedByFullName: 'Nguyễn Ban Cán Sự',
  reviewedAt: '2026-12-05T08:05:00Z',
  rejectionReason: 'Ảnh mờ không thấy rõ khuôn mặt',
};

function makePage<T>(content: T[], overrides: Partial<Page<T>> = {}): Page<T> {
  return {
    content,
    totalElements: content.length,
    totalPages: content.length > 0 ? 1 : 0,
    size: 20,
    number: 0,
    ...overrides,
  };
}

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <EvidenceReviewPage />
      </ToastProvider>
    </QueryClientProvider>
  );
}

describe('EvidenceReviewPage (QE-43 / QE-150)', () => {
  const createObjectURLMock = vi.fn(() => 'blob:mock-evidence-image');
  const revokeObjectURLMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: createObjectURLMock,
      revokeObjectURL: revokeObjectURLMock,
    });
    vi.mocked(reviewApi.fetchReviewEvidenceEvents).mockResolvedValue([
      {
        id: 'evt-1',
        title: 'Hội thảo Khoa học 2026',
      },
    ]);
    vi.mocked(reviewApi.fetchEvidenceFileBlob).mockResolvedValue(
      new Blob(['mock-jpeg'], { type: 'image/jpeg' })
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('1. Tải mặc định hàng chờ PENDING, hiển thị ảnh bảo mật qua blob và thu hồi ObjectURL khi unmount', async () => {
    vi.mocked(reviewApi.fetchReviewEvidences).mockResolvedValue(
      makePage([pendingSelfItem, pendingProxyItem])
    );

    const { unmount } = renderPage();

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Trần Sinh Viên 1' })).toBeInTheDocument();
    });

    expect(reviewApi.fetchReviewEvidences).toHaveBeenCalledWith({
      eventId: undefined,
      status: 'PENDING',
      page: 0,
      size: 20,
    });

    await waitFor(() => {
      const img = screen.getByRole('img', { name: /Trần Sinh Viên 1/i });
      expect(img).toHaveAttribute('src', 'blob:mock-evidence-image');
    });

    unmount();
    expect(revokeObjectURLMock).toHaveBeenCalledWith('blob:mock-evidence-image');
  });

  it('2. Hiển thị nhãn Proxy rõ ràng (SV A được điểm danh · SV B nộp thay) khi chọn hồ sơ điểm danh hộ', async () => {
    vi.mocked(reviewApi.fetchReviewEvidences).mockResolvedValue(
      makePage([pendingSelfItem, pendingProxyItem])
    );

    renderPage();

    await waitFor(() => {
      expect(screen.getByText('Lê Sinh Viên 2')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Lê Sinh Viên 2/i }));

    await waitFor(() => {
      const banner = screen.getByTestId('proxy-review-banner');
      expect(banner).toHaveTextContent('Lê Sinh Viên 2 (4901040002) được điểm danh');
      expect(banner).toHaveTextContent('Trần Sinh Viên 1 (4901040001) nộp thay');
    });
  });

  it('3. Hiển thị trạng thái rỗng "Không còn hồ sơ chờ duyệt" khi hàng chờ PENDING trống', async () => {
    vi.mocked(reviewApi.fetchReviewEvidences).mockResolvedValue(makePage([]));

    renderPage();

    await waitFor(() => {
      expect(screen.getByText('Không còn hồ sơ chờ duyệt')).toBeInTheDocument();
    });
  });

  it('4. Hiển thị ErrorBanner + nút Thử lại khi tải danh sách thất bại', async () => {
    vi.mocked(reviewApi.fetchReviewEvidences)
      .mockRejectedValueOnce(
        new ApiErrorException(500, { code: 'INTERNAL_ERROR', message: 'Lỗi kết nối máy chủ.' })
      )
      .mockResolvedValueOnce(makePage([pendingSelfItem]));

    renderPage();

    await waitFor(() => {
      expect(screen.getByText('Lỗi kết nối máy chủ.')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Thử lại/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Trần Sinh Viên 1' })).toBeInTheDocument();
    });
  });

  it('5. Phê duyệt thành công gửi optional note, cập nhật trạng thái đã quyết định và ẩn nút duyệt', async () => {
    vi.mocked(reviewApi.fetchReviewEvidences).mockResolvedValue(makePage([pendingSelfItem]));
    vi.mocked(reviewApi.approveEvidence).mockResolvedValue({
      ...pendingSelfItem,
      status: 'ACCEPTED',
      reviewedById: 'bcs-1',
      reviewedByFullName: 'Nguyễn Ban Cán Sự',
      reviewedAt: '2026-12-05T08:00:00Z',
    });

    renderPage();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Phê duyệt \(ACCEPTED\)/i })).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Phê duyệt minh chứng/i), {
      target: { value: '  Ảnh rõ mặt  ' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Phê duyệt \(ACCEPTED\)/i }));

    await waitFor(() => {
      expect(reviewApi.approveEvidence).toHaveBeenCalledWith('ev-1', 'Ảnh rõ mặt');
    });

    await waitFor(() => {
      expect(screen.getByTestId('evidence-decided-summary')).toHaveTextContent('ACCEPTED');
      expect(screen.queryByRole('button', { name: /Phê duyệt \(ACCEPTED\)/i })).not.toBeInTheDocument();
    });
  });

  it('6. Từ chối bắt buộc lý do 1–255 ký tự phía client trước khi gọi API, và gửi thành công khi hợp lệ', async () => {
    vi.mocked(reviewApi.fetchReviewEvidences).mockResolvedValue(makePage([pendingSelfItem]));
    vi.mocked(reviewApi.rejectEvidence).mockResolvedValue({
      ...pendingSelfItem,
      status: 'REJECTED',
      reviewedById: 'bcs-1',
      reviewedByFullName: 'Nguyễn Ban Cán Sự',
      reviewedAt: '2026-12-05T08:05:00Z',
      rejectionReason: 'Ảnh bị mờ',
    });

    renderPage();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Từ chối minh chứng \(REJECTED\)/i })).toBeInTheDocument();
    });

    // Empty reason blocked
    fireEvent.click(screen.getByRole('button', { name: /Từ chối minh chứng \(REJECTED\)/i }));
    expect(screen.getByText(/Vui lòng nhập lý do từ chối \(1–255 ký tự\)/i)).toBeInTheDocument();
    expect(reviewApi.rejectEvidence).not.toHaveBeenCalled();

    // >255 chars blocked
    const textarea = screen.getByLabelText(/Từ chối minh chứng/i);
    fireEvent.change(textarea, { target: { value: 'x'.repeat(256) } });
    fireEvent.click(screen.getByRole('button', { name: /Từ chối minh chứng \(REJECTED\)/i }));
    expect(screen.getByText(/không được vượt quá 255 ký tự/i)).toBeInTheDocument();
    expect(reviewApi.rejectEvidence).not.toHaveBeenCalled();

    // Valid reason succeeds
    fireEvent.change(textarea, { target: { value: '  Ảnh bị mờ  ' } });
    fireEvent.click(screen.getByRole('button', { name: /Từ chối minh chứng \(REJECTED\)/i }));

    await waitFor(() => {
      expect(reviewApi.rejectEvidence).toHaveBeenCalledWith('ev-1', 'Ảnh bị mờ');
      expect(screen.getByTestId('evidence-decided-summary')).toHaveTextContent('Ảnh bị mờ');
    });
  });

  it('7. Xử lý 409 VERSION_CONFLICT (2 BCS duyệt đồng thời) bằng thông báo xung đột và tải lại hàng chờ', async () => {
    vi.mocked(reviewApi.fetchReviewEvidences).mockResolvedValue(makePage([pendingSelfItem]));
    vi.mocked(reviewApi.approveEvidence).mockRejectedValue(
      new ApiErrorException(409, {
        code: 'VERSION_CONFLICT',
        message: 'Hồ sơ minh chứng này đã được xử lý trước đó.',
      })
    );

    renderPage();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Phê duyệt \(ACCEPTED\)/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Phê duyệt \(ACCEPTED\)/i }));

    await waitFor(() => {
      expect(screen.getByText(/đã được người khác xử lý trước đó/i)).toBeInTheDocument();
    });
    expect(vi.mocked(reviewApi.fetchReviewEvidences).mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('8. Xử lý 403 FORBIDDEN (ngoài phạm vi lớp) và hiển thị fallback khi ảnh lỗi kèm nút Tải lại ảnh', async () => {
    vi.mocked(reviewApi.fetchReviewEvidences).mockResolvedValue(makePage([pendingSelfItem]));
    vi.mocked(reviewApi.fetchEvidenceFileBlob)
      .mockRejectedValueOnce(new ApiErrorException(404, { code: 'NOT_FOUND', message: 'Chưa có ảnh' }))
      .mockResolvedValueOnce(new Blob(['ok'], { type: 'image/png' }));
    vi.mocked(reviewApi.approveEvidence).mockRejectedValue(
      new ApiErrorException(403, {
        code: 'FORBIDDEN',
        message: 'Ngoài lớp được phân công',
      })
    );

    renderPage();

    await waitFor(() => {
      expect(screen.getByTestId('evidence-image-error')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Tải lại ảnh/i }));
    await waitFor(() => {
      expect(screen.getByRole('img', { name: /Trần Sinh Viên 1/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Phê duyệt \(ACCEPTED\)/i }));
    await waitFor(() => {
      expect(screen.getByText(/ngoài phạm vi lớp bạn được phân công/i)).toBeInTheDocument();
    });
  });

  it('9. Chuyển tab sang Đã duyệt / Đã từ chối và lọc theo sự kiện, ẩn nút duyệt cho hồ sơ đã quyết định', async () => {
    vi.mocked(reviewApi.fetchReviewEvidences).mockImplementation(async (params) => {
      if (params?.status === 'ACCEPTED') return makePage([acceptedItem]);
      if (params?.status === 'REJECTED') return makePage([rejectedItem]);
      return makePage([pendingSelfItem]);
    });

    renderPage();

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Trần Sinh Viên 1' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('tab', { name: 'Đã từ chối' }));
    await waitFor(() => {
      expect(screen.getByTestId('evidence-decided-summary')).toHaveTextContent(
        'Ảnh mờ không thấy rõ khuôn mặt'
      );
    });
    expect(screen.queryByRole('button', { name: /Phê duyệt \(ACCEPTED\)/i })).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Lọc theo sự kiện/i), {
      target: { value: 'evt-1' },
    });
    await waitFor(() => {
      expect(reviewApi.fetchReviewEvidences).toHaveBeenLastCalledWith({
        eventId: 'evt-1',
        status: 'REJECTED',
        page: 0,
        size: 20,
      });
    });
  });

  it('10. Sau 409 VERSION_CONFLICT và refetch không còn hồ sơ trong danh sách PENDING, xóa hẳn hồ sơ cũ cùng nút duyệt và giữ thông báo xung đột', async () => {
    vi.mocked(reviewApi.fetchReviewEvidences)
      .mockResolvedValueOnce(makePage([pendingSelfItem]))
      .mockResolvedValueOnce(makePage([]));
    vi.mocked(reviewApi.approveEvidence).mockRejectedValue(
      new ApiErrorException(409, {
        code: 'VERSION_CONFLICT',
        message: 'Hồ sơ minh chứng này đã được xử lý trước đó.',
      })
    );

    renderPage();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Phê duyệt \(ACCEPTED\)/i })).toBeInTheDocument();
    });

    // Click item explicitly to ensure selectedId was set before conflict
    fireEvent.click(screen.getByRole('button', { name: /Trần Sinh Viên 1/i }));
    fireEvent.click(screen.getByRole('button', { name: /Phê duyệt \(ACCEPTED\)/i }));

    await waitFor(() => {
      expect(screen.getByText('Không còn hồ sơ chờ duyệt')).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /Phê duyệt \(ACCEPTED\)/i })).not.toBeInTheDocument();
    expect(screen.getByText(/đã được người khác xử lý trước đó/i)).toBeInTheDocument();
  });

  it('11. Dropdown lọc sự kiện vẫn hiện sự kiện trích từ reviewPage.content ngay cả khi fetchReviewEvidenceEvents trả rỗng', async () => {
    vi.mocked(reviewApi.fetchReviewEvidenceEvents).mockResolvedValue([]);
    const bcsAssignedClassItem: EvidenceReviewItem = {
      ...pendingSelfItem,
      eventId: 'evt-bcs-only',
      eventTitle: 'Sự kiện lớp BCS được phân công riêng',
    };
    vi.mocked(reviewApi.fetchReviewEvidences).mockResolvedValue(makePage([bcsAssignedClassItem]));

    renderPage();

    await waitFor(() => {
      expect(screen.getByRole('option', { name: 'Sự kiện lớp BCS được phân công riêng' })).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Lọc theo sự kiện/i), {
      target: { value: 'evt-bcs-only' },
    });

    await waitFor(() => {
      expect(reviewApi.fetchReviewEvidences).toHaveBeenLastCalledWith({
        eventId: 'evt-bcs-only',
        status: 'PENDING',
        page: 0,
        size: 20,
      });
    });
  });

  it('16. [QE-226] Tải danh sách sự kiện lọc qua fetchReviewEvidenceEvents và tuyệt đối không gọi GET /api/v1/events (tránh 403 cho BCS thuần)', async () => {
    vi.mocked(reviewApi.fetchReviewEvidenceEvents).mockResolvedValue([
      { id: 'evt-1', title: 'Hội thảo Khoa học 2026' },
      { id: 'evt-2', title: 'Ngày hội Việc làm QNU' },
    ]);
    vi.mocked(reviewApi.fetchReviewEvidences).mockResolvedValue(makePage([pendingSelfItem]));

    renderPage();

    await waitFor(() => {
      expect(screen.getByRole('option', { name: 'Ngày hội Việc làm QNU' })).toBeInTheDocument();
    });

    expect(reviewApi.fetchReviewEvidenceEvents).toHaveBeenCalledTimes(1);
    expect(eventsApi.fetchEvents).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/Lọc theo sự kiện/i), {
      target: { value: 'evt-2' },
    });

    await waitFor(() => {
      expect(reviewApi.fetchReviewEvidences).toHaveBeenLastCalledWith({
        eventId: 'evt-2',
        status: 'PENDING',
        page: 0,
        size: 20,
      });
    });
  });

  it('12. Khi thẻ <img> kích hoạt onError do tệp ảnh hỏng, chuyển sang fallback kèm nút Tải lại ảnh', async () => {
    vi.mocked(reviewApi.fetchReviewEvidences).mockResolvedValue(makePage([pendingSelfItem]));

    renderPage();

    const img = await screen.findByRole('img', { name: /Trần Sinh Viên 1/i });
    fireEvent.error(img);

    await waitFor(() => {
      expect(screen.getByTestId('evidence-image-error')).toBeInTheDocument();
      expect(screen.getByText(/tệp ảnh có thể bị hỏng/i)).toBeInTheDocument();
    });
  });

  it('13. [QE-222] Khi phê duyệt bị 403 FORBIDDEN tự duyệt, hiển thị đúng thông báo từ backend thay vì thông báo ngoài phạm vi lớp', async () => {
    const selfReviewMessage = 'Bạn không thể duyệt hoặc từ chối minh chứng điểm danh của chính mình.';
    vi.mocked(reviewApi.fetchReviewEvidences).mockResolvedValue(makePage([pendingSelfItem]));
    vi.mocked(reviewApi.approveEvidence).mockRejectedValue(
      new ApiErrorException(403, { code: 'FORBIDDEN', message: selfReviewMessage })
    );

    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: /Phê duyệt \(ACCEPTED\)/i }));

    await waitFor(() => {
      expect(screen.getByText(selfReviewMessage)).toBeInTheDocument();
    });
    expect(screen.queryByText(/ngoài phạm vi lớp bạn được phân công/i)).not.toBeInTheDocument();
  });

  it('14. [QE-222] Khi từ chối bị 403 FORBIDDEN tự duyệt, hiển thị đúng thông báo từ backend', async () => {
    const selfReviewMessage = 'Bạn không thể duyệt hoặc từ chối minh chứng điểm danh của chính mình.';
    vi.mocked(reviewApi.fetchReviewEvidences).mockResolvedValue(makePage([pendingSelfItem]));
    vi.mocked(reviewApi.rejectEvidence).mockRejectedValue(
      new ApiErrorException(403, { code: 'FORBIDDEN', message: selfReviewMessage })
    );

    renderPage();

    fireEvent.change(await screen.findByLabelText(/Từ chối minh chứng/i), {
      target: { value: 'Kiểm thử từ chối' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Từ chối minh chứng \(REJECTED\)/i }));

    await waitFor(() => {
      expect(screen.getByText(selfReviewMessage)).toBeInTheDocument();
    });
    expect(screen.queryByText(/ngoài phạm vi lớp bạn được phân công/i)).not.toBeInTheDocument();
  });

  it('15. [QE-222] Khi người dùng đang đăng nhập trùng studentId của minh chứng, hiển thị cảnh báo và vô hiệu hóa nút duyệt/từ chối nhưng vẫn xem được ảnh', async () => {
    const selfUser = {
      id: pendingSelfItem.studentId,
      loginId: '4901040001',
      fullName: pendingSelfItem.studentFullName,
      roles: ['STUDENT', 'CLASS_REPRESENTATIVE'],
    };
    sessionStorage.setItem('qnu_events_access_token', 'test-token');
    sessionStorage.setItem('qnu_events_user_info', JSON.stringify(selfUser));
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(selfUser), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    vi.mocked(reviewApi.fetchReviewEvidences).mockResolvedValue(makePage([pendingSelfItem]));

    try {
      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter>
            <AuthProvider>
              <ToastProvider>
                <EvidenceReviewPage />
              </ToastProvider>
            </AuthProvider>
          </MemoryRouter>
        </QueryClientProvider>
      );

      expect(await screen.findByTestId('self-review-notice')).toHaveTextContent(
        'Minh chứng của chính bạn — cần BCS khác trong lớp duyệt.'
      );
      expect(screen.getByText('Của bạn')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Phê duyệt \(ACCEPTED\)/i })).toBeDisabled();
      expect(screen.getByRole('button', { name: /Từ chối minh chứng \(REJECTED\)/i })).toBeDisabled();
      expect(screen.getByLabelText(/Phê duyệt minh chứng/i)).toBeDisabled();
      expect(screen.getByLabelText(/Từ chối minh chứng/i)).toBeDisabled();
      expect(await screen.findByRole('img', { name: /Trần Sinh Viên 1/i })).toBeInTheDocument();
    } finally {
      fetchSpy.mockRestore();
      sessionStorage.clear();
    }
  });
});
