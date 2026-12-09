import { render, screen, fireEvent, within } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { PoolEditor } from '../features/events/PoolEditor';
import { createPoolDraft, poolDraftsFromEvent } from '../features/events/poolUtils';
import type { PoolDraft, PoolErrors } from '../features/events/poolUtils';
import type { EventPool } from '../features/events/types';
import { toLocalDateTimeInput } from '../lib/time';

const audienceClasses = [{ code: 'K49CNTT1', name: 'Công nghệ thông tin K49 A' }];

function lastChange(onChange: ReturnType<typeof vi.fn<(pools: PoolDraft[]) => void>>): PoolDraft[] {
  const calls = onChange.mock.calls;
  return calls[calls.length - 1][0];
}

function renderEditor(pools: PoolDraft[], errors: PoolErrors = {}, structureLocked = false) {
  const onChange = vi.fn<(pools: PoolDraft[]) => void>();
  render(
    <PoolEditor
      pools={pools}
      onChange={onChange}
      quotaTotal={50}
      audienceClasses={audienceClasses}
      errors={errors}
      structureLocked={structureLocked}
    />
  );
  return { onChange };
}

describe('PoolEditor [QE-12]', () => {
  it('offers to add a pool when the event has none', () => {
    renderEditor([]);

    expect(screen.getByRole('heading', { name: 'Pool giữ chỗ' })).toBeInTheDocument();
    expect(screen.getByText('Chưa có pool giữ chỗ.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Thêm pool' })).toBeInTheDocument();
    expect(screen.queryByText(/Tổng sức chứa/)).not.toBeInTheDocument();
  });

  it('adds an empty class pool after the existing ones', () => {
    const { onChange } = renderEditor([{ ...createPoolDraft(1), capacity: '30' }]);

    fireEvent.click(screen.getByRole('button', { name: 'Thêm pool' }));

    const pools = lastChange(onChange);
    expect(pools).toHaveLength(2);
    expect(pools[0]).toMatchObject({ capacity: '30' });
    expect(pools[1]).toMatchObject({
      scopeType: 'LOP',
      scopeRef: '',
      capacity: '',
      priority: '2',
      allowOverflow: false,
      isMandatory: false,
      reservedUntil: '',
    });
    expect(pools[1].key).not.toBe(pools[0].key);
  });

  it('removes the pool whose delete button is clicked', () => {
    const first = { ...createPoolDraft(1), capacity: '10' };
    const second = { ...createPoolDraft(2), capacity: '20' };
    const { onChange } = renderEditor([first, second]);

    fireEvent.click(screen.getByRole('button', { name: 'Xóa pool 1' }));

    expect(lastChange(onChange)).toEqual([second]);
  });

  it('offers only the audience classes to a class pool and stores the class code', () => {
    const { onChange } = renderEditor([createPoolDraft(1)]);
    const group = screen.getByRole('group', { name: 'Pool 1' });
    const classSelect = within(group).getByRole('combobox', { name: 'Lớp' });

    expect(within(classSelect).getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Chọn lớp…',
      'K49CNTT1 (Công nghệ thông tin K49 A)',
    ]);

    fireEvent.change(classSelect, { target: { value: 'K49CNTT1' } });

    expect(lastChange(onChange)[0].scopeRef).toBe('K49CNTT1');
  });

  it('asks for a free-text name for faculty, block and club pools', () => {
    renderEditor([
      { ...createPoolDraft(1), scopeType: 'KHOA', scopeRef: 'CNTT' },
      { ...createPoolDraft(2), scopeType: 'KHOI', scopeRef: 'Khối CNTT' },
      { ...createPoolDraft(3), scopeType: 'CLB', scopeRef: 'Tin học' },
    ]);

    expect(screen.getByRole('textbox', { name: 'Tên khoa' })).toHaveValue('CNTT');
    expect(screen.getByRole('textbox', { name: 'Tên khối' })).toHaveValue('Khối CNTT');
    expect(screen.getByRole('textbox', { name: 'Tên câu lạc bộ' })).toHaveValue('Tin học');
    expect(screen.queryByRole('combobox', { name: 'Lớp' })).not.toBeInTheDocument();
  });

  it('clears the scope name when the scope type changes', () => {
    const { onChange } = renderEditor([{ ...createPoolDraft(1), scopeType: 'KHOA', scopeRef: 'CNTT' }]);
    const group = screen.getByRole('group', { name: 'Pool 1' });

    fireEvent.change(within(group).getByRole('combobox', { name: 'Phạm vi' }), { target: { value: 'LOP' } });

    expect(lastChange(onChange)[0]).toMatchObject({ scopeType: 'LOP', scopeRef: '' });
  });

  it('needs no scope name for a whole-university pool', () => {
    renderEditor([{ ...createPoolDraft(1), scopeType: 'ALL' }]);

    expect(screen.getByText('Toàn trường, không cần chọn phạm vi.')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Lớp' })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: /Tên/ })).not.toBeInTheDocument();
  });

  it('updates capacity, priority and reserved time from the inputs', () => {
    const { onChange } = renderEditor([createPoolDraft(1)]);
    const group = screen.getByRole('group', { name: 'Pool 1' });

    fireEvent.change(within(group).getByRole('spinbutton', { name: 'Sức chứa' }), {
      target: { value: '30' },
    });
    expect(lastChange(onChange)[0].capacity).toBe('30');

    fireEvent.change(within(group).getByRole('spinbutton', { name: 'Thứ tự ưu tiên' }), {
      target: { value: '4' },
    });
    expect(lastChange(onChange)[0].priority).toBe('4');

    fireEvent.change(within(group).getByLabelText('Hạn giữ chỗ (tùy chọn)'), {
      target: { value: '2026-12-10T18:00' },
    });
    expect(lastChange(onChange)[0].reservedUntil).toBe('2026-12-10T18:00');
  });

  it('does not allow a pool to be both mandatory and allowed to borrow seats', () => {
    const { onChange } = renderEditor([{ ...createPoolDraft(1), allowOverflow: true }]);
    const group = screen.getByRole('group', { name: 'Pool 1' });

    expect(within(group).getByRole('checkbox', { name: 'Cho phép mượn chỗ' })).toBeChecked();
    expect(within(group).getByRole('checkbox', { name: 'Pool bắt buộc' })).toBeDisabled();

    fireEvent.click(within(group).getByRole('checkbox', { name: 'Cho phép mượn chỗ' }));

    expect(lastChange(onChange)[0].allowOverflow).toBe(false);
  });

  it('shows the total capacity against the quota', () => {
    renderEditor([
      { ...createPoolDraft(1), capacity: '30' },
      { ...createPoolDraft(2), scopeType: 'ALL', capacity: '20' },
    ]);

    expect(screen.getByText('Tổng sức chứa: 50 / 50 suất')).toBeInTheDocument();
  });

  it('flags the total while it exceeds the quota', () => {
    renderEditor([
      { ...createPoolDraft(1), capacity: '30' },
      { ...createPoolDraft(2), scopeType: 'ALL', capacity: '21' },
    ]);

    expect(screen.getByText('Tổng sức chứa: 51 / 50 suất (vượt chỉ tiêu)')).toBeInTheDocument();
  });

  it('shows the error of a pool under that pool', () => {
    renderEditor([createPoolDraft(1), createPoolDraft(2)], {
      1: { capacity: 'Sức chứa pool tối thiểu là 1.', scopeRef: 'Phạm vi pool là bắt buộc.' },
    });

    const second = screen.getByRole('group', { name: 'Pool 2' });
    expect(within(second).getByText('Sức chứa pool tối thiểu là 1.')).toBeInTheDocument();
    expect(within(second).getByRole('spinbutton', { name: 'Sức chứa' })).toHaveAttribute(
      'aria-invalid',
      'true'
    );
    expect(within(second).getByText('Phạm vi pool là bắt buộc.')).toBeInTheDocument();
    expect(
      within(screen.getByRole('group', { name: 'Pool 1' })).queryByText('Sức chứa pool tối thiểu là 1.')
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('moves focus to the section heading after a pool is deleted', () => {
    renderEditor([{ ...createPoolDraft(1), capacity: '10' }, { ...createPoolDraft(2), capacity: '20' }]);

    fireEvent.click(screen.getByRole('button', { name: 'Xóa pool 1' }));

    expect(screen.getByRole('heading', { name: 'Pool giữ chỗ' })).toHaveFocus();
  });

  it('announces the total capacity and explains a locked checkbox', () => {
    renderEditor([{ ...createPoolDraft(1), capacity: '30', allowOverflow: true }]);

    expect(screen.getByText('Tổng sức chứa: 30 / 50 suất')).toHaveAttribute('aria-live', 'polite');

    const lockedCheckbox = screen.getByRole('checkbox', { name: 'Pool bắt buộc' });
    expect(lockedCheckbox).toBeDisabled();
    expect(lockedCheckbox).toHaveAccessibleDescription(
      'Không thể chọn cùng "Cho phép mượn chỗ".'
    );
    expect(screen.getByRole('checkbox', { name: 'Cho phép mượn chỗ' })).not.toHaveAttribute(
      'aria-describedby'
    );
  });

  it('shows a scope error of a whole-university pool', () => {
    renderEditor([{ ...createPoolDraft(1), scopeType: 'ALL' }], {
      0: { scopeRef: 'Trùng phạm vi với một pool khác trong cùng sự kiện.' },
    });

    const group = screen.getByRole('group', { name: 'Pool 1' });
    expect(within(group).getByText('Toàn trường, không cần chọn phạm vi.')).toBeInTheDocument();
    expect(
      within(group).getByText('Trùng phạm vi với một pool khác trong cùng sự kiện.')
    ).toBeInTheDocument();
  });
});

describe('PoolEditor while the event already has registrations [QE-102]', () => {
  const storedPools: EventPool[] = [
    {
      id: 'pool-1',
      scopeType: 'LOP',
      scopeRef: 'K49CNTT1',
      capacity: 30,
      used: 12,
      priority: 1,
      allowOverflow: false,
      isMandatory: true,
      reservedUntil: '2026-12-14T16:00:00.000Z',
    },
    { id: 'pool-2', scopeType: 'KHOA', scopeRef: 'CNTT', capacity: 20, used: 20, priority: 2, allowOverflow: true, isMandatory: false },
  ];
  const drafts = poolDraftsFromEvent(storedPools);

  it('keeps the capacity editable but locks the scope, priority, reservation and flags', () => {
    renderEditor(drafts, {}, true);
    const first = within(screen.getByRole('group', { name: 'Pool 1' }));
    const second = within(screen.getByRole('group', { name: 'Pool 2' }));

    expect(first.getByRole('combobox', { name: 'Phạm vi' })).toBeDisabled();
    expect(first.getByRole('combobox', { name: 'Lớp' })).toBeDisabled();
    expect(first.getByRole('spinbutton', { name: 'Thứ tự ưu tiên' })).toBeDisabled();
    expect(first.getByLabelText('Hạn giữ chỗ (tùy chọn)')).toBeDisabled();
    expect(first.getByRole('checkbox', { name: 'Pool bắt buộc' })).toBeDisabled();
    expect(first.getByRole('checkbox', { name: 'Cho phép mượn chỗ' })).toBeDisabled();
    expect(second.getByRole('textbox', { name: 'Tên khoa' })).toBeDisabled();

    expect(first.getByRole('spinbutton', { name: 'Sức chứa' })).toBeEnabled();
    expect(second.getByRole('spinbutton', { name: 'Sức chứa' })).toBeEnabled();
  });

  it('still fills the inputs with the stored pool so the owner sees what is locked', () => {
    renderEditor(drafts, {}, true);
    const first = within(screen.getByRole('group', { name: 'Pool 1' }));

    expect(first.getByRole('combobox', { name: 'Lớp' })).toHaveValue('K49CNTT1');
    expect(first.getByRole('spinbutton', { name: 'Thứ tự ưu tiên' })).toHaveValue(1);
    expect(first.getByLabelText('Hạn giữ chỗ (tùy chọn)')).toHaveValue(
      toLocalDateTimeInput('2026-12-14T16:00:00.000Z')
    );
    expect(first.getByRole('checkbox', { name: 'Pool bắt buộc' })).toBeChecked();
  });

  it('offers no way to add or remove a pool', () => {
    renderEditor(drafts, {}, true);

    expect(screen.queryByRole('button', { name: 'Thêm pool' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Xóa pool/ })).not.toBeInTheDocument();
  });

  it('offers no way to add a first pool while the locked event has none', () => {
    renderEditor([], {}, true);

    expect(screen.getByText('Chưa có pool giữ chỗ.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Thêm pool' })).not.toBeInTheDocument();
  });

  it('still updates a capacity from its input', () => {
    const { onChange } = renderEditor(drafts, {}, true);

    fireEvent.change(within(screen.getByRole('group', { name: 'Pool 1' })).getByRole('spinbutton', { name: 'Sức chứa' }), {
      target: { value: '45' },
    });

    expect(lastChange(onChange)[0]).toMatchObject({ key: 'pool-1', capacity: '45' });
  });

  it('says that only the capacity may change', () => {
    renderEditor(drafts, {}, true);

    expect(screen.getByText(/chỉ đổi được sức chứa từng pool/)).toBeInTheDocument();
  });
});
