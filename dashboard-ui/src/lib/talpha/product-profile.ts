// ═══════════════════════════════════════════════════════════════════
// HỒ SƠ SẢN PHẨM (20/12/2026) — phần THUẦN, có test. Tab Sản phẩm & Kho → bấm một dòng; hồ sơ đã duyệt là dữ liệu đầu vào
// cho AI Chatbot (kb-pos.ts → productToKb).
//
// productKey(): một món = một khoá. Đài / Sing / Nhật chung bảng mã 3 số ("011", "011-ATTL birth month set" → "011"); shop không
// đặt tên theo mã (UAE, Saudi, VN) thì khoá kèm shop, vì CÙNG TÊN LÀ MÓN KHÁC: "Jewelry - 01" ở UAE là vòng hạt thuỷ tinh,
// ở Saudi là bộ ngọc trai. UAE LDP bán hàng của kho UAE nên dùng chung khoá (talpha_rules.json → product_profiles.shop_groups).
// ═══════════════════════════════════════════════════════════════════
import { RULES } from "./rules";
import { CODE_IN_NAME_BY_SHOP, nameKey } from "./product-key";

type ProfileRules = { shop_groups?: Record<string, string>; landing_hosts?: string[]; image_hosts?: string[] };
export const PROFILE_RULES = ((RULES as unknown as { product_profiles?: ProfileRules }).product_profiles || {}) as ProfileRules;

export function productKey(shopLabel: string, name: string): string {
    const shop = String(shopLabel || "").toUpperCase();
    const n = nameKey(String(name || "")).replace(/\s+/g, " ");
    if (!n) return "";
    if (CODE_IN_NAME_BY_SHOP[shop] === false) return `${PROFILE_RULES.shop_groups?.[shop] || shop}:${n}`;
    const code = n.match(/^(\d{3})(?!\d)/);
    return code ? code[1] : n;
}

export * from "./product-profile-fields";

// ─── Đọc ghi chú đơn landing ─────────────────────────────────────────

/** Combo khách chọn trong ghi chú đơn — CHỈ lấy dòng có dạng combo + giá, không lấy phần khác (tên, SĐT, địa chỉ khách). */
export function comboFromNote(note: string): string | null {
    const pkg = note.match(/Package:\s*([^|\n]{3,120})/);
    const raw = pkg?.[1] || note.match(/(?:radio_input|checkbox_group|select_input)[\w]*:\s*\[?\s*((?:combo\s*)?\d+\s*gói[^\]\n|]{3,100})/i)?.[1];
    if (!raw || !/(\d\s*k\b|\d\s*đ|AED|SAR|SGD|NT\$|¥|TWD|JPY)/i.test(raw)) return null;
    return raw.replace(/\s+/g, " ").replace(/\s*\(\s*$/, "").replace(/[,\s]+$/, "").trim();
}

/** Tên món trên landing page (đơn có thể bán dưới tên khác với mã kho — "chạy A ship B"). */
export function landingProductFromNote(note: string): string | null {
    const m = note.match(/Product:\s*([^|\n]{3,100})/);
    return m ? m[1].replace(/[,\s]+$/, "").trim() : null;
}

/** Link landing (bỏ tham số) nếu thuộc tên miền của mình; link lạ → null. */
export function landingFromNote(note: string): string | null {
    const m = note.match(/https?:\/\/[^\s,]+/g) || [];
    for (const u of m) {
        const ok = ownLandingUrl(u);
        if (ok) return ok;
    }
    return null;
}
export function ownLandingUrl(url: string): string | null {
    try {
        const u = new URL(url);
        const host = u.hostname.toLowerCase().replace(/^www\./, "");
        if (u.protocol !== "https:" || u.port || u.username || !(PROFILE_RULES.landing_hosts || []).includes(host) || u.pathname.length < 2) return null;
        return `https://www.${host}${u.pathname}`;
    } catch { return null; }
}
export function ownImageUrl(url: string): boolean {
    try {
        const u = new URL(url);
        return u.protocol === "https:" && !u.port && !u.username && (PROFILE_RULES.image_hosts || []).includes(u.hostname.toLowerCase());
    } catch { return false; }
}
/** Ảnh trong mã nguồn landing page (chỉ máy chủ ảnh cho phép), bỏ trùng. */
export function imagesFromHtml(html: string, max = 60): string[] {
    const found = html.match(/https?:\/\/[^\s"'()\\&<>]+?\.(?:jpe?g|png|webp)/gi) || [];
    return [...new Set(found)].filter(ownImageUrl).slice(0, max);
}
