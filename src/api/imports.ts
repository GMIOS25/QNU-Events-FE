import { apiClient, apiClientBlob } from './client';
import type {
  CatalogEntityKey,
  CatalogImportOptions,
  ImportReport,
  TemplateFormat,
} from '../features/importer/types';

const IMPORTS_BASE_URL = '/api/v1/admin/imports';

const HIERARCHY_CHANGE_ENTITIES = new Set<CatalogEntityKey>(['specializations', 'classes']);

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

export async function downloadCatalogTemplate(
  entity: CatalogEntityKey,
  format: TemplateFormat = 'csv'
): Promise<Blob> {
  const query = new URLSearchParams({ format });
  return apiClientBlob(`${IMPORTS_BASE_URL}/${entity}/template?${query.toString()}`);
}
