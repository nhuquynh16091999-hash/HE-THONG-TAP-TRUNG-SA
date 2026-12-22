-- Chăm khách: số lượt khách nhắn (22/12/2026 — Tuân: "các khách chỉ hỏi 1 lần thì bỏ qua đi, đừng liệt kê vào gây nhiễu thông tin").
-- Một lượt = các tin khách liền nhau, chưa ai trả lời xen giữa (nurture.ts → customerTurns). Dưới ai_chatbot.nurture.min_customer_turns thì
-- vòng quét không chấm, tab Chăm khách không liệt kê. NULL = dòng ghi trước bản này — vòng quét đọc lại một lần để đếm, tới lúc đó tab ẩn dòng.
ALTER TABLE ai_nurture ADD COLUMN IF NOT EXISTS customer_turns smallint;
-- Nút xoá ở tab Chăm khách (22/12/2026 — Tuân: "có thêm nút xoá nhé, xoá thì xoá sạch khỏi db luôn"): xoá HẲN dòng ai_nurture; chỉ nhớ LÚC xoá
-- ở trạng thái hội thoại để vòng quét không chấm lại ngay — hội thoại có tin mới sau lúc xoá (khách / Sale nhắn) thì xét lại từ đầu.
ALTER TABLE ai_bot_conversation_state ADD COLUMN IF NOT EXISTS nurture_dismissed_at timestamptz;
