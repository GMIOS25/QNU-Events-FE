import { describe, it, expect } from 'vitest';
import {
  buildLockedPayload,
  describeEditMode,
  describeLockedFields,
  lockedFieldsFrom,
  validateLockedCapacities,
} from '../features/events/publishedEdit';
import { poolDraftsFromEvent } from '../features/events/poolUtils';
import { ApiErrorException } from '../api/client';
import type { EventDetail } from '../features/events/types';

const storedEvent: EventDetail = {
  id: 'evt-1',
  title: 'Hội thảo AI',
  description: 'Nội dung cũ',
  location: 'Hội trường B',
  // Giây lẻ cố ý: ô nhập thời gian của form chỉ giữ đến phút, gửi lại giá trị đó sẽ bị coi là đổi giờ.
  startAt: '2026-12-15T09:00:37.000Z',
  endAt: '2026-12-15T11:00:00.000Z',
  registrationDeadline: '2026-12-14T23:59:00.000Z',
  attendanceOpenAt: '2026-12-15T08:45:00.000Z',
  attendanceCloseAt: '2026-12-15T11:15:00.000Z',
  attendanceMethod: 'GPS',
  qrRotationSeconds: 10,
  qrGraceSeconds: 3,
  gpsLat: 13.7589,
  gpsLng: 109.2183,
  allowedRadiusMeters: 80,
  evidenceDeadline: '2026-12-16T11:15:00.000Z',
  bannerUrl: 'https://example.edu/banner.jpg',
  organizerUnit: 'Khoa CNTT',
  participationConditions: 'Sinh viên toàn trường.',
  participationFee: 'Miễn phí',
  allowOfflineSync: false,
  pools: [
    {
      id: 'pool-1',
      scopeType: 'LOP',
      scopeRef: 'K49CNTT1',
      capacity: 30,
      used: 12,
      priority: 1,
      allowOverflow: false,
      isMandatory: true,
      reservedUntil: '2026-12-14T16:00:00.000Z',
    },
    {
      id: 'pool-2',
      scopeType: 'ALL',
      scopeRef: 'ALL',
      capacity: 20,
      used: 20,
      priority: 2,
      allowOverflow: true,
      isMandatory: false,
    },
  ],
  quotaTotal: 50,
  registeredCount: 32,
  remainingQuota: 18,
  registrationOpen: true,
  attendanceOpen: false,
  status: 'PUBLISHED',
  activityType: 'Hội thảo khoa học',
  activityPoints: 5,
  ownerId: 'owner-1',
  audienceClassIds: ['cls-1'],
  version: 3,
  hasRegistrations: true,
};

const changes = {
  title: 'Hội thảo AI (sửa)',
  description: 'Nội dung mới',
  quotaTotal: 60,
  pools: poolDraftsFromEvent(storedEvent.pools),
};

describe('describeEditMode [QE-102]', () => {
  it('lets a draft be edited in full even when it somehow has registrations', () => {
    expect(describeEditMode({ ...storedEvent, status: 'DRAFT' })).toBe('DRAFT');
    expect(describeEditMode({ status: 'DRAFT', hasRegistrations: true })).toBe('DRAFT');
  });

  it('locks the fields of a published event that already has registrations', () => {
    expect(describeEditMode(storedEvent)).toBe('PUBLISHED_LOCKED');
  });

  it('leaves a published event without registrations fully editable', () => {
    expect(describeEditMode({ ...storedEvent, hasRegistrations: false })).toBe('PUBLISHED_OPEN');
    expect(describeEditMode({ ...storedEvent, hasRegistrations: undefined })).toBe('PUBLISHED_OPEN');
  });

  it('stops editing a cancelled event', () => {
    expect(describeEditMode({ ...storedEvent, status: 'CANCELLED' })).toBe('CANCELLED');
  });
});

describe('buildLockedPayload [QE-102]', () => {
  it('copies every locked field from the stored event exactly as the server returned it', () => {
    const payload = buildLockedPayload(storedEvent, changes, 3);

    expect(payload).toEqual({
      version: 3,
      title: 'Hội thảo AI (sửa)',
      description: 'Nội dung mới',
      quotaTotal: 60,
      location: 'Hội trường B',
      startAt: '2026-12-15T09:00:37.000Z',
      endAt: '2026-12-15T11:00:00.000Z',
      registrationDeadline: '2026-12-14T23:59:00.000Z',
      attendanceOpenAt: '2026-12-15T08:45:00.000Z',
      attendanceCloseAt: '2026-12-15T11:15:00.000Z',
      attendanceMethod: 'GPS',
      audienceClassIds: ['cls-1'],
      activityType: 'Hội thảo khoa học',
      activityPoints: 5,
      gpsLat: 13.7589,
      gpsLng: 109.2183,
      allowedRadiusMeters: 80,
      evidenceDeadline: '2026-12-16T11:15:00.000Z',
      bannerUrl: 'https://example.edu/banner.jpg',
      organizerUnit: 'Khoa CNTT',
      participationConditions: 'Sinh viên toàn trường.',
      participationFee: 'Miễn phí',
      allowOfflineSync: false,
    });
  });

  it('leaves the pools out while no capacity changes', () => {
    const payload = buildLockedPayload(storedEvent, changes, 3);

    expect(payload).not.toHaveProperty('pools');
  });

  it('sends an emptied description as absent', () => {
    const payload = buildLockedPayload(storedEvent, { ...changes, description: '   ' }, 3);

    expect(payload).not.toHaveProperty('description');
  });

  it('sends every pool with its stored structure when one capacity changes', () => {
    const pools = changes.pools.map((pool, index) => (index === 0 ? { ...pool, capacity: '35' } : pool));

    const payload = buildLockedPayload(storedEvent, { ...changes, pools }, 3);

    expect(payload.pools).toEqual([
      {
        scopeType: 'LOP',
        scopeRef: 'K49CNTT1',
        capacity: 35,
        priority: 1,
        allowOverflow: false,
        isMandatory: true,
        reservedUntil: '2026-12-14T16:00:00.000Z',
      },
      { scopeType: 'ALL', capacity: 20, priority: 2, allowOverflow: true, isMandatory: false },
    ]);
  });

  it('keeps the stored capacity of a pool the form does not show any more', () => {
    const payload = buildLockedPayload(storedEvent, { ...changes, pools: [] }, 3);

    expect(payload).not.toHaveProperty('pools');
  });

  it('sends nothing optional for an event that has none', () => {
    const bare: EventDetail = {
      ...storedEvent,
      description: undefined,
      attendanceMethod: 'DYNAMIC_QR',
      gpsLat: undefined,
      gpsLng: undefined,
      allowedRadiusMeters: undefined,
      evidenceDeadline: null,
      bannerUrl: undefined,
      organizerUnit: null,
      participationConditions: undefined,
      participationFee: null,
      allowOfflineSync: undefined,
      pools: [],
    };

    const payload = buildLockedPayload(bare, { ...changes, pools: [] }, 7);

    expect(payload).toEqual({
      version: 7,
      title: 'Hội thảo AI (sửa)',
      description: 'Nội dung mới',
      quotaTotal: 60,
      location: 'Hội trường B',
      startAt: bare.startAt,
      endAt: bare.endAt,
      registrationDeadline: bare.registrationDeadline,
      attendanceOpenAt: bare.attendanceOpenAt,
      attendanceCloseAt: bare.attendanceCloseAt,
      attendanceMethod: 'DYNAMIC_QR',
      audienceClassIds: ['cls-1'],
      activityType: 'Hội thảo khoa học',
      activityPoints: 5,
    });
    for (const field of [
      'gpsLat',
      'gpsLng',
      'allowedRadiusMeters',
      'evidenceDeadline',
      'bannerUrl',
      'organizerUnit',
      'participationConditions',
      'participationFee',
      'allowOfflineSync',
      'pools',
    ]) {
      expect(payload).not.toHaveProperty(field);
    }
  });
});

describe('validateLockedCapacities [QE-102]', () => {
  it('accepts capacities at or above the seats already granted', () => {
    const pools = changes.pools.map((pool) => ({ ...pool, capacity: pool.key === 'pool-1' ? '12' : pool.capacity }));

    expect(validateLockedCapacities(storedEvent, { ...changes, quotaTotal: 32, pools })).toEqual({
      quotaError: null,
      poolErrors: {},
    });
  });

  it('refuses a pool capacity below the seats already granted with the server message', () => {
    const pools = changes.pools.map((pool) => ({ ...pool, capacity: pool.key === 'pool-2' ? '19' : pool.capacity }));

    expect(validateLockedCapacities(storedEvent, { ...changes, pools })).toEqual({
      quotaError: null,
      poolErrors: { 1: { capacity: 'Sức chứa pool không được thấp hơn số suất đã cấp (20).' } },
    });
  });

  it('refuses a quota below the number of registered students with the server message', () => {
    expect(validateLockedCapacities(storedEvent, { ...changes, quotaTotal: 31 })).toEqual({
      quotaError: 'Tổng số chỗ không được thấp hơn số người đã đăng ký (32).',
      poolErrors: {},
    });
  });
});

describe('lockedFieldsFrom [QE-102]', () => {
  const locked = {
    code: 'VERSION_CONFLICT',
    message: 'Sự kiện đã có đăng ký nên chỉ sửa được tiêu đề, mô tả và sức chứa; không đổi được giờ, địa điểm, lớp đối tượng và các cấu hình khác.',
    details: { fields: ['startAt', 'pools[1].priority'] },
  };

  it('lists the fields the server refused because the event has registrations', () => {
    const error = new ApiErrorException(409, locked);

    expect(lockedFieldsFrom(error)).toEqual(['startAt', 'pools[1].priority']);
  });

  it('returns nothing for errors shaped differently', () => {
    expect(lockedFieldsFrom(new ApiErrorException(409, { code: 'VERSION_CONFLICT', message: 'x', details: { fields: { startAt: 'y' } } }))).toBeNull();
    expect(lockedFieldsFrom(new ApiErrorException(400, { code: 'VALIDATION_FAILED', message: 'x', details: locked.details }))).toBeNull();
    expect(lockedFieldsFrom(new ApiErrorException(409, { code: 'VERSION_CONFLICT', message: 'x' }))).toBeNull();
    expect(lockedFieldsFrom(new TypeError('Failed to fetch'))).toBeNull();
    expect(lockedFieldsFrom(undefined)).toBeNull();
  });
});

describe('describeLockedFields [QE-102]', () => {
  it('names locked fields after their labels in the form', () => {
    expect(describeLockedFields(['startAt', 'location', 'audienceClassIds'])).toBe(
      'Thời gian bắt đầu sự kiện, Địa điểm tổ chức, Lớp đối tượng được mời tham gia'
    );
    expect(
      describeLockedFields([
        'endAt',
        'registrationDeadline',
        'attendanceOpenAt',
        'attendanceCloseAt',
        'attendanceMethod',
        'gpsLat',
        'gpsLng',
        'allowedRadiusMeters',
        'evidenceDeadline',
        'activityType',
        'activityPoints',
        'bannerUrl',
        'organizerUnit',
        'participationConditions',
        'participationFee',
        'allowOfflineSync',
      ])
    ).toBe(
      'Thời gian kết thúc sự kiện, Hạn chót sinh viên đăng ký giữ chỗ, Mở cửa sổ điểm danh, Đóng cửa sổ điểm danh, Phương thức điểm danh, Vĩ độ tâm (Latitude), Kinh độ tâm (Longitude), Bán kính cho phép (mét), Hạn nộp minh chứng, Loại hoạt động rèn luyện, Điểm rèn luyện cộng thêm, Đường dẫn banner, Đơn vị tổ chức, Điều kiện tham gia, Phí tham gia, Cho phép điểm danh ngoại tuyến'
    );
  });

  it('names a pool setting by the scope of that pool', () => {
    expect(describeLockedFields(['pools[1].priority', 'pools[0].reservedUntil', 'pools'], changes.pools)).toBe(
      'Thứ tự ưu tiên của pool Toàn trường, Hạn giữ chỗ của pool Lớp K49CNTT1, Danh sách pool giữ chỗ'
    );
  });

  it('keeps the raw name of a field it does not know', () => {
    expect(describeLockedFields(['somethingNew', 'pools[4].priority'])).toBe('somethingNew, Thứ tự ưu tiên của pool 5');
  });
});
