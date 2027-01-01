export const COMMON_ACTIVITY_TYPES = [
  'Hội thảo khoa học',
  'Hội thảo học thuật',
  'Workshop',
  'Tình nguyện xã hội',
  'Phong trào Đoàn - Hội',
  'Văn hóa - Văn nghệ',
  'Thể dục - Thể thao',
  'Nghiên cứu khoa học',
] as const;

export type CommonActivityType = (typeof COMMON_ACTIVITY_TYPES)[number];

export interface ActivityCategory {
  code: string;
  name: string;
  defaultPoints: number;
}

export type AttendanceMethod = 'DYNAMIC_QR' | 'GPS' | 'EVIDENCE';

export interface EventAudienceClass {
  id: string;
  code: string;
  name: string;
}

export type PoolScopeType = 'LOP' | 'KHOA' | 'KHOI' | 'CLB' | 'ALL';

export interface EventPoolUpsert {
  scopeType: PoolScopeType;
  scopeRef?: string;
  capacity: number;
  priority: number;
  allowOverflow: boolean;
  isMandatory: boolean;
  reservedUntil?: string;
}

export interface EventPool {
  id: string;
  scopeType: PoolScopeType;
  scopeRef: string;
  capacity: number;
  used: number;
  priority: number;
  allowOverflow: boolean;
  isMandatory: boolean;
  reservedUntil?: string | null;
}

export interface EventUpsert {
  title: string;
  description?: string;
  location: string;
  startAt: string;
  endAt: string;
  registrationDeadline: string;
  attendanceOpenAt: string;
  attendanceCloseAt: string;
  attendanceMethod: AttendanceMethod;
  quotaTotal: number;
  audienceClassIds: string[];
  activityType: string;
  activityPoints: number;
  version?: number;
  gpsLat?: number | null;
  gpsLng?: number | null;
  allowedRadiusMeters?: number | null;
  bannerUrl?: string;
  organizerUnit?: string;
  participationConditions?: string;
  participationFee?: string;
  allowOfflineSync?: boolean;
  evidenceDeadline?: string;
  pools?: EventPoolUpsert[];
}

export type RegistrationStatus = 'REGISTERED' | 'WAITING_LIST' | 'CANCELLED' | 'NO_SHOW';

export interface EventSummary {
  id: string;
  title: string;
  location: string;
  startAt: string;
  endAt: string;
  registrationDeadline?: string;
  quotaTotal: number;
  registeredCount: number;
  remainingQuota: number;
  registrationOpen: boolean;
  registrationClosedEarly?: boolean;
  attendanceOpen: boolean;
  myRegistrationStatus?: RegistrationStatus | null;
  // Backend chỉ trả trường này từ QE-32; thiếu thì coi như AUTO.
  attendanceManualState?: AttendanceManualState;
  status: 'DRAFT' | 'PUBLISHED' | 'CANCELLED';
  activityType: string;
  activityPoints: number;
}

export interface EventDetail extends EventSummary {
  description?: string;
  registrationDeadline: string;
  attendanceOpenAt: string;
  attendanceCloseAt: string;
  attendanceMethod: AttendanceMethod;
  qrRotationSeconds: number;
  qrGraceSeconds: number;
  gpsLat?: number | null;
  gpsLng?: number | null;
  allowedRadiusMeters?: number | null;
  evidenceDeadline?: string | null;
  bannerUrl?: string | null;
  organizerUnit?: string | null;
  participationConditions?: string | null;
  participationFee?: string | null;
  allowOfflineSync?: boolean;
  pools?: EventPool[];
  ownerId: string;
  audienceClassIds: string[];
  audienceClasses?: EventAudienceClass[];
  eligible?: boolean;
  // Backend trả từ QE-102: sự kiện đã công bố có đăng ký thì chỉ sửa được tiêu đề, mô tả và sức chứa.
  hasRegistrations?: boolean;
  version: number;
  previewedVersion?: number;
  publishedAt?: string;
  cancelReason?: string | null;
  cancelledAt?: string | null;
}

export interface PreviewResponse {
  event: EventDetail;
  previewVersion: number;
}

export interface PublishRequest {
  confirm: boolean;
  previewVersion: number;
}

export type AttendanceManualState = 'AUTO' | 'OPEN' | 'CLOSED';

export type EventStateAction = 'OPEN_REG' | 'CLOSE_REG' | 'OPEN_ATT' | 'CLOSE_ATT' | 'AUTO_ATT';

export interface OrgClass {
  id: string;
  code: string;
  name: string;
  facultyName: string;
}

// Góc nhìn của người có cả hai vai trò; thiếu thì backend tự chọn theo vai trò của người xem.
export type EventPerspective = 'OWNER' | 'STUDENT';

export interface EventQueryParams {
  q?: string;
  activityType?: string;
  page?: number;
  size?: number;
  as?: EventPerspective;
}

// Góc nhìn của lịch (QE-105). Thứ tự trong mảng cũng là thứ tự backend dùng khi người nhiều vai trò bỏ qua `as`.
export const CALENDAR_PERSPECTIVES = ['OWNER', 'CVHT', 'STUDENT'] as const;
export type CalendarPerspective = (typeof CALENDAR_PERSPECTIVES)[number];

export const CALENDAR_VIEWS = ['WEEK', 'MONTH'] as const;
export type CalendarView = (typeof CALENDAR_VIEWS)[number];

export interface CalendarWindow {
  readonly view: CalendarView;
  // Thời điểm ISO-8601; backend trả sự kiện giao với [from, to).
  readonly from: string;
  readonly to: string;
}

export interface CalendarQuery extends CalendarWindow {
  readonly as?: CalendarPerspective;
}

export interface CalendarEventItem {
  readonly id: string;
  readonly title: string;
  readonly location: string;
  readonly startAt: string;
  readonly endAt: string;
  readonly status: EventSummary['status'];
  readonly activityType: string;
  readonly activityPoints: number;
  // Chỉ có giá trị khi status === "CANCELLED".
  readonly cancelReason?: string | null;
  // Chỉ có ở góc nhìn STUDENT.
  readonly myRegistrationStatus?: Extract<RegistrationStatus, 'REGISTERED' | 'WAITING_LIST'> | null;
}

export interface Page<T> {
  content: T[];
  totalElements: number;
  totalPages: number;
  size: number;
  number: number;
}

// Danh sách người tham gia cho chủ sự kiện (QE-75); trạng thái và cách điểm danh dùng chung bộ giá trị với lịch sử điểm danh.
export type ParticipantAttendanceStatus = HistoryAttendanceStatus;
export type ParticipantAttendanceMethod = HistoryItem['method'];

export interface EventParticipantItem {
  readonly studentId: string;
  readonly studentCode: string | null;
  readonly fullName: string;
  readonly className: string | null;
  readonly status: RegistrationStatus;
  // Chỉ có khi lần đăng ký được xếp vào pool.
  readonly poolId?: string;
  // Chỉ có khi status === 'WAITING_LIST'.
  readonly waitOrder?: number;
  readonly attendanceStatus: ParticipantAttendanceStatus;
  // Hai trường dưới vắng mặt khi sinh viên chưa điểm danh.
  readonly attendanceMethod?: ParticipantAttendanceMethod;
  readonly attendanceAt?: string;
  readonly registeredAt: string;
  // Chỉ có ở endpoint EVENT_OWNER khi điểm danh GPS/OFFLINE_GPS (hoặc có cờ nghi ngờ); ẩn tuyệt đối khỏi endpoint STUDENT (A-QE55-03, QE-226).
  readonly suspiciousFlag?: boolean;
  readonly suspiciousReason?: string | null;
  readonly checkinDistanceMeters?: number | null;
  readonly gpsAccuracyMeters?: number | null;
}

export interface ParticipantCounters {
  // Bộ đếm của cả sự kiện, không phụ thuộc bộ lọc của danh sách.
  readonly registered: number;
  readonly waitingList: number;
  readonly checkedIn: number;
  readonly pendingEvidence: number;
}

export interface EventParticipantsPage extends Page<EventParticipantItem> {
  readonly counters: ParticipantCounters;
}

export interface EventParticipantsQuery {
  readonly page: number;
  readonly size: number;
  readonly status?: RegistrationStatus;
  readonly attendance?: ParticipantAttendanceStatus;
  readonly q?: string;
}

export interface RegistrationResponse {
  id: string;
  status: RegistrationStatus | string;
  poolId?: string | null;
  waitOrder?: number | null;
  waitPosition?: number | null;
  alreadyRegistered: boolean;
}

export interface MyRegistrationResponse {
  id: string;
  status: RegistrationStatus | string;
  poolId?: string | null;
  waitOrder?: number | null;
  waitPosition?: number | null;
  waitingAt?: string | null;
  registeredAt: string;
}

export interface CancelRegistrationResponse {
  id: string;
  status: 'CANCELLED';
}

export interface EventQrResponse {
  token: string;
  epoch: number;
  validUntil: string;
  rotationSeconds: number;
  serverTime: string;
}

export interface CheckInRequest {
  token: string;
}

export interface CheckInResponse {
  status: string;
  acceptedAt: string;
}

export interface GpsCheckInRequest {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
}

export interface GpsCheckInResponse {
  status: string;
  acceptedAt: string;
  distanceMeters: number;
  allowedRadiusMeters: number;
}

export interface EvidenceCheckInResponse {
  attendanceId: string;
  evidenceId: string;
  status: string;
}

export interface ProxyEvidenceCheckInResponse {
  attendanceId: string;
  evidenceId: string;
  status: string;
  isProxy: boolean;
}

export type OfflineSyncMethod = 'OFFLINE_QR' | 'OFFLINE_GPS' | 'EVIDENCE';

export interface OfflineSyncItemRequest {
  clientAttemptId: string;
  payloadSha256: string;
  method: OfflineSyncMethod;
  capturedAt: string;
  token?: string;
  latitude?: number;
  longitude?: number;
  accuracyMeters?: number;
  fileRef?: string;
}

export interface OfflineSyncBatchRequest {
  items: OfflineSyncItemRequest[];
}

export interface OfflineSyncItemResult {
  clientAttemptId: string;
  outcome: 'ACCEPTED' | 'PENDING' | 'REJECTED';
  attendanceStatus: 'ACCEPTED' | 'PENDING' | 'NOT_CHECKED_IN';
  reasonCode?: string | null;
  detailReason?: string | null;
  message?: string | null;
  isOfflineLateSync: boolean;
  httpStatus: number;
  replayed: boolean;
  attendanceId?: string | null;
  evidenceId?: string | null;
  acceptedAt?: string | null;
  submittedAt?: string | null;
  syncDeadlineAt?: string | null;
  distanceMeters?: number | null;
  allowedRadiusMeters?: number | null;
  attemptCount?: number | null;
  maxAttempts?: number | null;
  remainingAttempts?: number | null;
  canRetry?: boolean | null;
}

export interface OfflineSyncBatchResponse {
  results: OfflineSyncItemResult[];
}

export interface MyAttendanceResponse {
  status: 'ACCEPTED' | 'PENDING' | 'REJECTED' | 'NOT_CHECKED_IN';
  acceptedAt?: string | null;
  attemptCount: number;
  maxAttempts: number;
  remainingAttempts: number;
  canRetry: boolean;
  evidenceId?: string | null;
  submittedAt?: string | null;
  rejectionReason?: string | null;
  isProxy?: boolean | null;
}

export interface AttendanceErrorDetails {
  reason?: string;
  method?: string;
  attemptCount?: number;
  maxAttempts?: number;
  remainingAttempts?: number;
  canRetry?: boolean;
  distanceMeters?: number;
  allowedRadiusMeters?: number;
}

export interface HistoryFilterParams {
  academicYear?: string;
  semester?: number;
  attendanceStatus?: string;
  upcoming?: boolean;
  activityType?: string;
  page?: number;
  size?: number;
  sort?: string;
}

export interface HistoryItem {
  eventId: string;
  title: string;
  startAt: string;
  location: string;
  // Khớp CHECK constraint của bảng registrations (V1); WAITING_LIST/NO_SHOW dùng từ Sprint 2.
  registrationStatus: RegistrationStatus;
  registeredAt: string;
  // Sprint 2 (QE-58): thêm PENDING | REJECTED. Ưu tiên bản ghi ACCEPTED; nếu chưa có thì lấy
  // bản ghi PENDING/REJECTED mới nhất. NOT_CHECKED_IN = chưa có bản ghi điểm danh nào.
  attendanceStatus: HistoryAttendanceStatus;
  attendanceAt?: string;
  // Khớp CHECK constraint của bảng attendances (V1).
  method: 'DYNAMIC_QR' | 'GPS' | 'EVIDENCE' | 'OFFLINE_QR' | 'OFFLINE_GPS' | 'PROXY_EVIDENCE';
  activityType: string;
  activityPoints: number;

  // ---- Sprint 2 (QE-58): các trường TÙY CHỌN, vắng mặt trong JSON khi không có dữ liệu ----
  // Minh chứng mới nhất của SV cho sự kiện.
  evidenceStatus?: 'PENDING' | 'ACCEPTED' | 'REJECTED';
  // QE-24/QE-162 (BE PR #88): id của chính minh chứng ở evidenceStatus; có mặt khi và chỉ khi có evidenceStatus,
  // kể cả sự kiện/đăng ký CANCELLED. Xem ảnh qua GET /review/evidences/{evidenceId}/file (404 nếu đã dọn).
  evidenceId?: string;
  // Lý do BCS từ chối; chỉ có khi evidenceStatus = 'REJECTED'.
  evidenceRejectionReason?: string;
  // Đơn khiếu nại mới nhất (ưu tiên Vòng 2 nếu đã phúc khảo).
  appealStatus?: 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'EXPIRED';
  appealRound?: 1 | 2;
  // QE-58/QE-156 (BE PR #77): id bản ghi điểm danh gắn với minh chứng mới nhất; không có minh chứng thì
  // là bản ghi điểm danh đang hiển thị; vắng mặt khi NOT_CHECKED_IN. FE gửi giá trị này làm attendanceId
  // khi nộp khiếu nại EVIDENCE_REJECTED; nếu vắng mặt, FE ẩn loại khiếu nại này.
  attendanceId?: string;
}

export type HistoryAttendanceStatus = 'NOT_CHECKED_IN' | 'PENDING' | 'ACCEPTED' | 'REJECTED';

