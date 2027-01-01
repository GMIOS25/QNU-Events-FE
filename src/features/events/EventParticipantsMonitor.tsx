import React, { useEffect, useId, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ChevronLeft, ChevronRight, Download, RefreshCw, Users, X } from 'lucide-react';
import { fetchEventParticipants } from '../../api/events';
import { ApiErrorException } from '../../api/client';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { StatusBadge } from '../../components/StatusBadge';
import { formatTime } from '../../lib/time';
import { EventExportModal } from './EventExportModal';
import type {
  EventParticipantItem,
  EventParticipantsPage,
  EventParticipantsQuery,
  ParticipantAttendanceMethod,
  ParticipantAttendanceStatus,
  ParticipantCounters,
  RegistrationStatus,
} from './types';

// Bộ đếm và danh sách nằm trong cùng một phản hồi nên một lần hỏi là đủ cho cả hai.
export const PARTICIPANTS_REFRESH_INTERVAL_MS = 5000;

const SEARCH_DEBOUNCE_MS = 300;
const PARTICIPANTS_PAGE_SIZE = 20;
const FIRST_PAGE = 0;
const PAGE_NUMBER_OFFSET = 1;
const PAGE_STEP_BACK = -1;
const PAGE_STEP_FORWARD = 1;
const MAX_RETRIES_AFTER_SERVER_ERROR = 1;
const SERVER_ERROR_STATUS = 500;
const HTTP_FORBIDDEN = 403;
const HTTP_NOT_FOUND = 404;
const EMPTY_CELL = '—';
const NO_FILTER = '';
const NO_TIMESTAMP = 0;
const PANEL_ID = 'event-participants-panel';
const PANEL_TITLE_ID = 'event-participants-title';
const DETAIL_SEPARATOR = '·';
const UNAVAILABLE_MESSAGE = 'Không tải được danh sách người tham gia.';

const DARK_BUTTON_CLASS = '!bg-slate-800 hover:!bg-slate-700 !border-slate-600 !text-slate-100';
const INPUT_CLASS =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-200';

export interface EventParticipantsMonitorProps {
  readonly eventId: string;
  readonly eventTitle?: string;
  readonly children: React.ReactNode;
}

interface FilterOption<Value> {
  readonly value: Value;
  readonly label: string;
}

interface RosterFilters {
  readonly keyword: string;
  readonly status?: RegistrationStatus;
  readonly attendance?: ParticipantAttendanceStatus;
  readonly page: number;
}

type RosterFilterPatch = Partial<Omit<RosterFilters, 'page'>>;

const INITIAL_ROSTER_FILTERS: RosterFilters = { keyword: '', page: FIRST_PAGE };

const COUNTERS = [
  { value: 'registered', label: 'Đã đăng ký' },
  { value: 'waitingList', label: 'Danh sách chờ' },
  { value: 'checkedIn', label: 'Đã điểm danh' },
  { value: 'pendingEvidence', label: 'Chờ duyệt minh chứng' },
] as const satisfies readonly FilterOption<keyof ParticipantCounters>[];

const STATUS_FILTERS = [
  { value: 'REGISTERED', label: 'Đã đăng ký' },
  { value: 'WAITING_LIST', label: 'Danh sách chờ' },
  { value: 'CANCELLED', label: 'Đã hủy' },
  { value: 'NO_SHOW', label: 'Vắng mặt (no-show)' },
] as const satisfies readonly FilterOption<RegistrationStatus>[];

const ATTENDANCE_FILTERS = [
  { value: 'ACCEPTED', label: 'Đã điểm danh' },
  { value: 'NOT_CHECKED_IN', label: 'Chưa điểm danh' },
  { value: 'PENDING', label: 'Chờ duyệt' },
  { value: 'REJECTED', label: 'Bị từ chối' },
] as const satisfies readonly FilterOption<ParticipantAttendanceStatus>[];

const ATTENDANCE_METHOD_LABELS: Readonly<Record<ParticipantAttendanceMethod, string>> = {
  DYNAMIC_QR: 'QR động',
  GPS: 'GPS',
  EVIDENCE: 'Minh chứng',
  PROXY_EVIDENCE: 'Điểm danh thay (minh chứng)',
  OFFLINE_QR: 'QR ngoại tuyến',
  OFFLINE_GPS: 'GPS ngoại tuyến',
};

// Lỗi 4xx không tự khắc phục được: dừng hỏi định kỳ và không hiện nút thử lại.
const CLIENT_ERROR_MESSAGES: Readonly<Partial<Record<number, string>>> = {
  [HTTP_FORBIDDEN]: 'Bạn không có quyền xem danh sách người tham gia.',
  [HTTP_NOT_FOUND]: 'Không tìm thấy sự kiện hoặc bạn không phải chủ sự kiện này.',
};

function isClientError(error: unknown): error is ApiErrorException {
  return error instanceof ApiErrorException && error.status < SERVER_ERROR_STATUS;
}

function messageFor(error: unknown): string {
  if (error instanceof ApiErrorException) {
    return CLIENT_ERROR_MESSAGES[error.status] ?? UNAVAILABLE_MESSAGE;
  }
  return UNAVAILABLE_MESSAGE;
}

function refreshIntervalFor(error: unknown): number | false {
  return isClientError(error) ? false : PARTICIPANTS_REFRESH_INTERVAL_MS;
}

function shouldRetry(failureCount: number, error: unknown): boolean {
  return !isClientError(error) && failureCount < MAX_RETRIES_AFTER_SERVER_ERROR;
}

function readStatusFilter(value: string): RegistrationStatus | undefined {
  return STATUS_FILTERS.find((option) => option.value === value)?.value;
}

function readAttendanceFilter(value: string): ParticipantAttendanceStatus | undefined {
  return ATTENDANCE_FILTERS.find((option) => option.value === value)?.value;
}

function buildQuery(filters: RosterFilters, keyword: string): EventParticipantsQuery {
  return {
    page: filters.page,
    size: PARTICIPANTS_PAGE_SIZE,
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.attendance ? { attendance: filters.attendance } : {}),
    ...(keyword ? { q: keyword } : {}),
  };
}

function updatedAtText(updatedAt: number): string {
  return `Cập nhật lúc ${formatTime(new Date(updatedAt))}`;
}

const CounterList: React.FC<{ readonly counters: ParticipantCounters }> = ({ counters }) => (
  <dl className="flex flex-wrap items-baseline gap-x-6 gap-y-1 text-sm">
    {COUNTERS.map((counter) => (
      <div key={counter.value} className="flex items-baseline gap-2">
        <dt className="text-slate-400">{counter.label}</dt>
        <dd className="font-semibold text-white">{counters[counter.value]}</dd>
      </div>
    ))}
  </dl>
);

const RetryButton: React.FC<{ readonly onRetry: () => void }> = ({ onRetry }) => (
  <button
    type="button"
    onClick={onRetry}
    className="rounded px-2 py-1 text-white underline hover:bg-slate-800"
  >
    Thử lại
  </button>
);

// Nhãn chỉ ghi mốc thời gian: mốc đổi sau mỗi lần hỏi là đủ để biết số liệu còn tươi, không nhấp nháy chữ.
// `text-slate-500` quá mờ trên nền tối của trang nên dùng `text-slate-400`.
const UpdatedLabel: React.FC<{ readonly updatedAt: number }> = ({ updatedAt }) => (
  <p className="text-xs text-slate-400">{updatedAtText(updatedAt)}</p>
);

const StaleNotice: React.FC<{ readonly updatedAt: number; readonly onRetry: () => void }> = ({
  updatedAt,
  onRetry,
}) => (
  <p role="alert" className="flex flex-wrap items-center gap-2 text-xs text-amber-200">
    Chưa cập nhật được, đang hiện số liệu lúc {formatTime(new Date(updatedAt))}.
    <RetryButton onRetry={onRetry} />
  </p>
);

interface SummaryNoteProps {
  readonly error: unknown;
  readonly updatedAt: number;
  readonly onRetry: () => void;
}

// Dòng chữ dưới bộ đếm khi số liệu đã có mặt trên màn hình.
const SummaryNote: React.FC<SummaryNoteProps> = ({ error, updatedAt, onRetry }) => {
  if (!error) return <UpdatedLabel updatedAt={updatedAt} />;
  if (isClientError(error)) {
    return (
      <p role="alert" className="text-xs text-rose-200">
        {messageFor(error)}
      </p>
    );
  }
  return <StaleNotice updatedAt={updatedAt} onRetry={onRetry} />;
};

interface SummaryStatusProps extends SummaryNoteProps {
  readonly data: EventParticipantsPage | undefined;
}

const SummaryStatus: React.FC<SummaryStatusProps> = ({ data, error, updatedAt, onRetry }) => {
  if (data) {
    return (
      <div className="flex flex-col gap-1">
        <CounterList counters={data.counters} />
        <SummaryNote error={error} updatedAt={updatedAt} onRetry={onRetry} />
      </div>
    );
  }
  if (error) {
    return (
      <p role="alert" className="flex flex-wrap items-center gap-2 text-sm text-rose-200">
        {messageFor(error)}
        {!isClientError(error) && <RetryButton onRetry={onRetry} />}
      </p>
    );
  }
  return <p className="animate-pulse text-sm text-slate-400">Đang tải số liệu…</p>;
};

const SUSPICIOUS_REASON_LABELS: Readonly<Record<string, string>> = {
  LOW_GPS_ACCURACY: 'Độ chính xác GPS thấp (LOW_GPS_ACCURACY)',
};

function formatMeters(value: number): string {
  return Number.isInteger(value) ? `${value} m` : `${value.toFixed(1)} m`;
}

function formatSuspiciousReason(reason: string | null | undefined): string | null {
  const trimmed = reason?.trim();
  if (!trimmed) return null;
  return SUSPICIOUS_REASON_LABELS[trimmed] ?? trimmed;
}

const GpsSuspiciousNotice: React.FC<{ readonly person: EventParticipantItem }> = ({ person }) => {
  const metrics: string[] = [];
  if (typeof person.checkinDistanceMeters === 'number' && Number.isFinite(person.checkinDistanceMeters)) {
    metrics.push(`Khoảng cách: ${formatMeters(person.checkinDistanceMeters)}`);
  }
  if (typeof person.gpsAccuracyMeters === 'number' && Number.isFinite(person.gpsAccuracyMeters)) {
    metrics.push(`Độ chính xác GPS: ${formatMeters(person.gpsAccuracyMeters)}`);
  }
  const reasonText = formatSuspiciousReason(person.suspiciousReason);

  return (
    <div
      data-testid="gps-suspicious-warning"
      className="mt-1.5 max-w-[240px] rounded-lg border border-amber-300 bg-amber-50 px-2 py-1.5 text-amber-900 whitespace-normal break-words"
    >
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-600" aria-hidden="true" />
        <span>Vị trí cần kiểm tra</span>
      </span>
      {metrics.length > 0 && (
        <span className="block text-[11px] leading-snug text-amber-900 mt-0.5">
          {metrics.join(` ${DETAIL_SEPARATOR} `)}
        </span>
      )}
      {reasonText && (
        <span className="block text-[11px] leading-snug text-amber-800 mt-0.5">
          Lý do: {reasonText}
        </span>
      )}
    </div>
  );
};

// MSSV và lớp nằm dưới tên để bảng vừa một panel hẹp; thiếu cả hai thì chỉ còn dấu gạch.
function studentDetailsOf(person: EventParticipantItem): string {
  const details = [person.studentCode, person.className].filter((detail): detail is string => Boolean(detail));
  return details.length ? details.join(` ${DETAIL_SEPARATOR} `) : EMPTY_CELL;
}

const RosterRow: React.FC<{ readonly person: EventParticipantItem }> = ({ person }) => (
  <tr>
    <td className="px-3 py-2">
      <span className="block font-medium text-slate-900">{person.fullName}</span>
      <span className="block text-xs text-slate-500">{studentDetailsOf(person)}</span>
    </td>
    <td className="whitespace-nowrap px-3 py-2 align-top">
      <StatusBadge status={person.status} />
      {person.waitOrder !== undefined && (
        <span className="block text-xs text-slate-500">Thứ tự chờ: {person.waitOrder}</span>
      )}
    </td>
    <td className="px-3 py-2 align-top">
      <StatusBadge status={person.attendanceStatus} />
      {person.attendanceMethod && person.attendanceAt && (
        <span className="block whitespace-nowrap text-xs text-slate-500">
          {ATTENDANCE_METHOD_LABELS[person.attendanceMethod]} {DETAIL_SEPARATOR}{' '}
          {formatTime(person.attendanceAt)}
        </span>
      )}
      {person.suspiciousFlag === true && <GpsSuspiciousNotice person={person} />}
    </td>
  </tr>
);

const RosterTable: React.FC<{ readonly people: readonly EventParticipantItem[] }> = ({ people }) => (
  <div className="overflow-x-auto">
    <table className="w-full text-sm">
      <caption className="sr-only">Danh sách người tham gia</caption>
      <thead className="bg-slate-50 text-left text-xs uppercase tracking-wider text-slate-500">
        <tr>
          <th scope="col" className="px-3 py-2">
            Sinh viên
          </th>
          <th scope="col" className="px-3 py-2">
            Đăng ký
          </th>
          <th scope="col" className="px-3 py-2">
            Điểm danh
          </th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {people.map((person) => (
          <RosterRow key={person.studentId} person={person} />
        ))}
      </tbody>
    </table>
  </div>
);

interface RosterPagerProps {
  readonly totalElements: number;
  readonly totalPages: number;
  // Trang của dữ liệu đang hiện. Khi đang tải trang khác, danh sách cũ vẫn hiện nên nhãn chưa đổi.
  readonly shownPage: number;
  readonly isLoadingAnotherPage: boolean;
  readonly onStepPage: (direction: number) => void;
}

const RosterPager: React.FC<RosterPagerProps> = ({
  totalElements,
  totalPages,
  shownPage,
  isLoadingAnotherPage,
  onStepPage,
}) => (
  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
    <span>
      {totalElements} người · Trang {shownPage + PAGE_NUMBER_OFFSET} / {totalPages}
    </span>
    <div className="flex items-center gap-2">
      <Button
        variant="outline"
        size="sm"
        disabled={shownPage === FIRST_PAGE || isLoadingAnotherPage}
        onClick={() => onStepPage(PAGE_STEP_BACK)}
        icon={<ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />}
      >
        Trang trước
      </Button>
      <Button
        variant="outline"
        size="sm"
        disabled={shownPage >= totalPages - PAGE_NUMBER_OFFSET || isLoadingAnotherPage}
        onClick={() => onStepPage(PAGE_STEP_FORWARD)}
        icon={<ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />}
      >
        Trang sau
      </Button>
    </div>
  </div>
);

interface RosterBodyProps {
  readonly page: number;
  readonly data: EventParticipantsPage | undefined;
  readonly error: unknown;
  readonly isLoadingAnotherPage: boolean;
  readonly onStepPage: (direction: number) => void;
  readonly onRestart: () => void;
}

const RosterBody: React.FC<RosterBodyProps> = ({
  page,
  data,
  error,
  isLoadingAnotherPage,
  onStepPage,
  onRestart,
}) => {
  if (!data) {
    if (error) {
      return <p className="px-4 py-6 text-sm text-red-700">{messageFor(error)}</p>;
    }
    return <p className="animate-pulse px-4 py-6 text-sm text-slate-500">Đang tải danh sách…</p>;
  }
  if (data.totalElements === 0) {
    return (
      <div className="px-4 py-3">
        <EmptyState
          title="Không có người tham gia"
          description="Chưa ai đăng ký hoặc không có ai khớp bộ lọc."
        />
      </div>
    );
  }
  if (page >= data.totalPages) {
    return (
      <div className="px-4 py-6 text-center text-sm text-slate-600">
        <p>Trang này không còn người tham gia.</p>
        <Button variant="outline" size="sm" className="mt-3" onClick={onRestart}>
          Về trang đầu
        </Button>
      </div>
    );
  }
  return (
    <>
      <RosterTable people={data.content} />
      <RosterPager
        totalElements={data.totalElements}
        totalPages={data.totalPages}
        shownPage={data.number}
        isLoadingAnotherPage={isLoadingAnotherPage}
        onStepPage={onStepPage}
      />
    </>
  );
};

interface RosterFieldIds {
  readonly search: string;
  readonly status: string;
  readonly attendance: string;
}

interface RosterPanelProps {
  readonly filters: RosterFilters;
  readonly ids: RosterFieldIds;
  readonly data: EventParticipantsPage | undefined;
  readonly error: unknown;
  readonly isLoadingAnotherPage: boolean;
  readonly onChange: (patch: RosterFilterPatch) => void;
  readonly onStepPage: (direction: number) => void;
  readonly onRestart: () => void;
  readonly onRefresh: () => void;
  readonly onOpenExport: () => void;
  readonly onClose: () => void;
}

const RosterFiltersBar: React.FC<{
  readonly filters: RosterFilters;
  readonly ids: RosterFieldIds;
  readonly onChange: (patch: RosterFilterPatch) => void;
}> = ({ filters, ids, onChange }) => (
  <div className="grid grid-cols-2 gap-3 px-4 py-3">
    <div className="col-span-2">
      <label htmlFor={ids.search} className="mb-1 block text-xs font-medium text-slate-600">
        Tìm theo MSSV hoặc họ tên
      </label>
      <input
        id={ids.search}
        type="search"
        value={filters.keyword}
        placeholder="MSSV hoặc họ tên"
        onChange={(event) => onChange({ keyword: event.target.value })}
        className={INPUT_CLASS}
      />
    </div>
    <div>
      <label htmlFor={ids.status} className="mb-1 block text-xs font-medium text-slate-600">
        Trạng thái đăng ký
      </label>
      <select
        id={ids.status}
        value={filters.status ?? NO_FILTER}
        onChange={(event) => onChange({ status: readStatusFilter(event.target.value) })}
        className={INPUT_CLASS}
      >
        <option value={NO_FILTER}>Đang giữ suất (mặc định)</option>
        {STATUS_FILTERS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
    <div>
      <label htmlFor={ids.attendance} className="mb-1 block text-xs font-medium text-slate-600">
        Trạng thái điểm danh
      </label>
      <select
        id={ids.attendance}
        value={filters.attendance ?? NO_FILTER}
        onChange={(event) => onChange({ attendance: readAttendanceFilter(event.target.value) })}
        className={INPUT_CLASS}
      >
        <option value={NO_FILTER}>Tất cả</option>
        {ATTENDANCE_FILTERS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  </div>
);

const RosterPanel: React.FC<RosterPanelProps> = ({
  filters,
  ids,
  data,
  error,
  isLoadingAnotherPage,
  onChange,
  onStepPage,
  onRestart,
  onRefresh,
  onOpenExport,
  onClose,
}) => (
  <aside
    id={PANEL_ID}
    aria-labelledby={PANEL_TITLE_ID}
    className="order-first flex max-h-[70vh] flex-col overflow-y-auto border-t border-slate-800 bg-white text-slate-900 xl:order-none xl:max-h-[calc(100vh-9rem)] xl:w-120 xl:shrink-0 xl:border-t-0 xl:border-l"
  >
    <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3">
      <h2 id={PANEL_TITLE_ID} className="text-base font-semibold text-slate-900">
        Người tham gia
      </h2>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onOpenExport}
          icon={<Download className="w-3.5 h-3.5" aria-hidden="true" />}
        >
          Xuất báo cáo
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={isLoadingAnotherPage}
          onClick={onRefresh}
          icon={<RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />}
        >
          Làm mới danh sách
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={onClose}
          aria-label="Đóng bảng theo dõi"
          icon={<X className="w-3.5 h-3.5" aria-hidden="true" />}
        >
          Đóng
        </Button>
      </div>
    </div>
    <RosterFiltersBar filters={filters} ids={ids} onChange={onChange} />
    <RosterBody
      page={filters.page}
      data={data}
      error={error}
      isLoadingAnotherPage={isLoadingAnotherPage}
      onStepPage={onStepPage}
      onRestart={onRestart}
    />
  </aside>
);

// Vị trí của `eventId` trong `queryKey` của `useQuery` bên dưới.
const EVENT_ID_IN_QUERY_KEY = 1;

interface LoadedParticipants {
  readonly eventId: string;
  readonly data: EventParticipantsPage;
  readonly updatedAt: number;
}

// Chỉ giữ danh sách cũ khi đổi trang hoặc bộ lọc trong cùng một sự kiện, không hiện số liệu của sự kiện trước.
const previousDataOfSameEvent = (
  eventId: string,
  previousData: EventParticipantsPage | undefined,
  previousQuery: { readonly queryKey: readonly unknown[] } | undefined
): EventParticipantsPage | undefined =>
  previousQuery?.queryKey[EVENT_ID_IN_QUERY_KEY] === eventId ? previousData : undefined;

export const EventParticipantsMonitor: React.FC<EventParticipantsMonitorProps> = ({
  eventId,
  eventTitle,
  children,
}) => {
  const [isRosterOpen, setIsRosterOpen] = useState(false);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [filters, setFilters] = useState<RosterFilters>(INITIAL_ROSTER_FILTERS);
  const [sentKeyword, setSentKeyword] = useState('');
  const [lastLoaded, setLastLoaded] = useState<LoadedParticipants | undefined>(undefined);
  const toggleRef = useRef<HTMLDivElement | null>(null);
  const searchId = useId();
  const statusId = useId();
  const attendanceId = useId();

  useEffect(() => {
    const timer = setTimeout(() => setSentKeyword(filters.keyword.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [filters.keyword]);

  const participants = useQuery({
    queryKey: ['event-participants', eventId, filters.status, filters.attendance, sentKeyword, filters.page],
    queryFn: () => fetchEventParticipants(eventId, buildQuery(filters, sentKeyword)),
    enabled: Boolean(eventId),
    retry: shouldRetry,
    refetchInterval: (query) => refreshIntervalFor(query.state.error),
    placeholderData: (previousData, previousQuery) =>
      previousDataOfSameEvent(eventId, previousData, previousQuery),
  });

  // Đang hiện dữ liệu tạm của trang khác hay trang mới bị lỗi: nhớ lần hỏi thành công gần nhất, vì lúc đó thư viện trả `dataUpdatedAt` bằng 0.
  const loadedHere = lastLoaded?.eventId === eventId ? lastLoaded : undefined;
  const loadedNow = participants.isPlaceholderData ? undefined : participants.data;
  // Ghi nhớ trong effect chứ không đổi state ngay khi render (QE-221 / BUG-FE-04).
  useEffect(() => {
    if (loadedNow) {
      // QE-221 yêu cầu không đổi state ngay trong render, nên effect là chỗ duy nhất còn lại để ghi nhớ lần hỏi thành công.
      // oxlint-disable-next-line react/set-state-in-effect
      setLastLoaded({ eventId, data: loadedNow, updatedAt: participants.dataUpdatedAt });
    }
  }, [eventId, loadedNow, participants.dataUpdatedAt]);
  // Sau khi server từ chối thì không hiện lại số liệu của lần trước; bộ đếm tính trên toàn sự kiện nên lần cũ vẫn đáng giữ khi chỉ là lỗi mạng.
  const summaryData =
    participants.data ?? (isClientError(participants.error) ? undefined : loadedHere?.data);
  // Điều ghi trong effect đến muộn hơn một lần render, nên dữ liệu vừa tải về lấy mốc thời gian thẳng từ truy vấn;
  // mốc đã nhớ chỉ dùng khi đang hiện dữ liệu tạm hoặc khi trang mới bị lỗi.
  const shownAt = loadedNow
    ? participants.dataUpdatedAt
    : (loadedHere?.updatedAt ?? NO_TIMESTAMP);

  const retry = (): void => {
    void participants.refetch();
  };
  // Nút đóng biến mất cùng panel nên đưa focus về nút đã mở panel.
  const closeRoster = (): void => {
    setIsRosterOpen(false);
    toggleRef.current?.querySelector('button')?.focus();
  };
  const changeFilters = (patch: RosterFilterPatch): void => {
    setFilters((current) => ({ ...current, ...patch, page: FIRST_PAGE }));
  };
  const stepPage = (direction: number): void => {
    setFilters((current) => ({ ...current, page: current.page + direction }));
  };

  const ids: RosterFieldIds = { search: searchId, status: statusId, attendance: attendanceId };
  const trimmedKeyword = filters.keyword.trim();
  const canReconcileSourceCount =
    Boolean(filters.status) &&
    !participants.isPlaceholderData &&
    !participants.isError &&
    trimmedKeyword === sentKeyword;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <section
        aria-label="Tổng quan người tham gia"
        className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-6 py-3"
      >
        <SummaryStatus
          data={summaryData}
          error={participants.error}
          updatedAt={shownAt}
          onRetry={retry}
        />
        <div ref={toggleRef}>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className={DARK_BUTTON_CLASS}
            aria-expanded={isRosterOpen}
            aria-controls={PANEL_ID}
            onClick={() => setIsRosterOpen((open) => !open)}
            icon={<Users className="w-4 h-4" aria-hidden="true" />}
          >
            Theo dõi người tham gia
          </Button>
        </div>
      </section>
      {/* Cạnh nhau từ 1280px: cột mã QR rộng tối thiểu 592px khi mã dự phòng dài như server trả, cộng panel 480px thì 1024px tràn ngang. */}
      <div className="flex min-h-0 flex-1 flex-col xl:flex-row">
        <div className="flex flex-1 flex-col items-center justify-center p-6 sm:p-10">{children}</div>
        {isRosterOpen && (
          <RosterPanel
            filters={filters}
            ids={ids}
            data={participants.data}
            error={participants.error}
            isLoadingAnotherPage={participants.isPlaceholderData}
            onChange={changeFilters}
            onStepPage={stepPage}
            onRestart={() => changeFilters({})}
            onRefresh={retry}
            onOpenExport={() => setIsExportOpen(true)}
            onClose={closeRoster}
          />
        )}
      </div>
      <EventExportModal
        open={isExportOpen}
        events={[{ id: eventId, title: eventTitle || `Sự kiện ${eventId}` }]}
        initialEventId={eventId}
        initialFilters={{
          status: filters.status,
          attendance: filters.attendance,
          q: trimmedKeyword || undefined,
        }}
        sourceRowCount={canReconcileSourceCount ? participants.data?.totalElements : undefined}
        onClose={() => setIsExportOpen(false)}
      />
    </div>
  );
};
