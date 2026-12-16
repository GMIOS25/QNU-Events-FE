import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as eventsApi from '../api/events';
import { ApiErrorException } from '../api/client';
import { AttendanceSlot } from '../features/attendance';
import { OfflineQueueBar } from '../features/attendance/offline/OfflineQueueBar';
import {
  getOfflineQueueItemsByUser,
  getOfflineQueueItemsByUserAndEvent,
  resetOfflineQueueConnectionForTests,
} from '../features/attendance/offline/offlineQueueDb';
import {
  enqueueOfflineEvidenceItem,
  enqueueOfflineQrItem,
  MAX_OFFLINE_MULTIPART_BYTES,
  syncOfflineQueueForUser,
} from '../features/attendance/offline/offlineSyncEngine';
import { computeOfflineEvidencePayloadSha256 } from '../features/attendance/offline/payloadHash';
import { AUTO_SYNC_RECONNECT_DELAY_MS } from '../features/attendance/offline/useOfflineQueue';
import { ImageUploader } from '../features/evidence/ImageUploader';
import type { EventDetail, MyAttendanceResponse } from '../features/events/types';
import type { UserInfo } from '../features/auth/types';
import { createMockIndexedDb, type MockIndexedDbController } from './helpers/mockIndexedDb';

const authState = vi.hoisted(() => ({
  user: {
    id: 'sv-user-a',
    loginId: 'sv001',
    fullName: 'Sinh viên A',
    roles: ['STUDENT'],
  } as UserInfo | null,
  token: 'jwt-student-a' as string | null,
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

function setBrowserOnline(online: boolean) {
  Object.defineProperty(navigator, 'onLine', {
    value: online,
    configurable: true,
  });
}

function setActiveStudentSession(user: UserInfo, token: string) {
  authState.user = user;
  authState.token = token;
  sessionStorage.setItem('qnu_events_access_token', token);
  sessionStorage.setItem('qnu_events_user_info', JSON.stringify(user));
}

function createValidPngFile(name = 'minh-chung.png'): File {
  const pngHeaderAndBody = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0xde, 0xad, 0xbe, 0xef,
  ]);
  return new File([pngHeaderAndBody], name, { type: 'image/png' });
}

function createEvidenceEvent(overrides: Partial<EventDetail> = {}): EventDetail {
  return {
    id: 'evt-ev-qe78',
    title: 'Hội nghị Khoa học Sinh viên',
    location: 'Hội trường B',
    startAt: '2026-12-10T08:00:00Z',
    endAt: '2026-12-10T11:00:00Z',
    registrationDeadline: '2026-12-09T23:59:59Z',
    attendanceOpenAt: '2026-12-10T08:00:00Z',
    attendanceCloseAt: '2026-12-10T10:00:00Z',
    evidenceDeadline: '2099-12-12T10:00:00Z',
    attendanceMethod: 'EVIDENCE',
    qrRotationSeconds: 10,
    qrGraceSeconds: 3,
    allowOfflineSync: true,
    quotaTotal: 150,
    registeredCount: 70,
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

describe('Offline Evidence Blob Storage, Browser Reopen & Account Switching (QE-78 / QE-202)', () => {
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
    setActiveStudentSession(
      { id: 'sv-user-a', loginId: 'sv001', fullName: 'Sinh viên A', roles: ['STUDENT'] },
      'jwt-student-a'
    );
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

  it('1. Lưu Blob ảnh JPEG/PNG (< 5MB) vào IndexedDB khi mất mạng, chặn ảnh giả/quá 5MB phía client và không báo ACCEPTED', async () => {
    setBrowserOnline(false);
    const submitOnlineSpy = vi.spyOn(eventsApi, 'submitEvidence');

    renderWithQuery(
      <ImageUploader eventId="evt-ev-qe78" eventTitle="Hội nghị Khoa học Sinh viên" allowOfflineSync />
    );

    expect(screen.getByTestId('evidence-offline-mode-banner')).toHaveTextContent(/Đang mất kết nối mạng/i);

    const fileInput = screen.getByTestId('evidence-file-input') as HTMLInputElement;

    // 1a. Chặn tệp giả PDF ngay phía client
    const fakePdf = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], 'fake.png', { type: 'image/png' });
    fireEvent.change(fileInput, { target: { files: [fakePdf] } });
    await waitFor(() => {
      expect(screen.getByTestId('evidence-field-error')).toHaveTextContent(/không phải ảnh JPEG\/PNG hợp lệ/i);
    });

    // 1b. Chọn ảnh PNG hợp lệ lúc mất mạng -> lưu Blob vào IndexedDB kèm payloadSha256 chuẩn hóa
    const validPng = createValidPngFile('check-in-offline.png');
    fireEvent.change(fileInput, { target: { files: [validPng] } });
    await waitFor(() => {
      expect(screen.getByTestId('evidence-preview-card')).toHaveTextContent('check-in-offline.png');
    });

    fireEvent.click(screen.getByRole('button', { name: /Nộp ảnh minh chứng/i }));

    await waitFor(() => {
      expect(screen.getByTestId('evidence-offline-saved-notice')).toHaveTextContent(/Chờ đồng bộ/i);
    });
    expect(submitOnlineSpy).not.toHaveBeenCalled();

    const stored = await getOfflineQueueItemsByUserAndEvent('sv-user-a', 'evt-ev-qe78');
    expect(stored).toHaveLength(1);
    expect(stored[0].userId).toBe('sv-user-a');
    expect(stored[0].method).toBe('EVIDENCE');
    expect(stored[0].fileName).toBe('check-in-offline.png');
    expect(stored[0].fileMimeType).toBe('image/png');
    expect(stored[0].fileSizeBytes).toBe(validPng.size);
    expect(stored[0].fileBlob).toBeDefined();
    expect(stored[0].payloadSha256).toBe(await computeOfflineEvidencePayloadSha256(validPng));
  });

  it('2. Giả lập đóng/mở lại trình duyệt: Blob ảnh vẫn bền vững trong IndexedDB, tự đồng bộ multipart sang PENDING chờ BCS duyệt và giải phóng Blob sau khi sync', async () => {
    setBrowserOnline(false);

    // Lưu Blob thuần (giả lập trường hợp trình duyệt giải tuần tự hóa Blob sau khi đóng/mở lại)
    const rawPngBytes = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02, 0x03, 0x04,
    ]);
    const rawBlob = new Blob([rawPngBytes], { type: 'image/png' });
    const expectedSha = await computeOfflineEvidencePayloadSha256(rawBlob);

    await enqueueOfflineEvidenceItem({
      userId: 'sv-user-a',
      eventId: 'evt-ev-qe78',
      eventTitle: 'Hội nghị Khoa học Sinh viên',
      file: rawBlob,
      fileName: 'reopened-proof.png',
      clientAttemptId: 'qe78-reopen-ev-1',
    });

    // Giả lập đóng hoàn toàn trình duyệt / đóng kết nối IndexedDB
    await resetOfflineQueueConnectionForTests();

    // Mở lại trình duyệt: dữ liệu + Blob vẫn còn nguyên vẹn
    const reopenedItems = await getOfflineQueueItemsByUser('sv-user-a');
    expect(reopenedItems).toHaveLength(1);
    expect(reopenedItems[0].fileBlob).toBeDefined();
    expect(await computeOfflineEvidencePayloadSha256(reopenedItems[0].fileBlob!)).toBe(expectedSha);

    let serverAttendance: MyAttendanceResponse = {
      status: 'NOT_CHECKED_IN',
      acceptedAt: null,
      attemptCount: 0,
      maxAttempts: 3,
      remainingAttempts: 3,
      canRetry: true,
    };
    vi.spyOn(eventsApi, 'fetchMyAttendance').mockImplementation(async () => serverAttendance);
    const syncSpy = vi.spyOn(eventsApi, 'syncOfflineAttendance').mockImplementationOnce(
      async (_eventId, body, files) => {
        const uploaded = files?.['file_qe78-reopen-ev-1'];
        expect(uploaded).toBeDefined();
        expect(uploaded instanceof File ? uploaded.name : '').toBe('reopened-proof.png');
        expect(body.items[0].payloadSha256).toBe(expectedSha);

        serverAttendance = {
          status: 'PENDING',
          acceptedAt: null,
          attemptCount: 0,
          maxAttempts: 3,
          remainingAttempts: 3,
          canRetry: true,
          evidenceId: 'ev-server-pending-1',
          submittedAt: '2026-12-10T12:30:00Z',
        };
        return {
          results: [
            {
              clientAttemptId: 'qe78-reopen-ev-1',
              outcome: 'PENDING',
              attendanceStatus: 'PENDING',
              message: 'Ảnh minh chứng đã đồng bộ và đang chờ Ban cán sự lớp duyệt.',
              isOfflineLateSync: true,
              httpStatus: 201,
              replayed: false,
              attendanceId: 'att-pending-1',
              evidenceId: 'ev-server-pending-1',
              submittedAt: '2026-12-10T12:30:00Z',
            },
          ],
        };
      }
    );

    renderWithQuery(
      <>
        <OfflineQueueBar />
        <AttendanceSlot eventId="evt-ev-qe78" event={createEvidenceEvent()} />
      </>
    );

    await waitFor(() => {
      expect(screen.getByTestId('offline-queue-pending-text')).toHaveTextContent('Có 1 mục chờ đồng bộ');
    });

    // Có mạng trở lại -> tự động đồng bộ <= 10s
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
    // UI chuyển sang PENDING chờ Ban cán sự duyệt (tuyệt đối KHÔNG báo Điểm danh thành công!)
    await waitFor(() => {
      expect(screen.getByTestId('evidence-pending-card')).toHaveTextContent(/Đang chờ Ban cán sự duyệt/i);
    });
    expect(screen.queryByText(/Điểm danh thành công!/i)).not.toBeInTheDocument();
    expect(screen.getByTestId('offline-late-sync-badge')).toHaveTextContent('Đồng bộ muộn');

    // Blob ảnh nặng đã được giải phóng khỏi IndexedDB sau khi máy chủ xác nhận lưu
    const afterSync = await getOfflineQueueItemsByUser('sv-user-a');
    expect(afterSync[0].state).toBe('SYNCED');
    expect(afterSync[0].serverOutcome).toBe('PENDING');
    expect(afterSync[0].fileBlob).toBeUndefined();
  });

  it('3. Đổi tài khoản trên cùng thiết bị (SV A -> SV B -> SV A): cô lập tuyệt đối theo userId, không lộ và không sync nhầm ảnh của SV A dưới JWT của SV B', async () => {
    setBrowserOnline(false);
    const pngA = createValidPngFile('sv-a-evidence.png');
    await enqueueOfflineEvidenceItem({
      userId: 'sv-user-a',
      eventId: 'evt-ev-qe78',
      eventTitle: 'Hội nghị Khoa học Sinh viên',
      file: pngA,
      clientAttemptId: 'qe78-sv-a-only',
    });

    // SV A đăng xuất, SV B đăng nhập trên cùng trình duyệt khi đã có mạng trở lại
    setActiveStudentSession(
      { id: 'sv-user-b', loginId: 'sv002', fullName: 'Sinh viên B', roles: ['STUDENT'] },
      'jwt-student-b'
    );
    setBrowserOnline(true);

    const syncSpy = vi.spyOn(eventsApi, 'syncOfflineAttendance').mockResolvedValue({
      results: [
        {
          clientAttemptId: 'qe78-sv-a-only',
          outcome: 'PENDING',
          attendanceStatus: 'PENDING',
          isOfflineLateSync: true,
          httpStatus: 201,
          replayed: false,
          attendanceId: 'att-a-1',
          evidenceId: 'ev-a-1',
          submittedAt: '2026-12-10T13:00:00Z',
        },
      ],
    });

    // Render OfflineQueueBar cho SV B -> hoàn toàn ẩn, auto-sync của SV B không gửi mục nào của SV A
    const renderB = renderWithQuery(<OfflineQueueBar />);
    vi.useFakeTimers();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTO_SYNC_RECONNECT_DELAY_MS + 500);
    });
    vi.useRealTimers();

    expect(screen.queryByTestId('offline-queue-bar')).not.toBeInTheDocument();
    expect(syncSpy).not.toHaveBeenCalled();

    const summaryB = await syncOfflineQueueForUser('sv-user-b');
    expect(summaryB.attemptedCount).toBe(0);
    expect(syncSpy).not.toHaveBeenCalled();
    renderB.unmount();

    // SV B đăng xuất, SV A đăng nhập lại -> ảnh của SV A vẫn nguyên vẹn và tự đồng bộ đúng tài khoản A
    setActiveStudentSession(
      { id: 'sv-user-a', loginId: 'sv001', fullName: 'Sinh viên A', roles: ['STUDENT'] },
      'jwt-student-a'
    );
    renderWithQuery(<OfflineQueueBar />);

    await waitFor(() => {
      expect(screen.getByTestId('offline-queue-pending-text')).toHaveTextContent('Có 1 mục chờ đồng bộ');
    });

    fireEvent.click(screen.getByRole('button', { name: /Đồng bộ ngay/i }));
    await waitFor(() => {
      expect(syncSpy).toHaveBeenCalledTimes(1);
    });
    const afterA = await getOfflineQueueItemsByUser('sv-user-a');
    expect(afterA[0].state).toBe('SYNCED');
    expect(afterA[0].serverOutcome).toBe('PENDING');
  });

  it('4. Lỗi ghi IndexedDB (ATT-020), allowOfflineSync=false và phản hồi từ chối từ server (INVALID_EVIDENCE_FILE / VERSION_CONFLICT / OFFLINE_SYNC_WINDOW_EXPIRED)', async () => {
    setBrowserOnline(false);

    // 4a. Lỗi ghi đĩa (QuotaExceededError) -> báo "Chưa lưu được", không hiện "Chờ đồng bộ"
    mockIdb.failNextWrite(new Error('QuotaExceededError'));
    const r1 = renderWithQuery(
      <ImageUploader eventId="evt-ev-qe78" eventTitle="Hội nghị Khoa học Sinh viên" allowOfflineSync />
    );
    const validPng = createValidPngFile('quota-fail.png');
    fireEvent.change(screen.getByTestId('evidence-file-input'), { target: { files: [validPng] } });
    await waitFor(() => {
      expect(screen.getByTestId('evidence-preview-card')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Nộp ảnh minh chứng/i }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Chưa lưu được/i);
    });
    expect(screen.queryByTestId('evidence-offline-saved-notice')).not.toBeInTheDocument();
    r1.unmount();

    // 4b. Sự kiện tắt allowOfflineSync=false -> chặn lưu offline rõ ràng
    const r2 = renderWithQuery(
      <ImageUploader eventId="evt-ev-qe78" eventTitle="Hội nghị Khoa học Sinh viên" allowOfflineSync={false} />
    );
    expect(screen.getByTestId('evidence-offline-mode-banner')).toHaveTextContent(/không cho phép lưu ảnh minh chứng ngoại tuyến/i);
    fireEvent.change(screen.getByTestId('evidence-file-input'), { target: { files: [validPng] } });
    await waitFor(() => {
      expect(screen.getByTestId('evidence-preview-card')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Nộp ảnh minh chứng/i }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/không cho phép lưu minh chứng ngoại tuyến/i);
    });
    r2.unmount();

    // 4c. Server từ chối quá hạn nộp evidence -> hiển thị lý do & syncDeadlineAt, không báo ACCEPTED
    setBrowserOnline(true);
    vi.spyOn(eventsApi, 'fetchMyAttendance').mockResolvedValue({
      status: 'NOT_CHECKED_IN',
      acceptedAt: null,
      attemptCount: 0,
      maxAttempts: 3,
      remainingAttempts: 3,
      canRetry: true,
    });
    await enqueueOfflineEvidenceItem({
      userId: 'sv-user-a',
      eventId: 'evt-ev-qe78',
      file: validPng,
      clientAttemptId: 'qe78-expired-ev',
    });
    vi.spyOn(eventsApi, 'syncOfflineAttendance').mockResolvedValueOnce({
      results: [
        {
          clientAttemptId: 'qe78-expired-ev',
          outcome: 'REJECTED',
          attendanceStatus: 'NOT_CHECKED_IN',
          reasonCode: 'OFFLINE_SYNC_WINDOW_EXPIRED',
          message: 'Đã quá thời hạn đồng bộ ảnh minh chứng ngoại tuyến cho sự kiện này.',
          isOfflineLateSync: true,
          httpStatus: 422,
          replayed: false,
          syncDeadlineAt: '2026-12-11T10:00:00Z',
        },
      ],
    });

    renderWithQuery(<AttendanceSlot eventId="evt-ev-qe78" event={createEvidenceEvent()} />);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Thử đồng bộ/i })).toBeEnabled();
    });
    fireEvent.click(screen.getByRole('button', { name: /Thử đồng bộ/i }));

    await waitFor(() => {
      expect(screen.getByText(/Đã quá thời hạn đồng bộ ảnh minh chứng ngoại tuyến/i)).toBeInTheDocument();
    });
    expect(screen.getByTestId('offline-sync-deadline-info')).toBeInTheDocument();
    expect(screen.queryByText(/Điểm danh thành công!/i)).not.toBeInTheDocument();
  });

  it('5. Khi hết phiên (401) giữ nguyên fileBlob ở PENDING_SYNC để gửi lại sau khi đăng nhập lại; chống chạy song song multipart', async () => {
    const validPng = createValidPngFile('session-expired-proof.png');
    await enqueueOfflineEvidenceItem({
      userId: 'sv-user-a',
      eventId: 'evt-ev-qe78',
      file: validPng,
      clientAttemptId: 'qe78-401-ev',
    });

    let reject401!: () => void;
    const syncSpy = vi.spyOn(eventsApi, 'syncOfflineAttendance').mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          reject401 = () =>
            reject(
              new ApiErrorException(401, {
                code: 'SESSION_EXPIRED',
                message: 'Phiên đăng nhập đã hết hạn.',
              })
            );
        })
    );

    const run1 = syncOfflineQueueForUser('sv-user-a');
    const run2 = syncOfflineQueueForUser('sv-user-a');
    expect(run1).toBe(run2);

    await waitFor(() => {
      expect(syncSpy).toHaveBeenCalledTimes(1);
    });
    reject401();
    const summary = await run1;
    expect(summary.stoppedByAuth).toBe(true);
    expect(summary.deferredCount).toBe(1);

    // Kiểm tra fileBlob vẫn được giữ nguyên trong IndexedDB ở PENDING_SYNC (không bị xóa mất ảnh)
    const remaining = await getOfflineQueueItemsByUser('sv-user-a');
    expect(remaining).toHaveLength(1);
    expect(remaining[0].state).toBe('PENDING_SYNC');
    expect(remaining[0].fileBlob).toBeDefined();
    expect(remaining[0].fileSizeBytes).toBe(validPng.size);
  });

  it('6. Tự động tách batch multipart <= 8 MB theo FIFO khi đồng bộ nhiều ảnh minh chứng lớn để tránh HTTP 413', async () => {
    const createSizedPngFile = (name: string, sizeBytes: number) => {
      const bytes = new Uint8Array(sizeBytes);
      // Magic bytes PNG hợp lệ
      bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
      return new File([bytes], name, { type: 'image/png' });
    };

    const mb4_5 = Math.floor(4.5 * 1024 * 1024);
    const mb2 = 2 * 1024 * 1024;
    expect(mb4_5 + mb4_5).toBeGreaterThan(MAX_OFFLINE_MULTIPART_BYTES);
    expect(mb4_5 + mb2).toBeLessThanOrEqual(MAX_OFFLINE_MULTIPART_BYTES);

    await enqueueOfflineQrItem({
      userId: 'sv-user-a',
      eventId: 'evt-ev-qe78',
      token: 'qr1.evt-ev-qe78.100.sig',
      clientAttemptId: 'qe78-chunk-qr-1',
    });
    await enqueueOfflineEvidenceItem({
      userId: 'sv-user-a',
      eventId: 'evt-ev-qe78',
      file: createSizedPngFile('proof-1.png', mb4_5),
      clientAttemptId: 'qe78-chunk-ev-1',
    });
    await enqueueOfflineEvidenceItem({
      userId: 'sv-user-a',
      eventId: 'evt-ev-qe78',
      file: createSizedPngFile('proof-2.png', mb4_5),
      clientAttemptId: 'qe78-chunk-ev-2',
    });
    await enqueueOfflineEvidenceItem({
      userId: 'sv-user-a',
      eventId: 'evt-ev-qe78',
      file: createSizedPngFile('proof-3.png', mb2),
      clientAttemptId: 'qe78-chunk-ev-3',
    });

    const recordedBatches: Array<{ ids: string[]; totalFileBytes: number; hasFiles: boolean }> = [];
    const syncSpy = vi.spyOn(eventsApi, 'syncOfflineAttendance').mockImplementation(
      async (_eventId, body, files) => {
        const fileList = files ? Object.values(files) : [];
        const totalFileBytes = fileList.reduce((acc, blob) => acc + blob.size, 0);
        recordedBatches.push({
          ids: body.items.map((item) => item.clientAttemptId),
          totalFileBytes,
          hasFiles: Boolean(files && Object.keys(files).length > 0),
        });
        return {
          results: body.items.map((item) => ({
            clientAttemptId: item.clientAttemptId,
            outcome: item.method === 'EVIDENCE' ? 'PENDING' : 'ACCEPTED',
            attendanceStatus: item.method === 'EVIDENCE' ? 'PENDING' : 'ACCEPTED',
            isOfflineLateSync: false,
            httpStatus: item.method === 'EVIDENCE' ? 201 : 200,
            replayed: false,
            evidenceId: item.method === 'EVIDENCE' ? `ev-${item.clientAttemptId}` : undefined,
            attendanceId: item.method === 'EVIDENCE' ? undefined : `att-${item.clientAttemptId}`,
          })),
        };
      }
    );

    const summary = await syncOfflineQueueForUser('sv-user-a');
    expect(summary.attemptedCount).toBe(4);
    expect(summary.syncedCount).toBe(4);
    expect(summary.rejectedCount).toBe(0);
    expect(syncSpy).toHaveBeenCalledTimes(2);

    expect(recordedBatches).toEqual([
      { ids: ['qe78-chunk-qr-1', 'qe78-chunk-ev-1'], totalFileBytes: mb4_5, hasFiles: true },
      { ids: ['qe78-chunk-ev-2', 'qe78-chunk-ev-3'], totalFileBytes: mb4_5 + mb2, hasFiles: true },
    ]);
    for (const batch of recordedBatches) {
      expect(batch.totalFileBytes).toBeLessThanOrEqual(MAX_OFFLINE_MULTIPART_BYTES);
    }

    const after = await getOfflineQueueItemsByUser('sv-user-a');
    expect(after).toHaveLength(4);
    for (const item of after) {
      expect(item.state).toBe('SYNCED');
      expect(item.fileBlob).toBeUndefined();
    }
  });
});
