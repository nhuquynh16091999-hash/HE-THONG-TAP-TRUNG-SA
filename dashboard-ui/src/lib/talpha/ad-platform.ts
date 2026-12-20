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
