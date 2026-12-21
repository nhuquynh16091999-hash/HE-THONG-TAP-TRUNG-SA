import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { MARKETS_PUBLIC, REPORT_START_DATE, RULES, campaignMarket, posMoneyDivisor } from "@/lib/talpha/rules";
import { trackMarket } from "@/lib/talpha/tracking";
import { loadMarketShipments } from "@/lib/talpha/tracking-market";
import { loadTwOrderLedger } from "@/lib/talpha/tw-order-ledger";
import { ledgerStatusLabel } from "@/lib/talpha/market-ledger";
import { deliveryStage } from "@/lib/talpha/delivery-stage";
import { parcelMatcher } from "@/lib/talpha/product-delivery";
import { resolveProducts } from "@/lib/talpha/product-key";
import {
    buildDemographics, buildPortrait, outcomeFromPos, outcomeOf,
    type MetaRow, type Outcome, type PortraitOrder,
} from "@/lib/talpha/customer-portrait";
import { reportingAdAccounts, metaTokens } from "@/lib/talpha/ad-accounts";
import { getCredential } from "@/lib/talpha/credentials";
import { getAccess } from "@/lib/talpha/access";
import { canTab } from "@/lib/talpha/access-rules";

export const dynamic = "force-dynamic";

// ═══════════════════════════════════════════════════════════════════
// CHÂN DUNG KHÁCH (Sỹ Anh yêu cầu 21/12/2026: "đưa cái này vào dashboard, phần khách hàng, áp dụng cho tất cả các thị trường")
//
//   GET ?market=TW|SG|…&from&to=YYYY-MM-DD            — khách của các đơn LÊN ĐƠN trong khoảng (POS, bỏ huỷ / nháp)
//   GET ?market=…&from&to&part=meta                   — tuổi × giới tính từ Meta, camp của nước đó trong khoảng
//
// Đơn: POS (vw_orders_std + sale_order: tên, SĐT, địa chỉ, giờ lên đơn, UTM). Trạng thái giao lấy ĐÚNG nguồn của Sổ đơn —
// Đài = loadTwOrderLedger, nước khác = loadMarketShipments (như tab Giao hàng theo SP); nối theo mã đơn khi sổ lấy từ POS,
// theo số điện thoại khi sổ là bảng đối tác. Không nối được thì dùng trạng thái POS.
// Khách quay lại tính trên MỌI đơn của nước (từ ngày nước bắt đầu tính đơn), không chỉ khoảng đang chọn.
// Tuổi: POS không có — đọc Meta sống (breakdown age, gender, mức camp). Người không có tab P&L theo SP không nhận tiền ads.
// ═══════════════════════════════════════════════════════════════════

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ORDER_MATCH = (RULES as unknown as { tracking?: { order_match?: { phone_digits?: number; max_gap_days?: number } } }).tracking?.order_match || {};
const DIGITS = ORDER_MATCH.phone_digits || 8;
const phoneKey = (p?: string | null) => { const d = String(p || "").replace(/\D/g, ""); return d.length >= 7 ? d.slice(-DIGITS) : ""; };

type PosRow = {
    order_id: string; day: string | null; status_category: string | null;
    name: string | null; phone: string | null; address: string | null; province: string | null; district: string | null;
    inserted_at: string | null; ads_source: string | null; utm_source: string | null; utm_campaign: string | null; utm_id: string | null;
    note: string | null; cod: number | null;
};
type ItemRow = { order_id: string; product_name: string | null; variation_name: string | null; barcode: string | null; quantity: number | null };

/** Ngày đầu tính đơn của nước: report_start_date, hoặc markets.<nước>.orders_from nếu muộn hơn (Sing có đơn sao từ Đài trước 14/09). */
function marketStart(key: string): string | null {
    const of = (RULES as unknown as { markets: Record<string, { orders_from?: string | null }> }).markets[key]?.orders_from || null;
    return [REPORT_START_DATE, of].filter((x): x is string => !!x && DATE_RE.test(x)).sort().pop() || null;
}

async function loadPos(code: string): Promise<{ rows: PosRow[]; items: Map<string, ItemRow[]> }> {
    const [rows, items] = await Promise.all([
        query<PosRow>(
            `SELECT o.order_id, to_char(o.order_date, 'YYYY-MM-DD') AS day, o.status_category,
                    COALESCE(NULLIF(s.bill_full_name, ''), s.customer_name) AS name, s.bill_phone_number AS phone,
                    s.shipping_address AS address, s.shipping_province AS province, s.shipping_district AS district,
                    s.inserted_at, s.ads_source, s.p_utm_source AS utm_source, s.p_utm_campaign AS utm_campaign, s.p_utm_id AS utm_id,
                    s.note, s.cod
             FROM (SELECT DISTINCT ON (shop_id, order_id) shop_id, order_id, order_date, status_category
                   FROM vw_orders_std WHERE market = @m AND status_category NOT IN ('HUY', 'DON_THO')
                   ORDER BY shop_id, order_id, order_date) o
             LEFT JOIN (SELECT DISTINCT ON (shop_id, id) * FROM sale_order ORDER BY shop_id, id, sync_time DESC) s
                    ON s.shop_id = o.shop_id AND s.id = o.order_id`,
            { m: code },
        ),
        query<ItemRow>(
            `SELECT i.order_id, i.product_name, i.variation_name, i.barcode, i.quantity
             FROM order_items i
             JOIN (SELECT DISTINCT shop_id, order_id FROM vw_orders_std WHERE market = @m) v
               ON v.shop_id = i.shop_id AND v.order_id = i.order_id`,
            { m: code },
        ),
    ]);
    const byOrder = new Map<string, ItemRow[]>();
    for (const r of items) {
        const k = String(r.order_id), l = byOrder.get(k);
        if (l) l.push(r); else byOrder.set(k, [r]);
    }
    return { rows, items: byOrder };
}

type Parcel = { phone: string; day: string; outcome: Outcome | null; ship_method?: string; address?: string | null };

/** Sổ vận đơn của nước: khoá theo mã đơn (sổ lấy từ POS) hoặc tìm theo SĐT + ngày (bảng đối tác). */
async function loadParcels(code: string): Promise<{ byId: Map<string, Parcel> | null; byPhone: ((o: { phone: string; day: string }) => Parcel | null) | null }> {
    const opt = { digits: DIGITS, maxGapDays: ORDER_MATCH.max_gap_days || 7 };
    if (code === "TW") {
        const { orders } = await loadTwOrderLedger(new Date().toISOString().slice(0, 10));
        const list: Parcel[] = orders.map((r) => ({
            phone: String(r.phone || ""), day: String(r.order_date || r.ship_date || "").slice(0, 10),
            outcome: outcomeOf(deliveryStage(r.status, r.status_raw)), ship_method: r.ship_method || "",
        }));
        return { byId: null, byPhone: parcelMatcher(list, opt) };
    }
    const tm = trackMarket(code);
    if (tm.code !== code) return { byId: null, byPhone: null };
    const { shipments } = await loadMarketShipments(tm, () => ({ registered: {}, statuses: {} }));
    const list: (Parcel & { order_id: string })[] = shipments.map((s) => ({
        order_id: String(s.order_id || ""), phone: String(s.phone || ""), day: String(s.order_date || s.ship_date || "").slice(0, 10),
        outcome: outcomeOf(deliveryStage(s.status, ledgerStatusLabel(s), !!s.track17_code)), ship_method: s.ship_method, address: s.address,
    }));
    if (tm.source === "pos") return { byId: new Map(list.filter((p) => p.order_id).map((p) => [p.order_id, p])), byPhone: null };
    return { byId: null, byPhone: parcelMatcher(list, opt) };
}

const isLdp = (r: PosRow) => !!(r.utm_source || r.utm_campaign || r.utm_id) || /textarea_input|Order ID/i.test(r.note || "");

async function portrait(code: string, key: string, rateVnd: number, from: string, to: string) {
    const [{ rows, items }, parcels] = await Promise.all([loadPos(code), loadParcels(code)]);
    const div = posMoneyDivisor(code) || 1;
    const start = marketStart(key);
    const seen = new Set<string>();
    const all: PortraitOrder[] = [];
    for (const r of rows) {
        const id = String(r.order_id);
        if (seen.has(id) || !r.day || (start && r.day < start)) continue;
        seen.add(id);
        const phone = String(r.phone || "");
        const parcel = parcels.byId ? parcels.byId.get(id) : parcels.byPhone ? parcels.byPhone({ phone, day: r.day }) : null;
        const cod = (Number(r.cod) || 0) / div;
        const refs = (items.get(id) || []).flatMap((l) => resolveProducts(code, l));
        all.push({
            khach: phoneKey(phone), name: String(r.name || ""), day: r.day, inserted_at: r.inserted_at,
            kenh: isLdp(r) ? "ldp" : "inbox", tiktok: /tiktok/i.test(r.ads_source || ""),
            address: r.address || parcel?.address || null, province: r.province, district: r.district, ship_method: parcel?.ship_method || null,
            products: refs.map((p) => ({ sp: p.sp, ten: p.ten })),
            cod_local: cod, vnd: cod * rateVnd,
            outcome: parcel?.outcome || outcomeFromPos(r.status_category),
        });
    }
    const inRange = all.filter((o) => o.day >= from && o.day <= to);
    return { ...buildPortrait(code, inRange, all), tu_ngay_tinh: start, noi_so_van_don: !!(parcels.byId || parcels.byPhone) };
}

// ── Meta: tuổi × giới tính ──────────────────────────────────────────

const META_CACHE = new Map<string, { at: number; data: { rows: MetaRow[]; loi: string[]; tk: number } }>();
const META_TTL = 30 * 60_000;
const GRAPH = "https://graph.facebook.com/v21.0";
const actionValue = (acts: { action_type: string; value: string }[] | undefined, types: string[]) =>
    Math.max(0, ...types.map((t) => Number(acts?.find((a) => a.action_type === t)?.value || 0)));

async function metaRows(marketKey: string, from: string, to: string) {
    const ck = `${marketKey}|${from}|${to}`;
    const hit = META_CACHE.get(ck);
    if (hit && Date.now() - hit.at < META_TTL) return hit.data;
    const accounts = await reportingAdAccounts();
    const fallback = metaTokens()[0]?.[1] || "";
    const rows: MetaRow[] = [], loi: string[] = [];
    await Promise.all(accounts.map(async (a) => {
        const token = (a.token_env_var && getCredential(a.token_env_var)) || fallback;
        if (!token) return;
        let url: string | null = `${GRAPH}/act_${a.id}/insights?${new URLSearchParams({
            level: "campaign", breakdowns: "age,gender", fields: "campaign_name,spend,actions", limit: "500",
            time_range: JSON.stringify({ since: from, until: to }), access_token: token,
        })}`;
        for (let page = 0; url && page < 10; page++) {
            try {
                const r: Response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(20_000) });
                const j = await r.json().catch(() => ({}));
                if (!r.ok || j.error) { loi.push(`${a.name || a.id}: ${String(j.error?.message || `HTTP ${r.status}`).slice(0, 120)}`); break; }
                for (const x of j.data || []) {
                    if (campaignMarket(x.campaign_name).market !== marketKey) continue;
                    rows.push({
                        age: String(x.age || ""), gender: String(x.gender || ""), spend: Number(x.spend) || 0,
                        messages: actionValue(x.actions, ["onsite_conversion.messaging_conversation_started_7d"]),
                        purchases: actionValue(x.actions, ["omni_purchase", "purchase", "offsite_conversion.fb_pixel_purchase"]),
                    });
                }
                url = j.paging?.next || null;
            } catch (e) {
                loi.push(`${a.name || a.id}: ${e instanceof Error ? e.message : "lỗi mạng"}`);
                break;
            }
        }
    }));
    const data = { rows, loi, tk: accounts.length };
    META_CACHE.set(ck, { at: Date.now(), data });
    return data;
}

export async function GET(req: NextRequest) {
    const sp = req.nextUrl.searchParams;
    const code = String(sp.get("market") || "").toUpperCase();
    const fromIn = sp.get("from") || "", to = sp.get("to") || "";
    const m = MARKETS_PUBLIC.markets.find((x) => x.code === code);
    if (!m) return NextResponse.json({ error: "Không có nước này" }, { status: 400 });
    if (!DATE_RE.test(fromIn) || !DATE_RE.test(to)) return NextResponse.json({ error: "from/to phải dạng YYYY-MM-DD" }, { status: 400 });
    const from = REPORT_START_DATE && fromIn < REPORT_START_DATE ? REPORT_START_DATE : fromIn;
    const market = { code: m.code, key: m.key, display: m.display, symbol: m.symbol, currency: m.currency };
    try {
        if (sp.get("part") === "meta") {
            const access = await getAccess(req);
            const showSpend = !!access && canTab(access, "product-pnl");
            const { rows, loi, tk } = await metaRows(m.key, from, to);
            const d = buildDemographics(rows);
            if (!showSpend) {
                d.tong.spend = 0;
                for (const t of d.tuoi) t.spend = 0;
            }
            return NextResponse.json({ from, to, market, tien_ads: showSpend, tk_doc: tk, loi, ...d });
        }
        return NextResponse.json({ from, to, market, ...(await portrait(m.code, m.key, m.rate_vnd, from, to)) });
    } catch (e) {
        console.error("customer-portrait lỗi:", e);
        return NextResponse.json({ error: "Không đọc được số khách của nước này" }, { status: 500 });
    }
}
