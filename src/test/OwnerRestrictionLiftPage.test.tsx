import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { OwnerRestrictionLiftPage } from '../features/restrictions/OwnerRestrictionLiftPage';
import * as restrictionsApi from '../api/restrictions';
import { ApiErrorException } from '../api/client';
import type { StudentRestrictionDto } from '../features/restrictions/types';

vi.mock('../api/restrictions', () => ({
  liftRestriction: vi.fn(),
}));

const VALID_ID = '11111111-2222-3333-4444-555555555555';
const VALID_ID_2 = '22222222-2222-3333-4444-555555555555';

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

describe('OwnerRestrictionLiftPage [QE-14]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(restrictionsApi.liftRestriction).mockReset();
  });

  it('validates restriction UUID and trimmed reason before opening confirmation dialog', async () => {
    renderLiftPage();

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

  it('confirms lift via ConfirmDialog, displays LIFTED summary card, clears inputs, and tracks session history', async () => {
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
