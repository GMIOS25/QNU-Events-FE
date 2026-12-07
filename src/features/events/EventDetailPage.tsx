import React, { useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { fetchEvent, previewEvent, publishEvent } from '../../api/events';
import { useAuth } from '../auth/AuthContext';
import { RegistrationSlot } from '../registration';
import { AttendanceSlot } from '../attendance';
import { Button } from '../../components/Button';
import { StatusBadge } from '../../components/StatusBadge';
import { ErrorBanner } from '../../components/ErrorBanner';
import { EventCancelNotice, EventControlPanel } from './EventControlPanel';
import { formatDateTime } from '../../lib/time';
import {
  ArrowLeft,
  Calendar,
  MapPin,
  Users,
  Award,
  QrCode,
  Edit,
  Send,
  Clock,
  CheckCircle2,
  AlertCircle,
  GraduationCap,
  Building2,
  Ticket,
  FileClock,
  WifiOff,
} from 'lucide-react';
import type { PreviewResponse } from './types';
import { DEFAULT_GPS_RADIUS_METERS } from '../attendance/gpsUtils';
import { describePoolScope, poolNotes } from './poolUtils';

function FactTile({
  icon,
  label,
  children,
}: {
  icon: React.ReactNode;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-3">
      <div className="w-9 h-9 rounded-lg bg-slate-100 flex items-center justify-center text-slate-600 shrink-0">
        {icon}
      </div>
      <div>
        <p className="text-xs text-slate-500 font-medium">{label}</p>
        {/* Giá trị có thể chứa khối (thẻ lớp, dòng đủ điều kiện) nên không bọc bằng <p>. */}
        <div className="font-semibold text-slate-900 mt-0.5">{children}</div>
      </div>
    </div>
  );
}

function EventBanner({ url, className }: { url: string; className: string }) {
  const [failed, setFailed] = useState(false);

  if (failed) return null;

  return (
    <img
      src={url}
      alt="Banner sự kiện"
      onError={() => setFailed(true)}
      referrerPolicy="no-referrer"
      loading="lazy"
      className={className}
    />
  );
}

export const EventDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { hasRole } = useAuth();
  const isOwner = hasRole('EVENT_OWNER');
  const isStudent = hasRole('STUDENT');
  const queryClient = useQueryClient();

  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [previewData, setPreviewData] = useState<PreviewResponse | null>(null);
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const { data: event, isLoading, error } = useQuery({
    queryKey: ['event', id],
    queryFn: () => fetchEvent(id!),
    enabled: !!id,
  });

  const previewMutation = useMutation({
    mutationFn: () => previewEvent(id!),
    onSuccess: (data) => {
      setPreviewData(data);
      setIsPreviewOpen(true);
      setConfirmPublish(false);
      setActionError(null);
    },
    onError: (err: any) => {
      setActionError(err?.apiError?.message || 'Không thể tải bản xem trước sự kiện.');
    },
  });

  const publishMutation = useMutation({
    mutationFn: () =>
      publishEvent(id!, {
        confirm: true,
        previewVersion: previewData?.previewVersion ?? event?.version ?? 0,
      }),
    onSuccess: () => {
      setIsPreviewOpen(false);
      setActionError(null);
      queryClient.invalidateQueries({ queryKey: ['event', id] });
      queryClient.invalidateQueries({ queryKey: ['events'] });
    },
    onError: (err: any) => {
      const code = err?.apiError?.code;
      let msg = err?.apiError?.message || 'Không thể công bố sự kiện.';
      if (code === 'PREVIEW_REQUIRED') {
        msg = 'Bạn cần xem trước sự kiện trước khi công bố.';
      } else if (code === 'PREVIEW_OUTDATED') {
        msg = 'Bản xem trước đã cũ do có sự thay đổi. Vui lòng xem trước lại.';
      } else if (code === 'GPS_NOT_CONFIGURED') {
        msg = 'Sự kiện GPS chưa được cấu hình tọa độ tâm hoặc bán kính hợp lệ.';
      }
      setActionError(msg);
    },
  });

  if (isLoading) {
    return (
      <div className="max-w-4xl mx-auto p-12 text-center text-slate-500 text-sm">
        Đang tải thông tin sự kiện...
      </div>
    );
  }

  if (error || !event) {
    return (
      <div className="max-w-4xl mx-auto p-8">
        <ErrorBanner message="Không tìm thấy sự kiện hoặc bạn không có quyền xem sự kiện này." />
        <div className="mt-4">
          <Link to="/events">
            <Button variant="ghost" icon={<ArrowLeft className="w-4 h-4" />}>
              Quay lại danh sách
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  const isDraft = event.status === 'DRAFT';
  const isPublished = event.status === 'PUBLISHED';

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
      {/* Top Navigation */}
      <div className="flex items-center justify-between gap-4 mb-6">
        <Link to="/events">
          <Button variant="ghost" size="sm" icon={<ArrowLeft className="w-4 h-4" />}>
            Quay lại danh sách
          </Button>
        </Link>

        {isOwner && (
          <div className="flex items-center gap-2">
            {isDraft && (
              <>
                <Link to={`/events/${event.id}/edit`}>
                  <Button variant="outline" size="sm" icon={<Edit className="w-4 h-4" />}>
                    Chỉnh sửa
                  </Button>
                </Link>
                <Button
                  variant="primary"
                  size="sm"
                  loading={previewMutation.isPending}
                  onClick={() => previewMutation.mutate()}
                  icon={<Send className="w-4 h-4" />}
                >
                  Xem trước & Công bố
                </Button>
              </>
            )}

            {isPublished && event.attendanceMethod === 'DYNAMIC_QR' && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => navigate(`/events/${event.id}/qr`)}
                icon={<QrCode className="w-4 h-4" />}
              >
                Màn hình chiếu QR
              </Button>
            )}
          </div>
        )}
      </div>

      {actionError && (
        <div className="mb-6">
          <ErrorBanner message={actionError} onDismiss={() => setActionError(null)} />
        </div>
      )}

      {isOwner && isPublished && <EventControlPanel eventId={event.id} event={event} />}

      {event.status === 'CANCELLED' && <EventCancelNotice event={event} />}

      {/* Main Event Card */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-xs mb-6">
        {event.bannerUrl && (
          <EventBanner
            key={event.bannerUrl}
            url={event.bannerUrl}
            className="w-full h-48 sm:h-64 object-cover rounded-xl mb-4"
          />
        )}

        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 mb-4">
          <div>
            <div className="flex items-center gap-3 mb-2">
              <StatusBadge status={event.status} />
              <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                <Award className="w-3 h-3 text-amber-600" />
                +{event.activityPoints} điểm ({event.activityType})
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 leading-tight">
              {event.title}
            </h1>
          </div>
        </div>

        {event.description && (
          <div className="prose prose-sm text-slate-600 max-w-none mt-3 mb-6 whitespace-pre-wrap">
            {event.description}
          </div>
        )}

        {event.participationConditions && (
          <div className="mt-3 mb-6">
            <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">
              Điều kiện tham gia
            </p>
            <p className="text-sm text-slate-700 mt-1 whitespace-pre-wrap">
              {event.participationConditions}
            </p>
          </div>
        )}

        {/* Event Key Facts Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 py-4 border-y border-slate-100 my-6 text-sm">
          <FactTile icon={<Calendar className="w-4 h-4" />} label="Thời gian diễn ra">
            {formatDateTime(event.startAt)} - {formatDateTime(event.endAt)}
          </FactTile>

          <FactTile icon={<MapPin className="w-4 h-4" />} label="Địa điểm">
            {event.location}
          </FactTile>

          <FactTile icon={<AlertCircle className="w-4 h-4" />} label="Hạn chót đăng ký">
            {formatDateTime(event.registrationDeadline)}
          </FactTile>

          <FactTile
            icon={<Clock className="w-4 h-4" />}
            label={event.attendanceMethod === 'GPS' ? 'Cửa sổ điểm danh GPS' : 'Cửa sổ điểm danh QR'}
          >
            {formatDateTime(event.attendanceOpenAt)} đến {formatDateTime(event.attendanceCloseAt)}
          </FactTile>

          <FactTile icon={<Users className="w-4 h-4" />} label="Quy mô sự kiện">
            {event.registeredCount}/{event.quotaTotal} suất (còn {event.remainingQuota} chỗ)
          </FactTile>

          <FactTile icon={<GraduationCap className="w-4 h-4" />} label="Đối tượng tham gia">
            {event.audienceClasses && event.audienceClasses.length > 0 ? (
              <div className="mt-1">
                <div className="flex flex-wrap gap-1.5">
                  {event.audienceClasses.map((cls) => (
                    <span
                      key={cls.id}
                      title={cls.name}
                      className="inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200"
                    >
                      {cls.code}
                    </span>
                  ))}
                </div>
                {event.eligible !== undefined && (
                  <p className="text-xs text-slate-500 mt-1">
                    {event.eligible ? '✓ Lớp bạn đủ điều kiện tham gia' : '✕ Lớp bạn không thuộc đối tượng tham gia'}
                  </p>
                )}
              </div>
            ) : (
              isOwner
                ? `${event.audienceClassIds?.length || 0} lớp được phân quyền`
                : 'Dành cho các lớp được phân công (bao gồm lớp bạn)'
            )}
          </FactTile>

          {event.organizerUnit && (
            <FactTile icon={<Building2 className="w-4 h-4" />} label="Đơn vị tổ chức">
              {event.organizerUnit}
            </FactTile>
          )}

          {event.participationFee && (
            <FactTile icon={<Ticket className="w-4 h-4" />} label="Phí tham gia">
              {event.participationFee}
            </FactTile>
          )}

          {event.evidenceDeadline && (
            <FactTile icon={<FileClock className="w-4 h-4" />} label="Hạn nộp minh chứng">
              {formatDateTime(event.evidenceDeadline)}
            </FactTile>
          )}

          <FactTile icon={<WifiOff className="w-4 h-4" />} label="Điểm danh khi mất mạng">
            {event.allowOfflineSync === false ? 'Không được phép' : 'Được phép'}
          </FactTile>
        </div>

        {event.pools && event.pools.length > 0 && (
          <div className="mt-6 mb-6">
            <h2 className="text-base font-semibold text-slate-900 mb-3">Các pool giữ chỗ</h2>
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-sm">
                <caption className="sr-only">Các pool giữ chỗ</caption>
                <thead>
                  <tr className="text-left text-xs text-slate-500 uppercase tracking-wider border-b border-slate-200 bg-slate-50">
                    <th scope="col" className="px-4 py-2.5">
                      Phạm vi
                    </th>
                    <th scope="col" className="px-4 py-2.5">
                      Đã đăng ký / Sức chứa
                    </th>
                    <th scope="col" className="px-4 py-2.5">
                      Thứ tự ưu tiên
                    </th>
                    <th scope="col" className="px-4 py-2.5">
                      Ghi chú
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {event.pools.map((pool) => {
                    const notes = poolNotes(pool);
                    return (
                      <tr key={pool.id} className="border-b border-slate-100 last:border-b-0">
                        <td className="px-4 py-2.5 font-medium text-slate-900">
                          {describePoolScope(pool)}
                        </td>
                        <td className="px-4 py-2.5 text-slate-700">
                          {pool.used}/{pool.capacity}
                        </td>
                        <td className="px-4 py-2.5 text-slate-700">{pool.priority}</td>
                        <td className="px-4 py-2.5 text-slate-500">
                          {notes.length > 0 ? notes.join(' · ') : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Interactive Slots for Students and Owners */}
        <div className="space-y-6">
          {event.status !== 'CANCELLED' && (
            <RegistrationSlot
              eventId={event.id}
              event={event}
              onRegistered={() => queryClient.invalidateQueries({ queryKey: ['event', id] })}
              onCancelled={() => queryClient.invalidateQueries({ queryKey: ['event', id] })}
            />
          )}

          {isStudent && isPublished && (
            <AttendanceSlot
              eventId={event.id}
              event={event}
              onCheckedIn={() => queryClient.invalidateQueries({ queryKey: ['event', id] })}
            />
          )}
        </div>
      </div>

      {/* Preview & Publish Modal */}
      {isPreviewOpen && previewData && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          {/* Chỉ phần nội dung cuộn; ô xác nhận và nút luôn nằm lại trong tầm mắt. */}
          <div className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] flex flex-col p-6 shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 duration-200">
            <div className="space-y-5 overflow-y-auto min-h-0">
              <div>
                <span className="text-xs font-semibold uppercase tracking-wider text-blue-600 bg-blue-50 px-2.5 py-0.5 rounded-full">
                  Xem trước sự kiện (Version {previewData.previewVersion})
                </span>
                <h3 className="text-xl font-bold text-slate-900 mt-2">{previewData.event.title}</h3>
                <p className="text-sm text-slate-500 mt-1">
                  {previewData.event.location} • {formatDateTime(previewData.event.startAt)}
                </p>
              </div>

              {previewData.event.bannerUrl && (
                <EventBanner url={previewData.event.bannerUrl} className="w-full h-40 object-cover rounded-xl" />
              )}

              <div className="bg-slate-50 p-4 rounded-xl text-xs space-y-2 text-slate-600 border border-slate-200">
                <p>• <strong>Chỉ tiêu:</strong> {previewData.event.quotaTotal} sinh viên</p>
                <p>• <strong>Cửa sổ điểm danh:</strong> {formatDateTime(previewData.event.attendanceOpenAt)} - {formatDateTime(previewData.event.attendanceCloseAt)}</p>
                <p>• <strong>Điểm rèn luyện:</strong> +{previewData.event.activityPoints} điểm ({previewData.event.activityType})</p>
                {previewData.event.organizerUnit && (
                  <p>
                    • <strong>Đơn vị tổ chức:</strong> {previewData.event.organizerUnit}
                  </p>
                )}
                {previewData.event.participationFee && (
                  <p>
                    • <strong>Phí tham gia:</strong> {previewData.event.participationFee}
                  </p>
                )}
                {previewData.event.participationConditions && (
                  <p className="whitespace-pre-wrap">
                    • <strong>Điều kiện tham gia:</strong> {previewData.event.participationConditions}
                  </p>
                )}
                {previewData.event.evidenceDeadline && (
                  <p>
                    • <strong>Hạn nộp minh chứng:</strong>{' '}
                    {formatDateTime(previewData.event.evidenceDeadline)}
                  </p>
                )}
                <p>
                  • <strong>Điểm danh khi mất mạng:</strong>{' '}
                  {previewData.event.allowOfflineSync === false ? 'Không được phép' : 'Được phép'}
                </p>
                {previewData.event.pools && previewData.event.pools.length > 0 && (
                  <p>
                    • <strong>Pool giữ chỗ:</strong>{' '}
                    {previewData.event.pools
                      .map((pool) => `${describePoolScope(pool)} (${pool.capacity} suất)`)
                      .join(', ')}
                  </p>
                )}
                {previewData.event.attendanceMethod === 'GPS' ? (
                  <p>
                    • <strong>Điểm danh GPS:</strong> Tâm ({previewData.event.gpsLat?.toFixed(6) ?? 'Chưa cấu hình'},{' '}
                    {previewData.event.gpsLng?.toFixed(6) ?? 'Chưa cấu hình'}) — Bán kính{' '}
                    {previewData.event.allowedRadiusMeters ?? DEFAULT_GPS_RADIUS_METERS} m
                  </p>
                ) : (
                  <p>• <strong>Chu kỳ mã QR:</strong> Xoay vòng mỗi {previewData.event.qrRotationSeconds}s</p>
                )}
                <p>
                  • <strong>Đối tượng tham gia:</strong>{' '}
                  {previewData.event.audienceClasses && previewData.event.audienceClasses.length > 0
                    ? previewData.event.audienceClasses.map((c) => c.code).join(', ')
                    : `${previewData.event.audienceClassIds?.length || 0} lớp được phân quyền`}
                </p>
              </div>
            </div>

            <label className="mt-5 shrink-0 flex items-start gap-3 p-3 bg-blue-50/60 border border-blue-200 rounded-xl cursor-pointer">
              <input
                type="checkbox"
                checked={confirmPublish}
                onChange={(e) => setConfirmPublish(e.target.checked)}
                className="mt-0.5 rounded text-blue-600 focus:ring-blue-500"
              />
              <span className="text-xs text-blue-900 font-medium">
                Tôi xác nhận thông tin sự kiện trên là hoàn toàn chính xác và muốn công bố mở đăng ký cho sinh viên.
              </span>
            </label>

            <div className="mt-3 shrink-0 flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
              <Button
                variant="ghost"
                onClick={() => setIsPreviewOpen(false)}
                disabled={publishMutation.isPending}
              >
                Hủy bỏ
              </Button>
              <Button
                variant="primary"
                disabled={!confirmPublish || publishMutation.isPending}
                loading={publishMutation.isPending}
                onClick={() => publishMutation.mutate()}
                icon={<CheckCircle2 className="w-4 h-4" />}
              >
                Xác nhận công bố
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
