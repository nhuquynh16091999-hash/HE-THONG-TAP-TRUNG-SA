-- Hồ sơ chi tiết sản phẩm (20/12/2026) — tab Sản phẩm & Kho → bấm một dòng. Người dùng điền / duyệt; hồ sơ ĐÃ DUYỆT được ghép vào mục
-- sản phẩm POS của AI Chatbot (lib/ai-chatbot/kb-sync.ts). product_key do lib/talpha/product-profile.ts → productKey() dựng.
-- Chỉ thêm bảng / cột; ảnh sản phẩm dùng chung bảng ai_kb_images (mã ảnh chung một dãy số với ảnh của page).
CREATE TABLE IF NOT EXISTS product_profiles (
    product_key  text PRIMARY KEY,
    info         jsonb NOT NULL DEFAULT '{}'::jsonb,
    status       text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved')),
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now(),
    updated_by   text,
    approved_at  timestamptz,
    approved_by  text
);

-- Ảnh của SẢN PHẨM (không thuộc riêng page nào): page_id NULL + product_key.
ALTER TABLE ai_kb_images ADD COLUMN IF NOT EXISTS product_key text;
ALTER TABLE ai_kb_images ALTER COLUMN page_id DROP NOT NULL;
ALTER TABLE ai_kb_images DROP CONSTRAINT IF EXISTS ai_kb_images_owner_check;
ALTER TABLE ai_kb_images ADD CONSTRAINT ai_kb_images_owner_check CHECK (page_id IS NOT NULL OR product_key IS NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS ai_kb_images_product_sha_uq ON ai_kb_images (product_key, sha256) WHERE deleted_at IS NULL AND product_key IS NOT NULL;

-- Cùng danh sách PRIVATE_TABLES ở sync/core/pg_view.py.
REVOKE ALL ON product_profiles FROM talpha_readonly, talpha_readonly_market;
