-- Nối camp → sản phẩm cho AI Chatbot (21/12/2026): mỗi camp chạy MỘT sản phẩm, khách vào từ camp nào thì AI chỉ chat món đó.
-- Máy tự nhận món theo tên camp (lib/talpha/camp-match.ts); bảng này chỉ giữ chỗ người CHỌN TAY (tên camp sai quy ước) và
-- nội dung riêng của camp (giá khuyến mãi — thắng giá chung của nước). Khoá theo campaign_id: đổi tên camp vẫn giữ.
CREATE TABLE IF NOT EXISTS ai_camp_products (
    campaign_id   text PRIMARY KEY,
    campaign_name text NOT NULL DEFAULT '',
    product_key   text,                       -- NULL = để máy tự nhận theo tên camp
    note          text NOT NULL DEFAULT '',   -- nội dung riêng của camp, AI đọc kèm hồ sơ sản phẩm
    updated_by    text,
    updated_at    timestamptz NOT NULL DEFAULT now()
);
