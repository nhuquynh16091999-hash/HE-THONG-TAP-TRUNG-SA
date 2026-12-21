-- Hồ sơ sản phẩm khuôn mới (21/12/2026) — AI Chatbot bán theo SẢN PHẨM + camp thay vì cấu hình riêng từng page.
-- info khuôn mới: { name, camp_names, aliases, content (MỘT ô chung), countries {mã nước: chữ riêng nước đó}, evidence }.
-- Hồ sơ khuôn cũ (17 ô) KHÔNG chép lại bằng SQL: code đọc là tự chuyển (lib/talpha/product-profile-fields.ts → fromLegacy);
-- lưu là ghi đè bằng khuôn mới, không giữ bản 17 ô cũ. Chỉ thêm cột.

-- Ảnh sản phẩm: nhiều tag quyết định KHI NÀO gửi (chào hàng, mẫu, feedback, giấy chứng nhận…), giới hạn nước (ảnh in giá),
-- thứ tự gửi. markets rỗng = mọi nước; lưu MÃ SHOP đã nở theo nhóm (chọn UAE → {AE, AEL}) để so thẳng với ai_kb_entries.market.
ALTER TABLE ai_kb_images ADD COLUMN IF NOT EXISTS tags text[] NOT NULL DEFAULT '{}';
ALTER TABLE ai_kb_images ADD COLUMN IF NOT EXISTS markets text[] NOT NULL DEFAULT '{}';
ALTER TABLE ai_kb_images ADD COLUMN IF NOT EXISTS sort_order integer NOT NULL DEFAULT 0;

-- Ảnh phản hồi khách đã có → tag feedback (chắc chắn). Ảnh sản phẩm cũ để TRỐNG tag: người dùng tự gắn, máy không đoán.
UPDATE ai_kb_images SET tags = ARRAY['feedback'] WHERE product_key IS NOT NULL AND kind = 'feedback' AND tags = '{}';
