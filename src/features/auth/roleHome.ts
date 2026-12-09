export function defaultHomeRoute(roles?: string[] | null): string {
  const list = roles ?? [];
  if (list.includes('EVENT_OWNER') || list.includes('STUDENT')) return '/events';
  if (list.includes('SYSTEM_ADMIN')) return '/admin/assignments';
  if (list.includes('CVHT')) return '/advisor/appeals';
  if (list.includes('CLASS_REPRESENTATIVE')) return '/review';
  return '/events';
}
