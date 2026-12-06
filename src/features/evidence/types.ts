export type EvidenceReviewStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED';

export interface EvidenceReviewItem {
  id: string;
  attendanceId: string;
  eventId: string;
  eventTitle: string;
  studentId: string;
  studentCode: string | null;
  studentFullName: string;
  classId: string | null;
  classCode: string | null;
  className: string | null;
  submittedById: string;
  submittedByStudentCode: string | null;
  submittedByFullName: string;
  isProxy: boolean;
  method: string;
  status: EvidenceReviewStatus;
  mimeType: string;
  fileSizeBytes: number;
  submittedAt: string;
  reviewedById: string | null;
  reviewedByFullName: string | null;
  reviewedAt: string | null;
  rejectionReason: string | null;
}

export interface EvidenceReviewQueryParams {
  eventId?: string;
  status?: EvidenceReviewStatus;
  page?: number;
  size?: number;
}
