import React from 'react';
import { SecureEvidenceImage } from './SecureEvidenceImage';

interface EvidencePreviewImageProps {
  evidenceId: string;
  studentFullName: string;
  mimeType: string;
  fileSizeBytes: number;
}

/**
 * Ảnh minh chứng trên màn BCS duyệt (QE-43). Từ QE-162 dùng trình xem bảo mật chung
 * {@link SecureEvidenceImage}; giữ nguyên props để không ảnh hưởng EvidenceReviewPage.
 */
export const EvidencePreviewImage: React.FC<EvidencePreviewImageProps> = ({
  evidenceId,
  studentFullName,
  mimeType,
  fileSizeBytes,
}) => (
  <SecureEvidenceImage
    evidenceId={evidenceId}
    alt={`Ảnh minh chứng điểm danh của ${studentFullName}`}
    mimeType={mimeType}
    fileSizeBytes={fileSizeBytes}
  />
);
