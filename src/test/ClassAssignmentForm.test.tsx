import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ClassAssignmentForm } from '../features/admin/ClassAssignmentForm';
import { ToastProvider } from '../components/Toast';
import { ApiErrorException } from '../api/client';
import * as adminApi from '../api/admin';
import type { AdminUser, AdminUserPage } from '../features/admin/types';
import type { OrgClass } from '../features/events/types';

vi.mock('../api/admin', () => ({
  assignClass: vi.fn(),
  fetchAdminUsers: vi.fn(),
  fetchClassAssignments: vi.fn(),
  revokeClassAssignment: vi.fn(),
}));

const classes: OrgClass[] = [
  { id: 'cls-1', code: 'K49CNTT1', name: 'Công nghệ thông tin K49 A', facultyName: 'Công nghệ thông tin' },
  { id: 'cls-2', code: 'K49CNTT2', name: 'Công nghệ thông tin K49 B', facultyName: 'Công nghệ thông tin' },
];

const CVHT01_ID = '0b2d1a15-ae2c-4046-81e4-fd24ad0eb2c9';

const cvhtUser: AdminUser = {
  id: CVHT01_ID,
  loginId: 'cvht01',
  fullName: 'Nguyễn Cố Vấn 01',
  studentCode: null,
  email: 'cvht01@qnu.edu.vn',
  classId: null,
  className: null,
  roles: ['CVHT'],
  status: 'ACTIVE',
  unitId: null,
  unitName: null,
  updatedAt: '2026-12-01T00:00:00Z',
  lastChange: null,
};

const bcsCandidateUser: AdminUser = {
  id: 'ac4b5dbe-c2e4-4a2f-8ba7-263cc23e3386',
  loginId: 'sv001',
  fullName: 'Trần Sinh Viên 01',
  studentCode: '4901040001',
  email: 'sv001@qnu.edu.vn',
  classId: 'cls-1',
  className: 'K49CNTT1',
  roles: ['STUDENT', 'CLASS_REPRESENTATIVE'],
  status: 'ACTIVE',
  unitId: null,
  unitName: null,
  updatedAt: '2026-12-01T00:00:00Z',
  lastChange: null,
};

function makeUserPage(content: AdminUser[]): AdminUserPage {
  return {
    content,
    totalElements: content.length,
    totalPages: content.length > 0 ? 1 : 0,
    size: 10,
    number: 0,
  };
}

function renderForm(props: { type?: 'BCS' | 'ADVISOR'; classes?: OrgClass[] } = {}) {
  const onAssigned = vi.fn();
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <ClassAssignmentForm type="BCS" classes={classes} onAssigned={onAssigned} {...props} />
      </ToastProvider>
    </QueryClientProvider>
  );
  return { onAssigned };
}

function userSearchInput() {
  return screen.getByRole('searchbox', { name: /Người dùng/i });
}

function classSelect() {
  return screen.getByRole('combobox', { name: 'Lớp' });
}

async function searchAndSelectUser(keyword: string, user: AdminUser) {
  fireEvent.change(userSearchInput(), { target: { value: keyword } });
  const option = await screen.findByRole('option', {
    name: new RegExp(`${user.fullName}.*${user.loginId}`, 'i'),
  });
  fireEvent.click(option);
}

async function pickUserAndSubmit(user: AdminUser, classId: string) {
  await searchAndSelectUser(user.loginId, user);
  fireEvent.change(classSelect(), { target: { value: classId } });
  fireEvent.click(screen.getByRole('button', { name: 'Gán' }));
}

describe('ClassAssignmentForm component [QE-226]', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(adminApi.fetchAdminUsers).mockResolvedValue(makeUserPage([cvhtUser, bcsCandidateUser]));
  });

  it('names the form after the assignment type and lists the classes to choose', async () => {
    renderForm({ type: 'ADVISOR' });

    expect(await screen.findByRole('heading', { name: 'Gán Cố vấn học tập' })).toBeInTheDocument();
    expect(userSearchInput()).toBeInTheDocument();
    expect(classSelect()).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'K49CNTT1 (Công nghệ thông tin K49 A)' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'K49CNTT2 (Công nghệ thông tin K49 B)' })).toBeInTheDocument();
  });

  it('debounces user search via GET /api/v1/admin/users?q=, shows fullName/loginId/roles, and allows selecting and clearing', async () => {
    renderForm();

    fireEvent.change(userSearchInput(), { target: { value: 's' } });
    fireEvent.change(userSearchInput(), { target: { value: 'sv' } });
    fireEvent.change(userSearchInput(), { target: { value: 'sv001' } });

    expect(adminApi.fetchAdminUsers).not.toHaveBeenCalled();

    const listbox = await screen.findByRole('listbox', { name: /Kết quả tìm kiếm người dùng/i });
    expect(adminApi.fetchAdminUsers).toHaveBeenCalledTimes(1);
    expect(adminApi.fetchAdminUsers).toHaveBeenCalledWith({
      q: 'sv001',
      page: 0,
      size: 10,
    });

    const option = within(listbox).getByRole('option', { name: /Trần Sinh Viên 01/i });
    expect(option).toHaveTextContent('sv001');
    expect(option).toHaveTextContent('Sinh viên');
    expect(option).toHaveTextContent('Ban cán sự');

    fireEvent.click(option);

    const selectedCard = screen.getByTestId('selected-user-card');
    expect(selectedCard).toHaveTextContent('Trần Sinh Viên 01');
    expect(selectedCard).toHaveTextContent('sv001');
    expect(selectedCard).toHaveTextContent('Ban cán sự');

    fireEvent.click(within(selectedCard).getByRole('button', { name: /Đổi người dùng/i }));
    expect(screen.queryByTestId('selected-user-card')).not.toBeInTheDocument();
    expect(userSearchInput()).toHaveValue('');
  });

  it('blocks submitting when no user is selected or class is missing without calling the API', async () => {
    const { onAssigned } = renderForm();

    fireEvent.click(screen.getByRole('button', { name: 'Gán' }));

    expect(await screen.findByText(/Vui lòng tìm và chọn người dùng/i)).toBeInTheDocument();
    expect(screen.getByText(/Vui lòng chọn lớp/i)).toBeInTheDocument();
    expect(adminApi.assignClass).not.toHaveBeenCalled();
    expect(onAssigned).not.toHaveBeenCalled();
  });

  it('assigns the selected user id to the chosen class and resets the selected user', async () => {
    const { onAssigned } = renderForm();
    vi.mocked(adminApi.assignClass).mockResolvedValue({
      id: 'asg-1',
      userId: CVHT01_ID,
      classId: 'cls-2',
      assignedAt: '2026-12-05T09:00:00Z',
    });

    await pickUserAndSubmit(cvhtUser, 'cls-2');

    await waitFor(() =>
      expect(adminApi.assignClass).toHaveBeenCalledWith('BCS', { userId: CVHT01_ID, classId: 'cls-2' })
    );
    await waitFor(() => expect(onAssigned).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Đã gán phân công Ban cán sự lớp.')).toBeInTheDocument();
    expect(screen.queryByTestId('selected-user-card')).not.toBeInTheDocument();
    expect(userSearchInput()).toHaveValue('');
    expect(classSelect()).toHaveValue('cls-2');
  });

  it('explains a rejected duplicate assignment instead of showing the raw server message', async () => {
    vi.mocked(adminApi.assignClass).mockRejectedValue(
      new ApiErrorException(409, { code: 'VERSION_CONFLICT', message: 'Xung đột dữ liệu.' })
    );
    renderForm();

    await pickUserAndSubmit(cvhtUser, 'cls-1');

    const banner = await screen.findByRole('alert');
    expect(banner).toHaveTextContent('Người dùng này đã có phân công còn hiệu lực với lớp này.');
    expect(banner).not.toHaveTextContent('Xung đột dữ liệu.');
  });

  it('shows the server reason when the user does not exist', async () => {
    vi.mocked(adminApi.assignClass).mockRejectedValue(
      new ApiErrorException(404, { code: 'NOT_FOUND', message: 'Không tìm thấy người dùng.' })
    );
    renderForm();

    await pickUserAndSubmit(cvhtUser, 'cls-1');

    expect(await screen.findByRole('alert')).toHaveTextContent('Không tìm thấy người dùng.');
  });

  it('appends the field reasons of a validation error to the banner', async () => {
    vi.mocked(adminApi.assignClass).mockRejectedValue(
      new ApiErrorException(400, {
        code: 'VALIDATION_FAILED',
        message: 'Dữ liệu gửi lên không hợp lệ.',
        details: { fields: { classId: 'Lớp không hợp lệ.' } },
      })
    );
    renderForm();

    await pickUserAndSubmit(cvhtUser, 'cls-1');

    const banner = await screen.findByRole('alert');
    expect(banner).toHaveTextContent('Dữ liệu gửi lên không hợp lệ. (Lớp không hợp lệ.)');
  });

  it('disables the submit button while the request is pending', async () => {
    let resolveAssign: (value: { id: string; userId: string; classId: string; assignedAt: string }) => void = () => {};
    vi.mocked(adminApi.assignClass).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveAssign = resolve;
        })
    );
    renderForm();

    await pickUserAndSubmit(cvhtUser, 'cls-1');

    await waitFor(() => expect(screen.getByRole('button', { name: 'Gán' })).toBeDisabled());
    resolveAssign({ id: 'asg-1', userId: CVHT01_ID, classId: 'cls-1', assignedAt: '2026-12-05T09:00:00Z' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Gán' })).toBeEnabled());
  });
});
