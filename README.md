# QNU-Events Frontend

Cổng thông tin đăng ký sự kiện, điểm danh đa phương thức và quản trị hoạt động ngoại khóa Đại học Quy Nhơn (**QNU-Events Web Client**).

## Công nghệ sử dụng

- **Core:** React 19 (`19.3`), TypeScript 7 (`~7.0`), Vite 8 (`8.4`), Tailwind CSS 4 (`4.3`)
- **Routing & State:** React Router 7, TanStack Query 5 (`@tanstack/react-query`)
- **Form & Validation:** React Hook Form, Zod 4
- **QR & Điểm danh:** `html5-qrcode`, `qrcode.react` (hỗ trợ Dynamic QR, GPS, Upload/Proxy Evidence, Offline Sync qua IndexedDB)
- **Kiểm thử & Chất lượng mã nguồn:** Vitest 5 + React Testing Library (`97` file test), Playwright (`12` spec mocked `e2e/` + `1` spec live `e2e-live/`), `oxlint`

## Phân quyền 5 vai trò & tuyến đường chính (`src/app/router.tsx`)

Ngoài các tuyến công khai/tài khoản chung (`/login`, `/forgot-password`, `/set-password`, `/change-password`, `/unauthorized`), ứng dụng áp dụng guard theo vai trò (`RequireRole`) khớp với Backend:

| Vai trò | Mô tả | Trang mặc định | Các tuyến đường chính |
|---|---|---|---|
| `STUDENT` | Sinh viên | `/events` | `/events`, `/events/:id` (đăng ký, hủy, điểm danh QR/GPS/minh chứng/offline), `/calendar`, `/history` (lịch sử điểm danh & gửi khiếu nại) |
| `CLASS_REPRESENTATIVE` | Ban cán sự lớp (BCS) | `/review` | `/review` (hàng chờ duyệt/từ chối ảnh minh chứng thuộc các lớp được phân công, lọc sự kiện qua `GET /api/v1/review/evidences/events`) |
| `EVENT_OWNER` | Ban tổ chức sự kiện | `/events` | `/events`, `/events/new`, `/events/:id`, `/events/:id/edit`, `/events/:id/qr` (chiếu QR động + theo dõi trực tiếp), `/events/:id/participants` (giám sát danh sách, cảnh báo GPS nghi ngờ, xuất báo cáo), `/calendar`, `/owner/appeals` (phúc khảo vòng 2 & xin miễn no-show), `/owner/restrictions` (tra cứu & gỡ chế tài no-show) |
| `CVHT` | Cố vấn học tập | `/advisor/appeals` | `/advisor/appeals` (duyệt khiếu nại vòng 1 theo lớp phụ trách), `/calendar` |
| `SYSTEM_ADMIN` | Quản trị hệ thống | `/admin/assignments` | `/admin/users` (quản trị tài khoản, cấp/gỡ vai trò, khóa/mở khóa, phát liên kết kích hoạt/đặt lại mật khẩu), `/admin/assignments` (phân công BCS/CVHT theo lớp với user picker), `/admin/imports` (import danh mục tổ chức & sinh viên CSV/XLSX), `/admin/exports` (xuất báo cáo điểm danh), `/admin/audit-logs` (nhật ký kiểm toán chỉ đọc) |

> Tài khoản đa vai trò được tự động điều hướng theo thứ tự ưu tiên `EVENT_OWNER`/`STUDENT` → `SYSTEM_ADMIN` → `CVHT` → `CLASS_REPRESENTATIVE` (`src/features/auth/roleHome.ts`) và có thanh chuyển góc nhìn trên các màn hình dùng chung (`/events`, `/calendar`).

## Biến môi trường

Sao chép `.env.example` thành `.env` khi cần tùy chỉnh cục bộ (không commit bí mật vào git):

| Biến | Mặc định | Mô tả |
|---|---|---|
| `VITE_API_URL` | `/api/v1` | Đường dẫn gốc tới QNU-Events Backend API (dev server tự proxy `/api` sang `http://localhost:8080`). |
| `VITE_GOOGLE_CLIENT_ID` | *(rỗng)* | Google OAuth2 Web Client ID cho Google Identity Services (GIS). Khi để trống, nút đăng nhập Google được vô hiệu hóa kèm ghi chú cấu hình. |
| `VITE_DEV_HOST` | `127.0.0.1` | Host bind cho Vite dev server (tùy chọn). |
| `VITE_DEV_ALLOWED_HOSTS` | *(rỗng)* | Danh sách domain bổ sung (phân tách bằng dấu phẩy) cho Vite dev server khi thử qua tunnel/host tùy chỉnh. |

## Cài đặt, phát triển & kiểm chứng

Yêu cầu: **Node.js 24+** (khớp `Dockerfile` và GitHub Actions CI).

```bash
# 1. Cài đặt dependencies theo lockfile
npm ci

# 2. Chạy dev server (http://127.0.0.1:5173, tự proxy /api -> http://localhost:8080)
npm run dev

# 3. Kiểm tra lint (oxlint) & kiểu dữ liệu (TypeScript)
npm run lint
npm run typecheck

# 4. Chạy toàn bộ unit/component test (Vitest — 97 file)
npm run test -- --run

# 5. Build production (tsc -b && vite build -> dist/)
npm run build
```

### Kiểm thử E2E Playwright (Mocked CI Suite)

Bộ kiểm thử giao diện chuẩn (`e2e/`, 12 spec) sử dụng `page.route()` mock API để chạy nhanh, ổn định và không phụ thuộc backend:

```bash
# Cài trình duyệt Chromium lần đầu (nếu chưa cài)
npx playwright install chromium

# Chạy toàn bộ 12 spec Playwright mocked
npm run e2e
```

### Kiểm thử Live FE ↔ BE Smoke E2E (`npm run e2e:live`)

Bộ kiểm thử smoke đối đầu trực tiếp FE ↔ BE thật (`playwright.live.config.ts`, `e2e-live/smoke.live.spec.ts`) — **0 `page.route()` mock**, gồm 2 chế độ:

1. **Chế độ Read-Only (`LIVE_READONLY=1`, an toàn chạy thẳng trên Staging/Production):**
   Kiểm tra `/actuator/health/readiness` (`200 UP`), `/api/v1/auth/me` chưa đăng nhập (`401`), trang `/login` + security headers (`nosniff`, `DENY`, `no-referrer`, cùng `HSTS`/`CSP` trên HTTPS), `0` console error / `5xx`.

   ```bash
   LIVE_READONLY=1 LIVE_BASE_URL=https://qnuevents.cuog-hub.me npm run e2e:live
   ```

2. **Chế độ Full Multi-Role (chạy cục bộ đối đầu BE + PostgreSQL 17 + QA dataset):**
   Yêu cầu QNU-Events-BE + PostgreSQL 17 đang chạy cục bộ và đã nạp bộ dữ liệu QA tổng hợp từ repo BE (`pwsh ./scripts/load-qa-dataset.ps1` — tạo đủ 5 vai trò gồm BCS thuần `qa_bcs_only01`, sự kiện, minh chứng và chế tài). Cung cấp tài khoản kiểm thử qua biến môi trường (không hardcode mật khẩu thật):

   ```bash
   LIVE_BASE_URL=http://127.0.0.1:5173 \
   LIVE_OWNER_USER=qa_owner01 LIVE_OWNER_PASS=<qa-password> \
   LIVE_STUDENT_USER=qa_sv_0500 LIVE_STUDENT_PASS=<qa-password> \
   LIVE_BCS_USER=qa_bcs_only01 LIVE_BCS_PASS=<qa-password> \
   LIVE_ADMIN_USER=qa_admin01 LIVE_ADMIN_PASS=<qa-password> \
   npm run e2e:live
   ```

   Chế độ đầy đủ kiểm tra đăng nhập/đăng xuất, sinh viên duyệt/đăng ký/hủy sự kiện, BCS thuần tải `/review` với **0 lỗi `403`**, chủ sự kiện xem màn người tham gia & `/owner/restrictions`, và quản trị viên kiểm tra `/admin/users`, user picker ở `/admin/assignments` và `/admin/audit-logs`.

## Đóng gói Docker (Non-root, Port `8080`)

`Dockerfile` dùng multi-stage build ghim digest SHA-256 (`node:24-alpine` → `nginxinc/nginx-unprivileged:1.30-alpine` nâng cấp `nginx>=1.30.9-r0`, chạy dưới non-root `USER 101`), cấu hình qua `deploy/nginx.conf`:

- Lắng nghe cổng **`8080`** (`EXPOSE 8080`), phục vụ SPA fallback `/index.html` (`Cache-Control: no-store`) và cache dài hạn cho `/assets/`.
- Endpoint kiểm tra sức khỏe **`GET /healthz`** (`200 ok`), tích hợp sẵn `HEALTHCHECK` kiểm tra `http://127.0.0.1:8080/healthz`.
- Bổ sung sẵn các header bảo mật `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer` và được quét lỗ hổng bởi Trivy (`CRITICAL,HIGH`, `ignore-unfixed: true`) trong CI (`.github/workflows/ci.yml`).

```bash
docker build \
  --build-arg VITE_API_URL=/api/v1 \
  --build-arg VITE_GOOGLE_CLIENT_ID="" \
  -t qnu-events-fe:local .

docker run --rm -p 8080:8080 qnu-events-fe:local
```

## Hợp đồng API

Bản sao đồng bộ của hợp đồng API Backend nằm tại [`docs/api/sprint2-contract.md`](docs/api/sprint2-contract.md).
