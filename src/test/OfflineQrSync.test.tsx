import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as eventsApi from '../api/events';
import { AttendanceSlot } from '../features/attendance';
import { OfflineQueueBar } from '../features/attendance/offline/OfflineQueueBar';
import {
  getOfflineQueueItemsByUserAndEvent,
  resetOfflineQueueConnectionForTests,
} from '../features/attendance/offline/offlineQueueDb';
import {
  enqueueOfflineQrItem,
  syncOfflineQueueForUser,
} from '../features/attendance/offline/offlineSyncEngine';
import { computeOfflineQrPayloadSha256 } from '../features/attendance/offline/payloadHash';
import { AUTO_SYNC_RECONNECT_DELAY_MS } from '../features/attendance/offline/useOfflineQueue';
import type { EventDetail, MyAttendanceResponse } from '../features/events/types';
import type { UserInfo } from '../features/auth/types';
import { createMockIndexedDb, type MockIndexedDbController } from './helpers/mockIndexedDb';

const scannerMockState = vi.hoisted(() => ({
  onScanSuccess: null as ((decodedText: string) => void) | null,
  clearMock: vi.fn().mockResolvedValue(undefined),
}));

const authState = vi.hoisted(() => ({
  user: {
    id: 'sv-qe76-1',
    loginId: 'sv001',
    fullName: 'Huỳnh Hữu Đan',
    roles: ['STUDENT'],
  } as UserInfo | null,
  token: 'mock-jwt-qe76' as string | null,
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

vi.mock('html5-qrcode', () => {
  class MockHtml5QrcodeScanner {
    render(onSuccess: (decodedText: string) => void) {
      scannerMockState.onScanSuccess = onSuccess;
    }

    clear() {
      return scannerMockState.clearMock();
    }
  }

  return {
    Html5QrcodeScanner: MockHtml5QrcodeScanner,
  };
});

const originalIndexedDb = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
const originalOnLine = Object.getOwnPropertyDescriptor(navigator, 'onLine');

function setBrowserOnline(online: boolean) {
  Object.defineProperty(navigator, 'onLine', {
    value: online,
    configurable: true,
  });
}

function createQrEvent(overrides: Partial<EventDetail> = {}): EventDetail {
  return {
    id: 'evt-qr-qe76',
    title: 'Hội thảo An toàn Thông tin QNU',
    location: 'Hội trường A',
    startAt: '2026-12-10T08:00:00Z',
    endAt: '2026-12-10T11:00:00Z',
    registrationDeadline: '2026-12-09T23:59:59Z',
    attendanceOpenAt: '2026-12-10T08:00:00Z',
    attendanceCloseAt: '2026-12-10T10:00:00Z',
    attendanceMethod: 'DYNAMIC_QR',
    qrRotationSeconds: 10,
    qrGraceSeconds: 3,
    allowOfflineSync: true,
    quotaTotal: 200,
    registeredCount: 80,
    remainingQuota: 120,
    registrationOpen: false,
    attendanceOpen: true,
    myRegistrationStatus: 'REGISTERED',
    status: 'PUBLISHED',
    activityType: 'WORKSHOP',
    activityPoints: 5,
    ownerId: 'owner-1',
    audienceClassIds: ['cls-1'],
    version: 1,
    ...overrides,
  };
}

function renderWithQuery(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return {
    queryClient,
    ...render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>),
  };
}

describe('Offline Dynamic QR Scan & Sync E2E Flows (QE-76 / QE-198)', () => {
  let mockIdb: MockIndexedDbController;

  beforeEach(async () => {
    vi.restoreAllMocks();
    scannerMockState.onScanSuccess = null;
    scannerMockState.clearMock = vi.fn().mockResolvedValue(undefined);
    await resetOfflineQueueConnectionForTests();
    mockIdb = createMockIndexedDb();
    Object.defineProperty(globalThis, 'indexedDB', {
      value: mockIdb.factory,
      configurable: true,
      writable: true,
    });
    setBrowserOnline(true);
    sessionStorage.clear();
    sessionStorage.setItem('qnu_events_access_token', 'mock-jwt-qe76');
    sessionStorage.setItem(
      'qnu_events_user_info',
      JSON.stringify({ id: 'sv-qe76-1', fullName: 'Huỳnh Hữu Đan', roles: ['STUDENT'] })
    );
    authState.user = {
      id: 'sv-qe76-1',
      loginId: 'sv001',
      fullName: 'Huỳnh Hữu Đan',
      roles: ['STUDENT'],
    };
    authState.token = 'mock-jwt-qe76';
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

  it('1. Quét QR bằng Camera khi mất mạng lưu signed token + ngữ cảnh sự kiện, không báo ACCEPTED trước phản hồi server và chỉ báo ACCEPTED sau khi đồng bộ thành công', async () => {
    setBrowserOnline(false);

    let serverAttendance: MyAttendanceResponse = {
      status: 'NOT_CHECKED_IN',
      acceptedAt: null,
      attemptCount: 0,
      maxAttempts: 3,
      remainingAttempts: 3,
      canRetry: true,
    };
    vi.spyOn(eventsApi, 'fetchMyAttendance').mockImplementation(async () => serverAttendance);
    const onlineQrSpy = vi.spyOn(eventsApi, 'checkInQr');
    const syncSpy = vi.spyOn(eventsApi, 'syncOfflineAttendance').mockImplementationOnce(async (_eventId, body) => {
      const item = body.items[0];
      serverAttendance = {
        status: 'ACCEPTED',
        acceptedAt: '2026-12-10T11:30:00Z',
        attemptCount: 0,
        maxAttempts: 3,
        remainingAttempts: 3,
        canRetry: false,
      };
      return {
        results: [
          {
            clientAttemptId: item.clientAttemptId,
            outcome: 'ACCEPTED',
            attendanceStatus: 'ACCEPTED',
            isOfflineLateSync: true,
            httpStatus: 200,
            replayed: false,
            attendanceId: 'att-qe76-1',
            acceptedAt: '2026-12-10T11:30:00Z',
          },
        ],
      };
    });

    const scannedToken = 'qr1.evt-qr-qe76.176535540.validHmacSig123';
    renderWithQuery(
      <>
        <OfflineQueueBar />
        <AttendanceSlot eventId="evt-qr-qe76" event={createQrEvent()} />
      </>
    );

    // Hiển thị banner ngoại tuyến rõ ràng trước khi quét
    expect(screen.getByTestId('qr-offline-mode-banner')).toHaveTextContent(/Đang mất kết nối mạng/i);

    // Mở camera quét mã QR lúc mất mạng
    fireEvent.click(screen.getByRole('button', { name: /Quét mã QR bằng Camera/i }));
    await waitFor(() => {
      expect(scannerMockState.onScanSuccess).not.toBeNull();
    });

    await act(async () => {
      scannerMockState.onScanSuccess?.(scannedToken);
    });

    // Không gọi API online, lưu thành công vào IndexedDB kèm ngữ cảnh sự kiện & SHA-256 chuẩn hóa
    expect(onlineQrSpy).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(screen.getByTestId('offline-saved-notice')).toHaveTextContent(/Chờ đồng bộ/i);
    });
    // Tuyệt đối KHÔNG báo thành công giả trước khi server phản hồi
    expect(screen.queryByText(/Điểm danh thành công!/i)).not.toBeInTheDocument();

    const storedItems = await getOfflineQueueItemsByUserAndEvent('sv-qe76-1', 'evt-qr-qe76');
    expect(storedItems).toHaveLength(1);
    expect(storedItems[0].token).toBe(scannedToken);
    expect(storedItems[0].eventId).toBe('evt-qr-qe76');
    expect(storedItems[0].eventTitle).toBe('Hội thảo An toàn Thông tin QNU');
    expect(storedItems[0].method).toBe('OFFLINE_QR');
    expect(storedItems[0].state).toBe('PENDING_SYNC');
    expect(storedItems[0].payloadSha256).toBe(
      await computeOfflineQrPayloadSha256('evt-qr-qe76', scannedToken)
    );

    // Có mạng trở lại -> OfflineQueueBar tự đồng bộ trong <= 10s
    vi.useFakeTimers();
    setBrowserOnline(true);
    act(() => {
      window.dispatchEvent(new Event('online'));
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTO_SYNC_RECONNECT_DELAY_MS + 100);
    });
    vi.useRealTimers();

    await waitFor(() => {
      expect(syncSpy).toHaveBeenCalledTimes(1);
    });
    // Chỉ sau phản hồi ACCEPTED từ server, UI mới cập nhật thành Đã điểm danh + gắn nhãn Đồng bộ muộn
    await waitFor(() => {
      expect(screen.getByText(/Điểm danh thành công!/i)).toBeInTheDocument();
    });
    expect(screen.getByTestId('offline-late-sync-badge')).toHaveTextContent('Đồng bộ muộn');
  });

  it('2. Token giả (QR_BAD_SIGNATURE), sửa payload (PAYLOAD_INTEGRITY_MISMATCH) và sai sự kiện (QR_WRONG_EVENT) đều bị từ chối có lý do, không báo ACCEPTED', async () => {
    vi.spyOn(eventsApi, 'fetchMyAttendance').mockResolvedValue({
      status: 'NOT_CHECKED_IN',
      acceptedAt: null,
      attemptCount: 2,
      maxAttempts: 3,
      remainingAttempts: 1,
      canRetry: true,
    });

    await enqueueOfflineQrItem({
      userId: 'sv-qe76-1',
      eventId: 'evt-qr-qe76',
      eventTitle: 'Hội thảo An toàn Thông tin QNU',
      token: 'qr1.evt-qr-qe76.176535540.forgedSig',
      clientAttemptId: 'qe76-bad-sig',
    });
    await enqueueOfflineQrItem({
      userId: 'sv-qe76-1',
      eventId: 'evt-qr-qe76',
      eventTitle: 'Hội thảo An toàn Thông tin QNU',
      token: 'qr1.evt-other.176535540.otherEventSig',
      clientAttemptId: 'qe76-wrong-event',
    });
    await enqueueOfflineQrItem({
      userId: 'sv-qe76-1',
      eventId: 'evt-qr-qe76',
      eventTitle: 'Hội thảo An toàn Thông tin QNU',
      token: 'qr1.evt-qr-qe76.176535540.tamperedLocal',
      clientAttemptId: 'qe76-integrity-mismatch',
    });

    vi.spyOn(eventsApi, 'syncOfflineAttendance').mockResolvedValueOnce({
      results: [
        {
          clientAttemptId: 'qe76-bad-sig',
          outcome: 'REJECTED',
          attendanceStatus: 'NOT_CHECKED_IN',
          reasonCode: 'QR_BAD_SIGNATURE',
          message: 'Chữ ký mã QR không hợp lệ hoặc đã bị giả mạo.',
          isOfflineLateSync: false,
          httpStatus: 422,
          replayed: false,
          attemptCount: 1,
          maxAttempts: 3,
          remainingAttempts: 2,
          canRetry: true,
        },
        {
          clientAttemptId: 'qe76-wrong-event',
          outcome: 'REJECTED',
          attendanceStatus: 'NOT_CHECKED_IN',
          reasonCode: 'QR_WRONG_EVENT',
          message: 'Mã QR không thuộc sự kiện này.',
          isOfflineLateSync: false,
          httpStatus: 422,
          replayed: false,
          attemptCount: 2,
          maxAttempts: 3,
          remainingAttempts: 1,
          canRetry: true,
        },
        {
          clientAttemptId: 'qe76-integrity-mismatch',
          outcome: 'REJECTED',
          attendanceStatus: 'NOT_CHECKED_IN',
          reasonCode: 'VALIDATION_FAILED',
          detailReason: 'PAYLOAD_INTEGRITY_MISMATCH',
          message: null,
          isOfflineLateSync: false,
          httpStatus: 400,
          replayed: false,
          attemptCount: 3,
          maxAttempts: 3,
          remainingAttempts: 0,
          canRetry: false,
        },
      ],
    });

    renderWithQuery(<AttendanceSlot eventId="evt-qr-qe76" event={createQrEvent()} />);

    await waitFor(() => {
      expect(screen.getByTestId('event-offline-queue-panel')).toHaveTextContent('Hàng đợi ngoại tuyến của sự kiện này (3)');
    });

    fireEvent.click(screen.getByRole('button', { name: /Thử đồng bộ/i }));

    await waitFor(() => {
      expect(screen.getByText(/Chữ ký mã QR không hợp lệ hoặc đã bị giả mạo/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Mã QR không thuộc sự kiện này/i)).toBeInTheDocument();
    expect(screen.getByText(/không khớp mã kiểm tra toàn vẹn/i)).toBeInTheDocument();
    expect(screen.queryByText(/Điểm danh thành công!/i)).not.toBeInTheDocument();
  });

  it('3. Lùi giờ thiết bị khi lưu QR hết hạn/tương lai không làm token được chấp nhận — server từ chối QR_EXPIRED / QR_FROM_FUTURE', async () => {
    vi.spyOn(eventsApi, 'fetchMyAttendance').mockResolvedValue({
      status: 'NOT_CHECKED_IN',
      acceptedAt: null,
      attemptCount: 0,
      maxAttempts: 3,
      remainingAttempts: 3,
      canRetry: true,
    });

    // Giả lập thiết bị bị lùi đồng hồ về trước khung giờ thật
    const rewoundCapturedAt = '2026-12-08T08:30:00.000Z';
    await enqueueOfflineQrItem({
      userId: 'sv-qe76-1',
      eventId: 'evt-qr-qe76',
      token: 'qr1.evt-qr-qe76.176535000.preOpenEpochSig',
      capturedAt: rewoundCapturedAt,
      clientAttemptId: 'qe76-rewound-expired',
    });
    await enqueueOfflineQrItem({
      userId: 'sv-qe76-1',
      eventId: 'evt-qr-qe76',
      token: 'qr1.evt-qr-qe76.199999999.futureEpochSig',
      capturedAt: rewoundCapturedAt,
      clientAttemptId: 'qe76-rewound-future',
    });

    const syncSpy = vi.spyOn(eventsApi, 'syncOfflineAttendance').mockResolvedValueOnce({
      results: [
        {
          clientAttemptId: 'qe76-rewound-expired',
          outcome: 'REJECTED',
          attendanceStatus: 'NOT_CHECKED_IN',
          reasonCode: 'QR_EXPIRED',
          message: null,
          isOfflineLateSync: false,
          httpStatus: 422,
          replayed: false,
          attemptCount: 1,
          maxAttempts: 3,
          remainingAttempts: 2,
          canRetry: true,
        },
        {
          clientAttemptId: 'qe76-rewound-future',
          outcome: 'REJECTED',
          attendanceStatus: 'NOT_CHECKED_IN',
          reasonCode: 'QR_FROM_FUTURE',
          message: null,
          isOfflineLateSync: false,
          httpStatus: 422,
          replayed: false,
          attemptCount: 2,
          maxAttempts: 3,
          remainingAttempts: 1,
          canRetry: true,
        },
      ],
    });

    renderWithQuery(<AttendanceSlot eventId="evt-qr-qe76" event={createQrEvent()} />);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Thử đồng bộ/i })).toBeEnabled();
    });
    fireEvent.click(screen.getByRole('button', { name: /Thử đồng bộ/i }));

    await waitFor(() => {
      expect(syncSpy).toHaveBeenCalledTimes(1);
    });
    // Xác nhận payload gửi đúng capturedAt đã lùi của client, nhưng kết quả vẫn do server quyết định
    expect(syncSpy.mock.calls[0][1].items[0].capturedAt).toBe(rewoundCapturedAt);

    await waitFor(() => {
      expect(screen.getByText(/Mã QR đã quét nằm ngoài khung giờ điểm danh hợp lệ/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Mã QR có thời điểm tương lai không hợp lệ/i)).toBeInTheDocument();
    expect(screen.queryByText(/Điểm danh thành công!/i)).not.toBeInTheDocument();
  });

  it('4. Quá cửa sổ đồng bộ 24h (OFFLINE_SYNC_WINDOW_EXPIRED) và chạm trần 3 lượt (ATTEMPT_LIMIT_REACHED) hiển thị hạn đồng bộ và khóa kênh tự động', async () => {
    let serverAttendance: MyAttendanceResponse = {
      status: 'NOT_CHECKED_IN',
      acceptedAt: null,
      attemptCount: 2,
      maxAttempts: 3,
      remainingAttempts: 1,
      canRetry: true,
    };
    vi.spyOn(eventsApi, 'fetchMyAttendance').mockImplementation(async () => serverAttendance);

    await enqueueOfflineQrItem({
      userId: 'sv-qe76-1',
      eventId: 'evt-qr-qe76',
      token: 'qr1.evt-qr-qe76.176535540.lateOver24h',
      clientAttemptId: 'qe76-over-24h',
    });

    vi.spyOn(eventsApi, 'syncOfflineAttendance').mockImplementationOnce(async () => {
      serverAttendance = {
        status: 'NOT_CHECKED_IN',
        acceptedAt: null,
        attemptCount: 3,
        maxAttempts: 3,
        remainingAttempts: 0,
        canRetry: false,
      };
      return {
        results: [
          {
            clientAttemptId: 'qe76-over-24h',
            outcome: 'REJECTED',
            attendanceStatus: 'NOT_CHECKED_IN',
            reasonCode: 'OFFLINE_SYNC_WINDOW_EXPIRED',
            message: 'Đã quá cửa sổ đồng bộ ngoại tuyến 24 giờ sau khi đóng điểm danh.',
            isOfflineLateSync: true,
            httpStatus: 422,
            replayed: false,
            syncDeadlineAt: '2026-12-11T10:00:00Z',
            attemptCount: 3,
            maxAttempts: 3,
            remainingAttempts: 0,
            canRetry: false,
          },
        ],
      };
    });

    renderWithQuery(<AttendanceSlot eventId="evt-qr-qe76" event={createQrEvent()} />);

    await waitFor(() => {
      expect(screen.getByTestId('attempt-counter-badge')).toHaveTextContent('Lượt gửi xác nhận: 2/3');
    });

    fireEvent.click(screen.getByRole('button', { name: /Thử đồng bộ/i }));

    await waitFor(() => {
      expect(screen.getByText(/Đã quá cửa sổ đồng bộ ngoại tuyến 24 giờ/i)).toBeInTheDocument();
    });
    expect(screen.getByTestId('offline-sync-deadline-info')).toBeInTheDocument();
    expect(screen.getByTestId('offline-remaining-attempts')).toHaveTextContent(/đã dùng hết 3\/3 lượt thử/i);

    // Sau refetch /attendance/me -> khóa chức năng điểm danh tự động
    await waitFor(() => {
      expect(screen.getByTestId('attempt-counter-badge')).toHaveTextContent('3/3');
      expect(screen.getByText(/Đã khóa chức năng điểm danh tự động/i)).toBeInTheDocument();
    });
  });

  it('5. Gửi lặp mục đã xử lý (replayed=true) và kích hoạt đồng bộ song song chỉ phát đúng 1 HTTP request, không tạo bản ghi trùng', async () => {
    await enqueueOfflineQrItem({
      userId: 'sv-qe76-1',
      eventId: 'evt-qr-qe76',
      token: 'qr1.evt-qr-qe76.176535540.sigParallel',
      clientAttemptId: 'qe76-parallel-1',
    });

    let resolveSync!: () => void;
    const syncSpy = vi.spyOn(eventsApi, 'syncOfflineAttendance').mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSync = () =>
            resolve({
              results: [
                {
                  clientAttemptId: 'qe76-parallel-1',
                  outcome: 'ACCEPTED',
                  attendanceStatus: 'ACCEPTED',
                  isOfflineLateSync: false,
                  httpStatus: 200,
                  replayed: true,
                  attendanceId: 'att-parallel-1',
                  acceptedAt: '2026-12-10T09:05:00Z',
                },
              ],
            });
        })
    );

    // Kích hoạt 3 lời gọi đồng bộ song song cùng lúc (vd: online event + visibilitychange + nút bấm tay)
    const run1 = syncOfflineQueueForUser('sv-qe76-1');
    const run2 = syncOfflineQueueForUser('sv-qe76-1');
    const run3 = syncOfflineQueueForUser('sv-qe76-1', { eventId: 'evt-qr-qe76' });
    expect(run1).toBe(run2);
    expect(run1).toBe(run3);

    await waitFor(() => {
      expect(syncSpy).toHaveBeenCalledTimes(1);
    });

    resolveSync();
    const [s1, s2, s3] = await Promise.all([run1, run2, run3]);
    expect(syncSpy).toHaveBeenCalledTimes(1);
    expect(s1.syncedCount).toBe(1);
    expect(s2.syncedCount).toBe(1);
    expect(s3.syncedCount).toBe(1);

    // Gọi sync lần nữa khi mục đã SYNCED -> không gửi lại request thừa
    const s4 = await syncOfflineQueueForUser('sv-qe76-1');
    expect(s4.attemptedCount).toBe(0);
    expect(syncSpy).toHaveBeenCalledTimes(1);
  });
});
