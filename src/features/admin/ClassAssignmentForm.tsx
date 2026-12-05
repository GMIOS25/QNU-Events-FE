import React, { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { UserPlus } from 'lucide-react';
import { assignClass } from '../../api/admin';
import { Button } from '../../components/Button';
import { ErrorBanner } from '../../components/ErrorBanner';
import { Field } from '../../components/Field';
import { useToast } from '../../components/Toast';
import type { OrgClass } from '../events/types';
import { CLASS_ASSIGNMENT_TYPE_LABELS, describeApiError } from './assignmentUtils';
import type { ClassAssignmentType } from './types';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface ClassAssignmentFormProps {
  type: ClassAssignmentType;
  classes: OrgClass[];
  onAssigned?: () => void;
}

interface FormErrors {
  userId?: string;
  classId?: string;
}

export const ClassAssignmentForm: React.FC<ClassAssignmentFormProps> = ({
  type,
  classes,
  onAssigned,
}) => {
  const { success } = useToast();
  const [userId, setUserId] = useState('');
  const [classId, setClassId] = useState('');
  const [errors, setErrors] = useState<FormErrors>({});
  const [apiErrorMessage, setApiErrorMessage] = useState<string | null>(null);
  const label = CLASS_ASSIGNMENT_TYPE_LABELS[type];

  const assignMutation = useMutation({
    mutationFn: () => assignClass(type, { userId: userId.trim(), classId }),
    onSuccess: () => {
      setUserId('');
      setApiErrorMessage(null);
      success(`Đã gán phân công ${label}.`);
      onAssigned?.();
    },
    onError: (err: unknown) => {
      setApiErrorMessage(describeApiError(err, 'Không thể gán phân công.'));
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const nextErrors: FormErrors = {};
    if (!UUID_PATTERN.test(userId.trim())) {
      nextErrors.userId = 'Mã người dùng phải là một UUID, ví dụ 0b2d1a15-ae2c-4046-81e4-fd24ad0eb2c9.';
    }
    if (!classId) {
      nextErrors.classId = 'Vui lòng chọn lớp.';
    }
    setErrors(nextErrors);
    setApiErrorMessage(null);
    if (nextErrors.userId || nextErrors.classId) return;
    assignMutation.mutate();
  };

  return (
    <form
      onSubmit={handleSubmit}
      aria-label={`Gán ${label}`}
      className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-2xs mb-6"
    >
      <div className="flex items-center gap-3 mb-4">
        <div className="w-9 h-9 rounded-lg bg-blue-100 flex items-center justify-center text-blue-600 shrink-0">
          <UserPlus className="w-5 h-5" aria-hidden="true" />
        </div>
        <div>
          <h2 className="text-base font-semibold text-slate-900">Gán {label}</h2>
          <p className="text-xs text-slate-500">
            Nhập mã người dùng và chọn lớp để gán quyền {label.toLowerCase()}.
          </p>
        </div>
      </div>

      {apiErrorMessage && (
        <div className="mb-4">
          <ErrorBanner message={apiErrorMessage} onDismiss={() => setApiErrorMessage(null)} />
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field
          label="Mã người dùng"
          placeholder="UUID, ví dụ 0b2d1a15-ae2c-4046-81e4-fd24ad0eb2c9"
          value={userId}
          onChange={(e) => setUserId(e.target.value)}
          error={errors.userId}
          autoComplete="off"
        />

        <div className="w-full flex flex-col gap-1 text-left">
          <label htmlFor="assignment-class" className="text-sm font-medium text-slate-700">
            Lớp
          </label>
          <select
            id="assignment-class"
            value={classId}
            onChange={(e) => setClassId(e.target.value)}
            aria-invalid={Boolean(errors.classId)}
            aria-describedby={errors.classId ? 'assignment-class-error' : undefined}
            className={`w-full px-3.5 py-2 rounded-lg border text-sm transition-colors outline-none focus:ring-2 focus:ring-offset-0 ${
              errors.classId
                ? 'border-red-400 focus:border-red-500 focus:ring-red-200 bg-red-50/30'
                : 'border-slate-300 focus:border-blue-500 focus:ring-blue-200 bg-white'
            }`}
          >
            <option value="">Chọn lớp…</option>
            {classes.map((orgClass) => (
              <option key={orgClass.id} value={orgClass.id}>
                {orgClass.code} ({orgClass.name})
              </option>
            ))}
          </select>
          {errors.classId && (
            <p
              id="assignment-class-error"
              className="text-xs font-medium text-red-600 flex items-center gap-1"
            >
              <span aria-hidden="true">⚠</span> {errors.classId}
            </p>
          )}
        </div>
      </div>

      <div className="mt-4 flex justify-end">
        <Button
          type="submit"
          variant="primary"
          loading={assignMutation.isPending}
          icon={<UserPlus className="w-4 h-4" />}
        >
          Gán
        </Button>
      </div>
    </form>
  );
};
