import { ApiErrorException, getAccessToken, resolveApiUrl, type ApiError } from './client';

/**
 * Tải tệp được bảo vệ (Bearer) dưới dạng Blob — apiClient chỉ xử lý JSON/text nên không dùng được cho ảnh.
 * TODO: gộp với apiClientBlob của FE PR #32 (QE-43) khi PR đó được merge.
 */
export async function fetchProtectedBlob(endpoint: string, signal?: AbortSignal): Promise<Blob> {
  const headers: Record<string, string> = {};
  const token = getAccessToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const response = await fetch(resolveApiUrl(endpoint), { headers, signal, credentials: 'include' });
  if (!response.ok) {
    let apiError: ApiError = { code: 'UNKNOWN_ERROR', message: `Yêu cầu thất bại với mã ${response.status}` };
    if ((response.headers.get('content-type') ?? '').includes('application/json')) {
      try {
        apiError = await response.json();
      } catch {
        // giữ lỗi mặc định
      }
    }
    throw new ApiErrorException(response.status, apiError);
  }
  return response.blob();
}

/** Ảnh minh chứng: BE tự kiểm phạm vi người xem (SV/BCS/CVHT/Owner). */
export function fetchEvidenceFile(evidenceId: string, signal?: AbortSignal): Promise<Blob> {
  return fetchProtectedBlob(`/api/v1/review/evidences/${evidenceId}/file`, signal);
}
