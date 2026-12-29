/**
 * HÀNG KHO THỰC GỬI của từng đơn POS — nước có bảng gửi kho (Đài, Singapore, Nhật).
 *
 * Sỹ Anh chốt 28/12/2026: giá vốn tính theo mã + số cái ở bảng gửi kho, không theo POS. POS ghi món trên
 * quảng cáo và luôn 1 cái; kho gửi mã khác (chạy A ship B) và hay gửi 2 cái — tháng 12 Nhật POS ghi 342 cái,
 * kho gửi hơn 430 cái, nên giá vốn theo POS thấp hơn tiền hàng thật.
 *
 * Hàm thuần — order-costs.ts nạp số rồi gọi. Sổ đơn Đài (order-ledger.ts) và Lãi lỗ (income-statement-sources.ts)
 * dùng chung cách đọc số cái ở đây. Test: tests/shipped-goods.test.cjs.
 */
import { redeliveryOrigin } from "./order-ledger-keys";

export type ShippedItem = { ma: string; qty: number };

/** Các số ghi trong cột Quantity: "4" → [4]; "2+2", "2-2" (người gõ ghi riêng từng mã) → [2, 2]; trống → []. */
const quantityParts = (quantity?: string | number | null): number[] =>
    (String(quantity ?? "").match(/\d+(?:\.\d+)?/g) || []).map(Number);

/** Tổng số cái của cả đơn theo cột Quantity; trống hoặc 0 thì 1. */
export const totalQuantity = (quantity?: string | number | null): number =>
    Math.max(1, quantityParts(quantity).reduce((s, n) => s + n, 0));

/**
 * Cột SKU + Quantity của bảng gửi kho → từng mã mấy cái. Quantity là TỔNG CẢ ĐƠN:
 *   "042 - BLACK + 043 - COFFEE", 2           → mỗi mã 1 cái
 *   "042 - BLACK*1 + 044 - BROWN*1 + 043*2", 4 → 1 · 1 · 2 cái
 *   "043 + 042 + 044 + 043", 4                → 043 hai cái, hai mã kia một cái
 *   "040 + 046", "2+2" (hoặc "2-2")            → mỗi mã 2 cái, theo đúng thứ tự
 * Quantity nhỏ hơn số món ghi trong SKU ("046 + 040", 1) thì tin SKU. Có món không đọc ra mã → null.
 */
export function shippedItems(sku?: string | null, quantity?: string | number | null): ShippedItem[] | null {
    const units = new Map<string, number>();
    let listed = 0;
    const parts = String(sku ?? "").split("+").map((x) => x.replace(/[;,]/g, " ").trim()).filter(Boolean);
    const each = quantityParts(quantity);
    const perPart = each.length > 1 && each.length === parts.length;
    for (const [i, part] of parts.entries()) {
        const ma = part.match(/\b\d{3}\b/)?.[0];
        if (!ma) return null;
        const n = (perPart && each[i]) || Number(part.match(/[*×]\s*(\d+)\s*$/)?.[1]) || 1;
        units.set(ma, (units.get(ma) || 0) + n);
        listed += n;
    }
    if (!listed) return null;
    const total = totalQuantity(quantity);
    const scale = total > listed ? total / listed : 1;
    return [...units].map(([ma, n]) => ({ ma, qty: n * scale }));
}

export type Parcel = {
    order_no: string; phone: string; day: string;
    items: ShippedItem[];
    /** Hàng hoàn gửi lại cho khách khác — tiền hàng đã tính ở đơn gốc. */
    redelivery: boolean;
};

/** Một dòng bảng gửi kho → kiện. null = dòng không dùng để tính giá vốn (huỷ, thiếu ngày, SKU không đọc được). */
export function toParcel(r: {
    order_no?: string | null; phone?: string | null; order_date?: string | null; ship_date?: string | null;
    sku?: string | null; quantity?: string | number | null; status?: string | null;
}): Parcel | null {
    const day = String(r.order_date || r.ship_date || "").slice(0, 10);
    const items = shippedItems(r.sku, r.quantity);
    if (!items || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
    if (/^(h[uủ][yỷ]\s*đơn|cancelled)$/i.test(String(r.status || "").normalize("NFC").trim())) return null;
    return { order_no: String(r.order_no || ""), phone: String(r.phone || ""), day, items, redelivery: !!redeliveryOrigin(r.order_no) };
}

/**
 * Ghép MỘT đơn POS với MỘT kiện: cùng mấy số cuối điện thoại, lệch ngày không quá hạn, cặp gần ngày nhất
 * ghép trước (luật tracking.order_match). Một-một vì khách mua hai lần có hai kiện, và bảng kho có lúc chép
 * lặp dòng (J1439–J1446, 21/12/2026) — ghép tự do là tính hai lần tiền hàng.
 */
export function matchShipped(
    orders: { key: string; phone: string; day: string }[], parcels: Parcel[],
    opt: { digits: number; maxGapDays: number },
): Map<string, Parcel> {
    const phoneKey = (p: string) => { const d = p.replace(/\D/g, ""); return d.length >= 7 ? d.slice(-opt.digits) : ""; };
    const byPhone = new Map<string, number[]>();
    parcels.forEach((p, i) => {
        const k = phoneKey(p.phone);
        if (!k) return;
        const list = byPhone.get(k);
        if (list) list.push(i); else byPhone.set(k, [i]);
    });
    const pairs: { key: string; i: number; gap: number }[] = [];
    for (const o of orders) {
        for (const i of byPhone.get(phoneKey(o.phone)) || []) {
            const gap = Math.abs(Date.parse(o.day) - Date.parse(parcels[i].day)) / 86_400_000;
            if (gap <= opt.maxGapDays) pairs.push({ key: o.key, i, gap });
        }
    }
    pairs.sort((a, b) => a.gap - b.gap || a.key.localeCompare(b.key, "en", { numeric: true }) || a.i - b.i);
    const out = new Map<string, Parcel>(), used = new Set<number>();
    for (const p of pairs) {
        if (out.has(p.key) || used.has(p.i)) continue;
        out.set(p.key, parcels[p.i]);
        used.add(p.i);
    }
    return out;
}

/** Tiền hàng của một kiện. `missing` = mã chưa khai giá (có thì cost không dùng được). */
export function parcelCost(p: Parcel, unitCost: (ma: string) => number | null): { units: number; cost: number; missing: ShippedItem[] } {
    const units = p.items.reduce((s, x) => s + x.qty, 0);
    if (p.redelivery) return { units, cost: 0, missing: [] };
    let cost = 0;
    const missing: ShippedItem[] = [];
    for (const x of p.items) {
        const g = unitCost(x.ma);
        if (g === null) missing.push(x); else cost += g * x.qty;
    }
    return { units, cost, missing };
}
