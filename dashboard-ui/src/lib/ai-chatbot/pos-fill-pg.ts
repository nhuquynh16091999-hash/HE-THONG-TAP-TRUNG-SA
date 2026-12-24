// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — Điền đơn POS: ráp cổng THẬT cho pos-fill-run.ts (POS API chính thức, Pancake, AI, kho số). Worker gọi mỗi
// pos_fill.scan_minutes. Chỉ chạy trong tiến trình Next — không vào bản build test.
//   • GET /shops/{SHOP}/orders?filter_status[]=0   đơn "Mới" (100 mới nhất) · GET …/orders  100 đơn gần nhất (mã người dùng POS của marketer)
//   • GET /shops/{SHOP}/users                      người dùng shop (mã + tên) → tài khoản POS của marketer camp
//   • GET / PUT /shops/{SHOP}/orders/{id}           đọc lại · ghi người nhận + địa chỉ + mã vùng + ghi chú + marketer (`pke_mkter` — đo 22/12/2026:
//     POS bỏ qua `marketer` / `marketer_id`, chỉ nhận `pke_mkter`)
// ═══════════════════════════════════════════════════════════════════
import type { LaterWish } from "./pos-fill";
import { query } from "@/lib/db";
import { getCredential } from "@/lib/talpha/credentials";
import { ACTIVE_MARKETS, normPosMarketer, RULES, SHOP_POS } from "@/lib/talpha/rules";
import { campOwner } from "@/lib/talpha/camp-match";
import { aiPort, cachedSettings, loadSettings, runtime } from "./runtime";
import { posGeoLoader } from "./pos-orders";
import { createPosFillStore } from "./store-pos-fill";
import { runPosFillScan, type FillScanResult, type PosFillPort } from "./pos-fill-run";

type Raw = Record<string, any>;
const TIMEOUT_MS = 30_000;

function shopOf(market: string) {
    const shop = SHOP_POS.find((s) => s.label === market) || null;
    const key = shop ? getCredential(shop.bien_key) : "";
    if (!shop || !key) throw new Error(`chưa có key POS của nước ${market} (Quản trị → Khoá kết nối)`);
    if (!ACTIVE_MARKETS.has(shop.name)) throw new Error(`nước ${market} không ở trạng thái đang bán — không đụng đơn POS`);
    return { shop, key };
}

async function posJson(url: string, init?: RequestInit): Promise<Raw> {
    const r = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS), ...init });
    const j = await r.json().catch(() => null) as Raw | null;
    if (!r.ok || !j || j.success === false) throw new Error(`POS từ chối: ${String(j?.message || `HTTP ${r.status}`).slice(0, 200)}`);
    return j;
}

export const posFillPort: PosFillPort = {
    async listOrders(market, onlyNew) {
        const { shop, key } = shopOf(market);
        const qs = new URLSearchParams({ api_key: key, page_size: "100" });
        if (onlyNew) qs.append("filter_status[]", "0");
        return ((await posJson(`${shop.api_url}/shops/${encodeURIComponent(shop.shop_id)}/orders?${qs}`)).data || []) as Raw[];
    },
    async getOrder(market, orderId) {
        const { shop, key } = shopOf(market);
        const j = await posJson(`${shop.api_url}/shops/${encodeURIComponent(shop.shop_id)}/orders/${encodeURIComponent(orderId)}?api_key=${encodeURIComponent(key)}`);
        return (j.data || j) as Raw;
    },
    async updateOrder(market, orderId, body) {
        const { shop, key } = shopOf(market);
        try {
            await posJson(`${shop.api_url}/shops/${encodeURIComponent(shop.shop_id)}/orders/${encodeURIComponent(orderId)}?api_key=${encodeURIComponent(key)}`,
                { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
            return { ok: true };
        } catch (e) {
            return { ok: false, error: (e instanceof Error ? e.message : String(e)).replace(key, "***") };
        }
    },
    async listUsers(market) {
        const { shop, key } = shopOf(market);
        const j = await posJson(`${shop.api_url}/shops/${encodeURIComponent(shop.shop_id)}/users?api_key=${encodeURIComponent(key)}`);
        // Mỗi dòng gốc có api_key riêng của người đó — chỉ giữ mã + tên ngay tại đây.
        return ((j.data || []) as Raw[]).map((r) => ({ user_id: r?.user_id ?? null, user: { id: r?.user?.id ?? null, name: r?.user?.name ?? null } }));
    },
    geo: posGeoLoader,
};

/** Khoá marketer theo tên camp của quảng cáo (fb_ads_all — dòng mới nhất). */
async function marketerOfAd(adId: string): Promise<string | null> {
    const [r] = await query<{ campaign_name: string | null }>(
        "SELECT campaign_name FROM fb_ads_all WHERE ad_id = @adId ORDER BY date DESC LIMIT 1", { adId });
    return r?.campaign_name ? campOwner(r.campaign_name).marketer : null;
}

/** Ngày khách hẹn nhận (bảng ai_reservations). Dòng chỉ có lời hẹn, không có ngày: chỉ lấy khi còn mới (3 ngày) — lời cũ có thể đã hết đúng. */
async function laterOf(pageId: string, conversationId: string): Promise<LaterWish | null> {
    const [r] = await query<{ order_date: string | null; wanted: string | null }>(
        `SELECT order_date::text AS order_date, CASE WHEN updated_at > now() - interval '3 days' THEN wanted END AS wanted
         FROM ai_reservations WHERE page_id = @pageId AND conversation_id = @conversationId`, { pageId, conversationId });
    return r ? { orderDate: r.order_date, wanted: r.wanted } : null;
}

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();
/**
 * Tên người dùng POS → khoá marketer: luật tên POS của báo cáo (pos_marketer_rules) trước; không khớp thì so TỪ với tên / bí danh khai ở
 * marketers (vd. "Sỹ Anh Hồ" có đủ từ "sy anh" = Sỹ Anh). Chỉ nhận khi đúng MỘT người khớp.
 */
export function keyOfPosName(name: string): string | null {
    const k = normPosMarketer(name);
    if (k) return k;
    const words = new Set(fold(name).split(/[^a-z0-9]+/).filter(Boolean));
    const ms = (RULES as unknown as { marketers?: Record<string, { display?: string; full?: string; aliases?: string[] }> }).marketers || {};
    const hits = Object.entries(ms).filter(([key, m]) => !key.startsWith("_") && m
        && [m.display, m.full, ...(m.aliases || [])].some((x) => { const w = fold(String(x || "")).split(/[^a-z0-9]+/).filter(Boolean); return w.length > 0 && w.every((t) => words.has(t)); }));
    return hits.length === 1 ? hits[0][0] : null;
}

let running: Promise<FillScanResult> | null = null;

/** Một vòng Điền đơn POS. Đang có vòng chạy thì trả vòng đó (không chạy chồng). */
export function posFillScanNow(): Promise<FillScanResult> {
    if (running) return running;
    const rt = runtime();
    running = runPosFillScan({
        settings: () => loadSettings(true),
        pages: async () => (await rt.pg.queue.enabledPages()).map((p) => ({ pageId: p.pageId, name: p.name, market: p.market, enabled: p.enabled, settings: p.settings })),
        pos: posFillPort,
        chat: rt.pancake,
        ai: (pageId) => aiPort(() => cachedSettings(), { pageId, purposeOverride: "pos_fill" }),
        store: createPosFillStore(query),
        marketerOfAd, keyOfPosName, laterOf,
        now: () => Date.now(),
        log: (m) => console.log(m),
    }).finally(() => { running = null; });
    return running;
}
