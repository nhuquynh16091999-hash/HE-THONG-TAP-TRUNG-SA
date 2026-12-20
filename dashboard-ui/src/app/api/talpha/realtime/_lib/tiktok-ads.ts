import { query } from "@/lib/db";
import { TIKTOK_PREFIX } from "@/lib/talpha/ad-platform";

/**
 * Camp TikTok có tiêu tiền trong kỳ — đọc KHO SỐ, không phải số sống: TikTok không có API, số được đọc từ màn hình
 * vài lần mỗi ngày (lib/talpha/ad-platform.ts). Cùng dạng dòng với fetchMetaAds để ghép chung một bảng.
 * ad_id để trống: kho ghi mã camp vào ad_id, không phải mã quảng cáo thật, nên không đem nối đơn theo ad_id.
 */
export async function fetchTikTokAds(fromDate: string, toDate: string, warnings: string[]) {
    try {
        const [rows, last] = await Promise.all([
            query(
                `SELECT account_id, MAX(account_name) AS account_name, campaign_id, MAX(campaign_name) AS campaign_name,
                        SUM(spend)::float8 AS spend, SUM(impressions)::float8 AS impressions, SUM(clicks)::float8 AS clicks
                 FROM fb_ads_all
                 WHERE account_name LIKE @prefix AND date BETWEEN @fromDate::date AND @toDate::date
                 GROUP BY account_id, campaign_id HAVING SUM(spend) > 0`,
                { prefix: `${TIKTOK_PREFIX}%`, fromDate, toDate }),
            query<{ luc: string | null }>(
                "SELECT MAX(sync_time)::timestamp AT TIME ZONE 'UTC' AS luc FROM fb_ads_all WHERE account_name LIKE @prefix",
                { prefix: `${TIKTOK_PREFIX}%` }),
        ]);
        const ads = rows.map((r: any) => {
            const spend = Number(r.spend) || 0, impressions = Number(r.impressions) || 0, clicks = Number(r.clicks) || 0;
            return {
                account_id: `tiktok_${r.account_id}`,
                account_name: String(r.account_name),
                campaign_id: String(r.campaign_id),
                campaign_name: String(r.campaign_name || ""),
                adset_name: "",
                ad_name: "Cả camp (TikTok chỉ đọc tới cấp camp)",
                ad_id: "",
                spend_vnd: spend,
                impressions,
                link_clicks: clicks,
                cpm_vnd: impressions > 0 ? (spend / impressions) * 1000 : 0,
                cpc_vnd: clicks > 0 ? spend / clicks : 0,
                ctr: impressions > 0 ? (clicks / impressions) * 100 : 0,
                messages: 0,
                purchases: 0,
                orders: 0,
                revenue_vnd: 0,
                revenue_delivered_vnd: 0,
                order_details: [] as any[],
            };
        });
        return { ads, readAt: last[0]?.luc ?? null };
    } catch (e: any) {
        const msg = `TikTok: KHÔNG đọc được số từ kho — ${e.message}`;
        console.error(msg);
        warnings.push(msg);
        return { ads: [] as any[], readAt: null };
    }
}
