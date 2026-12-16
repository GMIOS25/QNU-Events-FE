export type RestrictionStatus = 'ACTIVE' | 'PAUSED' | 'LIFTED' | 'EXPIRED';

export interface StudentRestrictionDto {
  id: string;
  studentId: string;
  sourceEventId: string;
  sourceEventTitle: string;
  bannedUntil: string;
  status: RestrictionStatus;
  pausedByAppealId?: string | null;
  liftedBy?: string | null;
  liftedReason?: string | null;
  liftedAt?: string | null;
  createdAt: string;
}

export interface LiftRestrictionRequest {
  reason: string;
}

export interface StudentPenalizedDetails {
  restrictionId?: string;
  sourceEventId?: string;
  bannedUntil?: string;
}

export interface RuntimePenaltyRecord extends StudentPenalizedDetails {
  detectedAtMs: number;
}

export interface StoredRestrictionState {
  penalty?: RuntimePenaltyRecord | null;
  clearedAtMs?: number | null;
}

export interface StudentRestrictionSummary {
  restrictionId?: string;
  sourceEventId?: string;
  sourceEventTitle?: string;
  bannedUntil?: string;
  restrictionDays: number;
  status: 'ACTIVE' | 'PAUSED';
  pausedByAppealId?: string;
  source: 'SERVER_REJECTION' | 'NOTIFICATION';
}

export type DerivedRestrictionState =
  | { kind: 'NONE' }
  | { kind: 'ACTIVE'; restriction: StudentRestrictionSummary }
  | { kind: 'PAUSED'; restriction: StudentRestrictionSummary };
