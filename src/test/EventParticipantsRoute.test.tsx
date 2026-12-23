import { render, screen } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { router } from '../app/router';
import { AuthProvider, RequireRole } from '../features/auth/AuthContext';
import type { ReactElement } from 'react';
import type { RouteObject } from 'react-router-dom';
import type { UserInfo, UserRole } from '../features/auth/types';

// Chỉ thay trang theo dõi bằng văn bản nhận diện; route, lớp chặn và trang 403 dùng đúng như ứng dụng.
const participantsPage = vi.hoisted(() => ({
  component: null as null | (() => ReactElement),
}));

vi.mock('../features/events/EventParticipantsPage', () => {
  const ParticipantsPage = (): ReactElement => <div>Nội dung trang theo dõi người tham gia</div>;
  participantsPage.component = ParticipantsPage;
  return { EventParticipantsPage: ParticipantsPage };
});

interface RouteNode {
  readonly path?: string;
  readonly element?: ReactElement<{ roles?: UserRole[]; children?: ReactElement }>;
}

interface RoleCase {
  readonly label: string;
  readonly roles: readonly UserRole[];
}

const USER_KEY = 'qnu_events_user_info';
const NOTIFICATIONS_PATH = '/api/v1/me/notifications';
const JSON_CONTENT_TYPE = 'application/json';
const HTTP_OK = 200;
const PARTICIPANTS_ROUTE_PATH = '/events/:id/participants';
const PARTICIPANTS_PAGE_PATH = '/events/evt-1/participants';
const PAGE_TEXT = 'Nội dung trang theo dõi người tham gia';
const UNAUTHORIZED_HEADING = 'Không có quyền truy cập';
const OWNER_ROLES: readonly UserRole[] = ['EVENT_OWNER'];

const OPENED: readonly RoleCase[] = [
  { label: 'an event owner', roles: ['EVENT_OWNER'] },
  { label: 'an event owner who is also a student', roles: ['EVENT_OWNER', 'STUDENT'] },
];

const BLOCKED: readonly RoleCase[] = [
  { label: 'a student', roles: ['STUDENT'] },
  { label: 'an advisor', roles: ['CVHT'] },
  { label: 'a system admin', roles: ['SYSTEM_ADMIN'] },
];

function signInAs(roles: readonly UserRole[]): void {
  const user: UserInfo = {
    id: 'u-1',
    loginId: 'nguoi_thu',
    fullName: 'Người Thử',
    roles: [...roles],
    mustChangePassword: false,
  };
  sessionStorage.setItem(USER_KEY, JSON.stringify(user));
}

// Ứng dụng chỉ gọi thông báo khi mở thanh định hướng; mọi API khác trả danh sách rỗng.
const fakeFetch = (input: RequestInfo | URL): Promise<Response> => {
  const path = new URL(String(input), window.location.origin).pathname;
  const body = path === NOTIFICATIONS_PATH ? { content: [], unreadCount: 0 } : [];
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status: HTTP_OK,
      headers: { 'content-type': JSON_CONTENT_TYPE },
    })
  );
};

// Dùng đúng bảng route của ứng dụng trong một router bộ nhớ để mỗi lần kiểm tra bắt đầu từ địa chỉ cho trước.
function renderApp(initialEntry: string): void {
  const appRouter = createMemoryRouter(router.routes as unknown as RouteObject[], {
    initialEntries: [initialEntry],
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AuthProvider>
        <RouterProvider router={appRouter} />
      </AuthProvider>
    </QueryClientProvider>
  );
}

function routeAt(path: string): RouteNode | undefined {
  return (router.routes as unknown as readonly RouteNode[]).find((route) => route.path === path);
}

describe('participants page route [QE-218]', () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.stubGlobal('fetch', fakeFetch);
  });

  afterEach(() => {
    sessionStorage.clear();
    vi.unstubAllGlobals();
  });

  it('keeps the participants page behind the event owner guard', () => {
    const route = routeAt(PARTICIPANTS_ROUTE_PATH);

    expect(route?.element?.type).toBe(RequireRole);
    expect(route?.element?.props.roles).toEqual(OWNER_ROLES);
    expect(route?.element?.props.children?.type).toBe(participantsPage.component);
  });

  // Trang chiếm cả cửa sổ như màn mã QR nên nằm ngoài khung ứng dụng, tức là không có thanh điều hướng.
  it.each(OPENED)('opens the page for $label outside the app shell', async ({ roles }) => {
    signInAs(roles);
    renderApp(PARTICIPANTS_PAGE_PATH);

    expect(await screen.findByText(PAGE_TEXT)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: UNAUTHORIZED_HEADING })).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });

  it.each(BLOCKED)('sends $label to the unauthorized page', async ({ roles }) => {
    signInAs(roles);
    renderApp(PARTICIPANTS_PAGE_PATH);

    expect(await screen.findByRole('heading', { name: UNAUTHORIZED_HEADING })).toBeInTheDocument();
    expect(screen.queryByText(PAGE_TEXT)).not.toBeInTheDocument();
  });
});
