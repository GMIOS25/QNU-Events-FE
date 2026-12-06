import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ApiErrorException, setOnUnauthorizedHandler, setTokenProvider } from '../api/client';
import { downloadCatalogTemplate, uploadCatalogImport } from '../api/imports';
import type { ImportReport } from '../features/importer/types';

function makeReport(overrides: Partial<ImportReport> = {}): ImportReport {
  return {
    entityType: 'DEPARTMENT',
    fileName: 'departments.csv',
    dryRun: true,
    importMode: 'UPSERT',
    processedAt: '2026-12-06T09:00:00Z',
    durationMs: 42,
    summary: {
      totalRows: 12,
      validRows: 12,
      createdCount: 12,
      updatedCount: 0,
      unchangedCount: 0,
      errorCount: 0,
      warningCount: 0,
    },
    errors: [],
    warnings: [],
    ...overrides,
  };
}

describe('imports API client', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    setTokenProvider(() => 'sysadmin-token');
    setOnUnauthorizedHandler(() => {});
  });

  it('uploads department file via multipart FormData without manual Content-Type', async () => {
    const expected = makeReport();
    let capturedUrl = '';
    let capturedMethod: string | undefined;
    let capturedAuth: string | null = null;
    let capturedContentType: string | null = 'unset';
    let capturedFile: FormDataEntryValue | null = null;

    vi.spyOn(globalThis, 'fetch').mockImplementationOnce(async (input, init) => {
      capturedUrl = typeof input === 'string' ? input : input.toString();
      capturedMethod = init?.method;
      const headers = new Headers(init?.headers);
      capturedAuth = headers.get('Authorization');
      capturedContentType = headers.get('Content-Type');
      capturedFile = init?.body instanceof FormData ? init.body.get('file') : null;
      return new Response(JSON.stringify(expected), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const file = new File(['DepartmentCode,DepartmentName\n105,CNTT\n'], 'departments.csv', {
      type: 'text/csv',
    });

    const result = await uploadCatalogImport('departments', file, {
      importMode: 'UPSERT',
      dryRun: true,
      allowHierarchyChange: true,
    });

    expect(result).toEqual(expected);
    expect(capturedUrl).toBe('/api/v1/admin/imports/departments?importMode=UPSERT&dryRun=true');
    expect(capturedMethod).toBe('POST');
    expect(capturedAuth).toBe('Bearer sysadmin-token');
    expect(capturedContentType).toBeNull();
    expect(capturedFile).toBe(file);
  });

  it('passes allowHierarchyChange query param for specializations and classes only', async () => {
    const urls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      urls.push(typeof input === 'string' ? input : input.toString());
      return new Response(JSON.stringify(makeReport({ dryRun: false })), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const file = new File(['a,b\n1,2\n'], 'sample.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });

    await uploadCatalogImport('specializations', file, {
      importMode: 'CREATE_ONLY',
      dryRun: false,
      allowHierarchyChange: true,
    });
    await uploadCatalogImport('intake-programs', file, {
      importMode: 'SKIP_EXISTING',
      dryRun: true,
      allowHierarchyChange: true,
    });
    await uploadCatalogImport('classes', file);

    expect(urls).toEqual([
      '/api/v1/admin/imports/specializations?importMode=CREATE_ONLY&dryRun=false&allowHierarchyChange=true',
      '/api/v1/admin/imports/intake-programs?importMode=SKIP_EXISTING&dryRun=true',
      '/api/v1/admin/imports/classes?importMode=UPSERT&dryRun=false&allowHierarchyChange=false',
    ]);
  });

  it('downloads csv and xlsx templates as Blobs via apiClientBlob', async () => {
    const calls: Array<{ url: string; cache?: RequestCache; auth: string | null }> = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      calls.push({
        url: typeof input === 'string' ? input : input.toString(),
        cache: init?.cache,
        auth: new Headers(init?.headers).get('Authorization'),
      });
      return new Response(new Uint8Array([0xef, 0xbb, 0xbf, 0x41]), {
        status: 200,
        headers: { 'Content-Type': 'text/csv;charset=UTF-8' },
      });
    });

    const csvBlob = await downloadCatalogTemplate('departments', 'csv');
    const xlsxBlob = await downloadCatalogTemplate('classes', 'xlsx');

    expect(csvBlob).toBeInstanceOf(Blob);
    expect(xlsxBlob).toBeInstanceOf(Blob);
    expect(calls).toEqual([
      {
        url: '/api/v1/admin/imports/departments/template?format=csv',
        cache: 'no-store',
        auth: 'Bearer sysadmin-token',
      },
      {
        url: '/api/v1/admin/imports/classes/template?format=xlsx',
        cache: 'no-store',
        auth: 'Bearer sysadmin-token',
      },
    ]);
  });

  it('surfaces file-level ApiErrorException with details.missingColumns', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          code: 'FILE_MISSING_REQUIRED_COLUMNS',
          message: 'Tệp thiếu cột bắt buộc.',
          details: { missingColumns: ['DepartmentCode', 'DepartmentName'] },
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const file = new File(['bad\n1\n'], 'bad.csv', { type: 'text/csv' });

    await expect(uploadCatalogImport('departments', file)).rejects.toMatchObject({
      name: 'ApiErrorException',
      status: 400,
      apiError: {
        code: 'FILE_MISSING_REQUIRED_COLUMNS',
        message: 'Tệp thiếu cột bắt buộc.',
        details: { missingColumns: ['DepartmentCode', 'DepartmentName'] },
      },
    } satisfies Partial<ApiErrorException>);
  });
});
