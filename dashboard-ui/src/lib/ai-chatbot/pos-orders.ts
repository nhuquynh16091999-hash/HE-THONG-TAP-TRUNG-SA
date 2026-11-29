// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — cổng POS thật cho AI LÊN ĐƠN (29/11/2026). Chỉ API CHÍNH THỨC của Pancake POS (docs.pancake.biz/pos/api):
//   • POST /shops/{SHOP_ID}/orders?api_key=…   tạo đơn (trạng thái theo cài đặt — mặc định 0 "Mới", Sale kiểm tra)
//   • GET  /shops/{SHOP_ID}/warehouses         kho của shop (shop có đúng MỘT kho cho tạo đơn → gắn kho đó; nhiều kho → để POS / Sale chọn)
//   • GET  /geo/provinces?country_code · /geo/districts · /geo/communes   danh mục địa lý (không cần key; có VN, Nhật, …)
// Tiền gửi POS theo ĐƠN VỊ LƯU của shop: giá hiển thị × posMoneyDivisor() (Đài / Nhật / VN ×1, Singapore / UAE ×100).
// Hết giờ khi tạo đơn / POS báo thành công mà không đọc được nội dung = KHÔNG RÕ đã tạo chưa (ambiguous) → router chuyển Sale kiểm
// tra, không tạo lại. Tiền thu hộ (`cod`) gửi đúng tổng khách đã xác nhận; POS trả số khác → ghi cảnh báo cho Sale (moneyWarnings).
// CHƯA đo tạo đơn trên POS thật (không tạo đơn thật khi kiểm thử) — dựng theo OpenAPI + khuôn đơn thật đọc 29/11/2026; lần đầu
// bật cho một page: thử trên hội thoại thử rồi xem đơn trong POS.
// ═══════════════════════════════════════════════════════════════════
import { getCredential } from "@/lib/talpha/credentials";
import { ACTIVE_MARKETS, posMoneyDivisor, SHOP_POS } from "@/lib/talpha/rules";
import type { PosPort } from "./types";
import { moneyWarnings, type CountryRule, type OrderAddress, type PosOrderInput } from "./order-rules";
import { normalizeText } from "./text";

type Raw = Record<string, any>;
const POS_GEO = "https://pos.pages.fm/api/v1/geo";
const TIMEOUT_MS = 30_000;
const CACHE_MS = 6 * 3600_000;

const cache = new Map<string, { at: number; value: unknown }>();
async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.value as T;
    const value = await load();
    cache.set(key, { at: Date.now(), value });
    return value;
}

async function getJson(url: string): Promise<Raw> {
    const r = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
    const j = await r.json().catch(() => null) as Raw | null;
    if (!r.ok || !j || j.success === false) throw new Error(`POS từ chối: ${j?.message || `HTTP ${r.status}`}`);
    return j;
}

/** Tên địa danh để so: bỏ dấu, hoa thường, bỏ chữ loại đơn vị (tỉnh / thành phố / 県 / city / prefecture…). */
export function geoKey(s: string): string {
    return normalizeText(String(s || "").replace(/[都道府県市區区鄉鎮縣]/g, " "))
        .replace(/\b(tinh|thanh pho|tp|quan|huyen|thi xa|thi tran|phuong|xa|prefecture|province|city|county|district|emirate|ken|fu|to)\b/g, " ")
        .replace(/\s+/g, " ").trim();
}

type GeoRow = { id: string; name: string; name_en?: string | null };
/** Khớp tên trong danh mục: trùng khoá, hoặc một bên chứa bên kia (≥ 4 ký tự) VÀ chỉ một nơi khớp như vậy. */
export function matchGeo(rows: GeoRow[], ...names: (string | undefined)[]): GeoRow | null {
    const keys = names.map((n) => geoKey(n || "")).filter(Boolean);
    if (!keys.length) return null;
    const index = rows.map((r) => ({ r, ks: [geoKey(r.name), geoKey(r.name_en || "")].filter(Boolean) }));
    for (const k of keys) { const hit = index.find((x) => x.ks.includes(k)); if (hit) return hit.r; }
    // Khớp chuỗi con chỉ nhận khi ra ĐÚNG MỘT nơi ("Quang" khớp nhiều tỉnh "Quảng …" → không đoán, hỏi lại khách).
    for (const k of keys) {
        if (k.length < 4) continue;
        const hits = index.filter((x) => x.ks.some((y) => y.length >= 4 && (y.includes(k) || k.includes(y))));
        if (hits.length === 1) return hits[0].r;
    }
    return null;
}

export function createPosPort(countries: () => Record<string, CountryRule>): PosPort {
    const shopOf = (market: string) => SHOP_POS.find((s) => s.label === market) || null;

    async function warehouseId(shop: { shop_id: string; api_url: string }, key: string): Promise<string | null> {
        try {
            const rows = await cached(`wh:${shop.shop_id}`, async () =>
                ((await getJson(`${shop.api_url}/shops/${encodeURIComponent(shop.shop_id)}/warehouses?api_key=${encodeURIComponent(key)}`)).data || []) as Raw[]);
            const ok = rows.filter((w) => w?.id && w.allow_create_order !== false);
            return ok.length === 1 ? String(ok[0].id) : null;
        } catch {
            return null;
        }
    }

    return {
        async createOrder(market: string, o: PosOrderInput) {
            const shop = shopOf(market);
            const key = shop ? getCredential(shop.bien_key) : "";
            if (!shop || !key) return { ok: false, error: `chưa có key POS của nước ${market} (Quản trị → Khoá kết nối)` };
            // Chỉ nước đang bán (`active`) mới được gọi POS — nước sắp chạy / đã tắt không tạo đơn.
            if (!ACTIVE_MARKETS.has(shop.name)) return { ok: false, error: `nước ${market} không ở trạng thái đang bán — không tạo đơn POS` };
            const div = posMoneyDivisor(market);
            const money = (n: number) => Math.round(n * div);
            const wh = await warehouseId(shop, key);
            const pageNum = /^\d{5,20}$/.test(o.page_id) ? Number(o.page_id) : null;
            const body: Raw = {
                shop_id: Number(shop.shop_id), status: o.status,
                bill_full_name: o.bill_full_name, bill_phone_number: o.bill_phone_number,
                page_id: o.page_id, conversation_id: o.conversation_id,
                ...(pageNum && Number.isSafeInteger(pageNum) ? { account: pageNum } : {}),
                ...(o.ad_id ? { ad_id: o.ad_id } : {}), ...(o.post_id ? { post_id: o.post_id } : {}),
                received_at_shop: false, is_free_shipping: o.is_free_shipping, customer_pay_fee: !o.is_free_shipping,
                shipping_fee: money(o.shipping_fee), total_discount: money(o.total_discount),
                // Tiền thu hộ = đúng tổng khách đã xác nhận trong bản đọc lại (đơn COD, chưa trả trước đồng nào).
                cod: money(o.expected_total),
                note: o.note, merge_order: false,
                ...(wh ? { warehouse_id: wh } : {}),
                items: o.items.map((it) => ({
                    variation_id: it.variation_id, product_id: it.product_id, quantity: it.quantity,
                    discount_each_product: 0, is_bonus_product: false, is_discount_percent: false, is_wholesale: false, one_time_product: false,
                    variation_info: { name: it.name, retail_price: money(it.unit_price) },
                })),
                shipping_address: o.shipping_address,
            };
            let res: Response;
            try {
                res = await fetch(`${shop.api_url}/shops/${encodeURIComponent(shop.shop_id)}/orders?api_key=${encodeURIComponent(key)}`, {
                    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
                    cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS),
                });
            } catch (e) {
                // Không rõ POS đã nhận chưa → không tạo lại (trùng đơn COD), Sale kiểm tra.
                return { ok: false, ambiguous: true, error: `POS không trả lời: ${e instanceof Error ? e.message : String(e)}`.replace(key, "***") };
            }
            const j = await res.json().catch(() => null) as Raw | null;
            // POS báo thành công mà không đọc được nội dung = có thể ĐÃ tạo đơn → không rõ, Sale kiểm tra (không tạo lại).
            if (res.ok && !j) return { ok: false, ambiguous: true, error: `POS trả HTTP ${res.status} nhưng không đọc được nội dung` };
            if (!res.ok || !j || j.success === false) {
                return { ok: false, ambiguous: res.status >= 500 || res.status === 408,
                    error: `POS từ chối tạo đơn: ${String(j?.message || j?.error || `HTTP ${res.status}`).slice(0, 300)}` };
            }
            const d = (j.data && typeof j.data === "object" ? j.data : j) as Raw;
            const id = d.id ?? d.display_id ?? null;
            if (id === null || id === undefined) return { ok: false, ambiguous: true, error: "POS trả thành công nhưng không có mã đơn" };
            return { ok: true, orderId: String(id), warning: [...moneyWarnings(d, o, div), wh ? null : "shop có nhiều kho — chọn kho cho đơn"].filter(Boolean).join(" · ") || null };
        },

        async resolveGeo(market: string, a: OrderAddress) {
            const rule = countries()[market];
            if (!rule || !a.province) return { problem: "province is missing" };
            const cc = rule.country_code;
            const provinces = await cached(`geo:p:${cc}`, async () => ((await getJson(`${POS_GEO}/provinces?country_code=${cc}&all=true`)).data || []) as GeoRow[]);
            if (!provinces.length) return { ids: { province_id: "" } };            // nước POS chưa có danh mục → không soát
            const p = matchGeo(provinces, a.province, a.province_en);
            if (!p) return { problem: `the prefecture / province "${a.province}" is not a known one — ask the customer to re-check it` };
            const ids: { province_id: string; district_id?: string; commune_id?: string } = { province_id: String(p.id) };
            if (!rule.geo || !a.district) return { ids };
            // VN: khớp thêm huyện / xã khi được (địa chỉ 2 cấp mới không có huyện → chỉ có mã tỉnh, Sale chọn nốt).
            try {
                const districts = await cached(`geo:d:${p.id}`, async () => ((await getJson(`${POS_GEO}/districts?province_id=${encodeURIComponent(p.id)}`)).data || []) as GeoRow[]);
                const d = matchGeo(districts, a.district);
                if (!d) return { ids };
                ids.district_id = String(d.id);
                if (a.ward) {
                    const communes = await cached(`geo:c:${d.id}`, async () =>
                        ((await getJson(`${POS_GEO}/communes?district_id=${encodeURIComponent(d.id)}&province_id=${encodeURIComponent(p.id)}`)).data || []) as GeoRow[]);
                    const c = matchGeo(communes, a.ward);
                    if (c) ids.commune_id = String(c.id);
                }
            } catch { /* huyện / xã chỉ là thêm — lỗi thì giữ mã tỉnh */ }
            return { ids };
        },
    };
}
