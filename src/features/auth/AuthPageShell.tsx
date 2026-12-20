import React from 'react';
import { CalendarCheck } from 'lucide-react';

// Cùng màu và bố cục với trang đăng nhập để các trang công khai về mật khẩu nhìn thành một mạch.
export const AUTH_FIELD_CLASS =
  'border-[#DCE5EE] focus:border-[#0789B7] focus:ring-[#E5F4FC] text-[#25435E]';
export const AUTH_PRIMARY_BUTTON_CLASS =
  'w-full !bg-[#0789B7] hover:!bg-[#087DB4] focus:!ring-[#0789B7] text-white font-semibold';

interface AuthPageShellProps {
  readonly title: string;
  readonly description: string;
  readonly children: React.ReactNode;
}

export const AuthPageShell: React.FC<AuthPageShellProps> = ({ title, description, children }) => (
  <div className="min-h-screen bg-[#F3F8FC] text-[#25435E] flex flex-col justify-between py-8 px-4 sm:px-6 lg:px-8">
    <div className="my-auto sm:mx-auto sm:w-full sm:max-w-[440px]">
      <div className="text-center">
        <div className="mx-auto w-14 h-14 bg-[#0789B7] rounded-2xl flex items-center justify-center text-white shadow-sm ring-4 ring-[#E5F4FC] mb-4">
          <CalendarCheck className="w-7 h-7" aria-hidden="true" />
        </div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#0789B7]">
          HỆ THỐNG QUẢN LÝ SỰ KIỆN
        </p>
        <h2 className="mt-1.5 text-2xl font-bold tracking-tight text-[#25435E]">QNU Events</h2>
      </div>

      <div className="mt-6 bg-white py-7 px-6 shadow-xs border border-[#DCE5EE] rounded-2xl sm:px-8">
        <div className="mb-5 pb-4 border-b border-[#DCE5EE]">
          <h1 className="text-lg font-semibold text-[#25435E]">{title}</h1>
          <p className="mt-0.5 text-xs text-[#73899B]">{description}</p>
        </div>
        {children}
      </div>
    </div>

    <footer className="mt-8 text-center text-xs text-[#73899B]">
      QNU EVENT · Hệ thống quản lý đăng ký và xác thực tham gia hoạt động · MVP · 2026
    </footer>
  </div>
);
