-- ═══════════════════════════════════════════════════════════════════════════════════════
-- 0019 — sổ CẢNH BÁO RỦI RO (Sỹ Anh yêu cầu 22/12/2026: hệ thống agent tự cảnh báo rủi ro kinh doanh, hiện ở mục
-- 🔔 Thông báo). Các agent (dashboard-ui/src/lib/talpha/risk/) quét mỗi giờ; mỗi RỦI RO GỘP một dòng, khoá `key` đứng
-- yên qua các lượt ("delivery:failed:AEL") — lượt sau còn thấy thì cập nhật số, hết thấy thì tự đóng (status 'resolved').
--
-- ack_* = giám đốc bấm "Đã nắm" (kèm ghi chú): cảnh báo vẫn mở nhưng xếp xuống dưới. Rủi ro NẶNG LÊN (mức tăng) hoặc
-- quay lại sau khi đã đóng thì ack bị xoá để nó nổi lên lại. severity / status kiểu text, không CHECK, để thêm mức mới
-- khỏi sửa bảng. risk_alert_runs = nhật ký từng lượt quét (agent nào tìm được gì, nguồn nào không đọc được).
-- ═══════════════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS risk_alerts (
    key            text        PRIMARY KEY,
    agent          text        NOT NULL,               -- system · ads · orders · delivery · cod · inventory · profit
    severity       text        NOT NULL,               -- critical · warning · info
    market         text,                               -- mã nước (TW, SG…); NULL = cả công ty
    title          text        NOT NULL,
    detail         text        NOT NULL DEFAULT '',
    action         text        NOT NULL DEFAULT '',
    tab            text,                               -- tab mở ra để xử lý (id ở nav-config.ts)
    tab_query      text,
    money_vnd      double precision,                   -- tiền đang nằm trong rủi ro (ước, VND)
    status         text        NOT NULL DEFAULT 'open',   -- open · resolved
    first_seen_at  timestamptz NOT NULL DEFAULT now(),    -- lần đầu thấy của ĐỢT đang mở
    last_seen_at   timestamptz NOT NULL DEFAULT now(),
    resolved_at    timestamptz,
    seen_count     integer     NOT NULL DEFAULT 1,
    ack_at         timestamptz,
    ack_by         text,                               -- users.id
    ack_by_name    text,
    ack_note       text        NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS risk_alerts_status_idx ON risk_alerts (status, last_seen_at DESC);

CREATE TABLE IF NOT EXISTS risk_alert_runs (
    id           bigserial   PRIMARY KEY,
    started_at   timestamptz NOT NULL DEFAULT now(),
    finished_at  timestamptz,
    triggered_by text        NOT NULL DEFAULT '',      -- 'lịch' hoặc tên người bấm "Quét ngay"
    ok           boolean,
    summary      jsonb                                 -- { agents: [...], open, opened, resolved, sources_failed }
);

-- Bảng riêng (tiền COD, lãi lỗ, tên người chạy) — hai vai chỉ đọc không được thấy. Cùng danh sách PRIVATE_TABLES ở
-- sync/core/pg_view.py.
REVOKE ALL ON risk_alerts, risk_alert_runs FROM talpha_readonly, talpha_readonly_market;
