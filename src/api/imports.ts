import { apiClient, apiClientBlob } from './client';
import type {
  ImportReport,
  StudentImportOptions,
  TemplateFormat,
} from '../features/importer/types';

const STUDENT_IMPORTS_URL = '/api/v1/admin/imports/students';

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

  return apiClient<ImportReport>(`${STUDENT_IMPORTS_URL}?${query.toString()}`, {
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
  return apiClientBlob(`${STUDENT_IMPORTS_URL}/template?${query.toString()}`);
}
