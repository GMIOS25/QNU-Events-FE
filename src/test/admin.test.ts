import { describe, it, expect, beforeEach, vi } from 'vitest';
import { assignClass, fetchClassAssignments, revokeClassAssignment } from '../api/admin';
import { setOnUnauthorizedHandler, setTokenProvider } from '../api/client';
import type { ClassAssignment } from '../features/admin/types';
import type { Page } from '../features/events/types';

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

interface FetchCall {
  url: string;
  method?: string;
  body?: string;
  auth: string | null;
}

function recordFetch(respond: (url: string) => Response) {
  const calls: FetchCall[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    calls.push({
      url,
      method: init?.method,
      body: init?.body as string | undefined,
      auth: new Headers(init?.headers).get('Authorization'),
    });
    return respond(url);
  });
  return calls;
}

describe('admin class assignment API', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    setTokenProvider(() => 'admin-token');
    setOnUnauthorizedHandler(() => {});
  });

  it('fetchClassAssignments builds the list URL from type and optional filters', async () => {
    const emptyPage: Page<ClassAssignment> = {
      content: [],
      totalElements: 0,
      totalPages: 0,
      size: 10,
      number: 0,
    };
    const calls = recordFetch(() => jsonResponse(200, emptyPage));

    await expect(fetchClassAssignments({ type: 'BCS' })).resolves.toEqual(emptyPage);
    await fetchClassAssignments({
      type: 'ADVISOR',
      userId: 'user-1',
      classId: 'cls-1',
      page: 2,
      size: 10,
    });

    expect(calls).toEqual([
      { url: '/api/v1/admin/class-assignments?type=BCS', method: undefined, body: undefined, auth: 'Bearer admin-token' },
      {
        url: '/api/v1/admin/class-assignments?type=ADVISOR&userId=user-1&classId=cls-1&page=2&size=10',
        method: undefined,
        body: undefined,
        auth: 'Bearer admin-token',
      },
    ]);
  });

  it('assignClass posts the user and class to the endpoint of the given type', async () => {
    const assignment: ClassAssignment = {
      id: 'asg-1',
      userId: 'user-1',
      classId: 'cls-1',
      assignedAt: '2026-12-05T09:00:00Z',
    };
    const calls = recordFetch(() => jsonResponse(201, assignment));
    const data = { userId: 'user-1', classId: 'cls-1' };

    await expect(assignClass('BCS', data)).resolves.toEqual(assignment);
    await assignClass('ADVISOR', data);

    expect(calls).toEqual([
      {
        url: '/api/v1/admin/class-assignments/bcs',
        method: 'POST',
        body: JSON.stringify(data),
        auth: 'Bearer admin-token',
      },
      {
        url: '/api/v1/admin/class-assignments/advisor',
        method: 'POST',
        body: JSON.stringify(data),
        auth: 'Bearer admin-token',
      },
    ]);
  });

  it('revokeClassAssignment deletes the assignment of the given type and resolves on 204', async () => {
    const calls = recordFetch(() => new Response(null, { status: 204 }));

    await expect(revokeClassAssignment('ADVISOR', 'asg-1')).resolves.toBeUndefined();
    await revokeClassAssignment('BCS', 'asg-2');

    expect(calls).toEqual([
      {
        url: '/api/v1/admin/class-assignments/advisor/asg-1',
        method: 'DELETE',
        body: undefined,
        auth: 'Bearer admin-token',
      },
      {
        url: '/api/v1/admin/class-assignments/bcs/asg-2',
        method: 'DELETE',
        body: undefined,
        auth: 'Bearer admin-token',
      },
    ]);
  });

  it('surfaces server rejections with status and error code', async () => {
    recordFetch(() =>
      jsonResponse(409, { code: 'VERSION_CONFLICT', message: 'Xung đột dữ liệu.' })
    );

    await expect(assignClass('BCS', { userId: 'user-1', classId: 'cls-1' })).rejects.toMatchObject({
      status: 409,
      apiError: { code: 'VERSION_CONFLICT', message: 'Xung đột dữ liệu.' },
    });
  });
});
