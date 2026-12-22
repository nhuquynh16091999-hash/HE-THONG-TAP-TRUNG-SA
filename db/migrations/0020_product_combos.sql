-- Combo sản phẩm chỉ có trên dashboard (21/12/2026 — Tuân: "tạm thêm 1 sản phẩm là combo, ví dụ Birthstone - combo … sp ở kho của tôi
-- là sp lẻ"). Combo là một MÓN trong danh sách sản phẩm (lib/talpha/product-profile-store.ts → productShops gộp vào): có hồ sơ, ảnh, chọn
-- được cho page / camp của AI Chatbot. KHÔNG có trên POS — báo cáo, giá vốn, kho vẫn theo món lẻ. components: các món lẻ trên POS
-- trong combo [{variation_id, name, qty, variant}] — variant = mẫu áp dụng ("January"), rỗng = mọi mẫu; để sau này lên đơn POS tách
-- combo thành món lẻ. Khoá = productKey(shop, tên) — cùng cách khoá món POS, không được trùng món có sẵn.
CREATE TABLE IF NOT EXISTS product_combos (
    product_key text PRIMARY KEY,
    shop_label  text NOT NULL,
    name        text NOT NULL,
    components  jsonb NOT NULL DEFAULT '[]'::jsonb,
    created_by  text,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_by  text,
    updated_at  timestamptz NOT NULL DEFAULT now(),
    deleted_at  timestamptz
);
