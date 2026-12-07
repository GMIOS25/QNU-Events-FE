import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { EventsPage } from '../features/events/EventsPage';
import { perspectiveStorageKey } from '../features/events/perspective';
import * as eventsApi from '../api/events';
import type { EventSummary, Page } from '../features/events/types';

const session = vi.hoisted(() => ({ roles: ['EVENT_OWNER', 'STUDENT'] as string[] }));

vi.mock('../api/events', () => ({
  fetchEvents: vi.fn(),
}));

vi.mock('../features/auth/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'user-1', roles: session.roles, classId: 'cls-1' },
    hasRole: (role: string) => session.roles.includes(role),
  }),
}));

const event: EventSummary = {
  id: 'evt-1',
  title: 'Hội thảo Trí tuệ Nhân tạo',
  location: 'Hội trường B',
  startAt: '2026-11-25T09:00:00Z',
  endAt: '2026-11-25T11:00:00Z',
  quotaTotal: 100,
  registeredCount: 40,
  remainingQuota: 60,
  registrationOpen: true,
  attendanceOpen: false,
  status: 'PUBLISHED',
  activityType: 'Hội thảo học thuật',
  activityPoints: 10,
};

const emptyPage: Page<EventSummary> = {
  content: [],
  totalElements: 0,
  totalPages: 0,
  size: 12,
  number: 0,
};

const pagedEvents: Page<EventSummary> = {
  content: [event],
  totalElements: 25,
  totalPages: 3,
  size: 12,
  number: 0,
};

function renderEventsPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <EventsPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

const ownerHeading = () => screen.getByRole('heading', { name: 'Quản lý sự kiện đơn vị' });
const studentHeading = () => screen.getByRole('heading', { name: 'Khám phá sự kiện' });
const lastRequest = () => vi.mocked(eventsApi.fetchEvents).mock.calls.at(-1)?.[0];

describe('EventsPage perspective switch [QE-102]', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    sessionStorage.clear();
    session.roles = ['EVENT_OWNER', 'STUDENT'];
    vi.mocked(eventsApi.fetchEvents).mockResolvedValue(emptyPage);
  });

  it('offers the switch to an account that has both roles and starts in the owner view', async () => {
    renderEventsPage();

    expect(await screen.findByRole('group', { name: 'Góc nhìn' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Chủ sự kiện' })).toHaveAttribute('aria-pressed', 'true');
    expect(ownerHeading()).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Tạo sự kiện mới/ })).toBeInTheDocument();
    expect(lastRequest()).toMatchObject({ as: 'OWNER' });
  });

  it('shows what a student sees in the student view and the owner list again when switching back', async () => {
    renderEventsPage();
    await screen.findByRole('group', { name: 'Góc nhìn' });

    fireEvent.click(screen.getByRole('button', { name: 'Sinh viên' }));

    expect(await screen.findByText(/Chưa có sự kiện dành cho lớp bạn/)).toBeInTheDocument();
    expect(studentHeading()).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Tạo sự kiện mới/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sinh viên' })).toHaveAttribute('aria-pressed', 'true');
    expect(lastRequest()).toMatchObject({ as: 'STUDENT' });

    vi.mocked(eventsApi.fetchEvents).mockResolvedValue(pagedEvents);
    fireEvent.click(screen.getByRole('button', { name: 'Chủ sự kiện' }));

    expect(await screen.findByText('Hội thảo Trí tuệ Nhân tạo')).toBeInTheDocument();
    expect(ownerHeading()).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Tạo sự kiện mới/ })).toBeInTheDocument();
    expect(lastRequest()).toMatchObject({ as: 'OWNER' });
  });

  it('starts the other view again from the first page', async () => {
    vi.mocked(eventsApi.fetchEvents).mockResolvedValue(pagedEvents);
    renderEventsPage();
    await screen.findByText('Hội thảo Trí tuệ Nhân tạo');

    fireEvent.click(screen.getByRole('button', { name: /Sau/ }));
    expect(lastRequest()).toMatchObject({ page: 1, as: 'OWNER' });

    fireEvent.click(screen.getByRole('button', { name: 'Sinh viên' }));

    await screen.findByText('Hội thảo Trí tuệ Nhân tạo');
    expect(lastRequest()).toMatchObject({ page: 0, as: 'STUDENT' });
  });

  it('remembers the student view when the list is reopened in the same tab', async () => {
    const first = renderEventsPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Sinh viên' }));
    await screen.findByText(/Chưa có sự kiện dành cho lớp bạn/);
    first.unmount();

    renderEventsPage();

    expect(await screen.findByText(/Chưa có sự kiện dành cho lớp bạn/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sinh viên' })).toHaveAttribute('aria-pressed', 'true');
    expect(lastRequest()).toMatchObject({ as: 'STUDENT' });
  });

  it('gives an account with a single role no switch and leaves its requests as before', async () => {
    // Lựa chọn còn sót lại từ lúc tài khoản còn hai vai trò không được dùng.
    sessionStorage.setItem(perspectiveStorageKey('user-1'), 'STUDENT');

    session.roles = ['EVENT_OWNER'];
    const owner = renderEventsPage();
    expect(await screen.findByText('Chưa có sự kiện nào')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Góc nhìn' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Tạo sự kiện mới/ })).toBeInTheDocument();
    expect(lastRequest()).toMatchObject({ as: undefined });
    owner.unmount();

    session.roles = ['STUDENT'];
    renderEventsPage();
    expect(await screen.findByText(/Chưa có sự kiện dành cho lớp bạn/)).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Góc nhìn' })).not.toBeInTheDocument();
    expect(lastRequest()).toMatchObject({ as: undefined });
  });
});
