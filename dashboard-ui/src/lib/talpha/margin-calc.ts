// ═══════════════════════════════════════════════════════════════════
// TALPHA — TÍNH BIÊN LỢI NHUẬN một combo COD (Sỹ Anh yêu cầu 28/11/2026).
//
// Trả lời câu "bán combo này giá này thì lãi bao nhiêu %" TRƯỚC khi chạy, từ bốn nhóm số:
//   1. Giá bán theo nước (tiền nước bán) + tỷ giá → VNĐ.
//   2. Chi phí FFM: phí đóng hàng, phí ship, VAT phí ship, phí thu hộ COD, chi phí đơn hoàn.
//   3. Tỷ lệ giao hàng ước tính.
//   4. Tiền hàng (giá vốn) theo số lượng trong combo.
//
// Mọi số tính BÌNH QUÂN TRÊN MỘT ĐƠN GỬI ĐI (đã xuất kho), với tỷ lệ giao p:
//   doanh thu thực thu = p × giá bán
//   tiền hàng          = p × tiền hàng combo        (hàng hoàn về kho bán tiếp — không mất giá vốn)
//   FFM                = p × phí đơn thành công + (1 − p) × phí đơn hoàn
//   lợi nhuận          = doanh thu − tiền hàng − FFM − quảng cáo
//   BIÊN LỢI NHUẬN     = lợi nhuận ÷ doanh thu thực thu
//   phí đơn thành công = đóng hàng + ship + VAT phí ship + thu hộ COD
//   phí đơn HOÀN       = đóng hàng + phí ship ĐƠN HOÀN        (không ship chiều đi, không VAT phí ship, không thu hộ)
// Đơn hoàn không ra tiền nhưng vẫn mất phí đóng hàng + phí ship đơn hoàn theo bảng phí của nước đó (Saudi 6 SAR, UAE
// miễn phí, J&T Việt Nam 16.000đ) — đơn giao được phải gánh. Đơn hoàn KHÔNG mất phí ship của đơn giao thành công:
// Sỹ Anh chốt 29/11/2026 (bản sáng cùng ngày cộng thêm ship chiều đi + VAT vào đơn hoàn là sai, đã bỏ).
//
// QUẢNG CÁO nhập một trong hai cách (Sỹ Anh yêu cầu 30/11/2026):
//   • tiền quảng cáo cho một đơn gửi đi (ads_vnd), hoặc
//   • TỈ LỆ ADS GTC = quảng cáo ÷ doanh thu giao thành công (ads_gtc_ratio) → quảng cáo = tỉ lệ × doanh thu thực thu.
// Kết quả luôn trả cả hai: ads_vnd, ads_per_revenue (tỉ lệ ads GTC — "% Ads/DT giao" ở Tổng quan) và ads_per_price
// (so với giá bán — "% Ads/DT").
//
// File THUẦN, không import gì: tab (trình duyệt), route /api/talpha/margin-calc (máy chủ) và
// tests/margin-calc.test.cjs cùng dùng. Phí mặc định từng nước KHÔNG gõ ở đây — buildMarginPresets()
// đọc từ config/talpha_rules.json (shipping_fees + margin_calculator).
// ═══════════════════════════════════════════════════════════════════

/** Phí FFM một đơn, tính bằng tiền NƯỚC BÁN (SAR, AED, đ…). */
export type MarginFees = {
    /** Phí đóng hàng (fulfillment) một đơn đã xuất kho — đơn hoàn cũng mất. */
    packing: number;
    /** Phí ship đơn giao thành công, chưa VAT — đơn hoàn KHÔNG mất khoản này. */
    ship: number;
    /** VAT trên phí ship đơn thành công — 0.1 = 10%. */
    ship_vat_pct: number;
    /** Phí thu hộ COD cố định một đơn thành công. */
    cod_flat: number;
    /** Phí thu hộ COD theo % tiền COD — 0.02 = 2%. */
    cod_pct: number;
    /** Phí ship một đơn HOÀN phải trả — toàn bộ, không cộng thêm `ship` (Saudi: 6 SAR; UAE: 0; J&T Việt Nam: bằng phí đơn giao). */
    return_ship: number;
};

export type MarginInput = {
    /** Giá bán = tiền COD thu của khách, tiền nước bán. */
    price: number;
    /** 1 đơn vị tiền nước bán = bao nhiêu VNĐ. */
    rate_vnd: number;
    /** Tiền hàng (giá vốn) của cả combo, VNĐ. */
    goods_vnd: number;
    fees: MarginFees;
    /** Tỷ lệ giao thành công ước tính, 0–1. */
    delivery_rate: number;
    /** Chi phí quảng cáo cho một đơn gửi đi, VNĐ (0 = chưa tính quảng cáo). */
    ads_vnd: number;
    /**
     * Quảng cáo nhập theo TỈ LỆ ADS GTC (quảng cáo ÷ doanh thu giao thành công) — 0.3 = 30%. Lớn hơn 0 thì dùng số
     * này và BỎ QUA ads_vnd: quảng cáo một đơn gửi đi = tỉ lệ × doanh thu thực thu.
     */
    ads_gtc_ratio?: number;
};

export type MarginResult = {
    price_vnd: number;
    /** Phí một đơn GIAO THÀNH CÔNG, tiền nước bán. */
    success: { packing: number; ship: number; ship_vat: number; cod_fee: number; total: number };
    /** Phí một đơn HOÀN, tiền nước bán: đóng hàng + phí ship đơn hoàn. */
    returned: { packing: number; return_ship: number; total: number };
    /** Bình quân một đơn gửi đi, VNĐ. */
    revenue_vnd: number;
    goods_vnd: number;
    ffm_success_vnd: number;
    ffm_return_vnd: number;
    ffm_vnd: number;
    ads_vnd: number;
    profit_before_ads_vnd: number;
    profit_vnd: number;
    /** Lợi nhuận ÷ doanh thu thực thu; null khi không có doanh thu (giá 0 hoặc tỷ lệ giao 0). */
    margin_before_ads: number | null;
    margin: number | null;
    /** FFM bình quân ÷ tiền COD của đơn — cột "Tỉ lệ Chi phí / COD" trong file báo giá của 3PL. */
    ffm_per_cod: number | null;
    /** Trần quảng cáo một đơn gửi đi (tiêu tới đây là hoà vốn) = lợi nhuận trước quảng cáo. */
    max_ads_vnd: number;
    /** Trần quảng cáo so với giá bán của đơn (% chi phí quảng cáo / doanh số tối đa). */
    max_ads_per_price: number | null;
    /** TỈ LỆ ADS GTC = quảng cáo ÷ doanh thu thực thu (giao thành công); null khi không có doanh thu. */
    ads_per_revenue: number | null;
    /** Quảng cáo ÷ giá bán của đơn ("% Ads/DT" — trên doanh số đặt); null khi giá 0. */
    ads_per_price: number | null;
    /** Trần tỉ lệ ads GTC (tới đây là hoà vốn) = biên lợi nhuận trước quảng cáo; null khi không có doanh thu. */
    max_ads_per_revenue: number | null;
    /** Tỷ lệ giao hoà vốn: giao dưới mức này là lỗ. null = giao 100% vẫn lỗ; 0 = tỷ lệ nào cũng không lỗ. */
    breakeven_delivery_rate: number | null;
};

const finite = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const nonNeg = (v: unknown): number => Math.max(0, finite(v));
const clamp01 = (v: unknown): number => Math.min(1, nonNeg(v));

/**
 * Chữ người dùng gõ → số không âm. Nhận cả dấu phẩy thập phân ("1,8"); rỗng / rác / số âm → 0 —
 * ô đang gõ dở không làm cả bảng ra NaN.
 */
export function parseAmount(s: unknown): number {
    if (typeof s === "number") return nonNeg(s);
    const t = String(s ?? "").trim().replace(/\s/g, "").replace(",", ".");
    if (!t || !/^\d*\.?\d*$/.test(t) || t === ".") return 0;
    return nonNeg(Number(t));
}

/** Tiền hàng của combo = số lượng × giá vốn một sản phẩm + phần kèm theo mỗi đơn (hộp, quà). */
export function comboGoodsVnd(qty: number, unitCostVnd: number, extraPerOrderVnd = 0): number {
    return nonNeg(qty) * nonNeg(unitCostVnd) + nonNeg(extraPerOrderVnd);
}

export function computeMargin(input: MarginInput): MarginResult {
    const price = nonNeg(input.price);
    const rate = nonNeg(input.rate_vnd);
    const goods = nonNeg(input.goods_vnd);
    const p = clamp01(input.delivery_rate);
    const adsRatio = nonNeg(input.ads_gtc_ratio);
    const f = input.fees || ({} as MarginFees);

    const packing = nonNeg(f.packing);
    const ship = nonNeg(f.ship);
    const shipVat = ship * nonNeg(f.ship_vat_pct);
    const codFee = nonNeg(f.cod_flat) + price * nonNeg(f.cod_pct);
    const successTotal = packing + ship + shipVat + codFee;
    const returnShip = nonNeg(f.return_ship);
    const returnTotal = packing + returnShip;

    const priceVnd = price * rate;
    const revenue = p * priceVnd;
    // Nhập theo tỉ lệ ads GTC thì tiền quảng cáo chạy theo doanh thu thực thu; không thì là số cố định một đơn gửi đi.
    const ads = adsRatio > 0 ? adsRatio * revenue : nonNeg(input.ads_vnd);
    const goodsExpected = p * goods;
    const ffmSuccess = p * successTotal * rate;
    const ffmReturn = (1 - p) * returnTotal * rate;
    const ffm = ffmSuccess + ffmReturn;
    const profitBeforeAds = revenue - goodsExpected - ffm;
    const profit = profitBeforeAds - ads;

    // Hoà vốn: p × (lãi một đơn giao được + phí một đơn hoàn) = phí một đơn hoàn + quảng cáo.
    // Quảng cáo theo tỉ lệ ads GTC thì giao được bao nhiêu mới tốn bấy nhiêu → trừ thẳng vào lãi đơn giao được, không còn là khoản cố định.
    const perDelivered = priceVnd * (1 - adsRatio) - goods - successTotal * rate;
    const perReturned = returnTotal * rate;
    const fixed = perReturned + (adsRatio > 0 ? 0 : ads);
    let breakeven: number | null;
    if (fixed <= 0) breakeven = perDelivered >= 0 ? 0 : null;
    else {
        const denom = perDelivered + perReturned;
        const v = denom > 0 ? fixed / denom : Infinity;
        breakeven = v <= 1 ? v : null;
    }

    return {
        price_vnd: priceVnd,
        success: { packing, ship, ship_vat: shipVat, cod_fee: codFee, total: successTotal },
        returned: { packing, return_ship: returnShip, total: returnTotal },
        revenue_vnd: revenue,
        goods_vnd: goodsExpected,
        ffm_success_vnd: ffmSuccess,
        ffm_return_vnd: ffmReturn,
        ffm_vnd: ffm,
        ads_vnd: ads,
        profit_before_ads_vnd: profitBeforeAds,
        profit_vnd: profit,
        margin_before_ads: revenue > 0 ? profitBeforeAds / revenue : null,
        margin: revenue > 0 ? profit / revenue : null,
        ffm_per_cod: price > 0 ? (p * successTotal + (1 - p) * returnTotal) / price : null,
        max_ads_vnd: profitBeforeAds,
        max_ads_per_price: priceVnd > 0 ? profitBeforeAds / priceVnd : null,
        ads_per_revenue: revenue > 0 ? ads / revenue : null,
        ads_per_price: priceVnd > 0 ? ads / priceVnd : null,
        max_ads_per_revenue: revenue > 0 ? profitBeforeAds / revenue : null,
        breakeven_delivery_rate: breakeven,
    };
}

// ═══════════════════════════════════════════════════════════════════
// Số mặc định từng nước — đọc từ talpha_rules.json, không gõ ở đây.
// ═══════════════════════════════════════════════════════════════════

export type PackingTier = { max_orders_per_day: number; fee: number };

export type MarginPreset = {
    /** Mã nước của shop ("AE", "SA"…). */
    code: string;
    display: string;
    flag: string;
    currency: string;
    symbol: string;
    rate_vnd: number;
    /** Nước chưa có shop trên dashboard — bảng phí khai riêng cho bảng tính (margin_calculator.extra_markets). */
    planned: boolean;
    partner: string | null;
    /** null = bảng phí 3PL của nước này không quy được về phí cố định một đơn (tính theo cân) → người dùng tự nhập. */
    fees: MarginFees | null;
    fee_note: string | null;
    /** Phí đóng hàng theo số đơn trung bình / ngày (D&T). Rỗng = một mức. */
    packing_tiers: PackingTier[];
    /** Giá bán mẫu điền sẵn dòng combo đầu — chỉ nước khai riêng mới có. */
    sample_price: number | null;
    /** Tỷ lệ giao ước tính mặc định, 0–1. */
    delivery_rate: number;
};

export type MarginPresets = { default_delivery_rate: number; markets: MarginPreset[] };

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

function packingTiers(fee: Obj): PackingTier[] {
    const raw = Array.isArray(fee.fulfillment_fee_tiers) ? fee.fulfillment_fee_tiers : [];
    return raw
        .filter((t): t is Obj => isObj(t) && isNum(t.fee) && isNum(t.max_orders_per_day))
        .map((t) => ({ max_orders_per_day: t.max_orders_per_day as number, fee: t.fee as number }))
        .sort((a, b) => a.max_orders_per_day - b.max_orders_per_day);
}

/**
 * Một khối `shipping_fees.<mã>` → phí cố định một đơn. Hai kiểu khối quy được:
 *   • D&T (UAE, Saudi): fulfillment_fee_tiers · delivered_ship_fee · ship_vat_pct · cod_fee_flat · cod_fee_pct ·
 *     return_ship_fee (phí ship của đơn hoàn — đơn hoàn không mất delivered_ship_fee). Phí đóng hàng mặc định = bậc ĐẦU
 *     (ít đơn nhất — số dè dặt cho hàng mới).
 *   • Phí cố định một đơn (J&T Việt Nam): packing · delivery · cod_flat · cod_pct — giao hay hoàn đều mất `delivery`
 *     một lần, nên phí ship đơn hoàn = `delivery` (có khai `return_delivery` thì đơn hoàn theo số đó).
 * Khối tính theo cân bằng tiền khác (NAZA: RMB / kg) hoặc tiền phí khác tiền bán → null.
 */
export function feesFromShippingBlock(fee: unknown, marketCurrency: string): MarginFees | null {
    if (!isObj(fee)) return null;
    const feeCurrency = str(fee.currency).toUpperCase();
    if (feeCurrency && feeCurrency !== marketCurrency.toUpperCase()) return null;
    const pct = (v: unknown) => (isNum(v) && v > 0 && v < 1 ? v : 0);
    const amount = (v: unknown) => (isNum(v) && v > 0 ? v : 0);
    if (isNum(fee.delivered_ship_fee)) {
        const tiers = packingTiers(fee);
        return {
            packing: tiers.length ? tiers[0].fee : amount(fee.fulfillment_fee),
            ship: amount(fee.delivered_ship_fee),
            ship_vat_pct: pct(fee.ship_vat_pct),
            cod_flat: amount(fee.cod_fee_flat),
            cod_pct: pct(fee.cod_fee_pct),
            return_ship: amount(fee.return_ship_fee),
        };
    }
    if (isNum(fee.delivery)) {
        return {
            packing: amount(fee.packing),
            ship: amount(fee.delivery),
            ship_vat_pct: pct(fee.ship_vat_pct),
            cod_flat: amount(fee.cod_flat),
            cod_pct: pct(fee.cod_pct),
            return_ship: isNum(fee.return_delivery) ? amount(fee.return_delivery) : amount(fee.delivery),
        };
    }
    return null;
}

/**
 * Danh sách nước của bảng tính: nước trong `markets` người xem được (bỏ nước đã tắt) + nước khai riêng ở
 * `margin_calculator.extra_markets` (thị trường đang cân nhắc, chưa có shop). Nước khai riêng trùng mã với một nước
 * đã có shop thì bỏ — bảng phí thật của shop thắng.
 */
export function buildMarginPresets(rules: unknown, canSeeMarket: (marketKey: string) => boolean = () => true): MarginPresets {
    const r = isObj(rules) ? rules : {};
    const cfg = isObj(r.margin_calculator) ? r.margin_calculator : {};
    const defaultRate = isNum(cfg.default_delivery_rate) && cfg.default_delivery_rate > 0 && cfg.default_delivery_rate <= 1
        ? cfg.default_delivery_rate : 0.7;
    const shipping = isObj(r.shipping_fees) ? r.shipping_fees : {};
    const out: MarginPreset[] = [];

    const preset = (code: string, m: Obj, fee: unknown, planned: boolean): MarginPreset => {
        const currency = str(m.currency).toUpperCase();
        const feeObj = isObj(fee) ? fee : null;
        const fees = feesFromShippingBlock(feeObj, currency);
        const partner = feeObj ? str(feeObj.partner) || null : null;
        const feeCurrency = feeObj ? str(feeObj.currency).toUpperCase() : "";
        const feeNote = fees
            ? (feeObj && str(feeObj.margin_note)) || null
            : feeObj
                ? `Bảng phí ${partner || "3PL"} của nước này tính theo cân nặng${feeCurrency && feeCurrency !== currency ? ` bằng ${feeCurrency}` : ""} — nhập phí bình quân một đơn, đã quy ra ${currency}.`
                : `Chưa khai bảng phí 3PL cho nước này — nhập phí một đơn bằng ${currency}.`;
        return {
            code,
            display: str(m.display) || code,
            flag: str(m.flag),
            currency,
            symbol: str(m.currency_symbol) || currency,
            rate_vnd: isNum(m.rate_vnd) && m.rate_vnd > 0 ? m.rate_vnd : 0,
            planned,
            partner,
            fees,
            fee_note: feeNote,
            packing_tiers: feeObj && fees ? packingTiers(feeObj) : [],
            sample_price: isNum(m.sample_price) && m.sample_price > 0 ? m.sample_price : null,
            delivery_rate: isNum(m.delivery_rate) && m.delivery_rate > 0 && m.delivery_rate <= 1 ? m.delivery_rate : defaultRate,
        };
    };

    const markets = isObj(r.markets) ? r.markets : {};
    for (const [key, m] of Object.entries(markets)) {
        if (key.startsWith("_") || !isObj(m)) continue;
        const code = str(m.shop_label).toUpperCase();
        if (!code || !str(m.currency) || m.status === "disabled" || !canSeeMarket(key)) continue;
        out.push(preset(code, m, shipping[code], false));
    }

    const extra = isObj(cfg.extra_markets) ? cfg.extra_markets : {};
    for (const [rawCode, m] of Object.entries(extra)) {
        const code = rawCode.toUpperCase();
        if (rawCode.startsWith("_") || !isObj(m) || !str(m.currency) || out.some((x) => x.code === code)) continue;
        out.push(preset(code, m, m.shipping_fees, true));
    }

    return { default_delivery_rate: defaultRate, markets: out };
}
