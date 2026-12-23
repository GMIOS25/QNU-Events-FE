import { createBrowserRouter, Navigate } from 'react-router-dom';
import { Layout } from './Layout';
import { RequireRole, useAuth } from '../features/auth/AuthContext';
import { defaultHomeRoute } from '../features/auth/roleHome';
import { LoginPage } from '../features/auth/LoginPage';
import { ForgotPasswordPage } from '../features/auth/ForgotPasswordPage';
import { SetPasswordPage } from '../features/auth/SetPasswordPage';
import { ChangePasswordPage } from '../features/auth/ChangePasswordPage';
import { UnauthorizedPage } from '../features/auth/UnauthorizedPage';
import { EventsPage } from '../features/events/EventsPage';
import { EventDetailPage } from '../features/events/EventDetailPage';
import { EventFormPage } from '../features/events/EventFormPage';
import { EventQrPage } from '../features/events/EventQrPage';
import { EventParticipantsPage } from '../features/events/EventParticipantsPage';
import { CalendarPage } from '../features/events/CalendarPage';
import { EvidenceReviewPage } from '../features/evidence/EvidenceReviewPage';
import { HistoryPage } from '../features/history';
import { ClassAssignmentsPage } from '../features/admin/ClassAssignmentsPage';
import { AdminUsersPage } from '../features/admin/AdminUsersPage';
import { AdminImporterPage } from '../features/importer/AdminImporterPage';
import { AdminExportPage } from '../features/events/AdminExportPage';
import { AuditLogPage } from '../features/audit/AuditLogPage';
import { AppealReviewPage } from '../features/appeal/review/AppealReviewPage';
import { OwnerRestrictionLiftPage } from '../features/restrictions/OwnerRestrictionLiftPage';

const RoleHomeRedirect = () => {
  const { user } = useAuth();
  return <Navigate to={defaultHomeRoute(user?.roles)} replace />;
};

export const router = createBrowserRouter([
  {
    path: '/login',
    element: <LoginPage />,
  },
  {
    // QE-73: hai trang công khai cho luồng quên mật khẩu và kích hoạt tài khoản qua liên kết.
    path: '/forgot-password',
    element: <ForgotPasswordPage />,
  },
  {
    path: '/set-password',
    element: <SetPasswordPage />,
  },
  {
    // Trang riêng ngoài Layout: khi tài khoản đang bị buộc đổi mật khẩu, RequireRole chặn mọi trang khác.
    path: '/change-password',
    element: (
      <RequireRole>
        <ChangePasswordPage />
      </RequireRole>
    ),
  },
  {
    path: '/',
    element: (
      <RequireRole>
        <Layout />
      </RequireRole>
    ),
    children: [
      {
        index: true,
        element: <RoleHomeRedirect />,
      },
      {
        path: 'events',
        element: (
          <RequireRole roles={['STUDENT', 'CLASS_REPRESENTATIVE', 'CVHT', 'EVENT_OWNER']}>
            <EventsPage />
          </RequireRole>
        ),
      },
      {
        path: 'events/new',
        element: (
          <RequireRole roles={['EVENT_OWNER']}>
            <EventFormPage />
          </RequireRole>
        ),
      },
      {
        path: 'events/:id',
        element: (
          <RequireRole roles={['STUDENT', 'CLASS_REPRESENTATIVE', 'CVHT', 'EVENT_OWNER']}>
            <EventDetailPage />
          </RequireRole>
        ),
      },
      {
        path: 'events/:id/edit',
        element: (
          <RequireRole roles={['EVENT_OWNER']}>
            <EventFormPage />
          </RequireRole>
        ),
      },
      {
        // UC007 / QE-105: lịch sự kiện tuần/tháng theo vai trò
        path: 'calendar',
        element: (
          <RequireRole roles={['STUDENT', 'CVHT', 'EVENT_OWNER']}>
            <CalendarPage />
          </RequireRole>
        ),
      },
      {
        path: 'history',
        element: (
          <RequireRole roles={['STUDENT']}>
            <HistoryPage />
          </RequireRole>
        ),
      },
      {
        path: 'review',
        element: (
          <RequireRole roles={['CLASS_REPRESENTATIVE']}>
            <EvidenceReviewPage />
          </RequireRole>
        ),
      },
      {
        path: 'admin/assignments',
        element: (
          <RequireRole roles={['SYSTEM_ADMIN']}>
            <ClassAssignmentsPage />
          </RequireRole>
        ),
      },
      {
        path: 'admin/imports',
        element: (
          <RequireRole roles={['SYSTEM_ADMIN']}>
            <AdminImporterPage />
          </RequireRole>
        ),
      },
      {
        // UC028 / QE-208: tra cứu nhật ký kiểm toán (chỉ đọc)
        path: 'admin/audit-logs',
        element: (
          <RequireRole roles={['SYSTEM_ADMIN']}>
            <AuditLogPage />
          </RequireRole>
        ),
      },
      {
        // UC002 / QE-35: quản trị tài khoản (tra cứu, cấp/gỡ vai trò, khóa/mở khóa)
        path: 'admin/users',
        element: (
          <RequireRole roles={['SYSTEM_ADMIN']}>
            <AdminUsersPage />
          </RequireRole>
        ),
      },
      {
        // UC027 / QE-63: SYSTEM_ADMIN chọn sự kiện & xuất báo cáo điểm danh
        path: 'admin/exports',
        element: (
          <RequireRole roles={['SYSTEM_ADMIN']}>
            <AdminExportPage />
          </RequireRole>
        ),
      },
      {
        // V-01: CVHT xử lý khiếu nại vòng 1 (QE-159)
        path: 'advisor/appeals',
        element: (
          <RequireRole roles={['CVHT']}>
            <AppealReviewPage key="CVHT" role="CVHT" />
          </RequireRole>
        ),
      },
      {
        // O-06: Event Owner xử lý phúc khảo vòng 2 & NO_SHOW_WAIVER (QE-159)
        path: 'owner/appeals',
        element: (
          <RequireRole roles={['EVENT_OWNER']}>
            <AppealReviewPage key="EVENT_OWNER" role="EVENT_OWNER" />
          </RequireRole>
        ),
      },
      {
        // UC014 / QE-14: Event Owner gỡ chế tài no-show thủ công
        path: 'owner/restrictions',
        element: (
          <RequireRole roles={['EVENT_OWNER']}>
            <OwnerRestrictionLiftPage />
          </RequireRole>
        ),
      },
      {
        path: 'unauthorized',
        element: <UnauthorizedPage />,
      },
    ],
  },
  {
    path: '/events/:id/qr',
    element: (
      <RequireRole roles={['EVENT_OWNER']}>
        <EventQrPage />
      </RequireRole>
    ),
  },
  {
    // QE-218 / BUG-FE-01: màn theo dõi người tham gia, dùng cho mọi phương thức điểm danh.
    path: '/events/:id/participants',
    element: (
      <RequireRole roles={['EVENT_OWNER']}>
        <EventParticipantsPage />
      </RequireRole>
    ),
  },
  {
    path: '*',
    element: <Navigate to="/" replace />,
  },
]);

