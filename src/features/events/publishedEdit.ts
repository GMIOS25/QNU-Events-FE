import type { ApiError } from '../../api/client';
import type { EventDetail, EventPool, EventUpsert } from './types';
import { describePoolScope } from './poolUtils';
import type { PoolDraft, PoolErrors } from './poolUtils';

export type EditMode = 'DRAFT' | 'PUBLISHED_OPEN' | 'PUBLISHED_LOCKED' | 'CANCELLED';

type EditableEvent = Pick<EventDetail, 'status'> & Partial<Pick<EventDetail, 'hasRegistrations'>>;

export function describeEditMode(event: EditableEvent): EditMode {
  switch (event.status) {
    case 'DRAFT':
      return 'DRAFT';
    case 'CANCELLED':
      return 'CANCELLED';
    default:
      return event.hasRegistrations ? 'PUBLISHED_LOCKED' : 'PUBLISHED_OPEN';
  }
}

export interface LockedChanges {
  title: string;
  description: string;
  quotaTotal: number;
  pools: readonly PoolDraft[];
}

// Khi sự kiện đã có đăng ký, server chỉ nhận title, description, quotaTotal và sức chứa pool; trường khác
// phải về đúng giá trị đang lưu nên lấy nguyên từ EventDetail vừa tải thay vì dựng lại từ ô nhập
// (ô thời gian chỉ đúng đến phút trong khi server so sánh đến giây).
export function buildLockedPayload(
  event: EventDetail,
  changes: LockedChanges,
  version: number
): EventUpsert & { version: number } {
  const storedPools = event.pools ?? [];
  const capacities = new Map(storedPools.map((pool) => [pool.id, requestedCapacity(pool, changes.pools)]));
  const capacityChanged = storedPools.some((pool) => capacities.get(pool.id) !== pool.capacity);

  return {
    version,
    title: changes.title,
    ...(changes.description.trim() ? { description: changes.description.trim() } : {}),
    location: event.location,
    startAt: event.startAt,
    endAt: event.endAt,
    registrationDeadline: event.registrationDeadline,
    attendanceOpenAt: event.attendanceOpenAt,
    attendanceCloseAt: event.attendanceCloseAt,
    attendanceMethod: event.attendanceMethod,
    quotaTotal: changes.quotaTotal,
    audienceClassIds: event.audienceClassIds,
    activityType: event.activityType,
    activityPoints: event.activityPoints,
    ...(event.gpsLat != null ? { gpsLat: event.gpsLat } : {}),
    ...(event.gpsLng != null ? { gpsLng: event.gpsLng } : {}),
    ...(event.allowedRadiusMeters != null ? { allowedRadiusMeters: event.allowedRadiusMeters } : {}),
    ...(event.evidenceDeadline ? { evidenceDeadline: event.evidenceDeadline } : {}),
    ...(event.bannerUrl ? { bannerUrl: event.bannerUrl } : {}),
    ...(event.organizerUnit ? { organizerUnit: event.organizerUnit } : {}),
    ...(event.participationConditions ? { participationConditions: event.participationConditions } : {}),
    ...(event.participationFee ? { participationFee: event.participationFee } : {}),
    ...(event.allowOfflineSync === undefined ? {} : { allowOfflineSync: event.allowOfflineSync }),
    // Gửi danh sách pool là nhận trách nhiệm về cả danh sách, nên chỉ gửi khi có sức chứa đổi.
    ...(capacityChanged
      ? {
          pools: storedPools.map((pool) => ({
            scopeType: pool.scopeType,
            ...(pool.scopeType === 'ALL' ? {} : { scopeRef: pool.scopeRef }),
            capacity: capacities.get(pool.id) ?? pool.capacity,
            priority: pool.priority,
            allowOverflow: pool.allowOverflow,
            isMandatory: pool.isMandatory,
            ...(pool.reservedUntil ? { reservedUntil: pool.reservedUntil } : {}),
          })),
        }
      : {}),
  };
}

// Pool không còn trong form (không thể xảy ra vì form khóa không cho xóa) thì giữ sức chứa đang lưu.
function requestedCapacity(pool: EventPool, pools: readonly PoolDraft[]): number {
  const draft = pools.find((candidate) => candidate.key === pool.id);
  return draft ? Number(draft.capacity.trim()) : pool.capacity;
}

export interface LockedCapacityValidation {
  quotaError: string | null;
  poolErrors: PoolErrors;
}

// Cùng thông điệp với server (PublishedEditPolicy.capacityErrors) để báo trước thay vì chờ một lần gửi lỗi.
export function validateLockedCapacities(event: EventDetail, changes: LockedChanges): LockedCapacityValidation {
  const poolErrors: PoolErrors = {};
  (event.pools ?? []).forEach((pool) => {
    const index = changes.pools.findIndex((draft) => draft.key === pool.id);
    if (index === -1) return;
    if (Number(changes.pools[index].capacity.trim()) < pool.used) {
      poolErrors[index] = { capacity: `Sức chứa pool không được thấp hơn số suất đã cấp (${pool.used}).` };
    }
  });

  return {
    quotaError:
      changes.quotaTotal < event.registeredCount
        ? `Tổng số chỗ không được thấp hơn số người đã đăng ký (${event.registeredCount}).`
        : null,
    poolErrors,
  };
}

// Server trả tên các trường bị đổi thành mảng trong details.fields, khác bản đồ lỗi kiểm tra dữ liệu.
export function lockedFieldsFrom(error: unknown): string[] | null {
  const apiError = (error as { apiError?: ApiError } | null | undefined)?.apiError;
  const fields = apiError?.details?.fields;
  if (apiError?.code !== 'VERSION_CONFLICT' || !Array.isArray(fields)) return null;
  return fields.filter((field): field is string => typeof field === 'string');
}

const LOCKED_FIELD_LABELS: Record<string, string> = {
  startAt: 'Thời gian bắt đầu sự kiện',
  endAt: 'Thời gian kết thúc sự kiện',
  registrationDeadline: 'Hạn chót sinh viên đăng ký giữ chỗ',
  attendanceOpenAt: 'Mở cửa sổ điểm danh',
  attendanceCloseAt: 'Đóng cửa sổ điểm danh',
  location: 'Địa điểm tổ chức',
  audienceClassIds: 'Lớp đối tượng được mời tham gia',
  attendanceMethod: 'Phương thức điểm danh',
  gpsLat: 'Vĩ độ tâm (Latitude)',
  gpsLng: 'Kinh độ tâm (Longitude)',
  allowedRadiusMeters: 'Bán kính cho phép (mét)',
  evidenceDeadline: 'Hạn nộp minh chứng',
  activityType: 'Loại hoạt động rèn luyện',
  activityPoints: 'Điểm rèn luyện cộng thêm',
  bannerUrl: 'Đường dẫn banner',
  organizerUnit: 'Đơn vị tổ chức',
  participationConditions: 'Điều kiện tham gia',
  participationFee: 'Phí tham gia',
  allowOfflineSync: 'Cho phép điểm danh ngoại tuyến',
  pools: 'Danh sách pool giữ chỗ',
};

const POOL_SETTING_LABELS: Record<string, string> = {
  priority: 'Thứ tự ưu tiên',
  allowOverflow: 'Cho phép mượn chỗ',
  isMandatory: 'Pool bắt buộc',
  reservedUntil: 'Hạn giữ chỗ',
};

export function describeLockedFields(
  fields: readonly string[],
  pools: readonly Pick<PoolDraft, 'scopeType' | 'scopeRef'>[] = []
): string {
  const describeField = (field: string): string => {
    const match = /^pools\[(\d+)\]\.(.+)$/.exec(field);
    if (!match) return LOCKED_FIELD_LABELS[field] ?? field;
    const index = Number(match[1]);
    const poolName = pools[index] ? `pool ${describePoolScope(pools[index])}` : `pool ${index + 1}`;
    return `${POOL_SETTING_LABELS[match[2]] ?? match[2]} của ${poolName}`;
  };
  return fields.map(describeField).join(', ');
}
