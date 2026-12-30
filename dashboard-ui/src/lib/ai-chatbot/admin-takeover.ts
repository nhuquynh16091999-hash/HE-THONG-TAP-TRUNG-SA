// ═══════════════════════════════════════════════════════════════════
// Chatbot Sỹ Anh — truy vấn cho nhóm mục "Chatbot Sỹ Anh" (22/12/2026): lưu công tắc từng page, số hôm nay, sản phẩm nào AI dùng được.
// Hàm `query` TIÊM VÀO (không import "@/…") để test tích hợp gọi thẳng được. Mọi tham số qua @tên.
// ═══════════════════════════════════════════════════════════════════
import type { QueryFn } from "./store-pg";
import type { Scope } from "./admin-store";
import { normalizePageSettings } from "./page-settings";

const marketCond = (col: string) => `(@full OR ${col} = ANY(@codes::text[]))`;
const DAY_START = `((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')`;

/** Ba nấc của một page trên màn Page: tắt · nghe thử (soạn, không gửi) · gửi thật. */
export type PageLevel = "off" | "shadow" | "live";
export const PAGE_LEVELS: PageLevel[] = ["off", "shadow", "live"];

export type TakeoverPatch = {
    level?: PageLevel;
    takeover?: { opening?: boolean; followup?: boolean; comments?: boolean; product_key?: string };
    house_rules?: string;
    /** Ô khoá DeepSeek page này dùng (30/12/2026): 1 hay 2 — tách số dư / hạn mức. */
    deepseek_key_slot?: 1 | 2;
};

/** Kiểm phần gửi lên. Khoá không có = không đổi (khác `save_settings`: thay cả phần riêng). */
export function parseTakeoverPatch(raw: unknown): { value: TakeoverPatch; errors: string[] } {
    const o = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
    const errors: string[] = [];
    const v: TakeoverPatch = {};
    if (o.level !== undefined) {
        if (PAGE_LEVELS.includes(o.level as PageLevel)) v.level = o.level as PageLevel; else errors.push("Chế độ phải là tắt, nghe thử hoặc gửi thật");
    }
    const n = normalizePageSettings({ takeover: o.takeover, house_rules: o.house_rules, deepseek_key_slot: o.deepseek_key_slot });
    errors.push(...n.errors);
    if (o.takeover && typeof o.takeover === "object") {
        const t = { ...n.value.takeover };
        // Chuỗi rỗng = bỏ chọn sản phẩm (normalize bỏ khoá rỗng nên phải giữ ở đây).
        if ((o.takeover as Record<string, unknown>).product_key === "") t.product_key = "";
        if (Object.keys(t).length) v.takeover = t;
    }
    if (typeof o.house_rules === "string") v.house_rules = n.value.house_rules || "";
    if (n.value.deepseek_key_slot) v.deepseek_key_slot = n.value.deepseek_key_slot;
    if (!errors.length && !Object.keys(v).length) errors.push("Không có gì để lưu");
    return { value: v, errors };
}

/** Lưu cho một hoặc nhiều page ĐÃ CHỌN; chỉ đụng khoá được gửi, cài đặt khác của page giữ nguyên. Trả các page đã lưu. */
export async function savePageTakeover(q: QueryFn, scope: Scope, pageIds: string[], p: TakeoverPatch): Promise<string[]> {
    const set: Record<string, unknown> = {};
    // Tắt page không xoá chế độ đang chọn: bật lại là về đúng nấc người dùng bấm (level luôn gửi kèm nấc mới).
    if (p.level === "shadow" || p.level === "live") set.mode = p.level;
    if (p.house_rules) set.house_rules = p.house_rules;
    if (p.deepseek_key_slot) set.deepseek_key_slot = p.deepseek_key_slot;
    const drop = p.house_rules === "" ? ["house_rules"] : [];
    // Bật page từ màn Chatbot Sỹ Anh = page chạy lối Sỹ Anh (chỉ đọc kiến thức riêng của page + luật chat chung), kể cả khi chưa bật
    // việc nào trong chào / nhắc / bình luận. Tắt page không gỡ dấu này.
    const takeover = { ...(p.takeover || {}), ...(p.level === "shadow" || p.level === "live" ? { lane: true } : {}) };
    const rows = await q<{ page_id: string }>(`UPDATE ai_bot_pages SET
            mode = COALESCE(@pageMode, mode),
            settings = ((COALESCE(settings, '{}'::jsonb) - @drop::text[]) || @set::jsonb)
                || CASE WHEN @takeover::jsonb = '{}'::jsonb THEN '{}'::jsonb
                        ELSE jsonb_build_object('takeover', COALESCE(settings->'takeover', '{}'::jsonb) || @takeover::jsonb) END,
            updated_at = now(), updated_by = @actor
        WHERE page_id = ANY(@pageIds::text[]) AND selected RETURNING page_id`, {
        pageIds, drop, set: JSON.stringify(set), takeover: JSON.stringify(takeover), actor: scope.actor,
        pageMode: p.level === undefined ? null : p.level === "off" ? "off" : "on",
    });
    return rows.map((r) => String(r.page_id));
}

/** Sản phẩm AI ĐANG dùng được: hồ sơ duyệt đã ghép vào kiến thức POS (kb-sync). Khoá sản phẩm → các nước có. */
export async function readyProducts(q: QueryFn): Promise<Map<string, string[]>> {
    const rows = await q<{ key: string; markets: string[] }>(`SELECT metadata->>'product_key' AS key, array_agg(DISTINCT market) AS markets
        FROM ai_kb_entries WHERE kind = 'product' AND enabled AND deleted_at IS NULL AND metadata->>'has_profile' = 'true' AND market IS NOT NULL
        GROUP BY 1`);
    return new Map(rows.map((r) => [String(r.key), r.markets]));
}

export type TodayStats = {
    openings: number; replies: number; followups: number; comments: number; to_sale: number; orders: number; cost_usd: number;
    /** Đã gửi thật (không tính Nghe thử). */
    sent: number; errors: number;
};

/** Số hôm nay (giờ Việt Nam) cho các ô đầu trang Tổng quan. Đếm cả Nghe thử — `sent` là phần đã gửi khách. */
/** Lượt chào khách mới: gửi thật ghi lý do "opening"; nghe thử ghi "shadow_mode" nên nhận ra bằng bước "opening" trong dấu vết. */
const OPENING = `(reason = 'opening' OR (decision = 'shadow' AND trace @> '[{"step":"opening","ok":true}]'::jsonb))`;

export async function todayStats(q: QueryFn, scope: Pick<Scope, "full" | "codes">): Promise<TodayStats> {
    const p = { full: scope.full, codes: scope.codes };
    const [[r], [c], [o]] = await Promise.all([
        q(`SELECT count(*) FILTER (WHERE decision IN ('answered', 'shadow') AND ${OPENING})::int AS openings,
                count(*) FILTER (WHERE decision IN ('answered', 'shadow') AND NOT ${OPENING} AND COALESCE(reason, '') <> 'followup')::int AS replies,
                count(*) FILTER (WHERE decision IN ('answered', 'shadow') AND reason = 'followup')::int AS followups,
                count(*) FILTER (WHERE decision = 'escalated')::int AS to_sale,
                count(*) FILTER (WHERE decision = 'answered')::int AS sent,
                count(*) FILTER (WHERE decision = 'error')::int AS errors,
                COALESCE(sum(cost_usd), 0) AS cost_usd
            FROM ai_bot_runs r WHERE r.created_at >= ${DAY_START} AND ${marketCond("r.market")}`, p),
        q(`SELECT count(*)::int AS n FROM ai_bot_comments c LEFT JOIN pancake_pages pp ON pp.page_id = c.page_id
            WHERE c.created_at >= ${DAY_START} AND (c.private_status = 'sent' OR c.public_status = 'sent') AND ${marketCond("pp.market")}`, p),
        q(`SELECT count(*)::int AS n FROM ai_order_drafts d WHERE d.status = 'created' AND d.updated_at >= ${DAY_START} AND ${marketCond("d.market")}`, p),
    ]);
    return {
        openings: Number(r?.openings || 0), replies: Number(r?.replies || 0), followups: Number(r?.followups || 0), to_sale: Number(r?.to_sale || 0),
        sent: Number(r?.sent || 0), errors: Number(r?.errors || 0), cost_usd: Number(r?.cost_usd || 0), comments: Number(c?.n || 0), orders: Number(o?.n || 0),
    };
}

/**
 * Page còn thấy tin của Botcake / tin tự động Pancake trong 24 giờ qua (AI nhường nên khách không được AI trả lời) → nhắc người dùng tắt
 * kịch bản cũ bên đó. Trả page → số lượt AI phải nhường.
 */
export async function oldBotTurns(q: QueryFn, pageIds: string[]): Promise<Map<string, number>> {
    if (!pageIds.length) return new Map();
    const rows = await q<{ page_id: string; n: number }>(`SELECT page_id, count(*)::int AS n FROM ai_bot_runs
        WHERE page_id = ANY(@pageIds::text[]) AND created_at >= now() - interval '24 hours'
          AND (reason LIKE 'already_handled:botcake%' OR reason LIKE 'already_handled:pos_auto%' OR reason LIKE 'handled_during_processing:botcake%'
               OR reason LIKE 'handled_during_processing:pos_auto%') GROUP BY 1`, { pageIds });
    return new Map(rows.map((r) => [String(r.page_id), Number(r.n)]));
}

export type PageScript = { count: number; uploaded_at: string | null; file: string | null };

/**
 * Kịch bản của từng page = file "Trả lời nhanh" xuất từ Pancake đã tải lên (kb-quick-replies-import.ts, khoá `pancake_qr:<page>:…`):
 * số câu đang dùng + lần tải gần nhất. Page chưa tải lần nào thì không có trong kết quả.
 */
export async function pageScripts(q: QueryFn, pageIds: string[]): Promise<Map<string, PageScript>> {
    if (!pageIds.length) return new Map();
    const rows = await q<{ page_id: string; n: number; at: string | Date | null; file: string | null }>(`SELECT page_id,
            count(*) FILTER (WHERE enabled)::int AS n, max(synced_at) AS at,
            (array_agg(metadata->>'file' ORDER BY synced_at DESC NULLS LAST))[1] AS file
        FROM ai_kb_entries WHERE source_ref LIKE 'pancake_qr:%' AND page_id = ANY(@pageIds::text[]) AND deleted_at IS NULL GROUP BY 1`, { pageIds });
    return new Map(rows.map((r) => [String(r.page_id), { count: Number(r.n), uploaded_at: r.at ? new Date(r.at).toISOString() : null, file: r.file || null }]));
}

export type PageScriptSet = { key: string; name: string; count: number; uploaded_at: string | null; file: string | null; camp_names: string[] };

/**
 * Từng kịch bản của page (29/12/2026 — một page nhiều kịch bản, mỗi kịch bản một sản phẩm): khoá "" = kịch bản chung (tải không ghi
 * tên sản phẩm). Kèm "tên gọi trong camp" đã gắn tay (bảng ai_page_scripts). Kịch bản đã gỡ (mọi câu tắt) không hiện.
 */
export async function pageScriptSets(q: QueryFn, pageIds: string[]): Promise<Map<string, PageScriptSet[]>> {
    const out = new Map<string, PageScriptSet[]>();
    if (!pageIds.length) return out;
    const rows = await q<{ page_id: string; key: string; name: string | null; n: number; at: string | Date | null; file: string | null; camp_names: string | null }>(
        `SELECT e.page_id, COALESCE(e.metadata->>'script_key', '') AS key, max(COALESCE(s.name, e.metadata->>'script_name')) AS name,
                count(*) FILTER (WHERE e.enabled)::int AS n, max(e.synced_at) AS at,
                (array_agg(e.metadata->>'file' ORDER BY e.synced_at DESC NULLS LAST))[1] AS file, max(s.camp_names) AS camp_names
           FROM ai_kb_entries e LEFT JOIN ai_page_scripts s ON s.page_id = e.page_id AND s.script_key = COALESCE(e.metadata->>'script_key', '')
          WHERE e.source_ref LIKE 'pancake_qr:%' AND e.page_id = ANY(@pageIds::text[]) AND e.deleted_at IS NULL
          GROUP BY 1, 2 HAVING count(*) FILTER (WHERE e.enabled) > 0 ORDER BY 1, min(e.id)`, { pageIds });
    for (const r of rows) {
        const list = out.get(String(r.page_id)) || [];
        list.push({ key: r.key, name: r.name || r.key, count: Number(r.n), uploaded_at: r.at ? new Date(r.at).toISOString() : null, file: r.file || null,
            camp_names: String(r.camp_names || "").split(/[,;\n]/).map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean) });
        out.set(String(r.page_id), list);
    }
    return out;
}

/** Lịch nhắc đang chờ của các page (màn Page + Tổng quan). */
export async function waitingFollowups(q: QueryFn, pageIds: string[]): Promise<Map<string, number>> {
    if (!pageIds.length) return new Map();
    const rows = await q<{ page_id: string; n: number }>(`SELECT page_id, count(*)::int AS n FROM ai_bot_followups
        WHERE status = 'waiting' AND page_id = ANY(@pageIds::text[]) GROUP BY 1`, { pageIds });
    return new Map(rows.map((r) => [String(r.page_id), Number(r.n)]));
}

export type PageToday = {
    /** Lượt bot đã soạn / trả lời hôm nay (chào, trả lời, nhắc) — tính cả Nghe thử; `sent` là phần khách thật sự nhận. */
    handled: number; sent: number;
    /** Hội thoại bot chuyển cho sale mà sale CHƯA trả lời (hàng chờ đang mở). */
    waiting_sale: number;
    /** Đơn bot đã lên POS hôm nay. */
    orders: number; comments: number;
    /** Tiền AI và số lượt lỗi hôm nay của page. */
    cost_usd: number; errors: number;
};
const NO_TODAY: PageToday = { handled: 0, sent: 0, waiting_sale: 0, orders: 0, comments: 0, cost_usd: 0, errors: 0 };

/** Số của TỪNG page cho các box ở Tổng quan (29/12/2026): tin đã xử lý, đang chờ sale, đơn đã lên, bình luận. Hôm nay = giờ Việt Nam. */
export async function pageToday(q: QueryFn, pageIds: string[]): Promise<Map<string, PageToday>> {
    const out = new Map<string, PageToday>(pageIds.map((id) => [id, { ...NO_TODAY }]));
    if (!pageIds.length) return out;
    const p = { pageIds };
    const num = (v: unknown) => Number(v || 0);
    const [runs, waiting, orders, comments] = await Promise.all([
        q(`SELECT page_id, count(*) FILTER (WHERE decision IN ('answered', 'shadow'))::int AS handled, count(*) FILTER (WHERE decision = 'answered')::int AS sent,
                count(*) FILTER (WHERE decision = 'error')::int AS errors, COALESCE(sum(cost_usd), 0) AS cost_usd
            FROM ai_bot_runs WHERE page_id = ANY(@pageIds::text[]) AND created_at >= ${DAY_START} GROUP BY 1`, p),
        q(`SELECT page_id, count(*)::int AS n FROM sale_queue WHERE page_id = ANY(@pageIds::text[]) AND status IN ('open', 'claimed') GROUP BY 1`, p),
        q(`SELECT page_id, count(*)::int AS n FROM ai_order_drafts WHERE page_id = ANY(@pageIds::text[]) AND status = 'created' AND updated_at >= ${DAY_START} GROUP BY 1`, p),
        q(`SELECT page_id, count(*)::int AS n FROM ai_bot_comments WHERE page_id = ANY(@pageIds::text[]) AND created_at >= ${DAY_START}
              AND (private_status = 'sent' OR public_status = 'sent') GROUP BY 1`, p),
    ]);
    const at = (id: unknown) => out.get(String(id));
    for (const r of runs) { const x = at(r.page_id); if (x) { x.handled = num(r.handled); x.sent = num(r.sent); x.errors = num(r.errors); x.cost_usd = num(r.cost_usd); } }
    for (const r of waiting) { const x = at(r.page_id); if (x) x.waiting_sale = num(r.n); }
    for (const r of orders) { const x = at(r.page_id); if (x) x.orders = num(r.n); }
    for (const r of comments) { const x = at(r.page_id); if (x) x.comments = num(r.n); }
    return out;
}
