import { query } from "@/lib/db";
import { campaignMarket } from "@/lib/talpha/rules";
import { NO_SPEND_ACCOUNT, isTikTokAccount } from "@/lib/talpha/ad-platform";

/**
 * Camp mà lượt hỏi Meta sống KHÔNG trả về nhưng trang vẫn cần (20/12/2026): camp có tiêu tiền trong kỳ ở tài khoản
 * Meta đang từ chối, và camp có đơn trong kỳ mà ngày đó không tiêu đồng nào (khách bấm hôm trước, đặt hôm sau).
 *  1. Có trong kho → lấy tên, tài khoản, tiền đã lưu trong kỳ.
 *  2. Kho cũng không có, nhưng đơn mang cả mã camp lẫn tên camp ghi đúng nước → dựng dòng camp 0 đồng ở nhóm
 *     NO_SPEND_ACCOUNT để đơn có chỗ; tiền ads của camp đó CHƯA đọc được, không phải bằng 0.
 * `known` = mã camp đã có từ Meta sống / TikTok. Không bao giờ trả camp đã có → không cộng tiền hai lần.
 */
export async function fetchMissingCamps(
    orders: { utm_id?: string | null; utm_campaign?: string | null }[], known: Set<string>,
    fromDate: string, toDate: string, warnings: string[],
) {
    const wanted = new Map<string, string>();   // mã camp → tên ghi trên đơn
    for (const o of orders) if (o.utm_id && /^\d{8,}$/.test(o.utm_id) && !known.has(o.utm_id)) wanted.set(o.utm_id, o.utm_campaign || wanted.get(o.utm_id) || "");
    const out: any[] = [];
    try {
        const rows = await query(
            `SELECT account_id, campaign_id, MAX(account_name) AS account_name,
                    (ARRAY_AGG(campaign_name ORDER BY date DESC))[1] AS campaign_name,
                    COALESCE(SUM(spend) FILTER (WHERE date BETWEEN @fromDate::date AND @toDate::date), 0)::float8 AS spend,
                    COALESCE(SUM(impressions) FILTER (WHERE date BETWEEN @fromDate::date AND @toDate::date), 0)::float8 AS impressions,
                    COALESCE(SUM(clicks) FILTER (WHERE date BETWEEN @fromDate::date AND @toDate::date), 0)::float8 AS clicks,
                    COALESCE(SUM(messaging_conversations_started) FILTER (WHERE date BETWEEN @fromDate::date AND @toDate::date), 0)::float8 AS messages
             FROM fb_ads_data
             WHERE campaign_id = ANY(@ids) OR (date BETWEEN @fromDate::date AND @toDate::date AND spend > 0)
             GROUP BY account_id, campaign_id`,
            { fromDate, toDate, ids: [...wanted.keys()] });
        for (const r of rows) {
            const id = String(r.campaign_id || "");
            if (!id || known.has(id)) continue;
            wanted.delete(id);
            const acc = String(r.account_id || "").replace(/^act_/, "");
            out.push(row(`${isTikTokAccount(r.account_name) ? "tiktok_" : "act_"}${acc}`, String(r.account_name || acc), id, String(r.campaign_name || ""),
                Number(r.spend) || 0, Number(r.impressions) || 0, Number(r.clicks) || 0, Number(r.messages) || 0));
        }
    } catch (e: any) {
        const msg = `Kho camp: KHÔNG đọc được — ${e.message}`;
        console.error(msg);
        warnings.push(msg);
        return out;   // không biết camp nào có trong kho thì đừng gắn nhãn "chưa đọc được tiền"
    }
    for (const [id, name] of wanted) {
        if (!name.includes("/") || campaignMarket(name).source === "mac_dinh") continue;
        out.push(row(NO_SPEND_ACCOUNT.id, NO_SPEND_ACCOUNT.name, id, name, 0, 0, 0, 0));
    }
    return out;
}

function row(account_id: string, account_name: string, campaign_id: string, campaign_name: string,
    spend: number, impressions: number, clicks: number, messages: number) {
    return {
        account_id, account_name, campaign_id, campaign_name,
        adset_name: "", ad_name: "Cả camp (số từ kho)", ad_id: "",
        spend_vnd: spend, impressions, link_clicks: clicks,
        cpm_vnd: impressions > 0 ? (spend / impressions) * 1000 : 0,
        cpc_vnd: clicks > 0 ? spend / clicks : 0,
        ctr: impressions > 0 ? (clicks / impressions) * 100 : 0,
        messages, purchases: 0, orders: 0, revenue_vnd: 0, revenue_delivered_vnd: 0,
        order_details: [] as any[],
    };
}
