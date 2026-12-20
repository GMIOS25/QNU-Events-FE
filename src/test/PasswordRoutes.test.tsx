import { fireEvent, render, screen } from '@testing-library/react';
import {
  MemoryRouter,
  Outlet,
  Route,
  RouterProvider,
  Routes,
  createMemoryRouter,
  useLocation,
} from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { router } from '../app/router';
import { AuthProvider, RequireRole } from '../features/auth/AuthContext';
import { ChangePasswordPage } from '../features/auth/ChangePasswordPage';
import { ForgotPasswordPage } from '../features/auth/ForgotPasswordPage';
import { SetPasswordPage } from '../features/auth/SetPasswordPage';
import { changePassword } from '../api/auth';
import { passwordChangeNotice } from '../features/auth/passwordForm';
import type { ReactElement } from 'react';
import type { UserInfo } from '../features/auth/types';

// `router` nhập cả RequireRole từ module này nên phải giữ các export có sẵn, chỉ thay `useAuth`.
vi.mock('../features/auth/AuthContext', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../features/auth/AuthContext')>();
  return { ...actual };
});

vi.mock('../api/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/auth')>();
  return { ...actual, changePassword: vi.fn() };
});

const USER_KEY = 'qnu_events_user_info';
const TOKEN_KEY = 'qnu_events_access_token';
const AUTH_ME_PATH = '/api/v1/auth/me';
const JSON_CONTENT_TYPE = 'application/json';
const HTTP_OK = 200;
const HTTP_NO_CONTENT = 204;
const EVENTS_PAGE = 'Trang sự kiện';
const CHANGE_PASSWORD_PAGE = 'Trang đổi mật khẩu';
const CURRENT_FIELD = 'Mật khẩu hiện tại';
const NEW_FIELD = 'Mật khẩu mới';
const CONFIRM_FIELD = 'Nhập lại mật khẩu mới';
const CHANGE_BUTTON = 'Đổi mật khẩu';
const NEW_PASSWORD = 'Mat-khau-moi-2026';
const CURRENT_PASSWORD = 'Mat-khau-cu-2026';
const CHANGE_NOTICE = 'Đổi mật khẩu thành công. Hãy đăng nhập bằng mật khẩu mới.';
const EMPTY_NOTICE = '';
const NO_RETURN_PAGE = 'none';

const userInfo: UserInfo = {
  id: 'u-1',
  loginId: 'sv001',
  fullName: 'Trần Sinh Viên 1',
  roles: ['STUDENT'],
  mustChangePassword: false,
};

interface RouteNode {
  path?: string;
  element?: ReactElement<{ roles?: string[]; children?: ReactElement }>;
}

function topLevelRoute(path: string): RouteNode | undefined {
  return (router.routes as unknown as RouteNode[]).find((route) => route.path === path);
}

// Dùng AuthProvider thật: người dùng lấy từ sessionStorage như khi đã đăng nhập và tải lại trang.
function rememberSignedInUser(mustChangePassword: boolean): void {
  sessionStorage.setItem(USER_KEY, JSON.stringify({ ...userInfo, mustChangePassword }));
}

// Cùng cấu trúc với router: một route bọc `<RequireRole>` quanh `<Outlet />` và các trang con bên trong.
function renderBehindGuard(initialEntry: string): void {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <AuthProvider>
          <Routes>
            <Route
              element={
                <RequireRole>
                  <Outlet />
                </RequireRole>
              }
            >
              <Route path="/events" element={<div>{EVENTS_PAGE}</div>} />
              <Route path="/change-password" element={<div>{CHANGE_PASSWORD_PAGE}</div>} />
            </Route>
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

// Trang đích sau khi đổi mật khẩu: hiện thông báo để lại cho trang đăng nhập và trang mà `from` chỉ tới.
function LoginNoticeProbe(): React.JSX.Element {
  const location = useLocation();
  const from = (location.state as { from?: { pathname?: string } } | null)?.from?.pathname ?? NO_RETURN_PAGE;
  return <div>{`Đăng nhập|${passwordChangeNotice() ?? EMPTY_NOTICE}|${from}`}</div>;
}

const loginPageWith = (notice: string | null, returnPage: string): string =>
  `Đăng nhập|${notice ?? EMPTY_NOTICE}|${returnPage}`;

// Server trả về người dùng của phiên và 204 cho mọi lệnh đổi mật khẩu.
const fakeFetch = (input: RequestInfo | URL): Promise<Response> => {
  const path = new URL(String(input), window.location.origin).pathname;
  if (path === AUTH_ME_PATH) {
    return Promise.resolve(
      new Response(JSON.stringify(userInfo), { status: HTTP_OK, headers: { 'content-type': JSON_CONTENT_TYPE } })
    );
  }
  return Promise.resolve(new Response(null, { status: HTTP_NO_CONTENT }));
};

// Cùng cấu trúc với router: trang đổi mật khẩu nằm ngoài Layout, bọc `<RequireRole>`, kế bên trang đăng nhập.
function appRouter(): ReturnType<typeof createMemoryRouter> {
  return createMemoryRouter(
    [
      {
        path: '/change-password',
        element: (
          <RequireRole>
            <ChangePasswordPage />
          </RequireRole>
        ),
      },
      { path: '/login', element: <LoginNoticeProbe /> },
    ],
    { initialEntries: ['/change-password'] }
  );
}

function renderApp(): void {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AuthProvider>
        <RouterProvider router={appRouter()} />
      </AuthProvider>
    </QueryClientProvider>
  );
}

describe('route và chặn trang cho mật khẩu [QE-73]', () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.mocked(changePassword).mockResolvedValue(undefined);
  });

  afterEach(() => {
    sessionStorage.clear();
    vi.unstubAllGlobals();
  });

  it('opens the forgot password page and the set password page to visitors who are not signed in', () => {
    expect(topLevelRoute('/forgot-password')?.element?.type).toBe(ForgotPasswordPage);
    expect(topLevelRoute('/set-password')?.element?.type).toBe(SetPasswordPage);
  });

  it('keeps the change password page behind the sign-in guard', () => {
    const route = topLevelRoute('/change-password');

    expect(route?.element?.type).toBe(RequireRole);
    expect(route?.element?.props.children?.type).toBe(ChangePasswordPage);
  });

  it('lets a signed-in person open other pages normally', async () => {
    rememberSignedInUser(false);

    renderBehindGuard('/events');

    expect(await screen.findByText(EVENTS_PAGE)).toBeInTheDocument();
    expect(screen.queryByText(CHANGE_PASSWORD_PAGE)).not.toBeInTheDocument();
  });

  it('sends a person who must change the password to that page from any other page', async () => {
    rememberSignedInUser(true);

    renderBehindGuard('/events');

    expect(await screen.findByText(CHANGE_PASSWORD_PAGE)).toBeInTheDocument();
    expect(screen.queryByText(EVENTS_PAGE)).not.toBeInTheDocument();
  });

  it('lets a person who must change the password stay on that page', async () => {
    rememberSignedInUser(true);

    renderBehindGuard('/change-password');

    expect(await screen.findByText(CHANGE_PASSWORD_PAGE)).toBeInTheDocument();
    expect(screen.queryByText(EVENTS_PAGE)).not.toBeInTheDocument();
  });

  // Dùng đúng loại router của ứng dụng: router này cập nhật vị trí qua transition nên luôn về đích sau khi phiên đã bị xóa,
  // nghĩa là RequireRole cũng chuyển hướng về trang đăng nhập. Chương trình kiểm tra bằng MemoryRouter không lộ được điều đó.
  it('brings the success notice to the login page and does not point `from` back at the form', async () => {
    sessionStorage.setItem(TOKEN_KEY, 'token-1');
    rememberSignedInUser(false);
    vi.stubGlobal('fetch', vi.fn(fakeFetch));
    renderApp();

    fireEvent.change(await screen.findByLabelText(CURRENT_FIELD), { target: { value: CURRENT_PASSWORD } });
    fireEvent.change(screen.getByLabelText(NEW_FIELD), { target: { value: NEW_PASSWORD } });
    fireEvent.change(screen.getByLabelText(CONFIRM_FIELD), { target: { value: NEW_PASSWORD } });
    fireEvent.click(screen.getByRole('button', { name: CHANGE_BUTTON }));

    expect(await screen.findByText(loginPageWith(CHANGE_NOTICE, NO_RETURN_PAGE))).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: CHANGE_BUTTON })).not.toBeInTheDocument();
    expect(sessionStorage.getItem(TOKEN_KEY)).toBeNull();
    expect(sessionStorage.getItem(USER_KEY)).toBeNull();
  });

  it('sends a visitor without a session from the change password page to the login page', async () => {
    renderApp();

    expect(await screen.findByText(loginPageWith(null, NO_RETURN_PAGE))).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: CHANGE_BUTTON })).not.toBeInTheDocument();
  });
});
