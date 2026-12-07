import React, { useRef } from 'react';
import { Layers, Plus, Trash2 } from 'lucide-react';
import { Button } from '../../components/Button';
import { Field } from '../../components/Field';
import type { PoolScopeType } from './types';
import {
  POOL_SCOPE_LABELS,
  POOL_SCOPE_TYPES,
  createPoolDraft,
  nextPoolPriority,
  sumPoolCapacity,
} from './poolUtils';
import type { PoolDraft, PoolErrors } from './poolUtils';

interface PoolEditorProps {
  pools: PoolDraft[];
  onChange: (pools: PoolDraft[]) => void;
  quotaTotal: number;
  audienceClasses: Array<{ code: string; name: string }>;
  errors: PoolErrors;
  // Sự kiện đã có đăng ký: server chỉ nhận sức chứa mới, phạm vi và cấu hình pool phải giữ nguyên.
  structureLocked?: boolean;
}

interface SelectFieldProps {
  id: string;
  label: string;
  value: string;
  error?: string;
  disabled?: boolean;
  onChange: (event: React.ChangeEvent<HTMLSelectElement>) => void;
  children: React.ReactNode;
}

// Các phạm vi tự nhập tên; Lớp dùng ô chọn còn Toàn trường không cần tên.
const SCOPE_NAME_LABELS: Partial<Record<PoolScopeType, string>> = {
  KHOA: 'Tên khoa',
  KHOI: 'Tên khối',
  CLB: 'Tên câu lạc bộ',
};

const LOCKED_INPUT_CLASS = 'disabled:bg-slate-50 disabled:text-slate-500 disabled:cursor-not-allowed';

const SelectField: React.FC<SelectFieldProps> = ({ id, label, value, error, disabled, onChange, children }) => (
  <div className="w-full flex flex-col gap-1 text-left">
    <label htmlFor={id} className="text-sm font-medium text-slate-700">
      {label}
    </label>
    <select
      id={id}
      value={value}
      disabled={disabled}
      onChange={onChange}
      aria-invalid={Boolean(error)}
      aria-describedby={error ? `${id}-error` : undefined}
      className={`w-full px-3.5 py-2 border rounded-lg text-sm text-slate-900 bg-white transition-colors outline-none focus:ring-2 focus:ring-offset-0 ${
        error
          ? 'border-red-400 focus:border-red-500 focus:ring-red-200 bg-red-50/30'
          : 'border-slate-300 focus:border-blue-500 focus:ring-blue-200'
      } ${disabled ? LOCKED_INPUT_CLASS : ''}`}
    >
      {children}
    </select>
    {error && (
      <p id={`${id}-error`} className="text-xs font-medium text-red-600 flex items-center gap-1">
        <span aria-hidden="true">⚠</span> {error}
      </p>
    )}
  </div>
);

export const PoolEditor: React.FC<PoolEditorProps> = ({
  pools,
  onChange,
  quotaTotal,
  audienceClasses,
  errors,
  structureLocked = false,
}) => {
  const updatePool = (index: number, changes: Partial<PoolDraft>) => {
    onChange(pools.map((pool, i) => (i === index ? { ...pool, ...changes } : pool)));
  };

  const total = sumPoolCapacity(pools);
  const hasQuota = Number.isInteger(quotaTotal) && quotaTotal > 0;
  const exceedsQuota = hasQuota && total > quotaTotal;
  const headingRef = useRef<HTMLHeadingElement>(null);

  const removePool = (index: number) => {
    onChange(pools.filter((_, i) => i !== index));
    headingRef.current?.focus();
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2
          ref={headingRef}
          tabIndex={-1}
          className="text-base font-semibold text-slate-900 flex items-center gap-2"
        >
          <Layers className="w-4 h-4 text-violet-600" />
          Pool giữ chỗ
        </h2>
        {!structureLocked && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            icon={<Plus className="w-3.5 h-3.5" />}
            onClick={() => onChange([...pools, createPoolDraft(nextPoolPriority(pools))])}
          >
            Thêm pool
          </Button>
        )}
      </div>
      <p className="text-xs text-slate-500">
        {structureLocked
          ? 'Sự kiện đã có sinh viên đăng ký nên chỉ đổi được sức chứa từng pool; không thêm, bớt pool hay đổi phạm vi, thứ tự ưu tiên và các cờ.'
          : 'Chia chỉ tiêu thành các nhóm giữ chỗ theo phạm vi. Bỏ trống nếu sự kiện không cần chia.'}
      </p>

      {pools.length === 0 && (
        <p className="text-sm text-slate-500 p-3 bg-slate-50 border border-slate-200 rounded-xl">
          Chưa có pool giữ chỗ.
        </p>
      )}

      {pools.map((pool, index) => {
        const poolErrors = errors[index] ?? {};
        const headingId = `${pool.key}-heading`;
        const scopeNameLabel = SCOPE_NAME_LABELS[pool.scopeType];
        const flagsHintId = `${pool.key}-flags-hint`;
        // Hai cờ loại trừ nhau; khóa cờ còn lại và giải thích ngay bên dưới.
        const lockedFlagHint = pool.allowOverflow
          ? 'Không thể chọn cùng "Cho phép mượn chỗ".'
          : pool.isMandatory
            ? 'Không thể chọn cùng "Pool bắt buộc".'
            : undefined;
        return (
          <div
            key={pool.key}
            role="group"
            aria-labelledby={headingId}
            className="rounded-xl border border-slate-200 p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-3">
              <h3 id={headingId} className="text-sm font-semibold text-slate-700">
                Pool {index + 1}
              </h3>
              {!structureLocked && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`Xóa pool ${index + 1}`}
                  icon={<Trash2 className="w-3.5 h-3.5" />}
                  className="text-red-600 hover:text-red-700 hover:bg-red-50"
                  onClick={() => removePool(index)}
                >
                  Xóa
                </Button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <SelectField
                id={`${pool.key}-scope-type`}
                label="Phạm vi"
                value={pool.scopeType}
                error={poolErrors.scopeType}
                disabled={structureLocked}
                onChange={(e) =>
                  updatePool(index, { scopeType: e.target.value as PoolScopeType, scopeRef: '' })
                }
              >
                {POOL_SCOPE_TYPES.map((scopeType) => (
                  <option key={scopeType} value={scopeType}>
                    {POOL_SCOPE_LABELS[scopeType]}
                  </option>
                ))}
              </SelectField>

              {pool.scopeType === 'LOP' && (
                <SelectField
                  id={`${pool.key}-scope-ref`}
                  label="Lớp"
                  value={pool.scopeRef}
                  error={poolErrors.scopeRef}
                  disabled={structureLocked}
                  onChange={(e) => updatePool(index, { scopeRef: e.target.value })}
                >
                  <option value="">Chọn lớp…</option>
                  {audienceClasses.map((orgClass) => (
                    <option key={orgClass.code} value={orgClass.code}>
                      {orgClass.code} ({orgClass.name})
                    </option>
                  ))}
                </SelectField>
              )}

              {scopeNameLabel && (
                <Field
                  id={`${pool.key}-scope-ref`}
                  label={scopeNameLabel}
                  placeholder="VD: Công nghệ thông tin"
                  maxLength={100}
                  value={pool.scopeRef}
                  error={poolErrors.scopeRef}
                  disabled={structureLocked}
                  className={structureLocked ? LOCKED_INPUT_CLASS : undefined}
                  onChange={(e) => updatePool(index, { scopeRef: e.target.value })}
                />
              )}

              {pool.scopeType === 'ALL' && (
                <div className="self-center text-xs text-slate-500">
                  <p>Toàn trường, không cần chọn phạm vi.</p>
                  {poolErrors.scopeRef && (
                    <p className="mt-1 font-medium text-red-600 flex items-center gap-1">
                      <span aria-hidden="true">⚠</span> {poolErrors.scopeRef}
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
              <Field
                id={`${pool.key}-capacity`}
                label="Sức chứa"
                type="number"
                min={1}
                value={pool.capacity}
                error={poolErrors.capacity}
                onChange={(e) => updatePool(index, { capacity: e.target.value })}
              />
              <Field
                id={`${pool.key}-priority`}
                label="Thứ tự ưu tiên"
                type="number"
                min={1}
                value={pool.priority}
                error={poolErrors.priority}
                disabled={structureLocked}
                className={structureLocked ? LOCKED_INPUT_CLASS : undefined}
                onChange={(e) => updatePool(index, { priority: e.target.value })}
              />
              <Field
                id={`${pool.key}-reserved-until`}
                label="Hạn giữ chỗ (tùy chọn)"
                type="datetime-local"
                value={pool.reservedUntil}
                disabled={structureLocked}
                className={structureLocked ? LOCKED_INPUT_CLASS : undefined}
                onChange={(e) => updatePool(index, { reservedUntil: e.target.value })}
              />
            </div>

            <div className="space-y-1">
              <div className="flex flex-wrap gap-x-6 gap-y-2">
                <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pool.isMandatory}
                    disabled={structureLocked || pool.allowOverflow}
                    onChange={(e) => updatePool(index, { isMandatory: e.target.checked })}
                    aria-describedby={pool.allowOverflow ? flagsHintId : undefined}
                    className="rounded text-blue-600 focus:ring-blue-500"
                  />
                  Pool bắt buộc
                </label>
                <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pool.allowOverflow}
                    disabled={structureLocked || pool.isMandatory}
                    onChange={(e) => updatePool(index, { allowOverflow: e.target.checked })}
                    aria-describedby={pool.isMandatory ? flagsHintId : undefined}
                    className="rounded text-blue-600 focus:ring-blue-500"
                  />
                  Cho phép mượn chỗ
                </label>
              </div>
              {lockedFlagHint && (
                <p id={flagsHintId} className="text-xs text-slate-500">
                  {lockedFlagHint}
                </p>
              )}
              {poolErrors.isMandatory && (
                <p className="text-xs font-medium text-red-600 flex items-center gap-1">
                  <span aria-hidden="true">⚠</span> {poolErrors.isMandatory}
                </p>
              )}
            </div>
          </div>
        );
      })}

      {pools.length > 0 && (
        <p
          aria-live="polite"
          className={`text-xs ${exceedsQuota ? 'font-medium text-red-600' : 'text-slate-500'}`}
        >
          Tổng sức chứa: {total}
          {hasQuota ? ` / ${quotaTotal}` : ''} suất
          {exceedsQuota ? ' (vượt chỉ tiêu)' : ''}
        </p>
      )}
    </div>
  );
};
