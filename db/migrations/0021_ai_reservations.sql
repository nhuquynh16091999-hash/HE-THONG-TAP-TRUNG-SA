-- Khách hẹn mua sau (21/12/2026 — Tuân: "quay lại chỗ tháng sau mới mua, hỏi thông tin xong thì log lại link page, tên fb, thông tin
-- đặt hàng, dữ liệu hiển thị 1 tab sau tab cài đặt chung để sau này lên lại đơn, sắp xếp thời gian sát nhất để lên đơn nhé, danh sách
-- cho phép xoá, chỉ cần có sđt là log lại được rồi"). AI Chatbot (router.ts) ghi khi khách hẹn mua sau và đã có SĐT (code lấy SĐT từ chữ
-- khách, không qua AI); tên / địa chỉ / số lượng / ngày do AI tóm từ hội thoại. MỖI hội thoại một dòng đang hiện (lượt sau bổ sung phần
-- còn trống). Xoá = xoá HẲN dòng (Tuân: "xoá là bay màu luôn nhé cho nhẹ dữ liệu") — AI chỉ tạo dòng MỚI ở lượt khách vừa gửi SĐT hoặc
-- vừa chốt xong ngày hẹn, nên dòng đã xoá không tự hiện lại khi khách nhắn thêm câu khác. Tab 🧠 AI Chatbot → Khách hẹn (ai-reservations).
CREATE TABLE IF NOT EXISTS ai_reservations (
    id               bigserial PRIMARY KEY,
    page_id          text NOT NULL,
    conversation_id  text NOT NULL,
    market           text,
    page_name        text,
    customer_name    text,          -- tên Facebook của khách (Pancake)
    phone            text NOT NULL,
    contact_name     text,          -- tên khách ghi để nhận hàng
    address          text,
    items            text,          -- số lượng + mẫu ("1 set — July")
    wanted           text,          -- khách nói khi nào muốn nhận / mua (nguyên lời)
    order_date       date,          -- ngày lên đơn / liên hệ lại (sắp xếp tăng dần)
    product          text,          -- món của camp
    turn_message_id  text,
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now(),
    UNIQUE (page_id, conversation_id)
);
CREATE INDEX IF NOT EXISTS ai_reservations_order_date ON ai_reservations (order_date);
