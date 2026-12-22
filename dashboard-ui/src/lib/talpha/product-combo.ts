// ═══════════════════════════════════════════════════════════════════
// COMBO SẢN PHẨM — luật thuần (21/12/2026, Tuân: "tạm thêm 1 sản phẩm là combo, ví dụ Birthstone - combo, nếu chọn sp là combo thì sẽ
// chọn các sp trong combo, sau này lên đơn sẽ lên các sp trong combo … vì sp ở kho của tôi là sp lẻ").
// Combo chỉ có trên dashboard (bảng product_combos, migration 0020): là một món có hồ sơ + ảnh cho AI Chatbot; món lẻ trên POS
// trong combo để sau này lên đơn POS tách combo thành món lẻ. Đọc / ghi kho ở product-combo-store.ts.
// ═══════════════════════════════════════════════════════════════════

/** Một món lẻ trên POS trong combo. variant: mẫu áp dụng ("January") — rỗng = mọi mẫu. */
export type ComboPart = { variation_id: string; name: string; qty: number; variant: string };

export const COMBO_NAME_MAX = 80;
export const COMBO_PARTS_MAX = 60;
const QTY_MAX = 20;
const VARIANT_MAX = 40;

/** Khoá so mẫu: bỏ dấu, hoa thường, khoảng trắng ("Tháng 1" ≈ "thang  1"). */
export const variantKey = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/\s+/g, " ").trim();

/** Tên combo hợp lệ → null, không thì câu báo lỗi. */
export function comboNameError(name: string): string | null {
    const n = name.trim();
    if (n.length < 2) return "Đặt tên combo (ít nhất 2 ký tự)";
    if (n.length > COMBO_NAME_MAX) return `Tên combo tối đa ${COMBO_NAME_MAX} ký tự`;
    return null;
}

/**
 * Món lẻ người dùng gửi → danh sách sạch. items: món lẻ chọn được (variation_id → tên, món POS của đúng shop combo). Món lạ bị bỏ;
 * số lượng 1…20 (số lẻ làm tròn xuống); cùng món + cùng mẫu gộp số lượng; tối đa 60 dòng.
 */
export function sanitizeParts(raw: unknown, items: Map<string, string>): ComboPart[] {
    const out = new Map<string, ComboPart>();
    for (const r of Array.isArray(raw) ? raw : []) {
        if (!r || typeof r !== "object") continue;
        const v = r as Record<string, unknown>;
        const id = String(v.variation_id || "").trim();
        const name = items.get(id);
        if (!name) continue;
        const qty = Math.min(QTY_MAX, Math.max(1, Math.floor(Number(v.qty) || 1)));
        const variant = String(v.variant || "").replace(/\s+/g, " ").trim().slice(0, VARIANT_MAX);
        const k = `${id}|${variantKey(variant)}`;
        const prev = out.get(k);
        if (prev) prev.qty = Math.min(QTY_MAX, prev.qty + qty);
        else if (out.size < COMBO_PARTS_MAX) out.set(k, { variation_id: id, name, qty, variant });
    }
    return [...out.values()];
}

/** Các mẫu khai trong combo (theo thứ tự nhập, không trùng). */
export function comboVariants(parts: ComboPart[]): string[] {
    const seen = new Map<string, string>();
    for (const p of parts) if (p.variant && !seen.has(variantKey(p.variant))) seen.set(variantKey(p.variant), p.variant);
    return [...seen.values()];
}

/**
 * Lên đơn N combo mẫu `variant` → món lẻ POS × số lượng. Món không ghi mẫu luôn có; món của mẫu khác bỏ. Combo có khai mẫu mà
 * không nói mẫu nào / mẫu không có → null (không đoán — hỏi lại khách hoặc chuyển Sale). Combo chưa có món lẻ → null.
 */
export function partsForOrder(parts: ComboPart[], variant: string | null, count: number): { variation_id: string; qty: number }[] | null {
    if (!parts.length || !(count >= 1)) return null;
    const variants = comboVariants(parts);
    const want = variantKey(variant || "");
    if (variants.length && !variants.some((v) => variantKey(v) === want)) return null;
    const lines = new Map<string, number>();
    for (const p of parts) {
        if (p.variant && variantKey(p.variant) !== want) continue;
        lines.set(p.variation_id, (lines.get(p.variation_id) || 0) + p.qty * Math.floor(count));
    }
    return lines.size ? [...lines].map(([variation_id, qty]) => ({ variation_id, qty })) : null;
}
