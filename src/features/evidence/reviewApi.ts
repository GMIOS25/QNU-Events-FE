import { apiClient, apiClientBlob } from '../../api/client';
import type { Page } from '../events/types';
import type { EvidenceReviewItem, EvidenceReviewQueryParams } from './types';

export interface ReviewEventOption {
  id: string;
  title: string;
}

export async function fetchReviewEvidences(
  params?: EvidenceReviewQueryParams
): Promise<Page<EvidenceReviewItem>> {
  const query = new URLSearchParams();
  if (params?.eventId) query.set('eventId', params.eventId);
  if (params?.status) query.set('status', params.status);
  if (params?.page !== undefined) query.set('page', String(params.page));
  if (params?.size !== undefined) query.set('size', String(params.size));

  const qs = query.toString();
  return apiClient<Page<EvidenceReviewItem>>(`/api/v1/review/evidences${qs ? `?${qs}` : ''}`);
}

export async function fetchReviewEvidenceEvents(): Promise<ReviewEventOption[]> {
  return apiClient<ReviewEventOption[]>('/api/v1/review/evidences/events');
}

export async function approveEvidence(
  evidenceId: string,
  note?: string
): Promise<EvidenceReviewItem> {
  const trimmedNote = note?.trim();
  const payload = trimmedNote ? { note: trimmedNote } : {};
  return apiClient<EvidenceReviewItem>(`/api/v1/review/evidences/${evidenceId}/approve`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function rejectEvidence(
  evidenceId: string,
  reason: string
): Promise<EvidenceReviewItem> {
  return apiClient<EvidenceReviewItem>(`/api/v1/review/evidences/${evidenceId}/reject`, {
    method: 'POST',
    body: JSON.stringify({ reason: reason.trim() }),
  });
}

export async function fetchEvidenceFileBlob(
  evidenceId: string,
  signal?: AbortSignal
): Promise<Blob> {
  return apiClientBlob(`/api/v1/review/evidences/${evidenceId}/file`, {
    method: 'GET',
    signal,
  });
}
