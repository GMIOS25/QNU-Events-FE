import { useCallback, useSyncExternalStore } from 'react';
import { useAuth } from '../auth/AuthContext';
import type { EventPerspective } from './types';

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
