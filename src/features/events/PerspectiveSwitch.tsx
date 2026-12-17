import type { CalendarPerspective } from './types';

export const PERSPECTIVE_LABELS = {
  OWNER: 'Chủ sự kiện',
  CVHT: 'Cố vấn học tập',
  STUDENT: 'Sinh viên',
} as const satisfies Record<CalendarPerspective, string>;

export interface PerspectiveOption<TPerspective extends string> {
  readonly value: TPerspective;
  readonly label: string;
}

// Giữ `value` ở kiểu string: danh sách này là mặc định cho mọi bộ góc nhìn TPerspective.
const OWNER_STUDENT_OPTIONS: ReadonlyArray<PerspectiveOption<string>> = [
  { value: 'OWNER', label: PERSPECTIVE_LABELS.OWNER },
  { value: 'STUDENT', label: PERSPECTIVE_LABELS.STUDENT },
];

export interface PerspectiveSwitchProps<TPerspective extends string> {
  readonly value: TPerspective;
  readonly onChange: (next: TPerspective) => void;
  // Trang danh sách và trang chi tiết không truyền `options` và dùng hai góc nhìn mặc định;
  // lịch truyền đủ các vai trò mà tài khoản có.
  readonly options?: ReadonlyArray<PerspectiveOption<TPerspective>>;
}

export function PerspectiveSwitch<TPerspective extends string>({
  value,
  onChange,
  options,
}: PerspectiveSwitchProps<TPerspective>) {
  // Ép kiểu an toàn: `options` luôn được truyền khi TPerspective có thể khác OWNER/STUDENT
  // (lịch truyền đủ ba góc nhìn), nên danh sách mặc định chỉ dùng cho đúng hai giá trị của nó.
  const shown = options ?? (OWNER_STUDENT_OPTIONS as ReadonlyArray<PerspectiveOption<TPerspective>>);

  return (
    <div
      role="group"
      aria-label="Góc nhìn"
      className="inline-flex items-center rounded-lg border border-slate-300 bg-white p-0.5"
    >
      {shown.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
            value === option.value ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
