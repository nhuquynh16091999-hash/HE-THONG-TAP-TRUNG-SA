// ═══════════════════════════════════════════════════════════════════
// LỊCH NHẮC KHÁCH (bảng ai_bot_followups, migration 0018) — một dòng / hội thoại. Luật nhắc ở takeover.ts + followup.ts; đây chỉ là SQL.
// Kèm sổ bình luận đã trả lời (ai_bot_comments — comments.ts).
// ═══════════════════════════════════════════════════════════════════
import type { QueryFn } from "./store-pg";
import type { Followup } from "./types";
import type { CommentStore } from "./comments";

const iso = (ms: number) => new Date(ms).toISOString();
const ms = (v: unknown): number | null => (v === null || v === undefined ? null : new Date(v as string).getTime());

export function createFollowupStore(q: QueryFn) {
    return {
        async scheduleFollowup(f: { pageId: string; conversationId: string; turnMessageId: string; anchorAt: number; nextAt: number }) {
            await q(`INSERT INTO ai_bot_followups (page_id, conversation_id, turn_message_id, anchor_at, step, next_at)
                VALUES (@pageId, @conversationId, @turnMessageId, @anchorAt, 0, @nextAt)
                ON CONFLICT (page_id, conversation_id) DO UPDATE SET turn_message_id = EXCLUDED.turn_message_id, anchor_at = EXCLUDED.anchor_at,
                    step = 0, next_at = EXCLUDED.next_at, status = 'waiting', stop_reason = NULL, updated_at = now()`, {
                pageId: f.pageId, conversationId: f.conversationId, turnMessageId: f.turnMessageId, anchorAt: iso(f.anchorAt), nextAt: iso(f.nextAt),
            });
        },
        async rebaseFollowup(pageId: string, conversationId: string, turnMessageId: string, anchorAt: number) {
            await q(`UPDATE ai_bot_followups SET turn_message_id = @turnMessageId, anchor_at = @anchorAt, updated_at = now()
                WHERE page_id = @pageId AND conversation_id = @conversationId AND status = 'waiting'`,
            { pageId, conversationId, turnMessageId, anchorAt: iso(anchorAt) });
        },
        async stopFollowup(pageId: string, conversationId: string, reason: string) {
            await q(`UPDATE ai_bot_followups SET status = 'stopped', next_at = NULL, stop_reason = @reason, updated_at = now()
                WHERE page_id = @pageId AND conversation_id = @conversationId AND status = 'waiting'`, { pageId, conversationId, reason: reason.slice(0, 200) });
        },
        async getFollowup(pageId: string, conversationId: string): Promise<Followup | null> {
            const [r] = await q(`SELECT turn_message_id, anchor_at, step, next_at, status FROM ai_bot_followups
                WHERE page_id = @pageId AND conversation_id = @conversationId`, { pageId, conversationId });
            return r ? { pageId, conversationId, turnMessageId: r.turn_message_id, anchorAt: ms(r.anchor_at) ?? 0, step: Number(r.step), nextAt: ms(r.next_at), status: r.status } : null;
        },
        async moveFollowup(pageId: string, conversationId: string, turnMessageId: string, u: { step: number; nextAt: number | null; reason?: string | null }) {
            await q(`UPDATE ai_bot_followups SET step = @step, next_at = @nextAt, status = CASE WHEN @nextAt::timestamptz IS NULL THEN 'done' ELSE 'waiting' END,
                    stop_reason = @reason, updated_at = now()
                WHERE page_id = @pageId AND conversation_id = @conversationId AND turn_message_id = @turnMessageId AND status = 'waiting'`,
            { pageId, conversationId, turnMessageId, step: u.step, nextAt: u.nextAt ? iso(u.nextAt) : null, reason: u.reason?.slice(0, 200) ?? null });
        },
        async countFollowupsSince(pageId: string, conversationId: string, sinceMs: number): Promise<number> {
            const [r] = await q(`SELECT count(*)::int AS n FROM ai_bot_runs WHERE page_id = @pageId AND conversation_id = @conversationId
                AND decision = 'answered' AND reason = 'followup' AND created_at >= @since`, { pageId, conversationId, since: iso(sinceMs) });
            return Number(r?.n || 0);
        },
    };
}

/** Sổ bình luận đã trả lời (bảng ai_bot_comments, migration 0018) — luật ở comments.ts. */
export function createCommentStore(q: QueryFn): CommentStore {
    return {
        async commentsSeen(pageId, keys) {
            if (!keys.length) return new Set();
            const rows = await q(`SELECT post_id || '|' || from_id AS k FROM ai_bot_comments WHERE page_id = @pageId AND post_id || '|' || from_id = ANY(@keys::text[])`, { pageId, keys });
            return new Set(rows.map((r) => String(r.k)));
        },
        async reserveComment(c) {
            const rows = await q(`INSERT INTO ai_bot_comments (page_id, post_id, from_id, comment_id, conversation_id, customer_name, comment_text, private_text, public_text)
                VALUES (@pageId, @postId, @fromId, @commentId, @conversationId, @customerName, @text, @privateText, @publicText)
                ON CONFLICT (page_id, post_id, from_id) DO NOTHING RETURNING comment_id`, { ...c });
            return rows.length > 0;
        },
        async finishComment(c, r) {
            await q(`UPDATE ai_bot_comments SET private_status = @privateStatus, public_status = @publicStatus, error = @error, updated_at = now()
                WHERE page_id = @pageId AND post_id = @postId AND from_id = @fromId`,
            { pageId: c.pageId, postId: c.postId, fromId: c.fromId, privateStatus: r.privateStatus, publicStatus: r.publicStatus, error: r.error?.slice(0, 500) ?? null });
        },
    };
}

/** Lịch tới hạn của các page đang chạy — worker xếp vào hàng chờ chung (một job / hội thoại). */
export async function dueFollowups(q: QueryFn, pageIds: string[], limit = 30): Promise<{ page_id: string; conversation_id: string }[]> {
    if (!pageIds.length) return [];
    return q(`SELECT page_id, conversation_id FROM ai_bot_followups WHERE status = 'waiting' AND next_at <= now() AND page_id = ANY(@pageIds::text[])
        ORDER BY next_at LIMIT @limit`, { pageIds, limit });
}
