import { formatDateTime, toLocalDateTimeInput } from '../../lib/time';
import type { EventPool, EventPoolUpsert, PoolScopeType } from './types';

export const POOL_SCOPE_TYPES: readonly PoolScopeType[] = ['LOP', 'KHOA', 'KHOI', 'CLB', 'ALL'];

export const POOL_SCOPE_LABELS: Record<PoolScopeType, string> = {
  LOP: 'Lớp',
  KHOA: 'Khoa',
  KHOI: 'Khối',
  CLB: 'Câu lạc bộ',
  ALL: 'Toàn trường',
};

// Một pool đang soạn trong form: giữ nguyên chuỗi người dùng gõ cho các ô nhập số.
export interface PoolDraft {
  key: string;
  scopeType: PoolScopeType;
  scopeRef: string;
  capacity: string;
  priority: string;
  allowOverflow: boolean;
  isMandatory: boolean;
  reservedUntil: string;
}

export type PoolField = 'scopeType' | 'scopeRef' | 'capacity' | 'priority' | 'isMandatory';

export type PoolErrors = Record<number, Partial<Record<PoolField, string>>>;

export interface PoolValidation {
  pools: PoolErrors;
  totalError?: string;
}

export interface ServerFieldErrors {
  fields: Record<string, string>;
  pools: PoolErrors;
  poolListErrors: string[];
}

const MAX_SCOPE_REF_LENGTH = 100;
const POOL_FIELD_PATTERN = /^pools\[(\d+)\](?:\.(.+))?$/;
// Chỉ các trường này hiện được gắn dưới đúng pool; trường khác thì đưa vào thông báo chung.
const RENDERED_POOL_FIELDS: readonly PoolField[] = [
  'scopeType',
  'scopeRef',
  'capacity',
  'priority',
  'isMandatory',
];

export const POOL_ERROR_MESSAGES = {
  scopeRefRequired: 'Phạm vi pool là bắt buộc.',
  scopeRefTooLong: 'Phạm vi pool không vượt quá 100 ký tự.',
  capacity: 'Sức chứa pool tối thiểu là 1.',
  priority: 'Thứ tự ưu tiên pool tối thiểu là 1.',
  mandatoryOverflow: 'Pool bắt buộc không được đồng thời cho phép mượn chỗ.',
  duplicate: 'Trùng phạm vi với một pool khác trong cùng sự kiện.',
} as const;

let draftSequence = 0;

function parsePositiveInt(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : null;
}

export function createPoolDraft(priority: number): PoolDraft {
  draftSequence += 1;
  return {
    key: `pool-${Date.now().toString(36)}-${draftSequence}`,
    scopeType: 'LOP',
    scopeRef: '',
    capacity: '',
    priority: String(priority),
    allowOverflow: false,
    isMandatory: false,
    reservedUntil: '',
  };
}

export function nextPoolPriority(pools: PoolDraft[]): number {
  return (
    pools.reduce((highest, pool) => {
      const priority = parsePositiveInt(pool.priority);
      return priority !== null && priority > highest ? priority : highest;
    }, 0) + 1
  );
}

export function poolDraftsFromEvent(pools: EventPool[] | undefined | null): PoolDraft[] {
  return (pools ?? []).map((pool) => ({
    key: pool.id,
    scopeType: pool.scopeType,
    scopeRef: pool.scopeType === 'ALL' ? '' : pool.scopeRef,
    capacity: String(pool.capacity),
    priority: String(pool.priority),
    allowOverflow: pool.allowOverflow,
    isMandatory: pool.isMandatory,
    reservedUntil: toLocalDateTimeInput(pool.reservedUntil),
  }));
}

export function sumPoolCapacity(pools: PoolDraft[]): number {
  return pools.reduce((total, pool) => total + (parsePositiveInt(pool.capacity) ?? 0), 0);
}

export function validatePoolDrafts(
  pools: PoolDraft[],
  quotaTotal: number,
  audienceClassCodes: string[]
): PoolValidation {
  const result: PoolValidation = { pools: {} };
  const seenScopes = new Set<string>();

  pools.forEach((pool, index) => {
    const errors: PoolErrors[number] = {};
    const scopeRef = pool.scopeRef.trim();
    let scopeKey: string | null = null;

    if (pool.scopeType === 'ALL') {
      scopeKey = 'ALL';
    } else if (!scopeRef) {
      errors.scopeRef = POOL_ERROR_MESSAGES.scopeRefRequired;
    } else if (scopeRef.length > MAX_SCOPE_REF_LENGTH) {
      errors.scopeRef = POOL_ERROR_MESSAGES.scopeRefTooLong;
    } else if (
      pool.scopeType === 'LOP' &&
      audienceClassCodes.length > 0 &&
      !audienceClassCodes.includes(scopeRef)
    ) {
      errors.scopeRef = `Mã lớp ${scopeRef} không nằm trong danh sách lớp đối tượng của sự kiện.`;
    } else {
      scopeKey = `${pool.scopeType}:${scopeRef.toUpperCase()}`;
    }

    if (scopeKey !== null) {
      if (seenScopes.has(scopeKey)) {
        errors.scopeRef = POOL_ERROR_MESSAGES.duplicate;
      } else {
        seenScopes.add(scopeKey);
      }
    }
    if (parsePositiveInt(pool.capacity) === null) {
      errors.capacity = POOL_ERROR_MESSAGES.capacity;
    }
    if (parsePositiveInt(pool.priority) === null) {
      errors.priority = POOL_ERROR_MESSAGES.priority;
    }
    if (pool.isMandatory && pool.allowOverflow) {
      errors.isMandatory = POOL_ERROR_MESSAGES.mandatoryOverflow;
    }
    if (Object.keys(errors).length > 0) {
      result.pools[index] = errors;
    }
  });

  const total = sumPoolCapacity(pools);
  if (Number.isInteger(quotaTotal) && quotaTotal > 0 && total > quotaTotal) {
    result.totalError = `Tổng sức chứa các pool (${total}) không được vượt tổng số chỗ (${quotaTotal}).`;
  }
  return result;
}

export function toPoolUpsert(draft: PoolDraft): EventPoolUpsert {
  return {
    scopeType: draft.scopeType,
    ...(draft.scopeType === 'ALL' ? {} : { scopeRef: draft.scopeRef.trim() }),
    capacity: Number(draft.capacity.trim()),
    priority: Number(draft.priority.trim()),
    allowOverflow: draft.allowOverflow,
    isMandatory: draft.isMandatory,
    ...(draft.reservedUntil ? { reservedUntil: new Date(draft.reservedUntil).toISOString() } : {}),
  };
}

// Gộp lỗi theo từng trường của từng pool; nguồn đứng sau thắng khi trùng trường.
export function mergePoolErrors(...sources: Array<PoolErrors | undefined>): PoolErrors {
  const merged: PoolErrors = {};
  for (const source of sources) {
    for (const [index, errors] of Object.entries(source ?? {})) {
      const poolIndex = Number(index);
      merged[poolIndex] = { ...merged[poolIndex], ...errors };
    }
  }
  return merged;
}

export function splitServerFieldErrors(details: unknown): ServerFieldErrors {
  const split: ServerFieldErrors = { fields: {}, pools: {}, poolListErrors: [] };
  const fields = (details as { fields?: unknown } | null | undefined)?.fields;
  if (!fields || typeof fields !== 'object') return split;

  for (const [key, value] of Object.entries(fields)) {
    if (typeof value !== 'string') continue;
    const match = POOL_FIELD_PATTERN.exec(key);
    if (!match) {
      if (key === 'pools') split.poolListErrors.push(value);
      else split.fields[key] = value;
    } else if (match[2] && (RENDERED_POOL_FIELDS as readonly string[]).includes(match[2])) {
      const index = Number(match[1]);
      split.pools[index] = { ...split.pools[index], [match[2]]: value };
    } else {
      split.poolListErrors.push(value);
    }
  }
  return split;
}

export function describePoolScope(pool: { scopeType: PoolScopeType; scopeRef: string }): string {
  const label = POOL_SCOPE_LABELS[pool.scopeType];
  return pool.scopeType === 'ALL' ? label : `${label} ${pool.scopeRef}`;
}

export function poolNotes(pool: Pick<EventPool, 'isMandatory' | 'allowOverflow' | 'reservedUntil'>): string[] {
  const notes: string[] = [];
  if (pool.isMandatory) notes.push('Pool bắt buộc');
  if (pool.allowOverflow) notes.push('Được mượn chỗ');
  if (pool.reservedUntil) notes.push(`Giữ chỗ tới ${formatDateTime(pool.reservedUntil)}`);
  return notes;
}
