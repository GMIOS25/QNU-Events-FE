export const TIMEZONE = 'Asia/Ho_Chi_Minh';

export function formatDateTime(isoString: string | Date | undefined | null): string {
  if (!isoString) return '—';
  const date = typeof isoString === 'string' ? new Date(isoString) : isoString;
  if (isNaN(date.getTime())) return '—';

  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: TIMEZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}

export function formatDate(isoString: string | Date | undefined | null): string {
  if (!isoString) return '—';
  const date = typeof isoString === 'string' ? new Date(isoString) : isoString;
  if (isNaN(date.getTime())) return '—';

  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: TIMEZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
}

export function formatTime(isoString: string | Date | undefined | null): string {
  if (!isoString) return '—';
  const date = typeof isoString === 'string' ? new Date(isoString) : isoString;
  if (isNaN(date.getTime())) return '—';

  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

/**
 * Chuyển đổi ISO-8601 UTC sang chuỗi YYYY-MM-DDTHH:mm theo giờ địa phương
 * dùng cho <input type="datetime-local"> (tránh lệch múi giờ +07:00 khi sửa sự kiện).
 */
export function toLocalDateTimeInput(isoString: string | undefined | null): string {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function isPastTimestamp(isoString?: string | null): boolean {
  if (!isoString) return false;
  const ms = Date.parse(isoString);
  if (Number.isNaN(ms)) return false;
  return Date.now() > ms;
}

export interface Countdown {
  expired: boolean;
  /** Mili-giây còn lại (>= 0). */
  remainingMs: number;
  /** Ví dụ: "2 ngày 03:12:05" hoặc "03:12:05"; "Đã hết hạn" khi quá hạn. */
  label: string;
}

/**
 * Đếm ngược tới hạn chót do SERVER tính (deadlineAt / escalateDeadlineAt). FE chỉ hiển thị,
 * không tự tính lại hạn (R9).
 */
export function getCountdown(deadline: string | Date | undefined | null, nowMs: number): Countdown {
  const target = deadline ? (typeof deadline === 'string' ? new Date(deadline) : deadline) : null;
  if (!target || isNaN(target.getTime())) {
    return { expired: true, remainingMs: 0, label: '—' };
  }
  const remainingMs = target.getTime() - nowMs;
  if (remainingMs <= 0) {
    return { expired: true, remainingMs: 0, label: 'Đã hết hạn' };
  }
  const totalSeconds = Math.floor(remainingMs / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (n: number) => n.toString().padStart(2, '0');
  const clock = `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  return { expired: false, remainingMs, label: days > 0 ? `${days} ngày ${clock}` : clock };
}

/** Thời gian đã trôi qua kể từ một mốc, dạng ngắn: "2 ngày 3 giờ", "5 giờ 10 phút", "8 phút". */
export function formatElapsed(since: string | Date | undefined | null, nowMs: number): string {
  const from = since ? (typeof since === 'string' ? new Date(since) : since) : null;
  if (!from || isNaN(from.getTime())) return '—';
  const totalMinutes = Math.max(0, Math.floor((nowMs - from.getTime()) / 60000));
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `${days} ngày ${hours} giờ`;
  if (hours > 0) return `${hours} giờ ${minutes} phút`;
  return `${minutes} phút`;
}

/**
 * Giá trị <input type="datetime-local"> hiểu theo GIỜ VIỆT NAM (GMT+7, không phụ thuộc múi giờ trình duyệt)
 * → ISO-8601 UTC. Chuỗi rỗng/không hợp lệ trả null.
 */
export function vnLocalInputToUtcIso(value: string | undefined | null): string | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value.trim());
  if (!match) return null;
  const [, y, mo, d, h, mi, s] = match;
  const date = new Date(`${y}-${mo}-${d}T${h}:${mi}:${s ?? '00'}+07:00`);
  return isNaN(date.getTime()) ? null : date.toISOString();
}
