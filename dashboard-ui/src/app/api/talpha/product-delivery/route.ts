import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { MARKETS_PUBLIC, REPORT_START_DATE, RULES, campaignMarket, parseCampaign, parseProductCode } from "@/lib/talpha/rules";
import { trackMarket } from "@/lib/talpha/tracking";
import { loadMarketShipments } from "@/lib/talpha/tracking-market";
import { loadTwOrderLedger } from "@/lib/talpha/tw-order-ledger";
import { ledgerStatusLabel } from "@/lib/talpha/market-ledger";
import { deliveryStage } from "@/lib/talpha/delivery-stage";
import { filterByOrderDate, todayVn } from "@/lib/talpha/order-ledger";
import { 
    NO_CAMP, adsByCampProduct, buildProductDelivery, campaignProducts, linkAds, parcelMatcher,
    type AdCampaign, type DeliveryOrder, type LinkedAds,
} from "@/lib/talpha/product-delivery";
import { campProduct, looksLikeCampaign, shortestNames } from "@/lib/talpha/camp-product";
import { CODE_IN_NAME_BY_SHOP, productCodeName, resolveProducts, type ProductRef } from "@/lib/talpha/product-key";
import { getAccess } from "@/lib/talpha/access";
import { canTab } from "@/lib/talpha/access-rules";

export const dynamic = "force-dynamic";

// ═══════════════════════════════════════════════════════════════════
// GIAO HÀNG THEO SẢN PHẨM (Sỹ Anh yêu cầu 17/12/2026, thay tab Theo dõi vận đơn)
//
//   GET ?market=TW|SG|…&from&to=YYYY-MM-DD — đơn LÊN ĐƠN trong khoảng, gom theo sản phẩm.
//
// Đơn + trạng thái đọc ĐÚNG nguồn của Sổ đơn hàng: Đài = loadTwOrderLedger, nước khác = loadMarketShipments.
// Gom theo SẢN PHẨM TRÊN CAMP (19/12/2026, chạy A ship B): đơn → quảng cáo → tên camp → ô sản phẩm (camp-product.ts).
// Đơn TikTok không có mã quảng cáo trong kho nhưng UTM ghi nguyên tên camp. Nước quá nửa đơn không tra được camp
// (UAE chat-sale) thì gom theo hàng ship như cũ, tiền ads nối bằng linkAds. Trả `gom` = "camp" | "hang" để màn hình ghi rõ.
// Tiền ads: camp của người trong team, nước theo tên camp (như P&L theo SP).
// Người không có tab P&L theo SP (sale · vận đơn) chỉ nhận số giao hàng, không nhận tiền ads.
// ═══════════════════════════════════════════════════════════════════

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/** Luật nối kiện ↔ đơn POS theo số điện thoại — chung với ops/talpha_reports/carrier_delivery.py. */
const ORDER_MATCH = (RULES as unknown as { tracking?: { order_match?: { phone_digits?: number; max_gap_days?: number } } }).tracking?.order_match || {};
type ItemRow = { order_id: string; product_name: string | null; variation_name: string | null; barcode: string | null; quantity: number | null };

/** Chuỗi SKU của bảng đối tác ("042 - BLACK + 043 - COFFEE") → sản phẩm. Số lượng chỉ ghi chung cả đơn nên chia đều. */
const fromSku = (shop: string, sku?: string | null) => resolveProducts(shop, { product_name: sku }).map((ref) => ({ ref, qty: 1 }));

type LedgerOrder = DeliveryOrder & { order_id: string | null; phone: string; day: string };

/** Đơn trong kỳ, kèm hàng ship. `byId` = sổ đơn lấy từ POS nên nối thẳng bằng mã đơn; còn lại (bảng đối tác) nối theo số điện thoại. */
async function loadOrders(code: string, rateVnd: number, from: string, to: string): Promise<{ orders: LedgerOrder[]; byId: boolean }> {
    const key = (r: { phone?: string | null; order_date?: string | null; ship_date?: string | null }) => ({
        phone: String(r.phone || ""), day: String(r.order_date || r.ship_date || "").slice(0, 10),
    });
    if (code === "TW") {
        const { rows } = await loadTwOrderLedger(to);
        return {
            orders: filterByOrderDate(rows, from, to, todayVn()).map((r) => ({
                stage: deliveryStage(r.status, r.status_raw), vnd: r.cod_twd * rateVnd, products: fromSku(code, r.sku), order_id: null, ...key(r),
            })),
            byId: false,
        };
    }
    const tm = trackMarket(code);
    const { shipments } = await loadMarketShipments(tm, () => ({ registered: {}, statuses: {} }));
    const inRange = filterByOrderDate(shipments, from, to, todayVn());
    const items = new Map<string, ItemRow[]>();
    if (tm.source === "pos") {
        const rows = await query<ItemRow>(
            `SELECT i.order_id, i.product_name, i.variation_name, i.barcode, i.quantity
             FROM order_items i
             JOIN (SELECT DISTINCT shop_id, order_id FROM vw_orders_std WHERE market = @m) v
               ON v.shop_id = i.shop_id AND v.order_id = i.order_id
             ORDER BY i.order_id, i.product_name, i.variation_name`,
            { m: tm.pos_market || code },
        );
        for (const r of rows) {
            const k = String(r.order_id), list = items.get(k);
            if (list) list.push(r); else items.set(k, [r]);
        }
    }
    const orders = inRange.map((s) => {
        const lines = items.get(String(s.order_id || ""));
        return {
            order_id: String(s.order_id || "") || null, ...key(s),
            stage: deliveryStage(s.status, ledgerStatusLabel(s), !!s.track17_code),
            vnd: (Number(s.cod_local) || 0) * rateVnd,
            products: lines
                ? lines.flatMap((l) => resolveProducts(code, l).map((ref) => ({ ref, qty: Number(l.quantity) || 0 })))
                : fromSku(code, tm.source === "pos" ? null : s.sku),
        };
    });
    return { orders, byId: tm.source === "pos" };
}

type PosOrder = { order_id: string; campaign_id: string | null; camp: string | null; tiktok: boolean; phone: string; day: string; refs: ProductRef[] };

/** MỌI đơn POS của nước (không chỉ trong kỳ) kèm camp mang nó về. */
async function loadPosOrders(code: string): Promise<PosOrder[]> {
    const rows = await query<Omit<ItemRow, "quantity"> & {
        campaign_id: string | null; campaign_name: string | null; phone: string | null; day: string | null;
        ads_source: string | null; utm_campaign: string | null; utm_medium: string | null; utm_content: string | null;
    }>(
        `WITH ad AS (SELECT ad_id, MAX(campaign_id) AS campaign_id FROM fb_ads_data WHERE ad_id IS NOT NULL GROUP BY 1),
              adset AS (SELECT adset_id, MAX(campaign_id) AS campaign_id FROM fb_adset_data WHERE adset_id IS NOT NULL GROUP BY 1),
              camp AS (SELECT DISTINCT ON (campaign_id) campaign_id, campaign_name FROM vw_fb_ads_std
                       WHERE campaign_name IS NOT NULL ORDER BY campaign_id, date DESC)
         SELECT o.order_id, camp.campaign_name, COALESCE(ad.campaign_id, adset.campaign_id) AS campaign_id,
                s.bill_phone_number AS phone, to_char(o.order_date, 'YYYY-MM-DD') AS day, s.ads_source,
                s.p_utm_campaign AS utm_campaign, s.p_utm_medium AS utm_medium, s.p_utm_content AS utm_content,
                i.product_name, i.variation_name, i.barcode
         FROM vw_orders_std o
         LEFT JOIN ad ON ad.ad_id = o.resolved_ad_id::text
         LEFT JOIN adset ON adset.adset_id = o.resolved_adset_id::text
         LEFT JOIN camp ON camp.campaign_id = COALESCE(ad.campaign_id, adset.campaign_id)
         LEFT JOIN sale_order s ON s.shop_id = o.shop_id AND s.id = o.order_id
         LEFT JOIN order_items i ON i.shop_id = o.shop_id AND i.order_id = o.order_id
         WHERE o.market = @m AND o.status_category NOT IN ('HUY', 'DON_THO')
         ORDER BY o.order_id, i.product_name, i.variation_name`,
        { m: code },
    );
    const out = new Map<string, PosOrder>();
    for (const r of rows) {
        const k = String(r.order_id);
        let o = out.get(k);
        if (!o) out.set(k, o = {
            order_id: k, campaign_id: r.campaign_id, phone: String(r.phone || ""), day: r.day || "", refs: [],
            camp: r.campaign_name || [r.utm_campaign, r.utm_medium, r.utm_content].find(looksLikeCampaign) || null,
            tiktok: /tiktok/i.test(r.ads_source || ""),
        });
        if (r.product_name || r.variation_name) o.refs.push(...resolveProducts(code, r));
    }
    return [...out.values()];
}

/** Camp có tiêu tiền trong kỳ của một nước, chỉ người trong team. */
async function loadCamps(marketKey: string, from: string, to: string): Promise<AdCampaign[]> {
    const rows = await query<{ campaign_id: string | null; campaign_name: string | null; spend: number }>(
        `SELECT campaign_id, campaign_name, SUM(spend) AS spend FROM vw_fb_ads_std
         WHERE date BETWEEN @from::date AND @to::date AND spend > 0 GROUP BY 1, 2`,
        { from, to },
    );
    return rows.map((r) => ({ id: String(r.campaign_id || ""), ten: String(r.campaign_name || ""), spend: Number(r.spend) || 0 }))
        .filter((c) => campaignMarket(c.ten).market === marketKey && parseCampaign(c.ten)[1]);
}

/** Gom theo hàng ship (nước không tra được camp): mã 3 số trong tên camp → đơn camp mang về → tên sản phẩm trong tên camp. */
function adsByShippedProduct(code: string, camps: AdCampaign[], orders: LedgerOrder[], pos: PosOrder[]): LinkedAds {
    const ordersOf = campaignProducts(pos);
    const known = [...orders.flatMap((o) => o.products.map((p) => p.ref)), ...[...ordersOf.values()].flat().map((x) => x.ref)];
    return linkAds(camps, ordersOf, known, (cn) => {
        const ma = CODE_IN_NAME_BY_SHOP[code] === false ? null : parseProductCode(cn);
        return ma ? { sp: ma, ma, ten: productCodeName(ma) } : null;
    });
}

export async function GET(req: NextRequest) {
    const sp = req.nextUrl.searchParams;
    const code = String(sp.get("market") || "").toUpperCase();
    const fromIn = sp.get("from") || "", to = sp.get("to") || "";
    const m = MARKETS_PUBLIC.markets.find((x) => x.code === code);
    if (!m || trackMarket(code).code !== code) {
        return NextResponse.json({ error: "Nước này chưa khai hãng vận chuyển nên chưa có số giao hàng" }, { status: 400 });
    }
    if (!DATE_RE.test(fromIn) || !DATE_RE.test(to)) {
        return NextResponse.json({ error: "from/to phải dạng YYYY-MM-DD" }, { status: 400 });
    }
    const from = REPORT_START_DATE && fromIn < REPORT_START_DATE ? REPORT_START_DATE : fromIn;
    try {
        const access = await getAccess(req);
        const showAds = !!access && canTab(access, "product-pnl");
        const [{ orders, byId }, pos, camps] = await Promise.all([
            loadOrders(code, m.rate_vnd, from, to), loadPosOrders(m.code), showAds ? loadCamps(m.key, from, to) : null,
        ]);
        const posById = new Map(pos.map((o) => [o.order_id, o]));
        const byPhone = parcelMatcher(pos, { digits: ORDER_MATCH.phone_digits || 8, maxGapDays: ORDER_MATCH.max_gap_days || 7 });
        const linked = orders.map((o) => {
            const p = byId ? posById.get(o.order_id || "") : byPhone(o);
            return { o, tiktok: !!p?.tiktok, ref: campProduct(code, p?.camp) };
        });
        const byCamp = linked.filter((x) => x.ref).length * 2 >= linked.length;
        const names = shortestNames([
            ...linked.flatMap((x) => x.ref || []), ...(camps || []).flatMap((c) => campProduct(code, c.ten) || []),
        ]);
        const named = (r: ProductRef | null) => r && (names.get(r.sp) || r);
        const rowsIn: DeliveryOrder[] = linked.map(({ o, ref, tiktok }) => (byCamp
            ? { stage: o.stage, vnd: o.vnd, products: [{ ref: named(ref) || NO_CAMP, qty: 1 }], ship: o.products.map((p) => p.ref), tiktok }
            : { stage: o.stage, vnd: o.vnd, products: o.products, tiktok }));
        const ads = camps && (byCamp
            ? adsByCampProduct(camps, (cn) => named(campProduct(code, cn)))
            : adsByShippedProduct(code, camps, orders, pos));
        return NextResponse.json({
            from, to, market: { code: m.code, display: m.display },
            gom: byCamp ? "camp" : "hang",
            ...buildProductDelivery(rowsIn, ads),
            ads: ads && { chua_noi: ads.chua_noi.map(({ ten, spend }) => ({ ten, spend })) },
        });
    } catch (e) {
        console.error("product-delivery lỗi:", e);
        return NextResponse.json({ error: "Không đọc được số giao hàng của nước này" }, { status: 500 });
    }
}
