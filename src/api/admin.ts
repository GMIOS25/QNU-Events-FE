import { apiClient } from './client';
import type { Page } from '../features/events/types';
import type {
  AdminRole,
  AdminUnit,
  AdminUserChangeResponse,
  AdminUserPage,
  AdminUserQuery,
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

const USERS_URL = '/api/v1/admin/users';

type AdminUserChangeInput =
  | { readonly role: AdminRole; readonly unitId: string; readonly reason: string }
  | { readonly role: AdminRole; readonly reason: string }
  | { readonly reason: string };

// Backend chưa có endpoint trả danh sách khoa/đơn vị (A-QE35-04 cần `unitId`): khi có hợp đồng thì thay thân hàm này.
export class AdminUnitsUnavailableError extends Error {
  constructor() {
    super('Danh sách khoa/đơn vị chưa có endpoint.');
    this.name = 'AdminUnitsUnavailableError';
  }
}

export function fetchAdminUnits(): Promise<AdminUnit[]> {
  return Promise.reject(new AdminUnitsUnavailableError());
}

export async function fetchAdminUsers(params: AdminUserQuery): Promise<AdminUserPage> {
  const query = new URLSearchParams();
  const keyword = params.q?.trim();
  if (keyword) query.set('q', keyword);
  if (params.role) query.set('role', params.role);
  if (params.status) query.set('status', params.status);
  query.set('page', String(params.page));
  query.set('size', String(params.size));

  return apiClient<AdminUserPage>(`${USERS_URL}?${query.toString()}`);
}

function postUserChange(
  userId: string,
  action: string,
  data: AdminUserChangeInput
): Promise<AdminUserChangeResponse> {
  return apiClient<AdminUserChangeResponse>(`${USERS_URL}/${userId}/${action}`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export function grantUserRole(
  userId: string,
  data: { readonly role: AdminRole; readonly unitId?: string; readonly reason: string }
): Promise<AdminUserChangeResponse> {
  const payload = data.unitId
    ? { role: data.role, unitId: data.unitId, reason: data.reason }
    : { role: data.role, reason: data.reason };
  return postUserChange(userId, 'grant-role', payload);
}

export function revokeUserRole(
  userId: string,
  data: { readonly role: AdminRole; readonly reason: string }
): Promise<AdminUserChangeResponse> {
  return postUserChange(userId, 'revoke-role', data);
}

export function lockUser(
  userId: string,
  data: { readonly reason: string }
): Promise<AdminUserChangeResponse> {
  return postUserChange(userId, 'lock', data);
}

export function unlockUser(
  userId: string,
  data: { readonly reason: string }
): Promise<AdminUserChangeResponse> {
  return postUserChange(userId, 'unlock', data);
}
