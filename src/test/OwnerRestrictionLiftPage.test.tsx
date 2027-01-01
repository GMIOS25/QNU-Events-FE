import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { OwnerRestrictionLiftPage } from '../features/restrictions/OwnerRestrictionLiftPage';
import * as restrictionsApi from '../api/restrictions';
import { ApiErrorException } from '../api/client';
import type { Page } from '../features/events/types';
import type {
  OwnerRestrictionItem,
  StudentRestrictionDto,
} from '../features/restrictions/types';

vi.mock('../api/restrictions', () => ({
  fetchOwnerRestrictions: vi.fn(),
  liftRestriction: vi.fn(),
}));

const VALID_ID = '11111111-2222-3333-4444-555555555555';
const VALID_ID_2 = '22222222-2222-3333-4444-555555555555';

function makeOwnerItem(
  overrides: Partial<OwnerRestrictionItem> = {}
): OwnerRestrictionItem {
  return {
    id: VALID_ID,
    studentId: 'std-1',
    studentCode: '4901040001',
    studentFullName: 'Nguyễn Minh Quân',
    className: 'K49CNTT1',
    sourceEventId: 'evt-source-1',
    sourceEventTitle: 'Hội thảo Trí tuệ Nhân tạo',
    bannedUntil: '2026-12-23T12:00:00Z',
    status: 'ACTIVE',
    pausedByAppealId: null,
    liftedBy: null,
    liftedReason: null,
    liftedAt: null,
    createdAt: '2026-12-16T10:00:00Z',
    ...overrides,
  };
}

function makeOwnerPage(
  content: OwnerRestrictionItem[],
  overrides: Partial<Page<OwnerRestrictionItem>> = {}
): Page<OwnerRestrictionItem> {
  return {
    content,
    totalElements: content.length,
    totalPages: content.length > 0 ? 1 : 0,
    size: 20,
    number: 0,
    ...overrides,
  };
}

function makeDto(overrides: Partial<StudentRestrictionDto> = {}): StudentRestrictionDto {
  return {
    id: VALID_ID,
    studentId: 'std-1',
    sourceEventId: 'evt-source-1',
    sourceEventTitle: 'Hội thảo Trí tuệ Nhân tạo',
    bannedUntil: '2026-12-23T12:00:00Z',
    status: 'LIFTED',
    pausedByAppealId: null,
    liftedBy: 'owner-1',
    liftedReason: 'Sinh viên có lý do chính đáng.',
    liftedAt: '2026-12-16T12:30:00Z',
    createdAt: '2026-12-16T10:00:00Z',
    ...overrides,
  };
}

function renderLiftPage(initialEntry = '/owner/restrictions') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/owner/restrictions" element={<OwnerRestrictionLiftPage />} />
          <Route path="/owner/appeals" element={<div>Trang phúc khảo</div>} />
          <Route path="/events/:id" element={<div>Trang sự kiện</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('OwnerRestrictionLiftPage [QE-14 / QE-226]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(restrictionsApi.fetchOwnerRestrictions).mockReset();
    vi.mocked(restrictionsApi.fetchOwnerRestrictions).mockResolvedValue(makeOwnerPage([]));
    vi.mocked(restrictionsApi.liftRestriction).mockReset();
  });

  it('loads owner restrictions with default ACTIVE_OR_PAUSED, supports filters/search and 1-click lift selection [QE-226]', async () => {
    const activeItem = makeOwnerItem();
    const liftedItem = makeOwnerItem({
      id: VALID_ID_2,
      studentId: 'std-2',
      studentCode: '4901040002',
      studentFullName: 'Trần Thu Hà',
      sourceEventId: 'evt-source-2',
      sourceEventTitle: 'Workshop Bảo mật',
      status: 'LIFTED',
      liftedReason: 'Đã bổ sung minh chứng',
      liftedAt: '2026-12-17T08:00:00Z',
    });

    vi.mocked(restrictionsApi.fetchOwnerRestrictions).mockImplementation(async (params) => {
      if (params?.status === 'LIFTED') {
        return makeOwnerPage([liftedItem]);
      }
      if (params?.status === 'ALL') {
        return makeOwnerPage([activeItem, liftedItem]);
      }
      return makeOwnerPage([activeItem]);
    });
    vi.mocked(restrictionsApi.liftRestriction).mockResolvedValueOnce(makeDto());

    renderLiftPage();

    await waitFor(() =>
      expect(restrictionsApi.fetchOwnerRestrictions).toHaveBeenCalledWith({
        status: 'ACTIVE_OR_PAUSED',
        q: undefined,
        page: 0,
        size: 20,
      })
    );

    expect(await screen.findByText('Nguyễn Minh Quân')).toBeInTheDocument();
    expect(screen.getByText(/4901040001/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Hội thảo Trí tuệ Nhân tạo' })).toHaveAttribute(
      'href',
      '/events/evt-source-1'
    );

    // Manual UUID input is collapsed by default
    const manualToggle = screen.getByRole('button', { name: /Nhập mã chế tài thủ công/i });
    expect(manualToggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByLabelText(/Mã chế tài/)).not.toBeInTheDocument();

    // Filter by status ALL shows both ACTIVE (liftable) and LIFTED (non-liftable)
    fireEvent.click(screen.getByRole('tab', { name: 'Tất cả' }));
    await waitFor(() =>
      expect(restrictionsApi.fetchOwnerRestrictions).toHaveBeenLastCalledWith({
        status: 'ALL',
        q: undefined,
        page: 0,
        size: 20,
      })
    );
    expect(await screen.findByText('Trần Thu Hà')).toBeInTheDocument();

    // Search by keyword sends debounced q and resets to page 0
    fireEvent.change(screen.getByRole('searchbox', { name: /Tìm theo MSSV, họ tên hoặc sự kiện/i }), {
      target: { value: '4901040001' },
    });
    await waitFor(() =>
      expect(restrictionsApi.fetchOwnerRestrictions).toHaveBeenLastCalledWith({
        status: 'ALL',
        q: '4901040001',
        page: 0,
        size: 20,
      })
    );

    // 1-click "Gỡ chế tài" selects row into the lift form without typing UUID
    const studentRow = screen.getByText('Nguyễn Minh Quân').closest('tr')!;
    fireEvent.click(within(studentRow).getByRole('button', { name: 'Gỡ chế tài' }));

    const form = await screen.findByRole('form', { name: 'Biểu mẫu gỡ chế tài' });
    expect(within(form).getByText('Nguyễn Minh Quân')).toBeInTheDocument();
    expect(within(form).getByText(VALID_ID)).toBeInTheDocument();

    fireEvent.change(within(form).getByLabelText(/Lý do gỡ chế tài/), {
      target: { value: 'Sinh viên có lý do chính đáng.' },
    });
    fireEvent.click(within(form).getByRole('button', { name: 'Gỡ chế tài' }));

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Nguyễn Minh Quân');
    expect(dialog).toHaveTextContent(VALID_ID);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xác nhận gỡ' }));

    await waitFor(() =>
      expect(restrictionsApi.liftRestriction).toHaveBeenCalledWith(VALID_ID, {
        reason: 'Sinh viên có lý do chính đáng.',
      })
    );
    expect(await screen.findByTestId('lift-success-card')).toHaveTextContent('Đã gỡ chế tài');
  });

  it('validates restriction UUID and trimmed reason via collapsed manual toggle before opening confirmation dialog', async () => {
    renderLiftPage();

    const manualToggle = screen.getByRole('button', { name: /Nhập mã chế tài thủ công/i });
    expect(manualToggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(manualToggle);
    expect(manualToggle).toHaveAttribute('aria-expanded', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Gỡ chế tài' }));
    expect(await screen.findByText('Vui lòng nhập mã chế tài cần gỡ.')).toBeInTheDocument();
    expect(screen.getByText('Lý do gỡ hạn chế phải từ 1 đến 500 ký tự.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(restrictionsApi.liftRestriction).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/Mã chế tài/), { target: { value: 'invalid-uuid' } });
    fireEvent.change(screen.getByLabelText(/Lý do gỡ chế tài/), { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gỡ chế tài' }));

    expect(await screen.findByText('Mã chế tài phải đúng định dạng UUID hợp lệ.')).toBeInTheDocument();
    expect(screen.getByText('Lý do gỡ hạn chế phải từ 1 đến 500 ký tự.')).toBeInTheDocument();
    expect(restrictionsApi.liftRestriction).not.toHaveBeenCalled();
  });

  it('preserves ?id= deep-link, confirms lift via ConfirmDialog, displays LIFTED summary card, clears inputs, and tracks session history', async () => {
    vi.mocked(restrictionsApi.liftRestriction)
      .mockResolvedValueOnce(makeDto())
      .mockResolvedValueOnce(
        makeDto({
          id: VALID_ID_2,
          sourceEventId: 'evt-source-2',
          sourceEventTitle: 'Workshop Bảo mật',
          liftedReason: 'Điểm danh bổ sung đã xác nhận.',
        })
      );

    renderLiftPage(`/owner/restrictions?id=${VALID_ID}`);

    const idInput = screen.getByLabelText(/Mã chế tài/) as HTMLInputElement;
    expect(idInput.value).toBe(VALID_ID);

    const reasonInput = screen.getByLabelText(/Lý do gỡ chế tài/) as HTMLTextAreaElement;
    fireEvent.change(reasonInput, { target: { value: '  Sinh viên có lý do chính đáng.  ' } });
    expect(screen.getByText('30/500')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Gỡ chế tài' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Xác nhận gỡ chế tài no-show');
    expect(dialog).toHaveTextContent(VALID_ID);

    // Dismissing dialog must not call API
    fireEvent.click(screen.getByRole('button', { name: 'Hủy' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(restrictionsApi.liftRestriction).not.toHaveBeenCalled();

    // Re-open and confirm
    fireEvent.click(screen.getByRole('button', { name: 'Gỡ chế tài' }));
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận gỡ' }));

    await waitFor(() =>
      expect(restrictionsApi.liftRestriction).toHaveBeenCalledWith(VALID_ID, {
        reason: 'Sinh viên có lý do chính đáng.',
      })
    );

    const card = await screen.findByTestId('lift-success-card');
    expect(card).toHaveTextContent('Đã gỡ chế tài');
    expect(card).toHaveTextContent(VALID_ID);
    expect(card).toHaveTextContent('Sinh viên có lý do chính đáng.');
    expect(screen.getByRole('link', { name: /Hội thảo Trí tuệ Nhân tạo/i })).toHaveAttribute(
      'href',
      '/events/evt-source-1'
    );
    expect(idInput.value).toBe('');
    expect(reasonInput.value).toBe('');

    // Lift a second restriction to verify session history tracking
    fireEvent.change(idInput, { target: { value: VALID_ID_2 } });
    fireEvent.change(reasonInput, { target: { value: 'Điểm danh bổ sung đã xác nhận.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gỡ chế tài' }));
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận gỡ' }));

    await waitFor(() =>
      expect(screen.getByTestId('lift-success-card')).toHaveTextContent('Workshop Bảo mật')
    );
    expect(screen.getByRole('region', { name: 'Lịch sử gỡ trong phiên này' })).toHaveTextContent(
      VALID_ID
    );
  });

  it.each([
    {
      label: '403 FORBIDDEN',
      err: new ApiErrorException(403, { code: 'FORBIDDEN', message: 'Forbidden' }),
      expected: 'Bạn không có quyền gỡ chế tài này.',
    },
    {
      label: '404 NOT_FOUND',
      err: new ApiErrorException(404, { code: 'NOT_FOUND', message: 'Not found' }),
      expected: 'Không tìm thấy mã chế tài này trong hệ thống.',
    },
    {
      label: '409 VERSION_CONFLICT LIFTED',
      err: new ApiErrorException(409, {
        code: 'VERSION_CONFLICT',
        message: 'Already lifted',
        details: { status: 'LIFTED' },
      }),
      expected: 'Chế tài này đã được gỡ trước đó.',
    },
    {
      label: '409 VERSION_CONFLICT EXPIRED',
      err: new ApiErrorException(409, {
        code: 'VERSION_CONFLICT',
        message: 'Expired',
        details: { status: 'EXPIRED' },
      }),
      expected: 'Chế tài này đã hết hạn nên không thể gỡ.',
    },
    {
      label: 'network failure',
      err: new TypeError('Failed to fetch'),
      expected: 'Không thể kết nối máy chủ để gỡ chế tài.',
    },
  ])('closes dialog, preserves inputs, and shows ErrorBanner on $label', async ({ err, expected }) => {
    vi.mocked(restrictionsApi.liftRestriction).mockRejectedValueOnce(err);

    renderLiftPage();
    fireEvent.click(screen.getByRole('button', { name: /Nhập mã chế tài thủ công/i }));
    const idInput = screen.getByLabelText(/Mã chế tài/) as HTMLInputElement;
    const reasonInput = screen.getByLabelText(/Lý do gỡ chế tài/) as HTMLTextAreaElement;

    fireEvent.change(idInput, { target: { value: VALID_ID } });
    fireEvent.change(reasonInput, { target: { value: 'Kiểm tra lỗi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gỡ chế tài' }));
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận gỡ' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByRole('alert')).toHaveTextContent(expected);
    expect(idInput.value).toBe(VALID_ID);
    expect(reasonInput.value).toBe('Kiểm tra lỗi');
  });

  it('shows inline field error on 400 VALIDATION_FAILED with details.fields.reason', async () => {
    vi.mocked(restrictionsApi.liftRestriction).mockRejectedValueOnce(
      new ApiErrorException(400, {
        code: 'VALIDATION_FAILED',
        message: 'Invalid reason',
        details: { fields: { reason: 'Lý do gỡ hạn chế phải từ 1 đến 500 ký tự.' } },
      })
    );

    renderLiftPage();
    fireEvent.click(screen.getByRole('button', { name: /Nhập mã chế tài thủ công/i }));
    fireEvent.change(screen.getByLabelText(/Mã chế tài/), { target: { value: VALID_ID } });
    fireEvent.change(screen.getByLabelText(/Lý do gỡ chế tài/), { target: { value: 'Hợp lệ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gỡ chế tài' }));
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận gỡ' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(
      await screen.findByText('Lý do gỡ hạn chế phải từ 1 đến 500 ký tự.')
    ).toBeInTheDocument();
  });
});
