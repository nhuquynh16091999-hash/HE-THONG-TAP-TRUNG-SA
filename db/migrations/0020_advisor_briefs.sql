-- 0020 — sổ BẢN THAM MƯU của Quân sư (Sỹ Anh yêu cầu 22/12/2026: "làm quân sư… đưa ra các định hướng, kế hoạch phát triển,
-- nhiệm vụ hằng ngày để tham khảo"). Mỗi lần lập là MỘT dòng mới (một ngày có thể lập lại nhiều lần — màn hiện bản mới nhất
-- của ngày). `content` = bản tham mưu (lib/talpha/advisor/brief.ts → Brief); `task_state` = việc nào đã tích xong
-- ({ "<id việc>": { "done_at", "by" } }); `digest` = bản tóm số đã đưa cho AI, giữ lại để soát AI nói có đúng số không.
CREATE TABLE IF NOT EXISTS advisor_briefs (
    id           bigserial   PRIMARY KEY,
    brief_date   date        NOT NULL,                 -- ngày giờ Việt Nam
    created_at   timestamptz NOT NULL DEFAULT now(),
    triggered_by text        NOT NULL DEFAULT '',      -- 'lịch' hoặc tên người bấm "Lập lại"
    source       text        NOT NULL DEFAULT 'ai',    -- 'ai' | 'rule' (bản dự phòng dựng bằng luật khi AI không dùng được)
    model        text,
    note         text        NOT NULL DEFAULT '',      -- lý do rơi về bản dự phòng, nguồn thiếu…
    content      jsonb       NOT NULL,
    task_state   jsonb       NOT NULL DEFAULT '{}'::jsonb,
    digest       jsonb
);
CREATE INDEX IF NOT EXISTS advisor_briefs_date_idx ON advisor_briefs (brief_date DESC, id DESC);

-- Bảng riêng (lãi lỗ, tiền COD, tên người chạy) — hai vai chỉ đọc không được thấy. Cùng PRIVATE_TABLES ở sync/core/pg_view.py.
REVOKE ALL ON advisor_briefs FROM talpha_readonly, talpha_readonly_market;
