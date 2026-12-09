import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, beforeAll, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { AppealReviewPage } from '../features/appeal/review/AppealReviewPage';
import * as appealsApi from '../api/appeals';
import * as reviewApi from '../features/evidence/reviewApi';
import { ApiErrorException } from '../api/client';
import type { AppealDto } from '../features/appeal/types';
import type { Page } from '../features/events/types';

vi.mock('../api/appeals', () => ({
  fetchReviewAppeals: vi.fn(),
  decideAppeal: vi.fn(),
}));
vi.mock('../features/evidence/reviewApi', () => ({
  fetchEvidenceFileBlob: vi.fn(),
}));

beforeAll(() => {
  // jsdom không có object URL
  globalThis.URL.createObjectURL = vi.fn(() => 'blob:evidence');
  globalThis.URL.revokeObjectURL = vi.fn();
});

const pending: AppealDto = {
  id: 'ap-1',
  eventId: 'evt-1',
  eventTitle: 'Hội thảo AI',
  attendanceId: 'att-1',
  round: 1,
  category: 'EVIDENCE_REJECTED',
  assignedRole: 'CVHT',
  status: 'PENDING',
  reason: 'Ảnh của em rõ mặt, mong thầy xem lại',
  t0At: '2026-11-21T00:00:00Z',
  deadlineAt: '2026-11-26T16:59:59Z',
  createdAt: new Date(Date.now() - (2 * 24 + 3) * 3600 * 1000).toISOString(),
  canEscalate: false,
  student: { studentCode: '4901040001', fullName: 'Trần Sinh Viên 1' },
};

const pageOf = (items: AppealDto[]): Page<AppealDto> => ({
  content: items,
  totalElements: items.length,
  totalPages: 1,
  size: 20,
  number: 0,
});

function renderPage(role: 'CVHT' | 'EVENT_OWNER' = 'CVHT') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <AppealReviewPage role={role} />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

async function openFirst(buttonName = 'Xem & quyết định') {
  fireEvent.click(await screen.findByRole('button', { name: buttonName }));
  return screen.findByRole('dialog');
}

describe('AppealReviewPage [QE-159]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('V-01: lists pending round-1 appeals for CVHT with student, event and waiting time', async () => {
    vi.mocked(appealsApi.fetchReviewAppeals).mockResolvedValue(pageOf([pending]));

    renderPage('CVHT');

    expect(await screen.findByText('Trần Sinh Viên 1')).toBeInTheDocument();
    expect(screen.getByText('Hội thảo AI')).toBeInTheDocument();
    expect(screen.getByText('Minh chứng bị từ chối')).toBeInTheDocument();
    expect(screen.getByText(/đã chờ 2 ngày 3 giờ/)).toBeInTheDocument();
    expect(appealsApi.fetchReviewAppeals).toHaveBeenCalledWith('CVHT', { status: 'PENDING', page: 0, size: 20 });
  });

  it('shows the empty state and refetches with the chosen status filter', async () => {
    vi.mocked(appealsApi.fetchReviewAppeals).mockResolvedValue(pageOf([]));

    renderPage('EVENT_OWNER');

    expect(await screen.findByText('Không có đơn nào cần xử lý.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Trạng thái'), { target: { value: 'ALL' } });
    await waitFor(() =>
      expect(appealsApi.fetchReviewAppeals).toHaveBeenCalledWith('EVENT_OWNER', { status: undefined, page: 0, size: 20 })
    );
  });

  it('requires a note to reject and sends it to the decide API', async () => {
    vi.mocked(appealsApi.fetchReviewAppeals).mockResolvedValue(pageOf([pending]));
    vi.mocked(appealsApi.decideAppeal).mockResolvedValue({
      ...pending,
      status: 'REJECTED',
      decidedRole: 'CVHT',
      decidedAt: '2026-11-23T03:00:00Z',
      decisionNote: 'Ảnh không thấy mặt',
    });

    renderPage('CVHT');
    await openFirst();

    fireEvent.click(screen.getByRole('button', { name: 'Bác đơn' }));
    expect(await screen.findByText('Cần nhập lý do khi bác đơn.')).toBeInTheDocument();
    expect(appealsApi.decideAppeal).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/Lý do \/ ghi chú quyết định/), { target: { value: ' Ảnh không thấy mặt ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Bác đơn' }));

    await waitFor(() =>
      expect(appealsApi.decideAppeal).toHaveBeenCalledWith('CVHT', 'ap-1', {
        decision: 'REJECTED',
        note: 'Ảnh không thấy mặt',
      })
    );
    expect(await screen.findByTestId('appeal-review-result')).toHaveTextContent('Kết quả: Đã bác · bởi Cố vấn học tập');
    expect(screen.queryByRole('button', { name: 'Chấp nhận' })).not.toBeInTheDocument();
  });

  it('accepts without a note and explains the attendance effect', async () => {
    vi.mocked(appealsApi.fetchReviewAppeals).mockResolvedValue(pageOf([pending]));
    vi.mocked(appealsApi.decideAppeal).mockResolvedValue({ ...pending, status: 'ACCEPTED', decidedRole: 'CVHT' });

    renderPage('CVHT');
    await openFirst();

    expect(screen.getByText(/ghi nhận sinh viên đã điểm danh và gỡ chế tài/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Chấp nhận' }));

    await waitFor(() => expect(appealsApi.decideAppeal).toHaveBeenCalledWith('CVHT', 'ap-1', { decision: 'ACCEPTED' }));
    expect(await screen.findByTestId('appeal-review-status')).toHaveTextContent('Đã chấp nhận');
  });

  it('shows a conflict message when another reviewer already decided', async () => {
    vi.mocked(appealsApi.fetchReviewAppeals).mockResolvedValue(pageOf([pending]));
    vi.mocked(appealsApi.decideAppeal).mockRejectedValue(
      new ApiErrorException(409, { code: 'VERSION_CONFLICT', message: 'Đơn khiếu nại đã được xử lý.' })
    );

    renderPage('CVHT');
    await openFirst();
    fireEvent.click(screen.getByRole('button', { name: 'Chấp nhận' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Đơn này đã được xử lý trước đó');
    expect(appealsApi.fetchReviewAppeals).toHaveBeenCalledTimes(2); // tải lại danh sách
  });

  it('O-06: NO_SHOW_WAIVER accept only lifts the restriction', async () => {
    vi.mocked(appealsApi.fetchReviewAppeals).mockResolvedValue(
      pageOf([{ ...pending, id: 'ap-w', category: 'NO_SHOW_WAIVER', assignedRole: 'EVENT_OWNER', attendanceId: undefined }])
    );

    renderPage('EVENT_OWNER');
    await openFirst();

    expect(screen.getByText(/gỡ chế tài cấm đăng ký 7 ngày; KHÔNG ghi nhận điểm danh/)).toBeInTheDocument();
  });

  it('O-06: round 2 shows the round-1 summary and the evidence image when the BE provides them', async () => {
    vi.mocked(reviewApi.fetchEvidenceFileBlob).mockResolvedValue(new Blob(['img'], { type: 'image/png' }));
    vi.mocked(appealsApi.fetchReviewAppeals).mockResolvedValue(
      pageOf([
        {
          ...pending,
          id: 'ap-2',
          round: 2,
          parentAppealId: 'ap-1',
          assignedRole: 'EVENT_OWNER',
          evidenceId: 'ev-9',
          parentReason: 'Lý do vòng 1',
          parentDecisionNote: 'Ảnh mờ',
          parentDecidedAt: '2026-11-23T03:00:00Z',
        },
      ])
    );

    renderPage('EVENT_OWNER');
    await openFirst();

    expect(screen.getByTestId('appeal-parent-summary')).toHaveTextContent('Lý do vòng 1');
    expect(screen.getByTestId('appeal-parent-summary')).toHaveTextContent('Kết luận của Cố vấn học tập: Ảnh mờ');
    expect(screen.getByTestId('appeal-parent-summary')).toHaveTextContent('Vòng 1 · Cố vấn học tập đã bác');
    expect(screen.getByTestId('appeal-parent-summary')).toHaveTextContent('Quyết định lúc 10:00:00 23/11/2026');
    expect(await screen.findByAltText('Ảnh minh chứng của Trần Sinh Viên 1')).toHaveAttribute('src', 'blob:evidence');
    expect(reviewApi.fetchEvidenceFileBlob).toHaveBeenCalledWith('ev-9', expect.any(AbortSignal));
  });

  it('hides evidence and round-1 sections when the BE does not provide them', async () => {
    vi.mocked(appealsApi.fetchReviewAppeals).mockResolvedValue(pageOf([{ ...pending, round: 2, assignedRole: 'EVENT_OWNER' }]));

    renderPage('EVENT_OWNER');
    await openFirst();

    expect(screen.queryByTestId('appeal-parent-summary')).not.toBeInTheDocument();
    expect(screen.queryByText('Minh chứng')).not.toBeInTheDocument();
    expect(reviewApi.fetchEvidenceFileBlob).not.toHaveBeenCalled();
  });

  it('shows the decided result without decision buttons', async () => {
    vi.mocked(appealsApi.fetchReviewAppeals).mockResolvedValue(
      pageOf([{ ...pending, status: 'ACCEPTED', decidedRole: 'CVHT', decidedAt: '2026-11-23T03:00:00Z', decisionNote: 'OK' }])
    );

    renderPage('CVHT');
    await openFirst('Xem chi tiết');

    expect(screen.getByTestId('appeal-review-result')).toHaveTextContent('Ghi chú: OK');
    expect(screen.queryByRole('button', { name: 'Bác đơn' })).not.toBeInTheDocument();
  });

  // ===================== Review FE #34: stale state sau 409/403/404 =====================

  it('[review #34] locks the decision buttons after VERSION_CONFLICT while the appeal is still shown as pending', async () => {
    vi.mocked(appealsApi.fetchReviewAppeals).mockResolvedValue(pageOf([pending]));
    vi.mocked(appealsApi.decideAppeal).mockRejectedValue(
      new ApiErrorException(409, { code: 'VERSION_CONFLICT', message: 'Đơn khiếu nại đã được xử lý.' })
    );

    renderPage('CVHT');
    await openFirst();
    fireEvent.click(screen.getByRole('button', { name: 'Chấp nhận' }));

    expect(await screen.findByTestId('appeal-review-locked')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Chấp nhận' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Bác đơn' })).not.toBeInTheDocument();
  });

  it('[review #34] shows the other reviewer\'s result once the refreshed queue returns the decided appeal', async () => {
    const decidedByOther: AppealDto = {
      ...pending,
      status: 'REJECTED',
      decidedRole: 'CVHT',
      decidedAt: '2026-11-23T03:00:00Z',
      decisionNote: 'Đã xử lý bởi CVHT khác',
    };
    vi.mocked(appealsApi.fetchReviewAppeals)
      .mockResolvedValueOnce(pageOf([pending]))
      .mockResolvedValue(pageOf([decidedByOther]));
    vi.mocked(appealsApi.decideAppeal).mockRejectedValue(
      new ApiErrorException(409, { code: 'VERSION_CONFLICT', message: 'Đơn khiếu nại đã được xử lý.' })
    );

    renderPage('CVHT');
    await openFirst();
    fireEvent.click(screen.getByRole('button', { name: 'Chấp nhận' }));

    expect(await screen.findByTestId('appeal-review-result')).toHaveTextContent('Ghi chú: Đã xử lý bởi CVHT khác');
    expect(screen.queryByRole('button', { name: 'Bác đơn' })).not.toBeInTheDocument();
  });

  it('[review #34] also locks on FORBIDDEN (lost scope)', async () => {
    vi.mocked(appealsApi.fetchReviewAppeals).mockResolvedValue(pageOf([pending]));
    vi.mocked(appealsApi.decideAppeal).mockRejectedValue(
      new ApiErrorException(403, { code: 'FORBIDDEN', message: 'Không có quyền' })
    );

    renderPage('CVHT');
    await openFirst();
    fireEvent.click(screen.getByRole('button', { name: 'Chấp nhận' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('không còn quyền xử lý');
    expect(screen.queryByRole('button', { name: 'Chấp nhận' })).not.toBeInTheDocument();
  });

  it('[review #34] falls back to the error block with reload when the image stream is broken', async () => {
    vi.mocked(reviewApi.fetchEvidenceFileBlob).mockResolvedValue(new Blob(['x'], { type: 'image/png' }));
    vi.mocked(appealsApi.fetchReviewAppeals).mockResolvedValue(pageOf([{ ...pending, evidenceId: 'ev-broken' }]));

    renderPage('CVHT');
    await openFirst();

    const img = await screen.findByAltText('Ảnh minh chứng của Trần Sinh Viên 1');
    fireEvent.error(img);

    expect(await screen.findByText(/tệp ảnh có thể bị hỏng/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tải lại ảnh' })).toBeInTheDocument();
  });

  it('[P1-2] renders event title as plain text for CVHT and clickable link for EVENT_OWNER', async () => {
    vi.mocked(appealsApi.fetchReviewAppeals).mockResolvedValue(pageOf([pending]));

    const { unmount } = renderPage('CVHT');
    const cvhtDialog = await openFirst();
    expect(cvhtDialog).toHaveTextContent('Hội thảo AI');
    expect(cvhtDialog.querySelector('a[href="/events/evt-1"]')).toBeNull();
    unmount();

    renderPage('EVENT_OWNER');
    const ownerDialog = await openFirst();
    const ownerLink = ownerDialog.querySelector('a[href="/events/evt-1"]');
    expect(ownerLink).not.toBeNull();
    expect(ownerLink).toHaveTextContent('Hội thảo AI');
  });
});
