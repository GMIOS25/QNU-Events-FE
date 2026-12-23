import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuditLogPage, buildAuditFilter } from '../features/audit/AuditLogPage';
import * as auditApi from '../api/audit';
import { ApiErrorException } from '../api/client';
import { vnLocalInputToUtcIso } from '../lib/time';
import type { AuditLogDto } from '../features/audit/types';
import type { Page } from '../features/events/types';

vi.mock('../api/audit', () => ({
  searchAuditLogs: vi.fn(),
  fetchAuditActions: vi.fn(),
}));

const log: AuditLogDto = {
  id: 'log-1',
  occurredAt: '2026-12-01T02:00:00Z',
  actorId: 'u-1',
  actorLoginId: 'cvht01',
  actorFullName: 'Cố Vấn Học Tập 1',
  actorRole: 'CVHT',
  action: 'APPEAL_DECIDED',
  targetType: 'APPEAL',
  targetId: 'ap-1',
  outcome: 'SUCCESS',
  reasonCode: null,
  details: { before: { status: 'PENDING' }, after: { status: 'ACCEPTED' }, token: '[REDACTED]' },
  requestId: 'req-123',
};

const systemLog: AuditLogDto = {
  ...log,
  id: 'log-2',
  actorId: null,
  actorLoginId: null,
  actorFullName: null,
  actorRole: 'SYSTEM',
  action: 'NOSHOW_PROCESSED',
  outcome: 'REJECTED',
  reasonCode: 'NOT_ELIGIBLE',
};

const pageOf = (items: AuditLogDto[], totalPages = 1): Page<AuditLogDto> => ({
  content: items,
  totalElements: items.length,
  totalPages,
  size: 20,
  number: 0,
});

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <AuditLogPage />
    </QueryClientProvider>
  );
}

const lastQuery = () => vi.mocked(auditApi.searchAuditLogs).mock.calls.at(-1)?.[0];

describe('AuditLogPage [QE-208]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(auditApi.fetchAuditActions).mockResolvedValue(['APPEAL_DECIDED', 'EVENT_UPDATE']);
    vi.mocked(auditApi.searchAuditLogs).mockResolvedValue(pageOf([log, systemLog]));
  });

  it('loads the newest logs once and fills the action filter from /actions', async () => {
    renderPage();

    expect(await screen.findByText('Cố Vấn Học Tập 1')).toBeInTheDocument();
    expect(within(screen.getByRole('table')).getByText('Hệ thống')).toBeInTheDocument();
    expect(auditApi.searchAuditLogs).toHaveBeenCalledTimes(1);
    expect(lastQuery()).toEqual({ page: 0, size: 20 });
    expect(await screen.findByRole('option', { name: 'EVENT_UPDATE' })).toBeInTheDocument();
  });

  it('does not query while typing; applies filters (VN time → UTC) only on "Tìm"', async () => {
    renderPage();
    await screen.findByText('Cố Vấn Học Tập 1');

    fireEvent.change(screen.getByLabelText('Tên đăng nhập người thực hiện'), { target: { value: ' cvht01 ' } });
    fireEvent.change(screen.getByLabelText('Vai trò'), { target: { value: 'CVHT' } });
    fireEvent.change(screen.getByLabelText('Kết quả'), { target: { value: 'DENIED' } });
    fireEvent.change(screen.getByLabelText('Từ (giờ Việt Nam)'), { target: { value: '2026-12-01T08:00' } });
    fireEvent.change(screen.getByLabelText(/Đến \(giờ Việt Nam/), { target: { value: '2026-12-02T00:00' } });
    expect(auditApi.searchAuditLogs).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Tìm' }));

    await waitFor(() => expect(auditApi.searchAuditLogs).toHaveBeenCalledTimes(2));
    expect(lastQuery()).toMatchObject({
      actorLoginId: 'cvht01',
      actorRole: 'CVHT',
      outcome: 'DENIED',
      from: '2026-12-01T01:00:00.000Z',
      to: '2026-12-01T17:00:00.000Z',
      page: 0,
      size: 20,
    });
  });

  it('rejects from >= to without calling the API', async () => {
    renderPage();
    await screen.findByText('Cố Vấn Học Tập 1');

    fireEvent.change(screen.getByLabelText('Từ (giờ Việt Nam)'), { target: { value: '2026-12-02T00:00' } });
    fireEvent.change(screen.getByLabelText(/Đến \(giờ Việt Nam/), { target: { value: '2026-12-02T00:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tìm' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Thời gian "Từ" phải trước thời gian "Đến".');
    expect(auditApi.searchAuditLogs).toHaveBeenCalledTimes(1);
  });

  it('keeps applied filters when paging and resets to page 0 when changing page size', async () => {
    vi.mocked(auditApi.searchAuditLogs).mockResolvedValue(pageOf([log], 3));
    renderPage();
    await screen.findByText('Cố Vấn Học Tập 1');

    fireEvent.change(screen.getByLabelText('Loại đối tượng'), { target: { value: 'APPEAL' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tìm' }));
    await waitFor(() => expect(lastQuery()).toMatchObject({ targetType: 'APPEAL', page: 0 }));

    fireEvent.click(screen.getByRole('button', { name: 'Sau' }));
    await waitFor(() => expect(lastQuery()).toMatchObject({ targetType: 'APPEAL', page: 1, size: 20 }));

    fireEvent.change(screen.getByLabelText('Số dòng'), { target: { value: '50' } });
    await waitFor(() => expect(lastQuery()).toMatchObject({ targetType: 'APPEAL', page: 0, size: 50 }));
  });

  it('"Đặt lại" clears the filters and loads unfiltered logs', async () => {
    renderPage();
    await screen.findByText('Cố Vấn Học Tập 1');
    fireEvent.change(screen.getByLabelText('ID đối tượng'), { target: { value: 'ap-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tìm' }));
    await waitFor(() => expect(lastQuery()).toMatchObject({ targetId: 'ap-1' }));

    fireEvent.click(screen.getByRole('button', { name: 'Đặt lại' }));

    await waitFor(() => expect(lastQuery()).toEqual({ page: 0, size: 20 }));
    expect(screen.getByLabelText('ID đối tượng')).toHaveValue('');
  });

  it('shows details as JSON keeping [REDACTED], read-only, and closes with Escape', async () => {
    renderPage();
    await screen.findByText('Cố Vấn Học Tập 1');

    fireEvent.click(screen.getAllByRole('button', { name: 'Chi tiết' })[0]);
    const dialog = await screen.findByRole('dialog');
    const json = within(dialog).getByTestId('audit-details-json');
    expect(json).toHaveTextContent('"token": "[REDACTED]"');
    expect(json).toHaveTextContent('"status": "ACCEPTED"');
    expect(dialog).toHaveTextContent('req-123');
    expect(within(dialog).queryByRole('button', { name: /Sửa|Xóa|Lưu/ })).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('offers no create/edit/delete controls anywhere on the page', async () => {
    renderPage();
    await screen.findByText('Cố Vấn Học Tập 1');

    expect(screen.queryByRole('button', { name: /Sửa|Xóa|Thêm|Tạo|Lưu/ })).not.toBeInTheDocument();
  });
});

describe('AuditLogPage errors / negative authz at API level [QE-208]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(auditApi.fetchAuditActions).mockResolvedValue([]);
  });

  it('403 from the API shows a permission message without retry (and without auto-retrying)', async () => {
    vi.mocked(auditApi.searchAuditLogs).mockRejectedValue(
      new ApiErrorException(403, { code: 'FORBIDDEN', message: 'Forbidden' })
    );
    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent('Bạn không có quyền xem nhật ký kiểm toán.');
    expect(screen.queryByRole('button', { name: 'Thử lại' })).not.toBeInTheDocument();
    expect(auditApi.searchAuditLogs).toHaveBeenCalledTimes(1);
  });

  it('400 shows the first server field message', async () => {
    vi.mocked(auditApi.searchAuditLogs).mockRejectedValue(
      new ApiErrorException(400, {
        code: 'VALIDATION_FAILED',
        message: 'Dữ liệu không hợp lệ',
        details: { fields: { outcome: 'Kết quả không hợp lệ.' } },
      })
    );
    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent('Kết quả không hợp lệ.');
  });

  it('500 offers a manual retry', async () => {
    vi.mocked(auditApi.searchAuditLogs)
      .mockRejectedValueOnce(new ApiErrorException(500, { code: 'INTERNAL_ERROR', message: 'Lỗi máy chủ' }))
      .mockResolvedValue(pageOf([log]));
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByText('Cố Vấn Học Tập 1')).toBeInTheDocument();
  });
});

describe('audit filter helpers [QE-208]', () => {
  it('converts datetime-local as Vietnam time regardless of browser timezone', () => {
    expect(vnLocalInputToUtcIso('2026-12-01T00:00')).toBe('2026-11-30T17:00:00.000Z');
    expect(vnLocalInputToUtcIso('2026-12-01T07:30:15')).toBe('2026-12-01T00:30:15.000Z');
    expect(vnLocalInputToUtcIso('')).toBeNull();
    expect(vnLocalInputToUtcIso('01/12/2026')).toBeNull();
  });

  it('omits blank fields and validates the time range', () => {
    const empty = { action: '', actorLoginId: '  ', actorRole: '', targetType: '', targetId: '', outcome: '', requestId: '', from: '', to: '' };
    expect(buildAuditFilter(empty).filter).toEqual({
      action: undefined,
      actorLoginId: undefined,
      actorRole: undefined,
      targetType: undefined,
      targetId: undefined,
      outcome: undefined,
      requestId: undefined,
      from: undefined,
      to: undefined,
    });
    expect(buildAuditFilter({ ...empty, from: '2026-12-02T00:00', to: '2026-12-01T00:00' }).error).toMatch(/phải trước/);
  });
});
