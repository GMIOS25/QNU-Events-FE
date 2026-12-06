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

export interface EventAudienceClass {
  id: string;
  code: string;
  name: string;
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
  attendanceMethod: 'DYNAMIC_QR';
  quotaTotal: number;
  audienceClassIds: string[];
  activityType: string;
  activityPoints: number;
  version?: number;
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
  status: 'DRAFT' | 'PUBLISHED' | 'CANCELLED';
  activityType: string;
  activityPoints: number;
}

export interface EventDetail extends EventSummary {
  description?: string;
  registrationDeadline: string;
  attendanceOpenAt: string;
  attendanceCloseAt: string;
  attendanceMethod: 'DYNAMIC_QR';
  qrRotationSeconds: number;
  qrGraceSeconds: number;
  ownerId: string;
  audienceClassIds: string[];
  audienceClasses?: EventAudienceClass[];
  eligible?: boolean;
  version: number;
  previewedVersion?: number;
  publishedAt?: string;
}

export interface PreviewResponse {
  event: EventDetail;
  previewVersion: number;
}

export interface PublishRequest {
  confirm: boolean;
  previewVersion: number;
}

export interface OrgClass {
  id: string;
  code: string;
  name: string;
  facultyName: string;
}

export interface EventQueryParams {
  q?: string;
  activityType?: string;
  page?: number;
  size?: number;
}

export interface Page<T> {
  content: T[];
  totalElements: number;
  totalPages: number;
  size: number;
  number: number;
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

export interface MyAttendanceResponse {
  status: 'ACCEPTED' | 'NOT_CHECKED_IN';
  acceptedAt?: string | null;
  attemptCount: number;
  maxAttempts: number;
  remainingAttempts: number;
  canRetry: boolean;
}

export interface AttendanceErrorDetails {
  method?: string;
  attemptCount?: number;
  maxAttempts?: number;
  remainingAttempts?: number;
  canRetry?: boolean;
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
  attendanceStatus: 'NOT_CHECKED_IN' | 'ACCEPTED';
  attendanceAt?: string;
  // Khớp CHECK constraint của bảng attendances (V1).
  method: 'DYNAMIC_QR' | 'GPS' | 'EVIDENCE' | 'OFFLINE_QR' | 'OFFLINE_GPS' | 'PROXY_EVIDENCE';
  activityType: string;
  activityPoints: number;
}

