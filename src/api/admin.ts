import { apiClient } from './client';
import type { Page } from '../features/events/types';
import type {
  ClassAssignment,
  ClassAssignmentQueryParams,
  ClassAssignmentType,
} from '../features/admin/types';

const BASE_URL = '/api/v1/admin/class-assignments';

function typeSegment(type: ClassAssignmentType): string {
  return type === 'BCS' ? 'bcs' : 'advisor';
}

export async function fetchClassAssignments(
  params: ClassAssignmentQueryParams
): Promise<Page<ClassAssignment>> {
  const query = new URLSearchParams({ type: params.type });
  if (params.userId) query.set('userId', params.userId);
  if (params.classId) query.set('classId', params.classId);
  if (params.page !== undefined) query.set('page', params.page.toString());
  if (params.size !== undefined) query.set('size', params.size.toString());

  return apiClient<Page<ClassAssignment>>(`${BASE_URL}?${query.toString()}`);
}

export async function assignClass(
  type: ClassAssignmentType,
  data: { userId: string; classId: string }
): Promise<ClassAssignment> {
  return apiClient<ClassAssignment>(`${BASE_URL}/${typeSegment(type)}`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function revokeClassAssignment(
  type: ClassAssignmentType,
  id: string
): Promise<void> {
  await apiClient<void>(`${BASE_URL}/${typeSegment(type)}/${id}`, {
    method: 'DELETE',
  });
}
