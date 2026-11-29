-- AI Chatbot — CHỌN page để quản lý (29/11/2026). Trước đây (0010) mọi page trong hộp thư Pancake tự được xét + hiện hết ở
-- Cài đặt AI → nhiều page rác. Nay: chỉ page ĐÃ CHỌN mới hiện ở "Cài đặt theo page" và mới được AI quét / trả lời; page chưa
-- chọn thì bỏ qua. "Xoá page" = bỏ chọn (selected = false) — kiến thức, nhật ký của page GIỮ NGUYÊN, chọn lại là có lại.
-- Chỉ thêm cột + nới ràng buộc loại kiến thức; không xoá dữ liệu.

ALTER TABLE ai_bot_pages ADD COLUMN IF NOT EXISTS selected    boolean NOT NULL DEFAULT false;
ALTER TABLE ai_bot_pages ADD COLUMN IF NOT EXISTS selected_at timestamptz;
ALTER TABLE ai_bot_pages ADD COLUMN IF NOT EXISTS selected_by text;

-- Giữ đúng page đang dùng khi chuyển sang kiểu chọn:
--   • page bật tay ('on') hoặc AI đã xử lý tin trong 14 ngày → CHỌN, giữ chế độ (AI vẫn chạy như trước);
--   • page đã có kiến thức riêng (trả lời nhanh / học từ tin nhắn / nhập tay) mà chưa dùng → CHỌN nhưng TẮT (người dùng tự bật).
-- Page còn lại: không chọn → ẩn, AI bỏ qua.
WITH used AS (
    SELECT page_id FROM ai_bot_pages WHERE mode = 'on'
    UNION
    SELECT page_id FROM ai_bot_runs WHERE created_at > now() - interval '14 days'
), kb AS (
    SELECT DISTINCT page_id FROM ai_kb_entries WHERE scope = 'page' AND page_id IS NOT NULL AND deleted_at IS NULL
), pick AS (
    SELECT page_id, true AS in_use FROM used
    UNION ALL
    SELECT page_id, false FROM kb WHERE page_id NOT IN (SELECT page_id FROM used)
)
INSERT INTO ai_bot_pages (page_id, mode, selected, selected_at, selected_by)
SELECT page_id, CASE WHEN in_use THEN 'auto' ELSE 'off' END, true, now(), 'migration 0011' FROM pick
ON CONFLICT (page_id) DO UPDATE SET
    selected = true, selected_at = now(), selected_by = 'migration 0011',
    mode = CASE WHEN EXCLUDED.mode = 'off' THEN 'off' ELSE ai_bot_pages.mode END;

-- Loại kiến thức "Hướng dẫn sử dụng" (guide).
ALTER TABLE ai_kb_entries DROP CONSTRAINT IF EXISTS ai_kb_entries_kind_check;
ALTER TABLE ai_kb_entries ADD CONSTRAINT ai_kb_entries_kind_check
    CHECK (kind IN ('product', 'service', 'policy', 'guide', 'faq', 'page_info', 'pos_rule', 'document'));

-- ─── Cài đặt RIÊNG từng page (phủ lên cài đặt chung — lib/ai-chatbot/settings.ts → applyPageSettings) ───
-- Chế độ thử / gửi thật, giọng (xưng hô, ngôn ngữ, lời chào, câu kết, emoji), giờ AI làm việc, câu báo khách khi chuyển Sale,
-- tag, chủ đề không trả lời, luật gửi ảnh. Khoá không có = theo cài đặt chung.
ALTER TABLE ai_bot_pages ADD COLUMN IF NOT EXISTS settings jsonb NOT NULL DEFAULT '{}'::jsonb;

-- ─── Ảnh của page: ảnh sản phẩm + ảnh phản hồi của khách ───
-- Gắn với một mục kiến thức (entry_id) thì AI được gửi khi trả lời bằng mục đó; ảnh phản hồi không gắn = ảnh chung của page.
-- File lưu ngay trong kho (bytea, ≤ 3 MB / ảnh) — gửi thì tải lên Pancake (upload_contents) rồi gửi content_ids.
CREATE TABLE IF NOT EXISTS ai_kb_images (
    id          bigserial PRIMARY KEY,
    page_id     text NOT NULL,
    entry_id    bigint,
    kind        text NOT NULL CHECK (kind IN ('product', 'feedback')),
    title       text NOT NULL DEFAULT '',
    mime        text NOT NULL CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp', 'image/gif')),
    bytes       bytea NOT NULL,
    size        integer NOT NULL,
    sha256      text NOT NULL,
    enabled     boolean NOT NULL DEFAULT true,
    created_at  timestamptz NOT NULL DEFAULT now(),
    created_by  text,
    updated_at  timestamptz NOT NULL DEFAULT now(),
    updated_by  text,
    deleted_at  timestamptz
);
CREATE INDEX IF NOT EXISTS ai_kb_images_page_idx ON ai_kb_images (page_id) WHERE deleted_at IS NULL;
-- Một ảnh (cùng nội dung) chỉ một lần trong một page.
CREATE UNIQUE INDEX IF NOT EXISTS ai_kb_images_page_sha_uq ON ai_kb_images (page_id, sha256) WHERE deleted_at IS NULL;

-- Ảnh AI đã gửi / định gửi (shadow) ở mỗi lượt — Nhật ký AI hiện.
ALTER TABLE ai_bot_runs ADD COLUMN IF NOT EXISTS image_ids bigint[];

-- ─── Bộ câu hỏi mẫu (Chạy thử theo page): sửa kiến thức xong chạy lại cả bộ, xem câu nào trả lời khác đi ───
CREATE TABLE IF NOT EXISTS ai_test_cases (
    id           bigserial PRIMARY KEY,
    page_id      text NOT NULL,
    question     text NOT NULL,
    note         text,
    last_result  jsonb,
    last_run_at  timestamptz,
    created_at   timestamptz NOT NULL DEFAULT now(),
    created_by   text,
    deleted_at   timestamptz
);
CREATE INDEX IF NOT EXISTS ai_test_cases_page_idx ON ai_test_cases (page_id) WHERE deleted_at IS NULL;

-- ─── Bỏ sổ luật POS (29/11/2026 — user: chỉ cần có dữ liệu là được) ───
-- Hai luật mặc định chặn AI trả lời tin ĐẦU TIÊN và câu hỏi GIÁ. Tắt (không xoá — bật lại được bằng SQL). AI vẫn chờ
-- pos_grace_seconds rồi đọc lại hội thoại: POS / Botcake / Sale đã trả lời thì im.
UPDATE ai_bot_pos_rules SET enabled = false, updated_at = now(), updated_by = 'migration 0011' WHERE enabled;

REVOKE ALL ON ai_kb_images, ai_test_cases FROM talpha_readonly, talpha_readonly_market;
