/**
 * TALPHA — đọc tồn kho + danh mục sản phẩm THẲNG từ POS (Poscake/Pancake).
 *
 * POS là nguồn CHUẨN của tab Sản phẩm & Kho: `product.name`/`custom_id` là mã SKU,
 * ảnh nằm ở `product.image` hoặc `variations[].images[0]`, tồn vật lý ở
 * `variations_warehouses[].actual_remain_quantity`.
 *
 * Danh sách shop sinh từ talpha_rules.json → markets (SHOP_POS trong rules.ts, 04/11/2026 — trước
 * đó đọc ở talpha.yaml → poscake.shops). Một thị trường = một shop; thêm thị trường ở config hoặc
 * /admin → Thị trường, KHÔNG thêm map trong file này.
 */

import { getCredential } from "@/lib/talpha/credentials";
import { ACTIVE_MARKETS, SHOP2MKT, SHOP_POS } from "@/lib/talpha/rules";
import { productKey } from "@/lib/talpha/product-profile";

interface Shop { name: string; api_url: string; api_key: string; shop_id: string }

// Shop POS của nước ĐANG BÁN, key đã giải (Khoá kết nối trước, rồi .env.local). Nguồn là
// talpha_rules.json → markets (đã phủ thị trường nhập trên trang) — xem SHOP_POS. Nước đã tắt / sắp
// chạy không gọi: tab Kho và Ads Command Center chỉ gọi POS của nước đang bán.
export function loadShops(): Shop[] {
    return SHOP_POS.filter((s) => ACTIVE_MARKETS.has(s.name))
        .map((s) => ({ name: s.name, api_url: s.api_url, api_key: getCredential(s.bien_key), shop_id: s.shop_id }));
}

/**
 * Tên shop POS ("Taiwan") → khoá thị trường viết thường ("tw").
 *
 * Suy từ config/talpha_rules.json → markets[<tên shop>].shop_label, KHÔNG còn
 * bảng tên-shop-cứng như trước (bản cũ khai sẵn 7 dòng Saudi/UAE/…; thêm shop mà
 * quên thêm dòng là kho đó biến mất khỏi dashboard mà chẳng báo gì).
 * Không khai trong rules thì lấy tên shop viết thường làm khoá.
 */
export function posMarketKey(shopName: string): string {
    const label = Object.entries(SHOP2MKT).find(([, market]) => market === shopName)?.[0];
    return (label || shopName).toLowerCase();
}


// remain_quantity có thể là số hoặc object {warehouse_id: qty} → gộp về 1 số.
function remainQty(rq: unknown): number {
    if (typeof rq === "number") return rq;
    if (rq && typeof rq === "object") {
        return Object.values(rq as Record<string, unknown>).reduce<number>((a, b) => a + (Number(b) || 0), 0);
    }
    return 0;
}

// TỒN KHO VẬT LÝ của 1 biến thể = tổng actual_remain_quantity qua các kho (khớp cột
// "Tổng tồn kho" trên POS; remain_quantity là "có thể bán" = đã trừ hàng giữ cho đơn).
function actualStock(v: any): number {
    const ws = v?.variations_warehouses;
    if (Array.isArray(ws) && ws.length) return ws.reduce((s: number, w: any) => s + (Number(w?.actual_remain_quantity) || 0), 0);
    return remainQty(v?.remain_quantity);
}

export interface PosInvItem { code: string; name: string; cat: string; img: string | null }
export interface PosInventory {
    stock: Record<string, Record<string, number>>;         // market → code → tồn (actual_remain_quantity)
    catalog: Map<string, PosInvItem>;                       // code → tên/ngành/ảnh (first-wins)
    variationToCode: Map<string, string>;                   // variation_id (UUID) → mã SKU (để map đơn hàng)
    marketTotals: Record<string, { skus: number; stock: number }>;
    shops: number;
    ok: boolean;
}

/** Toàn bộ tồn kho + danh mục SP từ các shop POS Poscake đang bật. */
export async function fetchPosInventory(revalidate = 300): Promise<PosInventory> {
    const shops = loadShops();
    const stock: Record<string, Record<string, number>> = {};
    const catalog = new Map<string, PosInvItem>();
    const variationToCode = new Map<string, string>();
    const marketTotals: Record<string, { skus: number; stock: number }> = {};
    let ok = false;
    for (const s of shops) {
        const mk = posMarketKey(s.name);
        stock[mk] = stock[mk] || {};
        let page = 1, pages = 1;
        do {
            const url = `${s.api_url}/shops/${s.shop_id}/products/variations?api_key=${s.api_key}&page_number=${page}&page_size=100`;
            let j: any;
            try {
                const r = await fetch(url, { signal: AbortSignal.timeout(20000), next: { revalidate } });
                if (!r.ok) { console.error(`POS inv ${s.name}: HTTP ${r.status}`); break; }
                j = await r.json();
                ok = true;
            } catch (e) {
                console.error(`POS inv ${s.name} lỗi:`, e);
                break;
            }
            pages = j.total_pages || 1;
            for (const v of j.data ?? []) {
                const p = v.product || {};
                // Khoá theo MÓN (20/12/2026): trước lấy chữ đầu của tên nên mọi "Jewelry - 0x" dồn thành một dòng, 23 loại
                // "Hạt giống …" dồn thành một — tồn và tốc độ bán của từng món không đọc được.
                const code = productKey(mk.toUpperCase(), p.name || v.custom_id || "");
                if (!code) continue;
                if (v.id) variationToCode.set(String(v.id), code); // để map đơn hàng (order_items.variation_id)
                stock[mk][code] = (stock[mk][code] || 0) + actualStock(v);
                const img = (Array.isArray(v.images) && v.images[0]) || p.image || null;
                const seen = catalog.get(code);
                if (seen && !seen.img && img) seen.img = img;      // shop này chưa có ảnh, shop kia có
                if (!seen) {
                    const cat = Array.isArray(p.categories) && p.categories[0] ? (p.categories[0].name || "") : "";
                    catalog.set(code, { code, name: String(p.name || "").trim() || code, cat, img });
                }
            }
            page++;
        } while (page <= pages && page <= 15);
        const codes = Object.values(stock[mk]);
        marketTotals[mk] = { skus: codes.length, stock: codes.reduce((a, b) => a + b, 0) };
    }
    return { stock, catalog, variationToCode, marketTotals, shops: shops.length, ok };
}

/** Ảnh sản phẩm chỉ nằm ở kho ảnh của Pancake — máy chủ không tải hộ địa chỉ nào khác. */
export function isPosImageUrl(url: string): boolean {
    try {
        const u = new URL(url);
        return u.protocol === "https:" && /(^|\.)(pancake\.vn|pages\.fm)$/.test(u.hostname);
    } catch { return false; }
}

/** Ảnh của một mã 3 số ("097") trên shop POS của MỘT nước; null = chưa có ảnh. POS không đọc được thì ném lỗi,
 *  kẻo báo nhầm "chưa có ảnh". Không in địa chỉ gọi POS ra log — trong đó có khoá. */
export async function fetchProductPhotoUrl(shopName: string, code: string): Promise<string | null> {
    const s = loadShops().find((x) => x.name === shopName);
    const label = SHOP_POS.find((x) => x.name === shopName)?.label || "";
    if (!s?.api_key) throw new Error(`shop ${shopName} chưa có khoá POS`);
    let page = 1, pages = 1;
    do {
        const r = await fetch(`${s.api_url}/shops/${s.shop_id}/products/variations?api_key=${s.api_key}&page_number=${page}&page_size=100`,
            { signal: AbortSignal.timeout(20000), next: { revalidate: 300 } });
        if (!r.ok) throw new Error(`POS ${shopName}: HTTP ${r.status}`);
        const j = await r.json();
        pages = j.total_pages || 1;
        for (const v of j.data ?? []) {
            const p = v.product || {};
            if (productKey(label, p.name || v.custom_id || "") !== code) continue;
            const img = (Array.isArray(v.images) && v.images[0]) || p.image;
            if (img) return String(img);
        }
        page++;
    } while (page <= pages && page <= 15);
    return null;
}
