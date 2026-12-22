-- Khách hẹn mua sau CHƯA có SĐT cũng ghi (21/12/2026 — Tuân: "tôi nghĩ chưa có sđt cũng log lại luôn, có gắng xin được sđt càng tốt").
ALTER TABLE ai_reservations ALTER COLUMN phone DROP NOT NULL;
-- Hội thoại đã từng được ghi vào tab Khách hẹn: Sale xoá dòng (xoá hẳn) rồi khách nhắn câu khác thì AI không tự ghi lại — chỉ ghi lại khi
-- khách gửi SĐT hoặc chốt ngày hẹn mới (router-support.ts → reservationFor).
ALTER TABLE ai_bot_conversation_state ADD COLUMN IF NOT EXISTS reservation_logged_at timestamptz;
