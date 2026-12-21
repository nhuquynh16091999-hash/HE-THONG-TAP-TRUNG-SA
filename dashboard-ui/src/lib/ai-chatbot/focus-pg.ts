// ═══════════════════════════════════════════════════════════════════
// Món của hội thoại cho luồng chat theo SẢN PHẨM (21/12/2026) — router.ts → deps.focus.
// Quảng cáo khách bấm (Pancake ad_ids) → camp (fb_ads_all) → món (màn "Camp → Sản phẩm", camp-match.ts); không có camp / camp chưa
// nối món → món mặc định của page (Cài đặt theo page → Sản phẩm). Hồ sơ ĐÃ DUYỆT mới thành kiến thức; ảnh lọc theo nước + bằng chứng.
// Không nằm trong bản build test (đọc kho số qua lib/talpha) — router chỉ thấy FocusPort (types.ts).
// ═══════════════════════════════════════════════════════════════════
import { query } from "@/lib/db";
import { campOfAd, resolveCamp } from "@/lib/talpha/camp-products-store";
import { countryOf, focusKnowledge, keyCountry } from "@/lib/talpha/product-profile";
import { allProfiles, listProductImages } from "@/lib/talpha/product-profile-store";
import type { FocusPort, ProductFocus } from "./types";

export function createPgFocus(): FocusPort {
    return {
        async resolve({ pageMarket, adId, defaultKey }): Promise<ProductFocus | null> {
            let key: string | null = null;
            let source: ProductFocus["source"] = "page_default";
            let campaignId: string | null = null;
            let campaignName: string | null = null;
            let note = "";
            let country: string | null = null;
            if (adId) {
                const camp = await campOfAd(adId);
                if (camp) {
                    campaignId = camp.campaign_id;
                    campaignName = camp.campaign_name;
                    const r = await resolveCamp(camp.campaign_id, camp.campaign_name);
                    if (r.key) { key = r.key; source = "camp"; note = r.note; country = r.country; }
                }
            }
            if (!key && defaultKey) key = defaultKey;
            if (!key) return null;
            country = country || (pageMarket ? countryOf(pageMarket) : null) || keyCountry(key);

            const row = (await allProfiles()).get(key);
            const info = row?.info || {};
            const approved = row?.status === "approved";
            const evidence = !!info.evidence?.trim();
            const images = approved ? (await listProductImages(key))
                .filter((im) => !im.countries.length || (!!country && im.countries.includes(country)))
                .filter((im) => evidence || !im.tags.includes("certificate"))
                .map((im) => ({ id: im.id, title: im.title, tags: im.tags })) : [];
            return {
                key, name: info.name || key, country, source, campaignId, campaignName, approved,
                knowledge: approved ? focusKnowledge(info, country, note) : "",
                greeting: approved && country ? info.greetings?.[country] || "" : "",
                images,
            };
        },
        async sentImageIds(pageId, conversationId) {
            const rows = await query<{ id: string }>(
                `SELECT DISTINCT unnest(image_ids)::text AS id FROM ai_bot_runs
                  WHERE page_id = @pageId AND conversation_id = @conversationId AND decision = 'answered' AND image_ids IS NOT NULL`,
                { pageId, conversationId });
            return rows.map((r) => Number(r.id)).filter(Number.isFinite);
        },
    };
}
