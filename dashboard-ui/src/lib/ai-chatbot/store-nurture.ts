// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — kho của Chăm khách (bảng ai_nurture, migration 0023 + 0024 — lúc Sale xoá ở ai_bot_conversation_state.nurture_dismissed_at; tin đã gửi ở ai_bot_outbox khoá "…#nurture<n>"). nurture-run.ts chỉ
// thấy NurtureStore; khoá hội thoại do nurture-pg.ts truyền vào (cùng khoá với job trả lời của router).
// ═══════════════════════════════════════════════════════════════════
import type { NurtureRow, NurtureStore } from "./nurture-run";
import type { Stage } from "./nurture";

type QueryFn = <T = any>(sql: string, params?: Record<string, unknown>) => Promise<T[]>;

const toMs = (v: unknown): number | null => {
    if (v === null || v === undefined) return null;
    const t = v instanceof Date ? v.getTime() : Date.parse(String(v));
    return Number.isNaN(t) ? null : t;
};
const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());

export function mapNurture(r: any): NurtureRow {
    return {
        pageId: r.page_id, conversationId: r.conversation_id, market: r.market || null, pageName: r.page_name || "", customerName: r.customer_name || null,
        anchorId: r.anchor_message_id || null, anchorAt: toMs(r.anchor_at), convUpdatedAt: toMs(r.conv_updated_at), lastCustomerAt: toMs(r.last_customer_at),
        fromAd: !!r.from_ad,
        customerTurns: r.customer_turns === null || r.customer_turns === undefined ? null : Number(r.customer_turns), score: r.score === null || r.score === undefined ? null : Number(r.score), stage: (r.stage || null) as Stage | null,
        reason: r.reason || null, missing: r.missing || null, language: r.language || null, product: r.product || null, scoredAt: toMs(r.scored_at),
        plan: Array.isArray(r.plan) ? r.plan : [], steps: Array.isArray(r.steps) ? r.steps : [],
        status: r.status, stopReason: r.stop_reason || null, manualStop: !!r.manual_stop,
    };
}

/** Nút xoá ở tab Chăm khách: xoá HẲN dòng, nhớ lúc xoá ở trạng thái hội thoại (vòng quét không chấm lại khi chưa có tin mới). Một transaction. */
export async function deleteNurture(q: QueryFn, pageId: string, conversationId: string): Promise<boolean> {
    const rows = await q<{ n: number }>(`WITH gone AS (
            DELETE FROM ai_nurture WHERE page_id = @pageId AND conversation_id = @conversationId RETURNING 1
        ), mark AS (
            INSERT INTO ai_bot_conversation_state (page_id, conversation_id, nurture_dismissed_at) VALUES (@pageId, @conversationId, now())
            ON CONFLICT (page_id, conversation_id) DO UPDATE SET nurture_dismissed_at = now()
            RETURNING 1
        )
        SELECT (SELECT count(*) FROM gone)::int AS n, (SELECT count(*) FROM mark)::int AS m`, { pageId, conversationId });
    return Number(rows[0]?.n || 0) > 0;
}

export function createNurtureStore(q: QueryFn, lock: NurtureStore["lock"]): NurtureStore {
    return {
        async activeRows(pageId) {
            const rows = await q(`SELECT * FROM ai_nurture WHERE page_id = @pageId AND status = 'active' AND NOT manual_stop
                ORDER BY updated_at DESC LIMIT 500`, { pageId });
            return rows.map(mapNurture);
        },
        async get(pageId, conversationId) {
            const [r] = await q(`SELECT * FROM ai_nurture WHERE page_id = @pageId AND conversation_id = @conversationId`, { pageId, conversationId });
            return r ? mapNurture(r) : null;
        },
        async save(row) {
            await q(`INSERT INTO ai_nurture (page_id, conversation_id, market, page_name, customer_name, anchor_message_id, anchor_at, conv_updated_at,
                    last_customer_at, from_ad, customer_turns, score, stage, reason, missing, language, product, scored_at, plan, steps, status, stop_reason, manual_stop)
                VALUES (@pageId, @conversationId, @market, @pageName, @customerName, @anchorId, @anchorAt, @convUpdatedAt, @lastCustomerAt, @fromAd, @customerTurns,
                    @score, @stage, @reason, @missing, @language, @product, @scoredAt, @plan::jsonb, @steps::jsonb, @status, @stopReason, @manualStop)
                ON CONFLICT (page_id, conversation_id) DO UPDATE SET market = EXCLUDED.market, page_name = EXCLUDED.page_name,
                    customer_name = EXCLUDED.customer_name, anchor_message_id = EXCLUDED.anchor_message_id, anchor_at = EXCLUDED.anchor_at,
                    conv_updated_at = EXCLUDED.conv_updated_at, last_customer_at = EXCLUDED.last_customer_at, from_ad = EXCLUDED.from_ad, customer_turns = EXCLUDED.customer_turns,
                    score = EXCLUDED.score, stage = EXCLUDED.stage, reason = EXCLUDED.reason, missing = EXCLUDED.missing, language = EXCLUDED.language,
                    product = EXCLUDED.product, scored_at = EXCLUDED.scored_at, plan = EXCLUDED.plan, steps = EXCLUDED.steps,
                    status = EXCLUDED.status, stop_reason = EXCLUDED.stop_reason,
                    -- "Dừng chăm" Sale bấm trong lúc vòng quét đang chạy không bị vòng quét ghi đè.
                    manual_stop = ai_nurture.manual_stop OR EXCLUDED.manual_stop, updated_at = now()`,
            {
                pageId: row.pageId, conversationId: row.conversationId, market: row.market, pageName: row.pageName, customerName: row.customerName,
                anchorId: row.anchorId, anchorAt: iso(row.anchorAt), convUpdatedAt: iso(row.convUpdatedAt), lastCustomerAt: iso(row.lastCustomerAt),
                fromAd: row.fromAd, customerTurns: row.customerTurns, score: row.score, stage: row.stage, reason: row.reason, missing: row.missing, language: row.language,
                product: row.product, scoredAt: iso(row.scoredAt), plan: JSON.stringify(row.plan), steps: JSON.stringify(row.steps.slice(-20)),
                status: row.status, stopReason: row.stopReason, manualStop: row.manualStop,
            });
        },
        async sentSince(pageId, conversationId, sinceMs) {
            const [r] = await q(`SELECT count(*)::int AS n FROM ai_bot_outbox WHERE page_id = @pageId AND conversation_id = @conversationId
                AND status = 'sent' AND turn_message_id LIKE '%#nurture%' AND updated_at >= @since`, { pageId, conversationId, since: iso(sinceMs) });
            return Number(r?.n || 0);
        },
        async ownNurture(pageId, conversationId) {
            const rows = await q(`SELECT pancake_message_id, text FROM ai_bot_outbox WHERE page_id = @pageId AND conversation_id = @conversationId
                AND status = 'sent' AND turn_message_id LIKE '%#nurture%'`, { pageId, conversationId });
            return {
                ids: new Set(rows.map((r) => String(r.pancake_message_id || "")).filter(Boolean)),
                texts: new Set(rows.map((r) => String(r.text || "").replace(/\s+/g, " ").trim()).filter(Boolean)),
            };
        },
        async dismissedAt(pageId, conversationId) {
            const [r] = await q(`SELECT nurture_dismissed_at FROM ai_bot_conversation_state WHERE page_id = @pageId AND conversation_id = @conversationId`,
                { pageId, conversationId });
            return toMs(r?.nurture_dismissed_at);
        },
        lock,
    };
}
