import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, MapPin } from 'lucide-react';
import { fetchCalendar } from '../../api/events';
import { ApiErrorException } from '../../api/client';
import { Button } from '../../components/Button';
import { ErrorBanner } from '../../components/ErrorBanner';
import { StatusBadge } from '../../components/StatusBadge';
import { CALENDAR_VIEWS } from './types';
import type { CalendarEventItem, CalendarPerspective, CalendarView } from './types';
import {
  WEEKDAY_LABELS,
  WEEKDAY_SHORT,
  calendarWindow,
  dayLabel,
  daysOf,
  eventTimeLabel,
  isSameVietnamDay,
  placeInDays,
  rangeLabel,
  shiftView,
  todayInVietnam,
} from './calendarWindow';
import type { CalendarDay } from './calendarWindow';
import { useCalendarPerspective } from './perspective';
import { PERSPECTIVE_LABELS, PerspectiveSwitch } from './PerspectiveSwitch';

const DEFAULT_VIEW: CalendarView = 'WEEK';
const PREVIOUS = -1;
const NEXT = 1;
const APP_RETRY_COUNT = 1;
const HTTP_SERVER_ERROR = 500;
// CalendarDay.key có dạng YYYY-MM-DD.
const KEY_MONTH_START = 5;
const KEY_MONTH_END = 7;
const KEY_DAY_START = 8;
const KEY_DAY_END = 10;

const SCOPE_TEXT = {
  OWNER: 'Sự kiện do đơn vị của bạn tổ chức, gồm cả bản nháp và sự kiện đã hủy',
  CVHT: 'Sự kiện của các lớp bạn cố vấn học tập',
  STUDENT: 'Sự kiện dành cho lớp của bạn',
} as const satisfies Record<CalendarPerspective, string>;

const VIEW_LABELS = { WEEK: 'Tuần', MONTH: 'Tháng' } as const satisfies Record<CalendarView, string>;

// Lưới bảy cột bật theo độ rộng của chính vùng nội dung (container query), không theo độ rộng cửa sổ:
// thanh bên chiếm chỗ thì lưới chỉ bật khi vùng nội dung vẫn đủ rộng cho bảy cột.
const CELL_MIN_HEIGHT = {
  WEEK: '@4xl:min-h-[16rem]',
  MONTH: '@4xl:min-h-[6.5rem]',
} as const satisfies Record<CalendarView, string>;

// Ô lưới bảy cột chỉ chừa chừng 100px cho nội dung thẻ; khung gọn hơn ở chế độ lưới để nhãn trạng thái
// không bị ngắt giữa.
const GRID_INSET_CLASS = '@4xl:p-1.5';

const CARD_TONE = {
  CANCELLED: 'border-red-200 bg-red-50',
  DRAFT: 'border-slate-200 bg-slate-50',
  PUBLISHED: 'border-blue-200 bg-blue-50',
} as const satisfies Record<CalendarEventItem['status'], string>;

interface LoadFailure {
  readonly message: string;
  readonly code: string | undefined;
}

// Server là thẩm phán (R9): có phản hồi của server thì hiện đúng thông điệp của nó.
const describeLoadError = (error: Error | null): LoadFailure | null => {
  if (!error) return null;
  if (error instanceof ApiErrorException) {
    return { message: error.apiError.message || error.message, code: error.apiError.code };
  }
  return { message: 'Không thể tải lịch sự kiện.', code: undefined };
};

// Giữ một lần thử lại của app cho lỗi mạng và lỗi server; lỗi 4xx (cửa sổ sai, thiếu vai trò) thử lại cũng y như cũ.
const shouldRetry = (failureCount: number, error: Error): boolean =>
  failureCount < APP_RETRY_COUNT && !(error instanceof ApiErrorException && error.status < HTTP_SERVER_ERROR);

// Chỉ gắn liên kết khi server có trang chi tiết cho người xem: chủ sự kiện mở được mọi sự kiện của mình,
// sinh viên chỉ mở được sự kiện đã công bố, cố vấn học tập chưa mở được sự kiện nào.
const canOpenDetail = (perspective: CalendarPerspective, status: CalendarEventItem['status']): boolean =>
  perspective !== 'CVHT' && (perspective === 'OWNER' || status === 'PUBLISHED');

const pillClass = (active: boolean): string =>
  `px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
    active ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'
  }`;

const shortDate = (day: CalendarDay): string =>
  `${day.key.slice(KEY_DAY_START, KEY_DAY_END)}/${day.key.slice(KEY_MONTH_START, KEY_MONTH_END)}`;

interface CalendarEventCardProps {
  readonly item: CalendarEventItem;
  readonly day: CalendarDay;
  readonly linked: boolean;
}

const CalendarEventCard: React.FC<CalendarEventCardProps> = ({ item, day, linked }) => {
  const cancelled = item.status === 'CANCELLED';
  const titleClass = `block font-semibold text-slate-900 ${cancelled ? 'line-through' : ''}`;

  return (
    <li className={`rounded-lg border p-2 ${GRID_INSET_CLASS} text-xs ${CARD_TONE[item.status]}`}>
      <time dateTime={item.startAt} className="block text-[11px] font-medium text-slate-500">
        {eventTimeLabel(item, day)}
      </time>
      {linked ? (
        <Link to={`/events/${item.id}`} className={`${titleClass} hover:text-blue-700`}>
          {item.title}
        </Link>
      ) : (
        <span className={titleClass}>{item.title}</span>
      )}
      <span className="block text-[11px] text-slate-500 truncate">
        <MapPin className="inline w-3 h-3 mr-0.5 align-[-2px]" aria-hidden="true" />
        {item.location}
      </span>
      <div className="mt-1 flex flex-wrap gap-1">
        <StatusBadge status={item.status} />
        {item.myRegistrationStatus && <StatusBadge status={item.myRegistrationStatus} />}
      </div>
      {cancelled && item.cancelReason && (
        <p className="mt-1 text-[11px] text-red-700">Lý do: {item.cancelReason}</p>
      )}
    </li>
  );
};

export const CalendarPage: React.FC = () => {
  const { options, perspective, as, setPerspective } = useCalendarPerspective();
  const [view, setView] = useState<CalendarView>(DEFAULT_VIEW);
  const [anchor, setAnchor] = useState(() => todayInVietnam());

  const range = useMemo(() => calendarWindow(view, anchor), [view, anchor]);
  const days = useMemo(() => daysOf(range), [range]);
  const { data, isPending, error, refetch } = useQuery({
    queryKey: ['calendar', range.view, range.from, range.to, as],
    queryFn: () => fetchCalendar({ ...range, as }),
    enabled: perspective !== null,
    retry: shouldRetry,
  });

  if (!perspective) {
    return (
      <p role="note" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 text-sm text-slate-600">
        Tài khoản của bạn không có quyền xem lịch sự kiện.
      </p>
    );
  }

  const items = data ?? [];
  const placed = placeInDays(items, days);
  const today = todayInVietnam();
  const step = VIEW_LABELS[view];
  const failure = describeLoadError(error);
  const move = (direction: number) => setAnchor((current) => shiftView(view, current, direction));

  // Khi chưa có dữ liệu nào thì mới thay lưới bằng thông báo; đã có dữ liệu thì giữ lưới và hiện lỗi phía trên.
  const renderBody = (): React.ReactNode => {
    if (isPending) {
      return (
        <div
          role="status"
          className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-500 text-sm shadow-xs"
        >
          Đang tải lịch sự kiện...
        </div>
      );
    }
    if (failure && !data) {
      return (
        <div className="space-y-3">
          <ErrorBanner message={failure.message} code={failure.code} />
          <Button variant="outline" size="sm" onClick={() => refetch()}>
            Thử lại
          </Button>
        </div>
      );
    }
    return (
      <>
        {failure && (
          <div className="mb-3 space-y-3">
            <ErrorBanner message={failure.message} code={failure.code} />
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              Thử lại
            </Button>
          </div>
        )}
        {!items.length && (
          <p
            role="status"
            className="mb-3 rounded-xl border border-dashed border-slate-300 bg-white px-4 py-3 text-sm text-slate-600"
          >
            Không có sự kiện trong khoảng này
          </p>
        )}

        <div className="@container">
          <div aria-hidden="true" className="hidden @4xl:grid @4xl:grid-cols-7 gap-px mb-1">
            {WEEKDAY_SHORT.map((label) => (
              <div key={label} className="px-2 py-1 text-center text-xs font-semibold text-slate-500">
                {label}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-1.5 @4xl:grid-cols-7 @4xl:gap-px @4xl:bg-slate-200 @4xl:border @4xl:border-slate-200 @4xl:rounded-xl @4xl:overflow-hidden">
            {days.map((day, index) => {
              const isToday = isSameVietnamDay(day.start, today);
              return (
                <section
                  key={day.key}
                  aria-label={dayLabel(day)}
                  aria-current={isToday ? 'date' : undefined}
                  className={`rounded-xl border border-slate-200 p-2 ${GRID_INSET_CLASS} @4xl:rounded-none @4xl:border-0 ${CELL_MIN_HEIGHT[view]} ${
                    day.inMonth ? 'bg-white' : 'bg-slate-50'
                  }`}
                >
                  <h2
                    className={`mb-1.5 text-xs font-semibold flex items-baseline gap-1 ${
                      day.inMonth ? 'text-slate-700' : 'text-slate-400'
                    }`}
                  >
                    <span className="@4xl:hidden">
                      {WEEKDAY_LABELS[day.weekday]},{' '}
                    </span>
                    <span
                      className={isToday ? 'inline-flex items-center justify-center min-w-6 h-6 px-1.5 rounded-full bg-blue-600 text-white' : ''}
                    >
                      {shortDate(day)}
                    </span>
                  </h2>
                  {Boolean(placed[index].length) && (
                    <ul className="space-y-1">
                      {placed[index].map((item) => (
                        <CalendarEventCard
                          key={item.id}
                          item={item}
                          day={day}
                          linked={canOpenDetail(perspective, item.status)}
                        />
                      ))}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>
        </div>
      </>
    );
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Lịch sự kiện</h1>
          <p className="text-sm text-slate-500 mt-1">{SCOPE_TEXT[perspective]}</p>
        </div>
        {options.length > 1 && (
          <PerspectiveSwitch
            value={perspective}
            onChange={setPerspective}
            options={options.map((option) => ({ value: option, label: PERSPECTIVE_LABELS[option] }))}
          />
        )}
      </div>

      {perspective === 'CVHT' && (
        <p
          role="note"
          className="mb-4 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3"
        >
          Cố vấn học tập chưa mở được trang chi tiết sự kiện; vui lòng xem thông tin ngay trên lịch.
        </p>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-2 bg-white p-3 rounded-2xl border border-slate-200 shadow-2xs">
        <div
          role="group"
          aria-label="Kiểu lịch"
          className="inline-flex items-center rounded-lg border border-slate-300 bg-white p-0.5"
        >
          {CALENDAR_VIEWS.map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={view === option}
              onClick={() => setView(option)}
              className={pillClass(view === option)}
            >
              {VIEW_LABELS[option]}
            </button>
          ))}
        </div>
        <Button
          variant="outline"
          size="sm"
          aria-label={`${step} trước`}
          onClick={() => move(PREVIOUS)}
          icon={<ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />}
        >
          Trước
        </Button>
        <Button variant="secondary" size="sm" onClick={() => setAnchor(todayInVietnam())}>
          Hôm nay
        </Button>
        <Button
          variant="outline"
          size="sm"
          aria-label={`${step} sau`}
          onClick={() => move(NEXT)}
          icon={<ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />}
        >
          Sau
        </Button>
        <p aria-live="polite" className="ml-auto text-sm font-semibold text-slate-700">
          {rangeLabel(range)}
        </p>
      </div>

      {renderBody()}
    </div>
  );
};
