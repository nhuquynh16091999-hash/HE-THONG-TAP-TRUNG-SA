// ═══════════════════════════════════════════════════════════════════
// COMBO SẢN PHẨM — đọc / ghi kho (bảng product_combos, migration 0020, 21/12/2026). Luật thuần ở product-combo.ts.
// productShops() (product-profile-store.ts) gộp combo vào danh sách món: hồ sơ, ảnh, món của page / camp tự nhận combo.
// ═══════════════════════════════════════════════════════════════════
import { query } from "@/lib/db";
import { ACTIVE_MARKETS, RULES, SHOP2MKT } from "./rules";
import { productKey } from "./product-profile";
import type { ComboPart } from "./product-combo";

export type ComboRow = { key: string; shop: string; name: string; parts: ComboPart[]; updatedBy: string | null; updatedAt: string | null };

export class ComboError extends Error {
    constructor(msg: string, public status = 400) { super(msg); }
}

const toRow = (r: Record<string, unknown>): ComboRow => ({
    key: String(r.product_key), shop: String(r.shop_label).toUpperCase(), name: String(r.name),
    parts: (Array.isArray(r.components) ? r.components : []) as ComboPart[],
    updatedBy: (r.updated_by || null) as string | null, updatedAt: r.updated_at ? String(r.updated_at) : null,
});

/** Mọi combo còn dùng. Bảng chưa có (chưa chạy migration 0020) → không có combo nào, danh sách món POS vẫn chạy. */
export async function listCombos(): Promise<ComboRow[]> {
    try {
        const rows = await query(`SELECT product_key, shop_label, name, components, updated_by, updated_at::text AS updated_at
            FROM product_combos WHERE deleted_at IS NULL ORDER BY name`);
        return rows.map(toRow);
    } catch (e) {
        if (/product_combos.* does not exist/i.test(String(e))) return [];
        throw e;
    }
}

export async function comboByKey(key: string): Promise<ComboRow | null> {
    return (await listCombos()).find((c) => c.key === key) || null;
}

/** Shop tạo được combo: shop của nước đang bán ("AE", "TW"…) kèm tên hiện. */
export function comboShops(): { code: string; label: string }[] {
    const markets = RULES.markets as unknown as Record<string, { display?: string; flag?: string }>;
    return Object.entries(SHOP2MKT).filter(([, m]) => ACTIVE_MARKETS.has(m))
        .map(([shop, m]) => ({ code: shop.toUpperCase(), label: `${markets[m]?.flag || ""} ${markets[m]?.display || m} (${shop})`.trim() }));
}

/** Món lẻ trên POS của một shop — để chọn vào combo. variation_id → "Tên món · mẫu POS". */
export async function shopItems(shop: string): Promise<Map<string, string>> {
    const rows = await query<{ variation_id: string; product_name: string; variation_name: string | null }>(
        `SELECT variation_id, product_name, variation_name FROM product_catalog
          WHERE upper(shop_label) = @shop AND product_name <> '' ORDER BY product_name, variation_name`, { shop: shop.toUpperCase() });
    return new Map(rows.map((r) => [String(r.variation_id), [r.product_name.trim(), (r.variation_name || "").trim()].filter(Boolean).join(" · ")]));
}

/**
 * Tạo combo. Khoá = productKey(shop, tên) như món POS — trùng món POS đang có thì từ chối (posKeys). Combo cùng khoá đã xoá thì dựng
 * lại (món lẻ cũ giữ). Trả khoá.
 */
export async function createCombo(shop: string, name: string, posKeys: Set<string>, actor: string): Promise<string> {
    const s = shop.toUpperCase();
    const key = productKey(s, name.trim());
    if (!key) throw new ComboError("Tên combo không hợp lệ");
    if (posKeys.has(key)) throw new ComboError("Trùng tên một món đang có trên POS — đặt tên khác (vd thêm chữ \"combo\")");
    const rows = await query(`INSERT INTO product_combos (product_key, shop_label, name, created_by, updated_by)
        VALUES (@key, @shop, @name, @actor, @actor)
        ON CONFLICT (product_key) DO UPDATE SET deleted_at = NULL, shop_label = EXCLUDED.shop_label, name = EXCLUDED.name,
            updated_at = now(), updated_by = EXCLUDED.updated_by
        WHERE product_combos.deleted_at IS NOT NULL RETURNING product_key`,
    { key, shop: s, name: name.trim(), actor });
    if (!rows.length) throw new ComboError("Đã có combo tên này");
    return key;
}

export async function saveComboParts(key: string, parts: ComboPart[], actor: string) {
    await query(`UPDATE product_combos SET components = @parts::jsonb, updated_at = now(), updated_by = @actor
        WHERE product_key = @key AND deleted_at IS NULL`, { key, parts: JSON.stringify(parts), actor });
}

/** Bỏ combo (giữ dòng để xem lại). Hồ sơ + ảnh của combo giữ nguyên — tạo lại cùng tên là có lại. */
export async function removeCombo(key: string, actor: string) {
    await query(`UPDATE product_combos SET deleted_at = now(), updated_at = now(), updated_by = @actor
        WHERE product_key = @key AND deleted_at IS NULL`, { key, actor });
}
