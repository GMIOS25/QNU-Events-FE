import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuditLogPage } from '../features/audit/AuditLogPage';
import * as auditApi from '../api/audit';

vi.mock('../api/audit', () => ({
  searchAuditLogs: vi.fn(),
  fetchAuditActions: vi.fn(),
}));

const DEEP_LINK = '/admin/audit-logs?targetType=USER&targetId=u-9';
const TARGET_TYPE = 'USER';
const TARGET_ID = 'u-9';
const FIRST_PAGE = 0;
const PAGE_SIZE = 20;

function renderPage(): void {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <AuditLogPage />
    </QueryClientProvider>
  );
}

describe('AuditLogPage: liên kết sâu từ màn Tài khoản & quyền [QE-35]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState({}, '', '/');
    vi.mocked(auditApi.fetchAuditActions).mockResolvedValue([]);
    vi.mocked(auditApi.searchAuditLogs).mockResolvedValue({
      content: [],
      totalElements: 0,
      totalPages: 0,
      size: PAGE_SIZE,
      number: FIRST_PAGE,
    });
  });

  it('applies the target carried by the link on the first search', async () => {
    window.history.replaceState({}, '', DEEP_LINK);

    renderPage();

    await waitFor(() =>
      expect(auditApi.searchAuditLogs).toHaveBeenCalledWith({
        targetType: TARGET_TYPE,
        targetId: TARGET_ID,
        page: FIRST_PAGE,
        size: PAGE_SIZE,
      })
    );
    expect(screen.getByLabelText('Loại đối tượng')).toHaveValue(TARGET_TYPE);
    expect(screen.getByLabelText('ID đối tượng')).toHaveValue(TARGET_ID);
  });

  it('searches without a target filter when the link carries none', async () => {
    renderPage();

    await waitFor(() =>
      expect(auditApi.searchAuditLogs).toHaveBeenCalledWith({ page: FIRST_PAGE, size: PAGE_SIZE })
    );
    expect(screen.getByLabelText('Loại đối tượng')).toHaveValue('');
  });
});
