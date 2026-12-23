// Hợp đồng tra cứu nhật ký kiểm toán — BE sprint2-contract §7 AuditLogDto (QE-23 / QE-207, BE PR #102)

export type AuditOutcome = 'SUCCESS' | 'REJECTED' | 'DENIED';

export interface AuditLogDto {
  id: string;
  occurredAt: string;
  actorId: string | null; // null khi hệ thống thực hiện (job, outbox)
  actorLoginId: string | null;
  actorFullName: string | null;
  actorRole: string | null; // STUDENT | CLASS_REPRESENTATIVE | EVENT_OWNER | CVHT | SYSTEM_ADMIN | SYSTEM
  action: string;
  targetType: string;
  targetId: string | null;
  outcome: AuditOutcome;
  reasonCode: string | null;
  details: Record<string, unknown>; // khóa nhạy cảm đã bị thay bằng "[REDACTED]"
  requestId: string | null;
}

/** Mọi tham số tùy chọn, kết hợp AND; from tính cả mốc, to không tính ([from, to)). */
export interface AuditLogFilter {
  action?: string;
  actorId?: string;
  actorLoginId?: string;
  actorRole?: string;
  targetType?: string;
  targetId?: string;
  outcome?: AuditOutcome;
  requestId?: string;
  from?: string; // ISO-8601 UTC
  to?: string; // ISO-8601 UTC
}

export interface AuditLogQuery extends AuditLogFilter {
  page?: number;
  size?: number;
}

export const AUDIT_PAGE_SIZES = [20, 50, 100] as const; // BE: mặc định 20, tối đa 100
