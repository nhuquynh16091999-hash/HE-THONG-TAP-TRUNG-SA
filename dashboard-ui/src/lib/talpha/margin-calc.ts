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
// BẢNG PHÍ THEO CÂN — NAZA Nhật (Sỹ Anh gửi báo giá 08/12/2026): hàng gửi từ TQ sang nên đơn hoàn KHÁC kho trong nước:
//   phí đơn thành công = cước theo cân (tệ, bậc 0,5 kg) + phụ thu vùng xa bình quân + phí ủy thác thu hộ (bậc tiền COD, yên)
//   phí đơn HOÀN       = cước + phụ thu vùng xa + phí ủy thác thu hộ ("thu dù khách có ký nhận hay không") + phí từ chối nhận
// Cước và thu hộ đổi theo TỪNG combo (cân, giá bán) → weightMarketFees() dựng MarginFees cho từng combo, bật hai cờ
// ship_on_return + cod_on_return; computeMargin() vẫn là một công thức cho mọi nước. Cùng cách tab Lãi lỗ tính kiện Nhật
// (income-statement-sources.ts) và cùng bậc với jp-shipping-fee.ts (P&L) — test giữ hai bên khớp nhau.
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
    /**
     * Đơn hoàn CŨNG mất `ship` (+ VAT) — hàng gửi từ nước ngoài sang, cước trả lúc gửi chứ không chờ giao được (NAZA Nhật:
     * cước TQ → Nhật). Không khai = false: kho trong nước kiểu D&T chỉ tính ship đơn giao thành công.
     */
    ship_on_return?: boolean;
    /** Đơn hoàn CŨNG mất phí thu hộ COD — NAZA Nhật thu phí ủy thác thu hộ "dù khách có ký nhận hay không". Không khai = false. */
    cod_on_return?: boolean;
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
    /**
     * Phí một đơn HOÀN, tiền nước bán: đóng hàng + phí ship đơn hoàn. `ship` / `ship_vat` / `cod_fee` chỉ khác 0 ở bảng phí
     * khai đơn hoàn cũng mất cước chiều đi / phí thu hộ (ship_on_return, cod_on_return — NAZA Nhật).
     */
    returned: { packing: number; ship: number; ship_vat: number; cod_fee: number; return_ship: number; total: number };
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
    // Mặc định đơn hoàn không dính phí của đơn giao được; bảng phí gửi từ nước ngoài (NAZA Nhật) mới bật hai cờ này.
    const returnOutbound = f.ship_on_return ? ship : 0;
    const returnOutboundVat = f.ship_on_return ? shipVat : 0;
    const returnCod = f.cod_on_return ? codFee : 0;
    const returnTotal = packing + returnOutbound + returnOutboundVat + returnCod + returnShip;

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
        returned: { packing, ship: returnOutbound, ship_vat: returnOutboundVat, cod_fee: returnCod, return_ship: returnShip, total: returnTotal },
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
// Bảng phí THEO CÂN (NAZA Nhật): cước bằng tiền khác tiền bán, thu hộ theo bậc tiền COD.
// ═══════════════════════════════════════════════════════════════════

/** Một loại hàng của bảng cước: bậc đầu + mỗi bậc tiếp theo, bằng tiền của bảng cước (tệ). */
export type WeightKind = { key: string; label: string; first: number; extra: number };
/** Một bậc phí thu hộ: tiền COD tới `max_cod` (tiền nước bán) thì thu `fee`. */
export type CodTier = { max_cod: number; fee: number };

export type WeightFees = {
    /** Tiền của bảng cước ("RMB") và tỷ giá quy VNĐ (talpha_rules.json → cost_rate_rmb_vnd). */
    freight_currency: string;
    freight_rate_vnd: number;
    /** Một bậc cân của bảng cước, kg (NAZA Nhật: 0,5). */
    step_kg: number;
    kinds: WeightKind[];
    /** Cân thể tích = D × R × C (cm) ÷ số này; null = bảng giá không ghi. */
    volumetric_divisor: number | null;
    /** Phí thu hộ theo bậc tiền COD, tiền nước bán — thu cả đơn hoàn. */
    cod_tiers: CodTier[];
    /** Phí từ chối nhận một đơn hoàn, tiền nước bán. */
    refusal_fee: number;
    /** Phụ thu một kiện giao vùng xa, tiền nước bán, và tên các vùng đó. */
    remote_surcharge: number;
    remote_areas: string;
};

/** Số bậc cân tính cước: làm tròn LÊN từng bậc, tối thiểu 1 bậc (kiện nhẹ mấy cũng trả bậc đầu). */
export function weightSteps(kg: unknown, stepKg: number): number {
    const step = stepKg > 0 ? stepKg : 0.5;
    return Math.max(1, Math.ceil(nonNeg(kg) / step - 1e-9));
}

/** Cước một kiện theo cân: bậc đầu + (số bậc − 1) × mỗi bậc tiếp theo, bằng tiền của bảng cước. */
export function freightByWeight(kg: unknown, kind: Pick<WeightKind, "first" | "extra"> | null | undefined, stepKg: number):
    { steps: number; charged_kg: number; amount: number } {
    const steps = weightSteps(kg, stepKg);
    const step = stepKg > 0 ? stepKg : 0.5;
    return { steps, charged_kg: steps * step, amount: kind ? nonNeg(kind.first) + (steps - 1) * nonNeg(kind.extra) : 0 };
}

/**
 * Phí thu hộ theo bậc tiền COD. Tiền COD vượt bậc cuối của bảng → tạm lấy bậc cao nhất và báo `over` (bảng tính cần một
 * con số để ra biên; P&L thì không đoán — jp-shipping-fee.ts → jpCodFee trả null).
 */
export function codTierFee(cod: unknown, tiers: CodTier[]): { fee: number; index: number; over: boolean } {
    const sorted = [...(tiers || [])].sort((a, b) => a.max_cod - b.max_cod);
    if (!sorted.length) return { fee: 0, index: -1, over: false };
    const c = nonNeg(cod);
    const index = sorted.findIndex((t) => c <= t.max_cod);
    return index >= 0 ? { fee: sorted[index].fee, index, over: false } : { fee: sorted[sorted.length - 1].fee, index: sorted.length - 1, over: true };
}

export type WeightFeeInput = {
    /** Cân tính cước của kiện, kg (cân thật hoặc cân thể tích, số lớn hơn) — hàm tự làm tròn lên bậc. */
    weight_kg: number;
    /** Giá bán = tiền COD của đơn, tiền nước bán — chọn bậc phí thu hộ. */
    price: number;
    /** Loại hàng (key của WeightFees.kinds); không khớp → loại đầu. */
    kind_key: string;
    /** 1 đơn vị tiền bảng cước (tệ) = bao nhiêu VNĐ; 1 đơn vị tiền nước bán = bao nhiêu VNĐ. */
    freight_rate_vnd: number;
    rate_vnd: number;
    /** Phí từ chối nhận người dùng đang nhập, tiền nước bán. */
    refusal_fee: number;
    /** Phần đơn giao vùng xa, 0–1 (0 = chưa tính phụ thu). */
    remote_share: number;
};

export type WeightFeeResult = {
    /** Đưa thẳng vào computeMargin(): ship = cước + phụ thu vùng xa (tiền nước bán), thu hộ cố định theo bậc, đơn hoàn mất cả hai. */
    fees: MarginFees;
    kind: WeightKind | null;
    steps: number;
    charged_kg: number;
    /** Cước bằng tiền của bảng cước (tệ) và quy ra tiền nước bán. */
    freight: number;
    freight_local: number;
    /** Phụ thu vùng xa bình quân một kiện gửi đi, tiền nước bán. */
    remote_local: number;
    cod_fee: number;
    cod_tier_index: number;
    cod_over: boolean;
};

/** Phí một đơn của nước có bảng phí theo cân, cho MỘT combo (cân + giá bán của combo đó). */
export function weightMarketFees(w: WeightFees, i: WeightFeeInput): WeightFeeResult {
    const kind = w.kinds.find((k) => k.key === i.kind_key) || w.kinds[0] || null;
    const fr = freightByWeight(i.weight_kg, kind, w.step_kg);
    const rate = nonNeg(i.rate_vnd);
    const freightLocal = rate > 0 ? (fr.amount * nonNeg(i.freight_rate_vnd)) / rate : 0;
    const remoteLocal = clamp01(i.remote_share) * nonNeg(w.remote_surcharge);
    const cod = codTierFee(i.price, w.cod_tiers);
    return {
        fees: {
            packing: 0, ship: freightLocal + remoteLocal, ship_vat_pct: 0, cod_flat: cod.fee, cod_pct: 0,
            return_ship: nonNeg(i.refusal_fee), ship_on_return: true, cod_on_return: true,
        },
        kind, steps: fr.steps, charged_kg: fr.charged_kg, freight: fr.amount, freight_local: freightLocal,
        remote_local: remoteLocal, cod_fee: cod.fee, cod_tier_index: cod.index, cod_over: cod.over,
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
    /** null = bảng phí 3PL của nước này không quy được về phí cố định một đơn (tính theo cân) → xem weight_fees, không có thì người dùng tự nhập. */
    fees: MarginFees | null;
    /** Bảng phí theo cân đọc được (NAZA Nhật): tab tính cước + thu hộ cho từng combo. null = nước phí cố định hoặc chưa đọc được. */
    weight_fees: WeightFees | null;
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
 * Khối `shipping_fees.JP` (bảng giá NAZA Nhật) → bảng phí theo cân: cước `first_half_kg` / `extra_half_kg` theo loại hàng
 * (tiền của khối — tệ), thu hộ `cod_fee_jpy_tiers`, `refusal_fee_jpy`, `remote_surcharge_jpy`. Các ô `*_jpy` là YÊN nên chỉ
 * nhận khi nước bán bằng JPY; `freightRateVnd` = tỷ giá tiền bảng cước → VNĐ (0 = không quy được → null, người dùng tự nhập).
 */
export function weightFeesFromShippingBlock(fee: unknown, marketCurrency: string, freightRateVnd: number): WeightFees | null {
    if (!isObj(fee) || marketCurrency.toUpperCase() !== "JPY" || !(freightRateVnd > 0)) return null;
    const first = isObj(fee.first_half_kg) ? fee.first_half_kg : null;
    const extra = isObj(fee.extra_half_kg) ? fee.extra_half_kg : {};
    const labels = isObj(fee.goods_kind_labels) ? fee.goods_kind_labels : {};
    const codTiers = (Array.isArray(fee.cod_fee_jpy_tiers) ? fee.cod_fee_jpy_tiers : [])
        .filter((t): t is Obj => isObj(t) && isNum(t.max_cod_jpy) && isNum(t.fee))
        .map((t) => ({ max_cod: t.max_cod_jpy as number, fee: t.fee as number }))
        .sort((a, b) => a.max_cod - b.max_cod);
    if (!first || !codTiers.length) return null;
    const kinds: WeightKind[] = [];
    for (const [key, v] of Object.entries(first)) {
        if (key.startsWith("_") || !isNum(v) || v <= 0) continue;
        const more = extra[key];
        kinds.push({ key, label: str(labels[key]) || key, first: v, extra: isNum(more) && more > 0 ? more : 0 });
    }
    if (!kinds.length) return null;
    const amount = (v: unknown) => (isNum(v) && v > 0 ? v : 0);
    return {
        freight_currency: str(fee.currency).toUpperCase(),
        freight_rate_vnd: freightRateVnd,
        step_kg: 0.5,
        kinds,
        volumetric_divisor: isNum(fee.volumetric_divisor) && fee.volumetric_divisor > 0 ? fee.volumetric_divisor : null,
        cod_tiers: codTiers,
        refusal_fee: amount(fee.refusal_fee_jpy),
        remote_surcharge: amount(fee.remote_surcharge_jpy),
        remote_areas: str(fee.remote_areas),
    };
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
    // Bảng cước khai bằng tệ quy VNĐ theo cùng tỷ giá P&L đang dùng cho phí ship Nhật / Singapore.
    const rmbRate = isNum(r.cost_rate_rmb_vnd) && r.cost_rate_rmb_vnd > 0 ? r.cost_rate_rmb_vnd : 0;
    const out: MarginPreset[] = [];

    const preset = (code: string, m: Obj, fee: unknown, planned: boolean): MarginPreset => {
        const currency = str(m.currency).toUpperCase();
        const feeObj = isObj(fee) ? fee : null;
        const fees = feesFromShippingBlock(feeObj, currency);
        const partner = feeObj ? str(feeObj.partner) || null : null;
        const feeCurrency = feeObj ? str(feeObj.currency).toUpperCase() : "";
        const weightFees = fees ? null : weightFeesFromShippingBlock(feeObj, currency, feeCurrency === "RMB" ? rmbRate : 0);
        const feeNote = fees || weightFees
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
            weight_fees: weightFees,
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
