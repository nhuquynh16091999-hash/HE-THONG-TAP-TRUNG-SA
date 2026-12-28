// ═══════════════════════════════════════════════════════════════════
// Giá vốn và phí ship của TỪNG ĐƠN đã chốt — dùng chung cho tab P&L (/api/talpha/pnl-costs)
// và tab P&L theo SP (/api/talpha/product-pnl). Một chỗ tính, hai tab không lệch nhau.
//
// Cùng tập đơn với cột Doanh Số của file TỔNG TEAM: đơn trên POS trừ huỷ, nháp và đơn trống,
// ngày theo giờ Việt Nam. Tiền đơn quy VND như Sheet: (cod > 0 ? cod : total_price) ÷ số chia
// của shop × tỷ giá.
//
// GIÁ VỐN: mã 3 số trong tên sản phẩm POS ("011-ATTL birth month set", "040 - VONGVANG1")
// → giá tệ trong talpha_rules.json → products, quy VND theo cost_rate_rmb_vnd. Cùng cách
// Sổ đơn hàng đọc cột SKU của file đối tác (productCodes · costPriceVnd). Tên gõ tay không
// có mã thì tra product_name_aliases; shop UAE đánh số sản phẩm riêng nên tra giá theo tên
// (markets.UAE.product_costs_vnd, bằng đồng). Không đi qua vw_orders_std: view nối qua bảng
// product_catalog, mà bảng đó 0 dòng từ ngày dựng dự án nên cogs_vnd của view luôn 0.
// Mã chưa khai giá KHÔNG coi là 0 — trả ra danh sách thiếu.
// Đài, Singapore, Nhật (28/12/2026): mã và số cái lấy ở BẢNG GỬI KHO, ghép đơn POS theo số điện thoại
// (lib/talpha/shipped-goods.ts) — kho gửi mã khác và nhiều cái hơn POS ghi. Đơn chưa có ở bảng kho mới
// tính theo POS như trên.
//
// PHÍ SHIP — ƯỚC TÍNH, vì phí từng đơn chỉ có khi 3PL gửi sao kê:
//   • Đài (TW): phí trung bình một kiện trong các kỳ sao kê NAZA đã tải lên.
//   • Singapore (SG): bảng giá shipping_fees.SG tính cho TỪNG đơn — chặng đầu theo 0,1 kg
//     (cân lấy trung bình kiện NAZA Đài, cùng loại hàng) + chặng cuối + phí gửi lẻ + phí
//     thu hộ COD (% tiền của chính đơn đó, có mức sàn).
//   • UAE (AE): bảng giá D&T Fulfillment shipping_fees.AE — phí fulfillment theo bậc số đơn
//     trung bình/ngày + vận chuyển đơn thành công (đồng giá dưới 1 kg) + thu hộ COD % tiền đơn.
//     UAE LDP (AEL, 27/11/2026) cùng kho D&T: shipping_fees.AEL mượn bảng AE (same_as) — mọi shop
//     có bảng kiểu D&T (fulfillment_fee_tiers) đi chung một cách tính, bậc theo đơn/ngày của TỪNG shop.
//     Ả Rập Saudi (SA, 01/12/2026): bảng D&T riêng shipping_fees.SA — ship có VAT 10%, thu hộ 3 SAR cố định
//     một đơn (dntDeliveredFee nhận cả hai kiểu).
//   • Nhật (JP, 13/10/2026): bảng giá NAZA shipping_fees.JP (lib/talpha/jp-shipping-fee.ts) — cước
//     theo bậc 0,5 kg (cân lấy từ kiện NAZA Đài như Singapore) + thu hộ theo bậc tiền COD (yên).
//   • Việt Nam (VN, 12/11/2026): phí J&T cố định một đơn (shipping_fees.VN: packing + delivery),
//     giá vốn cố định một đơn (markets.Vietnam.cogs_per_order_vnd) — Sỹ Anh chốt 1.000đ + 16.000đ (13/11/2026).
//   • Nước khác: không đoán — null để giao diện ghi "thiếu".
// ═══════════════════════════════════════════════════════════════════
import { query } from "@/lib/db";
import {
    COST_RATE_RMB_VND, EXCHANGE_RATES, POS_TIMEZONE, RULES, SHOP2MKT,
    costPriceVnd, posMoneyDivisor,
} from "@/lib/talpha/rules";
import { productCodes } from "@/lib/talpha/order-ledger";
import { ALIASES, CODE_IN_NAME_BY_SHOP, COST_BY_BARCODE, COST_BY_NAME, nameKey } from "@/lib/talpha/product-key";
import { JP_FEE_SCHEDULE, jpFreightRmb, jpShippingFeeVnd } from "@/lib/talpha/jp-shipping-fee";
import { matchShipped, parcelCost, toParcel, type Parcel } from "@/lib/talpha/shipped-goods";
import type { TrackingStore } from "@/lib/talpha/tw-order-ledger";
import { dntDeliveredFee, dntFeeText, dntReturnText, type DntFees } from "@/lib/talpha/dnt-fees";
import { readStoreFresh } from "@/lib/talpha/store";

type FeeLine = { ship_fee?: number; op_fee?: number; chargeable_kg?: number | null };
type Statement = {
    naza?: {
        summary?: { rate_rmb_vnd?: number | null; fees_combined?: boolean };
        fee_lines?: FeeLine[];
    };
};
type SgFees = {
    first_leg_per_100g?: { thuong?: number };
    last_leg?: { first_2kg?: number; extra_per_kg?: number };
    cod_fee?: { pct?: number; min?: number };
    single_parcel_fee?: number;
};
type AeFees = DntFees;

const FEES = (RULES as unknown as { shipping_fees?: Record<string, unknown> }).shipping_fees || {};
const SG_FEES = (FEES.SG as SgFees | undefined) || null;
/** Shop có bảng giá kiểu D&T Fulfillment (UAE "AE", UAE LDP "AEL" mượn bảng AE): mã shop → bảng phí.
 *  Nhận theo HÌNH bảng (có fulfillment_fee_tiers), không gõ cứng mã shop. */
const DNT_FEES: Record<string, AeFees> = Object.fromEntries(Object.entries(FEES)
    .filter(([k, v]) => !k.startsWith("_") && !!v && typeof v === "object" && Array.isArray((v as AeFees).fulfillment_fee_tiers))
    .map(([k, v]) => [k.toUpperCase(), v as AeFees]));

/** Phí fulfillment D&T theo bậc: bậc đầu tiên có trần ≥ số đơn trung bình/ngày; vượt hết thì bậc cuối. */
function dntFulfillmentFee(fees: AeFees, ordersPerDay: number): number | null {
    const bac = [...(fees.fulfillment_fee_tiers || [])].sort((a, b) => a.max_orders_per_day - b.max_orders_per_day);
    if (!bac.length) return null;
    return (bac.find((b) => ordersPerDay < b.max_orders_per_day) || bac[bac.length - 1]).fee;
}

// Bí danh tên gõ tay, mã vạch, giá theo tên từng shop: lib/talpha/product-key.ts (dùng chung với màn Giao hàng theo SP).
export { nameKey };

// Giá vốn CỐ ĐỊNH MỘT ĐƠN (markets.*.cogs_per_order_vnd) — shop bán nhiều loại hàng rẻ đồng giá
// (hạt giống VN: 1.000đ/đơn, Sỹ Anh chốt 12/11/2026). Khai thì thắng mọi cách tra theo tên/mã.
const COST_PER_ORDER: Record<string, number> = {};
for (const m of Object.values(RULES.markets as Record<string, { shop_label?: string; cogs_per_order_vnd?: number }>)) {
    if (m && typeof m === "object" && m.shop_label && Number(m.cogs_per_order_vnd) > 0) {
        COST_PER_ORDER[String(m.shop_label).toUpperCase()] = Number(m.cogs_per_order_vnd);
    }
}
// Phí ship CỐ ĐỊNH MỘT ĐƠN (shipping_fees.<shop> có packing/delivery là số) — J&T Việt Nam.
type FlatFee = { partner?: string; packing?: number; delivery?: number; cod_flat?: number; cod_pct?: number };
function flatShipLocal(shop: string, local: number): number | null {
    const f = FEES[shop] as FlatFee | undefined;
    if (!f || typeof f.packing !== "number" || typeof f.delivery !== "number") return null;
    return f.packing + f.delivery + (f.cod_flat || 0) + (f.cod_pct || 0) * local;
}

/** Nước có bảng gửi kho: Đài (kho "tracking", nạp từ bảng đối tác) + các nước ở partner_orders.sheets. */
const TRACKING = (RULES as unknown as { tracking?: { partner_file?: { sheet_id?: string }; order_match?: { phone_digits?: number; max_gap_days?: number } } }).tracking;
const PARTNER_SHEETS = (RULES as unknown as { partner_orders?: { sheets?: { shop_label?: string }[] } }).partner_orders?.sheets || [];
const WAREHOUSE_SHOPS = [
    ...(TRACKING?.partner_file?.sheet_id ? ["TW"] : []),
    ...PARTNER_SHEETS.map((x) => String(x.shop_label || "").toUpperCase()).filter(Boolean),
];

/**
 * Đơn POS ("<SHOP>-<id>") → kiện kho đã gửi. Ghép trên MỌI đơn của shop chứ không chỉ trong kỳ: ghép một-một mà
 * chỉ nhìn trong kỳ thì cùng một đơn, xem 7 ngày và xem 30 ngày có thể ra hai kiện khác nhau.
 */
async function loadShipped(shops: string[]): Promise<Map<string, Parcel>> {
    const out = new Map<string, Parcel>();
    if (!shops.length) return out;
    const [pos, partner, tw] = await Promise.all([
        query<{ id: string; shop: string; phone: string | null; day: string }>(
            `SELECT id, UPPER(shop_label) AS shop, bill_phone_number AS phone,
                    to_char(date_in_tz(inserted_at, @tz), 'YYYY-MM-DD') AS day
             FROM sale_order
             WHERE UPPER(shop_label) = ANY(@shops) AND status_category NOT IN ('HUY', 'DON_THO')
             ORDER BY shop_label, id`,
            { shops, tz: POS_TIMEZONE },
        ),
        query<{ shop: string; order_no: string | null; phone: string | null; order_date: string | null; ship_date: string | null; sku: string | null; quantity: string | number | null; status: string | null }>(
            `SELECT UPPER(shop_label) AS shop, order_no, phone, sku, quantity, status,
                    to_char(order_date, 'YYYY-MM-DD') AS order_date, to_char(ship_date, 'YYYY-MM-DD') AS ship_date
             FROM partner_orders WHERE UPPER(shop_label) = ANY(@shops)
             ORDER BY shop_label, row_no`,
            { shops },
        ),
        shops.includes("TW") ? readStoreFresh<TrackingStore>("tracking", { statuses: {}, partner: {} }) : null,
    ]);
    const twRows = Object.entries(tw?.partner || {}).map(([k, p]) => ({
        shop: "TW", order_no: p.order_no || k, phone: p.phone, sku: p.sku, quantity: p.quantity,
        order_date: tw!.statuses[k]?.order_date || p.order_date, ship_date: p.ship_date, status: tw!.statuses[k]?.status,
    }));
    const opt = { digits: TRACKING?.order_match?.phone_digits || 8, maxGapDays: TRACKING?.order_match?.max_gap_days || 7 };
    for (const shop of shops) {
        const parcels = [...partner, ...twRows].filter((r) => r.shop === shop).map(toParcel).filter((p): p is Parcel => !!p);
        const orders = pos.filter((o) => o.shop === shop).map((o) => ({ key: `${shop}-${o.id}`, phone: String(o.phone || ""), day: o.day }));
        for (const [k, p] of matchShipped(orders, parcels, opt)) out.set(k, p);
    }
    return out;
}

/** Đọc kho sao kê NAZA (Đài): phí trung bình một kiện + cân tính phí trung bình. */
async function loadNazaFeeStats() {
    const store = await readStoreFresh<{ statements: Statement[] }>("cod_statements", { statements: [] });
    let parcelCount = 0, vnd = 0, periodCount = 0, weighedParcels = 0, totalKg = 0, total100gSteps = 0, total500gSteps = 0;
    for (const s of store.statements || []) {
        const lines = s.naza?.fee_lines || [];
        if (!lines.length) continue;
        periodCount += 1;
        const rate = s.naza?.summary?.rate_rmb_vnd || COST_RATE_RMB_VND;
        // File gộp "phí vận chuyển + phí thao tác" vào một cột thì op_fee đã nằm trong ship_fee.
        const feesCombined = !!s.naza?.summary?.fees_combined;
        for (const l of lines) {
            const rmb = Math.abs(Number(l.ship_fee || 0)) + (feesCombined ? 0 : Math.abs(Number(l.op_fee || 0)));
            parcelCount += 1;
            vnd += rmb * rate;
            const kg = Number(l.chargeable_kg || 0);
            if (kg > 0) {
                weighedParcels += 1;
                totalKg += kg;
                // Chặng đầu Singapore tính theo TỪNG 0,1 kg — làm tròn lên từng kiện rồi mới lấy trung bình.
                total100gSteps += Math.ceil(kg * 10 - 1e-9);
                // Cước Nhật tính theo bậc 0,5 kg — cũng làm tròn lên từng kiện (tối thiểu 1 bậc).
                total500gSteps += Math.max(1, Math.ceil(kg * 2 - 1e-9));
            }
        }
    }
    return {
        tw: parcelCount ? { per_order_vnd: vnd / parcelCount, parcels: parcelCount, periods: periodCount } : null,
        can: weighedParcels ? { kg_tb: totalKg / weighedParcels, nac_100g_tb: total100gSteps / weighedParcels, bac_500g_tb: total500gSteps / weighedParcels, kien: weighedParcels } : null,
    };
}

/** Phí ship một đơn Singapore theo bảng giá (RMB). null = thiếu bảng giá hoặc thiếu cân. */
function shipSgRmb(codRmb: number, can: { kg_tb: number; nac_100g_tb: number } | null): number | null {
    const f = SG_FEES;
    if (!f || !can || !f.first_leg_per_100g?.thuong || !f.last_leg?.first_2kg) return null;
    const firstLeg = f.first_leg_per_100g.thuong * can.nac_100g_tb;
    const lastLeg = f.last_leg.first_2kg + Math.max(0, can.kg_tb - 2) * (f.last_leg.extra_per_kg || 0);
    const cod = Math.max((f.cod_fee?.pct || 0) * codRmb, f.cod_fee?.min || 0);
    return firstLeg + lastLeg + cod + (f.single_parcel_fee || 0);
}

/**
 * Một dòng hàng của đơn, đã tra giá. `sp` = khoá sản phẩm để gom tab P&L theo SP:
 * mã 3 số ("040"), hoặc "<SHOP>:<TÊN>" cho hàng tra giá theo tên (UAE), hoặc
 * "?:<tên>" khi chưa tra được giá. Dòng ghép nhiều mã ("042 - BLACK + 043 - COFFEE")
 * tách thành nhiều dòng, mỗi mã một dòng, cùng số lượng.
 */
export type OrderLine = { sp: string; ten: string; qty: number; gia_vnd: number | null };
export type OrderCost = {
    key: string; shop: string; d: string;
    /** Tiền đơn quy VND — cùng cách Sheet tính cột Doanh Số. */
    vnd: number;
    cogs: number;
    /** true = mọi dòng hàng đều đã có giá vốn. */
    du: boolean;
    /** Phí ship ước tính (VND); null = nước chưa có sao kê/bảng giá. */
    ship: number | null;
    dong: OrderLine[];
};
export type MissingCost = { ma: string; ten: string; qty: number; orders: number };

/**
 * `chiShop` (phân quyền theo team, 05/10/2026): chỉ giữ đơn của shop được xem (mã "TW"…).
 * Bỏ trống = mọi shop. Lọc ngay từ dòng đầu nên mã thiếu giá, cơ sở phí ship cũng chỉ
 * còn của nước đó.
 */
export async function computeOrderCosts(from: string, to: string, shopFilter?: (shop: string) => boolean): Promise<{
    don: OrderCost[]; thieu: MissingCost[]; ship_basis: Record<string, string>;
    /** Nước tính giá vốn theo bảng gửi kho: mấy đơn đã có ở bảng kho, mấy đơn còn phải tính theo POS. */
    cogs_basis: Record<string, { kho: number; pos: number }>;
}> {
    const rows = await query(
        `
            WITH don AS (
                SELECT id, shop_id, UPPER(shop_label) AS shop,
                       date_in_tz(inserted_at, @tz) AS d,
                       COALESCE(cod, 0) AS cod, COALESCE(total_price, 0) AS total_price
                FROM sale_order
                WHERE date_in_tz(inserted_at, @tz) BETWEEN @from::date AND @to::date
                  AND status_category NOT IN ('HUY', 'DON_THO')
                  -- Đơn trống (0 sản phẩm, 0 tiền) — Sheet không đếm (sql_is_empty_order).
                  -- total_quantity là chuỗi: không phải số thì coi như 0 (như SAFE_CAST cũ).
                  AND NOT (COALESCE(CASE WHEN total_quantity ~ '^[[:space:]]*[-+]?([0-9]+[.]?[0-9]*|[.][0-9]+)([eE][-+]?[0-9]+)?[[:space:]]*$'
                                         THEN total_quantity::float8 END, 0) = 0
                           AND COALESCE(total_price, 0) = 0 AND COALESCE(cod, 0) = 0)
            )
            SELECT don.id, don.shop, to_char(don.d, 'YYYY-MM-DD') AS d, don.cod, don.total_price,
                   i.product_name, i.variation_name, i.barcode, COALESCE(i.quantity, 0) AS qty
            FROM don
            LEFT JOIN order_items i
                   ON i.order_id = don.id AND i.shop_id = don.shop_id
            -- Thứ tự cố định: thứ tự dòng quyết định thứ tự danh sách trả về và tên SP thiếu giá vốn lấy từ dòng
            -- nào — không ORDER BY thì mỗi lần / mỗi máy một kiểu (16/11/2026).
            ORDER BY don.shop, don.id, i.product_name, i.variation_name, i.barcode`,
        { from, to, tz: POS_TIMEZONE },
    );

    const shipped = await loadShipped(WAREHOUSE_SHOPS.filter((s) => (!shopFilter || shopFilter(s)) && (rows as any[]).some((r) => r.shop === s)));

    const orderMap = new Map<string, OrderCost>();
    const missing = new Map<string, { ma: string; ten: string; qty: number; don: Set<string> }>();
    for (const r of rows as any[]) {
        if (shopFilter && !shopFilter(r.shop)) continue;
        const key = `${r.shop}-${r.id}`;
        let o = orderMap.get(key);
        if (!o) {
            const local = (Number(r.cod) > 0 ? Number(r.cod) : Number(r.total_price)) / posMoneyDivisor(r.shop);
            o = { key, shop: r.shop, d: r.d, vnd: local * (EXCHANGE_RATES[SHOP2MKT[r.shop]] || 0), cogs: 0, du: true, ship: null, dong: [] };
            orderMap.set(key, o);
        }
        if (r.product_name == null && r.variation_name == null) {   // đơn không có dòng hàng
            if (!shipped.has(key)) o.du = false;
            continue;
        }
        const name = `${r.product_name || ""} ${r.variation_name || ""}`.trim();
        const qty = Number(r.qty || 0);
        if (COST_PER_ORDER[r.shop] !== undefined) {   // giá theo đơn — chia đều cho từng cái ở vòng sau
            o.dong.push({ sp: `${r.shop}:${nameKey(name) || "(KHÔNG TÊN)"}`, ten: name, qty, gia_vnd: null });
            continue;
        }
        const recordMissing = (code: string) => {
            const t = missing.get(code) || { ma: code, ten: name, qty: 0, don: new Set<string>() };
            t.qty += qty; t.don.add(key); missing.set(code, t);
            o!.du = false;
            o!.dong.push({ sp: `?:${name || "(không tên)"}`, ten: name, qty, gia_vnd: null });
        };
        // Tên khai tay ở product_name_aliases thắng; sau đó giá theo tên của shop (UAE); cuối cùng
        // mới đọc mã 3 số trong tên (chỉ ở shop đặt tên theo mã của bảng giá).
        const biDanh = ALIASES[nameKey(name)];
        const barcodePrice = r.barcode ? COST_BY_BARCODE[r.shop]?.[String(r.barcode).trim()] : undefined;
        const costByName = COST_BY_NAME[r.shop]?.[nameKey(name)];
        if (!biDanh && barcodePrice) {
            o.cogs += barcodePrice.gia * qty;
            o.dong.push({ sp: `${r.shop}:${barcodePrice.ten}`, ten: name, qty, gia_vnd: barcodePrice.gia });
            continue;
        }
        if (!biDanh && costByName !== undefined) {
            o.cogs += costByName * qty;
            o.dong.push({ sp: `${r.shop}:${nameKey(name)}`, ten: name, qty, gia_vnd: costByName });
            continue;
        }
        const codes = biDanh ? [biDanh] : CODE_IN_NAME_BY_SHOP[r.shop] === false ? [] : productCodes(name);
        if (shipped.has(key)) {   // giá theo hàng kho gửi — tính cho cả đơn ở vòng sau; dòng vẫn mang sản phẩm ĐÃ BÁN
            for (const sp of codes.length ? codes : [`${r.shop}:${nameKey(name) || "(KHÔNG TÊN)"}`]) o.dong.push({ sp, ten: name, qty, gia_vnd: null });
            continue;
        }
        if (!codes.length) { recordMissing(name || "(không tên)"); continue; }
        for (const c of codes) {
            const unitCost = costPriceVnd(c);
            if (unitCost === null) { recordMissing(c); continue; }
            o.cogs += unitCost * qty;
            o.dong.push({ sp: c, ten: name, qty, gia_vnd: unitCost });
        }
    }

    // Đơn đã có ở bảng gửi kho: tiền hàng = mã × số cái kho gửi. Số cái chia cho các dòng POS theo tỷ lệ số lượng
    // trên POS, giá một cái lấy trung bình cả kiện — P&L theo SP vẫn gom theo món đã bán (khớp với tiền ads của camp).
    const cogs_basis: Record<string, { kho: number; pos: number }> = {};
    for (const o of orderMap.values()) {
        if (!WAREHOUSE_SHOPS.includes(o.shop)) continue;
        const b = (cogs_basis[o.shop] ||= { kho: 0, pos: 0 });
        const p = shipped.get(o.key);
        if (!p) { b.pos += 1; continue; }
        b.kho += 1;
        const c = parcelCost(p, costPriceVnd);
        for (const x of c.missing) {
            const t = missing.get(x.ma) || { ma: x.ma, ten: x.ma, qty: 0, don: new Set<string>() };
            t.qty += x.qty; t.don.add(o.key); missing.set(x.ma, t);
        }
        o.du = !c.missing.length;
        o.cogs = o.du ? c.cost : 0;
        if (!o.dong.length) o.dong.push({ sp: `${o.shop}:(KHÔNG TÊN)`, ten: "(đơn không có dòng hàng)", qty: 1, gia_vnd: null });
        const posQty = o.dong.reduce((s, x) => s + (x.qty || 0), 0);
        for (const x of o.dong) {
            x.qty = c.units * (posQty > 0 ? (x.qty || 0) / posQty : 1 / o.dong.length);
            x.gia_vnd = o.du ? c.cost / c.units : null;
        }
    }

    for (const o of orderMap.values()) {
        const cost = COST_PER_ORDER[o.shop];
        if (cost === undefined) continue;
        o.cogs = cost; o.du = true;
        const units = o.dong.reduce((s, x) => s + (x.qty || 0), 0);
        for (const x of o.dong) x.gia_vnd = units > 0 ? cost / units : 0;
    }

    const naza = await loadNazaFeeStats();
    // UAE, UAE LDP, Saudi: bậc phí fulfillment theo số đơn TRUNG BÌNH/NGÀY của khoảng đang xem, tính riêng từng shop.
    const dayCount = Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1);
    const dnt: Record<string, { orders: number; fulfill: number | null; rate: number }> = {};
    for (const shop of Object.keys(DNT_FEES)) {
        const orders = [...orderMap.values()].filter((o) => o.shop === shop).length;
        dnt[shop] = { orders, fulfill: dntFulfillmentFee(DNT_FEES[shop], orders / dayCount), rate: EXCHANGE_RATES[SHOP2MKT[shop]] || 0 };
    }
    const jpRate = EXCHANGE_RATES[SHOP2MKT.JP] || 0;
    for (const o of orderMap.values()) {
        if (o.shop === "TW") o.ship = naza.tw ? naza.tw.per_order_vnd : null;
        else if (o.shop === "SG") {
            const rmb = shipSgRmb(o.vnd / COST_RATE_RMB_VND, naza.can);
            o.ship = rmb === null ? null : rmb * COST_RATE_RMB_VND;
        } else if (DNT_FEES[o.shop]) {
            const f = DNT_FEES[o.shop], x = dnt[o.shop];
            o.ship = x.fulfill === null || !f.delivered_ship_fee || !x.rate ? null
                : dntDeliveredFee(f, x.fulfill, o.vnd / x.rate) * x.rate;
        } else if (o.shop === "JP") {
            o.ship = jpRate ? jpShippingFeeVnd(o.vnd / jpRate, naza.can ? naza.can.bac_500g_tb : null, jpRate, COST_RATE_RMB_VND) : null;
        } else {
            const rate = EXCHANGE_RATES[SHOP2MKT[o.shop]] || 0;
            const local = rate ? flatShipLocal(o.shop, o.vnd / rate) : null;
            o.ship = local === null ? null : local * rate;
        }
    }

    // Cơ sở ước tính phí ship từng nước — giao diện in ra để người đọc biết số từ đâu.
    const fmt = (n: number) => Math.round(n).toLocaleString("vi-VN");
    const tbShip = (shop: string) => {
        const ds = [...orderMap.values()].filter((o) => o.shop === shop && o.ship !== null);
        return ds.length ? ds.reduce((s, o) => s + (o.ship || 0), 0) / ds.length : null;
    };
    const ship_basis: Record<string, string> = {};
    if (naza.tw) {
        ship_basis.TW = `${fmt(naza.tw.per_order_vnd)}đ/đơn = trung bình ${fmt(naza.tw.parcels)} kiện trong ${naza.tw.periods} kỳ sao kê NAZA (phí vận chuyển + phí thao tác, quy VND theo tỷ giá từng kỳ).`;
    }
    const sg = tbShip("SG");
    if (SG_FEES && naza.can && sg !== null) {
        ship_basis.SG = `trung bình ${fmt(sg)}đ/đơn theo bảng giá Singapore: chặng đầu `
            + `${SG_FEES.first_leg_per_100g?.thuong} tệ/0,1 kg × ${naza.can.nac_100g_tb.toFixed(2)} (cân tính phí trung bình `
            + `${naza.can.kg_tb.toFixed(2)} kg của ${fmt(naza.can.kien)} kiện NAZA Đài) + chặng cuối ${SG_FEES.last_leg?.first_2kg} tệ `
            + `+ gửi lẻ ${SG_FEES.single_parcel_fee || 0} tệ + thu hộ COD ${((SG_FEES.cod_fee?.pct || 0) * 100).toFixed(0)}% tiền đơn `
            + `(tối thiểu ${SG_FEES.cod_fee?.min || 0} tệ), quy ${fmt(COST_RATE_RMB_VND)}đ/tệ. Chưa gồm phí hàng hoàn.`;
    }
    for (const [shop, f] of Object.entries(DNT_FEES)) {
        const avg = tbShip(shop), x = dnt[shop];
        if (avg === null) continue;
        const cur = (RULES.markets[SHOP2MKT[shop]] as { currency?: string } | undefined)?.currency || "AED";
        ship_basis[shop] = `trung bình ${fmt(avg)}đ/đơn theo bảng giá ${f.partner || "D&T Fulfillment"}: `
            + `fulfillment ${x.fulfill} ${cur} (${(x.orders / dayCount).toFixed(1)} đơn/ngày) + ${dntFeeText(f, cur)}, `
            + `quy ${fmt(x.rate)}đ/${cur}. Đơn hoàn vẫn mất phí fulfillment, ${dntReturnText(f, cur)} — P&L đang tính như đơn giao thành công.`;
    }
    const jp = tbShip("JP");
    if (JP_FEE_SCHEDULE && naza.can && jp !== null) {
        const bac = naza.can.bac_500g_tb;
        ship_basis.JP = `trung bình ${fmt(jp)}đ/đơn theo bảng giá NAZA Nhật: cước ${JP_FEE_SCHEDULE.first_half_kg?.thuong} tệ 0,5 kg đầu `
            + `+ ${JP_FEE_SCHEDULE.extra_half_kg?.thuong} tệ mỗi 0,5 kg tiếp (trung bình ${bac.toFixed(2)} bậc 0,5 kg/kiện theo cân `
            + `${fmt(naza.can.kien)} kiện NAZA Đài → ${(jpFreightRmb(bac) || 0).toFixed(1)} tệ) + phí thu hộ theo bậc tiền COD `
            + `(${(JP_FEE_SCHEDULE.cod_fee_jpy_tiers || []).map((x) => `≤${fmt(x.max_cod_jpy)}¥: ${x.fee}¥`).join(" · ")}), `
            + `quy ${fmt(COST_RATE_RMB_VND)}đ/tệ, ${fmt(jpRate)}đ/yên. Chưa gồm phụ thu vùng xa 1.600¥, phí từ chối / hoàn 800¥.`;
    }
    for (const shop of Object.keys(COST_PER_ORDER).concat(Object.keys(FEES))) {
        const f = FEES[shop] as FlatFee | undefined;
        if (ship_basis[shop] || !f || typeof f.packing !== "number" || ["TW", "SG", "JP"].includes(shop) || DNT_FEES[shop]) continue;
        const avg = tbShip(shop);
        if (avg !== null) ship_basis[shop] = `${fmt(avg)}đ/đơn = phí ${f.partner || "vận chuyển"} cố định một đơn (talpha_rules.json → shipping_fees.${shop}).`;
    }
    if (shopFilter) for (const k of Object.keys(ship_basis)) if (!shopFilter(k)) delete ship_basis[k];

    return {
        don: [...orderMap.values()],
        thieu: [...missing.values()]
            .map((t) => ({ ma: t.ma, ten: t.ten, qty: t.qty, orders: t.don.size }))
            .sort((a, b) => b.orders - a.orders),
        ship_basis,
        cogs_basis,
    };
}
