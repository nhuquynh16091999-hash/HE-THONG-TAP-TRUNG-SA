// Chatbot Sỹ Anh — page NHIỀU kịch bản (29/12/2026): quảng cáo khách bấm (Pancake ad_ids) → camp (fb_ads_all / Meta) → chữ ở ô sản phẩm
// của tên camp, kèm các "tên gọi trong camp" đã gắn tay cho từng kịch bản của page (bảng ai_page_scripts). Khớp tên ở script-step.ts.
// Không nằm trong bản build test (đọc kho số qua lib/talpha) — router chỉ thấy cổng `deps.scriptCamp`.
import { query } from "@/lib/db";
import { campOfAd } from "@/lib/talpha/camp-products-store";
import { campProductText } from "@/lib/talpha/camp-product";
import { campOnPage } from "@/lib/talpha/camp-match";
import { runtime } from "./runtime";
import { QR_REF_PREFIX, scriptSlug } from "./kb-quick-replies";
import { campKey, matchScript, type ScriptSet } from "./script-step";
import type { ScriptCamp } from "./script-step";

export const splitNames = (s: unknown): string[] => String(s || "").split(/[,;\n]/).map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean);

export async function scriptCampNames(pageId: string): Promise<Record<string, string[]>> {
    const rows = await query<{ script_key: string; camp_names: string }>(`SELECT script_key, camp_names FROM ai_page_scripts WHERE page_id = @pageId`, { pageId });
    return Object.fromEntries(rows.map((r) => [r.script_key, splitNames(r.camp_names)]));
}

export async function scriptCampOfAd(pageId: string, adId: string): Promise<ScriptCamp | null> {
    const camp = await campOfAd(adId);
    if (!camp) return null;
    return { campaignName: camp.campaign_name, productText: campProductText(camp.campaign_name), campNames: await scriptCampNames(pageId) };
}

export type PageCamp = { text: string; campaign: string; script_key: string | null; manual: boolean };

/**
 * Camp chạy về từng page trong `days` ngày gần nhất (fb_ads_all + camp tải thẳng từ Meta), gộp theo chữ ở ô sản phẩm của tên camp,
 * kèm kịch bản máy nhận ra (null = chưa gắn được — người dùng chọn ở Tổng quan).
 */
export async function pageCamps(pages: { page_id: string; name: string }[], sets: Map<string, ScriptSet[]>, days = 14): Promise<Map<string, PageCamp[]>> {
    const out = new Map<string, PageCamp[]>();
    const want = pages.filter((p) => (sets.get(p.page_id) || []).length > 0);
    if (!want.length) return out;
    const rows = await query<{ campaign_name: string }>(
        `SELECT campaign_name FROM (
             SELECT campaign_name, max(date) AS d FROM fb_ads_all WHERE date >= current_date - @days::int AND campaign_name IS NOT NULL GROUP BY 1
             UNION ALL SELECT campaign_name, seen_at::date FROM ai_meta_camps WHERE seen_at >= now() - make_interval(days => @days::int)
         ) x GROUP BY 1 ORDER BY max(d) DESC LIMIT 3000`, { days });
    for (const p of want) {
        const list = sets.get(p.page_id) || [];
        const seen = new Map<string, PageCamp>();
        for (const r of rows) {
            if (campOnPage(r.campaign_name, p.name) !== "exact") continue;
            const text = campProductText(r.campaign_name);
            const k = campKey(text);
            if (!text || !k || /^TEST\b/i.test(text) || seen.has(k)) continue;
            const key = matchScript(text, list);
            seen.set(k, { text, campaign: r.campaign_name, script_key: key, manual: !!key && (list.find((s) => s.key === key)?.campNames || []).some((n) => campKey(n) === k) });
        }
        out.set(p.page_id, [...seen.values()].slice(0, 30));
    }
    return out;
}

/** Gắn tay một "tên gọi trong camp" cho một kịch bản của page (scriptKey "" = bỏ gắn). Mỗi tên chỉ thuộc một kịch bản. */
export async function assignCampName(pageId: string, scriptKey: string, campText: string, actor: string): Promise<void> {
    const text = campText.replace(/[,;\n]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
    const k = campKey(text);
    if (!k) return;
    const rows = await query<{ script_key: string; camp_names: string }>(`SELECT script_key, camp_names FROM ai_page_scripts WHERE page_id = @pageId`, { pageId });
    for (const r of rows) {
        const kept = splitNames(r.camp_names).filter((n) => campKey(n) !== k);
        if (r.script_key === scriptKey) kept.push(text);
        if (kept.join(", ") !== splitNames(r.camp_names).join(", ")) {
            await query(`UPDATE ai_page_scripts SET camp_names = @names, updated_by = @actor, updated_at = now() WHERE page_id = @pageId AND script_key = @key`,
                { names: kept.join(", "), actor, pageId, key: r.script_key });
        }
    }
    if (scriptKey && !rows.some((r) => r.script_key === scriptKey)) {
        await query(`INSERT INTO ai_page_scripts (page_id, script_key, name, camp_names, updated_by) VALUES (@pageId, @key, @key, @names, @actor)
            ON CONFLICT (page_id, script_key) DO NOTHING`, { pageId, key: scriptKey, names: text, actor });
    }
}

/** Đặt tên sản phẩm cho kịch bản CHUNG đang có của page (file đã tải trước khi có nhiều kịch bản) → thành kịch bản của món đó. */
export async function nameGeneralScript(pageId: string, name: string, actor: string): Promise<{ key: string; moved: number }> {
    const key = scriptSlug(name);
    if (!key) throw Object.assign(new Error("Tên sản phẩm phải có chữ hoặc số"), { status: 400 });
    const moved = await query<{ id: number }>(`UPDATE ai_kb_entries SET metadata = metadata || @patch::jsonb, updated_at = now(), updated_by = @actor
        WHERE source_ref LIKE @prefix AND page_id = @pageId AND deleted_at IS NULL AND COALESCE(metadata->>'script_key', '') = '' RETURNING id`,
    { patch: JSON.stringify({ script_key: key, script_name: name }), actor, prefix: `${QR_REF_PREFIX}${pageId}:%`, pageId });
    await query(`INSERT INTO ai_page_scripts (page_id, script_key, name, updated_by) VALUES (@pageId, @key, @name, @actor)
        ON CONFLICT (page_id, script_key) DO UPDATE SET name = EXCLUDED.name, updated_by = EXCLUDED.updated_by, updated_at = now()`, { pageId, key, name, actor });
    runtime().pg.invalidateKb();
    return { key, moved: moved.length };
}

/** Gỡ một kịch bản theo sản phẩm khỏi page: TẮT các câu của nó (không xoá — tải lại file là bật lại). */
export async function removeScript(pageId: string, scriptKey: string, actor: string): Promise<number> {
    const off = await query<{ id: number }>(`UPDATE ai_kb_entries SET enabled = false, disabled_reason = 'đã gỡ kịch bản khỏi page', updated_at = now(), updated_by = @actor
        WHERE source_ref LIKE @prefix AND page_id = @pageId AND deleted_at IS NULL AND enabled AND COALESCE(metadata->>'script_key', '') = @key RETURNING id`,
    { actor, prefix: `${QR_REF_PREFIX}${pageId}:%`, pageId, key: scriptKey });
    for (const r of off) await query(`INSERT INTO ai_kb_revisions (entry_id, action, actor) VALUES (@id, 'disable', @actor)`, { id: r.id, actor });
    runtime().pg.invalidateKb();
    return off.length;
}
