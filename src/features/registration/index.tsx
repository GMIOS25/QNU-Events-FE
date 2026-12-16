import React, { useEffect, useRef, useState } from 'react';
import { Link, useInRouterContext } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  cancelRegistration,
  fetchMyAttendance,
  fetchMyRegistration,
  registerEvent,
} from '../../api/events';
import { usePerspective } from '../events/perspective';
import { Button } from '../../components/Button';
import { StatusBadge } from '../../components/StatusBadge';
import { ErrorBanner } from '../../components/ErrorBanner';
import { CancelRegistrationDialog } from './CancelRegistrationDialog';
import { evaluateCancelEligibility, mapCancelError } from './cancelRules';
import {
  CheckCircle2,
  Ticket,
  Users,
  AlertCircle,
  AlertTriangle,
  Clock,
  X,
} from 'lucide-react';
import { formatDateTime, isPastTimestamp } from '../../lib/time';
import { useNow } from '../../lib/useNow';
import { createIdempotencyKey } from '../../lib/idempotency';
import { ApiErrorException } from '../../api/client';
import type { EventDetail, MyRegistrationResponse } from '../events/types';
import {
  formatPenalizedErrorMessage,
  parsePenalizedDetails,
} from '../restrictions/restrictionRules';
import {
  markRestrictionCleared,
  recordRuntimePenalty,
} from '../restrictions/restrictionStore';
import { useSafeAuth } from '../restrictions/safeAuth';
import type { StudentPenalizedDetails } from '../restrictions/types';

export interface RegistrationSlotProps {
  eventId: string;
  event?: EventDetail;
  onRegistered?: () => void;
  onCancelled?: () => void;
}

interface ExtractedRegistrationError {
  status?: number;
  code?: string;
  apiMessage?: string;
  details?: Record<string, unknown>;
}

function extractRegistrationError(err: unknown): ExtractedRegistrationError {
  if (err instanceof ApiErrorException) {
    return {
      status: err.status,
      code: err.apiError?.code || err.message,
      apiMessage: err.apiError?.message,
      details: err.apiError?.details,
    };
  }
  if (typeof err === 'object' && err !== null) {
    const record = err as Record<string, unknown>;
    const status = typeof record.status === 'number' ? record.status : undefined;
    const apiError =
      typeof record.apiError === 'object' && record.apiError !== null
        ? (record.apiError as Record<string, unknown>)
        : undefined;
    const apiCode = typeof apiError?.code === 'string' ? apiError.code : undefined;
    const apiMessage = typeof apiError?.message === 'string' ? apiError.message : undefined;
    const apiDetails =
      typeof apiError?.details === 'object' && apiError.details !== null
        ? (apiError.details as Record<string, unknown>)
        : undefined;
    const errorMessage = typeof record.message === 'string' ? record.message : undefined;
    return { status, code: apiCode || errorMessage, apiMessage, details: apiDetails };
  }
  return {};
}

const RegistrationSlotContent: React.FC<RegistrationSlotProps> = ({
  eventId,
  event,
  onRegistered,
  onCancelled,
}) => {
  const auth = useSafeAuth();
  const inRouter = useInRouterContext();
  const { isStudentView: isStudent } = usePerspective();
  const queryClient = useQueryClient();
  const nowMs = useNow(15_000);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | undefined>(undefined);
  const [penalizedDetails, setPenalizedDetails] = useState<StudentPenalizedDetails | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [serverCutoffBlocked, setServerCutoffBlocked] = useState(false);
  const pendingIdempotencyKeyRef = useRef<string | null>(null);

  useEffect(() => {
    pendingIdempotencyKeyRef.current = null;
  }, [eventId]);

  const { data: registration, isLoading: isLoadingReg } = useQuery({
    queryKey: ['my-registration', eventId],
    queryFn: () => fetchMyRegistration(eventId),
    enabled: isStudent,
    retry: false,
  });

  const { data: myAttendance } = useQuery({
    queryKey: ['my-attendance', eventId],
    queryFn: () => fetchMyAttendance(eventId),
    enabled:
      isStudent &&
      registration?.status === 'REGISTERED' &&
      typeof fetchMyAttendance === 'function',
    retry: false,
  });

  const invalidateRegistrationQueries = () => {
    const keys = [
      ['my-registration', eventId],
      ['my-attendance', eventId],
      ['event', eventId],
      ['events'],
      ['history'],
    ];
    for (const queryKey of keys) {
      queryClient.invalidateQueries({ queryKey });
    }
  };

  const registerMutation = useMutation({
    mutationFn: () => {
      if (!pendingIdempotencyKeyRef.current) {
        pendingIdempotencyKeyRef.current = createIdempotencyKey();
      }
      return registerEvent(eventId, pendingIdempotencyKeyRef.current);
    },
    onSuccess: (data) => {
      pendingIdempotencyKeyRef.current = null;
      setErrorMessage(null);
      setErrorCode(undefined);
      setPenalizedDetails(null);
      setServerCutoffBlocked(false);
      markRestrictionCleared(auth?.user?.id);
      queryClient.invalidateQueries({ queryKey: ['my-notifications', 'restrictions'] });
      setSuccessMessage(
        data.status === 'WAITING_LIST'
          ? 'Bạn đã được thêm vào danh sách chờ.'
          : 'Bạn đã đăng ký giữ chỗ thành công!'
      );
      queryClient.setQueryData<MyRegistrationResponse>(['my-registration', eventId], (prev) => ({
        id: data.id,
        status: data.status,
        poolId: data.poolId ?? null,
        waitOrder: data.waitOrder ?? null,
        waitPosition: data.waitPosition ?? null,
        waitingAt: data.status === 'WAITING_LIST' ? (prev?.waitingAt ?? new Date().toISOString()) : null,
        registeredAt: prev?.registeredAt ?? new Date().toISOString(),
      }));
      invalidateRegistrationQueries();
      onRegistered?.();
    },
    onError: (err: unknown) => {
      setSuccessMessage(null);
      const { status: httpStatus, code, apiMessage, details } = extractRegistrationError(err);
      if (httpStatus !== undefined && httpStatus >= 400 && httpStatus < 500) {
        pendingIdempotencyKeyRef.current = null;
      }

      let msg = apiMessage || 'Không thể đăng ký tham gia sự kiện.';
      if (code === 'STUDENT_PENALIZED') {
        const parsed = parsePenalizedDetails(details);
        setPenalizedDetails(parsed);
        recordRuntimePenalty(auth?.user?.id, parsed);
        queryClient.invalidateQueries({ queryKey: ['my-notifications', 'restrictions'] });
        msg = formatPenalizedErrorMessage(parsed);
      } else {
        setPenalizedDetails(null);
        if (code === 'REGISTRATION_CLOSED') {
          msg = 'Đã hết thời hạn đăng ký hoặc Ban tổ chức đã đóng đăng ký sự kiện.';
        } else if (code === 'NOT_IN_AUDIENCE') {
          msg = 'Sự kiện không áp dụng cho lớp của bạn.';
        } else if (code === 'EVENT_NOT_PUBLISHED') {
          msg = 'Sự kiện chưa được công bố.';
        } else if (code === 'VALIDATION_FAILED') {
          msg = apiMessage || 'Yêu cầu đăng ký không hợp lệ.';
        } else if (code === 'FORBIDDEN') {
          msg = apiMessage || 'Tài khoản của bạn không có quyền đăng ký sự kiện này.';
        } else if (code === 'CAPACITY_FULL') {
          msg = 'Sự kiện đã hết suất tham gia.';
        }
      }
      setErrorMessage(msg);
      setErrorCode(code);
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (_vars: { registrationStatus: 'REGISTERED' | 'WAITING_LIST' }) =>
      cancelRegistration(eventId),
    onSuccess: (_data, variables) => {
      setConfirmOpen(false);
      setErrorMessage(null);
      setErrorCode(undefined);
      setServerCutoffBlocked(false);
      setSuccessMessage(
        variables.registrationStatus === 'WAITING_LIST'
          ? 'Đã rời danh sách chờ thành công.'
          : 'Đã hủy đăng ký thành công. Suất của bạn đã được hoàn lại.'
      );
      invalidateRegistrationQueries();
      onCancelled?.();
    },
    onError: (err: unknown) => {
      setConfirmOpen(false);
      setSuccessMessage(null);
      const mapped = mapCancelError(err);
      setErrorMessage(mapped.message);
      setErrorCode(mapped.code);
      if (mapped.isCutoffError) {
        setServerCutoffBlocked(true);
      }
      if (mapped.shouldRefetch) {
        invalidateRegistrationQueries();
      }
    },
  });

  const regStatus = registration?.status;
  const isRegistered = regStatus === 'REGISTERED';
  const isWaitingList = regStatus === 'WAITING_LIST';
  const isNoShow = regStatus === 'NO_SHOW';
  const isCancelled = regStatus === 'CANCELLED';
  const showStatusBadge = isRegistered || isWaitingList || isCancelled || isNoShow;
  const waitDisplayOrder = registration?.waitPosition ?? registration?.waitOrder ?? null;
  const waitJoinedAt = registration?.waitingAt ?? registration?.registeredAt;

  const eligibility = evaluateCancelEligibility({
    status: regStatus,
    startAt: event?.startAt,
    eventStatus: event?.status,
    attendanceStatus: myAttendance?.status,
    nowMs,
    serverCutoffBlocked,
  });

  const isPublished = !event || event.status === 'PUBLISHED';
  const isEligible = event?.eligible !== false;
  const isClosedEarly = event?.registrationClosedEarly === true;
  const isRegistrationOpen = event?.registrationOpen ?? false;
  const isDeadlinePassed = isPastTimestamp(event?.registrationDeadline);
  const remainingQuota = event?.remainingQuota ?? 0;
  const quotaTotal = event?.quotaTotal ?? 0;
  const registeredCount = event?.registeredCount ?? 0;

  const canRegisterSeat =
    isPublished && isEligible && !isClosedEarly && isRegistrationOpen && remainingQuota > 0;
  const canJoinWaitlist =
    Boolean(event) &&
    isPublished &&
    isEligible &&
    !isClosedEarly &&
    remainingQuota === 0 &&
    (isRegistrationOpen || !isDeadlinePassed);

  return (
    <div className="bg-slate-50 rounded-xl border border-slate-200 p-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-blue-100 flex items-center justify-center text-blue-600">
            <Ticket className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <h3 className="font-semibold text-slate-900">Suất tham gia sự kiện</h3>
            <p className="text-xs text-slate-500">
              {quotaTotal > 0
                ? `Đã đăng ký ${registeredCount}/${quotaTotal} chỗ (còn lại ${remainingQuota} chỗ)`
                : 'Thông tin đăng ký chỗ'}
            </p>
          </div>
        </div>

        {isStudent && showStatusBadge && regStatus && <StatusBadge status={regStatus} />}
      </div>

      {/* Quota Progress Bar */}
      {quotaTotal > 0 && (
        <div className="mb-4">
          <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
            <div
              className={`h-2 rounded-full transition-all duration-500 ${
                remainingQuota === 0 ? 'bg-amber-500' : 'bg-blue-600'
              }`}
              style={{ width: `${Math.min(100, (registeredCount / quotaTotal) * 100)}%` }}
            />
          </div>
        </div>
      )}

      {successMessage && (
        <div
          role="status"
          className="mb-4 flex items-start gap-3 p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm"
        >
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
          <p className="flex-1 font-medium text-emerald-900">{successMessage}</p>
          <button
            type="button"
            onClick={() => setSuccessMessage(null)}
            className="text-emerald-600 hover:text-emerald-800 p-1 rounded-md hover:bg-emerald-100 transition-colors"
            aria-label="Đóng thông báo thành công"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {errorMessage && (
        <div className="mb-4">
          <ErrorBanner
            message={errorMessage}
            code={errorCode}
            onDismiss={() => {
              setErrorMessage(null);
              setErrorCode(undefined);
              setPenalizedDetails(null);
            }}
          />
          {errorCode === 'STUDENT_PENALIZED' &&
            penalizedDetails &&
            (penalizedDetails.restrictionId || penalizedDetails.sourceEventId || inRouter) && (
              <div
                data-testid="penalized-details-strip"
                className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50/70 px-3 py-2 text-xs text-rose-800"
              >
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
                  {penalizedDetails.restrictionId && (
                    <span>
                      Mã chế tài:{' '}
                      <code className="font-mono break-all">{penalizedDetails.restrictionId}</code>
                    </span>
                  )}
                  {penalizedDetails.sourceEventId && inRouter && (
                    <Link
                      to={`/events/${penalizedDetails.sourceEventId}`}
                      className="font-semibold underline hover:text-rose-950"
                    >
                      Xem sự kiện nguồn
                    </Link>
                  )}
                </div>
                {inRouter && (
                  <Link
                    to="/history"
                    className="font-semibold underline hover:text-rose-950 shrink-0"
                  >
                    Xem lịch sử &amp; gửi khiếu nại
                  </Link>
                )}
              </div>
            )}
        </div>
      )}

      {isStudent ? (
        <div>
          {isRegistered ? (
            <div className="space-y-3">
              <div className="flex items-start gap-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg p-3 text-sm">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="font-medium">Bạn đã giữ chỗ thành công!</p>
                  {registration?.registeredAt && (
                    <p className="text-xs text-emerald-700 mt-0.5">
                      Đăng ký lúc: {formatDateTime(registration.registeredAt)}
                    </p>
                  )}
                </div>
              </div>

              {eligibility.showCancelAction && (
                <>
                  {eligibility.canCancel ? (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                      <div className="text-xs text-slate-600 flex items-center gap-1.5">
                        <Clock className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                        <span>
                          {eligibility.cutoffAt
                            ? `Có thể hủy đăng ký trước ${formatDateTime(eligibility.cutoffAt)} (12 giờ trước khi bắt đầu).`
                            : 'Có thể hủy đăng ký trước mốc 12 giờ khi sự kiện bắt đầu.'}
                        </span>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        className="border-red-200 text-red-700 hover:bg-red-50 shrink-0"
                        onClick={() => setConfirmOpen(true)}
                      >
                        Hủy đăng ký
                      </Button>
                    </div>
                  ) : (
                    eligibility.isCutoffPassed && (
                      <div className="space-y-2.5">
                        <div
                          id="cancel-cutoff-notice"
                          role="note"
                          className="flex items-start gap-2.5 bg-amber-50 border border-amber-200 text-amber-800 rounded-lg p-3 text-xs sm:text-sm"
                        >
                          <AlertTriangle
                            className="w-4 h-4 text-amber-600 shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                          <p>
                            Không thể hủy đăng ký — đã quá mốc 12 giờ trước khi sự kiện bắt đầu
                            {eligibility.cutoffAt
                              ? ` (hạn hủy: ${formatDateTime(eligibility.cutoffAt)})`
                              : ''}
                            .
                          </p>
                        </div>
                        <div className="flex justify-end">
                          <Button
                            variant="outline"
                            size="sm"
                            disabled
                            aria-describedby="cancel-cutoff-notice"
                            className="border-red-200 text-red-700 hover:bg-red-50"
                          >
                            Hủy đăng ký
                          </Button>
                        </div>
                      </div>
                    )
                  )}
                </>
              )}
            </div>
          ) : isWaitingList ? (
            <div className="space-y-3">
              <div
                data-testid="waitlist-status-panel"
                className="flex items-start gap-3 bg-violet-50 border border-violet-200 text-violet-900 rounded-lg p-3.5 text-sm"
              >
                <Clock className="w-5 h-5 text-violet-600 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium">Bạn đang ở trong danh sách chờ</p>
                    {waitDisplayOrder !== null && (
                      <span
                        data-testid="waitlist-position-badge"
                        className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-violet-100 text-violet-800 border border-violet-300"
                      >
                        Vị trí hàng chờ: #{waitDisplayOrder}
                      </span>
                    )}
                  </div>
                  {waitJoinedAt && (
                    <p className="text-xs text-violet-800">
                      Vào danh sách chờ lúc: {formatDateTime(waitJoinedAt)}
                    </p>
                  )}
                  <p className="text-xs text-violet-700">
                    Hệ thống sẽ tự động đôn suất theo thứ tự FIFO nếu có sinh viên hủy đăng ký trước thời hạn.
                  </p>
                  <p className="text-xs text-violet-700">
                    Đăng ký ở danh sách chờ được hủy bất kỳ lúc nào (miễn mốc 12 giờ).
                  </p>
                </div>
              </div>

              {eligibility.showCancelAction && eligibility.canCancel && (
                <div className="flex justify-end">
                  <Button
                    variant="outline"
                    size="sm"
                    className="border-red-200 text-red-700 hover:bg-red-50"
                    onClick={() => setConfirmOpen(true)}
                  >
                    Hủy đăng ký
                  </Button>
                </div>
              )}
            </div>
          ) : isNoShow ? (
            <div className="flex items-start gap-2.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-lg p-3 text-sm">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
              <span>Bạn đã được ghi nhận vắng mặt (no-show) cho sự kiện này.</span>
            </div>
          ) : (
            <div className="space-y-3">
              {isCancelled && (
                <p className="text-xs text-slate-600 bg-slate-100 border border-slate-200 rounded-lg px-3 py-2">
                  Bạn đã hủy đăng ký sự kiện này trước đó.
                </p>
              )}
              {canRegisterSeat ? (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-xs text-slate-500 flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-slate-400" aria-hidden="true" />
                    <span>Hạn đăng ký: {event?.registrationDeadline ? formatDateTime(event.registrationDeadline) : 'Đang mở'}</span>
                  </div>
                  <Button
                    variant="primary"
                    loading={registerMutation.isPending || isLoadingReg}
                    onClick={() => registerMutation.mutate()}
                    icon={<Ticket className="w-4 h-4" aria-hidden="true" />}
                  >
                    Đăng ký giữ chỗ
                  </Button>
                </div>
              ) : canJoinWaitlist ? (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <p className="text-xs font-medium text-violet-700">
                      Sự kiện đã hết suất chính thức. Bạn có thể đăng ký vào danh sách chờ theo thứ tự FIFO.
                    </p>
                    <div className="text-xs text-slate-500 flex items-center gap-1.5">
                      <Clock className="w-4 h-4 text-slate-400" aria-hidden="true" />
                      <span>Hạn đăng ký: {event?.registrationDeadline ? formatDateTime(event.registrationDeadline) : 'Đang mở'}</span>
                    </div>
                  </div>
                  <Button
                    variant="primary"
                    loading={registerMutation.isPending || isLoadingReg}
                    onClick={() => registerMutation.mutate()}
                    icon={<Clock className="w-4 h-4" aria-hidden="true" />}
                  >
                    Đăng ký danh sách chờ
                  </Button>
                </div>
              ) : (
                <div className="flex items-center gap-2 bg-slate-100 border border-slate-200 text-slate-600 rounded-lg p-3 text-sm">
                  <AlertCircle className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                  <span>
                    {!event
                      ? 'Đang tải thông tin đăng ký sự kiện...'
                      : !isEligible
                        ? 'Sự kiện không áp dụng cho lớp của bạn.'
                        : !isPublished
                          ? 'Sự kiện chưa được công bố hoặc đã hủy.'
                          : isClosedEarly
                            ? 'Ban tổ chức đã đóng đăng ký sự kiện.'
                            : isDeadlinePassed
                              ? 'Đã hết thời hạn đăng ký sự kiện.'
                              : 'Đã đóng đăng ký sự kiện.'}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="text-xs text-slate-500 flex items-center gap-1.5">
          <Users className="w-4 h-4 text-slate-400" aria-hidden="true" />
          <span>Chế độ quản lý: Sinh viên thuộc lớp được mời có thể đăng ký giữ chỗ tại đây.</span>
        </div>
      )}

      <CancelRegistrationDialog
        open={confirmOpen}
        eventTitle={event?.title}
        registrationStatus={isWaitingList ? 'WAITING_LIST' : 'REGISTERED'}
        cutoffAt={eligibility.cutoffAt}
        loading={cancelMutation.isPending}
        onConfirm={() => {
          if (cancelMutation.isPending) return;
          cancelMutation.mutate({
            registrationStatus: isWaitingList ? 'WAITING_LIST' : 'REGISTERED',
          });
        }}
        onCancel={() => {
          if (!cancelMutation.isPending) {
            setConfirmOpen(false);
          }
        }}
      />
    </div>
  );
};

export const RegistrationSlot: React.FC<RegistrationSlotProps> = (props) => (
  <RegistrationSlotContent key={props.eventId} {...props} />
);
