import React from 'react';
import { Link } from 'react-router-dom';
import { ShieldAlert, ArrowLeft, LogIn } from 'lucide-react';
import { useAuth } from './AuthContext';
import { defaultHomeRoute } from './roleHome';

export const UnauthorizedPage: React.FC = () => {
  const { user, logout } = useAuth();

  return (
    <div className="min-h-[65vh] flex items-center justify-center px-4 py-12">
      <div className="max-w-md w-full bg-white border border-[#DCE5EE] rounded-2xl shadow-xs p-8 text-center">
        <div className="mx-auto w-14 h-14 rounded-2xl bg-[#FFF2F0] border border-[#FECACA] text-[#DC2626] flex items-center justify-center mb-4">
          <ShieldAlert className="w-7 h-7" aria-hidden="true" />
        </div>

        <p className="text-xs font-bold tracking-[0.2em] uppercase text-[#DC2626]">403</p>
        <h1 className="mt-1.5 text-xl font-bold text-[#25435E]">Không có quyền truy cập</h1>
        <p className="mt-2 text-sm text-[#73899B] leading-relaxed">
          Tài khoản hiện tại không đủ quyền để mở trang hoặc thực hiện chức năng này.
        </p>

        {user && user.roles.length > 0 && (
          <p className="mt-3 text-xs text-[#73899B] bg-[#F3F8FC] border border-[#DCE5EE] rounded-lg px-3 py-2">
            Vai trò hiện tại: <span className="font-semibold text-[#25435E]">{user.roles.join(', ')}</span>
          </p>
        )}

        <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-3">
          <Link
            to={defaultHomeRoute(user?.roles)}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#0789B7] hover:bg-[#087DB4] text-white text-sm font-semibold transition-colors"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Quay về trang chủ</span>
          </Link>

          {user ? (
            <button
              type="button"
              onClick={() => void logout()}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-[#DCE5EE] bg-white hover:bg-[#F3F8FC] text-[#25435E] text-sm font-medium transition-colors cursor-pointer"
            >
              <LogIn className="w-4 h-4" aria-hidden="true" />
              <span>Đổi tài khoản</span>
            </button>
          ) : (
            <Link
              to="/login"
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-[#DCE5EE] bg-white hover:bg-[#F3F8FC] text-[#25435E] text-sm font-medium transition-colors"
            >
              <LogIn className="w-4 h-4" aria-hidden="true" />
              <span>Đăng nhập</span>
            </Link>
          )}
        </div>
      </div>
    </div>
  );
};
