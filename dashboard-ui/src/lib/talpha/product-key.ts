/**
 * NHẬN DIỆN SẢN PHẨM của một dòng hàng — bảng tra tách khỏi order-costs.ts (17/12/2026) để màn
 * "Giao hàng theo SP" và hai tab P&L đọc CÙNG một bộ bí danh / mã vạch / giá theo tên.
 *
 * Hàm thuần (chỉ đọc RULES) — để test được.
 */
import { RULES } from "./rules";
import { productCodes } from "./order-ledger-keys";

// Khoá so sánh cho tên gõ tay: chữ HOA, dạng NFC. POS có lúc lưu tiếng Việt ở dạng dấu
// tách rời (NFD) — "MỌC TÓC VN" hai kiểu mã hoá nhìn giống hệt nhau mà so bằng thì trượt.
export const nameKey = (s: string) => s.normalize("NFC").trim().toUpperCase();

export const ALIASES: Record<string, string> = Object.fromEntries(
    Object.entries((RULES as unknown as { product_name_aliases?: Record<string, string> }).product_name_aliases || {})
        .filter(([k]) => !k.startsWith("_"))
        .map(([k, v]) => [nameKey(k), v]));

// Shop nào đặt tên sản phẩm theo mã 3 số của bảng giá. UAE đánh số riêng ("Oralhoe Dental 002")
// — đọc số cuối tên là lấy nhầm giá mã 002 (vòng phong thuỷ). markets.*.product_code_in_name.
export const CODE_IN_NAME_BY_SHOP: Record<string, boolean> = Object.fromEntries(
    Object.values(RULES.markets as Record<string, { shop_label?: string; product_code_in_name?: boolean }>)
        .filter((m) => m && typeof m === "object" && m.shop_label)
        .map((m) => [String(m.shop_label).toUpperCase(), m.product_code_in_name !== false]));

// Giá vốn theo TÊN sản phẩm, bằng ĐỒNG, riêng từng shop (markets.*.product_costs_vnd) — shop UAE
// đặt tên riêng và Sỹ Anh báo giá bằng đồng (25/09/2026). Một cái = tiền hàng + hộp trang sức.
//
// Tra MÃ VẠCH POS trước (04/11/2026): ngày 07/10 shop UAE đổi tên cả ba món ("Oralhoe Dental 002"
// → "Health Product - 01"…) — cùng product_id, cùng mã vạch — và tra theo tên là 178/230 đơn tháng
// 10 mất giá vốn. Mục nào khai `barcode` thì đổi tên bao nhiêu lần vẫn ra đúng giá; khoá gom ở tab
// P&L theo SP lấy tên khai trong bảng nên tên cũ và tên mới gộp làm một dòng.
export type ShopPrice = { gia: number; ten: string };
export const COST_BY_NAME: Record<string, Record<string, number>> = {};
export const COST_BY_BARCODE: Record<string, Record<string, ShopPrice>> = {};
for (const m of Object.values(RULES.markets as Record<string, {
    shop_label?: string; product_costs_vnd?: Record<string, { hang?: number; hop?: number; barcode?: string | string[] } | string>;
}>)) {
    if (!m || typeof m !== "object" || !m.shop_label || !m.product_costs_vnd) continue;
    const byName: Record<string, number> = {}, barcodePrice: Record<string, ShopPrice> = {};
    for (const [name, v] of Object.entries(m.product_costs_vnd)) {
        if (name.startsWith("_") || typeof v !== "object" || !(Number(v.hang) > 0)) continue;
        const unitCost = Number(v.hang) + Number(v.hop || 0);
        byName[nameKey(name)] = unitCost;
        for (const code of [v.barcode || []].flat()) if (String(code).trim()) barcodePrice[String(code).trim()] = { gia: unitCost, ten: nameKey(name) };
    }
    COST_BY_NAME[String(m.shop_label).toUpperCase()] = byName;
    COST_BY_BARCODE[String(m.shop_label).toUpperCase()] = barcodePrice;
}

type ProductCfg = { name?: string; _nhan_bang_gia?: string } | string;
const PRODUCTS = ((RULES as unknown as { products?: Record<string, ProductCfg> }).products || {}) as Record<string, ProductCfg>;

/** Một sản phẩm đã nhận ra: `sp` = khoá gom (mã 3 số, hoặc "<SHOP>:<TÊN>"), `ma` = mã 3 số nếu có. */
export type ProductRef = { sp: string; ma: string | null; ten: string };
export const NO_PRODUCT = "(chưa ghi sản phẩm)";

/** Tên hiện của mã 3 số: bảng giá trước; mã chưa khai thì lấy đúng đoạn có mã trong chữ trên đơn. */
export function productCodeName(code: string, raw = ""): string {
    const p = PRODUCTS[code];
    if (p && typeof p === "object" && (p._nhan_bang_gia || p.name)) return String(p._nhan_bang_gia || p.name).split("\n")[0].trim();
    return raw.split("+").map((x) => x.trim()).find((x) => productCodes(x).includes(code)) || code;
}

/**
 * Dòng hàng → (các) sản phẩm. Cùng thứ tự tra với giá vốn (order-costs.ts): bí danh gõ tay → mã vạch → tên khai
 * giá của shop → mã 3 số trong tên. Không nhận ra thì gom theo tên SẢN PHẨM, bỏ biến thể (màu, cỡ, combo) — một món
 * chia mười dòng thì dòng nào cũng quá ít đơn để đọc tỷ lệ giao.
 */
export function resolveProducts(
    shop: string, line: { product_name?: string | null; variation_name?: string | null; barcode?: string | null },
): ProductRef[] {
    const base = String(line.product_name || "").trim();
    const name = `${base} ${line.variation_name || ""}`.trim();
    const byCode = (code: string): ProductRef => ({ sp: code, ma: code, ten: productCodeName(code, name) });
    const alias = ALIASES[nameKey(name)] || ALIASES[nameKey(base)];
    if (alias) return [byCode(alias)];
    const bar = line.barcode ? COST_BY_BARCODE[shop]?.[String(line.barcode).trim()] : undefined;
    if (bar) return [{ sp: `${shop}:${bar.ten}`, ma: null, ten: base || bar.ten }];
    for (const n of [name, base]) {
        if (n && COST_BY_NAME[shop]?.[nameKey(n)] !== undefined) return [{ sp: `${shop}:${nameKey(n)}`, ma: null, ten: base || n }];
    }
    const codes = CODE_IN_NAME_BY_SHOP[shop] === false ? [] : productCodes(name);
    if (codes.length) return codes.map(byCode);
    const label = base || name || NO_PRODUCT;
    return [{ sp: `${shop}:${nameKey(label)}`, ma: null, ten: label }];
}
