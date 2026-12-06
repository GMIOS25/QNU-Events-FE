import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { fetchEvent, createEvent, updateEvent, fetchClasses } from '../../api/events';
import { Button } from '../../components/Button';
import { Field } from '../../components/Field';
import { ErrorBanner } from '../../components/ErrorBanner';
import { ArrowLeft, Save, Calendar, Users, Award, MapPin, LocateFixed, QrCode, RotateCcw } from 'lucide-react';
import { toLocalDateTimeInput } from '../../lib/time';
import { type AttendanceMethod, type EventUpsert, COMMON_ACTIVITY_TYPES } from './types';
import {
  DEFAULT_GPS_RADIUS_METERS,
  MAX_GPS_RADIUS_METERS,
  MIN_GPS_RADIUS_METERS,
  requestCurrentGpsPosition,
} from '../attendance/gpsUtils';

export const EventFormPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Form State
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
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
  const hydratedEventKeyRef = useRef<string | null>(null);

  // Load Classes
  const { data: classes } = useQuery({
    queryKey: ['classes'],
    queryFn: fetchClasses,
  });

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
    setSelectedClassIds(existingEvent.audienceClassIds || []);
    setVersion(existingEvent.version);
  }, [isEdit, existingEvent]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      // Validate
      if (!title.trim() || title.trim().length < 3) {
        throw new Error('Tiêu đề sự kiện phải từ 3 ký tự trở lên.');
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
      if (!activityType.trim()) {
        throw new Error('Vui lòng nhập loại hoạt động rèn luyện.');
      }
      if (activityType.trim().length > 50) {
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
        activityType: activityType.trim(),
        activityPoints: parsedPoints,
        ...(attendanceMethod === 'GPS'
          ? {
              gpsLat: parsedGpsLat,
              gpsLng: parsedGpsLng,
              allowedRadiusMeters: parsedRadius,
            }
          : {}),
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
      const apiErr = (err as { apiError?: { code?: string; message?: string; details?: { fields?: Record<string, string> } } })?.apiError;
      const code = apiErr?.code || (err as Error)?.message;
      let msg = apiErr?.message || (err as Error)?.message || 'Không thể lưu sự kiện.';
      if (code === 'VERSION_CONFLICT') {
        msg = 'Dữ liệu sự kiện đã bị thay đổi bởi người khác. Vui lòng tải lại trang và thử lại.';
      } else if (apiErr?.details?.fields && Object.keys(apiErr.details.fields).length > 0) {
        const fieldMessages = Object.values(apiErr.details.fields).join(' ');
        msg = `${msg} (${fieldMessages})`;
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

        {errorMessage && (
          <div className="mb-6">
            <ErrorBanner message={errorMessage} onDismiss={() => setErrorMessage(null)} />
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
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

          {/* Section: Thời gian sự kiện & Đăng ký */}
          <div className="border-b border-slate-100 pb-6 space-y-4">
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
                label={attendanceMethod === 'GPS' ? 'Mở cửa sổ điểm danh GPS' : 'Mở cửa sổ điểm danh QR'}
                type="datetime-local"
                value={attendanceOpenAt}
                onChange={(e) => setAttendanceOpenAt(e.target.value)}
                required
              />

              <Field
                label={attendanceMethod === 'GPS' ? 'Đóng cửa sổ điểm danh GPS' : 'Đóng cửa sổ điểm danh QR'}
                type="datetime-local"
                value={attendanceCloseAt}
                onChange={(e) => setAttendanceCloseAt(e.target.value)}
                required
              />
            </div>

            {/* Phương thức điểm danh (DYNAMIC_QR / GPS) */}
            <div className="space-y-3 pt-2">
              <label className="text-sm font-medium text-slate-700 block">Phương thức điểm danh</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
            </div>
          </div>

          {/* Section: Điểm rèn luyện & Đối tượng */}
          <div className="border-b border-slate-100 pb-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Award className="w-4 h-4 text-amber-500" />
              Điểm rèn luyện & Loại hoạt động
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Field
                  label="Loại hoạt động rèn luyện"
                  placeholder="VD: Hội thảo khoa học, Hoạt động tình nguyện..."
                  value={activityType}
                  onChange={(e) => setActivityType(e.target.value)}
                  list="common-activity-types"
                  required
                />
                <datalist id="common-activity-types">
                  {COMMON_ACTIVITY_TYPES.map((type) => (
                    <option key={type} value={type} />
                  ))}
                </datalist>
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
          </div>

          {/* Section: Lớp đối tượng (Audience) */}
          <div className="space-y-3">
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
    </div>
  );
};

