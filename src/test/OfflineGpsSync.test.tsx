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
  enqueueOfflineGpsItem,
  syncOfflineQueueForUser,
} from '../features/attendance/offline/offlineSyncEngine';
import { computeOfflineGpsPayloadSha256 } from '../features/attendance/offline/payloadHash';
import { AUTO_SYNC_RECONNECT_DELAY_MS } from '../features/attendance/offline/useOfflineQueue';
import type { EventDetail, MyAttendanceResponse } from '../features/events/types';
import type { UserInfo } from '../features/auth/types';
import { createMockIndexedDb, type MockIndexedDbController } from './helpers/mockIndexedDb';

const authState = vi.hoisted(() => ({
  user: {
    id: 'sv-qe77-1',
    loginId: 'sv001',
    fullName: 'Huỳnh Hữu Đan',
    roles: ['STUDENT'],
  } as UserInfo | null,
  token: 'mock-jwt-qe77' as string | null,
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

const originalIndexedDb = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
const originalOnLine = Object.getOwnPropertyDescriptor(navigator, 'onLine');
const originalGeolocation = Object.getOwnPropertyDescriptor(navigator, 'geolocation');

function setBrowserOnline(online: boolean) {
  Object.defineProperty(navigator, 'onLine', {
    value: online,
    configurable: true,
  });
}

function mockGeolocationPosition(latitude: number, longitude: number, accuracy: number) {
  const getCurrentPosition = vi.fn((success: PositionCallback) => {
    success({
      coords: {
        latitude,
        longitude,
        accuracy,
        altitude: null,
        altitudeAccuracy: null,
        heading: null,
        speed: null,
        toJSON: () => ({}),
      },
      timestamp: Date.now(),
      toJSON: () => ({}),
    } as GeolocationPosition);
  });
  Object.defineProperty(navigator, 'geolocation', {
    value: { getCurrentPosition },
    configurable: true,
  });
  return getCurrentPosition;
}

function createGpsEvent(overrides: Partial<EventDetail> = {}): EventDetail {
  return {
    id: 'evt-gps-qe77',
    title: 'Ngày hội Việc làm QNU',
    location: 'Sân vận động QNU',
    startAt: '2026-12-10T08:00:00Z',
    endAt: '2026-12-10T11:00:00Z',
    registrationDeadline: '2026-12-09T23:59:59Z',
    attendanceOpenAt: '2026-12-10T08:00:00Z',
    attendanceCloseAt: '2026-12-10T10:00:00Z',
    attendanceMethod: 'GPS',
    qrRotationSeconds: 10,
    qrGraceSeconds: 3,
    allowedRadiusMeters: 50,
    allowOfflineSync: true,
    quotaTotal: 200,
    registeredCount: 120,
    remainingQuota: 80,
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

describe('Offline GPS Capture & Sync E2E Flows (QE-77 / QE-200)', () => {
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
    sessionStorage.setItem('qnu_events_access_token', 'mock-jwt-qe77');
    sessionStorage.setItem(
      'qnu_events_user_info',
      JSON.stringify({ id: 'sv-qe77-1', fullName: 'Huỳnh Hữu Đan', roles: ['STUDENT'] })
    );
    authState.user = {
      id: 'sv-qe77-1',
      loginId: 'sv001',
      fullName: 'Huỳnh Hữu Đan',
      roles: ['STUDENT'],
    };
    authState.token = 'mock-jwt-qe77';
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
    if (originalGeolocation) {
      Object.defineProperty(navigator, 'geolocation', originalGeolocation);
    } else {
      Reflect.deleteProperty(navigator, 'geolocation');
    }
  });

  it('1. Ghi nhận GPS lúc mất mạng lưu tọa độ, timestamp, eventId và payloadSha256 chuẩn hóa (gồm chuẩn hóa -0.000000); chỉ báo ACCEPTED sau khi server xác nhận', async () => {
    // Kiểm chứng chuẩn hóa -0.000000 -> 0.000000 khớp BE (A-QE77-01)
    const zeroHash = await computeOfflineGpsPayloadSha256('evt-gps-qe77', 0, 0, 0, '2026-12-10T08:30:00.000Z');
    const negTinyHash = await computeOfflineGpsPayloadSha256('evt-gps-qe77', -0.0000001, -0, -0.001, '2026-12-10T08:30:00.000Z');
    expect(negTinyHash).toBe(zeroHash);

    setBrowserOnline(false);
    mockGeolocationPosition(13.75895, 109.21831, 18.4);

    let serverAttendance: MyAttendanceResponse = {
      status: 'NOT_CHECKED_IN',
      acceptedAt: null,
      attemptCount: 0,
      maxAttempts: 3,
      remainingAttempts: 3,
      canRetry: true,
    };
    vi.spyOn(eventsApi, 'fetchMyAttendance').mockImplementation(async () => serverAttendance);
    const onlineGpsSpy = vi.spyOn(eventsApi, 'checkInGps');
    const syncSpy = vi.spyOn(eventsApi, 'syncOfflineAttendance').mockImplementationOnce(async (_eventId, body) => {
      const item = body.items[0];
      serverAttendance = {
        status: 'ACCEPTED',
        acceptedAt: '2026-12-10T12:15:00Z',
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
            attendanceId: 'att-gps-qe77-1',
            acceptedAt: '2026-12-10T12:15:00Z',
            distanceMeters: 21.4,
            allowedRadiusMeters: 50,
          },
        ],
      };
    });

    renderWithQuery(
      <>
        <OfflineQueueBar />
        <AttendanceSlot eventId="evt-gps-qe77" event={createGpsEvent()} />
      </>
    );

    expect(screen.getByTestId('gps-offline-mode-banner')).toHaveTextContent(/Đang mất kết nối mạng/i);

    fireEvent.click(screen.getByRole('button', { name: /Lấy vị trí & Điểm danh GPS/i }));

    expect(onlineGpsSpy).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(screen.getByTestId('offline-saved-notice')).toHaveTextContent(/Chờ đồng bộ/i);
    });
    expect(screen.queryByText(/Điểm danh thành công!/i)).not.toBeInTheDocument();

    const stored = await getOfflineQueueItemsByUserAndEvent('sv-qe77-1', 'evt-gps-qe77');
    expect(stored).toHaveLength(1);
    expect(stored[0].method).toBe('OFFLINE_GPS');
    expect(stored[0].latitude).toBe(13.75895);
    expect(stored[0].longitude).toBe(109.21831);
    expect(stored[0].accuracyMeters).toBe(18.4);
    expect(stored[0].eventId).toBe('evt-gps-qe77');
    expect(stored[0].eventTitle).toBe('Ngày hội Việc làm QNU');
    expect(stored[0].payloadSha256).toBe(
      await computeOfflineGpsPayloadSha256('evt-gps-qe77', 13.75895, 109.21831, 18.4, stored[0].capturedAt)
    );

    // Có mạng trở lại -> tự đồng bộ trong <= 10s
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
    await waitFor(() => {
      expect(screen.getByText(/Điểm danh thành công!/i)).toBeInTheDocument();
    });
    expect(screen.getByTestId('offline-late-sync-badge')).toHaveTextContent('Đồng bộ muộn');
    expect(screen.getByTestId('offline-gps-verified-distance')).toHaveTextContent('21.4 m / 50 m');
  });

  it('2. Biên bán kính sát (50.04m > 50m không làm tròn xuống 50.0m), sửa payload (PAYLOAD_INTEGRITY_MISMATCH) và sai thời gian thiết bị bị từ chối rõ ràng', async () => {
    vi.spyOn(eventsApi, 'fetchMyAttendance').mockResolvedValue({
      status: 'NOT_CHECKED_IN',
      acceptedAt: null,
      attemptCount: 2,
      maxAttempts: 3,
      remainingAttempts: 1,
      canRetry: true,
    });

    await enqueueOfflineGpsItem({
      userId: 'sv-qe77-1',
      eventId: 'evt-gps-qe77',
      coords: { latitude: 13.75935, longitude: 109.2183, accuracyMeters: 12 },
      clientAttemptId: 'qe77-razor-out',
    });
    await enqueueOfflineGpsItem({
      userId: 'sv-qe77-1',
      eventId: 'evt-gps-qe77',
      coords: { latitude: 13.7589, longitude: 109.2183, accuracyMeters: 10 },
      clientAttemptId: 'qe77-tamper-hash',
    });
    await enqueueOfflineGpsItem({
      userId: 'sv-qe77-1',
      eventId: 'evt-gps-qe77',
      coords: { latitude: 13.7589, longitude: 109.2183, accuracyMeters: 10 },
      clientAttemptId: 'qe77-future-clock',
    });

    vi.spyOn(eventsApi, 'syncOfflineAttendance').mockResolvedValueOnce({
      results: [
        {
          clientAttemptId: 'qe77-razor-out',
          outcome: 'REJECTED',
          attendanceStatus: 'NOT_CHECKED_IN',
          reasonCode: 'GPS_OUT_OF_RANGE',
          message: 'Vị trí hiện tại nằm ngoài bán kính cho phép của sự kiện.',
          isOfflineLateSync: false,
          httpStatus: 422,
          replayed: false,
          distanceMeters: 50.04,
          allowedRadiusMeters: 50,
          attemptCount: 1,
          maxAttempts: 3,
          remainingAttempts: 2,
          canRetry: true,
        },
        {
          clientAttemptId: 'qe77-tamper-hash',
          outcome: 'REJECTED',
          attendanceStatus: 'NOT_CHECKED_IN',
          reasonCode: 'VALIDATION_FAILED',
          detailReason: 'PAYLOAD_INTEGRITY_MISMATCH',
          message: null,
          isOfflineLateSync: false,
          httpStatus: 400,
          replayed: false,
          attemptCount: 2,
          maxAttempts: 3,
          remainingAttempts: 1,
          canRetry: true,
        },
        {
          clientAttemptId: 'qe77-future-clock',
          outcome: 'REJECTED',
          attendanceStatus: 'NOT_CHECKED_IN',
          reasonCode: 'VALIDATION_FAILED',
          detailReason: 'CLIENT_TIMESTAMP_IN_FUTURE',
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

    renderWithQuery(<AttendanceSlot eventId="evt-gps-qe77" event={createGpsEvent()} />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Thử đồng bộ/i })).toBeEnabled();
    });
    fireEvent.click(screen.getByRole('button', { name: /Thử đồng bộ/i }));

    await waitFor(() => {
      expect(screen.getByText(/50\.04 m, vượt quá bán kính cho phép \(50 m\)/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/không khớp mã kiểm tra toàn vẹn/i)).toBeInTheDocument();
    expect(screen.getByText(/vượt quá thời gian máy chủ cho phép/i)).toBeInTheDocument();
    expect(screen.queryByText(/Điểm danh thành công!/i)).not.toBeInTheDocument();
  });

  it('3. Quá cửa sổ đồng bộ 24h (OFFLINE_SYNC_WINDOW_EXPIRED) và chạm trần 3/3 lượt hiển thị mốc hết hạn và khóa nút GPS', async () => {
    let serverAttendance: MyAttendanceResponse = {
      status: 'NOT_CHECKED_IN',
      acceptedAt: null,
      attemptCount: 2,
      maxAttempts: 3,
      remainingAttempts: 1,
      canRetry: true,
    };
    vi.spyOn(eventsApi, 'fetchMyAttendance').mockImplementation(async () => serverAttendance);

    await enqueueOfflineGpsItem({
      userId: 'sv-qe77-1',
      eventId: 'evt-gps-qe77',
      coords: { latitude: 13.7589, longitude: 109.2183, accuracyMeters: 15 },
      clientAttemptId: 'qe77-over-24h',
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
            clientAttemptId: 'qe77-over-24h',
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

    renderWithQuery(<AttendanceSlot eventId="evt-gps-qe77" event={createGpsEvent()} />);

    await waitFor(() => {
      expect(screen.getByTestId('attempt-counter-badge')).toHaveTextContent('Lượt gửi xác nhận: 2/3');
    });

    fireEvent.click(screen.getByRole('button', { name: /Thử đồng bộ/i }));

    await waitFor(() => {
      expect(screen.getByText(/Đã quá cửa sổ đồng bộ ngoại tuyến 24 giờ/i)).toBeInTheDocument();
    });
    expect(screen.getByTestId('offline-sync-deadline-info')).toBeInTheDocument();
    expect(screen.getByTestId('offline-remaining-attempts')).toHaveTextContent(/đã dùng hết 3\/3 lượt thử/i);

    await waitFor(() => {
      expect(screen.getByTestId('attempt-counter-badge')).toHaveTextContent('3/3');
      expect(screen.getByText(/Đã khóa chức năng điểm danh tự động/i)).toBeInTheDocument();
    });
  });

  it('4. Chặn ngay khi allowOfflineSync=false mà không gọi geolocation; báo "Chưa lưu được" khi ghi IndexedDB thất bại (ATT-020)', async () => {
    setBrowserOnline(false);
    vi.spyOn(eventsApi, 'fetchMyAttendance').mockResolvedValue({
      status: 'NOT_CHECKED_IN',
      acceptedAt: null,
      attemptCount: 0,
      maxAttempts: 3,
      remainingAttempts: 3,
      canRetry: true,
    });
    const geoSpy = mockGeolocationPosition(13.7589, 109.2183, 12);

    // 4a. Sự kiện tắt allowOfflineSync -> chặn ngay trước khi gọi geolocation
    const firstRender = renderWithQuery(
      <AttendanceSlot eventId="evt-gps-disabled" event={createGpsEvent({ id: 'evt-gps-disabled', allowOfflineSync: false })} />
    );
    expect(screen.getByTestId('gps-offline-mode-banner')).toHaveTextContent(/không cho phép lưu điểm danh GPS ngoại tuyến/i);
    fireEvent.click(screen.getByRole('button', { name: /Lấy vị trí & Điểm danh GPS/i }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/không cho phép điểm danh ngoại tuyến/i);
    });
    expect(geoSpy).not.toHaveBeenCalled();
    firstRender.unmount();

    // 4b. Ghi IndexedDB thất bại (QuotaExceededError) -> báo "Chưa lưu được", không báo "Chờ đồng bộ"
    mockIdb.failNextWrite(new Error('QuotaExceededError'));
    renderWithQuery(<AttendanceSlot eventId="evt-gps-qe77" event={createGpsEvent()} />);
    fireEvent.click(screen.getByRole('button', { name: /Lấy vị trí & Điểm danh GPS/i }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Chưa lưu được/i);
    });
    expect(screen.queryByTestId('offline-saved-notice')).not.toBeInTheDocument();
  });

  it('5. Gửi lặp mục GPS đã xử lý (replayed=true) và đồng bộ song song chỉ phát đúng 1 HTTP request', async () => {
    await enqueueOfflineGpsItem({
      userId: 'sv-qe77-1',
      eventId: 'evt-gps-qe77',
      coords: { latitude: 13.7589, longitude: 109.2183, accuracyMeters: 15 },
      clientAttemptId: 'qe77-parallel-gps',
    });

    let resolveSync!: () => void;
    const syncSpy = vi.spyOn(eventsApi, 'syncOfflineAttendance').mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSync = () =>
            resolve({
              results: [
                {
                  clientAttemptId: 'qe77-parallel-gps',
                  outcome: 'ACCEPTED',
                  attendanceStatus: 'ACCEPTED',
                  isOfflineLateSync: false,
                  httpStatus: 200,
                  replayed: true,
                  attendanceId: 'att-gps-parallel',
                  acceptedAt: '2026-12-10T09:05:00Z',
                  distanceMeters: 5.2,
                  allowedRadiusMeters: 50,
                },
              ],
            });
        })
    );

    const run1 = syncOfflineQueueForUser('sv-qe77-1');
    const run2 = syncOfflineQueueForUser('sv-qe77-1', { eventId: 'evt-gps-qe77' });
    expect(run1).toBe(run2);

    await waitFor(() => {
      expect(syncSpy).toHaveBeenCalledTimes(1);
    });
    resolveSync();
    const [s1, s2] = await Promise.all([run1, run2]);
    expect(s1.syncedCount).toBe(1);
    expect(s2.syncedCount).toBe(1);

    const s3 = await syncOfflineQueueForUser('sv-qe77-1');
    expect(s3.attemptedCount).toBe(0);
    expect(syncSpy).toHaveBeenCalledTimes(1);
  });
});
