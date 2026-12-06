import { describe, it, expect } from 'vitest';
import {
  POOL_SCOPE_LABELS,
  createPoolDraft,
  describePoolScope,
  mergePoolErrors,
  nextPoolPriority,
  poolDraftsFromEvent,
  poolNotes,
  splitServerFieldErrors,
  sumPoolCapacity,
  toPoolUpsert,
  validatePoolDrafts,
} from '../features/events/poolUtils';
import type { PoolDraft } from '../features/events/poolUtils';
import { formatDateTime, toLocalDateTimeInput } from '../lib/time';
import type { EventPool } from '../features/events/types';

function eventPool(overrides: Partial<EventPool> = {}): EventPool {
  return {
    id: 'pool-1',
    scopeType: 'LOP',
    scopeRef: 'K49CNTT1',
    capacity: 30,
    used: 0,
    priority: 1,
    allowOverflow: false,
    isMandatory: false,
    ...overrides,
  };
}

function draft(overrides: Partial<PoolDraft> = {}): PoolDraft {
  return {
    key: 'pool-1',
    scopeType: 'LOP',
    scopeRef: 'K49CNTT1',
    capacity: '30',
    priority: '1',
    allowOverflow: false,
    isMandatory: false,
    reservedUntil: '',
    ...overrides,
  };
}

describe('validatePoolDrafts [QE-12]', () => {
  it('accepts pools whose total capacity fits the quota', () => {
    const result = validatePoolDrafts(
      [draft(), draft({ key: 'pool-2', scopeType: 'ALL', scopeRef: '', capacity: '20', priority: '2' })],
      50,
      ['K49CNTT1']
    );

    expect(result).toEqual({ pools: {} });
  });

  it('requires capacity and priority to be whole numbers of at least 1', () => {
    const result = validatePoolDrafts([draft({ capacity: '', priority: '0' })], 50, ['K49CNTT1']);

    expect(result.pools).toEqual({
      0: { capacity: 'Sức chứa pool tối thiểu là 1.', priority: 'Thứ tự ưu tiên pool tối thiểu là 1.' },
    });
  });

  it('rejects a fractional capacity', () => {
    const result = validatePoolDrafts([draft({ capacity: '2.5' })], 50, ['K49CNTT1']);

    expect(result.pools[0]?.capacity).toBe('Sức chứa pool tối thiểu là 1.');
  });

  it('requires a class pool to name one of the audience classes', () => {
    const result = validatePoolDrafts([draft({ scopeRef: 'K49CNTT9' })], 50, ['K49CNTT1']);

    expect(result.pools[0]?.scopeRef).toBe(
      'Mã lớp K49CNTT9 không nằm trong danh sách lớp đối tượng của sự kiện.'
    );
  });

  it('skips the audience check while the audience class codes are unknown', () => {
    const result = validatePoolDrafts([draft()], 50, []);

    expect(result).toEqual({ pools: {} });
  });

  it('requires a scope name of at most 100 characters for faculty, block and club pools', () => {
    const missing = validatePoolDrafts([draft({ scopeType: 'KHOA', scopeRef: '  ' })], 50, []);
    const tooLong = validatePoolDrafts([draft({ scopeType: 'CLB', scopeRef: 'x'.repeat(101) })], 50, []);

    expect(missing.pools[0]?.scopeRef).toBe('Phạm vi pool là bắt buộc.');
    expect(tooLong.pools[0]?.scopeRef).toBe('Phạm vi pool không vượt quá 100 ký tự.');
  });

  it('rejects a pool that is both mandatory and allowed to borrow seats', () => {
    const result = validatePoolDrafts([draft({ isMandatory: true, allowOverflow: true })], 50, [
      'K49CNTT1',
    ]);

    expect(result.pools[0]?.isMandatory).toBe(
      'Pool bắt buộc không được đồng thời cho phép mượn chỗ.'
    );
  });

  it('rejects two pools with the same scope regardless of case and surrounding spaces', () => {
    const result = validatePoolDrafts(
      [
        draft({ scopeType: 'KHOA', scopeRef: 'CNTT' }),
        draft({ key: 'pool-2', scopeType: 'KHOA', scopeRef: ' cntt ', priority: '2' }),
      ],
      50,
      []
    );

    expect(result.pools[1]?.scopeRef).toBe('Trùng phạm vi với một pool khác trong cùng sự kiện.');
  });

  it('treats two whole-university pools as the same scope', () => {
    const result = validatePoolDrafts(
      [
        draft({ scopeType: 'ALL', scopeRef: '' }),
        draft({ key: 'pool-2', scopeType: 'ALL', scopeRef: 'ALL', priority: '2' }),
      ],
      50,
      []
    );

    expect(result.pools[1]?.scopeRef).toBe('Trùng phạm vi với một pool khác trong cùng sự kiện.');
  });

  it('reports when the total capacity exceeds the quota', () => {
    const result = validatePoolDrafts(
      [draft({ capacity: '30' }), draft({ key: 'pool-2', scopeType: 'ALL', capacity: '21', priority: '2' })],
      50,
      ['K49CNTT1']
    );

    expect(result.totalError).toBe('Tổng sức chứa các pool (51) không được vượt tổng số chỗ (50).');
  });

  it('counts only valid capacities towards the total', () => {
    const result = validatePoolDrafts(
      [draft(), draft({ key: 'pool-2', scopeType: 'ALL', capacity: 'abc', priority: '2' })],
      50,
      ['K49CNTT1']
    );

    expect(result.totalError).toBeUndefined();
    expect(result.pools[1]?.capacity).toBe('Sức chứa pool tối thiểu là 1.');
  });

  it('skips the total check while the quota itself is not a valid number', () => {
    const result = validatePoolDrafts([draft()], Number.NaN, ['K49CNTT1']);

    expect(result).toEqual({ pools: {} });
  });
});

describe('pool drafts [QE-12]', () => {
  it('creates an empty class pool with the given priority', () => {
    expect(createPoolDraft(3)).toEqual({
      key: expect.any(String),
      scopeType: 'LOP',
      scopeRef: '',
      capacity: '',
      priority: '3',
      allowOverflow: false,
      isMandatory: false,
      reservedUntil: '',
    });
  });

  it('gives every new pool its own key', () => {
    expect(createPoolDraft(1).key).not.toBe(createPoolDraft(1).key);
  });

  it('puts a new pool after the highest existing priority', () => {
    expect(nextPoolPriority([])).toBe(1);
    expect(nextPoolPriority([draft({ priority: '5' }), draft({ key: 'pool-2', priority: '2' })])).toBe(6);
    expect(nextPoolPriority([draft({ priority: 'abc' })])).toBe(1);
  });

  it('loads saved pools into drafts that keep the reserved time intact', () => {
    const reservedUntil = '2026-12-10T09:30:00.000Z';
    const pools: EventPool[] = [
      {
        id: 'pool-1',
        scopeType: 'LOP',
        scopeRef: 'K49CNTT1',
        capacity: 30,
        used: 4,
        priority: 2,
        allowOverflow: false,
        isMandatory: false,
        reservedUntil,
      },
      {
        id: 'pool-2',
        scopeType: 'ALL',
        scopeRef: 'ALL',
        capacity: 20,
        used: 0,
        priority: 1,
        allowOverflow: true,
        isMandatory: false,
        reservedUntil: null,
      },
    ];

    const drafts = poolDraftsFromEvent(pools);

    expect(drafts).toEqual([
      {
        key: 'pool-1',
        scopeType: 'LOP',
        scopeRef: 'K49CNTT1',
        capacity: '30',
        priority: '2',
        allowOverflow: false,
        isMandatory: false,
        reservedUntil: toLocalDateTimeInput(reservedUntil),
      },
      {
        key: 'pool-2',
        scopeType: 'ALL',
        scopeRef: '',
        capacity: '20',
        priority: '1',
        allowOverflow: true,
        isMandatory: false,
        reservedUntil: '',
      },
    ]);
    expect(new Date(drafts[0].reservedUntil).toISOString()).toBe(reservedUntil);
  });

  it('returns no drafts when the event has no pools', () => {
    expect(poolDraftsFromEvent(undefined)).toEqual([]);
    expect(poolDraftsFromEvent([])).toEqual([]);
  });

  it('converts a draft into the request body with numbers, booleans and an ISO time', () => {
    expect(toPoolUpsert(draft({ reservedUntil: '2026-12-10T16:30' }))).toEqual({
      scopeType: 'LOP',
      scopeRef: 'K49CNTT1',
      capacity: 30,
      priority: 1,
      allowOverflow: false,
      isMandatory: false,
      reservedUntil: new Date('2026-12-10T16:30').toISOString(),
    });
  });

  it('leaves out the scope name and the reserved time when a draft does not have them', () => {
    expect(toPoolUpsert(draft({ scopeType: 'ALL', scopeRef: 'ALL' }))).toEqual({
      scopeType: 'ALL',
      capacity: 30,
      priority: 1,
      allowOverflow: false,
      isMandatory: false,
    });
  });

  it('sums only the valid capacities', () => {
    expect(sumPoolCapacity([draft(), draft({ capacity: 'abc' }), draft({ capacity: '2.5' }), draft({ capacity: '20' })])).toBe(50);
    expect(sumPoolCapacity([])).toBe(0);
  });
});

describe('splitServerFieldErrors [QE-12]', () => {
  it('routes pool errors to the index and field of their pool', () => {
    const split = splitServerFieldErrors({
      fields: {
        'pools[1].capacity': 'Sức chứa pool tối thiểu là 1.',
        'pools[0].scopeRef': 'Trùng phạm vi với một pool khác trong cùng sự kiện.',
      },
    });

    expect(split.pools).toEqual({
      0: { scopeRef: 'Trùng phạm vi với một pool khác trong cùng sự kiện.' },
      1: { capacity: 'Sức chứa pool tối thiểu là 1.' },
    });
    expect(split.fields).toEqual({});
    expect(split.poolListErrors).toEqual([]);
  });

  it('keeps list-level pool errors apart from ordinary field errors', () => {
    const split = splitServerFieldErrors({
      fields: {
        pools: 'Tổng sức chứa các pool (51) không được vượt tổng số chỗ (50).',
        bannerUrl: 'Đường dẫn banner phải là địa chỉ http:// hoặc https://.',
      },
    });

    expect(split).toEqual({
      fields: { bannerUrl: 'Đường dẫn banner phải là địa chỉ http:// hoặc https://.' },
      pools: {},
      poolListErrors: ['Tổng sức chứa các pool (51) không được vượt tổng số chỗ (50).'],
    });
  });

  it('shows an error about a whole pool at the list level', () => {
    const split = splitServerFieldErrors({ fields: { 'pools[0]': 'Pool không được rỗng.' } });

    expect(split.pools).toEqual({});
    expect(split.poolListErrors).toEqual(['Pool không được rỗng.']);
  });

  it('keeps an error about a pool field the form does not render at the list level', () => {
    const split = splitServerFieldErrors({
      fields: { 'pools[0].allowOverflow': 'Giá trị không hợp lệ.' },
    });

    expect(split.pools).toEqual({});
    expect(split.fields).toEqual({});
    expect(split.poolListErrors).toEqual(['Giá trị không hợp lệ.']);
  });

  it('returns empty parts when the error carries no usable fields', () => {
    const empty = { fields: {}, pools: {}, poolListErrors: [] };

    expect(splitServerFieldErrors(undefined)).toEqual(empty);
    expect(splitServerFieldErrors({})).toEqual(empty);
    expect(splitServerFieldErrors({ fields: null })).toEqual(empty);
    expect(splitServerFieldErrors({ fields: { title: 42 } })).toEqual(empty);
  });
});

describe('mergePoolErrors [QE-12]', () => {
  it('merges the errors of a pool field by field and lets a later source win', () => {
    const clientErrors = { 1: { scopeRef: 'Mã lớp không hợp lệ.', capacity: 'Sức chứa pool tối thiểu là 1.' } };
    const serverErrors = { 1: { capacity: 'Lỗi của server.' }, 2: { priority: 'Thứ tự ưu tiên pool tối thiểu là 1.' } };

    expect(mergePoolErrors(clientErrors, serverErrors)).toEqual({
      1: { scopeRef: 'Mã lớp không hợp lệ.', capacity: 'Lỗi của server.' },
      2: { priority: 'Thứ tự ưu tiên pool tối thiểu là 1.' },
    });
  });

  it('returns no errors when a source has none', () => {
    expect(mergePoolErrors(undefined, {})).toEqual({});
  });
});

describe('describePoolScope [QE-12]', () => {
  it('names each scope type in Vietnamese', () => {
    expect(describePoolScope({ scopeType: 'LOP', scopeRef: 'K49CNTT1' })).toBe('Lớp K49CNTT1');
    expect(describePoolScope({ scopeType: 'KHOA', scopeRef: 'CNTT' })).toBe('Khoa CNTT');
    expect(describePoolScope({ scopeType: 'KHOI', scopeRef: 'CNTT' })).toBe('Khối CNTT');
    expect(describePoolScope({ scopeType: 'CLB', scopeRef: 'Tin học' })).toBe('Câu lạc bộ Tin học');
    expect(describePoolScope({ scopeType: 'ALL', scopeRef: 'ALL' })).toBe('Toàn trường');
    expect(Object.keys(POOL_SCOPE_LABELS)).toEqual(['LOP', 'KHOA', 'KHOI', 'CLB', 'ALL']);
  });
});

describe('poolNotes [QE-12]', () => {
  it('lists the flags and the reserved time of a pool', () => {
    const reservedUntil = '2026-12-10T09:30:00.000Z';

    expect(
      poolNotes(eventPool({ isMandatory: true, allowOverflow: true, reservedUntil }))
    ).toEqual(['Pool bắt buộc', 'Được mượn chỗ', `Giữ chỗ tới ${formatDateTime(reservedUntil)}`]);
  });

  it('returns no notes for a plain pool', () => {
    expect(poolNotes(eventPool({ reservedUntil: null }))).toEqual([]);
  });
});
