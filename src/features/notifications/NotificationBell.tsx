import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import {
  fetchMyNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  type NotificationItem,
} from '../../api/notifications';

const POLL_INTERVAL_MS = 60_000;

function formatNotificationTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return date.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const NotificationBell: React.FC = () => {
  const { user, token } = useAuth();
  const isAuthenticated = Boolean(user && token);

  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const loadNotifications = useCallback(async () => {
    if (!isAuthenticated) {
      return;
    }
    setLoading(true);
    try {
      const page = await fetchMyNotifications({ page: 0, size: 10 });
      setItems(Array.isArray(page.content) ? page.content : []);
      setUnreadCount(typeof page.unreadCount === 'number' ? page.unreadCount : 0);
    } catch {
      // Bỏ qua lỗi nền để không làm gián đoạn điều hướng khi endpoint chưa sẵn sàng hoặc hết phiên.
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated) {
      return;
    }
    let cancelled = false;
    const syncInitial = async () => {
      try {
        const page = await fetchMyNotifications({ page: 0, size: 10 });
        if (!cancelled) {
          setItems(Array.isArray(page.content) ? page.content : []);
          setUnreadCount(typeof page.unreadCount === 'number' ? page.unreadCount : 0);
        }
      } catch {
        // Bỏ qua lỗi nền để không làm gián đoạn điều hướng khi endpoint chưa sẵn sàng hoặc hết phiên.
      }
    };
    void syncInitial();
    const timer = window.setInterval(() => {
      void loadNotifications();
    }, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [isAuthenticated, loadNotifications]);

  const visibleItems = isAuthenticated ? items : [];
  const visibleUnreadCount = isAuthenticated ? unreadCount : 0;

  useEffect(() => {
    if (!open) {
      return;
    }
    const handleOutsideClick = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  if (!user) {
    return null;
  }

  const handleToggle = () => {
    const nextOpen = !open;
    setOpen(nextOpen);
    if (nextOpen && isAuthenticated) {
      void loadNotifications();
    }
  };

  const handleMarkItemRead = async (item: NotificationItem) => {
    if (item.readAt) {
      return;
    }
    try {
      const updated = await markNotificationRead(item.id);
      setItems((prev) =>
        prev.map((entry) =>
          entry.id === item.id
            ? { ...entry, readAt: updated.readAt ?? new Date().toISOString() }
            : entry
        )
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
    } catch {
      // Giữ trạng thái cũ nếu server từ chối.
    }
  };

  const handleMarkAllRead = async () => {
    if (markingAll || unreadCount === 0) {
      return;
    }
    setMarkingAll(true);
    try {
      await markAllNotificationsRead();
      const nowIso = new Date().toISOString();
      setItems((prev) => prev.map((entry) => ({ ...entry, readAt: entry.readAt ?? nowIso })));
      setUnreadCount(0);
    } catch {
      // Giữ trạng thái cũ nếu server từ chối.
    } finally {
      setMarkingAll(false);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={handleToggle}
        aria-label="Thông báo"
        aria-expanded={open}
        aria-haspopup="dialog"
        className="relative inline-flex items-center justify-center w-9 h-9 rounded-xl border border-[#DCE5EE] bg-white text-[#25435E] hover:bg-[#F3F8FC] hover:text-[#0789B7] transition-colors cursor-pointer"
      >
        <Bell className="w-4 h-4" aria-hidden="true" />
        {visibleUnreadCount > 0 && (
          <span
            data-testid="notification-unread-badge"
            className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#B64D40] text-white text-[10px] font-bold flex items-center justify-center leading-none shadow-xs"
          >
            {visibleUnreadCount > 99 ? '99+' : visibleUnreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Danh sách thông báo"
          className="absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl border border-[#DCE5EE] bg-white shadow-lg z-50 overflow-hidden"
        >
          <div className="flex items-center justify-between px-4 py-3 border-b border-[#DCE5EE] bg-[#F8FAFC]">
            <span className="text-sm font-bold text-[#25435E]">Thông báo</span>
            {visibleUnreadCount > 0 && (
              <button
                type="button"
                onClick={() => void handleMarkAllRead()}
                disabled={markingAll}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0789B7] hover:text-[#087DB4] disabled:opacity-50 cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Đánh dấu tất cả đã đọc</span>
              </button>
            )}
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-[#EEF3F7]">
            {loading && visibleItems.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-[#73899B]">Đang tải thông báo...</p>
            ) : visibleItems.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-[#73899B]">
                Chưa có thông báo mới.
              </p>
            ) : (
              visibleItems.map((item) => {
                const isUnread = !item.readAt;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => void handleMarkItemRead(item)}
                    className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                      isUnread
                        ? 'bg-[#E5F4FC]/45 hover:bg-[#E5F4FC]/70'
                        : 'bg-white hover:bg-[#F8FAFC]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-semibold text-[#25435E] leading-snug">
                        {item.title}
                      </p>
                      {isUnread && (
                        <span
                          aria-label="Chưa đọc"
                          className="mt-1 w-2 h-2 rounded-full bg-[#0789B7] shrink-0"
                        />
                      )}
                    </div>
                    <p className="mt-1 text-xs text-[#546B7E] leading-relaxed">{item.body}</p>
                    {item.createdAt && (
                      <p className="mt-1.5 text-[11px] text-[#73899B]">
                        {formatNotificationTime(item.createdAt)}
                      </p>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
