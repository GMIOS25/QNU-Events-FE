import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { fetchEvent } from '../../api/events';
import { ApiErrorException } from '../../api/client';
import { Button } from '../../components/Button';
import { ErrorBanner } from '../../components/ErrorBanner';
import { EventParticipantsMonitor } from './EventParticipantsMonitor';
import { eventDetailQueryKey } from './perspective';
import { formatDateTime } from '../../lib/time';
import { ArrowLeft, MapPin, QrCode, Users } from 'lucide-react';
import type { EventDetail } from './types';

// QE-218 / BUG-FE-01: màn theo dõi người tham gia cho mọi sự kiện của chủ sự kiện, không phụ thuộc phương thức điểm danh.

const ATTENDANCE_METHOD_TEXT: Readonly<Record<EventDetail['attendanceMethod'], string>> = {
  DYNAMIC_QR: 'mã QR động',
  GPS: 'định vị GPS',
  EVIDENCE: 'minh chứng',
};

const PAGE_TITLE = 'Theo dõi người tham gia';
const BACK_LINK_NAME = 'Quay lại chi tiết';
const QR_SCREEN_LINK_NAME = 'Màn hình chiếu QR';
const RETRY_BUTTON_NAME = 'Thử lại';
const DETAIL_SEPARATOR = ' • ';
const NO_VALUE = '';
const NOT_FOUND_MESSAGE = 'Không tìm thấy sự kiện hoặc bạn không phải chủ sự kiện này.';
const FORBIDDEN_MESSAGE = 'Bạn không có quyền xem sự kiện này.';
const UNAVAILABLE_MESSAGE = 'Không tải được thông tin sự kiện.';
const LOADING_TEXT = 'Đang tải thông tin sự kiện…';
const HTTP_FORBIDDEN = 403;
const HTTP_NOT_FOUND = 404;
const HTTP_SERVER_ERROR = 500;
const MAX_RETRIES_AFTER_SERVER_ERROR = 1;
// Nút quay lại giữ một dòng: ở màn 320px chữ từng bị bẻ thành bốn dòng. Dấu `!` để màu chữ thắng
// màu mặc định của biến thể ghost, vốn quá tối trên nền tối này.
const GHOST_BUTTON_CLASS =
  'shrink-0 whitespace-nowrap !text-slate-300 hover:!text-white hover:!bg-slate-800';
const DARK_BUTTON_CLASS = '!bg-slate-800 hover:!bg-slate-700 !border-slate-600 !text-slate-100';

const CLIENT_ERROR_MESSAGES: Readonly<Partial<Record<number, string>>> = {
  [HTTP_FORBIDDEN]: FORBIDDEN_MESSAGE,
  [HTTP_NOT_FOUND]: NOT_FOUND_MESSAGE,
};

// Lỗi 4xx không tự khắc phục được: không hỏi lại và không hiện nút thử lại, cùng quy tắc với bảng theo dõi.
const isClientError = (error: Error): boolean =>
  error instanceof ApiErrorException && error.status < HTTP_SERVER_ERROR;

const shouldRetry = (failureCount: number, error: Error): boolean =>
  !isClientError(error) && failureCount < MAX_RETRIES_AFTER_SERVER_ERROR;

const AttendanceNote: React.FC<{ readonly event: EventDetail }> = ({ event }) => (
  <div className="max-w-xl w-full text-center space-y-3">
    <div className="mx-auto w-12 h-12 rounded-2xl bg-slate-800 border border-slate-700 flex items-center justify-center">
      <Users className="w-6 h-6 text-teal-400" aria-hidden="true" />
    </div>
    <h2 className="text-xl font-bold text-slate-100">
      Sự kiện này điểm danh bằng {ATTENDANCE_METHOD_TEXT[event.attendanceMethod]}
    </h2>
    <p className="text-sm text-slate-400">
      Số liệu và danh sách người tham gia được cập nhật tự động. Mở danh sách để lọc hoặc xuất báo
      cáo.
    </p>
    {event.attendanceMethod === 'GPS' && (
      <div className="inline-flex flex-col items-center gap-1 rounded-xl border border-amber-400/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
        {typeof event.allowedRadiusMeters === 'number' && (
          <span className="inline-flex items-center gap-1.5 font-medium text-amber-100">
            <MapPin className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
            Bán kính cho phép: {event.allowedRadiusMeters} m
          </span>
        )}
        <span>
          Các lượt điểm danh GPS bất thường (nếu có) sẽ hiển thị cảnh báo kèm khoảng cách và độ
          chính xác trong bảng người tham gia.
        </span>
      </div>
    )}
    {event.attendanceMethod === 'DYNAMIC_QR' && (
      <Link to={`/events/${event.id}/qr`}>
        <Button
          variant="outline"
          size="sm"
          className={DARK_BUTTON_CLASS}
          icon={<QrCode className="w-4 h-4" />}
        >
          {QR_SCREEN_LINK_NAME}
        </Button>
      </Link>
    )}
  </div>
);

export const EventParticipantsPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const eventId = id ?? NO_VALUE;

  const { data: event, error: eventError, refetch } = useQuery({
    queryKey: eventDetailQueryKey(eventId),
    queryFn: () => fetchEvent(eventId),
    enabled: Boolean(eventId),
    retry: shouldRetry,
  });

  // Khi sự kiện không tải được thì chỉ hiện một lời giải thích và không hỏi danh sách người tham gia.
  // Nếu đã có sự kiện trong bộ nhớ tạm mà lần làm mới bị lỗi thì vẫn giữ bảng theo dõi.
  const eventErrorMessage =
    eventError instanceof ApiErrorException
      ? (CLIENT_ERROR_MESSAGES[eventError.status] ?? UNAVAILABLE_MESSAGE)
      : UNAVAILABLE_MESSAGE;
  const eventFacts = [event?.location, event?.startAt ? formatDateTime(event.startAt) : NO_VALUE]
    .filter(Boolean)
    .join(DETAIL_SEPARATOR);
  const retry = (): void => {
    void refetch();
  };

  return (
    <div className="min-h-screen bg-slate-900 text-white flex flex-col">
      <header className="border-b border-slate-800 bg-slate-900/80 backdrop-blur-md px-6 py-4 flex items-center gap-4">
        <Link to={`/events/${eventId}`}>
          <Button
            variant="ghost"
            size="sm"
            className={GHOST_BUTTON_CLASS}
            icon={<ArrowLeft className="w-4 h-4" />}
          >
            {BACK_LINK_NAME}
          </Button>
        </Link>
        <div>
          <h1 className="text-lg font-bold text-white">{event?.title || PAGE_TITLE}</h1>
          <p className="text-xs text-slate-400">{eventFacts}</p>
        </div>
      </header>

      <main className="flex min-h-0 flex-1 flex-col">
        {eventError && !event && (
          <div className="max-w-md w-full p-6 space-y-3">
            <ErrorBanner message={eventErrorMessage} />
            {!isClientError(eventError) && (
              <Button
                variant="outline"
                size="sm"
                className={DARK_BUTTON_CLASS}
                onClick={retry}
              >
                {RETRY_BUTTON_NAME}
              </Button>
            )}
          </div>
        )}

        {!eventError && !event && (
          <p role="status" className="animate-pulse text-sm text-slate-400 p-6 text-center">
            {LOADING_TEXT}
          </p>
        )}

        {event && (
          <EventParticipantsMonitor eventId={eventId} eventTitle={event.title}>
            <AttendanceNote event={event} />
          </EventParticipantsMonitor>
        )}
      </main>
    </div>
  );
};
