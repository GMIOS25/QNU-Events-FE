import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ClassAssignmentForm } from '../features/admin/ClassAssignmentForm';
import { ToastProvider } from '../components/Toast';
import { ApiErrorException } from '../api/client';
import * as adminApi from '../api/admin';
import type { OrgClass } from '../features/events/types';

vi.mock('../api/admin', () => ({
  assignClass: vi.fn(),
  fetchClassAssignments: vi.fn(),
  revokeClassAssignment: vi.fn(),
}));

const classes: OrgClass[] = [
  { id: 'cls-1', code: 'K49CNTT1', name: 'Công nghệ thông tin K49 A', facultyName: 'Công nghệ thông tin' },
  { id: 'cls-2', code: 'K49CNTT2', name: 'Công nghệ thông tin K49 B', facultyName: 'Công nghệ thông tin' },
];

const CVHT01_ID = '0b2d1a15-ae2c-4046-81e4-fd24ad0eb2c9';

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

function userIdInput() {
  return screen.getByRole('textbox', { name: /Mã người dùng/i });
}

function classSelect() {
  return screen.getByRole('combobox', { name: 'Lớp' });
}

function fillAndSubmit(userId: string, classId: string) {
  fireEvent.change(userIdInput(), { target: { value: userId } });
  fireEvent.change(classSelect(), { target: { value: classId } });
  fireEvent.click(screen.getByRole('button', { name: 'Gán' }));
}

describe('ClassAssignmentForm component', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('names the form after the assignment type and lists the classes to choose', async () => {
    renderForm({ type: 'ADVISOR' });

    expect(await screen.findByRole('heading', { name: 'Gán Cố vấn học tập' })).toBeInTheDocument();
    expect(classSelect()).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'K49CNTT1 (Công nghệ thông tin K49 A)' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'K49CNTT2 (Công nghệ thông tin K49 B)' })).toBeInTheDocument();
  });

  it('blocks a malformed user id and a missing class without calling the API', async () => {
    const { onAssigned } = renderForm();

    fillAndSubmit('cvht01', '');

    expect(await screen.findByText(/Mã người dùng phải là một UUID/i)).toBeInTheDocument();
    expect(screen.getByText(/Vui lòng chọn lớp/i)).toBeInTheDocument();
    expect(adminApi.assignClass).not.toHaveBeenCalled();
    expect(onAssigned).not.toHaveBeenCalled();
  });

  it('assigns the trimmed user id to the chosen class and clears the user id field', async () => {
    const { onAssigned } = renderForm();
    vi.mocked(adminApi.assignClass).mockResolvedValue({
      id: 'asg-1',
      userId: CVHT01_ID,
      classId: 'cls-2',
      assignedAt: '2026-12-05T09:00:00Z',
    });

    fillAndSubmit(` ${CVHT01_ID} `, 'cls-2');

    await waitFor(() =>
      expect(adminApi.assignClass).toHaveBeenCalledWith('BCS', { userId: CVHT01_ID, classId: 'cls-2' })
    );
    await waitFor(() => expect(onAssigned).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Đã gán phân công Ban cán sự lớp.')).toBeInTheDocument();
    expect(userIdInput()).toHaveValue('');
    expect(classSelect()).toHaveValue('cls-2');
  });

  it('explains a rejected duplicate assignment instead of showing the raw server message', async () => {
    vi.mocked(adminApi.assignClass).mockRejectedValue(
      new ApiErrorException(409, { code: 'VERSION_CONFLICT', message: 'Xung đột dữ liệu.' })
    );
    renderForm();

    fillAndSubmit(CVHT01_ID, 'cls-1');

    const banner = await screen.findByRole('alert');
    expect(banner).toHaveTextContent('Người dùng này đã có phân công còn hiệu lực với lớp này.');
    expect(banner).not.toHaveTextContent('Xung đột dữ liệu.');
  });

  it('shows the server reason when the user does not exist', async () => {
    vi.mocked(adminApi.assignClass).mockRejectedValue(
      new ApiErrorException(404, { code: 'NOT_FOUND', message: 'Không tìm thấy người dùng.' })
    );
    renderForm();

    fillAndSubmit(CVHT01_ID, 'cls-1');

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

    fillAndSubmit(CVHT01_ID, 'cls-1');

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

    fillAndSubmit(CVHT01_ID, 'cls-1');

    await waitFor(() => expect(screen.getByRole('button', { name: 'Gán' })).toBeDisabled());
    resolveAssign({ id: 'asg-1', userId: CVHT01_ID, classId: 'cls-1', assignedAt: '2026-12-05T09:00:00Z' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Gán' })).toBeEnabled());
  });
});
