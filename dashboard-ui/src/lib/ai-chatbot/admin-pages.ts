// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — truy vấn cho "Cài đặt theo page" (29/11/2026, migration 0011): chọn / bỏ chọn page, page để thêm, số liệu tóm tắt,
// cài đặt riêng của page, ảnh, bộ câu hỏi mẫu, sao chép từ page khác. Tách khỏi admin-store.ts (file > 500 dòng). Hàm `query`
// TIÊM VÀO (không import "@/…") để test tích hợp gọi thẳng được. Mọi tham số qua @tên.
// ═══════════════════════════════════════════════════════════════════
import type { QueryFn } from "./store-pg";
import { toMs } from "./store-pg";
import type { Scope } from "./admin-store";
import { TAKEOVER_PAGE_KEYS } from "./page-settings";

const iso = (v: unknown) => { const t = toMs(v); return t === null ? null : new Date(t).toISOString(); };
/** Điều kiện SQL "market của dòng nằm trong nước người xem" (cột truyền vào). */
const marketCond = (col: string) => `(@full OR ${col} = ANY(@codes))`;

// ─── Page đã chọn (29/11/2026, migration 0011) ─────────────────────
// Hộp thư Pancake có nhiều page rác → chỉ page được CHỌN mới hiện ở "Cài đặt theo page" và mới được AI xét.

/**
 * Chọn page. Page mới chọn mặc định TẮT (nhập kiến thức + chạy thử rồi mới bật); page đang được chọn thì giữ công tắc.
 * Trả false khi page không có trong hộp thư Pancake.
 */
export async function selectPage(q: QueryFn, scope: Scope, pageId: string): Promise<boolean> {
    const [p] = await q(`SELECT page_id FROM pancake_pages WHERE page_id = @pageId`, { pageId });
    if (!p) return false;
    await q(`INSERT INTO ai_bot_pages (page_id, mode, selected, selected_at, selected_by, updated_by)
             VALUES (@pageId, 'off', true, now(), @actor, @actor)
        ON CONFLICT (page_id) DO UPDATE SET
            mode = CASE WHEN ai_bot_pages.selected THEN ai_bot_pages.mode ELSE 'off' END,
            selected = true, selected_at = CASE WHEN ai_bot_pages.selected THEN ai_bot_pages.selected_at ELSE now() END,
            selected_by = CASE WHEN ai_bot_pages.selected THEN ai_bot_pages.selected_by ELSE EXCLUDED.selected_by END,
            updated_at = now(), updated_by = EXCLUDED.updated_by`, { pageId, actor: scope.actor });
    return true;
}

/** "Xoá page" = BỎ CHỌN: AI ngừng xét, page ẩn khỏi danh sách. Kiến thức, nhật ký, token giữ nguyên — chọn lại là có lại. */
export async function unselectPage(q: QueryFn, scope: Scope, pageId: string): Promise<boolean> {
    const rows = await q(`UPDATE ai_bot_pages SET selected = false, mode = 'off', updated_at = now(), updated_by = @actor
        WHERE page_id = @pageId AND selected RETURNING page_id`, { pageId, actor: scope.actor });
    return rows.length > 0;
}

/** Page CHƯA chọn để thêm (tìm không dấu theo tên / mã page). Page có tin gần nhất đứng trước. */
export async function candidatePages(q: QueryFn, scope: Scope, search: string | null, limit = 50) {
    const rows = await q(`SELECT p.page_id, p.name, p.market, p.platform, p.last_error_code,
            (SELECT max(c.updated_at) FROM pancake_conversations c WHERE c.page_id = p.page_id) AS last_message_at,
            EXISTS (SELECT 1 FROM ai_kb_entries e WHERE e.scope = 'page' AND e.page_id = p.page_id AND e.deleted_at IS NULL) AS has_kb
        FROM pancake_pages p LEFT JOIN ai_bot_pages a ON a.page_id = p.page_id
        WHERE NOT COALESCE(a.selected, false) AND ${marketCond("p.market")}
          AND (@search::text IS NULL OR unaccent(p.name) ILIKE unaccent(@search) OR p.page_id LIKE @search)
        ORDER BY last_message_at DESC NULLS LAST, p.name LIMIT @limit`,
    { full: scope.full, codes: scope.codes, search: search ? `%${search}%` : null, limit: Math.min(200, Math.max(1, limit)) });
    return rows.map((r) => ({ page_id: String(r.page_id), name: String(r.name || r.page_id), market: r.market || null, platform: r.platform || null,
        last_error_code: r.last_error_code || null, last_message_at: iso(r.last_message_at), has_kb: r.has_kb === true }));
}

export type PageSummary = {
    /** Mục RIÊNG của page đang bật, theo loại (product / service / policy / guide / faq / …). */
    kb_by_kind: Record<string, number>;
    kb_total: number;
    qr_active: number; qr_disabled: number; qr_kw_done: number; qr_last_upload_at: string | null; qr_last_file: string | null; qr_last_by: string | null;
    chat_kb: number;
    /** Lượt AI 7 ngày gần nhất theo quyết định. */
    runs7: { received: number; answered: number; shadow: number; escalated: number; skipped: number; error: number };
    last_run_at: string | null;
};

/** Số liệu tóm tắt cho danh sách page đã chọn (một lượt 3 câu SQL cho mọi page). */
export async function pageSummaries(q: QueryFn, pageIds: string[]): Promise<Map<string, PageSummary>> {
    const out = new Map<string, PageSummary>();
    if (!pageIds.length) return out;
    const [kb, qr, runs] = await Promise.all([
        q(`SELECT page_id, kind, count(*)::int AS n,
                count(*) FILTER (WHERE COALESCE(source_ref, '') LIKE 'pancake_chat:%')::int AS chat
            FROM ai_kb_entries WHERE scope = 'page' AND page_id = ANY(@ids) AND deleted_at IS NULL AND enabled
            GROUP BY page_id, kind`, { ids: pageIds }),
        q(`SELECT page_id,
                count(*) FILTER (WHERE enabled)::int AS active,
                count(*) FILTER (WHERE NOT enabled)::int AS disabled,
                count(*) FILTER (WHERE enabled AND metadata ? 'kw_hash')::int AS kw_done,
                max(synced_at) AS last_upload_at,
                (array_agg(metadata->>'file' ORDER BY synced_at DESC NULLS LAST))[1] AS last_file,
                (array_agg(metadata->>'uploaded_by' ORDER BY synced_at DESC NULLS LAST))[1] AS last_by
            FROM ai_kb_entries WHERE source_ref LIKE 'pancake_qr:%' AND page_id = ANY(@ids) AND deleted_at IS NULL
            GROUP BY page_id`, { ids: pageIds }),
        q(`SELECT page_id, count(*)::int AS received,
                count(*) FILTER (WHERE decision = 'answered')::int AS answered,
                count(*) FILTER (WHERE decision = 'shadow')::int AS shadow,
                count(*) FILTER (WHERE decision = 'escalated')::int AS escalated,
                count(*) FILTER (WHERE decision = 'skipped')::int AS skipped,
                count(*) FILTER (WHERE decision = 'error')::int AS error,
                max(created_at) AS last_run_at
            FROM ai_bot_runs WHERE page_id = ANY(@ids) AND created_at > now() - interval '7 days'
            GROUP BY page_id`, { ids: pageIds }),
    ]);
    for (const id of pageIds) {
        out.set(id, {
            kb_by_kind: {}, kb_total: 0, qr_active: 0, qr_disabled: 0, qr_kw_done: 0, qr_last_upload_at: null, qr_last_file: null, qr_last_by: null,
            chat_kb: 0, runs7: { received: 0, answered: 0, shadow: 0, escalated: 0, skipped: 0, error: 0 }, last_run_at: null,
        });
    }
    for (const r of kb) {
        const s = out.get(r.page_id);
        if (!s) continue;
        s.kb_by_kind[r.kind] = (s.kb_by_kind[r.kind] || 0) + r.n;
        s.kb_total += r.n;
        s.chat_kb += r.chat;
    }
    for (const r of qr) {
        const s = out.get(r.page_id);
        if (!s) continue;
        Object.assign(s, { qr_active: r.active, qr_disabled: r.disabled, qr_kw_done: r.kw_done, qr_last_upload_at: iso(r.last_upload_at),
            qr_last_file: r.last_file || null, qr_last_by: r.last_by || null });
    }
    for (const r of runs) {
        const s = out.get(r.page_id);
        if (!s) continue;
        s.runs7 = { received: r.received, answered: r.answered, shadow: r.shadow, escalated: r.escalated, skipped: r.skipped, error: r.error };
        s.last_run_at = iso(r.last_run_at);
    }
    return out;
}

// ─── Cài đặt RIÊNG từng page (29/11/2026, migration 0011 — page-settings.ts) ───────────────────

export async function getPageSettings(q: QueryFn, pageId: string): Promise<Record<string, unknown>> {
    const [r] = await q(`SELECT settings FROM ai_bot_pages WHERE page_id = @pageId`, { pageId });
    return r?.settings && typeof r.settings === "object" ? r.settings : {};
}

/**
 * Lưu phần riêng của page (đã kiểm ở normalizePageSettings — thay CẢ phần riêng: khoá bỏ đi = về theo cài đặt chung). Riêng khoá của mục
 * Chatbot Sỹ Anh (TAKEOVER_PAGE_KEYS): form này không có hai ô đó → không gửi lên thì GIỮ, không xoá.
 */
export async function savePageSettings(q: QueryFn, scope: Scope, pageId: string, value: Record<string, unknown>): Promise<boolean> {
    const keep = TAKEOVER_PAGE_KEYS.filter((k) => !(k in value));
    const rows = await q(`UPDATE ai_bot_pages SET updated_at = now(), updated_by = @actor, settings = @settings::jsonb
            || COALESCE((SELECT jsonb_object_agg(e.key, e.value) FROM jsonb_each(COALESCE(settings, '{}'::jsonb)) e WHERE e.key = ANY(@keep::text[])), '{}'::jsonb)
        WHERE page_id = @pageId AND selected RETURNING page_id`, { pageId, settings: JSON.stringify(value), keep, actor: scope.actor });
    return rows.length > 0;
}

// ─── Ảnh của page ──────────────────────────────────────────────────

export const IMAGE_MIMES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
export const IMAGE_MAX_BYTES = 3 * 1024 * 1024;

/** Loại ảnh theo BYTE ĐẦU file (không tin đuôi / Content-Type trình duyệt gửi). Không phải ảnh nhận → null. */
export function sniffImageMime(b: Uint8Array): (typeof IMAGE_MIMES)[number] | null {
    if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
    if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
    if (b.length >= 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return "image/gif";
    if (b.length >= 12 && String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP") return "image/webp";
    return null;
}

export async function listImages(q: QueryFn, pageId: string) {
    const rows = await q(`SELECT i.id, i.page_id, i.entry_id, i.kind, i.title, i.mime, i.size, i.enabled, i.created_at, i.created_by,
            e.title AS entry_title, e.kind AS entry_kind, e.scope AS entry_scope
        FROM ai_kb_images i LEFT JOIN ai_kb_entries e ON e.id = i.entry_id AND e.deleted_at IS NULL
        WHERE i.page_id = @pageId AND i.deleted_at IS NULL ORDER BY i.kind, i.id DESC`, { pageId });
    return rows.map((r) => ({
        id: Number(r.id), page_id: r.page_id, entry_id: r.entry_id === null ? null : Number(r.entry_id), kind: r.kind, title: r.title || "",
        mime: r.mime, size: Number(r.size), enabled: r.enabled, created_at: iso(r.created_at), created_by: r.created_by || null,
        entry_title: r.entry_title || null, entry_kind: r.entry_kind || null, entry_scope: r.entry_scope || null,
    }));
}

/** Thêm ảnh. Trả id, hoặc "duplicate" khi page đã có đúng ảnh này (so sha256). */
export async function createImage(q: QueryFn, scope: Scope, v: {
    pageId: string; kind: "product" | "feedback"; title: string; entryId: number | null; mime: string; bytes: Buffer; sha256: string;
}): Promise<number | "duplicate"> {
    const rows = await q(`INSERT INTO ai_kb_images (page_id, entry_id, kind, title, mime, bytes, size, sha256, created_by, updated_by)
        VALUES (@pageId, @entryId, @kind, @title, @mime, @bytes, @size, @sha256, @actor, @actor)
        ON CONFLICT (page_id, sha256) WHERE deleted_at IS NULL DO NOTHING RETURNING id`,
    { pageId: v.pageId, entryId: v.entryId, kind: v.kind, title: v.title.slice(0, 200), mime: v.mime, bytes: v.bytes, size: v.bytes.length,
        sha256: v.sha256, actor: scope.actor });
    return rows.length ? Number(rows[0].id) : "duplicate";
}

export async function updateImage(q: QueryFn, scope: Scope, id: number, v: { kind?: string; title?: string; entryId?: number | null; enabled?: boolean }) {
    const rows = await q(`UPDATE ai_kb_images SET
            kind = COALESCE(@kind, kind), title = COALESCE(@title, title),
            entry_id = CASE WHEN @setEntry THEN @entryId::bigint ELSE entry_id END,
            enabled = COALESCE(@enabled, enabled), updated_at = now(), updated_by = @actor
        WHERE id = @id AND deleted_at IS NULL RETURNING id`, {
        id, kind: v.kind ?? null, title: v.title === undefined ? null : v.title.slice(0, 200), setEntry: v.entryId !== undefined,
        entryId: v.entryId ?? null, enabled: v.enabled ?? null, actor: scope.actor,
    });
    return rows.length > 0;
}

/** Xoá mềm (deleted_at) — file vẫn trong kho, không gửi nữa. */
export async function deleteImage(q: QueryFn, scope: Scope, id: number) {
    const rows = await q(`UPDATE ai_kb_images SET deleted_at = now(), updated_at = now(), updated_by = @actor
        WHERE id = @id AND deleted_at IS NULL RETURNING id`, { id, actor: scope.actor });
    return rows.length > 0;
}

export async function imagePageId(q: QueryFn, id: number): Promise<string | null> {
    const [r] = await q(`SELECT page_id FROM ai_kb_images WHERE id = @id AND deleted_at IS NULL`, { id });
    return r?.page_id ? String(r.page_id) : null;
}

export async function imageBytes(q: QueryFn, id: number): Promise<{ mime: string; bytes: Buffer; pageId: string | null; productKey: string | null } | null> {
    const [r] = await q(`SELECT page_id, product_key, mime, bytes FROM ai_kb_images WHERE id = @id AND deleted_at IS NULL`, { id });
    return r ? { mime: r.mime, bytes: Buffer.from(r.bytes), pageId: r.page_id ?? null, productKey: r.product_key ?? null } : null;
}

// ─── Bộ câu hỏi mẫu ────────────────────────────────────────────────

export async function listTestCases(q: QueryFn, pageId: string) {
    const rows = await q(`SELECT id, question, note, last_result, last_run_at, created_at, created_by FROM ai_test_cases
        WHERE page_id = @pageId AND deleted_at IS NULL ORDER BY id`, { pageId });
    return rows.map((r) => ({ id: Number(r.id), question: r.question, note: r.note || null, last_result: r.last_result || null,
        last_run_at: iso(r.last_run_at), created_at: iso(r.created_at), created_by: r.created_by || null }));
}

export async function addTestCase(q: QueryFn, scope: Scope, pageId: string, question: string, note: string | null): Promise<number> {
    const [r] = await q(`INSERT INTO ai_test_cases (page_id, question, note, created_by) VALUES (@pageId, @question, @note, @actor) RETURNING id`,
        { pageId, question: question.slice(0, 1000), note: note ? note.slice(0, 500) : null, actor: scope.actor });
    return Number(r.id);
}

export async function deleteTestCase(q: QueryFn, pageId: string, id: number): Promise<boolean> {
    const rows = await q(`UPDATE ai_test_cases SET deleted_at = now() WHERE id = @id AND page_id = @pageId AND deleted_at IS NULL RETURNING id`, { id, pageId });
    return rows.length > 0;
}

export async function saveTestResult(q: QueryFn, id: number, result: unknown) {
    await q(`UPDATE ai_test_cases SET last_result = @result::jsonb, last_run_at = now() WHERE id = @id`, { id, result: JSON.stringify(result) });
}

// ─── Sao chép từ page khác (page die → page mới làm lại trong 1 lần bấm) ───────────────────────

/** Đổi page trong khoá đồng bộ của mục trả lời nhanh / tự học (`pancake_qr:<page>:…`, `pancake_chat:<page>:…`); khoá khác → bỏ. */
const COPY_REF_SQL = `CASE
    WHEN e.source_ref LIKE 'pancake_qr:' || @from || ':%' THEN 'pancake_qr:' || @to || ':' || substr(e.source_ref, length('pancake_qr:' || @from || ':') + 1)
    WHEN e.source_ref LIKE 'pancake_chat:' || @from || ':%' THEN 'pancake_chat:' || @to || ':' || substr(e.source_ref, length('pancake_chat:' || @from || ':') + 1)
    ELSE NULL END`;

/**
 * Chép sang page `to` (đã chọn) từ page `from`: cài đặt riêng (trừ chế độ gửi thật / hội thoại thử), kiến thức RIÊNG (mục trùng loại + tiêu đề ở page đích thì bỏ —
 * bấm lại không nhân đôi), ảnh (trùng nội dung thì bỏ; ảnh gắn mục riêng của page cũ → gắn mục vừa chép), bộ câu hỏi mẫu.
 */
export async function copyPage(q: QueryFn, scope: Scope, from: string, to: string,
    what: { settings: boolean; kb: boolean; images: boolean; tests: boolean }) {
    const out = { settings: false, kb: 0, images: 0, tests: 0 };
    const p = { from, to, actor: scope.actor };
    if (what.settings) {
        // Không chép chế độ gửi thật + hội thoại thử: page mới phải tự chạy thử rồi mới gửi thật (review 29/11/2026).
        const rows = await q(`UPDATE ai_bot_pages t SET settings = f.settings - 'mode' - 'live_test_conversations', updated_at = now(), updated_by = @actor
            FROM ai_bot_pages f WHERE f.page_id = @from AND t.page_id = @to AND t.selected RETURNING t.page_id`, p);
        out.settings = rows.length > 0;
    }
    if (what.kb) {
        const rows = await q(`INSERT INTO ai_kb_entries (scope, page_id, kind, source, source_ref, is_official, title, content, keywords, metadata,
                enabled, disabled_reason, synced_at, valid_until, created_by, updated_by)
            SELECT 'page', @to, e.kind, e.source, ${COPY_REF_SQL}, e.is_official, e.title, e.content, e.keywords, e.metadata,
                e.enabled, e.disabled_reason, e.synced_at, e.valid_until, @actor, @actor
            FROM ai_kb_entries e
            WHERE e.scope = 'page' AND e.page_id = @from AND e.deleted_at IS NULL
              AND NOT EXISTS (SELECT 1 FROM ai_kb_entries t WHERE t.scope = 'page' AND t.page_id = @to AND t.deleted_at IS NULL
                              AND t.kind = e.kind AND t.title = e.title)
            ON CONFLICT (source_ref) WHERE source_ref IS NOT NULL DO NOTHING
            RETURNING id`, p);
        out.kb = rows.length;
        if (rows.length) {
            await q(`INSERT INTO ai_kb_revisions (entry_id, action, after, actor)
                SELECT unnest(@ids::bigint[]), 'create', jsonb_build_object('copied_from_page', @from::text), @actor`,
            { ids: rows.map((r) => Number(r.id)), from, actor: scope.actor });
        }
    }
    if (what.images) {
        // Ảnh gắn mục RIÊNG của page cũ → gắn mục tương ứng (cùng loại + tiêu đề) ở page đích; không có thì BỎ ảnh đó (không biến
        // thành ảnh chung — ảnh phản hồi chung được đưa kèm mọi câu trả lời).
        const rows = await q(`INSERT INTO ai_kb_images (page_id, entry_id, kind, title, mime, bytes, size, sha256, enabled, created_by, updated_by)
            SELECT @to, x.new_entry, x.kind, x.title, x.mime, x.bytes, x.size, x.sha256, x.enabled, @actor, @actor
            FROM (
                SELECT i.*, o.id AS old_entry,
                    CASE WHEN o.id IS NULL THEN NULL
                         WHEN o.scope <> 'page' THEN o.id
                         ELSE (SELECT t.id FROM ai_kb_entries t WHERE t.scope = 'page' AND t.page_id = @to AND t.deleted_at IS NULL
                               AND t.kind = o.kind AND t.title = o.title ORDER BY t.id LIMIT 1) END AS new_entry
                FROM ai_kb_images i LEFT JOIN ai_kb_entries o ON o.id = i.entry_id AND o.deleted_at IS NULL
                WHERE i.page_id = @from AND i.deleted_at IS NULL
            ) x
            WHERE NOT (x.old_entry IS NOT NULL AND x.new_entry IS NULL)
            ON CONFLICT (page_id, sha256) WHERE deleted_at IS NULL DO NOTHING RETURNING id`, p);
        out.images = rows.length;
    }
    if (what.tests) {
        const rows = await q(`INSERT INTO ai_test_cases (page_id, question, note, created_by)
            SELECT @to, f.question, f.note, @actor FROM ai_test_cases f
            WHERE f.page_id = @from AND f.deleted_at IS NULL
              AND NOT EXISTS (SELECT 1 FROM ai_test_cases t WHERE t.page_id = @to AND t.deleted_at IS NULL AND t.question = f.question)
            RETURNING id`, p);
        out.tests = rows.length;
    }
    return out;
}
