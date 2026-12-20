// Nền tảng của một tài khoản quảng cáo trong kho số (20/12/2026).
//
// TikTok không cho lấy số qua API: số được đọc từ màn hình TikTok Ads Manager vài lần mỗi ngày rồi ghi vào
// fb_ads_all, tên tài khoản bắt đầu bằng "TikTok - ". Cố ý KHÔNG có trong bảng ad_accounts — danh bạ đó dùng
// để hỏi Meta trực tiếp. Số TikTok chỉ tới cấp camp và không có tin nhắn / đơn.
export const TIKTOK_PREFIX = "TikTok - ";

export const isTikTokAccount = (name: string | null | undefined) => String(name || "").startsWith(TIKTOK_PREFIX);

/** Tên tài khoản không kèm tiền tố, dùng khi đã có nhãn TikTok bên cạnh. */
export const accountLabel = (name: string | null | undefined) =>
    isTikTokAccount(name) ? String(name).slice(TIKTOK_PREFIX.length) : String(name || "");

/** Chia tổng tiền theo nền tảng. */
export function splitSpend(rows: { account_name?: string | null; spend: number }[]) {
    let meta = 0, tiktok = 0;
    for (const r of rows) { if (isTikTokAccount(r.account_name)) tiktok += Number(r.spend) || 0; else meta += Number(r.spend) || 0; }
    return { meta, tiktok };
}

/**
 * Tìm dòng ads của một đơn: theo ad_id (Meta), không có thì theo mã camp TikTok nằm trong `utm_id` của link đặt hàng
 * (đơn TikTok không có ad_id). Không khớp thì trả undefined, không đoán.
 */
export function orderAdFinder(ads: { ad_id?: string | null; campaign_id?: string | null; account_name?: string | null }[]) {
    const byAd = new Map<string, number>(), byTikTokCamp = new Map<string, number>();
    ads.forEach((ad, i) => {
        if (ad.ad_id) byAd.set(ad.ad_id, i);
        if (isTikTokAccount(ad.account_name) && ad.campaign_id) byTikTokCamp.set(ad.campaign_id, i);
    });
    return (order: { ad_id?: string | null; utm_id?: string | null }): number | undefined =>
        (order.ad_id ? byAd.get(order.ad_id) : undefined) ?? (order.utm_id ? byTikTokCamp.get(order.utm_id) : undefined);
}
