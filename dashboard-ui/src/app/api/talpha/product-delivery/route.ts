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
    buildProductDelivery, campaignProducts, campaignProductsByParcel, linkAds,
    type AdCampaign, type DeliveryOrder, type PartnerParcel, type PosAdOrder,
} from "@/lib/talpha/product-delivery";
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
// Tiền ads: camp của người trong team, nước theo tên camp (như P&L theo SP); nối về sản phẩm bằng mã 3 số trong tên
// camp, rồi các đơn camp đó mang về, rồi tên sản phẩm trong tên camp — linkAds. P&L theo SP vẫn chỉ nối bằng mã 3 số.
// Người không có tab P&L theo SP (sale · vận đơn) chỉ nhận số giao hàng, không nhận tiền ads.
// ═══════════════════════════════════════════════════════════════════

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/** Luật nối kiện ↔ đơn POS theo số điện thoại — chung với ops/talpha_reports/carrier_delivery.py. */
const ORDER_MATCH = (RULES as unknown as { tracking?: { order_match?: { phone_digits?: number; max_gap_days?: number } } }).tracking?.order_match || {};
type ItemRow = { order_id: string; product_name: string | null; variation_name: string | null; barcode: string | null; quantity: number | null };

/** Chuỗi SKU của bảng đối tác ("042 - BLACK + 043 - COFFEE") → sản phẩm. Số lượng chỉ ghi chung cả đơn nên chia đều. */
const fromSku = (shop: string, sku?: string | null) => resolveProducts(shop, { product_name: sku }).map((ref) => ({ ref, qty: 1 }));

/** Đơn trong kỳ + (nước đọc bảng đối tác) MỌI kiện đã nạp, để biết camp nào bán món nào. */
async function loadOrders(code: string, rateVnd: number, from: string, to: string): Promise<{ orders: DeliveryOrder[]; parcels: PartnerParcel[] | null }> {
    const parcel = (r: { phone?: string | null; order_date?: string | null; ship_date?: string | null; sku?: string | null }): PartnerParcel => ({
        phone: String(r.phone || ""), day: String(r.order_date || r.ship_date || "").slice(0, 10), refs: resolveProducts(code, { product_name: r.sku }),
    });
    if (code === "TW") {
        const { rows } = await loadTwOrderLedger(to);
        return {
            orders: filterByOrderDate(rows, from, to, todayVn()).map((r) => ({
                stage: deliveryStage(r.status, r.status_raw), vnd: r.cod_twd * rateVnd, products: fromSku(code, r.sku),
            })),
            parcels: rows.map(parcel),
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
            stage: deliveryStage(s.status, ledgerStatusLabel(s), !!s.track17_code),
            vnd: (Number(s.cod_local) || 0) * rateVnd,
            products: lines
                ? lines.flatMap((l) => resolveProducts(code, l).map((ref) => ({ ref, qty: Number(l.quantity) || 0 })))
                : fromSku(code, tm.source === "pos" ? null : s.sku),
        };
    });
    return { orders, parcels: tm.source === "pos" ? null : shipments.map(parcel) };
}

/** Tiền ads của một nước, nối về sản phẩm (linkAds). `known` = sản phẩm đã thấy trong đơn của kỳ. */
async function loadAds(m: { key: string; code: string }, from: string, to: string, known: ProductRef[], parcels: PartnerParcel[] | null) {
    const [campRows, orderRows] = await Promise.all([
        query<{ campaign_id: string | null; campaign_name: string | null; spend: number }>(
            `SELECT campaign_id, campaign_name, SUM(spend) AS spend FROM vw_fb_ads_std
             WHERE date BETWEEN @from::date AND @to::date AND spend > 0 GROUP BY 1, 2`,
            { from, to },
        ),
        // Đơn POS → quảng cáo → camp. Lấy MỌI đơn chứ không chỉ trong kỳ: camp chạy từ tháng trước vẫn biết bán món nào.
        query<Omit<ItemRow, "quantity"> & { campaign_id: string | null; phone: string | null; day: string | null }>(
            `WITH ad AS (SELECT ad_id, MAX(campaign_id) AS campaign_id FROM fb_ads_data WHERE ad_id IS NOT NULL GROUP BY 1),
                  adset AS (SELECT adset_id, MAX(campaign_id) AS campaign_id FROM fb_adset_data WHERE adset_id IS NOT NULL GROUP BY 1)
             SELECT o.order_id, COALESCE(ad.campaign_id, adset.campaign_id) AS campaign_id, s.bill_phone_number AS phone,
                    to_char(o.order_date, 'YYYY-MM-DD') AS day, i.product_name, i.variation_name, i.barcode
             FROM vw_orders_std o
             LEFT JOIN ad ON ad.ad_id = o.resolved_ad_id::text
             LEFT JOIN adset ON adset.adset_id = o.resolved_adset_id::text
             LEFT JOIN sale_order s ON s.shop_id = o.shop_id AND s.id = o.order_id
             LEFT JOIN order_items i ON i.shop_id = o.shop_id AND i.order_id = o.order_id
             WHERE o.market = @m AND o.status_category NOT IN ('HUY', 'DON_THO')
             ORDER BY o.order_id, i.product_name, i.variation_name`,
            { m: m.code },
        ),
    ]);
    const camps: AdCampaign[] = [];
    for (const r of campRows) {
        const ten = String(r.campaign_name || "");
        if (campaignMarket(ten).market !== m.key || !parseCampaign(ten)[1]) continue;
        camps.push({ id: String(r.campaign_id || ""), ten, spend: Number(r.spend) || 0 });
    }
    const posOrders = new Map<string, PosAdOrder>();
    for (const r of orderRows) {
        const k = String(r.order_id);
        let o = posOrders.get(k);
        if (!o) posOrders.set(k, o = { campaign_id: r.campaign_id, phone: String(r.phone || ""), day: r.day || "", refs: [] });
        if (r.product_name || r.variation_name) o.refs.push(...resolveProducts(m.code, r));
    }
    const ordersOf = parcels
        ? campaignProductsByParcel(parcels, [...posOrders.values()], { digits: ORDER_MATCH.phone_digits || 8, maxGapDays: ORDER_MATCH.max_gap_days || 7 })
        : campaignProducts([...posOrders.values()]);
    const hasCode = CODE_IN_NAME_BY_SHOP[m.code] !== false;
    return linkAds(camps, ordersOf, [...known, ...[...ordersOf.values()].flat().map((x) => x.ref)], (cn) => {
        const ma = hasCode ? parseProductCode(cn) : null;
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
        const { orders, parcels } = await loadOrders(code, m.rate_vnd, from, to);
        const ads = showAds ? await loadAds(m, from, to, orders.flatMap((o) => o.products.map((p) => p.ref)), parcels) : null;
        return NextResponse.json({
            from, to, market: { code: m.code, display: m.display },
            ...buildProductDelivery(orders, ads),
            ads: ads && { chua_noi: ads.chua_noi.map(({ ten, spend }) => ({ ten, spend })) },
        });
    } catch (e) {
        console.error("product-delivery lỗi:", e);
        return NextResponse.json({ error: "Không đọc được số giao hàng của nước này" }, { status: 500 });
    }
}
