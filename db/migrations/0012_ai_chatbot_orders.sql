-- AI Chatbot — LÊN ĐƠN (29/11/2026): đơn nháp AI đang hỏi khách (sản phẩm, tên, SĐT, địa chỉ) → khách xác nhận → AI tạo đơn POS
-- (trạng thái "Mới", Sale kiểm tra). Mỗi hội thoại tối đa MỘT đơn đang làm (collecting / confirming / creating). Tạo đơn POS chỉ một
-- lần: confirming → creating giữ chỗ (UPDATE … WHERE status = 'confirming') rồi mới gọi POS. Chỉ thêm bảng.
CREATE TABLE IF NOT EXISTS ai_order_drafts (
    id               bigserial PRIMARY KEY,
    page_id          text NOT NULL,
    conversation_id  text NOT NULL,
    market           text,
    status           text NOT NULL CHECK (status IN ('collecting', 'confirming', 'creating', 'created', 'simulated', 'failed', 'unknown',
                                                     'cancelled', 'handed_off')),
    draft            jsonb NOT NULL DEFAULT '{}'::jsonb,   -- sản phẩm, giá combo, tên, SĐT, địa chỉ từng phần, chỗ nghi sai, mã địa lý VN, số lượt
    pos_order_id     text,
    error            text,
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ai_order_drafts_active_uq ON ai_order_drafts (page_id, conversation_id)
    WHERE status IN ('collecting', 'confirming', 'creating');
CREATE INDEX IF NOT EXISTS ai_order_drafts_page_idx ON ai_order_drafts (page_id, created_at DESC);

-- Tên, SĐT, địa chỉ khách — vai chỉ đọc (/api/query, "Hỏi AI") không đọc được.
REVOKE ALL ON ai_order_drafts FROM talpha_readonly, talpha_readonly_market;
