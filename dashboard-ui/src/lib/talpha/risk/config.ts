// Ngưỡng của các agent — khai ở config/talpha_rules.json → risk_alerts; khoá nào thiếu thì dùng số mặc định dưới đây.
// File THUẦN (không đọc luật): engine.ts mới là nơi nạp RULES rồi gọi resolveRiskConfig().

export const RISK_DEFAULTS = {
    system: {
        /** Vòng kéo số + dựng báo cáo chạy mỗi giờ; quá ngần này phút không có lượt TỐT → số trên mọi màn đang cũ. */
        sync_stale_minutes: 150,
        /** Sổ vận đơn (bảng đối tác / tra hãng) nạp mỗi giờ phút :10. */
        tracking_stale_hours: 6,
        /** Ads TikTok đọc màn hình 5 lần/ngày (8h55 → 22h55; quãng nghỉ đêm dài nhất 10 giờ) — quá nửa ngày không có
         *  lượt ghi mới là lượt đọc đang đứng (23/12/2026; trước là 30 giờ). */
        tiktok_stale_hours: 12,
        /** TKQC bị khoá / nợ mà 7 ngày qua còn tiêu từ ngần này mới kêu (TK bỏ lâu thì thôi). */
        account_min_spend_7d_vnd: 500_000,
        /** TKQC vào báo cáo mà quá ngần này giờ không token Meta nào còn THẤY (vòng kéo số hỏi mỗi giờ)… */
        silent_account_hours: 6,
        /** …và 7 ngày trước khi mất dấu nó tiêu từ ngần này (TK bỏ lâu thì thôi). */
        silent_account_min_spend_vnd: 500_000,
        /** Camp mang mã người chạy máy không nhận ra: 7 ngày qua tiêu từ ngần này mới kêu; từ mức thứ hai là nguy cấp. */
        unknown_runner_min_spend_vnd: 300_000,
        unknown_runner_critical_vnd: 3_000_000,
        /** Tên gắn trên đơn POS chưa có trong danh bạ: từ ngần này đơn trong 7 ngày. */
        unknown_tag_min_orders: 5,
        /** Tài khoản đang lên đơn chưa có trong danh bạ: từ ngần này đơn trong 7 ngày (mức "biết để khai"). */
        unknown_seller_min_orders: 20,
    },
    ads: {
        /** Nước / người / sản phẩm tiêu dưới mức này trong 7 ngày thì chưa xét (mẫu quá nhỏ). */
        min_spend_vnd: 1_500_000,
        /** Ads ÷ doanh thu giao thành công ƯỚC TÍNH (doanh số chốt × tỷ lệ giao của nước). */
        ads_on_delivered_warn: 0.4,
        ads_on_delivered_critical: 0.55,
        /** Chi tiêu ngày mới nhất so trung bình 7 ngày trước. */
        spike_ratio: 1.6,
        spike_min_vnd: 3_000_000,
        /** Doanh số 7 ngày tụt so 7 ngày trước đó. */
        revenue_drop_warn: 0.35,
        revenue_drop_min_vnd: 20_000_000,
        /** Đơn không gán được người chạy ÷ tổng đơn. */
        unassigned_ratio: 0.1,
        unassigned_min_orders: 10,
        /** Camp tiêu mà chưa nối được sản phẩm. */
        unlinked_min_vnd: 300_000,
    },
    orders: {
        /** Đơn "Mới" trên POS chưa ai xác nhận, lên từ ngần này ngày trở về trước. */
        unconfirmed_days: 1,
        unconfirmed_warn: 3,
        unconfirmed_critical: 15,
        /** Đơn đã xác nhận mà nhiều ngày chưa có mã vận đơn (sổ đã gắn đèn đỏ). */
        unshipped_warn: 3,
        unshipped_critical: 15,
    },
    delivery: {
        /** Tỷ lệ giao của nước (giao ÷ (giao + hoàn), cửa sổ của màn Lãi lỗ). */
        rate_warn: 0.6,
        rate_critical: 0.45,
        rate_min_sample: 30,
        /** Kiện giao hỏng đang chờ giao lại — còn cứu được. */
        failed_warn: 5,
        failed_critical: 40,
        /** Kiện đứng im không cập nhật. */
        stuck_warn: 3,
        stuck_critical: 30,
        /** Sản phẩm: tỷ lệ giao thấp trên mẫu đủ lớn mà vẫn đang tốn ads. */
        product_rate_warn: 0.4,
        product_min_sample: 15,
        product_min_ads_vnd: 1_000_000,
    },
    cod: {
        /** Tiền đơn đã giao quá hạn chưa được trả. */
        overdue_warn_vnd: 3_000_000,
        overdue_critical_vnd: 30_000_000,
        /** Nước chưa từng có sao kê: tiền đã giao nằm ở hãng lâu hơn ngần này ngày. */
        no_statement_days: 30,
        no_statement_critical_vnd: 100_000_000,
        /** Số kỳ sao kê chưa đối chiếu ngân hàng. */
        bank_unchecked_periods: 3,
        /** Kiện chưa giao xong nằm đường trên 30 ngày. */
        long_transit_min_orders: 5,
    },
    inventory: {
        days_warn: 14,
        days_critical: 7,
        /** Chỉ xét mã bán từ ngần này cái / ngày. */
        min_per_day: 0.5,
    },
    profit: {
        /** Doanh số tháng so với nhịp KPI (KPI × số ngày đã qua ÷ số ngày của tháng). */
        kpi_pace_warn: 0.8,
        kpi_pace_critical: 0.6,
        /** Chỉ xét nhịp KPI khi tháng đã qua ngần này ngày. */
        kpi_min_day: 5,
        /** Số đơn 7 ngày qua có mã hàng chưa khai giá vốn. */
        missing_cost_orders: 20,
        /** Nước lỗ dự kiến từ mức này mới kêu. */
        loss_min_vnd: 1_000_000,
    },
};

export type RiskConfig = typeof RISK_DEFAULTS;

/** Phủ số khai trong luật lên mặc định — chỉ nhận SỐ hữu hạn ≥ 0, khoá lạ / kiểu sai bỏ qua. */
export function resolveRiskConfig(raw: unknown): RiskConfig {
    const out = JSON.parse(JSON.stringify(RISK_DEFAULTS)) as Record<string, Record<string, number>>;
    if (!raw || typeof raw !== "object") return out as RiskConfig;
    for (const [group, values] of Object.entries(raw as Record<string, unknown>)) {
        if (!out[group] || !values || typeof values !== "object") continue;
        for (const [k, v] of Object.entries(values as Record<string, unknown>)) {
            if (k in out[group] && typeof v === "number" && Number.isFinite(v) && v >= 0) out[group][k] = v;
        }
    }
    return out as RiskConfig;
}
