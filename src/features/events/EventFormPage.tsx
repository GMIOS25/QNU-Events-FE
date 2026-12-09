import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  fetchEvent,
  createEvent,
  updateEvent,
  fetchClasses,
  fetchActivityCategories,
} from '../../api/events';
import { Button } from '../../components/Button';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Field } from '../../components/Field';
import { ErrorBanner } from '../../components/ErrorBanner';
import {
  AlertTriangle,
  ArrowLeft,
  Save,
  Calendar,
  Users,
  Award,
  MapPin,
  LocateFixed,
  Lock,
  QrCode,
  RotateCcw,
  ImageIcon,
} from 'lucide-react';
import { toLocalDateTimeInput } from '../../lib/time';
import { type AttendanceMethod, type EventDetail, type EventUpsert, COMMON_ACTIVITY_TYPES } from './types';
import { PoolEditor } from './PoolEditor';
import {
  mergePoolErrors,
  poolDraftsFromEvent,
  splitServerFieldErrors,
  toPoolUpsert,
  validatePoolDrafts,
} from './poolUtils';
import type { PoolDraft, PoolErrors } from './poolUtils';
import {
  buildLockedPayload,
  describeEditMode,
  describeLockedFields,
  lockedFieldsFrom,
  validateLockedCapacities,
} from './publishedEdit';
import {
  DEFAULT_GPS_RADIUS_METERS,
  MAX_GPS_RADIUS_METERS,
  MIN_GPS_RADIUS_METERS,
  requestCurrentGpsPosition,
} from '../attendance/gpsUtils';

const MAX_TITLE_LENGTH = 255;
// Thông điệp mặc định của VERSION_CONFLICT phía backend; thông điệp riêng thì hiện nguyên văn.
const DEFAULT_VERSION_CONFLICT_MESSAGE = 'Dữ liệu đã bị thay đổi bởi người khác, vui lòng tải lại.';
const INVALID_POOLS_MESSAGE =
  'Thông tin pool giữ chỗ chưa hợp lệ. Xem các trường được đánh dấu bên dưới.';

// Lỗi pool hiện ngay trong phần pool (cuối form, sát nút lưu) thay vì ở banner đầu trang.
class InvalidPoolsError extends Error {}

// Sức chứa thấp hơn số suất đã cấp: lỗi từng pool hiện dưới ô đó, lỗi tổng số chỗ hiện ở banner.
class LockedCapacityError extends Error {
  quotaError: string | null;
  poolErrors: PoolErrors;

  constructor(quotaError: string | null, poolErrors: PoolErrors) {
    super(quotaError ?? 'Sức chứa pool chưa hợp lệ.');
    this.quotaError = quotaError;
    this.poolErrors = poolErrors;
  }
}

const LOCKED_INPUT_CLASS = 'disabled:bg-slate-50 disabled:text-slate-500 disabled:cursor-not-allowed';

// Phần không được sửa bọc trong <fieldset disabled> để trình duyệt tự khóa mọi ô bên trong.
// Legend ẩn tên nhóm để trình đọc màn hình báo cả tên phần bị khóa.
function FormSection({
  locked,
  label,
  className,
  children,
}: {
  locked: boolean;
  label: string;
  className: string;
  children: React.ReactNode;
}) {
  if (!locked) return <div className={className}>{children}</div>;
  return (
    <fieldset
      disabled
      className={`${className} min-w-0 [&_input:disabled]:bg-slate-50 [&_select:disabled]:bg-slate-50 [&_textarea:disabled]:bg-slate-50 [&_input:disabled]:text-slate-500 [&_select:disabled]:text-slate-500 [&_textarea:disabled]:text-slate-500 [&_input:disabled]:cursor-not-allowed [&_select:disabled]:cursor-not-allowed [&_textarea:disabled]:cursor-not-allowed [&_button:disabled]:cursor-not-allowed [&_label]:cursor-default`}
    >
      <legend className="sr-only">{label}</legend>
      <p className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
        <Lock className="w-3.5 h-3.5" aria-hidden="true" />
        Đã khóa
      </p>
      {children}
    </fieldset>
  );
}

// Thông báo tĩnh, không phải vùng live như thông báo toast (role="status").
function EditNotice({ children }: { children: React.ReactNode }) {
  return (
    <div
      role="note"
      className="mb-6 flex items-start gap-3 p-4 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-sm"
    >
      <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
      <p>{children}</p>
    </div>
  );
}

// Cùng quy tắc với backend: chỉ nhận địa chỉ http/https có tên host và không chứa khoảng trắng.
// Không dùng `new URL` vì nó chấp nhận cả "https:///banner.png" (hiểu thành host) trong khi backend từ chối.
function isHttpUrl(value: string): boolean {
  const match = /^(https?):\/\/([^/?#]*)/i.exec(value);
  if (!match || /\s/.test(value)) return false;
  const authority = match[2];
  return authority.slice(authority.lastIndexOf('@') + 1).split(':')[0].length > 0;
}

export const EventFormPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Form State
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [bannerUrl, setBannerUrl] = useState('');
  const [organizerUnit, setOrganizerUnit] = useState('');
  const [participationConditions, setParticipationConditions] = useState('');
  const [participationFee, setParticipationFee] = useState('');
  const [allowOfflineSync, setAllowOfflineSync] = useState(true);
  const [evidenceDeadline, setEvidenceDeadline] = useState('');
  const [pools, setPools] = useState<PoolDraft[]>([]);
  const [poolErrorsVisible, setPoolErrorsVisible] = useState(false);
  const [serverPoolErrors, setServerPoolErrors] = useState<PoolErrors>({});
  const [location, setLocation] = useState('');
  const [startAt, setStartAt] = useState('');
  const [endAt, setEndAt] = useState('');
  const [registrationDeadline, setRegistrationDeadline] = useState('');
  const [attendanceOpenAt, setAttendanceOpenAt] = useState('');
  const [attendanceCloseAt, setAttendanceCloseAt] = useState('');
  const [attendanceMethod, setAttendanceMethod] = useState<AttendanceMethod>('DYNAMIC_QR');
  const [gpsLat, setGpsLat] = useState('');
  const [gpsLng, setGpsLng] = useState('');
  const [allowedRadiusMeters, setAllowedRadiusMeters] = useState(String(DEFAULT_GPS_RADIUS_METERS));
  const [isLocatingVenue, setIsLocatingVenue] = useState(false);
  const [quotaTotal, setQuotaTotal] = useState('50');
  const [activityType, setActivityType] = useState('Hội thảo khoa học');
  const [activityPoints, setActivityPoints] = useState('5');
  const [selectedClassIds, setSelectedClassIds] = useState<string[]>([]);
  const [version, setVersion] = useState<number | undefined>(undefined);
  const [confirmRevertToDraft, setConfirmRevertToDraft] = useState(false);
  const hydratedEventKeyRef = useRef<string | null>(null);

  // Load Classes
  const { data: classes } = useQuery({
    queryKey: ['classes'],
    queryFn: fetchClasses,
  });

  const { data: activityCategories } = useQuery({
    queryKey: ['activity-categories'],
    queryFn: fetchActivityCategories,
  });
  const categoryNames = activityCategories?.map((category) => category.name) ?? [];
  const knownActivityTypes =
    categoryNames.length > 0 ? categoryNames : [...COMMON_ACTIVITY_TYPES];
  // Sự kiện cũ có thể mang loại hoạt động không nằm trong danh mục; giữ nguyên lựa chọn đó.
  const activityTypeOptions =
    isEdit && activityType && !knownActivityTypes.includes(activityType)
      ? [activityType, ...knownActivityTypes]
      : knownActivityTypes;
  // Khi tạo mới, chỉ gửi một loại nằm trong danh mục đang có.
  const selectedActivityType = activityTypeOptions.includes(activityType)
    ? activityType
    : (activityTypeOptions[0] ?? '');

  const audienceClassOptions = (classes ?? []).filter((orgClass) =>
    selectedClassIds.includes(orgClass.id)
  );
  const audienceClassCodes = audienceClassOptions.map((orgClass) => orgClass.code);

  // Sau một lần gửi thất bại vì pool, lỗi pool được tính lại theo dữ liệu hiện tại nên không bị cũ.
  const poolValidation = poolErrorsVisible
    ? validatePoolDrafts(pools, Number(quotaTotal), audienceClassCodes)
    : undefined;
  const poolErrors: PoolErrors = mergePoolErrors(poolValidation?.pools, serverPoolErrors);
  const poolMessage = !poolValidation
    ? null
    : Object.keys(poolValidation.pools).length > 0
      ? INVALID_POOLS_MESSAGE
      : (poolValidation.totalError ?? null);

  // Load existing event if editing
  const {
    data: existingEvent,
    isLoading: isLoadingEvent,
    refetch: refetchEvent,
  } = useQuery({
    queryKey: ['event', id],
    queryFn: () => fetchEvent(id!),
    enabled: isEdit,
  });

  // Hydrate form state once per loaded event version (tránh setState trong queryFn và lệch múi giờ UTC, BUG-02)
  useEffect(() => {
    if (!isEdit || !existingEvent) return;
    const key = `${existingEvent.id}:${existingEvent.version}`;
    if (hydratedEventKeyRef.current === key) return;
    hydratedEventKeyRef.current = key;
    setTitle(existingEvent.title);
    setDescription(existingEvent.description || '');
    setLocation(existingEvent.location);
    setStartAt(toLocalDateTimeInput(existingEvent.startAt));
    setEndAt(toLocalDateTimeInput(existingEvent.endAt));
    setRegistrationDeadline(toLocalDateTimeInput(existingEvent.registrationDeadline));
    setAttendanceOpenAt(toLocalDateTimeInput(existingEvent.attendanceOpenAt));
    setAttendanceCloseAt(toLocalDateTimeInput(existingEvent.attendanceCloseAt));
    setAttendanceMethod(existingEvent.attendanceMethod ?? 'DYNAMIC_QR');
    setGpsLat(existingEvent.gpsLat != null ? String(existingEvent.gpsLat) : '');
    setGpsLng(existingEvent.gpsLng != null ? String(existingEvent.gpsLng) : '');
    setAllowedRadiusMeters(
      existingEvent.allowedRadiusMeters != null
        ? String(existingEvent.allowedRadiusMeters)
        : String(DEFAULT_GPS_RADIUS_METERS)
    );
    setQuotaTotal(String(existingEvent.quotaTotal));
    setActivityType(existingEvent.activityType);
    setActivityPoints(String(existingEvent.activityPoints));
    setBannerUrl(existingEvent.bannerUrl || '');
    setOrganizerUnit(existingEvent.organizerUnit || '');
    setParticipationConditions(existingEvent.participationConditions || '');
    setParticipationFee(existingEvent.participationFee || '');
    setAllowOfflineSync(existingEvent.allowOfflineSync ?? true);
    setEvidenceDeadline(toLocalDateTimeInput(existingEvent.evidenceDeadline));
    setPools(poolDraftsFromEvent(existingEvent.pools));
    setSelectedClassIds(existingEvent.audienceClassIds || []);
    setVersion(existingEvent.version);
  }, [isEdit, existingEvent]);

  const editMode = isEdit && existingEvent ? describeEditMode(existingEvent) : 'DRAFT';
  const isLockedEdit = editMode === 'PUBLISHED_LOCKED';

  // Sự kiện đã có đăng ký: chỉ kiểm tra bốn thứ được sửa; trường khác lấy nguyên từ dữ liệu đã tải.
  const saveLocked = async (stored: EventDetail) => {
    if (!title.trim() || title.trim().length < 3) {
      throw new Error('Tiêu đề sự kiện phải từ 3 ký tự trở lên.');
    }
    if (title.trim().length > MAX_TITLE_LENGTH) {
      throw new Error(`Tiêu đề sự kiện không vượt quá ${MAX_TITLE_LENGTH} ký tự.`);
    }
    const parsedQuota = Number(quotaTotal);
    if (!quotaTotal.trim() || !Number.isInteger(parsedQuota) || parsedQuota < 1) {
      throw new Error('Chỉ tiêu số lượng tham gia phải là số nguyên tối thiểu từ 1.');
    }
    if (pools.length > 0) {
      const poolValidation = validatePoolDrafts(pools, parsedQuota, audienceClassCodes);
      if (Object.keys(poolValidation.pools).length > 0 || poolValidation.totalError) {
        throw new InvalidPoolsError();
      }
    }
    const changes = { title: title.trim(), description, quotaTotal: parsedQuota, pools };
    const capacity = validateLockedCapacities(stored, changes);
    if (capacity.quotaError || Object.keys(capacity.poolErrors).length > 0) {
      throw new LockedCapacityError(capacity.quotaError, capacity.poolErrors);
    }
    if (version === undefined) {
      throw new Error('Chưa tải được thông tin sự kiện. Vui lòng tải lại trang rồi thử lại.');
    }
    return updateEvent(id!, buildLockedPayload(stored, changes, version));
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (isLockedEdit && existingEvent) {
        return saveLocked(existingEvent);
      }
      // Validate
      if (!title.trim() || title.trim().length < 3) {
        throw new Error('Tiêu đề sự kiện phải từ 3 ký tự trở lên.');
      }
      if (title.trim().length > MAX_TITLE_LENGTH) {
        throw new Error(`Tiêu đề sự kiện không vượt quá ${MAX_TITLE_LENGTH} ký tự.`);
      }
      if (!location.trim()) {
        throw new Error('Vui lòng nhập địa điểm tổ chức.');
      }
      const parsedQuota = Number(quotaTotal);
      if (!quotaTotal.trim() || !Number.isInteger(parsedQuota) || parsedQuota < 1) {
        throw new Error('Chỉ tiêu số lượng tham gia phải là số nguyên tối thiểu từ 1.');
      }
      const parsedPoints = Number(activityPoints);
      if (!activityPoints.trim() || !Number.isInteger(parsedPoints) || parsedPoints < 0) {
        throw new Error('Điểm rèn luyện phải là số nguyên lớn hơn hoặc bằng 0.');
      }
      if (!selectedActivityType.trim()) {
        throw new Error('Vui lòng nhập loại hoạt động rèn luyện.');
      }
      if (selectedActivityType.trim().length > 50) {
        throw new Error('Loại hoạt động rèn luyện không vượt quá 50 ký tự.');
      }
      if (!startAt || !endAt) {
        throw new Error('Vui lòng chọn thời gian bắt đầu và kết thúc.');
      }
      if (new Date(endAt) <= new Date(startAt)) {
        throw new Error('Thời gian kết thúc phải diễn ra sau thời gian bắt đầu.');
      }
      if (!registrationDeadline) {
        throw new Error('Vui lòng chọn hạn chót đăng ký.');
      }
      if (!attendanceOpenAt || !attendanceCloseAt) {
        throw new Error('Vui lòng thiết lập cửa sổ điểm danh (bắt đầu và kết thúc).');
      }
      if (new Date(attendanceCloseAt) <= new Date(attendanceOpenAt)) {
        throw new Error('Thời gian đóng điểm danh phải sau thời gian mở điểm danh.');
      }
      if (new Date(registrationDeadline) > new Date(attendanceCloseAt)) {
        throw new Error('Hạn chót đăng ký phải trước hoặc bằng thời gian đóng điểm danh.');
      }
      if (selectedClassIds.length === 0) {
        throw new Error('Vui lòng chọn ít nhất một lớp đối tượng được tham gia sự kiện.');
      }
      if (evidenceDeadline && new Date(evidenceDeadline) < new Date(attendanceCloseAt)) {
        throw new Error('Hạn nộp minh chứng phải lớn hơn hoặc bằng thời gian đóng điểm danh.');
      }
      if (bannerUrl.trim() && !isHttpUrl(bannerUrl.trim())) {
        throw new Error('Đường dẫn banner phải là địa chỉ http:// hoặc https://.');
      }
      if (pools.length > 0) {
        const poolValidation = validatePoolDrafts(pools, parsedQuota, audienceClassCodes);
        if (Object.keys(poolValidation.pools).length > 0 || poolValidation.totalError) {
          throw new InvalidPoolsError();
        }
      }

      let parsedGpsLat: number | null = null;
      let parsedGpsLng: number | null = null;
      let parsedRadius: number | null = null;

      if (attendanceMethod === 'GPS') {
        parsedGpsLat = Number(gpsLat);
        parsedGpsLng = Number(gpsLng);
        parsedRadius = allowedRadiusMeters.trim() ? Number(allowedRadiusMeters) : DEFAULT_GPS_RADIUS_METERS;

        if (!gpsLat.trim() || !Number.isFinite(parsedGpsLat) || parsedGpsLat < -90 || parsedGpsLat > 90) {
          throw new Error('Vĩ độ tâm sự kiện (Latitude) phải là số hợp lệ trong khoảng [-90, 90].');
        }
        if (!gpsLng.trim() || !Number.isFinite(parsedGpsLng) || parsedGpsLng < -180 || parsedGpsLng > 180) {
          throw new Error('Kinh độ tâm sự kiện (Longitude) phải là số hợp lệ trong khoảng [-180, 180].');
        }
        if (
          !Number.isInteger(parsedRadius) ||
          parsedRadius < MIN_GPS_RADIUS_METERS ||
          parsedRadius > MAX_GPS_RADIUS_METERS
        ) {
          throw new Error(
            `Bán kính điểm danh GPS phải là số nguyên từ ${MIN_GPS_RADIUS_METERS} đến ${MAX_GPS_RADIUS_METERS} mét.`
          );
        }
      }

      const payload: EventUpsert = {
        title: title.trim(),
        description: description.trim() || undefined,
        location: location.trim(),
        startAt: new Date(startAt).toISOString(),
        endAt: new Date(endAt).toISOString(),
        registrationDeadline: new Date(registrationDeadline).toISOString(),
        attendanceOpenAt: new Date(attendanceOpenAt).toISOString(),
        attendanceCloseAt: new Date(attendanceCloseAt).toISOString(),
        attendanceMethod,
        quotaTotal: parsedQuota,
        audienceClassIds: selectedClassIds,
        activityType: selectedActivityType.trim(),
        activityPoints: parsedPoints,
        ...(attendanceMethod === 'GPS'
          ? {
              gpsLat: parsedGpsLat,
              gpsLng: parsedGpsLng,
              allowedRadiusMeters: parsedRadius,
            }
          : {}),
        ...(bannerUrl.trim() ? { bannerUrl: bannerUrl.trim() } : {}),
        ...(organizerUnit.trim() ? { organizerUnit: organizerUnit.trim() } : {}),
        ...(participationConditions.trim()
          ? { participationConditions: participationConditions.trim() }
          : {}),
        ...(participationFee.trim() ? { participationFee: participationFee.trim() } : {}),
        allowOfflineSync,
        ...(evidenceDeadline ? { evidenceDeadline: new Date(evidenceDeadline).toISOString() } : {}),
        // PUT thay toàn bộ pool nên luôn gửi đủ danh sách, kể cả rỗng.
        pools: pools.map(toPoolUpsert),
      };

      if (isEdit && id) {
        if (version === undefined) {
          throw new Error('Chưa tải được thông tin sự kiện. Vui lòng tải lại trang rồi thử lại.');
        }
        return updateEvent(id, { ...payload, version });
      } else {
        return createEvent(payload);
      }
    },
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ['events'] });
      queryClient.invalidateQueries({ queryKey: ['event', saved.id] });
      navigate(`/events/${saved.id}`);
    },
    onError: (err: unknown) => {
      // Lỗi hiện ở banner đầu trang nên phải đóng hộp thoại xác nhận, kẻo nó che mất banner.
      setConfirmRevertToDraft(false);
      if (err instanceof InvalidPoolsError) {
        setPoolErrorsVisible(true);
        setErrorMessage(null);
        return;
      }
      if (err instanceof LockedCapacityError) {
        setServerPoolErrors(err.poolErrors);
        setErrorMessage(err.quotaError);
        return;
      }
      const apiErr = (err as { apiError?: { code?: string; message?: string; details?: { fields?: Record<string, string> } } })?.apiError;
      const split = splitServerFieldErrors(apiErr?.details);
      // Luôn thay bằng bộ lỗi mới: lần gửi sau không còn lỗi pool thì dấu lỗi cũ cũng biến mất.
      setServerPoolErrors(split.pools);
      const code = apiErr?.code || (err as Error)?.message;
      // Mất mạng ném TypeError với thông điệp của trình duyệt ("Failed to fetch") nên không đưa thẳng lên màn hình.
      const ownMessage = err instanceof TypeError ? null : ((err as Error)?.message ?? null);
      let msg = apiErr?.message || ownMessage || 'Không thể lưu sự kiện.';
      const lockedFields = lockedFieldsFrom(err);
      if (lockedFields) {
        msg = `${msg} (Các trường không được sửa: ${describeLockedFields(lockedFields, pools)}.)`;
      } else if (
        code === 'VERSION_CONFLICT' &&
        (!apiErr?.message || apiErr.message === DEFAULT_VERSION_CONFLICT_MESSAGE)
      ) {
        msg = 'Dữ liệu sự kiện đã bị thay đổi bởi người khác. Vui lòng tải lại trang và thử lại.';
      } else if (apiErr?.details?.fields && Object.keys(apiErr.details.fields).length > 0) {
        const fieldMessages = [...Object.values(split.fields), ...split.poolListErrors].join(' ');
        if (fieldMessages) {
          msg = `${msg} (${fieldMessages})`;
        }
      }
      setErrorMessage(msg);
    },
  });

  const toggleClassId = (classId: string) => {
    setSelectedClassIds((prev) =>
      prev.includes(classId) ? prev.filter((c) => c !== classId) : [...prev, classId]
    );
  };

  const selectAllClasses = () => {
    if (classes) {
      setSelectedClassIds(classes.map((c) => c.id));
    }
  };

  if (isEdit && isLoadingEvent) {
    return (
      <div className="max-w-4xl mx-auto p-12 text-center text-slate-500 text-sm">
        Đang tải thông tin sự kiện...
      </div>
    );
  }

  if (isEdit && !existingEvent) {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="mb-6">
          <Link to="/events">
            <Button variant="ghost" size="sm" icon={<ArrowLeft className="w-4 h-4" />}>
              Quay lại danh sách
            </Button>
          </Link>
        </div>
        <ErrorBanner message="Không tải được thông tin sự kiện để chỉnh sửa." />
        <div className="mt-4">
          <Button
            variant="outline"
            size="sm"
            onClick={() => refetchEvent()}
            icon={<RotateCcw className="w-3.5 h-3.5" />}
          >
            Thử lại
          </Button>
        </div>
      </div>
    );
  }

  if (editMode === 'CANCELLED') {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="mb-6">
          <Link to={`/events/${id}`}>
            <Button variant="ghost" size="sm" icon={<ArrowLeft className="w-4 h-4" />}>
              Quay lại chi tiết sự kiện
            </Button>
          </Link>
        </div>
        <ErrorBanner message="Sự kiện đã hủy nên không thể chỉnh sửa." />
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <div className="mb-6">
        <Link to="/events">
          <Button variant="ghost" size="sm" icon={<ArrowLeft className="w-4 h-4" />}>
            Quay lại danh sách
          </Button>
        </Link>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-xs">
        <h1 className="text-2xl font-bold text-slate-900 mb-1">
          {isEdit ? 'Chỉnh sửa sự kiện' : 'Tạo sự kiện mới'}
        </h1>
        <p className="text-sm text-slate-500 mb-6">
          Điền đầy đủ các thông tin chi tiết để lập kế hoạch và công bố sự kiện tới sinh viên.
        </p>

        {editMode === 'PUBLISHED_LOCKED' && (
          <EditNotice>
            Sự kiện đã có sinh viên đăng ký nên chỉ sửa được tiêu đề, mô tả, tổng số chỗ và sức chứa từng
            pool. Các thông tin khác đã khóa.
          </EditNotice>
        )}
        {editMode === 'PUBLISHED_OPEN' && (
          <EditNotice>
            Sự kiện đã công bố nhưng chưa có sinh viên đăng ký nên bạn sửa được mọi thông tin. Lưu thay
            đổi sẽ đưa sự kiện về trạng thái bản nháp: sinh viên tạm thời không thấy sự kiện cho tới khi
            bạn xem trước và công bố lại.
          </EditNotice>
        )}

        {errorMessage && (
          <div className="mb-6">
            <ErrorBanner message={errorMessage} onDismiss={() => setErrorMessage(null)} />
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (editMode === 'PUBLISHED_OPEN') {
              setConfirmRevertToDraft(true);
              return;
            }
            saveMutation.mutate();
          }}
          className="space-y-6"
        >
          {/* Section: Thông tin chung */}
          <div className="border-b border-slate-100 pb-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-blue-600" />
              Thông tin chung
            </h2>

            <Field
              label="Tiêu đề sự kiện"
              placeholder="VD: Hội thảo Công nghệ Trí tuệ Nhân tạo & Tương lai CNTT"
              maxLength={MAX_TITLE_LENGTH}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />

            <div className="w-full flex flex-col gap-1 text-left">
              <label className="text-sm font-medium text-slate-700">Mô tả sự kiện</label>
              <textarea
                rows={3}
                placeholder="Mô tả tóm tắt nội dung, diễn giả, quyền lợi của người tham gia..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-3.5 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field
                label="Địa điểm tổ chức"
                placeholder="VD: Hội trường A - Trường ĐH Quy Nhơn"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                disabled={isLockedEdit}
                className={isLockedEdit ? LOCKED_INPUT_CLASS : undefined}
                required
              />

              <Field
                label="Chỉ tiêu số lượng tham gia (suất)"
                type="number"
                min={1}
                value={quotaTotal}
                onChange={(e) => setQuotaTotal(e.target.value)}
                required
              />
            </div>
          </div>

          {/* Section: Thông tin mở rộng */}
          <FormSection locked={isLockedEdit} label="Thông tin mở rộng" className="border-b border-slate-100 pb-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-blue-600" />
              Thông tin mở rộng
            </h2>

            <Field
              label="Đường dẫn banner (tùy chọn)"
              inputMode="url"
              maxLength={500}
              placeholder="https://example.edu/banner.jpg"
              value={bannerUrl}
              onChange={(e) => setBannerUrl(e.target.value)}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field
                label="Đơn vị tổ chức (tùy chọn)"
                maxLength={150}
                placeholder="VD: Khoa Công nghệ thông tin"
                value={organizerUnit}
                onChange={(e) => setOrganizerUnit(e.target.value)}
              />
              <Field
                label="Phí tham gia (tùy chọn)"
                maxLength={150}
                placeholder="VD: Miễn phí"
                value={participationFee}
                onChange={(e) => setParticipationFee(e.target.value)}
              />
            </div>

            <div className="w-full flex flex-col gap-1 text-left">
              <label
                htmlFor="event-participation-conditions"
                className="text-sm font-medium text-slate-700"
              >
                Điều kiện tham gia (tùy chọn)
              </label>
              <textarea
                id="event-participation-conditions"
                rows={3}
                placeholder="Điều kiện để sinh viên được tham gia sự kiện..."
                value={participationConditions}
                onChange={(e) => setParticipationConditions(e.target.value)}
                className="w-full px-3.5 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </FormSection>

          {/* Section: Thời gian sự kiện & Đăng ký */}
          <FormSection locked={isLockedEdit} label="Lịch trình & Đăng ký" className="border-b border-slate-100 pb-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-blue-600" />
              Lịch trình & Đăng ký
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field
                label="Thời gian bắt đầu sự kiện"
                type="datetime-local"
                value={startAt}
                onChange={(e) => setStartAt(e.target.value)}
                required
              />

              <Field
                label="Thời gian kết thúc sự kiện"
                type="datetime-local"
                value={endAt}
                onChange={(e) => setEndAt(e.target.value)}
                required
              />
            </div>

            <Field
              label="Hạn chót sinh viên đăng ký giữ chỗ"
              type="datetime-local"
              value={registrationDeadline}
              onChange={(e) => setRegistrationDeadline(e.target.value)}
              required
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field
                label={
                  attendanceMethod === 'GPS'
                    ? 'Mở cửa sổ điểm danh GPS'
                    : attendanceMethod === 'EVIDENCE'
                      ? 'Mở cửa sổ điểm danh minh chứng'
                      : 'Mở cửa sổ điểm danh QR'
                }
                type="datetime-local"
                value={attendanceOpenAt}
                onChange={(e) => setAttendanceOpenAt(e.target.value)}
                required
              />

              <Field
                label={
                  attendanceMethod === 'GPS'
                    ? 'Đóng cửa sổ điểm danh GPS'
                    : attendanceMethod === 'EVIDENCE'
                      ? 'Đóng cửa sổ điểm danh minh chứng'
                      : 'Đóng cửa sổ điểm danh QR'
                }
                type="datetime-local"
                value={attendanceCloseAt}
                onChange={(e) => setAttendanceCloseAt(e.target.value)}
                required
              />
            </div>

            <Field
              label="Hạn nộp minh chứng (tùy chọn)"
              type="datetime-local"
              hint="Để trống: bằng thời điểm đóng điểm danh cộng 24 giờ."
              value={evidenceDeadline}
              onChange={(e) => setEvidenceDeadline(e.target.value)}
            />

            {/* Phương thức điểm danh (DYNAMIC_QR / GPS / EVIDENCE) */}
            <div className="space-y-3 pt-2">
              <label className="text-sm font-medium text-slate-700 block">Phương thức điểm danh</label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label
                  className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${
                    attendanceMethod === 'DYNAMIC_QR'
                      ? 'bg-blue-50 border-blue-300 text-blue-950'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="radio"
                    name="attendanceMethod"
                    value="DYNAMIC_QR"
                    checked={attendanceMethod === 'DYNAMIC_QR'}
                    onChange={() => setAttendanceMethod('DYNAMIC_QR')}
                    className="mt-1 text-blue-600 focus:ring-blue-500"
                  />
                  <div>
                    <div className="font-semibold text-sm flex items-center gap-1.5">
                      <QrCode className="w-4 h-4 text-blue-600" />
                      QR Động
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Chiếu mã QR xoay vòng mỗi 10 giây tại hội trường để sinh viên quét.
                    </p>
                  </div>
                </label>

                <label
                  className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${
                    attendanceMethod === 'GPS'
                      ? 'bg-teal-50 border-teal-300 text-teal-950'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="radio"
                    name="attendanceMethod"
                    value="GPS"
                    checked={attendanceMethod === 'GPS'}
                    onChange={() => setAttendanceMethod('GPS')}
                    className="mt-1 text-teal-600 focus:ring-teal-500"
                  />
                  <div>
                    <div className="font-semibold text-sm flex items-center gap-1.5">
                      <MapPin className="w-4 h-4 text-teal-600" />
                      Vị trí GPS
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Kiểm tra tọa độ sinh viên nằm trong bán kính địa điểm tổ chức.
                    </p>
                  </div>
                </label>

                <label
                  className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${
                    attendanceMethod === 'EVIDENCE'
                      ? 'bg-amber-50 border-amber-300 text-amber-950'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="radio"
                    name="attendanceMethod"
                    value="EVIDENCE"
                    checked={attendanceMethod === 'EVIDENCE'}
                    onChange={() => setAttendanceMethod('EVIDENCE')}
                    className="mt-1 text-amber-600 focus:ring-amber-500"
                  />
                  <div>
                    <div className="font-semibold text-sm flex items-center gap-1.5">
                      <ImageIcon className="w-4 h-4 text-amber-600" />
                      Ảnh minh chứng
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Sinh viên tải ảnh minh chứng tham gia để Ban cán sự duyệt.
                    </p>
                  </div>
                </label>
              </div>

              {attendanceMethod === 'GPS' && (
                <div
                  data-testid="gps-config-section"
                  className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-slate-700">
                      Cấu hình tọa độ tâm & bán kính điểm danh GPS
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      loading={isLocatingVenue}
                      icon={<LocateFixed className="w-3.5 h-3.5" />}
                      onClick={async () => {
                        setErrorMessage(null);
                        setIsLocatingVenue(true);
                        try {
                          const pos = await requestCurrentGpsPosition();
                          setGpsLat(pos.latitude.toFixed(6));
                          setGpsLng(pos.longitude.toFixed(6));
                        } catch (err: unknown) {
                          setErrorMessage(
                            err instanceof Error ? err.message : 'Không thể lấy tọa độ GPS hiện tại.'
                          );
                        } finally {
                          setIsLocatingVenue(false);
                        }
                      }}
                    >
                      Lấy tọa độ hiện tại
                    </Button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <Field
                      label="Vĩ độ tâm (Latitude)"
                      type="number"
                      step="any"
                      min={-90}
                      max={90}
                      placeholder="VD: 13.758900"
                      value={gpsLat}
                      onChange={(e) => setGpsLat(e.target.value)}
                      required
                    />
                    <Field
                      label="Kinh độ tâm (Longitude)"
                      type="number"
                      step="any"
                      min={-180}
                      max={180}
                      placeholder="VD: 109.218300"
                      value={gpsLng}
                      onChange={(e) => setGpsLng(e.target.value)}
                      required
                    />
                    <Field
                      label="Bán kính cho phép (mét)"
                      type="number"
                      min={MIN_GPS_RADIUS_METERS}
                      max={MAX_GPS_RADIUS_METERS}
                      placeholder={String(DEFAULT_GPS_RADIUS_METERS)}
                      value={allowedRadiusMeters}
                      onChange={(e) => setAllowedRadiusMeters(e.target.value)}
                      required
                    />
                  </div>
                </div>
              )}

              <div>
                <label
                  htmlFor="event-allow-offline-sync"
                  className="flex items-center gap-2 text-sm font-medium text-slate-700 cursor-pointer"
                >
                  <input
                    id="event-allow-offline-sync"
                    type="checkbox"
                    checked={allowOfflineSync}
                    onChange={(e) => setAllowOfflineSync(e.target.checked)}
                    aria-describedby="event-allow-offline-sync-hint"
                    className="rounded text-blue-600 focus:ring-blue-500"
                  />
                  Cho phép điểm danh ngoại tuyến
                </label>
                <p id="event-allow-offline-sync-hint" className="text-xs text-slate-500 mt-1">
                  Sinh viên có thể điểm danh khi mất mạng; dữ liệu được đồng bộ lại trong vòng 24
                  giờ sau khi đóng điểm danh.
                </p>
              </div>
            </div>
          </FormSection>

          {/* Section: Điểm rèn luyện & Đối tượng */}
          <FormSection locked={isLockedEdit} label="Điểm rèn luyện & Loại hoạt động" className="border-b border-slate-100 pb-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Award className="w-4 h-4 text-amber-500" />
              Điểm rèn luyện & Loại hoạt động
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="w-full flex flex-col gap-1 text-left">
                <label htmlFor="event-activity-type" className="text-sm font-medium text-slate-700">
                  Loại hoạt động rèn luyện <span className="text-red-500" aria-hidden="true">*</span>
                </label>
                <select
                  id="event-activity-type"
                  value={selectedActivityType}
                  onChange={(e) => setActivityType(e.target.value)}
                  className="w-full px-3.5 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 bg-white transition-colors outline-none focus:ring-2 focus:ring-offset-0 focus:border-blue-500 focus:ring-blue-200"
                >
                  {activityTypeOptions.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
              </div>

              <Field
                label="Điểm rèn luyện cộng thêm"
                type="number"
                min={0}
                value={activityPoints}
                onChange={(e) => setActivityPoints(e.target.value)}
                required
              />
            </div>
          </FormSection>

          {/* Section: Lớp đối tượng (Audience) */}
          <FormSection locked={isLockedEdit} label="Lớp đối tượng được mời tham gia" className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <Users className="w-4 h-4 text-teal-600" />
                Lớp đối tượng được mời tham gia ({selectedClassIds.length} lớp đã chọn)
              </h2>
              <Button type="button" variant="ghost" size="sm" onClick={selectAllClasses}>
                Chọn tất cả các lớp
              </Button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-48 overflow-y-auto p-3 bg-slate-50 border border-slate-200 rounded-xl">
              {classes?.map((c) => {
                const isSelected = selectedClassIds.includes(c.id);
                return (
                  <label
                    key={c.id}
                    className={`flex items-center gap-2 p-2 rounded-lg text-xs font-medium cursor-pointer transition-colors border ${
                      isSelected
                        ? 'bg-blue-50 border-blue-300 text-blue-900'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleClassId(c.id)}
                      className="rounded text-blue-600 focus:ring-blue-500"
                    />
                    <span className="truncate">{c.code} ({c.name})</span>
                  </label>
                );
              })}
            </div>
          </FormSection>

          {/* Section: Pool giữ chỗ */}
          <div className="border-t border-slate-100 pt-6 space-y-3">
            {poolMessage && <ErrorBanner message={poolMessage} />}
            <PoolEditor
              pools={pools}
              onChange={(nextPools) => {
                setPools(nextPools);
                setServerPoolErrors({});
              }}
              quotaTotal={Number(quotaTotal)}
              audienceClasses={audienceClassOptions}
              errors={poolErrors}
              structureLocked={isLockedEdit}
            />
          </div>

          {/* Form Actions */}
          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
            <Link to="/events">
              <Button type="button" variant="ghost">
                Hủy bỏ
              </Button>
            </Link>
            <Button
              type="submit"
              variant="primary"
              loading={saveMutation.isPending}
              icon={<Save className="w-4 h-4" />}
            >
              {isEdit ? 'Lưu thay đổi' : 'Tạo bản nháp sự kiện'}
            </Button>
          </div>
        </form>
      </div>

      <ConfirmDialog
        open={confirmRevertToDraft}
        title="Lưu thay đổi và đưa sự kiện về bản nháp?"
        description="Sự kiện đã công bố nhưng chưa có sinh viên đăng ký. Sau khi lưu, sự kiện chuyển về bản nháp và sinh viên tạm thời không thấy sự kiện cho tới khi bạn xem trước và công bố lại."
        confirmLabel="Lưu và về bản nháp"
        cancelLabel="Không lưu"
        loading={saveMutation.isPending}
        onConfirm={() => saveMutation.mutate()}
        onCancel={() => setConfirmRevertToDraft(false)}
      />
    </div>
  );
};

