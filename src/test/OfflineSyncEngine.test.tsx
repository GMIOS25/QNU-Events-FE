import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as eventsApi from '../api/events';
import { ApiErrorException } from '../api/client';
import { AttendanceSlot } from '../features/attendance';
import { OfflineQueueBar } from '../features/attendance/offline/OfflineQueueBar';
import {
  getOfflineQueueItemsByUser,
  resetOfflineQueueConnectionForTests,
} from '../features/attendance/offline/offlineQueueDb';
import {
  enqueueOfflineEvidenceItem,
  enqueueOfflineGpsItem,
  enqueueOfflineQrItem,
  syncOfflineQueueForUser,
} from '../features/attendance/offline/offlineSyncEngine';
import { AUTO_SYNC_RECONNECT_DELAY_MS } from '../features/attendance/offline/useOfflineQueue';
import type { EventDetail } from '../features/events/types';
import type { UserInfo } from '../features/auth/types';
import { createMockIndexedDb, type MockIndexedDbController } from './helpers/mockIndexedDb';

const authState = vi.hoisted(() => ({
  user: {
    id: 'sv-user-1',
    loginId: 'sv001',
    fullName: 'Huỳnh Hữu Đan',
    roles: ['STUDENT'],
  } as UserInfo | null,
  token: 'mock-jwt-token' as string | null,
}));

vi.mock('../features/auth/AuthContext', () => ({
  useAuth: () => ({
    user: authState.user,
    token: authState.token,
    isLoading: false,
    logout: vi.fn(),
    logoutAll: vi.fn(),
    hasRole: (role: string) => Boolean(authState.user?.roles.includes(role as never)),
    hasAnyRole: (roles: string[]) => Boolean(authState.user?.roles.some((r) => roles.includes(r))),
  }),
}));

vi.mock('html5-qrcode', () => ({
  Html5QrcodeScanner: vi.fn().mockImplementation(() => ({
    render: vi.fn(),
    clear: vi.fn().mockResolvedValue(undefined),
  })),
}));

const originalIndexedDb = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
const originalOnLine = Object.getOwnPropertyDescriptor(navigator, 'onLine');

function setBrowserOnline(online: boolean) {
  Object.defineProperty(navigator, 'onLine', {
    value: online,
    configurable: true,
  });
}

function createQrEvent(allowOfflineSync = true): EventDetail {
  return {
    id: 'evt-off-1',
    title: 'Hội thảo Offline Sync',
    location: 'Hội trường A',
    startAt: '2026-12-10T08:00:00Z',
    endAt: '2026-12-10T11:00:00Z',
    registrationDeadline: '2026-12-09T23:59:59Z',
    attendanceOpenAt: '2026-12-10T07:45:00Z',
    attendanceCloseAt: '2026-12-10T10:15:00Z',
    attendanceMethod: 'DYNAMIC_QR',
    qrRotationSeconds: 10,
    qrGraceSeconds: 3,
    allowOfflineSync,
    quotaTotal: 100,
    registeredCount: 50,
    remainingQuota: 50,
    registrationOpen: false,
    attendanceOpen: true,
    myRegistrationStatus: 'REGISTERED',
    status: 'PUBLISHED',
    activityType: 'WORKSHOP',
    activityPoints: 5,
    ownerId: 'owner-1',
    audienceClassIds: ['cls-1'],
    version: 1,
  };
}

function renderWithQuery(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

describe('Offline Sync Engine, OfflineQueueBar & AttendanceSlot Offline Flows (QE-33 / QE-196)', () => {
  let mockIdb: MockIndexedDbController;

  beforeEach(async () => {
    vi.restoreAllMocks();
    await resetOfflineQueueConnectionForTests();
    mockIdb = createMockIndexedDb();
    Object.defineProperty(globalThis, 'indexedDB', {
      value: mockIdb.factory,
      configurable: true,
      writable: true,
    });
    setBrowserOnline(true);
    sessionStorage.clear();
    sessionStorage.setItem('qnu_events_access_token', 'mock-jwt-token');
    sessionStorage.setItem(
      'qnu_events_user_info',
      JSON.stringify({ id: 'sv-user-1', fullName: 'Huỳnh Hữu Đan', roles: ['STUDENT'] })
    );
    authState.user = {
      id: 'sv-user-1',
      loginId: 'sv001',
      fullName: 'Huỳnh Hữu Đan',
      roles: ['STUDENT'],
    };
    authState.token = 'mock-jwt-token';

    vi.spyOn(eventsApi, 'fetchMyAttendance').mockResolvedValue({
      status: 'NOT_CHECKED_IN',
      acceptedAt: null,
      attemptCount: 0,
      maxAttempts: 3,
      remainingAttempts: 3,
      canRetry: true,
    });
  });

  afterEach(async () => {
    vi.useRealTimers();
    await resetOfflineQueueConnectionForTests();
    mockIdb.clearAll();
    if (originalIndexedDb) {
      Object.defineProperty(globalThis, 'indexedDB', originalIndexedDb);
    } else {
      Reflect.deleteProperty(globalThis, 'indexedDB');
    }
    if (originalOnLine) {
      Object.defineProperty(navigator, 'onLine', originalOnLine);
    }
  });

  it('1. Engine đồng bộ batch mixed (OFFLINE_QR ACCEPTED, EVIDENCE PENDING, OFFLINE_GPS REJECTED) cập nhật chính xác và không báo thành công giả', async () => {
    await enqueueOfflineQrItem({
      userId: 'sv-user-1',
      eventId: 'evt-off-1',
      token: 'qr1.evt-off-1.100.sig',
      clientAttemptId: 'item-qr-1',
    });
    await enqueueOfflineGpsItem({
      userId: 'sv-user-1',
      eventId: 'evt-off-1',
      coords: { latitude: 13.8, longitude: 109.2, accuracyMeters: 12 },
      clientAttemptId: 'item-gps-1',
    });
    const pngBlob = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: 'image/png' });
    await enqueueOfflineEvidenceItem({
      userId: 'sv-user-1',
      eventId: 'evt-off-1',
      file: pngBlob,
      fileName: 'proof.png',
      clientAttemptId: 'item-ev-1',
    });

    const syncSpy = vi.spyOn(eventsApi, 'syncOfflineAttendance').mockResolvedValueOnce({
      results: [
        {
          clientAttemptId: 'item-qr-1',
          outcome: 'ACCEPTED',
          attendanceStatus: 'ACCEPTED',
          isOfflineLateSync: true,
          httpStatus: 200,
          replayed: false,
          attendanceId: 'att-qr-1',
          acceptedAt: '2026-12-10T12:00:00Z',
        },
        {
          clientAttemptId: 'item-gps-1',
          outcome: 'REJECTED',
          attendanceStatus: 'NOT_CHECKED_IN',
          reasonCode: 'GPS_OUT_OF_RANGE',
          message: 'Vị trí nằm ngoài bán kính 50 m.',
          isOfflineLateSync: true,
          httpStatus: 422,
          replayed: false,
        },
        {
          clientAttemptId: 'item-ev-1',
          outcome: 'PENDING',
          attendanceStatus: 'PENDING',
          message: 'Ảnh minh chứng đã đồng bộ và đang chờ Ban cán sự lớp duyệt.',
          isOfflineLateSync: true,
          httpStatus: 201,
          replayed: false,
          attendanceId: 'att-ev-1',
          evidenceId: 'ev-1',
          submittedAt: '2026-12-10T12:00:01Z',
        },
      ],
    });

    const summary = await syncOfflineQueueForUser('sv-user-1');

    expect(syncSpy).toHaveBeenCalledTimes(1);
    const [, sentPayload, sentFiles] = syncSpy.mock.calls[0];
    expect(sentPayload.items).toHaveLength(3);
    expect(sentFiles).toBeDefined();
    expect(Object.keys(sentFiles ?? {})).toEqual(['file_item-ev-1']);

    expect(summary.syncedCount).toBe(2);
    expect(summary.rejectedCount).toBe(1);
    expect(summary.deferredCount).toBe(0);

    const updated = await getOfflineQueueItemsByUser('sv-user-1');
    const byId = Object.fromEntries(updated.map((i) => [i.clientAttemptId, i]));
    expect(byId['item-qr-1'].state).toBe('SYNCED');
    expect(byId['item-qr-1'].serverOutcome).toBe('ACCEPTED');
    expect(byId['item-gps-1'].state).toBe('REJECTED');
    expect(byId['item-gps-1'].reasonCode).toBe('GPS_OUT_OF_RANGE');
    expect(byId['item-ev-1'].state).toBe('SYNCED');
    expect(byId['item-ev-1'].serverOutcome).toBe('PENDING');
    expect(byId['item-ev-1'].attendanceStatus).toBe('PENDING');
    expect(byId['item-ev-1'].fileBlob).toBeUndefined();
  });

  it('2. Khi nhận 401 hoặc lỗi mạng, giữ nguyên mục PENDING_SYNC và chống chạy song song bằng mutex theo userId', async () => {
    await enqueueOfflineQrItem({
      userId: 'sv-user-1',
      eventId: 'evt-off-1',
      token: 'qr1.evt-off-1.100.sig',
      clientAttemptId: 'item-auth-1',
    });

    let resolveRequest!: (val: never) => void;
    const syncSpy = vi.spyOn(eventsApi, 'syncOfflineAttendance').mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          resolveRequest = () =>
            reject(
              new ApiErrorException(401, {
                code: 'SESSION_EXPIRED',
                message: 'Phiên đăng nhập đã hết hạn.',
              })
            );
        })
    );

    // Gọi đồng thời 2 lần cùng userId -> chia sẻ đúng 1 Promise in-flight và chỉ phát sinh 1 request mạng
    const run1 = syncOfflineQueueForUser('sv-user-1');
    const run2 = syncOfflineQueueForUser('sv-user-1');
    expect(run1).toBe(run2);

    await waitFor(() => {
      expect(syncSpy).toHaveBeenCalledTimes(1);
    });

    resolveRequest(undefined as never);
    const [res1, res2] = await Promise.all([run1, run2]);
    expect(res1.stoppedByAuth).toBe(true);
    expect(res2.stoppedByAuth).toBe(true);

    const remaining = await getOfflineQueueItemsByUser('sv-user-1');
    expect(remaining).toHaveLength(1);
    expect(remaining[0].state).toBe('PENDING_SYNC');
  });

  it('3. OfflineQueueBar: ẩn với vai trò ngoài STUDENT; hiển thị cho STUDENT và tự đồng bộ trong <= 10s khi có mạng trở lại', async () => {
    // Vai trò EVENT_OWNER không thấy OfflineQueueBar kể cả khi mất mạng
    setBrowserOnline(false);
    authState.user = {
      id: 'owner-1',
      loginId: 'owner01',
      fullName: 'BTC',
      roles: ['EVENT_OWNER'],
    };
    const { unmount } = renderWithQuery(<OfflineQueueBar />);
    expect(screen.queryByTestId('offline-queue-bar')).not.toBeInTheDocument();
    unmount();

    // Vai trò STUDENT có 1 mục chờ đồng bộ khi đang offline
    authState.user = {
      id: 'sv-user-1',
      loginId: 'sv001',
      fullName: 'Huỳnh Hữu Đan',
      roles: ['STUDENT'],
    };
    await enqueueOfflineQrItem({
      userId: 'sv-user-1',
      eventId: 'evt-off-1',
      eventTitle: 'Hội thảo Offline Sync',
      token: 'qr1.evt-off-1.100.sig',
      clientAttemptId: 'auto-sync-item-1',
    });

    const syncSpy = vi.spyOn(eventsApi, 'syncOfflineAttendance').mockResolvedValueOnce({
      results: [
        {
          clientAttemptId: 'auto-sync-item-1',
          outcome: 'ACCEPTED',
          attendanceStatus: 'ACCEPTED',
          isOfflineLateSync: false,
          httpStatus: 200,
          replayed: false,
          attendanceId: 'att-auto-1',
        },
      ],
    });

    renderWithQuery(<OfflineQueueBar />);

    await waitFor(() => {
      expect(screen.getByTestId('offline-queue-pending-text')).toHaveTextContent('Có 1 mục chờ đồng bộ');
    });
    expect(screen.getByRole('button', { name: /Đồng bộ ngay/i })).toBeDisabled();

    // Bật fake timers riêng cho chu kỳ auto-sync <= 10s khi nhận sự kiện online
    vi.useFakeTimers();
    setBrowserOnline(true);
    act(() => {
      window.dispatchEvent(new Event('online'));
    });

    expect(AUTO_SYNC_RECONNECT_DELAY_MS).toBeLessThanOrEqual(10_000);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTO_SYNC_RECONNECT_DELAY_MS + 100);
    });
    vi.useRealTimers();

    await waitFor(() => {
      expect(syncSpy).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(screen.getByTestId('offline-queue-bar')).toHaveTextContent('Đã đồng bộ 1 mục điểm danh ngoại tuyến.');
    });
  });

  it('4. AttendanceSlot khi mất mạng: lưu thành công mới báo "Chờ đồng bộ"; ghi IndexedDB lỗi báo "Chưa lưu được" (ATT-020); allowOfflineSync=false bị chặn', async () => {
    setBrowserOnline(false);

    // 4a. Lưu thành công vào IndexedDB -> hiện thông báo "Chờ đồng bộ" & EventOfflineQueuePanel
    renderWithQuery(<AttendanceSlot eventId="evt-off-1" event={createQrEvent(true)} />);
    const input = screen.getByPlaceholderText(/Dán chuỗi token dự phòng/i);
    fireEvent.change(input, { target: { value: 'qr1.evt-off-1.200.sig' } });
    fireEvent.click(screen.getByRole('button', { name: /Gửi mã/i }));

    await waitFor(() => {
      expect(screen.getByTestId('offline-saved-notice')).toHaveTextContent(/Chờ đồng bộ/i);
    });
    expect(screen.getByTestId('event-offline-queue-panel')).toBeInTheDocument();

    // 4b. Lỗi ghi đĩa (QuotaExceededError) -> báo "Chưa lưu được", không hiện thông báo đã lưu mới
    mockIdb.failNextWrite(new Error('QuotaExceededError'));
    fireEvent.change(input, { target: { value: 'qr1.evt-off-1.201.sig' } });
    fireEvent.click(screen.getByRole('button', { name: /Gửi mã/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Chưa lưu được/i);
    });
    expect(screen.queryByTestId('offline-saved-notice')).not.toBeInTheDocument();

    // 4c. Sự kiện tắt allowOfflineSync=false -> chặn ngay, không gọi IndexedDB
    const { unmount } = renderWithQuery(<AttendanceSlot eventId="evt-off-2" event={createQrEvent(false)} />);
    const inputs = screen.getAllByPlaceholderText(/Dán chuỗi token dự phòng/i);
    fireEvent.change(inputs[inputs.length - 1], { target: { value: 'qr1.evt-off-2.300.sig' } });
    const submitBtns = screen.getAllByRole('button', { name: /Gửi mã/i });
    fireEvent.click(submitBtns[submitBtns.length - 1]);

    await waitFor(() => {
      expect(screen.getAllByRole('alert').some((el) => /không cho phép điểm danh ngoại tuyến/i.test(el.textContent || ''))).toBe(true);
    });
    unmount();
  });
});
