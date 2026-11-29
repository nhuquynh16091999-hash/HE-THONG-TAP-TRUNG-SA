-- Mã bưu chính theo địa chỉ (29/11/2026) — để AI lên đơn TỰ TRA mã bưu chính từ địa chỉ khách đưa (khách thường không nhớ mã) và soát
-- mã khách gõ có khớp tỉnh / thành phố không. Nguồn Nhật: file chính thức của Japan Post (KEN_ALL_ROME — chữ Nhật + chữ Latin, ~125
-- nghìn dòng, cập nhật khoảng một năm một lần), dashboard tự tải và làm mới (lib/ai-chatbot/postal-store.ts; đường dẫn ở
-- talpha_rules.json → ai_chatbot.postal_sources). Nạp lại = tải + soát xong mới thay cả bộ của nước đó trong MỘT transaction — tải
-- hỏng thì bộ cũ còn nguyên. Dữ liệu công khai, không có thông tin khách → không thuộc PRIVATE_TABLES. Chỉ thêm bảng.
CREATE TABLE IF NOT EXISTS postal_codes (
    country    text NOT NULL,          -- mã shop_label của nước (JP)
    post_code  text NOT NULL,          -- chỉ chữ số (Nhật: 7 số)
    pref_key   text NOT NULL,          -- khoá tỉnh để lọc: chữ Latin đã chuẩn hoá ("nara", "tokyo", "hokkaido")
    pref_ja    text NOT NULL,
    city_ja    text NOT NULL,
    town_ja    text NOT NULL,
    pref_en    text NOT NULL,
    city_en    text NOT NULL,
    town_en    text NOT NULL
);
CREATE INDEX IF NOT EXISTS postal_codes_pref_idx ON postal_codes (country, pref_key);
CREATE INDEX IF NOT EXISTS postal_codes_pref_ja_idx ON postal_codes (country, pref_ja);
CREATE INDEX IF NOT EXISTS postal_codes_code_idx ON postal_codes (country, post_code);

-- Sổ nạp: mỗi nước một dòng — lần nạp gần nhất, số dòng, lỗi lần thử gần nhất, đang có tiến trình nào nạp không (started_at).
CREATE TABLE IF NOT EXISTS postal_code_loads (
    country     text PRIMARY KEY,
    loaded_at   timestamptz,
    row_count   integer NOT NULL DEFAULT 0,
    source      text,
    started_at  timestamptz,
    checked_at  timestamptz,
    error       text
);
