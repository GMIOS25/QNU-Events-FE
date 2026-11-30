import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { Field } from '../components/Field';

describe('Field component accessibility & ID stability', () => {
  it('keeps the exact same id and label htmlFor across re-renders when no id/name is supplied', () => {
    const { rerender } = render(
      <Field label="Tiêu đề sự kiện" value="Lần 1" onChange={() => {}} />
    );

    const inputBefore = screen.getByLabelText('Tiêu đề sự kiện') as HTMLInputElement;
    const labelBefore = screen.getByText('Tiêu đề sự kiện').closest('label');
    expect(labelBefore).not.toBeNull();
    const initialId = inputBefore.id;
    expect(initialId).not.toBe('');
    expect(labelBefore?.getAttribute('for')).toBe(initialId);

    rerender(
      <Field
        label="Tiêu đề sự kiện"
        value="Lần 2"
        error="Vui lòng nhập tiêu đề hợp lệ"
        onChange={() => {}}
      />
    );

    const inputAfter = screen.getByLabelText('Tiêu đề sự kiện') as HTMLInputElement;
    const labelAfter = screen.getByText('Tiêu đề sự kiện').closest('label');
    expect(inputAfter.id).toBe(initialId);
    expect(labelAfter?.getAttribute('for')).toBe(initialId);
  });
});
