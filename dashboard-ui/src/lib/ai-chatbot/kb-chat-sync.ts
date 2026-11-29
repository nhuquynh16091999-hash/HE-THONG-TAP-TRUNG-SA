// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — chạy "học kiến thức từ tin nhắn Pancake" (phần thuần + lý do ở kb-chat.ts). 28/11/2026.
//
// Mỗi page (có nước, hoặc chế độ "Luôn bật"; trừ page "Tắt"): đọc tin PHÍA PAGE trong pancake_messages (việc nền hộp thư
// đã kéo — không gọi Pancake), lọc tin mẫu → MỘT lượt gọi AI (model "trả lời", tính vào trần chi phí, ghi provider_calls
// purpose kb_extract) → ghi ai_kb_entries phạm vi PAGE, nguồn admin + source_ref "pancake_chat:…" (không cần migration).
//
// An toàn dữ liệu:
//   • Mẫu không đổi so với lần trước (vân tay scripts_hash) → không gọi AI lại.
//   • Mục người đã sửa / tắt / xoá (updated_by ≠ CHAT_ACTOR, deleted_at) → KHÔNG đè, không bật lại.
//   • Mục lần này không còn thấy → để nguyên (người xem tự tắt) — không tự xoá.
//   • chat_kb_auto_enable = false → mục mới để TẮT, chờ người xem bật ở tab Kiến thức.
// ═══════════════════════════════════════════════════════════════════
import { query } from "@/lib/db";
import { AiError } from "./types";
import { buildExtractPrompt, chatEntryRef, CHAT_REF_PREFIX, parseExtracted, pickScripts, scriptsHash, type ChatKbEntry } from "./kb-chat";
import { aiPort, loadSettings, providerKey, runtime } from "./runtime";
import { PROVIDER_LABELS } from "./providers";
import { truncate } from "./text";
import { learnPageImages } from "./kb-chat-images";

/** Tên "người" ghi mục học từ tin nhắn — để biết mục nào máy được phép cập nhật lại. */
export const CHAT_ACTOR = "tự học tin nhắn Pancake";
const MAX_MESSAGES_PER_PAGE = 5000;
const PENDING_REASON = "chờ duyệt (học từ tin nhắn Pancake)";

export type ChatKbPageResult = {
    page_id: string; page: string; market: string | null; messages: number; scripts: number;
    inserted: number; updated: number; unchanged: number; kept: number; dropped: number;
    /** Ảnh trong tin mẫu của page (tin chào hàng): số ảnh mẫu thấy · số ảnh vừa thêm vào tab Ảnh (kb-chat-images.ts). */
    images_found: number; images_added: number;
    skipped: string | null; error: string | null;
};

export type ChatKbRun = { started_at: string; finished_at: string; actor: string; results: ChatKbPageResult[]; error: string | null };

let running: Promise<ChatKbPageResult[]> | null = null;
let lastRun: ChatKbRun | null = null;
export const chatKbSyncRunning = () => running !== null;
/** Lượt học gần nhất (trong bộ nhớ tiến trình) — nút trên trang chạy nền rồi đọc kết quả ở đây. */
export const chatKbLastRun = () => lastRun;

/** Chạy cho mọi page đủ điều kiện (hoặc chỉ `pageIds`). Đang chạy thì trả lượt đang chạy (không chạy chồng). */
export function syncChatKnowledge(actor: string, opts: { pageIds?: string[]; force?: boolean } = {}): Promise<ChatKbPageResult[]> {
    if (running) return running;
    const startedAt = new Date().toISOString();
    const done = (results: ChatKbPageResult[], error: string | null) => {
        lastRun = { started_at: startedAt, finished_at: new Date().toISOString(), actor, results, error };
    };
    running = doSync(actor, opts)
        .then((r) => { done(r, null); return r; }, (e) => { done([], e instanceof Error ? e.message : String(e)); throw e; })
        .finally(() => { running = null; });
    return running;
}

type PageRow = { page_id: string; name: string; market: string | null };

async function doSync(actor: string, opts: { pageIds?: string[]; force?: boolean }): Promise<ChatKbPageResult[]> {
    const S = await loadSettings(true);
    if (!providerKey(S.generator.provider)) {
        throw new Error(`Chưa có khoá ${PROVIDER_LABELS[S.generator.provider]} (model trả lời) — nhập ở Quản trị → Khoá kết nối → AI Chatbot`);
    }
    // Chỉ page ĐÃ CHỌN ở "Cài đặt theo page" (29/11/2026, migration 0011) — kể cả page đang tắt AI: nhập kiến thức trước rồi mới bật.
    const pages = await query<PageRow>(
        `SELECT pp.page_id, pp.name, pp.market FROM pancake_pages pp
         JOIN ai_bot_pages bp ON bp.page_id = pp.page_id AND bp.selected
         WHERE (@pageIds::text[] IS NULL OR pp.page_id = ANY(@pageIds::text[]))
         ORDER BY pp.name`,
        { pageIds: opts.pageIds?.length ? opts.pageIds : null });
    const results: ChatKbPageResult[] = [];
    for (const page of pages) {
        const res: ChatKbPageResult = {
            page_id: page.page_id, page: page.name || page.page_id, market: page.market, messages: 0, scripts: 0,
            inserted: 0, updated: 0, unchanged: 0, kept: 0, dropped: 0, images_found: 0, images_added: 0, skipped: null, error: null,
        };
        results.push(res);
        // Ảnh trong tin chào hàng — không gọi AI, chạy cả khi phần chữ bị bỏ qua (tin mẫu không đổi) hay lỗi.
        try {
            const im = await learnPageImages(page, S, actor);
            res.images_found = im.found; res.images_added = im.added;
            if (im.error) res.error = im.error;
        } catch (e) {
            res.error = truncate(`học ảnh lỗi: ${e instanceof Error ? e.message : String(e)}`, 300);
        }
        try {
            await learnPage(page, res, S, actor, !!opts.force);
        } catch (e) {
            res.error = truncate([res.error, e instanceof Error ? e.message : String(e)].filter(Boolean).join(" · "), 300);
            // Chạm trần chi phí → các page sau cũng sẽ bị chặn: dừng cả lượt.
            if (e instanceof AiError && e.code === "budget") break;
        }
    }
    const changed = results.reduce((n, r) => n + r.inserted + r.updated, 0);
    if (changed) runtime().pg.invalidateKb();
    console.log(`[ai-chatbot] học tin nhắn Pancake (${actor}): ${results.filter((r) => r.inserted || r.updated).map((r) => `${r.page} +${r.inserted} ~${r.updated}`).join(" · ") || "không mục mới"}`
        + `${results.some((r) => r.images_added) ? ` · ảnh: ${results.filter((r) => r.images_added).map((r) => `${r.page} +${r.images_added}`).join(" · ")}` : ""}`
        + `${results.some((r) => r.error) ? ` · lỗi: ${results.filter((r) => r.error).map((r) => `${r.page}: ${r.error}`).join("; ")}` : ""}`);
    return results;
}

async function learnPage(page: PageRow, res: ChatKbPageResult, S: Awaited<ReturnType<typeof loadSettings>>, actor: string, force: boolean) {
    const rows = await query<{ conversation_id: string; body: string; at: string | number }>(
        `SELECT conversation_id, body, (extract(epoch FROM sent_at) * 1000)::bigint AS at FROM pancake_messages
         WHERE page_id = @pageId AND from_page AND body IS NOT NULL AND length(body) >= 40
           AND sent_at > now() - make_interval(days => @days::int)
         ORDER BY sent_at DESC LIMIT ${MAX_MESSAGES_PER_PAGE}`,
        { pageId: page.page_id, days: S.chat_kb_days });
    res.messages = rows.length;
    const scripts = pickScripts(rows.map((r) => ({ conversationId: r.conversation_id, body: r.body, sentAt: Number(r.at) })),
        { minConversations: S.chat_kb_min_conversations });
    res.scripts = scripts.length;
    if (!scripts.length) {
        res.skipped = rows.length
            ? `chưa có tin mẫu (tin page gửi y hệt ở ≥ ${S.chat_kb_min_conversations} hội thoại trong ${S.chat_kb_days} ngày)`
            : `không có tin phía page trong ${S.chat_kb_days} ngày (page ngoài gói / chưa kéo được tin)`;
        return;
    }
    const hash = scriptsHash(scripts);
    const prefix = `${CHAT_REF_PREFIX}${page.page_id}:%`;
    if (!force) {
        const [same] = await query(`SELECT 1 FROM ai_kb_entries WHERE source_ref LIKE @prefix AND metadata->>'scripts_hash' = @hash LIMIT 1`, { prefix, hash });
        if (same) { res.skipped = "tin mẫu không đổi so với lần học trước"; return; }
    }

    const sourceText = scripts.map((s) => s.text).join("\n");
    const prompt = buildExtractPrompt({ pageName: page.name || page.page_id, market: page.market, scripts });
    const ai = aiPort(() => S, { pageId: page.page_id, purposeOverride: "kb_extract" });
    const messages: { role: "user" | "assistant"; content: string }[] = [{ role: "user", content: prompt.user }];
    let parsed: ReturnType<typeof parseExtracted> = null;
    for (let i = 0; i < 2 && !parsed; i++) {
        const r = await ai.chat({ purpose: "kb_extract", system: prompt.system, messages, json: true, temperature: 0, maxTokens: 4000 });
        parsed = parseExtracted(r.text, sourceText);
        if (!parsed) {
            messages.push({ role: "assistant", content: truncate(r.text, 2000) });
            messages.push({ role: "user", content: "That was not valid JSON for the required schema. Reply again with ONLY the JSON object." });
        }
    }
    if (!parsed) throw new Error("AI trả kết quả không đọc được (2 lần)");
    res.dropped = parsed.dropped.length;
    if (parsed.dropped.length) console.log(`[ai-chatbot] học tin nhắn ${page.name}: bỏ ${parsed.dropped.map((d) => `"${d.title}" (${d.why})`).join(", ")}`);

    const metadata = JSON.stringify({
        origin: "pancake_chat", scripts_hash: hash, scripts: scripts.length, messages: rows.length, days: S.chat_kb_days,
        learned_at: new Date().toISOString(), learned_by: actor,
    });
    for (const e of parsed.entries) await upsertEntry(page, e, metadata, S.chat_kb_auto_enable, res);
}

async function upsertEntry(page: PageRow, e: ChatKbEntry, metadata: string, autoEnable: boolean, res: ChatKbPageResult) {
    const ref = chatEntryRef(page.page_id, e.kind, e.title);
    const [cur] = await query(`SELECT * FROM ai_kb_entries WHERE source_ref = @ref`, { ref });
    if (cur) {
        // Người đã sửa / tắt / xoá mục này → giữ ý người, không đè.
        if (cur.deleted_at || (cur.updated_by && cur.updated_by !== CHAT_ACTOR)) { res.kept++; return; }
        const same = cur.title === e.title && cur.content === e.content && JSON.stringify(cur.keywords || []) === JSON.stringify(e.keywords);
        if (same) {
            await query(`UPDATE ai_kb_entries SET metadata = @metadata::jsonb, synced_at = now() WHERE id = @id`, { id: cur.id, metadata });
            res.unchanged++;
            return;
        }
        const [r] = await query(`UPDATE ai_kb_entries SET title = @title, content = @content, keywords = @keywords, market = @market,
                metadata = @metadata::jsonb, synced_at = now(), updated_at = now(), updated_by = @actor
            WHERE id = @id RETURNING *`,
        { id: cur.id, title: e.title, content: e.content, keywords: e.keywords, market: page.market, metadata, actor: CHAT_ACTOR });
        await query(`INSERT INTO ai_kb_revisions (entry_id, action, before, after, actor) VALUES (@id, 'sync', @before::jsonb, @after::jsonb, @actor)`,
            { id: cur.id, before: JSON.stringify(snapshot(cur)), after: JSON.stringify(snapshot(r)), actor: CHAT_ACTOR });
        res.updated++;
        return;
    }
    const [r] = await query(`INSERT INTO ai_kb_entries (scope, market, page_id, kind, source, source_ref, is_official, title, content, keywords,
            metadata, enabled, disabled_reason, synced_at, created_by, updated_by)
        VALUES ('page', @market, @pageId, @kind, 'admin', @ref, false, @title, @content, @keywords, @metadata::jsonb, @enabled, @reason,
            now(), @actor, @actor)
        ON CONFLICT (source_ref) WHERE source_ref IS NOT NULL DO NOTHING RETURNING *`,
    { market: page.market, pageId: page.page_id, kind: e.kind, ref, title: e.title, content: e.content, keywords: e.keywords, metadata,
        enabled: autoEnable, reason: autoEnable ? null : PENDING_REASON, actor: CHAT_ACTOR });
    if (!r) { res.kept++; return; }
    await query(`INSERT INTO ai_kb_revisions (entry_id, action, after, actor) VALUES (@id, 'create', @after::jsonb, @actor)`,
        { id: r.id, after: JSON.stringify(snapshot(r)), actor: CHAT_ACTOR });
    res.inserted++;
}

const snapshot = (r: Record<string, any>) => ({ scope: r.scope, market: r.market, page_id: r.page_id, kind: r.kind, title: r.title,
    content: r.content, keywords: r.keywords, enabled: r.enabled });
