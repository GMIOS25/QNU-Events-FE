import { render, screen, fireEvent } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  eventDetailQueryKey,
  perspectiveStorageKey,
  useCalendarPerspective,
  usePerspective,
} from '../features/events/perspective';
import { PerspectiveSwitch } from '../features/events/PerspectiveSwitch';

const session = vi.hoisted(() => ({ userId: 'user-1', roles: ['EVENT_OWNER', 'STUDENT'] as string[] }));

vi.mock('../features/auth/AuthContext', () => ({
  useAuth: () => ({
    user: { id: session.userId, roles: session.roles },
    hasRole: (role: string) => session.roles.includes(role),
  }),
}));

function Probe({ name }: { name: string }) {
  const { available, perspective, as, isOwnerView, isStudentView, setPerspective } = usePerspective();
  return (
    <p data-testid={`probe-${name}`}>
      {name}: {available ? 'chọn được' : 'không chọn được'}, góc nhìn {perspective}, as {String(as)}, chủ{' '}
      {String(isOwnerView)}, sinh viên {String(isStudentView)}
      <button type="button" onClick={() => setPerspective('STUDENT')}>
        sang sinh viên
      </button>
      <button type="button" onClick={() => setPerspective('OWNER')}>
        sang chủ sự kiện
      </button>
    </p>
  );
}

const probe = (name: string) => screen.getByTestId(`probe-${name}`);

function CalendarProbe({ name }: { name: string }) {
  const { options, perspective, as, setPerspective } = useCalendarPerspective();
  return (
    <p data-testid={`calendar-${name}`}>
      {name}: [{options.join(',')}], góc nhìn {String(perspective)}, as {String(as)}
      <button type="button" onClick={() => setPerspective('CVHT')}>
        sang cố vấn
      </button>
      <button type="button" onClick={() => setPerspective('STUDENT')}>
        sang sinh viên lịch
      </button>
    </p>
  );
}

const calendar = (name: string) => screen.getByTestId(`calendar-${name}`);

describe('usePerspective [QE-102]', () => {
  beforeEach(() => {
    sessionStorage.clear();
    session.userId = 'user-1';
    session.roles = ['EVENT_OWNER', 'STUDENT'];
  });

  it('starts in the owner view for an account that has both roles', () => {
    render(<Probe name="A" />);

    expect(probe('A')).toHaveTextContent(
      'A: chọn được, góc nhìn OWNER, as OWNER, chủ true, sinh viên false'
    );
  });

  it('switches to the student view and remembers it for the tab', () => {
    render(<Probe name="A" />);

    fireEvent.click(screen.getByRole('button', { name: 'sang sinh viên' }));

    expect(probe('A')).toHaveTextContent(
      'A: chọn được, góc nhìn STUDENT, as STUDENT, chủ false, sinh viên true'
    );
    expect(sessionStorage.getItem(perspectiveStorageKey('user-1'))).toBe('STUDENT');
  });

  it('switches back to the owner view', () => {
    render(<Probe name="A" />);
    fireEvent.click(screen.getByRole('button', { name: 'sang sinh viên' }));

    fireEvent.click(screen.getByRole('button', { name: 'sang chủ sự kiện' }));

    expect(probe('A')).toHaveTextContent('góc nhìn OWNER, as OWNER');
    expect(sessionStorage.getItem(perspectiveStorageKey('user-1'))).toBe('OWNER');
  });

  it('shares the choice between every component on the page', () => {
    render(
      <>
        <Probe name="A" />
        <Probe name="B" />
      </>
    );

    fireEvent.click(screen.getAllByRole('button', { name: 'sang sinh viên' })[0]);

    expect(probe('A')).toHaveTextContent('góc nhìn STUDENT');
    expect(probe('B')).toHaveTextContent('góc nhìn STUDENT');
  });

  it('reads the choice again after the page is reopened in the same tab', () => {
    sessionStorage.setItem(perspectiveStorageKey('user-1'), 'STUDENT');

    render(<Probe name="A" />);

    expect(probe('A')).toHaveTextContent('góc nhìn STUDENT, as STUDENT');
  });

  it('keeps an account with a single role on that role without asking the server for a perspective', () => {
    // Lựa chọn còn sót lại từ lúc tài khoản còn hai vai trò không được dùng.
    sessionStorage.setItem(perspectiveStorageKey('user-1'), 'STUDENT');

    session.roles = ['EVENT_OWNER'];
    const owner = render(<Probe name="A" />);
    expect(probe('A')).toHaveTextContent(
      'A: không chọn được, góc nhìn OWNER, as undefined, chủ true, sinh viên false'
    );
    owner.unmount();

    session.roles = ['STUDENT'];
    render(<Probe name="B" />);
    expect(probe('B')).toHaveTextContent(
      'B: không chọn được, góc nhìn STUDENT, as undefined, chủ false, sinh viên true'
    );
  });

  it('gives an account with neither role no view at all', () => {
    session.roles = ['SYSTEM_ADMIN'];
    render(<Probe name="A" />);

    expect(probe('A')).toHaveTextContent('A: không chọn được,');
    expect(probe('A')).toHaveTextContent('as undefined, chủ false, sinh viên false');
  });

  it('ignores a stored value that is not a perspective', () => {
    sessionStorage.setItem(perspectiveStorageKey('user-1'), 'ADMIN');
    render(<Probe name="A" />);

    expect(probe('A')).toHaveTextContent('góc nhìn OWNER, as OWNER');
  });

  it('does not hand the choice to the next account that signs in in the same tab', () => {
    const first = render(<Probe name="A" />);
    fireEvent.click(screen.getByRole('button', { name: 'sang sinh viên' }));
    expect(probe('A')).toHaveTextContent('góc nhìn STUDENT');
    first.unmount();

    session.userId = 'user-2';
    const second = render(<Probe name="B" />);
    expect(probe('B')).toHaveTextContent('góc nhìn OWNER, as OWNER');
    second.unmount();

    session.userId = 'user-1';
    render(<Probe name="C" />);
    expect(probe('C')).toHaveTextContent('góc nhìn STUDENT, as STUDENT');
  });
});

describe('eventDetailQueryKey [QE-102]', () => {
  it('keeps the owner view in the cache entry that the edit form and the QR page read', () => {
    expect(eventDetailQueryKey('evt-1', 'OWNER')).toEqual(['event', 'evt-1']);
    expect(eventDetailQueryKey('evt-1')).toEqual(['event', 'evt-1']);
  });

  it('gives the student view a cache entry of its own', () => {
    expect(eventDetailQueryKey('evt-1', 'STUDENT')).toEqual(['event', 'evt-1', 'STUDENT']);
  });
});

describe('PerspectiveSwitch [QE-102]', () => {
  it('marks the view in use as pressed and reports the other one when chosen', () => {
    const onChange = vi.fn();
    render(<PerspectiveSwitch value="OWNER" onChange={onChange} />);
    const group = screen.getByRole('group', { name: 'Góc nhìn' });

    expect(group).toHaveTextContent('Chủ sự kiện');
    expect(group).toHaveTextContent('Sinh viên');
    expect(screen.getByRole('button', { name: 'Chủ sự kiện' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Sinh viên' })).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(screen.getByRole('button', { name: 'Sinh viên' }));

    expect(onChange).toHaveBeenCalledWith('STUDENT');
  });

  it('does not look switched on before the owner view is chosen', () => {
    render(<PerspectiveSwitch value="STUDENT" onChange={vi.fn()} />);

    expect(screen.getByRole('button', { name: 'Sinh viên' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Chủ sự kiện' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('[QE-105] shows only the perspectives it is given and reports the one chosen', () => {
    const onChange = vi.fn<(next: 'OWNER' | 'CVHT') => void>();
    render(
      <PerspectiveSwitch
        value="CVHT"
        onChange={onChange}
        options={[
          { value: 'OWNER', label: 'Chủ sự kiện' },
          { value: 'CVHT', label: 'Cố vấn học tập' },
        ]}
      />
    );
    const group = screen.getByRole('group', { name: 'Góc nhìn' });

    expect(group).toHaveTextContent('Chủ sự kiện');
    expect(group).toHaveTextContent('Cố vấn học tập');
    expect(screen.queryByRole('button', { name: 'Sinh viên' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cố vấn học tập' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Chủ sự kiện' })).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(screen.getByRole('button', { name: 'Chủ sự kiện' }));

    expect(onChange).toHaveBeenCalledWith('OWNER');
  });
});

describe('useCalendarPerspective [QE-105]', () => {
  beforeEach(() => {
    sessionStorage.clear();
    session.userId = 'user-1';
    session.roles = ['EVENT_OWNER', 'STUDENT'];
  });

  it('offers owner and student to an account with both roles and starts in the owner view', () => {
    render(<CalendarProbe name="A" />);

    expect(calendar('A')).toHaveTextContent('A: [OWNER,STUDENT], góc nhìn OWNER, as OWNER');
  });

  it('shares the choice with the events page in both directions', () => {
    render(
      <>
        <Probe name="A" />
        <CalendarProbe name="B" />
      </>
    );

    fireEvent.click(screen.getByRole('button', { name: 'sang sinh viên' }));
    expect(probe('A')).toHaveTextContent('góc nhìn STUDENT, as STUDENT');
    expect(calendar('B')).toHaveTextContent('góc nhìn STUDENT, as STUDENT');

    fireEvent.click(screen.getByRole('button', { name: 'sang chủ sự kiện' }));
    expect(probe('A')).toHaveTextContent('góc nhìn OWNER, as OWNER');
    expect(calendar('B')).toHaveTextContent('góc nhìn OWNER, as OWNER');
  });

  it('adds the advisor view for an event owner who also advises classes', () => {
    session.roles = ['EVENT_OWNER', 'CVHT'];
    render(
      <>
        <Probe name="A" />
        <CalendarProbe name="B" />
      </>
    );

    expect(calendar('B')).toHaveTextContent('B: [OWNER,CVHT], góc nhìn OWNER, as OWNER');

    fireEvent.click(screen.getByRole('button', { name: 'sang cố vấn' }));

    expect(calendar('B')).toHaveTextContent('góc nhìn CVHT, as CVHT');
    // Danh sách sự kiện không có góc nhìn cố vấn nên trang đó giữ góc nhìn chủ sự kiện.
    expect(probe('A')).toHaveTextContent('góc nhìn OWNER, as undefined');
  });

  it('follows the advisor view for an advisor who is also a student, as the server does without as', () => {
    session.roles = ['CVHT', 'STUDENT'];
    render(
      <>
        <Probe name="A" />
        <CalendarProbe name="B" />
      </>
    );

    expect(calendar('B')).toHaveTextContent('B: [CVHT,STUDENT], góc nhìn CVHT, as CVHT');
    expect(probe('A')).toHaveTextContent('góc nhìn STUDENT, as undefined');

    fireEvent.click(screen.getByRole('button', { name: 'sang sinh viên lịch' }));

    expect(calendar('B')).toHaveTextContent('góc nhìn STUDENT, as STUDENT');
  });

  it('lists all three views for an account with three roles and still switches together with the events page', () => {
    session.roles = ['EVENT_OWNER', 'CVHT', 'STUDENT'];
    render(
      <>
        <Probe name="A" />
        <CalendarProbe name="B" />
      </>
    );

    expect(calendar('B')).toHaveTextContent('B: [OWNER,CVHT,STUDENT], góc nhìn OWNER');

    fireEvent.click(screen.getByRole('button', { name: 'sang cố vấn' }));
    expect(probe('A')).toHaveTextContent('góc nhìn OWNER, as OWNER');

    fireEvent.click(screen.getByRole('button', { name: 'sang sinh viên lịch' }));
    expect(calendar('B')).toHaveTextContent('góc nhìn STUDENT, as STUDENT');
    expect(probe('A')).toHaveTextContent('góc nhìn STUDENT, as STUDENT');
  });

  it('sends no perspective for an account with a single calendar role and ignores a stale choice', () => {
    sessionStorage.setItem(perspectiveStorageKey('user-1'), 'STUDENT');

    session.roles = ['CVHT'];
    const advisor = render(<CalendarProbe name="A" />);
    expect(calendar('A')).toHaveTextContent('A: [CVHT], góc nhìn CVHT, as undefined');
    advisor.unmount();

    session.roles = ['EVENT_OWNER'];
    const owner = render(<CalendarProbe name="B" />);
    expect(calendar('B')).toHaveTextContent('B: [OWNER], góc nhìn OWNER, as undefined');
    owner.unmount();

    session.roles = ['STUDENT'];
    render(<CalendarProbe name="C" />);
    expect(calendar('C')).toHaveTextContent('C: [STUDENT], góc nhìn STUDENT, as undefined');
  });

  it('gives an account with none of the three roles no view and no perspective', () => {
    session.roles = ['CLASS_REPRESENTATIVE'];
    render(<CalendarProbe name="A" />);

    expect(calendar('A')).toHaveTextContent('A: [], góc nhìn null, as undefined');
  });

  it('falls back to the first role the server would pick when the stored view is no longer available', () => {
    sessionStorage.setItem(perspectiveStorageKey('user-1'), 'CVHT');
    session.roles = ['EVENT_OWNER', 'STUDENT'];
    render(<CalendarProbe name="A" />);

    expect(calendar('A')).toHaveTextContent('góc nhìn OWNER, as OWNER');
  });

  it('keeps the choice per account in the same tab', () => {
    const first = render(<CalendarProbe name="A" />);
    fireEvent.click(screen.getByRole('button', { name: 'sang sinh viên lịch' }));
    expect(calendar('A')).toHaveTextContent('góc nhìn STUDENT');
    first.unmount();

    session.userId = 'user-2';
    const second = render(<CalendarProbe name="B" />);
    expect(calendar('B')).toHaveTextContent('góc nhìn OWNER, as OWNER');
    second.unmount();

    session.userId = 'user-1';
    render(<CalendarProbe name="C" />);
    expect(calendar('C')).toHaveTextContent('góc nhìn STUDENT, as STUDENT');
  });
});
