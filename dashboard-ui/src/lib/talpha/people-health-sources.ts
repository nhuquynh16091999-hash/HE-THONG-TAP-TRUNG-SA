// Soát "người" trong số liệu (23/12/2026) — phần ĐỌC KHO. Luật + phép phân loại ở people-health.ts (thuần).
// Chỉ đọc, mỗi câu một lần quét có chặn ngày; gọi lần lượt 2 câu một lúc (pool Postgres của dashboard nhỏ).
import { query } from "@/lib/db";
import { TIKTOK_PREFIX } from "./ad-platform";
import { listAccountKinds } from "./ad-account-rules";
import { latestRulesWithStaff } from "./staff-store";
import {
    silentAdAccounts, unknownCampRunners, unknownPosTags, unknownSellers,
    type AdAccountSeenRow, type CampSpendRow, type HealthRules, type NameRow, type PeopleHealth,
} from "./people-health";

/** Ngày "hôm nay − n" theo giờ Việt Nam, dạng chuỗi — sale_order.inserted_at là chữ ISO (lệch tối đa 7 giờ, đủ cho cửa sổ tính bằng ngày). */
const SINCE = "to_char((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - @days::int, 'YYYY-MM-DD')";

export type PeopleHealthOptions = {
    /** Cửa sổ soát tên lạ (ngày). */
    days?: number;
    /** TKQC mất dấu từ ngần này giờ mới tính (vòng kéo số chạy mỗi giờ). */
    silentHours?: number;
    /** …và 7 ngày trước khi mất dấu tiêu từ ngần này. */
    silentMinSpendVnd?: number;
    /** Luật đã phủ sẵn (trang Nhân sự vừa đọc) — không truyền thì đọc luật mới nhất trong kho. */
    rules?: HealthRules;
};

/** Tiền từng camp của các TKQC vào báo cáo trong `days` ngày gần đây (mặc định: cả lịch sử kho số). */
export function loadCampSpend(days = 3650): Promise<CampSpendRow[]> {
    return query<CampSpendRow>(
        `SELECT campaign_name, SUM(spend)::float8 AS spend, to_char(MAX(date), 'YYYY-MM-DD') AS last_day
         FROM fb_ads_data
         WHERE date >= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - @days::int AND spend > 0
         GROUP BY 1`, { days });
}

export async function loadPeopleHealth(opts: PeopleHealthOptions = {}): Promise<PeopleHealth> {
    const days = Math.min(Math.max(Math.round(opts.days ?? 30), 1), 120);
    const rules = opts.rules ?? ((await latestRulesWithStaff()).rules as HealthRules);
    const reportKinds = listAccountKinds().filter((l) => l.include_in_report).map((l) => l.code);

    const [camps, tags] = await Promise.all([
        loadCampSpend(days),
        // Tên người chạy gắn trên đơn: ô `marketer` là JSON {"name": …} hoặc chữ trần — cùng cách tách với vw_orders_std.
        query<NameRow>(
            `SELECT name, COUNT(*)::int AS orders, MAX(day) AS last_day, string_agg(DISTINCT shop_label, ',') AS shops
             FROM (SELECT COALESCE(CASE WHEN starts_with(btrim(marketer), '{') THEN safe_json(marketer) ->> 'name' END,
                                   NULLIF(NULLIF(marketer, ''), 'None')) AS name,
                          SUBSTR(inserted_at, 1, 10) AS day, shop_label
                   FROM sale_order WHERE SUBSTR(inserted_at, 1, 10) >= ${SINCE}) t
             WHERE name IS NOT NULL AND btrim(name) <> ''
             GROUP BY 1`, { days }),
    ]);
    const [sellers, accounts] = await Promise.all([
        query<NameRow>(
            `SELECT seller_name AS name, COUNT(*)::int AS orders, MAX(SUBSTR(inserted_at, 1, 10)) AS last_day,
                    string_agg(DISTINCT shop_label, ',') AS shops
             FROM sale_order
             WHERE SUBSTR(inserted_at, 1, 10) >= ${SINCE} AND seller_name IS NOT NULL AND btrim(seller_name) <> ''
             GROUP BY 1`, { days }),
        // TKQC vào báo cáo mà đã quá lâu không token nào thấy, kèm tiền nó tiêu 7 ngày TRƯỚC lúc mất dấu.
        query<AdAccountSeenRow>(
            `SELECT a.account_id, a.name, a.last_seen_at,
                    EXTRACT(EPOCH FROM (now() - a.last_seen_at)) / 3600 AS hours_unseen,
                    COALESCE(s.spend, 0) AS spend_before_vnd, s.last_spend_day
             FROM ad_accounts a
             LEFT JOIN LATERAL (
                 SELECT SUM(f.spend)::float8 AS spend, to_char(MAX(f.date), 'YYYY-MM-DD') AS last_spend_day
                 FROM fb_ads_all f
                 WHERE f.account_id = a.account_id AND f.spend > 0
                   AND f.date > (a.last_seen_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - 7
             ) s ON true
             WHERE a.category = ANY(@kinds)
               AND a.last_seen_at < now() - make_interval(hours => @hours::int)
               AND a.last_seen_at > now() - interval '45 days'`,
            { kinds: reportKinds, hours: Math.max(Math.round(opts.silentHours ?? 6), 1) }),
    ]);
    const [tiktok] = await query<{ last_write_at: string | null; hours_since: number | null; spend_7d: number | null }>(
        // sync_time là chữ ISO giờ UTC — ép kiểu rồi mới gắn múi giờ (như refresh-status.ts).
        `SELECT max(sync_time)::timestamp AT TIME ZONE 'UTC' AS last_write_at,
                EXTRACT(EPOCH FROM (now() - (max(sync_time)::timestamp AT TIME ZONE 'UTC'))) / 3600 AS hours_since,
                COALESCE(SUM(spend) FILTER (WHERE date >= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - 7), 0)::float8 AS spend_7d
         FROM fb_ads_all WHERE account_name LIKE @p AND date >= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - 30`,
        { p: `${TIKTOK_PREFIX}%` });

    return {
        days,
        unknown_runners: unknownCampRunners(camps, rules),
        unknown_pos_tags: unknownPosTags(tags, rules),
        unknown_sellers: unknownSellers(sellers, rules),
        silent_ad_accounts: silentAdAccounts(accounts, {
            minHours: Math.max(opts.silentHours ?? 6, 1), minSpendVnd: Math.max(opts.silentMinSpendVnd ?? 0, 0),
        }),
        tiktok: {
            last_write_at: tiktok?.last_write_at ?? null,
            hours_since: tiktok?.hours_since == null ? null : Math.round(Number(tiktok.hours_since) * 10) / 10,
            spend_7d_vnd: Math.round(Number(tiktok?.spend_7d) || 0),
        },
    };
}
