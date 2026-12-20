import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const ESCAPE_KEY = 'Escape';
const TAB_KEY = 'Tab';

interface DialogFocusOptions {
  // Bộ chọn của phần tử nhận focus khi hộp thoại mở.
  readonly firstFieldSelector: string;
  // Đang gửi request: không cho đóng hộp thoại bằng Esc.
  readonly locked: boolean;
  readonly onClose: () => void;
}

// Đưa focus vào hộp thoại, giữ focus trong hộp thoại, đóng bằng Esc và trả focus về nút đã mở hộp thoại.
export function useDialogFocus(
  panelRef: RefObject<HTMLDivElement | null>,
  { firstFieldSelector, locked, onClose }: DialogFocusOptions
): void {
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panelRef.current?.querySelector<HTMLElement>(firstFieldSelector)?.focus();
    return () => {
      // Nút vừa mở hộp thoại có thể đã bị thay đổi sau khi tải lại danh sách, nên chỉ trả focus khi nó còn nối vào trang.
      const previous = previousFocusRef.current;
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, [panelRef, firstFieldSelector]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === ESCAPE_KEY && !locked) {
        onClose();
        return;
      }
      if (event.key !== TAB_KEY || !panelRef.current) return;
      const focusables = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
      if (focusables.length === 0) {
        event.preventDefault();
        panelRef.current.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === panelRef.current)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [panelRef, locked, onClose]);
}
