import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { MARKETS_PUBLIC, PHONE_RULES } from "@/lib/talpha/rules";
import { buildAlerts, posSourceLabel, trackMarket, TRACK_MARKETS } from "@/lib/talpha/tracking";
import { loadMarketShipments, loadPosDraftShipments, partnerSourceLabel } from "@/lib/talpha/tracking-market";
import { buildMarketLedger, mergePosItems, type ProductInfo } from "@/lib/talpha/market-ledger";
import type { Shipment } from "@/lib/talpha/tracking";
import { todayVn, filterByOrderDate } from "@/lib/talpha/order-ledger";

export const dynamic = "force-dynamic";

// ═══════════════════════════════════════════════════════════════════
// SỔ ĐƠN HÀNG — THỊ TRƯỜNG NGOÀI ĐÀI (Sỹ Anh yêu cầu 29/09/2026)
//
//   GET ?market=SG|AE — mọi đơn của nước đó: khách, hàng, trạng thái giao, đèn việc phải làm,
//                       link WhatsApp của khách.
//       &from&to=YYYY-MM-DD — chỉ đơn LÊN ĐƠN trong khoảng (27/10/2026, locTheoNgayLenDon).
//                       Cảnh báo vẫn tính trên mọi đơn rồi mới lọc — đèn của một đơn không
//                       đổi theo khoảng ngày đang xem.
//
// Đơn và trạng thái đọc CHUNG hàm với Theo dõi vận đơn và Đối soát COD (loadMarketShipments):
//   • Singapore: bảng đối tác (partner_orders) + 17TRACK;
//   • UAE, UAE LDP, Saudi (từ 14/12/2026): đơn POS + trạng thái tra ở WeShip.
// Hàng của đơn đọc thêm: Singapore ở cột SKU của bảng đối tác, UAE ở dòng hàng POS (order_items).
// Đơn "Mới" trên POS (chưa xác nhận) nạp THÊM, riêng sổ này (02/12/2026 — Sỹ Anh: "Có, hiện đơn Mới"): loadPosDraftShipments,
// không đi qua buildAlerts. Đọc hỏng thì sổ vẫn hiện đơn chốt + báo `canh_bao_don_moi`.
// Đài Loan KHÔNG đi qua đây: sổ Đài là /api/talpha/order-ledger (bảng NAZA + sao kê NAZA).
// ═══════════════════════════════════════════════════════════════════

type Empty = { registered: Record<string, never>; statuses: Record<string, unknown>; last_sync?: { at: string; ok: boolean } };

/** Hàng của từng đơn. Đọc hỏng thì trả rỗng kèm lời báo — sổ vẫn hiện đơn, chỉ thiếu cột hàng. */
async function loadOrderProducts(code: string, partnerMarket: string | null): Promise<{ map: Map<string, ProductInfo>; loi: string | null }> {
    const map = new Map<string, ProductInfo>();
    try {
        if (partnerMarket) {
            const rows = await query<{ order_no: string; sku: string | null; quantity: number | null }>(
                `SELECT order_no, sku, quantity FROM partner_orders WHERE market = @m`,
                { m: partnerMarket },
            );
            for (const r of rows) {
                const k = String(r.order_no || "").trim();
                if (!k || map.has(k)) continue;
                map.set(k, { sku: String(r.sku || "").trim(), quantity: r.quantity ?? null });
            }
        } else {
            const rows = await query<{ order_id: string; product_name: string | null; variation_name: string | null; quantity: number | null }>(
                `SELECT i.order_id, i.product_name, i.variation_name, i.quantity
                 FROM order_items i
                 JOIN (SELECT DISTINCT shop_id, order_id FROM vw_orders_std WHERE market = @m) v
                   ON v.shop_id = i.shop_id AND v.order_id = i.order_id
                 ORDER BY i.order_id, i.product_name`,
                { m: code },
            );
            for (const [k, p] of mergePosItems(rows)) map.set(k, p);
        }
        return { map, loi: null };
    } catch (e) {
        console.warn("order-ledger/market: không đọc được hàng của đơn:", e);
        return { map, loi: "Không đọc được sản phẩm của đơn — cột Hàng đang trống." };
    }
}

export async function GET(req: NextRequest) {
    const code = String(req.nextUrl.searchParams.get("market") || "").toUpperCase();
    const m = MARKETS_PUBLIC.markets.find((x) => x.code === code);
    const tm = trackMarket(code);
    if (!m || code === "TW" || tm.code !== code) {
        return NextResponse.json({
            error: `market phải là mã một nước ngoài Đài đã khai tracking.markets (${TRACK_MARKETS.filter((x) => x.code !== "TW").map((x) => x.code).join(", ")})`,
        }, { status: 400 });
    }
    try {
        const [{ shipments, store, lastImport }, draftRead] = await Promise.all([
            loadMarketShipments(tm, (): Empty => ({ registered: {}, statuses: {} })),
            loadPosDraftShipments(tm).then(
                (ds) => ({ ds, loi: null as string | null }),
                (e) => {
                    console.warn("order-ledger/market: không đọc được đơn Mới:", e);
                    return { ds: [] as Shipment[], loi: "Không đọc được đơn Mới (chưa xác nhận) trên POS — sổ đang thiếu các đơn này." };
                },
            ),
        ]);
        // Cảnh báo chỉ tính trên đơn đã chốt — đơn Mới chưa gửi hàng, không có gì để "đứng im".
        const alerts = buildAlerts(shipments, new Date(), { staleDays: tm.stale_days });
        const products = await loadOrderProducts(code, tm.source === "partner" ? tm.partner_market : null);
        const sp = req.nextUrl.searchParams;
        const inRange = filterByOrderDate([...shipments, ...draftRead.ds], sp.get("from"), sp.get("to"), todayVn());
        const rows = buildMarketLedger(inRange, products.map, alerts, {
            rateVnd: m.rate_vnd,
            phone: PHONE_RULES[code] ?? null,
            carrier: tm.provider === "weship" ? "WeShip" : tm.provider === "pos" ? (tm.carrier_name || "J&T") : undefined,
            currency: m.currency,
            tzOffset: tm.weship?.tz_offset,
        });
        // `hang` = trạng thái giao hàng lấy của AI — tên ở hàng ô "Theo hãng vận chuyển" (30/11/2026).
        // `tra_duoc`: hãng tra thẳng được bất cứ lúc nào (WeShip: không khoá, không quota) → sổ có nút
        // "Tra ngay". 17TRACK tốn quota nên chỉ tra theo lịch; J&T về cùng đơn POS mỗi giờ.
        const nguon = tm.provider === "weship"
            ? { nhan: "Đơn POS + trạng thái tra ở WeShip", cap_nhat: store.last_sync?.ok ? store.last_sync.at : null, loai: "tra" as const, hang: "WeShip", tra_duoc: true }
            : tm.provider === "pos"
                ? { ...posSourceLabel(tm), cap_nhat: null, loai: "nap" as const, tra_duoc: false }
                : {
                    nhan: partnerSourceLabel(shipments, store as { last_sync?: { register_rejected?: number } }), cap_nhat: lastImport, loai: "nap" as const,
                    hang: shipments.some((s) => s.registered) ? `${tm.partner_label} + 17TRACK` : `bảng đơn ${tm.partner_label}`, tra_duoc: false,
                };
        return NextResponse.json({
            market: { code: m.code, display: m.display, currency: m.currency, symbol: m.symbol, rate_vnd: m.rate_vnd },
            nguon,
            canh_bao: products.loi,
            canh_bao_don_moi: draftRead.loi,
            rows,
        });
    } catch (e) {
        console.error("order-ledger/market lỗi:", e);
        return NextResponse.json({ error: "Không đọc được đơn của nước này" }, { status: 500 });
    }
}
