import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppealModal } from '../features/appeal/AppealModal';
import * as appealsApi from '../api/appeals';
import { ApiErrorException } from '../api/client';
import type { HistoryItem, Page } from '../features/events/types';
import type { AppealDto } from '../features/appeal/types';

vi.mock('../api/appeals', () => ({
  fetchMyAppeals: vi.fn(),
  submitAppeal: vi.fn(),
  escalateAppeal: vi.fn(),
}));

const item: HistoryItem = {
  eventId: 'evt-1',
  title: 'Hội thảo khiếu nại',
  startAt: '2026-11-20T08:00:00Z',
  location: 'A1',
  registrationStatus: 'REGISTERED',
  registeredAt: '2026-11-10T08:00:00Z',
  attendanceStatus: 'REJECTED',
  method: 'EVIDENCE',
  activityType: 'Hội thảo',
  activityPoints: 5,
  evidenceStatus: 'REJECTED',
  evidenceRejectionReason: 'Ảnh mờ',
  attendanceId: 'att-1',
};

const round1: AppealDto = {
  id: 'ap-1',
  eventId: 'evt-1',
  eventTitle: 'Hội thảo khiếu nại',
  attendanceId: 'att-1',
  round: 1,
  category: 'EVIDENCE_REJECTED',
  assignedRole: 'CVHT',
  status: 'PENDING',
  reason: 'Ảnh của tôi rõ mặt, nhờ xem lại',
  t0At: '2026-11-21T00:00:00Z',
  deadlineAt: '2026-11-26T16:59:59Z',
  createdAt: '2026-11-22T02:00:00Z',
  canEscalate: false,
};

const pageOf = (items: AppealDto[]): Page<AppealDto> => ({
  content: items,
  totalElements: items.length,
  totalPages: 1,
  size: 10,
  number: 0,
});

function renderModal(historyItem: HistoryItem = item) {
  const onClose = vi.fn();
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <AppealModal item={historyItem} onClose={onClose} />
    </QueryClientProvider>
  );
  return { onClose };
}

const VALID_REASON = 'Tôi đã có mặt và nộp ảnh rõ ràng';

describe('AppealModal [QE-156]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('submits round 1 with attendanceId for EVIDENCE_REJECTED', async () => {
    vi.mocked(appealsApi.fetchMyAppeals).mockResolvedValue(pageOf([]));
    vi.mocked(appealsApi.submitAppeal).mockResolvedValue(round1);

    renderModal();

    const category = await screen.findByLabelText(/Loại khiếu nại/);
    fireEvent.change(category, { target: { value: 'EVIDENCE_REJECTED' } });
    fireEvent.change(screen.getByLabelText(/Lý do khiếu nại/), { target: { value: `  ${VALID_REASON}  ` } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi khiếu nại' }));

    await waitFor(() =>
      expect(appealsApi.submitAppeal).toHaveBeenCalledWith('evt-1', {
        category: 'EVIDENCE_REJECTED',
        attendanceId: 'att-1',
        reason: VALID_REASON,
      })
    );
    expect(await screen.findByText('Đã gửi khiếu nại vòng 1.')).toBeInTheDocument();
  });

  it('does not send attendanceId for other categories', async () => {
    vi.mocked(appealsApi.fetchMyAppeals).mockResolvedValue(pageOf([]));
    vi.mocked(appealsApi.submitAppeal).mockResolvedValue({ ...round1, category: 'GPS_OR_QR_ERROR' });

    renderModal();

    fireEvent.change(await screen.findByLabelText(/Loại khiếu nại/), { target: { value: 'GPS_OR_QR_ERROR' } });
    fireEvent.change(screen.getByLabelText(/Lý do khiếu nại/), { target: { value: VALID_REASON } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi khiếu nại' }));

    await waitFor(() =>
      expect(appealsApi.submitAppeal).toHaveBeenCalledWith('evt-1', { category: 'GPS_OR_QR_ERROR', reason: VALID_REASON })
    );
  });

  it('blocks reasons shorter than 10 characters without calling the API', async () => {
    vi.mocked(appealsApi.fetchMyAppeals).mockResolvedValue(pageOf([]));

    renderModal();

    fireEvent.change(await screen.findByLabelText(/Lý do khiếu nại/), { target: { value: 'ngắn' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi khiếu nại' }));

    expect(await screen.findByText('Lý do cần tối thiểu 10 ký tự.')).toBeInTheDocument();
    expect(appealsApi.submitAppeal).not.toHaveBeenCalled();
  });

  it('shows a Vietnamese message when the appeal window is closed', async () => {
    vi.mocked(appealsApi.fetchMyAppeals).mockResolvedValue(pageOf([]));
    vi.mocked(appealsApi.submitAppeal).mockRejectedValue(
      new ApiErrorException(409, {
        code: 'APPEAL_WINDOW_CLOSED',
        message: 'closed',
        details: { round: 1, deadlineAt: '2026-11-26T16:59:59Z' },
      })
    );

    renderModal();

    fireEvent.change(await screen.findByLabelText(/Lý do khiếu nại/), { target: { value: VALID_REASON } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi khiếu nại' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Đã quá hạn gửi khiếu nại vòng 1');
  });

  it('shows the timeline and no form while round 1 is pending', async () => {
    vi.mocked(appealsApi.fetchMyAppeals).mockResolvedValue(pageOf([round1]));

    renderModal({ ...item, appealStatus: 'PENDING', appealRound: 1 });

    expect(await screen.findByTestId('appeal-r1-submitted')).toHaveTextContent('Đã gửi khiếu nại vòng 1');
    expect(screen.getByTestId('appeal-r1-decision')).toHaveTextContent('Đang chờ xử lý');
    expect(screen.queryByRole('button', { name: 'Gửi khiếu nại' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Gửi phúc khảo' })).not.toBeInTheDocument();
  });

  it('counts down the escalation window from server data and escalates round 1', async () => {
    const escalateDeadlineAt = new Date(Date.now() + (24 + 2) * 3600 * 1000 + 30 * 1000).toISOString();
    const rejected: AppealDto = {
      ...round1,
      status: 'REJECTED',
      decidedAt: '2026-11-23T03:00:00Z',
      decidedRole: 'CVHT',
      decisionNote: 'Ảnh không rõ mặt',
      canEscalate: true,
      escalateDeadlineAt,
    };
    vi.mocked(appealsApi.fetchMyAppeals).mockResolvedValue(pageOf([rejected]));
    vi.mocked(appealsApi.escalateAppeal).mockResolvedValue({ ...rejected, id: 'ap-2', round: 2, status: 'PENDING' });

    renderModal({ ...item, appealStatus: 'REJECTED', appealRound: 1 });

    expect(await screen.findByTestId('appeal-r1-decision')).toHaveTextContent('Bị bác');
    expect(screen.getByTestId('appeal-r1-decision')).toHaveTextContent('Ghi chú: Ảnh không rõ mặt');
    expect(screen.getByTestId('appeal-escalate-countdown')).toHaveTextContent(/Hạn phúc khảo: còn 1 ngày 02:00:\d\d/);

    fireEvent.change(screen.getByLabelText(/Lý do phúc khảo vòng 2/), { target: { value: VALID_REASON } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi phúc khảo' }));

    await waitFor(() => expect(appealsApi.escalateAppeal).toHaveBeenCalledWith('ap-1', { reason: VALID_REASON }));
    expect(await screen.findByText('Đã gửi phúc khảo vòng 2 lên Ban tổ chức.')).toBeInTheDocument();
  });

  it('does not offer escalation when the server says canEscalate = false (e.g. NO_SHOW_WAIVER)', async () => {
    const waiver: AppealDto = {
      ...round1,
      category: 'NO_SHOW_WAIVER',
      assignedRole: 'EVENT_OWNER',
      status: 'REJECTED',
      decidedRole: 'EVENT_OWNER',
      decidedAt: '2026-11-23T03:00:00Z',
      canEscalate: false,
    };
    vi.mocked(appealsApi.fetchMyAppeals).mockResolvedValue(pageOf([waiver]));

    renderModal({ ...item, registrationStatus: 'NO_SHOW', appealStatus: 'REJECTED', appealRound: 1 });

    expect(await screen.findByTestId('appeal-r1-decision')).toHaveTextContent('Bị bác');
    expect(screen.queryByTestId('appeal-escalate-countdown')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Gửi phúc khảo' })).not.toBeInTheDocument();
  });

  it('shows both rounds after escalation', async () => {
    const r1: AppealDto = { ...round1, status: 'REJECTED', decidedRole: 'CVHT', decidedAt: '2026-11-23T03:00:00Z' };
    const r2: AppealDto = {
      ...round1,
      id: 'ap-2',
      round: 2,
      parentAppealId: 'ap-1',
      assignedRole: 'EVENT_OWNER',
      status: 'ACCEPTED',
      decidedRole: 'EVENT_OWNER',
      decidedAt: '2026-11-24T03:00:00Z',
      createdAt: '2026-11-23T05:00:00Z',
    };
    vi.mocked(appealsApi.fetchMyAppeals).mockResolvedValue(pageOf([r2, r1]));

    renderModal({ ...item, appealStatus: 'ACCEPTED', appealRound: 2 });

    expect(await screen.findByTestId('appeal-r2-submitted')).toHaveTextContent('Đã gửi phúc khảo vòng 2');
    expect(screen.getByTestId('appeal-r2-decision')).toHaveTextContent('Được chấp nhận');
    expect(screen.queryByTestId('appeal-escalate-window')).not.toBeInTheDocument();
  });
});
