import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { ToastProvider, useToast } from '../components/Toast';

const TriggerButton = () => {
  const { success } = useToast();
  return (
    <button type="button" onClick={() => success('Đã lưu thay đổi')}>
      Kích hoạt toast
    </button>
  );
};

describe('Toast (BUG-FE-06)', () => {
  it('hiển thị ở góc trên phải, không chặn click nội dung và nút đóng vẫn bấm được', () => {
    render(
      <ToastProvider>
        <TriggerButton />
      </ToastProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Kích hoạt toast' }));

    const toastCard = screen.getByRole('status');
    expect(toastCard).toHaveTextContent('Đã lưu thay đổi');
    expect(toastCard.className).toContain('pointer-events-none');
    expect(toastCard.className).not.toContain('pointer-events-auto');

    const container = toastCard.parentElement;
    expect(container?.className).toContain('top-20');
    expect(container?.className).toContain('right-4');
    expect(container?.className).not.toContain('bottom-4');

    const closeBtn = screen.getByRole('button', { name: 'Đóng' });
    expect(closeBtn.className).toContain('pointer-events-auto');
    fireEvent.click(closeBtn);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
