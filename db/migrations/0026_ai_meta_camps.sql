-- 🧠 AI Chatbot → camp TẢI THẲNG TỪ META (25/12/2026 — Tuân: "tôi vừa lên camp mới nhưng trong cài đặt camp & sp không thấy, tôi
-- nghĩ cần thêm nút load"). Danh sách camp của tab "Sản phẩm & camp" đọc fb_ads_all — chi tiêu vòng sync kéo theo giờ, và chỉ camp ĐÃ
-- có khách nhắn. Camp vừa lên (chưa chạy, chưa có khách, quảng cáo còn chờ duyệt) không có dòng nào ở đó: không chọn được món, và
-- khách đầu tiên của camp bị AI chat bằng món mặc định của page.
-- Bảng này giữ camp NHẮN TIN đang bật mà nút "Tải camp mới" hỏi Meta lúc bấm, kèm mã quảng cáo của camp — luồng chat tra quảng cáo
-- khách bấm → camp ở đây khi fb_ads_all chưa có (lib/talpha/meta-camps.ts · meta-camps-store.ts). Quảng cáo lạ lúc chat cũng được
-- tra Meta rồi ghi vào đây. Mỗi camp MỘT dòng; tên camp + mã quảng cáo cùng loại với fb_ads_all nên không phải bảng riêng.
CREATE TABLE IF NOT EXISTS ai_meta_camps (
    campaign_id   text PRIMARY KEY,
    campaign_name text NOT NULL DEFAULT '',
    account_id    text NOT NULL DEFAULT '',
    status        text,                              -- effective_status của camp lúc tải (ACTIVE, PAUSED…)
    created_time  timestamptz,
    ad_ids        text[] NOT NULL DEFAULT '{}',      -- mọi quảng cáo của camp đã thấy (chỉ thêm — quảng cáo cũ vẫn tra ra camp)
    seen_at       timestamptz NOT NULL DEFAULT now() -- lần cuối Meta trả camp này
);
CREATE INDEX IF NOT EXISTS ai_meta_camps_ad_ids_idx ON ai_meta_camps USING gin (ad_ids);
CREATE INDEX IF NOT EXISTS ai_meta_camps_seen_idx ON ai_meta_camps (seen_at DESC);
