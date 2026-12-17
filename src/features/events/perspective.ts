import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { useAuth } from '../auth/AuthContext';
import type { UserRole } from '../auth/types';
import {
  CALENDAR_PERSPECTIVES,
  type CalendarPerspective,
  type EventPerspective,
} from './types';

export type Perspective = EventPerspective;

// Góc nhìn nhớ theo từng người dùng và từng tab, cùng phạm vi với phiên đăng nhập: người đăng nhập sau
// trong cùng tab không kế thừa lựa chọn của người trước.
const STORAGE_KEY = 'qnu_events_perspective';

export const perspectiveStorageKey = (userId: string): string => `${STORAGE_KEY}:${userId}`;

const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// Người có cả hai vai trò chọn được góc nhìn; người một vai trò luôn xem theo vai trò đó.
export function usePerspective() {
  const { user, hasRole } = useAuth();
  const isOwner = hasRole('EVENT_OWNER');
  const isStudent = hasRole('STUDENT');
  const available = isOwner && isStudent;
  const storageKey = available && user ? perspectiveStorageKey(user.id) : null;

  const read = useCallback(
    () => (storageKey !== null && sessionStorage.getItem(storageKey) === 'STUDENT' ? 'STUDENT' : 'OWNER'),
    [storageKey]
  );
  const stored = useSyncExternalStore(subscribe, read);

  let perspective: Perspective;
  if (!isOwner) perspective = 'STUDENT';
  else if (!isStudent) perspective = 'OWNER';
  else perspective = stored;

  const setPerspective = useCallback(
    (next: Perspective) => {
      if (storageKey === null) return;
      sessionStorage.setItem(storageKey, next);
      listeners.forEach((listener) => listener());
    },
    [storageKey]
  );

  return {
    available,
    perspective,
    // Chỉ gửi as khi có hai vai trò: lúc đó server không tự đoán được, còn người một vai trò thì giữ yêu cầu như cũ.
    as: available ? perspective : undefined,
    isOwnerView: isOwner && perspective === 'OWNER',
    isStudentView: isStudent && perspective === 'STUDENT',
    setPerspective,
  };
}

// Góc nhìn chủ sự kiện giữ khóa cơ bản để chung mục cache với trang sửa và trang QR, vốn đọc sự kiện
// theo góc nhìn đó; riêng góc nhìn sinh viên là dữ liệu khác nên có mục riêng.
export const eventDetailQueryKey = (id: string, as?: EventPerspective): unknown[] =>
  as === 'STUDENT' ? ['event', id, 'STUDENT'] : ['event', id];

// Thứ tự của CALENDAR_PERSPECTIVES cũng là thứ tự server dùng khi người nhiều vai trò bỏ qua `as` (A-QE105-03).
const CALENDAR_ROLE: Record<CalendarPerspective, UserRole> = {
  OWNER: 'EVENT_OWNER',
  CVHT: 'CVHT',
  STUDENT: 'STUDENT',
};

const isOneOf = (options: readonly CalendarPerspective[], value: string | null): value is CalendarPerspective =>
  value !== null && options.some((option) => option === value);

export interface CalendarPerspectiveState {
  // Các góc nhìn tài khoản đang có vai trò, xếp theo thứ tự server ưu tiên.
  readonly options: readonly CalendarPerspective[];
  readonly perspective: CalendarPerspective | null;
  readonly as: CalendarPerspective | undefined;
  readonly setPerspective: (next: CalendarPerspective) => void;
}

// Lịch có thêm góc nhìn cố vấn học tập và dùng chung lựa chọn đang nhớ với danh sách và trang chi tiết;
// lựa chọn không dùng được cho trang nào thì trang đó về vai trò đầu tiên theo thứ tự của server.
export function useCalendarPerspective(): CalendarPerspectiveState {
  // Phụ thuộc vào `roles` chứ không vào `hasRole`: hàm đó được tạo mới ở mỗi lần render nên không ghi nhớ được.
  const { user } = useAuth();
  const roles = user?.roles;
  const options = useMemo(
    () => CALENDAR_PERSPECTIVES.filter((perspective) => roles?.includes(CALENDAR_ROLE[perspective])),
    [roles]
  );
  const storageKey = options.length > 1 && user ? perspectiveStorageKey(user.id) : null;

  // Chỉ nhận lại lựa chọn mà tài khoản hiện còn vai trò, nếu không server trả 403.
  const read = useCallback(() => {
    const stored = storageKey !== null ? sessionStorage.getItem(storageKey) : null;
    return isOneOf(options, stored) ? stored : null;
  }, [storageKey, options]);
  const stored = useSyncExternalStore(subscribe, read);

  const perspective = (options.length > 1 ? stored : null) ?? options[0] ?? null;
  const setPerspective = useCallback(
    (next: CalendarPerspective) => {
      if (storageKey === null) return;
      sessionStorage.setItem(storageKey, next);
      listeners.forEach((listener) => listener());
    },
    [storageKey]
  );

  return {
    options,
    perspective,
    // Chỉ gửi as khi tài khoản có nhiều hơn một vai trò: một vai trò thì server tự biết.
    as: options.length > 1 ? (perspective ?? undefined) : undefined,
    setPerspective,
  };
}
