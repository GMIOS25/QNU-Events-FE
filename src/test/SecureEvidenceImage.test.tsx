import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { SecureEvidenceImage, isDisplayableEvidenceBlob } from '../features/evidence/SecureEvidenceImage';
import { OwnEvidenceToggle } from '../features/attendance';
import * as reviewApi from '../features/evidence/reviewApi';
import { ApiErrorException } from '../api/client';

vi.mock('../features/evidence/reviewApi', () => ({
  fetchEvidenceFileBlob: vi.fn(),
}));

const createObjectURL = vi.fn(() => 'blob:secure-1');
const revokeObjectURL = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  globalThis.URL.createObjectURL = createObjectURL;
  globalThis.URL.revokeObjectURL = revokeObjectURL;
});

const png = () => new Blob(['png'], { type: 'image/png' });

describe('SecureEvidenceImage [QE-162]', () => {
  it('loads through the protected API and renders a temporary object URL', async () => {
    vi.mocked(reviewApi.fetchEvidenceFileBlob).mockResolvedValue(png());

    render(<SecureEvidenceImage evidenceId="ev-1" alt="Ảnh minh chứng của tôi" mimeType="image/png" fileSizeBytes={2048} />);

    const img = await screen.findByAltText('Ảnh minh chứng của tôi');
    expect(img).toHaveAttribute('src', 'blob:secure-1');
    expect(reviewApi.fetchEvidenceFileBlob).toHaveBeenCalledWith('ev-1', expect.any(AbortSignal));
    expect(screen.getByText('image/png · 2.0 KB')).toBeInTheDocument();
  });

  it('never renders non JPEG/PNG files and offers no download', async () => {
    vi.mocked(reviewApi.fetchEvidenceFileBlob).mockResolvedValue(new Blob(['%PDF'], { type: 'application/pdf' }));

    render(<SecureEvidenceImage evidenceId="ev-2" alt="Ảnh" />);

    expect(await screen.findByText(/không phải ảnh JPEG\/PNG/)).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it.each([
    [401, 'Phiên đăng nhập đã hết hạn'],
    [403, 'Bạn không có quyền xem tệp ảnh minh chứng này.'],
    [404, 'đã được dọn theo thời hạn lưu trữ'],
  ])('maps HTTP %i to a clear message', async (status, text) => {
    vi.mocked(reviewApi.fetchEvidenceFileBlob).mockRejectedValue(
      new ApiErrorException(status, { code: 'X', message: 'server' })
    );

    render(<SecureEvidenceImage evidenceId="ev-3" alt="Ảnh" />);

    expect(await screen.findByTestId('evidence-image-error')).toHaveTextContent(text);
  });

  it('reloads on demand and revokes the object URL on unmount', async () => {
    vi.mocked(reviewApi.fetchEvidenceFileBlob)
      .mockRejectedValueOnce(new ApiErrorException(404, { code: 'NOT_FOUND', message: '' }))
      .mockResolvedValueOnce(png());

    const { unmount } = render(<SecureEvidenceImage evidenceId="ev-4" alt="Ảnh minh chứng" />);
    fireEvent.click(await screen.findByRole('button', { name: /Tải lại ảnh/ }));
    await screen.findByAltText('Ảnh minh chứng');

    unmount();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:secure-1');
  });

  it('blocks the context menu and dragging on the image', async () => {
    vi.mocked(reviewApi.fetchEvidenceFileBlob).mockResolvedValue(png());

    render(<SecureEvidenceImage evidenceId="ev-5" alt="Ảnh" />);
    const img = await screen.findByAltText('Ảnh');

    expect(fireEvent.contextMenu(img)).toBe(false); // preventDefault đã được gọi
    expect(fireEvent.dragStart(img)).toBe(false);
    expect(img).toHaveAttribute('draggable', 'false');
  });

  it('accepts only image/jpeg and image/png blobs', () => {
    expect(isDisplayableEvidenceBlob(new Blob([], { type: 'image/jpeg' }))).toBe(true);
    expect(isDisplayableEvidenceBlob(new Blob([], { type: 'IMAGE/PNG' }))).toBe(true);
    expect(isDisplayableEvidenceBlob(new Blob([], { type: 'image/svg+xml' }))).toBe(false);
    expect(isDisplayableEvidenceBlob(new Blob([], { type: '' }))).toBe(false);
  });
});

describe('OwnEvidenceToggle [QE-162]', () => {
  it('only fetches the image after the student asks to see it', async () => {
    vi.mocked(reviewApi.fetchEvidenceFileBlob).mockResolvedValue(png());

    render(<OwnEvidenceToggle evidenceId="ev-own" />);
    expect(reviewApi.fetchEvidenceFileBlob).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Xem ảnh đã nộp' }));
    expect(await screen.findByAltText('Ảnh minh chứng của tôi')).toBeInTheDocument();
    expect(reviewApi.fetchEvidenceFileBlob).toHaveBeenCalledWith('ev-own', expect.any(AbortSignal));

    fireEvent.click(screen.getByRole('button', { name: 'Ẩn ảnh đã nộp' }));
    await waitFor(() => expect(screen.queryByAltText('Ảnh minh chứng của tôi')).not.toBeInTheDocument());
  });
});
