/**
 * Maps backend Google OAuth2 error codes (QE-74) to clear Vietnamese user guidance.
 */
export function mapGoogleAuthError(code?: string, fallbackMessage?: string): string {
  switch (code) {
    case 'OAUTH_DOMAIN_NOT_ALLOWED':
      return 'Chỉ chấp nhận tài khoản email do Trường Đại học Quy Nhơn cấp (@st.qnu.edu.vn hoặc @qnu.edu.vn).';
    case 'OAUTH_ACCOUNT_NOT_PROVISIONED':
      return 'Email QNU của bạn chưa được cấp phát tài khoản trên hệ thống. Vui lòng liên hệ quản trị viên.';
    case 'OAUTH_IDENTITY_MISMATCH':
      return 'Danh tính Google không khớp với tài khoản QNU đã liên kết trước đó. Vui lòng liên hệ quản trị viên.';
    case 'FORBIDDEN':
      return fallbackMessage || 'Tài khoản của bạn đã bị khóa.';
    case 'UNAUTHENTICATED':
      return fallbackMessage || 'Không thể xác thực mã đăng nhập Google. Vui lòng thử lại.';
    default:
      return fallbackMessage || 'Đăng nhập bằng Google không thành công. Vui lòng thử lại.';
  }
}
