-- Chatbot Sỹ Anh — MỘT PAGE NHIỀU KỊCH BẢN (29/12/2026 — Sỹ Anh: "1 page chat tư vấn cho nhiều sản phẩm", "đọc quảng cáo của tao
-- để lấy ad id và gắn kịch bản phù hợp"). Mỗi file "Trả lời nhanh" Pancake tải lên được gắn MỘT sản phẩm (ai_kb_entries.metadata
-- → script_key / script_name). Khách bấm quảng cáo nào → camp → ô sản phẩm của tên camp → kịch bản cùng tên.
-- Bảng này giữ tên từng kịch bản của page + các "tên gọi trong camp" người dùng đã gắn tay (camp đặt tên khác tên kịch bản).
CREATE TABLE IF NOT EXISTS ai_page_scripts (
    page_id    text NOT NULL,
    script_key text NOT NULL,
    name       text NOT NULL DEFAULT '',
    camp_names text NOT NULL DEFAULT '',             -- chữ ở ô sản phẩm của tên camp, cách nhau bằng dấu phẩy
    updated_by text,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (page_id, script_key)
);
-- Kịch bản đang dùng cho hội thoại (quảng cáo khách bấm / khách đã chọn món) — lượt sau không hỏi lại.
ALTER TABLE ai_bot_conversation_state ADD COLUMN IF NOT EXISTS script_key text;
