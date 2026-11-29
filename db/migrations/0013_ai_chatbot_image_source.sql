-- AI Chatbot — ảnh TỰ HỌC từ tin chào hàng của page (29/11/2026). Page thường có sẵn tin chào hàng (POS / Botcake / sale gửi) kèm
-- ảnh sản phẩm, lặp lại ở rất nhiều hội thoại (pancake_messages.attachments). Việc "Học từ tin nhắn" (kb-chat-sync.ts) tải các ảnh
-- đó về ai_kb_images để AI gửi khi khách hỏi xem ảnh. `source_ref` = "pancake_chat_img:<url ảnh>" — ảnh nào đã học rồi (kể cả người
-- dùng đã XOÁ, deleted_at) thì không tải / thêm lại. Chỉ thêm cột + index.
ALTER TABLE ai_kb_images ADD COLUMN IF NOT EXISTS source_ref text;
CREATE INDEX IF NOT EXISTS ai_kb_images_source_idx ON ai_kb_images (page_id, source_ref) WHERE source_ref IS NOT NULL;
