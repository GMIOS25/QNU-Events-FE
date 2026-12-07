export type ImportEntityType =
  | 'DEPARTMENT'
  | 'SPECIALIZATION'
  | 'INTAKE_PROGRAM'
  | 'CLASS'
  | 'STUDENT'
  | (string & {});

export type ImportMode = 'UPSERT' | 'CREATE_ONLY' | 'SKIP_EXISTING';

export type TemplateFormat = 'csv' | 'xlsx';

export type ImporterTopTab = 'catalogs' | 'students';

export type ImportIssueFilter = 'ALL' | 'ERROR' | 'WARNING';

export interface ImportSummary {
  totalRows: number;
  validRows: number;
  createdCount: number;
  updatedCount: number;
  unchangedCount: number;
  errorCount: number;
  warningCount: number;
}

export interface ImportRowError {
  rowNumber: number;
  identifier: string | null;
  field: string | null;
  errorCode: string;
  rejectedValue: string | null;
  message: string;
}

export interface ImportRowWarning {
  rowNumber: number;
  identifier: string | null;
  field: string | null;
  warningCode: string;
  value: string | null;
  message: string;
}

export interface ImportReport {
  entityType: ImportEntityType;
  fileName: string;
  dryRun: boolean;
  importMode: ImportMode;
  processedAt: string;
  durationMs: number;
  summary: ImportSummary;
  errors: ImportRowError[];
  warnings: ImportRowWarning[];
}

export interface StudentImportOptions {
  importMode?: ImportMode;
  dryRun?: boolean;
  allowClassTransfer?: boolean;
}
