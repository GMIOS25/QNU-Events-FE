import { apiClient, apiClientBlob } from './client';
import type {
  CatalogEntityKey,
  CatalogImportOptions,
  ImportReport,
  StudentImportOptions,
  TemplateFormat,
} from '../features/importer/types';

const IMPORTS_BASE_URL = '/api/v1/admin/imports';

const HIERARCHY_CHANGE_ENTITIES = new Set<CatalogEntityKey>(['specializations', 'classes']);

/**
 * Uploads an organization catalog CSV/XLSX file to preview (dryRun=true) or commit (dryRun=false).
 */
export async function uploadCatalogImport(
  entity: CatalogEntityKey,
  file: File,
  options: CatalogImportOptions = {}
): Promise<ImportReport> {
  const query = new URLSearchParams();
  query.set('importMode', options.importMode ?? 'UPSERT');
  query.set('dryRun', String(options.dryRun ?? false));

  if (HIERARCHY_CHANGE_ENTITIES.has(entity)) {
    query.set('allowHierarchyChange', String(options.allowHierarchyChange ?? false));
  }

  const formData = new FormData();
  formData.append('file', file);

  return apiClient<ImportReport>(`${IMPORTS_BASE_URL}/${entity}?${query.toString()}`, {
    method: 'POST',
    body: formData,
  });
}

/**
 * Downloads a standardized organization catalog import template (.csv or .xlsx) as an authenticated Blob.
 */
export async function downloadCatalogTemplate(
  entity: CatalogEntityKey,
  format: TemplateFormat = 'csv'
): Promise<Blob> {
  const query = new URLSearchParams({ format });
  return apiClientBlob(`${IMPORTS_BASE_URL}/${entity}/template?${query.toString()}`);
}

/**
 * Uploads a QNU student CSV/XLSX file to preview (dryRun=true) or commit (dryRun=false).
 */
export async function uploadStudentImport(
  file: File,
  options: StudentImportOptions = {}
): Promise<ImportReport> {
  const query = new URLSearchParams();
  query.set('importMode', options.importMode ?? 'UPSERT');
  query.set('dryRun', String(options.dryRun ?? false));
  query.set('allowClassTransfer', String(options.allowClassTransfer ?? false));

  const formData = new FormData();
  formData.append('file', file);

  return apiClient<ImportReport>(`${IMPORTS_BASE_URL}/students?${query.toString()}`, {
    method: 'POST',
    body: formData,
  });
}

/**
 * Downloads the standardized student import template (.csv or .xlsx) as an authenticated Blob.
 */
export async function downloadStudentTemplate(
  format: TemplateFormat = 'csv'
): Promise<Blob> {
  const query = new URLSearchParams({ format });
  return apiClientBlob(`${IMPORTS_BASE_URL}/students/template?${query.toString()}`);
}
