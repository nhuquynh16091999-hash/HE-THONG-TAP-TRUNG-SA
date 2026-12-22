-- Chatbot Sỹ Anh (22/12/2026) — AI chat thay Botcake, dùng chung bộ máy AI Chatbot (0009 → 0017). Chỉ thêm bảng mới.
--   sale_queue        : Hàng chờ sale — mọi hội thoại AI chuyển người (lib/ai-chatbot/store-sale-queue.ts).
--   ai_bot_followups  : lịch nhắc khách chưa chốt — một dòng / hội thoại (lib/ai-chatbot/followup.ts).
--   ai_bot_comments   : bình luận đã trả lời — mỗi khách một lần / bài viết (lib/ai-chatbot/comments.ts).
-- Luật chat chung + công tắc từng page KHÔNG cần bảng mới: ai_bot_settings.settings và ai_bot_pages.settings (jsonb).

CREATE TABLE IF NOT EXISTS sale_queue (
    id               bigserial PRIMARY KEY,
    page_id          text NOT NULL,
    conversation_id  text NOT NULL,
    market           text,
    customer_name    text,
    status           text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'claimed', 'done')),
    reason           text NOT NULL,
    customer_text    text NOT NULL DEFAULT '',
    draft            text,                     -- câu AI soạn dở (chưa gửi) — sale chép dùng được
    note             text,                     -- thông tin đơn khách đã đưa
    mode             text,
    hits             int NOT NULL DEFAULT 1,   -- số lần khách nhắn mà AI phải chuyển sale
    claimed_by       text,
    claimed_at       timestamptz,
    closed_by        text,
    closed_at        timestamptz,
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS sale_queue_active_uq ON sale_queue (page_id, conversation_id) WHERE status IN ('open', 'claimed');
CREATE INDEX IF NOT EXISTS sale_queue_status_idx ON sale_queue (status, created_at DESC);

CREATE TABLE IF NOT EXISTS ai_bot_followups (
    page_id          text NOT NULL,
    conversation_id  text NOT NULL,
    turn_message_id  text NOT NULL,            -- tin cuối của khách mà lịch này tính từ đó
    anchor_at        timestamptz NOT NULL,     -- giờ của tin đó (cửa sổ 24 giờ của Facebook)
    step             int NOT NULL DEFAULT 0,   -- đã nhắc mấy lần
    next_at          timestamptz,
    status           text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'done', 'stopped')),
    stop_reason      text,
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (page_id, conversation_id)
);
CREATE INDEX IF NOT EXISTS ai_bot_followups_due_idx ON ai_bot_followups (next_at) WHERE status = 'waiting';

CREATE TABLE IF NOT EXISTS ai_bot_comments (
    page_id          text NOT NULL,
    post_id          text NOT NULL,
    from_id          text NOT NULL,
    comment_id       text NOT NULL,
    conversation_id  text NOT NULL,
    customer_name    text,
    comment_text     text NOT NULL DEFAULT '',
    public_text      text,
    public_status    text,                     -- sent | failed | unknown | skipped
    private_text     text,
    private_status   text,
    error            text,
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (page_id, post_id, from_id)
);
CREATE INDEX IF NOT EXISTS ai_bot_comments_page_idx ON ai_bot_comments (page_id, created_at DESC);

-- Nội dung khách nhắn = dữ liệu riêng: vai chỉ-đọc của "Hỏi AI" không được xem (cùng danh sách PRIVATE_TABLES ở sync/core/pg_view.py).
REVOKE ALL ON sale_queue, ai_bot_followups, ai_bot_comments FROM talpha_readonly, talpha_readonly_market;
