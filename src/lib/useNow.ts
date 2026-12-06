import { useEffect, useState } from 'react';

/** Thời điểm hiện tại (ms), cập nhật định kỳ để hiển thị đồng hồ đếm ngược. */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}
