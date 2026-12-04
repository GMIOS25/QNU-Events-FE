import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { UnauthorizedPage } from '../features/auth/UnauthorizedPage';

const mockUseAuth = vi.fn();

vi.mock('../features/auth/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

describe('UnauthorizedPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders 403 unauthorized message and link back to events for authenticated users', () => {
    mockUseAuth.mockReturnValue({
      user: {
        id: 'u1',
        loginId: 'sv001',
        fullName: 'Sinh viên 1',
        roles: ['STUDENT'],
      },
      logout: vi.fn(),
    });

    render(
      <MemoryRouter>
        <UnauthorizedPage />
      </MemoryRouter>
    );

    expect(screen.getByText('403')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /không có quyền truy cập/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /quay về trang chủ/i })).toHaveAttribute('href', '/events');
  });

  it('offers CVHT label when signed in as CVHT', () => {
    mockUseAuth.mockReturnValue({
      user: {
        id: 'u2',
        loginId: 'cvht01',
        fullName: 'Cố vấn 1',
        roles: ['CVHT'],
      },
      logout: vi.fn(),
    });

    render(
      <MemoryRouter>
        <UnauthorizedPage />
      </MemoryRouter>
    );

    expect(screen.getByText(/CVHT/i)).toBeInTheDocument();
  });
});
