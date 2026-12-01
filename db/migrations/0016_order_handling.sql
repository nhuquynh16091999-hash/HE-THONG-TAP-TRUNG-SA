-- ═══════════════════════════════════════════════════════════════════════════════════════
-- 0016 — hai cột nhập tay của Sổ đơn hàng (Sỹ Anh yêu cầu 01/12/2026): "Xử lý" (sale · vận đơn đã xử lý đơn này
-- chưa) và "Ghi chú xử lý" (đã làm gì với đơn). Mỗi đơn của một nước MỘT dòng; chưa ai đụng tới thì chưa có dòng.
--
-- order_no = đúng chữ ở cột "Mã đơn" của sổ nước đó (mã đơn POS; Đài / Sing / Nhật: mã đơn trên bảng đối tác) — khoá
-- không đổi khi đơn có thêm mã vận đơn. status: '' = chưa xử lý · 'done' = đã xử lý (kiểu text, không CHECK, để sau
-- thêm trạng thái khỏi phải sửa bảng). updated_by / updated_by_name / updated_at = người và lúc sửa GẦN NHẤT (đánh dấu
-- hoặc ghi chú) — sổ hiện ở chú thích ô. Ghi qua /api/talpha/order-handling (dashboard-ui/src/lib/talpha/order-handling.ts).
-- ═══════════════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS order_handling (
    market           text        NOT NULL,              -- mã nước: TW, SG, AE, AEL, JP, VN…
    order_no         text        NOT NULL,
    status           text        NOT NULL DEFAULT '',
    note             text        NOT NULL DEFAULT '',
    updated_by       text,                              -- users.id (null: bot / chế độ mở)
    updated_by_name  text,                              -- tên lúc sửa — người đổi tên / bị xoá thì sổ cũ vẫn đọc được
    updated_at       timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (market, order_no)
);

-- Bảng riêng (ghi chú có thể nhắc tên / hoàn cảnh của khách) — hai vai chỉ đọc không được thấy. Cùng danh sách
-- PRIVATE_TABLES ở sync/core/pg_view.py.
REVOKE ALL ON order_handling FROM talpha_readonly, talpha_readonly_market;
