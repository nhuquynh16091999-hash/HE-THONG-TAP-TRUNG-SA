-- Nước của page chọn TAY (30/11/2026) — AI Chatbot → Cài đặt theo page → Tổng quan → "Nước". Nước của page vốn tự gán theo tên camp
-- quảng cáo (NƯỚC/MARKETER/…/TÊN TRANG/…) hoặc đuôi tên page ("… JP"); camp đặt tên lệch quy ước thì page "Chưa gán nước" → AI
-- không có sản phẩm POS / luật lên đơn theo nước, leader không thấy page. market_override có giá trị thì THẮNG luật tự gán: vòng kéo
-- hộp thư (sync/talpha/pancake_inbox_sync.py → save_page) ghi market = COALESCE(market_override, nước tự gán), nên mọi nơi đọc
-- pancake_pages.market (AI Chatbot, tab Tin nhắn, phạm vi leader) tự dùng nước chọn tay. NULL = theo luật tự gán. Chỉ thêm cột.
ALTER TABLE pancake_pages ADD COLUMN IF NOT EXISTS market_override text;
