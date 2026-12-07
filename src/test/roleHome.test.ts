import { describe, it, expect } from 'vitest';
import { defaultHomeRoute } from '../features/auth/roleHome';

describe('defaultHomeRoute [P1-2]', () => {
  it('routes roles to their permitted landing page without hitting 403/404', () => {
    expect(defaultHomeRoute(['STUDENT'])).toBe('/events');
    expect(defaultHomeRoute(['EVENT_OWNER'])).toBe('/events');
    expect(defaultHomeRoute(['STUDENT', 'CLASS_REPRESENTATIVE'])).toBe('/events');
    expect(defaultHomeRoute(['CVHT', 'EVENT_OWNER'])).toBe('/events');
    expect(defaultHomeRoute(['SYSTEM_ADMIN'])).toBe('/admin/assignments');
    expect(defaultHomeRoute(['CVHT'])).toBe('/advisor/appeals');
    expect(defaultHomeRoute(['CLASS_REPRESENTATIVE'])).toBe('/review');
    expect(defaultHomeRoute([])).toBe('/events');
    expect(defaultHomeRoute(null)).toBe('/events');
  });
});
