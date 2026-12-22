-- 🧠 AI Chatbot → Chăm khách (22/12/2026 — Tuân: "lập thêm danh sách tỷ lệ chốt đơn cao để chăm lại, ví dụ buổi tối sẽ chúc ngủ ngon,
-- buổi sáng sẽ chúc vui vẻ kèm chào hàng để lấy thiện cảm với khách, biết đâu họ lại trả lời lại"). Chốt: bot tự gửi có trần, chấm mọi
-- hội thoại của page đã chọn, 3 tin: tối · sáng · sáng hôm sau nữa (dashboard-ui/src/lib/ai-chatbot/nurture.ts + nurture-run.ts).
-- Mỗi hội thoại MỘT dòng: điểm + giai đoạn AI chấm ở lần khách / Sale nhắn gần nhất ("mốc"), lịch tin + nhật ký tin của lần im đó.
-- Tin đã gửi nằm ở ai_bot_outbox (khoá "<mốc>#nurture<n>") như mọi tin của module. Bảng riêng → pg_view.py PRIVATE_TABLES.
CREATE TABLE IF NOT EXISTS ai_nurture (
    page_id            text NOT NULL,
    conversation_id    text NOT NULL,
    market             text,
    page_name          text,
    customer_name      text,
    anchor_message_id  text,
    anchor_at          timestamptz,
    conv_updated_at    timestamptz,
    last_customer_at   timestamptz,
    from_ad            boolean NOT NULL DEFAULT false,
    score              int,
    stage              text,
    reason             text,
    missing            text,
    language           text,
    product            text,
    scored_at          timestamptz,
    plan               jsonb NOT NULL DEFAULT '[]'::jsonb,
    steps              jsonb NOT NULL DEFAULT '[]'::jsonb,
    status             text NOT NULL DEFAULT 'watching' CHECK (status IN ('watching', 'active', 'done', 'stopped')),
    stop_reason        text,
    manual_stop        boolean NOT NULL DEFAULT false,
    created_at         timestamptz NOT NULL DEFAULT now(),
    updated_at         timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (page_id, conversation_id)
);
CREATE INDEX IF NOT EXISTS ai_nurture_score_idx ON ai_nurture (score DESC NULLS LAST, updated_at DESC);
