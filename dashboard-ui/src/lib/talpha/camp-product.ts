/**
 * SẢN PHẨM CHẠY TRÊN CAMP — đọc từ tên camp (Sỹ Anh 19/12/2026: "tao đang chạy A ship B, trên camp bán 1 sản phẩm nhưng
 * ship 1 sp bất kì trong kho"). Hàng trong đơn là món SHIP RA, không nói được camp bán món A giao tốt hay kém: đo tháng 12,
 * camp UAE LDP "THÁNH GIÁ 2" ship 7 mã khác nhau (Jewelry - 07: 51 đơn, 04: 28, 03: 27…).
 *
 * Ô sản phẩm = ô ngay sau marketer, bỏ qua ô tệp khách nếu có: "UAE LDP/THÁI/PHI/SET 9/…" và "UAE/LOC/Jewelry - 05/…".
 *
 * Hàm thuần (chỉ đọc RULES) — để test được.
 */
import { CAMP_MARKETS, RULES, marketTokenIndex, normAudience, normCampMarketer, parseProductCode } from "./rules";
import { CODE_IN_NAME_BY_SHOP, productCodeName, type ProductRef } from "./product-key";

/** Khoá gộp các kiểu gõ của cùng một món: bỏ dấu, dấu câu, chữ "vòng", số 0 đứng trước ("VÒNG THÁNH GIÁ 03" = "THÁNH GIÁ 3"). */
export function campProductKey(s: string): string {
    const words = s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/Đ/g, "D")
        .split(/[^A-Z0-9]+/).filter(Boolean).map((w) => w.replace(/^0+(?=\d)/, ""));
    const kept = words.filter((w) => w !== "VONG");
    return (kept.length ? kept : words).join("");
}

const ALIASES: Record<string, string> = Object.fromEntries(
    Object.entries((RULES as unknown as { camp_product_aliases?: Record<string, string> }).camp_product_aliases || {})
        .filter(([k]) => !k.startsWith("_")).map(([k, v]) => [campProductKey(k), v]));

/** Chữ ở ô sản phẩm của tên camp. null = không phải tên camp đúng kiểu (không thấy marketer, thiếu ô). */
export function campProductText(campaign?: string | null): string | null {
    const p = String(campaign || "").split("/").map((x) => x.normalize("NFC").replace(/\s+/g, " ").trim());
    const mi = marketTokenIndex(p);
    const k = mi >= 0 && normCampMarketer(p[mi + 1]) ? mi + 1 : p.findIndex((x) => normCampMarketer(x));
    if (k < 0) return null;
    const i = normAudience(p[k + 1]) ? k + 2 : k + 1;
    if (!p[i]) return null;
    // "TEST" = chưa có mã: tách theo trang, không dồn mọi món thử vào một dòng.
    return p[i].toUpperCase() === "TEST" && p[i + 1] ? `TEST · ${p[i + 1]}` : p[i];
}

/**
 * Chữ ở ô TRANG (tên page) của tên camp — ô ngay sau ô sản phẩm: "UAE MESS/TUÂN/PHI/SET 9/Marikit Gold UAE/19-12" → "Marikit Gold UAE".
 * null = không đúng kiểu, hoặc ô đó là ngày (camp thiếu ô trang).
 */
export function campPageText(campaign?: string | null): string | null {
    const p = String(campaign || "").split("/").map((x) => x.normalize("NFC").replace(/\s+/g, " ").trim());
    const mi = marketTokenIndex(p);
    const k = mi >= 0 && normCampMarketer(p[mi + 1]) ? mi + 1 : p.findIndex((x) => normCampMarketer(x));
    if (k < 0) return null;
    const i = (normAudience(p[k + 1]) ? k + 2 : k + 1) + 1;
    const v = p[i] || "";
    return v && !/^\d{1,2}\s*[-.]\s*\d{1,2}(?!\d)/.test(v) ? v : null;
}

/**
 * Tên món ghi thêm SAU ô ngày: "LADI/SAUDI/LOC/Health Product - 01/Wellora Health Store/11-12/Thuốc mất ngủ". Saudi đặt ô sản
 * phẩm bằng mã kho nên một mã gộp nhiều món (Health Product - 01 = thuốc mất ngủ + thuốc mọc răng, 19/12/2026).
 * "TEST" / "Bản sao" ở ô đó không phải tên món.
 */
export function campProductNote(campaign?: string | null): string | null {
    const p = String(campaign || "").split("/").map((x) => x.normalize("NFC").replace(/\s+/g, " ").trim());
    const d = p.findIndex((x, i) => i >= 3 && /^\d{1,2}\s*[-.]\s*\d{1,2}(?!\d)/.test(x));
    const note = d >= 0 ? p[d + 1] : "";
    return note && !/^(test|copy|bản sao)/i.test(note) && /\p{L}/u.test(note) ? note : null;
}

/** Tên camp có ghi nước không — UTM của đơn chỉ được tin khi đúng dạng tên camp. */
export const looksLikeCampaign = (s?: string | null) =>
    String(s || "").split("/").length >= 4 && String(s).split("/").some((x) => x.trim().toUpperCase() in CAMP_MARKETS);

/** Tên camp → sản phẩm của một nước. Nước đặt tên theo mã 3 số thì mã thắng. */
export function campProduct(shop: string, campaign?: string | null): ProductRef | null {
    const text = campProductText(campaign);
    if (!text) return null;
    const ma = CODE_IN_NAME_BY_SHOP[shop] === false ? null : parseProductCode(text);
    if (ma) return { sp: ma, ma, ten: productCodeName(ma) };
    const ten = ALIASES[campProductKey(text)] || text;
    const key = campProductKey(ten);
    if (!key) return null;
    const note = campProductNote(campaign);
    return note
        ? { sp: `CAMP:${key}|${campProductKey(note)}`, ma: null, ten: `${ten.toUpperCase()} · ${note}` }
        : { sp: `CAMP:${key}`, ma: null, ten: ten.toUpperCase() };
}

/** Cùng một món gõ nhiều kiểu thì lấy kiểu ngắn nhất làm tên hiện. */
export function shortestNames(refs: ProductRef[]): Map<string, ProductRef> {
    const out = new Map<string, ProductRef>();
    for (const r of refs) {
        const old = out.get(r.sp);
        if (!old || r.ten.length < old.ten.length || (r.ten.length === old.ten.length && r.ten < old.ten)) out.set(r.sp, r);
    }
    return out;
}
