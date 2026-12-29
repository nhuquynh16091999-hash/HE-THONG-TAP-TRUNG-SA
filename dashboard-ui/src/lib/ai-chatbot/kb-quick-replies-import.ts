// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — nhập file "Trả lời nhanh" xuất từ Pancake vào Kiến thức (phần thuần ở kb-quick-replies.ts). 28/11/2026.
//
// Ghi ai_kb_entries phạm vi PAGE, source 'admin' + source_ref "pancake_qr:<page>:<hash phím tắt>" (không cần migration —
// trang gắn nhãn / lọc theo source_ref). FILE LÀ NGUỒN ĐÚNG của page đó: tải lại thì cập nhật mục theo file (kể cả mục đã sửa
// tay — sửa trên Pancake rồi xuất lại), bật lại mục đang tắt; câu không còn trong file → TẮT (không xoá, còn lịch sử);
// mục người đã XOÁ thì giữ xoá.
// ═══════════════════════════════════════════════════════════════════
import ExcelJS from "exceljs";
import { query } from "@/lib/db";
import { buildKeywordPrompt, parseKeywordResult, QR_REF_PREFIX, type QuickReplyEntry } from "./kb-quick-replies";
import type { Scope } from "./admin-store";
import { simpleHash } from "./kb-pos";
import { aiPort, loadSettings, providerKey, runtime } from "./runtime";
import { truncate } from "./text";

/** Ô exceljs → chữ (chuỗi, số, rich text, link, công thức). */
function cellText(v: unknown): string {
    if (v === null || v === undefined) return "";
    if (v instanceof Date) return v.toISOString();
    if (typeof v === "object") {
        const o = v as { richText?: { text: string }[]; text?: unknown; result?: unknown; hyperlink?: unknown };
        if (Array.isArray(o.richText)) return o.richText.map((r) => r.text).join("");
        if (o.text !== undefined) return cellText(o.text);
        if (o.result !== undefined) return cellText(o.result);
        if (typeof o.hyperlink === "string") return o.hyperlink;
        return "";
    }
    return String(v);
}

/** File .xlsx → các dòng của sheet "quick_replies" (không có thì sheet đầu tiên có cột message). */
export async function readQuickReplyWorkbook(buf: Buffer): Promise<unknown[][]> {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ExcelJS.Buffer);
    const toRows = (ws: ExcelJS.Worksheet) => {
        const rows: unknown[][] = [];
        ws.eachRow({ includeEmpty: false }, (row) => { rows.push((row.values as unknown[]).slice(1).map(cellText)); });
        return rows;
    };
    const named = wb.worksheets.find((w) => w.name.trim().toLowerCase() === "quick_replies");
    if (named) return toRows(named);
    for (const ws of wb.worksheets) {
        const rows = toRows(ws);
        if (rows.slice(0, 10).some((r) => r.some((c) => /^(message|nội dung|noi dung)$/i.test(String(c).trim())))) return rows;
    }
    return wb.worksheets[0] ? toRows(wb.worksheets[0]) : [];
}

export type QuickReplyImportResult = { inserted: number; updated: number; unchanged: number; disabled: number; kept_deleted: number };

const STALE_REASON = "không còn trong file trả lời nhanh Pancake";

export async function importQuickReplies(scope: Scope, page: { page_id: string; name: string; market: string | null },
    entries: QuickReplyEntry[], fileName: string, script?: { key: string; name: string } | null): Promise<QuickReplyImportResult> {
    const scriptKey = script?.key || "";
    const res: QuickReplyImportResult = { inserted: 0, updated: 0, unchanged: 0, disabled: 0, kept_deleted: 0 };
    const uploadedAt = new Date().toISOString();
    for (const e of entries) {
        // base_keywords = từ khoá lấy từ file (phím tắt, chủ đề); cột keywords còn cộng thêm từ khoá AI viết (enrichQuickReplyKeywords).
        const meta = { ...e.metadata, base_keywords: e.keywords, file: fileName.slice(0, 200), uploaded_at: uploadedAt, uploaded_by: scope.actor };
        const metadata = JSON.stringify(meta);
        const [cur] = await query(`SELECT * FROM ai_kb_entries WHERE source_ref = @ref`, { ref: e.ref });
        if (cur?.deleted_at) { res.kept_deleted++; continue; }
        if (cur) {
            const same = cur.title === e.title && cur.content === e.content && cur.enabled
                && JSON.stringify(cur.metadata?.base_keywords || []) === JSON.stringify(e.keywords);
            if (same) {
                // Giữ từ khoá AI đã viết (không đổi nội dung thì khỏi viết lại).
                const keep = JSON.stringify({ ...meta, kw_hash: cur.metadata?.kw_hash ?? null, ai_keywords: cur.metadata?.ai_keywords ?? [] });
                await query(`UPDATE ai_kb_entries SET metadata = @metadata::jsonb, synced_at = now() WHERE id = @id`, { id: cur.id, metadata: keep });
                res.unchanged++;
                continue;
            }
            const [r] = await query(`UPDATE ai_kb_entries SET title = @title, content = @content, keywords = @keywords, kind = @kind,
                    market = @market, metadata = @metadata::jsonb, enabled = true, disabled_reason = NULL, synced_at = now(),
                    updated_at = now(), updated_by = @actor
                WHERE id = @id RETURNING *`,
            { id: cur.id, title: e.title, content: e.content, keywords: e.keywords, kind: e.kind, market: page.market, metadata, actor: scope.actor });
            await query(`INSERT INTO ai_kb_revisions (entry_id, action, before, after, actor) VALUES (@id, 'update', @before::jsonb, @after::jsonb, @actor)`,
                { id: cur.id, before: JSON.stringify(snapshot(cur)), after: JSON.stringify(snapshot(r)), actor: scope.actor });
            res.updated++;
            continue;
        }
        const [r] = await query(`INSERT INTO ai_kb_entries (scope, market, page_id, kind, source, source_ref, is_official, title, content,
                keywords, metadata, enabled, synced_at, created_by, updated_by)
            VALUES ('page', @market, @pageId, @kind, 'admin', @ref, false, @title, @content, @keywords, @metadata::jsonb, true, now(), @actor, @actor)
            ON CONFLICT (source_ref) WHERE source_ref IS NOT NULL DO NOTHING RETURNING *`,
        { market: page.market, pageId: page.page_id, kind: e.kind, ref: e.ref, title: e.title, content: e.content, keywords: e.keywords,
            metadata, actor: scope.actor });
        if (!r) { res.unchanged++; continue; }
        await query(`INSERT INTO ai_kb_revisions (entry_id, action, after, actor) VALUES (@id, 'create', @after::jsonb, @actor)`,
            { id: r.id, after: JSON.stringify(snapshot(r)), actor: scope.actor });
        res.inserted++;
    }
    // Câu trả lời sẵn của ĐÚNG kịch bản này (cùng sản phẩm) không còn trong file → tắt (giữ lịch sử, tải lại file có câu đó là bật lại).
    const stale = await query<{ id: number }>(`UPDATE ai_kb_entries SET enabled = false, disabled_reason = @reason, updated_at = now(), updated_by = @actor
        WHERE source_ref LIKE @prefix AND deleted_at IS NULL AND enabled AND NOT (source_ref = ANY(@refs::text[]))
          AND COALESCE(metadata->>'script_key', '') = @scriptKey
        RETURNING id`,
    { reason: STALE_REASON, actor: scope.actor, prefix: `${QR_REF_PREFIX}${page.page_id}:%`, refs: entries.map((e) => e.ref), scriptKey });
    if (script?.key) {
        await query(`INSERT INTO ai_page_scripts (page_id, script_key, name, updated_by) VALUES (@pageId, @key, @name, @actor)
            ON CONFLICT (page_id, script_key) DO UPDATE SET name = EXCLUDED.name, updated_by = EXCLUDED.updated_by, updated_at = now()`,
        { pageId: page.page_id, key: script.key, name: script.name, actor: scope.actor });
    }
    for (const s of stale) {
        await query(`INSERT INTO ai_kb_revisions (entry_id, action, actor) VALUES (@id, 'disable', @actor)`, { id: s.id, actor: scope.actor });
    }
    res.disabled = stale.length;
    return res;
}

const snapshot = (r: Record<string, any>) => ({ scope: r.scope, market: r.market, page_id: r.page_id, kind: r.kind, title: r.title,
    content: r.content, keywords: r.keywords, enabled: r.enabled });

// ─── Từ khoá AI (chạy NỀN sau khi tải file — một lượt AI cho mọi câu đổi nội dung, vài chục giây) ───

const keywordRuns = new Set<string>();

/** Viết thêm từ khoá tìm kiếm cho câu trả lời sẵn của page (câu mới / đổi nội dung). Lỗi / chưa có khoá AI → bỏ qua, ghi log. */
export async function enrichQuickReplyKeywords(page: { page_id: string; name: string }): Promise<{ updated: number; skipped: string | null }> {
    if (keywordRuns.has(page.page_id)) return { updated: 0, skipped: "đang chạy" };
    keywordRuns.add(page.page_id);
    try {
        const S = await loadSettings(true);
        if (!providerKey(S.generator.provider)) return { updated: 0, skipped: "chưa có khoá AI" };
        const rows = await query<{ id: number; title: string; content: string; metadata: Record<string, any> }>(
            `SELECT id, title, content, metadata FROM ai_kb_entries WHERE source_ref LIKE @prefix AND deleted_at IS NULL AND enabled ORDER BY id`,
            { prefix: `${QR_REF_PREFIX}${page.page_id}:%` });
        const todo = rows.filter((r) => r.metadata?.kw_hash !== simpleHash(r.content)).slice(0, 60);
        if (!todo.length) return { updated: 0, skipped: "từ khoá đã có" };
        const prompt = buildKeywordPrompt(page.name, todo.map((r) => ({
            title: r.title, content: r.content, shortcut: String(r.metadata?.shortcut || ""), topic: String(r.metadata?.topic || ""),
        })));
        const ai = aiPort(() => S, { pageId: page.page_id, purposeOverride: "kb_extract" });
        const res = await ai.chat({ purpose: "kb_extract", system: prompt.system, messages: [{ role: "user", content: prompt.user }], json: true, temperature: 0, maxTokens: 3000 });
        const kws = parseKeywordResult(res.text, todo.length);
        if (!kws) return { updated: 0, skipped: `AI trả kết quả không đọc được: ${truncate(res.text, 120)}` };
        let updated = 0;
        for (let i = 0; i < todo.length; i++) {
            const r = todo[i];
            const base: string[] = Array.isArray(r.metadata?.base_keywords) ? r.metadata.base_keywords : [];
            const merged = [...new Set([...base, ...kws[i]])].slice(0, 25);
            await query(`UPDATE ai_kb_entries SET keywords = @keywords, metadata = metadata || @patch::jsonb WHERE id = @id`,
                { id: r.id, keywords: merged, patch: JSON.stringify({ kw_hash: simpleHash(r.content), ai_keywords: kws[i] }) });
            updated++;
        }
        runtime().pg.invalidateKb();
        return { updated, skipped: null };
    } finally {
        keywordRuns.delete(page.page_id);
    }
}
