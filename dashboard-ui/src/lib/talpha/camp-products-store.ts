// ═══════════════════════════════════════════════════════════════════
// NỐI CAMP → SẢN PHẨM — đọc / ghi kho số (21/12/2026). Luật khớp thuần ở camp-match.ts.
// Camp lấy từ chi tiêu Meta (fb_ads_all: mọi TKQC, kể cả loại không vào báo cáo — camp tin nhắn nào cũng có khách chat) + camp
// đang bật tải thẳng từ Meta (ai_meta_camps, 25/12/2026 — camp vừa lên chưa có chi tiêu / chưa có khách: meta-camps-store.ts).
// Chọn tay + nội dung riêng của camp ở bảng ai_camp_products (migration 0019).
// ═══════════════════════════════════════════════════════════════════
import { query } from "@/lib/db";
import { RULES } from "./rules";
import { addCampName, campPlace, matchCamp, splitCampNames, type CampMatch, type CampProductOption } from "./camp-match";
import { campProductText } from "./camp-product";
import { countryOf, sanitizeInfo } from "./product-profile";
import { allProfiles, productShops } from "./product-profile-store";
import { liveCampById, liveCampOfAd } from "./meta-camps-store";

/** `loaded`: camp có trong bảng tải thẳng từ Meta (ai_meta_camps) — camp chỉ có ở đó thì spend / messages = 0. */
export type CampRow = { campaign_id: string; campaign_name: string; spend: number; messages: number; last_date: string; loaded: boolean };
export type CampMapping = { product_key: string | null; note: string; updated_by: string | null; updated_at: string | null };

export const CAMP_NOTE_MAX = 1000;

/** Số ngày nhìn lại để coi là "camp đang chạy tin nhắn" (talpha_rules.json → ai_chatbot.camp_products.active_days). */
export function activeDays(): number {
    const n = Number((RULES as unknown as { ai_chatbot?: { camp_products?: { active_days?: number } } }).ai_chatbot?.camp_products?.active_days);
    return Number.isFinite(n) && n >= 1 && n <= 90 ? Math.floor(n) : 7;
}

/**
 * Camp của màn: có khách bắt đầu nhắn tin trong `days` ngày gần nhất (fb_ads_all), HOẶC là camp nhắn tin đang bật Meta trả trong
 * `days` ngày gần nhất (ai_meta_camps — nút "Tải camp mới" + quảng cáo lạ luồng chat tự tra). Tên lấy theo nguồn mới hơn (đổi tên
 * camp thì hiện tên mới).
 */
export async function activeCamps(days = activeDays()): Promise<CampRow[]> {
    return query<CampRow>(
        `WITH ads AS (
             SELECT campaign_id::text AS campaign_id, (array_agg(campaign_name ORDER BY date DESC))[1] AS campaign_name,
                    COALESCE(sum(spend), 0)::float8 AS spend, COALESCE(sum(messaging_conversations_started), 0)::int AS messages, max(date) AS last_date
               FROM fb_ads_all
              WHERE date >= current_date - @days::int AND campaign_id IS NOT NULL
              GROUP BY campaign_id
         ), live AS (
             SELECT campaign_id, campaign_name, seen_at::date AS seen_date FROM ai_meta_camps WHERE seen_at >= now() - make_interval(days => @days::int)
         )
         SELECT COALESCE(a.campaign_id, l.campaign_id) AS campaign_id,
                COALESCE(CASE WHEN l.campaign_name <> '' AND (a.campaign_id IS NULL OR l.seen_date >= a.last_date) THEN l.campaign_name END,
                         a.campaign_name, l.campaign_name, '') AS campaign_name,
                COALESCE(a.spend, 0)::float8 AS spend, COALESCE(a.messages, 0)::int AS messages,
                COALESCE(a.last_date, l.seen_date)::text AS last_date, (l.campaign_id IS NOT NULL) AS loaded
           FROM ads a FULL JOIN live l ON l.campaign_id = a.campaign_id
          WHERE COALESCE(a.messages, 0) > 0 OR l.campaign_id IS NOT NULL`, { days });
}

/** Page có trong 🧠 → Cài đặt theo page (đã chọn cho AI, bật hay tắt) — để biết camp chạy về page AI nào (camp-match.ts → pageOfCamp). */
export async function aiPages(): Promise<{ page_id: string; name: string }[]> {
    return query<{ page_id: string; name: string }>(
        `SELECT a.page_id, COALESCE(p.name, a.page_id) AS name FROM ai_bot_pages a LEFT JOIN pancake_pages p ON p.page_id = a.page_id
          WHERE a.selected`);
}

/** Mọi page trên Pancake + nước (chọn tay thắng tự gán) — để biết camp nào tên không chỉ ra page nào (camp-match.ts → campUnmatched). */
export async function knownPages(): Promise<{ page_id: string; name: string; market: string | null }[]> {
    return query<{ page_id: string; name: string; market: string | null }>(
        `SELECT page_id, COALESCE(name, page_id) AS name, COALESCE(market_override, market) AS market FROM pancake_pages`);
}

/** Một camp theo id (đang chạy hay không) — để soát quyền trước khi ghi. */
export async function campById(campaignId: string): Promise<{ campaign_id: string; campaign_name: string } | null> {
    const r = await query<{ campaign_id: string; campaign_name: string }>(
        `SELECT campaign_id::text AS campaign_id, campaign_name FROM fb_ads_all WHERE campaign_id::text = @id ORDER BY date DESC LIMIT 1`, { id: campaignId });
    return r[0] || liveCampById(campaignId);
}

/**
 * Quảng cáo khách bấm vào (Pancake ad_ids) → camp. Quảng cáo chưa có chi tiêu trong kho (camp vừa lên, vòng sync chưa tới) → camp đã
 * tải từ Meta, chưa tải thì hỏi Meta quảng cáo đó ngay (25/12/2026, meta-camps-store.ts → liveCampOfAd). Meta cũng không trả → null.
 */
export async function campOfAd(adId: string): Promise<{ campaign_id: string; campaign_name: string } | null> {
    if (!adId) return null;
    const r = await query<{ campaign_id: string; campaign_name: string }>(
        `SELECT campaign_id::text AS campaign_id, campaign_name FROM fb_ads_all WHERE ad_id::text = @ad ORDER BY date DESC LIMIT 1`, { ad: adId });
    return r[0] || liveCampOfAd(adId);
}

export async function campMappings(): Promise<Map<string, CampMapping>> {
    const rows = await query<CampMapping & { campaign_id: string }>(
        `SELECT campaign_id, product_key, note, updated_by, updated_at::text AS updated_at FROM ai_camp_products`);
    return new Map(rows.map((r) => [r.campaign_id, { product_key: r.product_key, note: r.note, updated_by: r.updated_by, updated_at: r.updated_at }]));
}

export async function campMapping(campaignId: string): Promise<CampMapping | null> {
    const r = await query<CampMapping>(
        `SELECT product_key, note, updated_by, updated_at::text AS updated_at FROM ai_camp_products WHERE campaign_id = @id`, { id: campaignId });
    return r[0] || null;
}

/** Ghi chọn tay + nội dung riêng. productKey null = để máy tự nhận theo tên camp. */
export async function saveCampMapping(campaignId: string, campaignName: string, productKey: string | null, note: string, actor: string) {
    await query(
        `INSERT INTO ai_camp_products (campaign_id, campaign_name, product_key, note, updated_by, updated_at)
         VALUES (@id, @name, @key, @note, @actor, now())
         ON CONFLICT (campaign_id) DO UPDATE SET campaign_name = EXCLUDED.campaign_name, product_key = EXCLUDED.product_key,
             note = EXCLUDED.note, updated_by = EXCLUDED.updated_by, updated_at = now()`,
        { id: campaignId, name: campaignName, key: productKey, note: note.slice(0, CAMP_NOTE_MAX), actor });
}

/** Mọi món chọn được: khoá, tên (tên gọi với khách của hồ sơ, không có thì tên trên POS), nước đang bán, tên gọi trong camp đã nhớ. */
export async function productOptions(): Promise<CampProductOption[]> {
    const [shops, profiles] = await Promise.all([productShops(), allProfiles()]);
    const out: CampProductOption[] = [];
    for (const [key, list] of shops) {
        const info = profiles.get(key)?.info;
        // Nước của món = nước có món trên POS + nước có phần riêng trong hồ sơ (21/12/2026: SET 9 "052" chỉ có ở POS Đài / Sing,
        // page Marikit UAE bán cùng món — phần riêng UAE của hồ sơ là chỗ khai món đó bán ở UAE).
        out.push({
            key, name: info?.name || list[0]?.name || key,
            countries: [...new Set([...list.map((p) => countryOf(p.shop)), ...Object.keys(info?.countries || {})])],
            campNames: splitCampNames(info?.camp_names),
        });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name, "vi"));
}

/** Camp → món + nội dung riêng, cho luồng chat. Không nhận ra → key null. */
export async function resolveCamp(campaignId: string, campaignName: string, options?: CampProductOption[]):
    Promise<CampMatch & { note: string; text: string | null; country: string | null }> {
    const [opts, m] = await Promise.all([options ? Promise.resolve(options) : productOptions(), campMapping(campaignId)]);
    const hit = matchCamp(campaignName, opts, m?.product_key);
    return { ...hit, note: m?.note || "", text: campProductText(campaignName), country: campPlace(campaignName).country };
}

/**
 * "Nhớ cho camp sau": thêm chữ ở ô sản phẩm của tên camp vào "Tên gọi trong camp" của hồ sơ. Chỉ đổi ô đó — giữ nguyên
 * trạng thái duyệt (AI không đọc ô này). Món chưa có hồ sơ lưu (chỉ có bản nháp máy soạn / trống) → lưu thành bản nháp.
 */
export async function rememberCampName(key: string, text: string, actor: string) {
    const cur = (await allProfiles()).get(key);
    const info = sanitizeInfo({ ...(cur?.info || {}), camp_names: addCampName(cur?.info.camp_names, text) });
    await query(
        `INSERT INTO product_profiles (product_key, info, status, updated_by) VALUES (@key, @info::jsonb, 'draft', @actor)
         ON CONFLICT (product_key) DO UPDATE SET info = EXCLUDED.info, updated_at = now(), updated_by = EXCLUDED.updated_by`,
        { key, info: JSON.stringify(info), actor });
}
