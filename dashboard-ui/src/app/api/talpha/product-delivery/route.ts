import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { MARKETS_PUBLIC, REPORT_START_DATE, campaignMarket, parseCampaign, parseProductCode } from "@/lib/talpha/rules";
import { trackMarket } from "@/lib/talpha/tracking";
import { loadMarketShipments } from "@/lib/talpha/tracking-market";
import { loadTwOrderLedger } from "@/lib/talpha/tw-order-ledger";
import { ledgerStatusLabel } from "@/lib/talpha/market-ledger";
import { deliveryStage } from "@/lib/talpha/delivery-stage";
import { filterByOrderDate, todayVn } from "@/lib/talpha/order-ledger";
import { buildProductDelivery, type DeliveryOrder } from "@/lib/talpha/product-delivery";
import { CODE_IN_NAME_BY_SHOP, productCodeName, resolveProducts } from "@/lib/talpha/product-key";
import { getAccess } from "@/lib/talpha/access";
import { canTab } from "@/lib/talpha/access-rules";

export const dynamic = "force-dynamic";

// ═══════════════════════════════════════════════════════════════════
// GIAO HÀNG THEO SẢN PHẨM (Sỹ Anh yêu cầu 17/12/2026, thay tab Theo dõi vận đơn)
//
//   GET ?market=TW|SG|…&from&to=YYYY-MM-DD — đơn LÊN ĐƠN trong khoảng, gom theo sản phẩm.
//
// Đơn + trạng thái đọc ĐÚNG nguồn của Sổ đơn hàng: Đài = loadTwOrderLedger, nước khác = loadMarketShipments.
// Tiền ads = cùng cách với P&L theo SP: camp của người trong team, mã 3 số trong tên camp, nước theo tên camp.
// Người không có tab P&L theo SP (sale · vận đơn) chỉ nhận số giao hàng, không nhận tiền ads.
// ═══════════════════════════════════════════════════════════════════

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
type ItemRow = { order_id: string; product_name: string | null; variation_name: string | null; barcode: string | null; quantity: number | null };

/** Chuỗi SKU của bảng đối tác ("042 - BLACK + 043 - COFFEE") → sản phẩm. Số lượng chỉ ghi chung cả đơn nên chia đều. */
const fromSku = (shop: string, sku?: string | null) => resolveProducts(shop, { product_name: sku }).map((ref) => ({ ref, qty: 1 }));

async function loadOrders(code: string, rateVnd: number, from: string, to: string): Promise<DeliveryOrder[]> {
    if (code === "TW") {
        const { rows } = await loadTwOrderLedger(to);
        return filterByOrderDate(rows, from, to, todayVn()).map((r) => ({
            stage: deliveryStage(r.status, r.status_raw), vnd: r.cod_twd * rateVnd, products: fromSku(code, r.sku),
        }));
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
    return inRange.map((s) => {
        const lines = items.get(String(s.order_id || ""));
        return {
            stage: deliveryStage(s.status, ledgerStatusLabel(s), !!s.track17_code),
            vnd: (Number(s.cod_local) || 0) * rateVnd,
            products: lines
                ? lines.flatMap((l) => resolveProducts(code, l).map((ref) => ({ ref, qty: Number(l.quantity) || 0 })))
                : fromSku(code, tm.source === "pos" ? null : s.sku),
        };
    });
}

/** Tiền ads của một nước: theo mã 3 số, và tổng (kể cả camp không ghi mã). */
async function loadAds(marketKey: string, from: string, to: string) {
    const rows = await query<{ campaign_name: string | null; spend: number }>(
        `SELECT campaign_name, SUM(spend) AS spend FROM vw_fb_ads_std
         WHERE date BETWEEN @from::date AND @to::date AND spend > 0 GROUP BY 1`,
        { from, to },
    );
    const theo_ma = new Map<string, number>();
    let tong = 0, khong_ma = 0;
    for (const r of rows) {
        const cn = String(r.campaign_name || "");
        if (campaignMarket(cn).market !== marketKey || !parseCampaign(cn)[1]) continue;
        const spend = Number(r.spend) || 0, code = parseProductCode(cn);
        tong += spend;
        if (code) theo_ma.set(code, (theo_ma.get(code) || 0) + spend);
        else khong_ma += spend;
    }
    return { theo_ma, tong, khong_ma };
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
        const [orders, ads] = await Promise.all([
            loadOrders(code, m.rate_vnd, from, to),
            showAds ? loadAds(m.key, from, to) : null,
        ]);
        const linkable = CODE_IN_NAME_BY_SHOP[code] !== false;
        return NextResponse.json({
            from, to, market: { code: m.code, display: m.display },
            ...buildProductDelivery(orders, ads && { ...ads, noi_duoc: linkable }, productCodeName),
            ads: ads && { noi_duoc: linkable, khong_ma: ads.khong_ma },
        });
    } catch (e) {
        console.error("product-delivery lỗi:", e);
        return NextResponse.json({ error: "Không đọc được số giao hàng của nước này" }, { status: 500 });
    }
}
