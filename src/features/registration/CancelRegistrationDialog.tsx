import React from 'react';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { formatDateTime } from '../../lib/time';

export interface CancelRegistrationDialogProps {
  open: boolean;
  eventTitle?: string;
  registrationStatus: 'REGISTERED' | 'WAITING_LIST';
  cutoffAt?: Date | null;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Confirmation dialog for cancelling a student's event registration or leaving the waitlist.
 */
export const CancelRegistrationDialog: React.FC<CancelRegistrationDialogProps> = ({
  open,
  eventTitle,
  registrationStatus,
  cutoffAt,
  loading = false,
  onConfirm,
  onCancel,
}) => {
  const isWaitingList = registrationStatus === 'WAITING_LIST';
  const hasValidCutoff = Boolean(cutoffAt && !Number.isNaN(cutoffAt.getTime()));

  const description = isWaitingList ? (
    <div className="space-y-2">
      <p>
        {eventTitle ? (
          <>
            Bạn có chắc chắn muốn rời danh sách chờ của sự kiện{' '}
            <span className="font-medium text-slate-900">{eventTitle}</span>?
          </>
        ) : (
          'Bạn có chắc chắn muốn rời danh sách chờ của sự kiện này?'
        )}
      </p>
      <p className="text-xs text-slate-500">
        Đăng ký ở danh sách chờ được miễn mốc khóa hủy 12 giờ. Tuy nhiên, khi rời danh sách chờ,
        bạn sẽ mất vị trí FIFO hiện tại (nếu đăng ký lại sau sẽ xếp lại từ cuối hàng chờ khi sự
        kiện còn mở và chưa quá hạn đăng ký).
      </p>
    </div>
  ) : (
    <div className="space-y-2">
      <p>
        {eventTitle ? (
          <>
            Bạn có chắc chắn muốn hủy đăng ký sự kiện{' '}
            <span className="font-medium text-slate-900">{eventTitle}</span>?
          </>
        ) : (
          'Bạn có chắc chắn muốn hủy đăng ký sự kiện này?'
        )}
      </p>
      <p className="text-xs text-slate-500">
        Suất tham gia sẽ được hoàn lại và tự động đôn theo thứ tự FIFO cho sinh viên hợp lệ đầu tiên
        trong danh sách chờ (nếu có). Bạn vẫn có thể đăng ký lại sau khi hủy nếu sự kiện còn mở và
        chưa quá hạn đăng ký.
      </p>
      {hasValidCutoff && cutoffAt && (
        <p className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800">
          Mốc khóa hủy đăng ký (trước 12 giờ):{' '}
          <span className="font-semibold">{formatDateTime(cutoffAt.toISOString())}</span>
        </p>
      )}
    </div>
  );

  return (
    <ConfirmDialog
      open={open}
      title={isWaitingList ? 'Xác nhận rời danh sách chờ' : 'Xác nhận hủy đăng ký'}
      description={description}
      confirmLabel="Xác nhận hủy"
      cancelLabel={isWaitingList ? 'Ở lại hàng chờ' : 'Giữ suất'}
      variant="danger"
      loading={loading}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
};
