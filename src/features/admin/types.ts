export type ClassAssignmentType = 'BCS' | 'ADVISOR';

export interface ClassAssignment {
  id: string;
  userId: string;
  classId: string;
  assignedAt: string;
}

export interface ClassAssignmentQueryParams {
  type: ClassAssignmentType;
  userId?: string;
  classId?: string;
  page?: number;
  size?: number;
}
