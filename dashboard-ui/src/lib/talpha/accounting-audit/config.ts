// Ngưỡng của Agent kế toán — khai ở config/talpha_rules.json → accounting_audit; khoá nào thiếu thì dùng số dưới đây.
export const AUDIT_DEFAULTS = {
    /** Hai màn lệch nhau từ ngần này đơn đã giao mới báo (đọc hai màn cách nhau vài giây, 1 đơn đổi trạng thái là thường). */
    mismatch_orders: 2,
    /** Hai kỳ sao kê liền nhau cách quá ngần này ngày = có thể thiếu một file (NAZA gửi 7 ngày một kỳ). */
    period_gap_days: 13,
    /** Kỳ mới nhất cũ hơn ngần này ngày = chưa tải kỳ mới. */
    statement_late_days: 10,
    /** Phép tính trong một kỳ được lệch tối đa ngần này tệ (làm tròn). */
    math_tolerance_rmb: 1,
    /** Phí trung bình một kiện trong một kỳ trên mức này (tệ) = đọc sai cột / sai đơn vị tiền. */
    max_fee_rmb_per_parcel: 120,
    /** Phí NAZA ăn quá tỷ lệ này của tiền COD các kỳ. */
    fee_share_warn: 0.4,
    fee_share_critical: 0.6,
    /** Khoản tiền từ mức này là nguy cấp. */
    critical_vnd: 30_000_000,
    /** Đơn chờ trả của nước chưa có sao kê nào: từ ngần này ngày. */
    no_statement_days: 14,
    /** Phí vận chuyển một kiện ở Lãi lỗ ÷ COD trung bình một kiện. */
    parcel_fee_share: 0.35,
    /** Số kiện trong tháng chưa có giá vốn. */
    missing_cost_parcels: 10,
    /** Đối soát thẻ - quảng cáo cũ hơn ngần này ngày. */
    ads_recon_stale_days: 35,
};
export type AuditConfig = typeof AUDIT_DEFAULTS;

/** Phủ số khai trong luật lên mặc định — chỉ nhận số hữu hạn ≥ 0. */
export function resolveAuditConfig(raw: unknown): AuditConfig {
    const out: Record<string, number> = { ...AUDIT_DEFAULTS };
    for (const [k, v] of Object.entries((raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>)) {
        if (k in out && typeof v === "number" && Number.isFinite(v) && v >= 0) out[k] = v;
    }
    return out as AuditConfig;
}
