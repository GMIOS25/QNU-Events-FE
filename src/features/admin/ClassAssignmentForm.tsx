import React, { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Search, UserCheck, UserPlus, X } from 'lucide-react';
import { assignClass, fetchAdminUsers } from '../../api/admin';
import { Button } from '../../components/Button';
import { ErrorBanner } from '../../components/ErrorBanner';
import { useToast } from '../../components/Toast';
import type { OrgClass } from '../events/types';
import { CLASS_ASSIGNMENT_TYPE_LABELS, describeApiError } from './assignmentUtils';
import { ADMIN_ROLE_LABELS } from './userUtils';
import type { AdminUser, ClassAssignmentType } from './types';

const SEARCH_DEBOUNCE_MS = 250;
const PICKER_PAGE_SIZE = 10;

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
  const pickerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [selectedUser, setSelectedUser] = useState<AdminUser | null>(null);
  const [searchText, setSearchText] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [classId, setClassId] = useState('');
  const [errors, setErrors] = useState<FormErrors>({});
  const [apiErrorMessage, setApiErrorMessage] = useState<string | null>(null);
  const label = CLASS_ASSIGNMENT_TYPE_LABELS[type];

  useEffect(() => {
    const trimmed = searchText.trim();
    const timer = setTimeout(() => setDebouncedQuery(trimmed), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchText]);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(event.target as Node)) {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const trimmedSearch = searchText.trim();
  const activeQuery = trimmedSearch ? debouncedQuery : '';

  const usersQuery = useQuery({
    queryKey: ['admin-users-picker', activeQuery],
    queryFn: () => fetchAdminUsers({ q: activeQuery, page: 0, size: PICKER_PAGE_SIZE }),
    enabled: selectedUser === null && activeQuery.length > 0,
    staleTime: 30_000,
  });

  const assignMutation = useMutation({
    mutationFn: () => {
      if (!selectedUser) {
        throw new Error('Missing selected user');
      }
      return assignClass(type, { userId: selectedUser.id, classId });
    },
    onSuccess: () => {
      setSelectedUser(null);
      setSearchText('');
      setDebouncedQuery('');
      setIsDropdownOpen(false);
      setApiErrorMessage(null);
      success(`Đã gán phân công ${label}.`);
      onAssigned?.();
    },
    onError: (err: unknown) => {
      setApiErrorMessage(describeApiError(err, 'Không thể gán phân công.'));
    },
  });

  const handleSelectUser = (user: AdminUser) => {
    setSelectedUser(user);
    setSearchText('');
    setDebouncedQuery('');
    setIsDropdownOpen(false);
    setErrors((prev) => ({ ...prev, userId: undefined }));
    setApiErrorMessage(null);
  };

  const handleClearSelectedUser = () => {
    setSelectedUser(null);
    setSearchText('');
    setDebouncedQuery('');
    setIsDropdownOpen(false);
    setErrors((prev) => ({ ...prev, userId: undefined }));
    setTimeout(() => {
      searchInputRef.current?.focus();
    }, 0);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const nextErrors: FormErrors = {};
    if (!selectedUser) {
      nextErrors.userId = 'Vui lòng tìm và chọn người dùng.';
    }
    if (!classId) {
      nextErrors.classId = 'Vui lòng chọn lớp.';
    }
    setErrors(nextErrors);
    setApiErrorMessage(null);
    if (nextErrors.userId || nextErrors.classId) return;
    assignMutation.mutate();
  };

  const searchResults = usersQuery.data?.content ?? [];
  const isWaitingDebounce = trimmedSearch.length > 0 && trimmedSearch !== debouncedQuery;
  const showDropdown = selectedUser === null && isDropdownOpen && trimmedSearch.length > 0;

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
            Tìm kiếm người dùng theo họ tên, tài khoản hoặc MSSV và chọn lớp để gán quyền{' '}
            {label.toLowerCase()}.
          </p>
        </div>
      </div>

      {apiErrorMessage && (
        <div className="mb-4">
          <ErrorBanner message={apiErrorMessage} onDismiss={() => setApiErrorMessage(null)} />
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
        <div ref={pickerRef} className="w-full flex flex-col gap-1 text-left relative">
          <label htmlFor="assignment-user-search" className="text-sm font-medium text-slate-700">
            Người dùng
          </label>

          {selectedUser ? (
            <div
              data-testid="selected-user-card"
              className="flex items-start justify-between gap-2 px-3 py-2 rounded-lg border border-[#0789B7]/40 bg-[#F3F8FC]"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <UserCheck className="w-4 h-4 text-[#0789B7] shrink-0" aria-hidden="true" />
                  <span className="text-sm font-semibold text-slate-900 truncate">
                    {selectedUser.fullName}
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-0.5 truncate">
                  {selectedUser.loginId}
                  {selectedUser.studentCode && selectedUser.studentCode !== selectedUser.loginId
                    ? ` · ${selectedUser.studentCode}`
                    : ''}
                </p>
                {selectedUser.roles.length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-1.5">
                    {selectedUser.roles.map((role) => (
                      <span
                        key={role}
                        className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-white text-slate-700 border border-slate-200"
                      >
                        {ADMIN_ROLE_LABELS[role] ?? role}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={handleClearSelectedUser}
                aria-label="Đổi người dùng"
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 px-2 py-1 rounded-md hover:bg-white/80 shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Đổi người dùng</span>
              </button>
            </div>
          ) : (
            <div className="relative">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                id="assignment-user-search"
                type="search"
                value={searchText}
                onFocus={() => setIsDropdownOpen(true)}
                onChange={(e) => {
                  setSearchText(e.target.value);
                  setIsDropdownOpen(true);
                  if (errors.userId) setErrors((prev) => ({ ...prev, userId: undefined }));
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setIsDropdownOpen(false);
                  }
                }}
                placeholder="Tìm theo họ tên, tài khoản, MSSV..."
                autoComplete="off"
                aria-invalid={Boolean(errors.userId)}
                aria-describedby={errors.userId ? 'assignment-user-error' : undefined}
                aria-expanded={showDropdown}
                aria-controls={showDropdown ? 'assignment-user-results' : undefined}
                className={`w-full pl-9 pr-3.5 py-2 rounded-lg border text-sm transition-colors outline-none focus:ring-2 focus:ring-offset-0 ${
                  errors.userId
                    ? 'border-red-400 focus:border-red-500 focus:ring-red-200 bg-red-50/30'
                    : 'border-slate-300 focus:border-blue-500 focus:ring-blue-200 bg-white'
                }`}
              />

              {showDropdown && (
                <div className="absolute z-20 left-0 right-0 mt-1 rounded-xl border border-slate-200 bg-white shadow-lg max-h-64 overflow-y-auto">
                  {isWaitingDebounce || usersQuery.isFetching ? (
                    <p className="px-3.5 py-3 text-xs text-slate-500">Đang tìm kiếm người dùng...</p>
                  ) : usersQuery.isError ? (
                    <p className="px-3.5 py-3 text-xs text-red-600">
                      Không thể tìm kiếm người dùng. Vui lòng thử lại.
                    </p>
                  ) : searchResults.length === 0 ? (
                    <p className="px-3.5 py-3 text-xs text-slate-500">
                      Không tìm thấy người dùng phù hợp.
                    </p>
                  ) : (
                    <ul
                      id="assignment-user-results"
                      role="listbox"
                      aria-label="Kết quả tìm kiếm người dùng"
                      className="divide-y divide-slate-100 py-1"
                    >
                      {searchResults.map((user) => (
                        <li key={user.id} role="presentation">
                          <button
                            type="button"
                            role="option"
                            aria-selected={false}
                            onClick={() => handleSelectUser(user)}
                            className="w-full text-left px-3.5 py-2.5 hover:bg-[#F3F8FC] focus:bg-[#E5F4FC] focus:outline-none transition-colors cursor-pointer"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-sm font-medium text-slate-900 truncate">
                                {user.fullName}
                              </span>
                              <span className="text-xs font-mono text-slate-500 shrink-0">
                                {user.loginId}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-1 mt-1">
                              {user.roles.map((role) => (
                                <span
                                  key={role}
                                  className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-700"
                                >
                                  {ADMIN_ROLE_LABELS[role] ?? role}
                                </span>
                              ))}
                              {user.status === 'LOCKED' && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-rose-50 text-rose-700 border border-rose-200">
                                  Đã khóa
                                </span>
                              )}
                            </div>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}

          {errors.userId && (
            <p
              id="assignment-user-error"
              className="text-xs font-medium text-red-600 flex items-center gap-1"
            >
              <span aria-hidden="true">⚠</span> {errors.userId}
            </p>
          )}
        </div>

        <div className="w-full flex flex-col gap-1 text-left">
          <label htmlFor="assignment-class" className="text-sm font-medium text-slate-700">
            Lớp
          </label>
          <select
            id="assignment-class"
            value={classId}
            onChange={(e) => {
              setClassId(e.target.value);
              if (errors.classId) setErrors((prev) => ({ ...prev, classId: undefined }));
            }}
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
