import React, { useCallback, useState, useEffect, useRef } from 'react';
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiErrorException } from '../../api/client';
import { checkInQr, checkInGps, fetchMyAttendance } from '../../api/events';
import { SecureEvidenceImage } from '../evidence/SecureEvidenceImage';
import { Button } from '../../components/Button';
import { ErrorBanner } from '../../components/ErrorBanner';
import { StatusBadge } from '../../components/StatusBadge';
import {
  QrCode,
  Camera,
  CheckCircle2,
  AlertCircle,
  KeyRound,
  Clock,
  ShieldAlert,
  MapPin,
  LocateFixed,
  ImagePlus,
  Hourglass,
  XCircle,
  RefreshCw,
  Users,
  CloudUpload,
} from 'lucide-react';
import { Html5QrcodeScanner } from 'html5-qrcode';
import { formatDateTime } from '../../lib/time';
import { createIdempotencyKey } from '../../lib/idempotency';
import type { EventDetail, AttendanceErrorDetails, GpsCheckInRequest } from '../events/types';
import {
  DEFAULT_GPS_RADIUS_METERS,
  GeolocationAcquisitionError,
  formatDistanceMeters,
  requestCurrentGpsPosition,
} from './gpsUtils';
import { GeoPermissionPrompt, type GeoPermissionState } from './GeoPermissionPrompt';
import { ImageUploader } from '../evidence/ImageUploader';
import { PROXY_EVIDENCE_MUTATION_KEY, ProxyEvidenceUploader, type PendingProxySubmission } from '../evidence/ProxyEvidenceUploader';
import { EventOfflineQueuePanel } from './offline/EventOfflineQueuePanel';
import { isIndexedDbAvailable } from './offline/offlineQueueDb';
import { enqueueOfflineGpsItem, enqueueOfflineQrItem } from './offline/offlineSyncEngine';
import { OfflineQueueStorageError } from './offline/types';
import {
  hasStoredAccessToken,
  readOnlineStatus,
  readStoredSessionUserId,
  useOfflineQueue,
} from './offline/useOfflineQueue';

export interface AttendanceSlotProps {
  eventId: string;
  event?: EventDetail;
  onCheckedIn?: () => void;
}

interface GpsSubmission {
  payload: GpsCheckInRequest;
  idempotencyKey: string;
}

interface QrSubmission {
  token: string;
  idempotencyKey: string;
}

const DEFAULT_EVIDENCE_WINDOW_MS = 24 * 60 * 60 * 1000;

export const AttendanceSlot: React.FC<AttendanceSlotProps> = ({ eventId, event, onCheckedIn }) => {
  const queryClient = useQueryClient();
  const isGpsMethod = event?.attendanceMethod === 'GPS';
  const isEvidenceMethod = event?.attendanceMethod === 'EVIDENCE';
  const [manualToken, setManualToken] = useState('');
  const [checkInError, setCheckInError] = useState<string | GeolocationAcquisitionError | null>(null);
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const [geoPermissionOverride, setGeoPermissionOverride] = useState<GeoPermissionState | null>(null);
  const [lastPosition, setLastPosition] = useState<GpsCheckInRequest | null>(null);
  const [pendingGpsSubmission, setPendingGpsSubmission] = useState<GpsSubmission | null>(null);
  const [pendingQrSubmission, setPendingQrSubmission] = useState<QrSubmission | null>(null);
  const [pendingProxyByEvent, setPendingProxyByEvent] = useState<
    Record<string, PendingProxySubmission | null>
  >({});
  const [hasSubmittedProxyByEvent, setHasSubmittedProxyByEvent] = useState<
    Record<string, boolean>
  >({});
  const [showFallbackEvidence, setShowFallbackEvidence] = useState(false);
  const [showProxyEvidence, setShowProxyEvidence] = useState(false);

  const pendingProxySubmission = pendingProxyByEvent[eventId] ?? null;
  const hasSubmittedProxy = hasSubmittedProxyByEvent[eventId] ?? false;
  const isSubmittingProxy = useIsMutating({ mutationKey: [PROXY_EVIDENCE_MUTATION_KEY, eventId] }) > 0;
  const setPendingProxySubmission = useCallback(
    (next: PendingProxySubmission | null) => {
      setPendingProxyByEvent((prev) => ({ ...prev, [eventId]: next }));
    },
    [eventId]
  );
  const markProxySubmitted = useCallback(() => {
    setHasSubmittedProxyByEvent((prev) => ({ ...prev, [eventId]: true }));
  }, [eventId]);
  const clearProxySubmitted = useCallback(() => {
    setHasSubmittedProxyByEvent((prev) => ({ ...prev, [eventId]: false }));
  }, [eventId]);
  const isSubmitterRegistered = event?.myRegistrationStatus === 'REGISTERED';
  const [localPendingEvidence, setLocalPendingEvidence] = useState<{
    evidenceId: string;
    submittedAt: string;
    atQueryUpdatedAt: number;
  } | null>(null);
  const [acceptedDistanceInfo, setAcceptedDistanceInfo] = useState<{
    distanceMeters: number;
    allowedRadiusMeters: number;
  } | null>(null);
  const [localAcceptedAt, setLocalAcceptedAt] = useState<string | null>(null);
  const [localAttemptCount, setLocalAttemptCount] = useState<number | null>(null);
  const [localMaxAttempts, setLocalMaxAttempts] = useState<number | null>(null);
  const [localCanRetry, setLocalCanRetry] = useState<boolean | null>(null);
  const [offlineNotice, setOfflineNotice] = useState<string | null>(null);
  const [isQueueingOffline, setIsQueueingOffline] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const scannerRef = useRef<Html5QrcodeScanner | null>(null);
  const isMountedRef = useRef(false);
  const gpsInFlightRef = useRef(false);

  const currentUserId = readStoredSessionUserId();
  const isAllowOfflineSync = event?.allowOfflineSync !== false;
  const eventTitle = event?.title;
  const offlineQueue = useOfflineQueue({
    userId: currentUserId,
    eventId,
    enableAutoSync: false,
    canSync: hasStoredAccessToken(),
    onSyncCompleted: (summary) => {
      if (summary.syncedCount > 0 && onCheckedIn) {
        onCheckedIn();
      }
    },
  });

  useEffect(() => {
    isMountedRef.current = true;
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 30_000);
    return () => {
      isMountedRef.current = false;
      clearInterval(timer);
    };
  }, []);

  const handleGeoPermissionChange = useCallback(() => {
    setGeoPermissionOverride(null);
    setCheckInError((error) => (
      error instanceof GeolocationAcquisitionError && error.code === 1 ? null : error
    ));
  }, []);

  // Khôi phục trạng thái đã điểm danh & số lần thử từ server khi tải lại trang (F5) (BUG-09 / QE-98)
  const {
    data: myAttendance,
    dataUpdatedAt: myAttendanceUpdatedAt,
    isLoading: isLoadingMyAttendance,
  } = useQuery({
    queryKey: ['my-attendance', eventId],
    queryFn: () => fetchMyAttendance(eventId),
    enabled: Boolean(eventId) && typeof fetchMyAttendance === 'function',
    retry: false,
  });

  const acceptedAt =
    localAcceptedAt ?? (myAttendance?.status === 'ACCEPTED' ? (myAttendance.acceptedAt ?? null) : null);
  const hasActiveOptimisticPending =
    localPendingEvidence !== null && myAttendanceUpdatedAt <= localPendingEvidence.atQueryUpdatedAt;
  const isPendingEvidence =
    !acceptedAt && (myAttendance?.status === 'PENDING' || hasActiveOptimisticPending);
  const pendingSubmittedAt =
    myAttendance?.status === 'PENDING'
      ? (myAttendance.submittedAt ?? localPendingEvidence?.submittedAt ?? null)
      : hasActiveOptimisticPending
        ? localPendingEvidence.submittedAt
        : null;
  const isRejectedEvidence =
    !acceptedAt && !isPendingEvidence && myAttendance?.status === 'REJECTED';
  const rejectedReason = isRejectedEvidence ? myAttendance?.rejectionReason ?? null : null;
  // QE-162: ảnh SV đã nộp, chỉ tải qua API proxy khi SV chủ động bấm xem
  const ownEvidenceId = resolveOwnEvidenceId({
    showsEvidence: isPendingEvidence || isRejectedEvidence,
    hasActiveOptimisticPending,
    localEvidenceId: localPendingEvidence?.evidenceId,
    serverEvidenceId: myAttendance?.evidenceId,
  });

  const maxAttempts = localMaxAttempts ?? myAttendance?.maxAttempts ?? 3;
  const attemptCount = Math.max(localAttemptCount ?? 0, myAttendance?.attemptCount ?? 0);
  const canRetry =
    myAttendance?.canRetry === false
      ? false
      : localCanRetry !== null
        ? localCanRetry
        : myAttendance
          ? myAttendance.canRetry
          : true;

  const isLimitReached = !acceptedAt && (!canRetry || attemptCount >= maxAttempts);
  const allowedRadiusMeters = event?.allowedRadiusMeters ?? DEFAULT_GPS_RADIUS_METERS;
  const isGpsConfigured =
    !isGpsMethod ||
    event?.allowedRadiusMeters != null ||
    (event?.gpsLat != null && event?.gpsLng != null);

  const effectiveEvidenceDeadlineIso = (() => {
    if (event?.evidenceDeadline) return event.evidenceDeadline;
    if (!event?.attendanceCloseAt) return null;
    const closeMs = Date.parse(event.attendanceCloseAt);
    if (Number.isNaN(closeMs)) return null;
    return new Date(closeMs + DEFAULT_EVIDENCE_WINDOW_MS).toISOString();
  })();

  const isWithinEvidenceDeadline = (() => {
    if (!event?.attendanceOpenAt || !effectiveEvidenceDeadlineIso) return Boolean(event?.attendanceOpen);
    const openMs = Date.parse(event.attendanceOpenAt);
    const deadlineMs = Date.parse(effectiveEvidenceDeadlineIso);
    if (Number.isNaN(openMs) || Number.isNaN(deadlineMs)) return Boolean(event?.attendanceOpen);
    if (nowMs > deadlineMs) return false;
    return nowMs >= openMs || Boolean(event?.attendanceOpen);
  })();
  const isEvidenceWindowOpen = Boolean(event?.attendanceOpen) || isWithinEvidenceDeadline;

  const handleCheckInError = (err: unknown) => {
    const apiError = err instanceof ApiErrorException ? err.apiError : undefined;
    const code = apiError?.code ?? (err instanceof Error ? err.message : undefined);
    let msg = apiError?.message || 'Điểm danh không thành công.';

    const details: AttendanceErrorDetails | undefined = apiError?.details;
    if (details) {
      if (typeof details.attemptCount === 'number') {
        setLocalAttemptCount(details.attemptCount);
      }
      if (typeof details.maxAttempts === 'number') {
        setLocalMaxAttempts(details.maxAttempts);
      }
      if (typeof details.canRetry === 'boolean') {
        setLocalCanRetry(details.canRetry);
      }
    }

    if (code === 'ALREADY_CHECKED_IN') {
      msg = 'Bạn đã điểm danh sự kiện này rồi.';
    } else if (code === 'ATTEMPT_LIMIT_REACHED') {
      msg = `Bạn đã vượt quá số lần thử điểm danh cho phép (tối đa ${maxAttempts} lần). Vui lòng liên hệ Ban tổ chức.`;
      setLocalAttemptCount(maxAttempts);
      setLocalCanRetry(false);
      setIsScannerOpen(false);
    } else if (code === 'GPS_OUT_OF_RANGE') {
      const targetRadius =
        typeof details?.allowedRadiusMeters === 'number'
          ? details.allowedRadiusMeters
          : allowedRadiusMeters;
      const distText =
        typeof details?.distanceMeters === 'number'
          ? formatDistanceMeters(details.distanceMeters, targetRadius, true)
          : null;
      const remainingText =
        typeof details?.remainingAttempts === 'number'
          ? details.remainingAttempts > 0
            ? ` Còn ${details.remainingAttempts} lượt thử.`
            : ' Bạn đã dùng hết lượt thử.'
          : '';
      msg = distText
        ? `Vị trí hiện tại của bạn cách tâm sự kiện ${distText}, vượt quá bán kính cho phép (${targetRadius} m).${remainingText}`
        : `Vị trí hiện tại của bạn nằm ngoài bán kính điểm danh (${targetRadius} m).${remainingText}`;
    } else if (code === 'GPS_NOT_CONFIGURED') {
      msg = 'Sự kiện chưa được cấu hình tọa độ điểm danh GPS. Vui lòng liên hệ Ban tổ chức.';
    } else if (isGpsMethod && code === 'VALIDATION_FAILED') {
      msg = details?.reason === 'IDEMPOTENCY_PAYLOAD_MISMATCH'
        ? 'Yêu cầu trước có dữ liệu vị trí khác. Vui lòng lấy lại vị trí để gửi yêu cầu điểm danh mới.'
        : 'Vị trí GPS gửi lên không hợp lệ. Vui lòng lấy lại vị trí và thử lại.';
    } else if (code === 'QR_EXPIRED') {
      msg = `Mã QR đã hết hạn (xoay vòng ${event?.qrRotationSeconds ?? 10} giây). Vui lòng quét lại mã đang hiển thị.`;
    } else if (code === 'QR_BAD_SIGNATURE' || code === 'QR_MALFORMED') {
      msg = 'Mã QR không hợp lệ hoặc chữ ký bảo mật sai lệch.';
    } else if (code === 'QR_WRONG_EVENT') {
      msg = 'Mã QR không thuộc sự kiện này.';
    } else if (code === 'ATTENDANCE_NOT_OPEN') {
      msg = 'Chưa đến hoặc đã hết thời gian mở cửa sổ điểm danh.';
    } else if (code === 'EVENT_NOT_PUBLISHED') {
      msg = 'Sự kiện chưa được công bố.';
    } else if (code === 'NOT_REGISTERED') {
      msg = 'Bạn chưa đăng ký giữ chỗ sự kiện này nên không thể điểm danh.';
    }

    queryClient.invalidateQueries({ queryKey: ['my-attendance', eventId] });
    setCheckInError(msg);
  };

  const checkInMutation = useMutation({
    mutationFn: ({ token, idempotencyKey }: QrSubmission) =>
      checkInQr(eventId, token.trim(), idempotencyKey),
    onSuccess: (data) => {
      setCheckInError(null);
      setPendingQrSubmission(null);
      setLocalPendingEvidence(null);
      setLocalAcceptedAt(data.acceptedAt);
      setIsScannerOpen(false);
      queryClient.invalidateQueries({ queryKey: ['my-attendance', eventId] });
      queryClient.invalidateQueries({ queryKey: ['history'] });
      queryClient.invalidateQueries({ queryKey: ['event', eventId] });
      if (onCheckedIn) onCheckedIn();
    },
    onError: (err: unknown, submission) => {
      const status = err instanceof ApiErrorException ? err.status : undefined;
      if (status !== undefined && status >= 400 && status < 500) {
        setPendingQrSubmission(null);
        handleCheckInError(err);
        return;
      }
      setPendingQrSubmission(submission);
      const message =
        status === undefined
          ? 'Mất kết nối mạng khi gửi mã QR điểm danh.'
          : 'Máy chủ chưa xác nhận yêu cầu điểm danh QR.';
      setCheckInError(`${message} Bấm “Gửi lại yêu cầu trước” để gửi lại mã đã quét.`);
    },
  });

  const queueQrOffline = useCallback(
    async (trimmedToken: string) => {
      if (!isAllowOfflineSync) {
        setOfflineNotice(null);
        setCheckInError('Sự kiện này không cho phép điểm danh ngoại tuyến.');
        return;
      }
      if (!currentUserId) {
        setOfflineNotice(null);
        setCheckInError('Không xác định được tài khoản sinh viên. Chưa lưu được lượt quét ngoại tuyến.');
        return;
      }
      setIsQueueingOffline(true);
      setOfflineNotice(null);
      setCheckInError(null);
      try {
        await enqueueOfflineQrItem({
          userId: currentUserId,
          eventId,
          eventTitle,
          token: trimmedToken,
        });
        if (!isMountedRef.current) return;
        setPendingQrSubmission(null);
        setManualToken('');
        setOfflineNotice('Đã lưu lượt quét QR vào hàng đợi ngoại tuyến — Chờ đồng bộ khi có mạng.');
      } catch (err: unknown) {
        if (!isMountedRef.current) return;
        const message =
          err instanceof OfflineQueueStorageError
            ? err.message
            : 'Chưa lưu được lượt quét QR vào bộ nhớ ngoại tuyến trên thiết bị.';
        setCheckInError(message);
      } finally {
        if (isMountedRef.current) {
          setIsQueueingOffline(false);
        }
      }
    },
    [currentUserId, eventId, eventTitle, isAllowOfflineSync]
  );

  const submitNewQrToken = useCallback(
    (rawToken: string) => {
      const trimmed = rawToken.trim();
      if (!trimmed) return;
      setCheckInError(null);
      setOfflineNotice(null);
      setPendingQrSubmission(null);
      if (!readOnlineStatus()) {
        void queueQrOffline(trimmed);
        return;
      }
      checkInMutation.mutate({ token: trimmed, idempotencyKey: createIdempotencyKey() });
    },
    [checkInMutation, queueQrOffline]
  );

  const handleRetryPendingQrCheckIn = () => {
    if (isQrRetryDisabled || !pendingQrSubmission) return;
    setCheckInError(null);
    checkInMutation.mutate(pendingQrSubmission);
  };

  const gpsCheckInMutation = useMutation({
    mutationFn: ({ payload, idempotencyKey }: GpsSubmission) => {
      if (!isMountedRef.current) throw new Error('Attendance view was closed.');
      return checkInGps(eventId, payload, idempotencyKey);
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['my-attendance', eventId] });
      queryClient.invalidateQueries({ queryKey: ['history'] });
      queryClient.invalidateQueries({ queryKey: ['event', eventId] });
      if (!isMountedRef.current) return;
      setCheckInError(null);
      setPendingGpsSubmission(null);
      setLocalPendingEvidence(null);
      setLocalAcceptedAt(data.acceptedAt);
      setAcceptedDistanceInfo({
        distanceMeters: data.distanceMeters,
        allowedRadiusMeters: data.allowedRadiusMeters,
      });
      if (onCheckedIn) onCheckedIn();
    },
    onError: (err: unknown, submission) => {
      if (!isMountedRef.current) return;
      const status = err instanceof ApiErrorException ? err.status : undefined;
      if (status !== undefined && status >= 400 && status < 500) {
        setPendingGpsSubmission(null);
        handleCheckInError(err);
        return;
      }
      setPendingGpsSubmission(submission);
      const message = status === undefined
        ? 'Mất kết nối mạng khi gửi điểm danh GPS.'
        : 'Máy chủ chưa xác nhận yêu cầu điểm danh GPS.';
      setCheckInError(`${message} Bấm “Gửi lại yêu cầu trước” để gửi lại vị trí đã lấy.`);
    },
    onSettled: () => {
      gpsInFlightRef.current = false;
    },
  });

  const queueGpsOffline = useCallback(
    async (coords: GpsCheckInRequest) => {
      if (!isAllowOfflineSync) {
        setOfflineNotice(null);
        setCheckInError('Sự kiện này không cho phép điểm danh ngoại tuyến.');
        return;
      }
      if (!currentUserId) {
        setOfflineNotice(null);
        setCheckInError('Không xác định được tài khoản sinh viên. Chưa lưu được vị trí GPS ngoại tuyến.');
        return;
      }
      setIsQueueingOffline(true);
      setOfflineNotice(null);
      setCheckInError(null);
      try {
        await enqueueOfflineGpsItem({
          userId: currentUserId,
          eventId,
          eventTitle,
          coords,
        });
        if (!isMountedRef.current) return;
        setPendingGpsSubmission(null);
        setOfflineNotice('Đã lưu vị trí GPS vào hàng đợi ngoại tuyến — Chờ đồng bộ khi có mạng.');
      } catch (err: unknown) {
        if (!isMountedRef.current) return;
        const message =
          err instanceof OfflineQueueStorageError
            ? err.message
            : 'Chưa lưu được vị trí GPS vào bộ nhớ ngoại tuyến trên thiết bị.';
        setCheckInError(message);
      } finally {
        if (isMountedRef.current) {
          setIsQueueingOffline(false);
        }
      }
    },
    [currentUserId, eventId, eventTitle, isAllowOfflineSync]
  );

  const handleGpsCheckIn = async () => {
    if (gpsInFlightRef.current || isActionDisabled || !isGpsConfigured) return;
    if (!readOnlineStatus() && !isAllowOfflineSync) {
      setOfflineNotice(null);
      setCheckInError('Sự kiện này không cho phép điểm danh ngoại tuyến.');
      return;
    }
    gpsInFlightRef.current = true;
    setCheckInError(null);
    setOfflineNotice(null);
    setIsLocating(true);
    let coords: GpsCheckInRequest;
    try {
      coords = await requestCurrentGpsPosition();
    } catch (err: unknown) {
      gpsInFlightRef.current = false;
      if (!isMountedRef.current) return;
      setIsLocating(false);
      if (err instanceof GeolocationAcquisitionError && err.code === 1) {
        setGeoPermissionOverride('denied');
      }
      setCheckInError(err instanceof GeolocationAcquisitionError
        ? err
        : 'Không thể lấy vị trí GPS từ thiết bị.');
      return;
    }
    if (!isMountedRef.current) return;
    setGeoPermissionOverride('granted');
    setLastPosition(coords);
    setPendingGpsSubmission(null);
    setIsLocating(false);
    if (!readOnlineStatus()) {
      try {
        await queueGpsOffline(coords);
      } finally {
        gpsInFlightRef.current = false;
      }
      return;
    }
    gpsCheckInMutation.mutate({ payload: coords, idempotencyKey: createIdempotencyKey() });
  };

  const handleRetryPendingGpsCheckIn = () => {
    if (gpsInFlightRef.current || isGpsRetryDisabled || !pendingGpsSubmission) return;
    gpsInFlightRef.current = true;
    setCheckInError(null);
    gpsCheckInMutation.mutate(pendingGpsSubmission);
  };

  const submitNewQrTokenRef = useRef(submitNewQrToken);
  useEffect(() => {
    submitNewQrTokenRef.current = submitNewQrToken;
  });

  useEffect(() => {
    if (!isGpsMethod && !isEvidenceMethod && isScannerOpen) {
      const scanner = new Html5QrcodeScanner(
        'qr-reader-container',
        { fps: 10, qrbox: { width: 250, height: 250 } },
        false
      );
      scannerRef.current = scanner;

      scanner.render(
        (decodedText) => {
          if (decodedText) {
            scanner.clear().catch(console.error);
            setIsScannerOpen(false);
            submitNewQrTokenRef.current(decodedText);
          }
        },
        () => {
          // Ignore scanning frames without QR
        }
      );

      return () => {
        scanner.clear().catch(() => {});
      };
    }
  }, [isGpsMethod, isEvidenceMethod, isScannerOpen]);

  const isAttendanceOpen = event?.attendanceOpen ?? false;
  const isPending = checkInMutation.isPending || gpsCheckInMutation.isPending || isLocating || isQueueingOffline;
  const isActionDisabled = isPending || isLimitReached || !isAttendanceOpen;
  const isQrRetryDisabled = isPending;
  const isGpsRetryDisabled = isPending || !isGpsConfigured;
  const hasPendingAutomaticRetry = Boolean(pendingQrSubmission || pendingGpsSubmission);

  // Khi cổng vừa đóng trong lúc đang có yêu cầu retry treo, tự đọc lại /attendance/me để đối chiếu trạng thái thật trên server
  useEffect(() => {
    if (!isAttendanceOpen && hasPendingAutomaticRetry && !acceptedAt) {
      void queryClient.invalidateQueries({ queryKey: ['my-attendance', eventId] });
    }
  }, [isAttendanceOpen, hasPendingAutomaticRetry, acceptedAt, queryClient, eventId]);
  const errorMessage = checkInError instanceof GeolocationAcquisitionError
    ? checkInError.message
    : checkInError;

  return (
    <div className="bg-slate-50 rounded-xl border border-slate-200 p-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-teal-100 flex items-center justify-center text-teal-600">
            {isEvidenceMethod ? (
              <ImagePlus className="w-5 h-5" />
            ) : isGpsMethod ? (
              <MapPin className="w-5 h-5" />
            ) : (
              <QrCode className="w-5 h-5" />
            )}
          </div>
          <div>
            <h3 className="font-semibold text-slate-900">
              {isEvidenceMethod
                ? 'Điểm danh sự kiện (Ảnh minh chứng)'
                : isGpsMethod
                  ? 'Điểm danh sự kiện (GPS)'
                  : 'Điểm danh sự kiện (QR Động)'}
            </h3>
            <p className="text-xs text-slate-500">
              {isEvidenceMethod
                ? 'Tải lên ảnh minh chứng tham dự (JPEG/PNG dưới 5 MB) để Ban cán sự lớp xác nhận.'
                : isGpsMethod
                  ? `Xác nhận vị trí hiện tại của bạn nằm trong bán kính cho phép (${allowedRadiusMeters} m) của sự kiện.`
                  : 'Quét mã QR do Ban tổ chức hiển thị trên máy chiếu để xác nhận tham dự.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          {/* Badge đếm lượt xác nhận theo Figma */}
          {!acceptedAt && !isEvidenceMethod && (
            <div
              data-testid="attempt-counter-badge"
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                isLimitReached
                  ? 'bg-rose-50 border-rose-200 text-rose-700'
                  : attemptCount > 0
                    ? 'bg-amber-50 border-amber-200 text-amber-700'
                    : 'bg-slate-100 border-slate-200 text-slate-600'
              }`}
            >
              <span>Lượt gửi xác nhận: {attemptCount}/{maxAttempts}</span>
              {isLimitReached && (
                <span className="text-[10px] font-bold text-rose-600 uppercase tracking-wide">(Đã hết lượt)</span>
              )}
            </div>
          )}

          {acceptedAt ? (
            <StatusBadge status="ACCEPTED" />
          ) : isPendingEvidence ? (
            <StatusBadge status="PENDING" />
          ) : isRejectedEvidence ? (
            <StatusBadge status="REJECTED" />
          ) : (
            <div className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-slate-400" />
              <span>
                Cửa sổ:{' '}
                {event?.attendanceOpenAt && event?.attendanceCloseAt
                  ? `${formatDateTime(event.attendanceOpenAt)} - ${formatDateTime(event.attendanceCloseAt)}`
                  : 'Theo lịch Ban tổ chức'}
              </span>
            </div>
          )}
        </div>
      </div>

      {errorMessage && (
        <div className="mb-4">
          <ErrorBanner message={errorMessage} onDismiss={() => setCheckInError(null)} />
        </div>
      )}

      {offlineNotice && (
        <div
          role="status"
          data-testid="offline-saved-notice"
          className="mb-4 bg-sky-50 border border-sky-200 text-sky-900 rounded-lg p-3 text-xs sm:text-sm flex items-start gap-2.5"
        >
          <CloudUpload className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{offlineNotice}</span>
        </div>
      )}

      {offlineQueue.items.length > 0 && (
        <div className="mb-4">
          <EventOfflineQueuePanel
            items={offlineQueue.items}
            isOnline={offlineQueue.isOnline}
            isSyncing={offlineQueue.isSyncing}
            onSyncNow={() => void offlineQueue.syncNow()}
            onDismissItem={(id) => void offlineQueue.dismissItem(id)}
          />
        </div>
      )}

      {acceptedAt ? (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg p-4 flex items-start gap-3">
          <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" />
          <div>
            <h4 className="font-semibold text-emerald-900">Điểm danh thành công!</h4>
            <p className="text-sm text-emerald-700 mt-0.5">
              Thời gian xác nhận: {formatDateTime(acceptedAt)}. Bạn đã được ghi nhận tích lũy điểm rèn luyện.
            </p>
            {acceptedDistanceInfo && (
              <p className="text-xs text-emerald-700 mt-1" data-testid="gps-accepted-distance">
                Khoảng cách xác thực:{' '}
                {formatDistanceMeters(
                  acceptedDistanceInfo.distanceMeters,
                  acceptedDistanceInfo.allowedRadiusMeters,
                  false
                )}{' '}
                / {acceptedDistanceInfo.allowedRadiusMeters} m cho phép.
              </p>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {isPendingEvidence && (
            <div
              data-testid="evidence-pending-card"
              className="bg-amber-50 border border-amber-200 text-amber-900 rounded-lg p-4 flex items-start gap-3"
            >
              <Hourglass className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="text-xs sm:text-sm">
                <div className="flex items-center gap-2 flex-wrap">
                  <h4 className="font-semibold text-amber-900">Đã nộp. Đang chờ Ban cán sự duyệt</h4>
                  {myAttendance?.isProxy && (
                    <span
                      data-testid="attendance-proxy-badge"
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200"
                    >
                      <Users className="w-3 h-3" aria-hidden="true" />
                      Điểm danh thay
                    </span>
                  )}
                </div>
                <p className="text-amber-800 mt-0.5">
                  Hồ sơ minh chứng đang ở trạng thái <strong>Chờ duyệt (PENDING)</strong> — chưa được tính là đã điểm danh cho đến khi Ban cán sự phê duyệt.
                  {pendingSubmittedAt ? ` Thời điểm nộp: ${formatDateTime(pendingSubmittedAt)}.` : ''}
                </p>
                {ownEvidenceId && <OwnEvidenceToggle evidenceId={ownEvidenceId} />}
              </div>
            </div>
          )}

          {isRejectedEvidence && (
            <div
              data-testid="evidence-rejected-card"
              className="bg-rose-50 border border-rose-200 text-rose-900 rounded-lg p-4 flex items-start gap-3"
            >
              <XCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="text-xs sm:text-sm">
                <h4 className="font-semibold text-rose-900">Minh chứng trước đó đã bị từ chối</h4>
                {rejectedReason && (
                  <p className="text-rose-800 mt-0.5">
                    <strong>Lý do:</strong> {rejectedReason}
                  </p>
                )}
                <p className="text-rose-700 mt-1">
                  {isEvidenceWindowOpen
                    ? 'Bạn có thể nộp lại ảnh minh chứng rõ nét hơn trong thời hạn cho phép hoặc gửi khiếu nại.'
                    : 'Đã quá hạn nộp minh chứng. Bạn có thể gửi khiếu nại nếu cần xem xét lại.'}
                </p>
                {ownEvidenceId && <OwnEvidenceToggle evidenceId={ownEvidenceId} />}
              </div>
            </div>
          )}

          {/* Cảnh báo khi vượt quá hạn ngạch 3 lần thử */}
          {!isEvidenceMethod && isLimitReached ? (
            <div className="flex items-start gap-2.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-lg p-3 text-xs sm:text-sm">
              <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-rose-900">Đã khóa chức năng điểm danh tự động</p>
                <p className="text-rose-700 mt-0.5">
                  {isGpsMethod
                    ? `Bạn đã sử dụng hết ${maxAttempts}/${maxAttempts} lần thử điểm danh GPS. Vui lòng nộp ảnh minh chứng dự phòng hoặc gặp Ban tổ chức tại bàn điều phối để được hỗ trợ điểm danh ngoại lệ.`
                    : `Bạn đã sử dụng hết ${maxAttempts}/${maxAttempts} lần thử quét mã QR. Vui lòng nộp ảnh minh chứng dự phòng hoặc gặp Ban tổ chức tại bàn điều phối để được hỗ trợ điểm danh ngoại lệ.`}
                </p>
              </div>
            </div>
          ) : !isEvidenceMethod && !isAttendanceOpen ? (
            <div className="flex items-center gap-2 bg-amber-50 border border-amber-200 text-amber-800 rounded-lg p-3 text-xs sm:text-sm">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>Chưa đến hoặc đã hết giờ mở điểm danh cho sự kiện này.</span>
            </div>
          ) : isGpsMethod && !isGpsConfigured ? (
            <div className="flex items-center gap-2 bg-amber-50 border border-amber-200 text-amber-800 rounded-lg p-3 text-xs sm:text-sm">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>Sự kiện chưa được cấu hình tọa độ tâm GPS. Vui lòng liên hệ Ban tổ chức.</span>
            </div>
          ) : null}

          {isEvidenceMethod ? (
            <div className="space-y-3" data-testid="evidence-primary-panel">
              {!isEvidenceWindowOpen && !isPendingEvidence && (
                <div className="flex items-center gap-2 bg-amber-50 border border-amber-200 text-amber-800 rounded-lg p-3 text-xs sm:text-sm">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>Chưa đến giờ mở hoặc đã quá thời hạn nộp minh chứng cho sự kiện này.</span>
                </div>
              )}
              {effectiveEvidenceDeadlineIso && (
                <p className="text-xs text-slate-600" data-testid="evidence-deadline-info">
                  <strong>Hạn nộp minh chứng:</strong> {formatDateTime(effectiveEvidenceDeadlineIso)}
                </p>
              )}
              {!isPendingEvidence && (
                <ImageUploader
                  eventId={eventId}
                  eventTitle={event?.title}
                  allowOfflineSync={isAllowOfflineSync}
                  disabled={!isEvidenceWindowOpen || isLoadingMyAttendance}
                  onSubmitted={(res) => {
                    setLocalPendingEvidence({
                      evidenceId: res.evidenceId,
                      submittedAt: new Date().toISOString(),
                      atQueryUpdatedAt: myAttendanceUpdatedAt,
                    });
                  }}
                />
              )}
            </div>
          ) : isGpsMethod ? (
            <div className="space-y-3" data-testid="gps-attendance-panel">
              {!offlineQueue.isOnline && !isLimitReached && isAttendanceOpen && isGpsConfigured && (
                <div
                  role="status"
                  data-testid="gps-offline-mode-banner"
                  className={`rounded-lg border p-3 text-xs flex items-start gap-2.5 ${
                    isAllowOfflineSync
                      ? 'bg-amber-50 border-amber-200 text-amber-900'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                >
                  <CloudUpload className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    {isAllowOfflineSync
                      ? 'Đang mất kết nối mạng: tọa độ GPS và thời điểm ghi nhận sẽ được lưu tạm kèm mã kiểm tra toàn vẹn (Chờ đồng bộ) và chỉ xác nhận Đã điểm danh sau khi máy chủ kiểm tra bán kính lúc có mạng trở lại.'
                      : 'Đang mất kết nối mạng và sự kiện này không cho phép lưu điểm danh GPS ngoại tuyến.'}
                  </span>
                </div>
              )}

              {!isLimitReached && isAttendanceOpen && isGpsConfigured && (
                <GeoPermissionPrompt
                  forcedState={geoPermissionOverride}
                  onPermissionChange={handleGeoPermissionChange}
                />
              )}

              {isGpsConfigured && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 bg-white border border-slate-200 rounded-lg px-3.5 py-2.5">
                  <span>
                    <strong>Bán kính điểm danh cho phép:</strong> {allowedRadiusMeters} m xung quanh địa điểm sự kiện
                  </span>
                </div>
              )}

              <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3">
                {pendingGpsSubmission ? (
                  <>
                    <Button
                      variant="primary"
                      icon={<LocateFixed className="w-4 h-4" />}
                      onClick={handleRetryPendingGpsCheckIn}
                      disabled={isGpsRetryDisabled}
                      loading={gpsCheckInMutation.isPending}
                    >
                      {gpsCheckInMutation.isPending
                        ? 'Đang gửi lại yêu cầu...'
                        : 'Gửi lại yêu cầu trước'}
                    </Button>
                    <Button
                      variant="outline"
                      onClick={handleGpsCheckIn}
                      disabled={isActionDisabled || !isGpsConfigured}
                      loading={isLocating}
                    >
                      {isLocating ? 'Đang lấy vị trí mới...' : 'Lấy vị trí mới'}
                    </Button>
                    {isAllowOfflineSync && currentUserId && isIndexedDbAvailable() && (
                      <Button
                        type="button"
                        variant="ghost"
                        icon={<CloudUpload className="w-4 h-4" />}
                        onClick={() => void queueGpsOffline(pendingGpsSubmission.payload)}
                        disabled={isPending}
                      >
                        Lưu chờ đồng bộ
                      </Button>
                    )}
                  </>
                ) : (
                  <Button
                    variant="primary"
                    icon={<LocateFixed className="w-4 h-4" />}
                    onClick={handleGpsCheckIn}
                    disabled={isActionDisabled || !isGpsConfigured}
                    loading={isLocating || gpsCheckInMutation.isPending}
                  >
                    {isLocating
                      ? 'Đang lấy vị trí GPS...'
                      : gpsCheckInMutation.isPending
                        ? 'Đang xác thực vị trí...'
                        : 'Lấy vị trí & Điểm danh GPS'}
                  </Button>
                )}

                {lastPosition && (
                  <div
                    data-testid="gps-last-reading"
                    className="text-xs text-slate-600 bg-white border border-slate-200 rounded-lg px-3 py-2"
                  >
                    Tọa độ vừa ghi nhận: {lastPosition.latitude.toFixed(6)},{' '}
                    {lastPosition.longitude.toFixed(6)} (sai số ±
                    {Math.round(lastPosition.accuracyMeters * 10) / 10} m)
                  </div>
                )}
              </div>

              <p className="text-xs text-slate-400">
                * Lưu ý bảo mật: Vị trí GPS được xác thực trực tiếp trên máy chủ. Tối đa {maxAttempts} lần thử ngoài phạm vi trước khi bị tạm khóa.
              </p>
            </div>
          ) : (
            <>
              {!offlineQueue.isOnline && isAttendanceOpen && !isLimitReached && (
                <div
                  role="status"
                  data-testid="qr-offline-mode-banner"
                  className={`rounded-lg border p-3 text-xs flex items-start gap-2.5 ${
                    isAllowOfflineSync
                      ? 'bg-amber-50 border-amber-200 text-amber-900'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                >
                  <CloudUpload className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    {isAllowOfflineSync
                      ? 'Đang mất kết nối mạng: mã QR bạn quét sẽ được lưu tạm vào hàng đợi ngoại tuyến (Chờ đồng bộ) và chỉ xác nhận Đã điểm danh sau khi máy chủ kiểm tra chữ ký lúc có mạng trở lại.'
                      : 'Đang mất kết nối mạng và sự kiện này không cho phép lưu điểm danh ngoại tuyến.'}
                  </span>
                </div>
              )}

              {/* Camera Scanner Container */}
              {isScannerOpen && !isLimitReached && (
                <div className="bg-white p-4 rounded-xl border border-slate-200">
                  <div id="qr-reader-container" className="w-full max-w-sm mx-auto" />
                  <div className="text-center mt-3">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        scannerRef.current?.clear().catch(() => {});
                        setIsScannerOpen(false);
                      }}
                    >
                      Đóng camera
                    </Button>
                  </div>
                </div>
              )}

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                {pendingQrSubmission && (
                  <>
                    <Button
                      type="button"
                      variant="primary"
                      icon={<RefreshCw className="w-4 h-4" />}
                      onClick={handleRetryPendingQrCheckIn}
                      disabled={isQrRetryDisabled}
                      loading={checkInMutation.isPending}
                    >
                      {checkInMutation.isPending ? 'Đang gửi lại...' : 'Gửi lại yêu cầu trước'}
                    </Button>
                    {isAllowOfflineSync && currentUserId && isIndexedDbAvailable() && (
                      <Button
                        type="button"
                        variant="ghost"
                        icon={<CloudUpload className="w-4 h-4" />}
                        onClick={() => void queueQrOffline(pendingQrSubmission.token)}
                        disabled={isPending}
                      >
                        Lưu chờ đồng bộ
                      </Button>
                    )}
                  </>
                )}

                <Button
                  variant={pendingQrSubmission ? 'outline' : 'primary'}
                  icon={<Camera className="w-4 h-4" />}
                  onClick={() => setIsScannerOpen((prev) => !prev)}
                  disabled={isActionDisabled}
                >
                  {isScannerOpen ? 'Tắt Camera Quét' : 'Quét mã QR bằng Camera'}
                </Button>

                <span className="text-xs text-slate-400 text-center sm:text-left">hoặc</span>

                {/* Manual Token Fallback */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (manualToken.trim() && !isActionDisabled) {
                      submitNewQrToken(manualToken);
                    }
                  }}
                  className="flex-1 flex gap-2"
                >
                  <div className="relative flex-1">
                    <KeyRound className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      placeholder={isLimitReached ? 'Chức năng đã bị khóa' : 'Dán chuỗi token dự phòng (qr1...)'}
                      value={manualToken}
                      onChange={(e) => setManualToken(e.target.value)}
                      disabled={isActionDisabled}
                      className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-teal-500 disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed"
                    />
                  </div>
                  <Button
                    variant="outline"
                    type="submit"
                    disabled={!manualToken.trim() || isActionDisabled}
                    loading={checkInMutation.isPending || isQueueingOffline}
                  >
                    Gửi mã
                  </Button>
                </form>
              </div>

              <p className="text-xs text-slate-400">
                * Lưu ý bảo mật: Mã QR tự động đổi sau mỗi {event?.qrRotationSeconds ?? 10} giây. Tối đa {maxAttempts} lần thử sai trước khi bị tạm khóa.
              </p>
            </>
          )}

          {/* Kênh nộp ảnh minh chứng dự phòng cho sự kiện QR / GPS */}
          {!isEvidenceMethod && !isPendingEvidence && isEvidenceWindowOpen && (
            <div className="border-t border-slate-200 pt-4 space-y-3" data-testid="evidence-fallback-section">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="text-xs text-slate-600">
                  <span className="font-semibold text-slate-800">Không thể quét QR/GPS?</span>{' '}
                  Bạn có thể nộp ảnh minh chứng để Ban cán sự duyệt
                  {effectiveEvidenceDeadlineIso ? ` (hạn đến ${formatDateTime(effectiveEvidenceDeadlineIso)})` : ''}.
                </div>
                {!(isLimitReached || !isAttendanceOpen) && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    icon={<ImagePlus className="w-4 h-4" />}
                    onClick={() => setShowFallbackEvidence((prev) => !prev)}
                  >
                    {showFallbackEvidence ? 'Ẩn nộp minh chứng' : 'Nộp ảnh minh chứng'}
                  </Button>
                )}
              </div>

              {(isLimitReached || !isAttendanceOpen || showFallbackEvidence) && (
                <ImageUploader
                  eventId={eventId}
                  eventTitle={event?.title}
                  allowOfflineSync={isAllowOfflineSync}
                  disabled={isLoadingMyAttendance}
                  onSubmitted={(res) => {
                    setLocalPendingEvidence({
                      evidenceId: res.evidenceId,
                      submittedAt: new Date().toISOString(),
                      atQueryUpdatedAt: myAttendanceUpdatedAt,
                    });
                    setShowFallbackEvidence(false);
                  }}
                />
              )}
            </div>
          )}
        </div>
      )}

      {/* Kênh nộp minh chứng hộ cho bạn cùng sự kiện (QE-19) — tôn trọng attendanceOpen khi đồng hồ chậm trước giờ mở, vẫn khóa khi quá evidenceDeadline & giữ retry/kết quả */}
      {(isWithinEvidenceDeadline || Boolean(pendingProxySubmission) || hasSubmittedProxy) && (
        <div
          className="border-t border-slate-200 mt-4 pt-4 space-y-3"
          data-testid="proxy-attendance-section"
        >
          {!isSubmitterRegistered && !pendingProxySubmission && !hasSubmittedProxy ? (
            <div
              data-testid="proxy-registration-required-notice"
              className="flex items-start gap-2.5 bg-slate-100 border border-slate-200 text-slate-700 rounded-lg p-3 text-xs"
            >
              <AlertCircle className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p className="font-semibold text-slate-800">Điểm danh hộ cho bạn (Proxy)</p>
                <p className="mt-0.5">
                  {event?.myRegistrationStatus === 'WAITING_LIST'
                    ? 'Bạn đang ở danh sách chờ (WAITING_LIST). Chỉ sinh viên đã có suất đăng ký chính thức (REGISTERED) mới được nộp ảnh minh chứng điểm danh hộ cho bạn.'
                    : 'Bạn chưa có suất đăng ký chính thức (REGISTERED) cho sự kiện này. Chỉ sinh viên đã đăng ký chính thức mới được nộp ảnh minh chứng điểm danh hộ cho bạn.'}
                </p>
              </div>
            </div>
          ) : (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="text-xs text-slate-600">
                  <span className="font-semibold text-slate-800">Bạn đi cùng bị hỏng hoặc hết pin điện thoại?</span>{' '}
                  Bạn có thể nộp ảnh minh chứng chụp chung để điểm danh thay cho bạn (luôn chờ Ban cán sự duyệt).
                  {pendingProxySubmission && !showProxyEvidence && (
                    <span className="ml-1.5 inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800">
                      Có yêu cầu đang chờ gửi lại
                    </span>
                  )}
                </div>
                {isWithinEvidenceDeadline && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    icon={<Users className="w-4 h-4" />}
                    onClick={() => setShowProxyEvidence((prev) => !prev)}
                  >
                    {showProxyEvidence ? 'Ẩn điểm danh hộ' : 'Điểm danh hộ cho bạn'}
                  </Button>
                )}
              </div>

              {(showProxyEvidence || isSubmittingProxy || hasSubmittedProxy || (!isWithinEvidenceDeadline && pendingProxySubmission)) && (
                <div hidden={!showProxyEvidence && isWithinEvidenceDeadline}>
                  <ProxyEvidenceUploader
                    key={eventId}
                    eventId={eventId}
                    canCreateNew={isWithinEvidenceDeadline && isSubmitterRegistered}
                    pendingSubmission={pendingProxySubmission}
                    onPendingSubmissionChange={setPendingProxySubmission}
                    onSubmitted={markProxySubmitted}
                    onResetSubmitted={clearProxySubmitted}
                  />
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};

/** QE-162: nút bật/tắt xem ảnh minh chứng đã nộp (tải qua API proxy bảo mật, không URL công khai). */
export const OwnEvidenceToggle: React.FC<{ evidenceId: string }> = ({ evidenceId }) => {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-2 space-y-2">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="text-xs font-medium underline cursor-pointer"
        aria-expanded={open}
      >
        {open ? 'Ẩn ảnh đã nộp' : 'Xem ảnh đã nộp'}
      </button>
      {open && <SecureEvidenceImage evidenceId={evidenceId} alt="Ảnh minh chứng của tôi" />}
    </div>
  );
};

/**
 * QE-162 (review FE #37): ảnh minh chứng SV đã nộp để xem. Khi vừa nộp lại (optimistic pending còn hiệu lực)
 * phải ưu tiên bản mới của client — dữ liệu server lúc đó có thể vẫn là bản cũ bị từ chối — khớp thứ tự
 * ưu tiên của pendingSubmittedAt.
 */
export function resolveOwnEvidenceId(input: {
  showsEvidence: boolean;
  hasActiveOptimisticPending: boolean;
  localEvidenceId?: string | null;
  serverEvidenceId?: string | null;
}): string | null {
  if (!input.showsEvidence) return null;
  if (input.hasActiveOptimisticPending && input.localEvidenceId) return input.localEvidenceId;
  return input.serverEvidenceId ?? null;
}
