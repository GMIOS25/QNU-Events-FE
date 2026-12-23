import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate, useLocation, type Location } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import type { UserInfo, UserRole, LoginResponse } from './types';
import {
  apiClient,
  ApiErrorException,
  getCookie,
  refreshAuthSession,
  setTokenProvider,
  setOnUnauthorizedHandler,
  setOnTokenRefreshedHandler,
} from '../../api/client';

const TOKEN_KEY = 'qnu_events_access_token';
const USER_KEY = 'qnu_events_user_info';

export interface SessionNotice {
  code: string;
  message: string;
}

function clearLegacyLocalStorageTokens() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

function readStoredToken(): string | null {
  clearLegacyLocalStorageTokens();
  return sessionStorage.getItem(TOKEN_KEY);
}

function readStoredUser(): UserInfo | null {
  const cached = sessionStorage.getItem(USER_KEY);
  if (cached) {
    try {
      return JSON.parse(cached);
    } catch {
      return null;
    }
  }
  return null;
}

function writeStoredUser(userInfo: UserInfo) {
  if (sessionStorage.getItem(TOKEN_KEY)) {
    sessionStorage.setItem(USER_KEY, JSON.stringify(userInfo));
  }
}

function mapUnauthorizedNotice(reasonCode?: string): SessionNotice {
  switch (reasonCode) {
    case 'SESSION_EXPIRED':
      return {
        code: 'SESSION_EXPIRED',
        message: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
      };
    case 'SESSION_REVOKED':
      return {
        code: 'SESSION_REVOKED',
        message: 'Phiên đăng nhập đã bị thu hồi hoặc đã đăng xuất khỏi hệ thống.',
      };
    default:
      return {
        code: reasonCode || 'UNAUTHENTICATED',
        message: 'Phiên làm việc không còn hiệu lực. Vui lòng đăng nhập lại.',
      };
  }
}

interface AuthContextType {
  user: UserInfo | null;
  token: string | null;
  isLoading: boolean;
  sessionNotice: SessionNotice | null;
  clearSessionNotice: () => void;
  clearSession: () => void;
  login: (loginId: string, password: string, remember?: boolean) => Promise<void>;
  loginWithGoogle: (idToken: string, remember?: boolean) => Promise<void>;
  logout: () => Promise<void>;
  logoutAll: () => Promise<void>;
  hasRole: (role: UserRole) => boolean;
  hasAnyRole: (roles: UserRole[]) => boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [token, setToken] = useState<string | null>(() => {
    const stored = readStoredToken();
    setTokenProvider(() => stored);
    return stored;
  });

  const [user, setUser] = useState<UserInfo | null>(() => readStoredUser());
  const [sessionNotice, setSessionNotice] = useState<SessionNotice | null>(null);

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const tokenRef = useRef<string | null>(token);
  const skipNextMeCheckRef = useRef<boolean>(false);

  const queryClient = useQueryClient();

  const clearSessionNotice = useCallback(() => {
    setSessionNotice(null);
  }, []);

  const clearSession = useCallback(() => {
    tokenRef.current = null;
    setTokenProvider(() => null);
    setToken(null);
    setUser(null);
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(USER_KEY);
    clearLegacyLocalStorageTokens();
    // Xóa dữ liệu đã cache của phiên trước (lịch sử, đăng ký...) để người đăng nhập sau
    // trên cùng thiết bị không thấy dữ liệu của người khác (UC021 A3).
    queryClient.clear();
  }, [queryClient]);

  const applyLoginResponse = useCallback(
    (res: LoginResponse) => {
      // Cập nhật tokenProvider đồng bộ TRƯỚC khi navigate để tránh race condition 401 (BUG-18).
      tokenRef.current = res.accessToken;
      setTokenProvider(() => tokenRef.current);
      skipNextMeCheckRef.current = true;

      setToken(res.accessToken);
      setUser(res.user);
      setIsLoading(false);

      clearLegacyLocalStorageTokens();
      sessionStorage.setItem(TOKEN_KEY, res.accessToken);
      sessionStorage.setItem(USER_KEY, JSON.stringify(res.user));
    },
    []
  );

  useEffect(() => {
    tokenRef.current = token;
    setTokenProvider(() => tokenRef.current);
    setOnTokenRefreshedHandler((res) => {
      applyLoginResponse(res);
    });
    setOnUnauthorizedHandler((reasonCode) => {
      if (tokenRef.current) {
        setSessionNotice(mapUnauthorizedNotice(reasonCode));
      }
      clearSession();
    });
    return () => {
      setOnTokenRefreshedHandler(null);
    };
  }, [token, clearSession, applyLoginResponse]);

  useEffect(() => {
    async function loadUser() {
      if (!token) {
        if (getCookie('XSRF-TOKEN')) {
          const refreshed = await refreshAuthSession();
          if (refreshed?.accessToken) {
            applyLoginResponse(refreshed);
            return;
          }
        }
        setIsLoading(false);
        return;
      }

      if (skipNextMeCheckRef.current) {
        skipNextMeCheckRef.current = false;
        setIsLoading(false);
        return;
      }

      try {
        const userInfo = await apiClient<UserInfo>('/api/v1/auth/me');
        setUser(userInfo);
        writeStoredUser(userInfo);
      } catch {
        clearSession();
      } finally {
        setIsLoading(false);
      }
    }

    loadUser();
  }, [token, clearSession, applyLoginResponse]);

  const login = async (loginId: string, password: string, remember = false) => {
    setSessionNotice(null);
    const res = await apiClient<LoginResponse>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ loginId, password, rememberMe: remember }),
    });

    // Phiên mới không được dùng lại cache của phiên cũ (kể cả khi phiên cũ hết hạn mà chưa logout).
    queryClient.clear();
    applyLoginResponse(res);
  };

  const loginWithGoogle = async (idToken: string, remember = false) => {
    setSessionNotice(null);
    const res = await apiClient<LoginResponse>('/api/v1/auth/google', {
      method: 'POST',
      body: JSON.stringify({ idToken, rememberMe: remember }),
    });

    queryClient.clear();
    applyLoginResponse(res);
  };

  const revokeOnServer = async (endpoint: '/api/v1/auth/logout' | '/api/v1/auth/logout-all') => {
    try {
      const currentToken = tokenRef.current;
      if (currentToken) {
        try {
          await apiClient(endpoint, { method: 'POST' });
          return;
        } catch (err) {
          if (!(err instanceof ApiErrorException && err.status === 401)) {
            return;
          }
        }
      }

      if (getCookie('XSRF-TOKEN')) {
        const refreshed = await refreshAuthSession({ notifyListener: false });
        if (refreshed?.accessToken) {
          await apiClient(endpoint, {
            method: 'POST',
            headers: { Authorization: `Bearer ${refreshed.accessToken}` },
          });
        }
      }
    } catch {
      // Ignore network or final 401 errors on logout so local cleanup always finishes
    }
  };

  const logout = async () => {
    try {
      await revokeOnServer('/api/v1/auth/logout');
    } finally {
      clearSession();
      setSessionNotice(null);
    }
  };

  const logoutAll = async () => {
    try {
      await revokeOnServer('/api/v1/auth/logout-all');
    } finally {
      clearSession();
      setSessionNotice(null);
    }
  };

  const hasRole = (role: UserRole): boolean => {
    return user?.roles?.includes(role) ?? false;
  };

  const hasAnyRole = (roles: UserRole[]): boolean => {
    return user?.roles?.some((r) => roles.includes(r)) ?? false;
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isLoading,
        sessionNotice,
        clearSessionNotice,
        clearSession,
        login,
        loginWithGoogle,
        logout,
        logoutAll,
        hasRole,
        hasAnyRole,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

export function useOptionalAuth(): AuthContextType | null {
  return useContext(AuthContext) ?? null;
}

export interface RequireRoleProps {
  roles?: UserRole[];
  children: React.ReactNode;
}

// QE-73: tài khoản đang bị buộc đổi mật khẩu chỉ được ở lại trang này cho tới khi đổi xong.
const PASSWORD_CHANGE_PATH = '/change-password';

// Địa chỉ của trang để quay lại sau khi đăng nhập; trang đổi mật khẩu không phải trang để quay lại.
function returnStateOf(location: Location): { from: Location } | null {
  if (location.pathname === PASSWORD_CHANGE_PATH) return null;
  return { from: location };
}

export const RequireRole: React.FC<RequireRoleProps> = ({ roles, children }) => {
  const { user, isLoading, hasAnyRole } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const blockedForPasswordChange = Boolean(user?.mustChangePassword) && location.pathname !== PASSWORD_CHANGE_PATH;

  useEffect(() => {
    if (!isLoading) {
      if (!user) {
        navigate('/login', { replace: true, state: returnStateOf(location) });
      } else if (blockedForPasswordChange) {
        navigate(PASSWORD_CHANGE_PATH, { replace: true });
      } else if (roles && roles.length > 0 && !hasAnyRole(roles)) {
        navigate('/unauthorized', { replace: true });
      }
    }
  }, [user, isLoading, roles, hasAnyRole, navigate, location, blockedForPasswordChange]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <div className="animate-pulse text-sm text-slate-500 font-medium">Đang tải thông tin xác thực...</div>
      </div>
    );
  }

  if (!user || blockedForPasswordChange || (roles && roles.length > 0 && !hasAnyRole(roles))) {
    return null;
  }

  return <>{children}</>;
};
