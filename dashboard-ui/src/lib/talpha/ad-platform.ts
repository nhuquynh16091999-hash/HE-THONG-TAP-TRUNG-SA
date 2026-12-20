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

/** Nhóm chứa camp có đơn mà chưa hệ thống nào đọc được tiền ads (tài khoản Meta từ chối khoá). */
export const NO_SPEND_ACCOUNT = { id: "chua_doc_duoc_tien", name: "Chưa đọc được tiền ads" };

/**
 * Tìm dòng quảng cáo của một đơn theo MÃ QUẢNG CÁO: ad_id của POS, không có thì utm_content của link đặt hàng (mẫu
 * link landing ghi mã quảng cáo ở đó; nhiều camp ghi chữ thì không khớp). Không khớp → undefined, không đoán.
 */
export function orderAdFinder(ads: { ad_id?: string | null }[]) {
    const byAd = new Map<string, number>();
    ads.forEach((ad, i) => { if (ad.ad_id) byAd.set(ad.ad_id, i); });
    return (order: { ad_id?: string | null; utm_content?: string | null }): number | undefined =>
        (order.ad_id ? byAd.get(order.ad_id) : undefined) ?? (order.utm_content ? byAd.get(order.utm_content) : undefined);
}
