-- 🧠 AI Chatbot → ĐIỀN ĐƠN POS tạo từ chat (22/12/2026 — Tuân: "khi có sđt thì pos tự tạo đơn mới luôn nhưng chưa đủ thông tin, AI có thể
-- update đủ thông tin k (không cần sản phẩm nhé)" → "làm luôn tự động" · "chọn Marketer luôn nhé"). dashboard-ui/src/lib/ai-chatbot/pos-fill.ts
-- + pos-fill-run.ts. Mỗi đơn POS MỘT dòng: lần xét gần nhất — chờ (khách chưa gửi đủ địa chỉ) / thử (chế độ thử, điều sẽ ghi) / đã ghi /
-- bỏ (Sale tự làm, đơn đổi) / lỗi (POS từ chối, lưu lệch). Có địa chỉ + tên người nhận khách gõ → bảng riêng (pg_view.py PRIVATE_TABLES).
CREATE TABLE IF NOT EXISTS ai_pos_fills (
    market            text NOT NULL,
    pos_order_id      text NOT NULL,
    page_id           text NOT NULL,
    conversation_id   text,
    customer_name     text,
    status            text NOT NULL CHECK (status IN ('waiting', 'shadow', 'filled', 'skipped', 'failed')),
    detail            text,
    address           text,
    recipient         text,
    geo               text,
    marketer          text,
    seen_message_id   text,
    tries             int NOT NULL DEFAULT 0,
    checked_at        timestamptz,
    created_at        timestamptz NOT NULL DEFAULT now(),
    updated_at        timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (market, pos_order_id)
);
CREATE INDEX IF NOT EXISTS ai_pos_fills_page_idx ON ai_pos_fills (page_id, updated_at DESC);
