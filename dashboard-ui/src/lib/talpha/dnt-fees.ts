// ═══════════════════════════════════════════════════════════════════
// Phí 3PL một đơn theo bảng giá kiểu D&T Fulfillment (talpha_rules.json → shipping_fees.<mã shop> có
// fulfillment_fee_tiers): UAE "AE", UAE LDP "AEL" (mượn bảng AE), Ả Rập Saudi "SA" (01/12/2026).
// Hàm thuần — order-costs.ts (P&L), income-statement-sources.ts (Lãi lỗ) và tests/margin-calc.test.cjs cùng dùng,
// để ba chỗ không tự ghép công thức mỗi nơi một kiểu.
// ═══════════════════════════════════════════════════════════════════

export type DntFees = {
    partner?: string;
    fulfillment_fee_tiers?: { max_orders_per_day: number; fee: number }[];
    delivered_ship_fee?: number;
    /** VAT trên phí vận chuyển (Saudi 10%) — bảng UAE không có. */
    ship_vat_pct?: number;
    /** Phí thu hộ CỐ ĐỊNH một đơn (Saudi 3 SAR) — bảng UAE tính theo % tiền đơn. */
    cod_fee_flat?: number;
    cod_fee_pct?: number;
    /** Phí vận chuyển chiều về của đơn HOÀN (Saudi 6 SAR; UAE miễn phí). */
    return_ship_fee?: number;
};

/** Phí 3PL của MỘT đơn giao thành công, bằng tiền của shop: đóng hàng (bậc theo đơn/ngày) + vận chuyển (kèm VAT
 *  nếu bảng có) + thu hộ (cố định một đơn + % tiền đơn). UAE: 3 + 17 + 2% · Saudi: 5 + 18 × 1,1 + 3 = 27,8 SAR.
 *  Cùng công thức với tab 🧮 Tính biên lợi nhuận (lib/talpha/margin-calc.ts → computeMargin().success). */
export function dntDeliveredFee(f: DntFees, fulfill: number, orderAmount: number): number {
    return fulfill + Number(f.delivered_ship_fee || 0) * (1 + Number(f.ship_vat_pct || 0))
        + Number(f.cod_fee_flat || 0) + Number(f.cod_fee_pct || 0) * orderAmount;
}

/** Chữ mô tả phần vận chuyển + thu hộ của bảng D&T cho dòng "cơ sở tính". */
export function dntFeeText(f: DntFees, cur: string): string {
    const vat = Number(f.ship_vat_pct || 0) > 0 ? ` + VAT ${(Number(f.ship_vat_pct) * 100).toFixed(0)}%` : "";
    const cod = [
        Number(f.cod_fee_flat || 0) > 0 ? `${f.cod_fee_flat} ${cur}/đơn` : "",
        Number(f.cod_fee_pct || 0) > 0 ? `${(Number(f.cod_fee_pct) * 100).toFixed(0)}% tiền đơn` : "",
    ].filter(Boolean).join(" + ");
    return `vận chuyển đơn thành công ${f.delivered_ship_fee} ${cur}${vat} + thu hộ COD ${cod || "0"}`;
}

/** Đơn HOÀN mất gì cho chiều về theo bảng D&T (ngoài phí đóng hàng) — nối sau chữ "đơn hoàn". */
export function dntReturnText(f: DntFees, cur: string): string {
    return Number(f.return_ship_fee || 0) > 0
        ? `mất thêm ${f.return_ship_fee} ${cur} vận chuyển chiều về`
        : "miễn phí vận chuyển chiều về";
}
