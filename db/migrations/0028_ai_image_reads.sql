-- 🧠 AI Chatbot → ĐỌC ẢNH KHÁCH GỬI (31/12/2026 — Tuân: "chatbot k đọc được ảnh … làm sao để đọc được là được"; khách gửi hoá đơn
-- 7-11 để báo cửa hàng nhận hàng mà AI chỉ thấy "[ảnh/tệp]"). Model nhìn ảnh (talpha_rules.json → ai_chatbot.vision) tả ảnh + chép chữ
-- trong ảnh; chữ đó vào lời nhắc AI (phân loại, trả lời, lên đơn, điền đơn POS) và tin báo Sale (lib/ai-chatbot/image-read*.ts).
-- Mỗi tin có ảnh của khách MỘT dòng: lần đọc hội thoại sau lấy lại, không gọi AI lần nữa. text = '' là đã xét mà không đọc được gì
-- (ảnh không đúng định dạng / quá lớn / không có gì đáng chép) — không thử lại. Chữ có thể chứa tên, SĐT, địa chỉ khách → PRIVATE_TABLES.
CREATE TABLE IF NOT EXISTS ai_image_reads (
    page_id         text NOT NULL,
    conversation_id text NOT NULL,
    message_id      text NOT NULL,
    urls            text[] NOT NULL DEFAULT '{}',   -- ảnh đã đưa model (đường dẫn Pancake)
    text            text NOT NULL DEFAULT '',
    provider        text,
    model           text,
    read_at         timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (page_id, message_id)
);
CREATE INDEX IF NOT EXISTS ai_image_reads_conv_idx ON ai_image_reads (page_id, conversation_id);

-- Chữ trong ảnh khách = dữ liệu riêng: vai chỉ-đọc của "Hỏi AI" không được xem (cùng danh sách PRIVATE_TABLES ở sync/core/pg_view.py).
REVOKE ALL ON ai_image_reads FROM talpha_readonly, talpha_readonly_market;
