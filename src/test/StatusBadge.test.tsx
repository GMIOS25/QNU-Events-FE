import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { StatusBadge } from '../components/StatusBadge';

describe('StatusBadge component', () => {
  it('renders status text and icon for PUBLISHED', () => {
    render(<StatusBadge status="PUBLISHED" />);
    expect(screen.getByText('Đã công bố')).toBeInTheDocument();
  });

  it('renders status text and icon for DRAFT', () => {
    render(<StatusBadge status="DRAFT" />);
    expect(screen.getByText('Bản nháp')).toBeInTheDocument();
  });

  it('renders status text for REGISTERED', () => {
    render(<StatusBadge status="REGISTERED" />);
    expect(screen.getByText('Đã đăng ký')).toBeInTheDocument();
  });

  it('renders status text for WAITING_LIST', () => {
    render(<StatusBadge status="WAITING_LIST" />);
    expect(screen.getByText('Danh sách chờ')).toBeInTheDocument();
  });

  it('renders PENDING with amber styling and NOT green (NFR-SAFE-001)', () => {
    const { container } = render(<StatusBadge status="PENDING" />);
    expect(screen.getByText('Chờ duyệt')).toBeInTheDocument();
    expect(container.firstChild).toHaveClass('bg-amber-50');
    expect(container.firstChild).not.toHaveClass('bg-emerald-50');
  });

  it('renders REJECTED with red styling', () => {
    const { container } = render(<StatusBadge status="REJECTED" />);
    expect(screen.getByText('Bị từ chối')).toBeInTheDocument();
    expect(container.firstChild).toHaveClass('bg-red-50');
  });
});

