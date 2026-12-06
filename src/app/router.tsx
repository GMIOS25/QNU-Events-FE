import { createBrowserRouter, Navigate } from 'react-router-dom';
import { Layout } from './Layout';
import { RequireRole } from '../features/auth/AuthContext';
import { LoginPage } from '../features/auth/LoginPage';
import { UnauthorizedPage } from '../features/auth/UnauthorizedPage';
import { EventsPage } from '../features/events/EventsPage';
import { EventDetailPage } from '../features/events/EventDetailPage';
import { EventFormPage } from '../features/events/EventFormPage';
import { EventQrPage } from '../features/events/EventQrPage';
import { EvidenceReviewPage } from '../features/evidence/EvidenceReviewPage';
import { HistoryPage } from '../features/history';
import { ClassAssignmentsPage } from '../features/admin/ClassAssignmentsPage';

export const router = createBrowserRouter([
  {
    path: '/login',
    element: <LoginPage />,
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
        element: <Navigate to="/events" replace />,
      },
      {
        path: 'events',
        element: <EventsPage />,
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
        element: <EventDetailPage />,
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
    path: '*',
    element: <Navigate to="/" replace />,
  },
]);

