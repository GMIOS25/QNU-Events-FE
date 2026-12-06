import { describe, it, expect } from 'vitest';
import type { ReactElement } from 'react';
import { router } from '../app/router';
import { RequireRole } from '../features/auth/AuthContext';
import { ClassAssignmentsPage } from '../features/admin/ClassAssignmentsPage';
import { AdminImporterPage } from '../features/importer/AdminImporterPage';

interface RouteNode {
  path?: string;
  element?: ReactElement<{ roles?: string[]; children?: ReactElement }>;
  children?: RouteNode[];
}

function findLayoutChild(path: string): RouteNode | undefined {
  const routes = router.routes as unknown as RouteNode[];
  const layout = routes.find((route) => route.path === '/');
  return layout?.children?.find((route) => route.path === path);
}

describe('admin assignments route', () => {
  it('renders the assignments page behind a SYSTEM_ADMIN role guard', () => {
    const route = findLayoutChild('admin/assignments');

    expect(route?.element?.type).toBe(RequireRole);
    expect(route?.element?.props.roles).toEqual(['SYSTEM_ADMIN']);
    expect(route?.element?.props.children?.type).toBe(ClassAssignmentsPage);
  });

  it('renders the admin importer page behind a SYSTEM_ADMIN role guard', () => {
    const route = findLayoutChild('admin/imports');

    expect(route?.element?.type).toBe(RequireRole);
    expect(route?.element?.props.roles).toEqual(['SYSTEM_ADMIN']);
    expect(route?.element?.props.children?.type).toBe(AdminImporterPage);
  });

  it('keeps the unauthorized page reachable inside the layout', () => {
    expect(findLayoutChild('unauthorized')).toBeDefined();
  });
});
