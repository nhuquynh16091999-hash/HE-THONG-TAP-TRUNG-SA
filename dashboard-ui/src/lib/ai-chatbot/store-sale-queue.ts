// ═══════════════════════════════════════════════════════════════════
// HÀNG CHỜ SALE (bảng sale_queue): mọi hội thoại AI chuyển người đều vào đây — một việc đang mở / hội thoại.
//   open    → chưa ai nhận (AI vẫn được trả lời câu sau nếu hết thời gian nghỉ)
//   claimed → sale bấm "Tôi xử lý": AI im hẳn ở hội thoại này
//   done    → xong, trả hội thoại lại cho AI
// ═══════════════════════════════════════════════════════════════════
import type { QueryFn } from "./store-pg";
import type { SaleQueueInput } from "./types";

const iso = (ms: number) => new Date(ms).toISOString();

export type SaleItem = {
    id: number; page_id: string; page_name: string; conversation_id: string; market: string | null; customer_name: string | null;
    status: "open" | "claimed" | "done"; reason: string; customer_text: string; draft: string | null; note: string | null; mode: string | null;
    hits: number; claimed_by: string | null; claimed_at: string | null; closed_by: string | null; closed_at: string | null;
    created_at: string; updated_at: string;
};
type QueueScope = { full: boolean; codes: string[] };

export function createSaleQueueStore(q: QueryFn, now: () => number) {
    return {
        /** Khách nhắn tiếp ở hội thoại đang chờ → gộp vào việc cũ (cập nhật câu hỏi, đếm thêm), không đẻ việc trùng. */
        async openSaleQueue(i: SaleQueueInput): Promise<number> {
            const [r] = await q(`INSERT INTO sale_queue (page_id, conversation_id, market, customer_name, reason, customer_text, draft, note, mode)
                VALUES (@pageId, @conversationId, @market, @customerName, @reason, @customerText, @draft, @note, @mode)
                ON CONFLICT (page_id, conversation_id) WHERE status IN ('open', 'claimed') DO UPDATE SET
                    customer_name = COALESCE(EXCLUDED.customer_name, sale_queue.customer_name), reason = EXCLUDED.reason,
                    customer_text = EXCLUDED.customer_text, draft = EXCLUDED.draft, note = COALESCE(EXCLUDED.note, sale_queue.note),
                    mode = EXCLUDED.mode, hits = sale_queue.hits + 1, updated_at = now()
                RETURNING id`, {
                pageId: i.pageId, conversationId: i.conversationId, market: i.market, customerName: i.customerName, reason: i.reason.slice(0, 200),
                customerText: i.customerText.slice(0, 4000), draft: i.draft?.slice(0, 4000) ?? null, note: i.note?.slice(0, 4000) ?? null, mode: i.mode,
            });
            return Number(r.id);
        },
    };
}

/** Việc cho trang Hàng chờ sale. Việc chưa nhận đứng trước, chờ lâu nhất lên đầu. */
export async function listSaleQueue(q: QueryFn, scope: QueueScope, o: { status: "active" | "done"; pageId?: string | null; limit?: number }): Promise<SaleItem[]> {
    const order = o.status === "active" ? "(s.status = 'claimed'), s.created_at" : "s.closed_at DESC";
    return q<SaleItem>(`SELECT s.*, COALESCE(NULLIF(p.name, ''), s.page_id) AS page_name FROM sale_queue s
        LEFT JOIN pancake_pages p ON p.page_id = s.page_id
        WHERE s.status = ANY(@statuses::text[]) AND (@full OR COALESCE(s.market, p.market) = ANY(@codes::text[]))
          AND (@pageId::text IS NULL OR s.page_id = @pageId)
        ORDER BY ${order} LIMIT @limit`, {
        statuses: o.status === "active" ? ["open", "claimed"] : ["done"], full: scope.full, codes: scope.codes, pageId: o.pageId || null,
        limit: Math.min(200, Math.max(1, o.limit ?? 100)),
    });
}

export async function countSaleQueue(q: QueryFn, scope: QueueScope): Promise<{ open: number; claimed: number; oldest_open_at: string | null }> {
    const [r] = await q(`SELECT count(*) FILTER (WHERE s.status = 'open') AS open, count(*) FILTER (WHERE s.status = 'claimed') AS claimed,
            min(s.created_at) FILTER (WHERE s.status = 'open') AS oldest_open_at
        FROM sale_queue s LEFT JOIN pancake_pages p ON p.page_id = s.page_id
        WHERE s.status IN ('open', 'claimed') AND (@full OR COALESCE(s.market, p.market) = ANY(@codes::text[]))`, { full: scope.full, codes: scope.codes });
    return { open: Number(r?.open || 0), claimed: Number(r?.claimed || 0), oldest_open_at: r?.oldest_open_at ?? null };
}

/** Việc này có thuộc nước người bấm không (chặn đoán id). */
export async function saleItemInScope(q: QueryFn, scope: QueueScope, id: number): Promise<boolean> {
    const r = await q(`SELECT s.id FROM sale_queue s LEFT JOIN pancake_pages p ON p.page_id = s.page_id
        WHERE s.id = @id AND (@full OR COALESCE(s.market, p.market) = ANY(@codes::text[]))`, { id, full: scope.full, codes: scope.codes });
    return r.length > 0;
}

/** "Tôi xử lý": chỉ nhận được việc CHƯA ai nhận (hai sale bấm cùng lúc — người sau nhận null). */
export async function claimSaleItem(q: QueryFn, id: number, actor: string): Promise<SaleItem | null> {
    const [r] = await q<SaleItem>(`UPDATE sale_queue SET status = 'claimed', claimed_by = @actor, claimed_at = now(), updated_at = now()
        WHERE id = @id AND status = 'open' RETURNING *`, { id, actor });
    return r || null;
}

/** "Xong": đóng việc + bỏ tạm dừng → AI trả lời lại từ tin khách kế tiếp. */
export async function closeSaleItem(q: QueryFn, id: number, actor: string): Promise<SaleItem | null> {
    const [r] = await q<SaleItem>(`UPDATE sale_queue SET status = 'done', closed_by = @actor, closed_at = now(), updated_at = now()
        WHERE id = @id AND status IN ('open', 'claimed') RETURNING *`, { id, actor });
    if (!r) return null;
    await q(`UPDATE ai_bot_conversation_state SET paused_until = NULL, paused_reason = NULL, updated_at = now()
        WHERE page_id = @pageId AND conversation_id = @conversationId AND paused_reason = 'escalated'`,
    { pageId: r.page_id, conversationId: r.conversation_id });
    return r;
}

/** Trả việc về hàng chờ (nhận nhầm). */
export async function releaseSaleItem(q: QueryFn, id: number): Promise<boolean> {
    const r = await q(`UPDATE sale_queue SET status = 'open', claimed_by = NULL, claimed_at = NULL, updated_at = now()
        WHERE id = @id AND status = 'claimed' RETURNING id`, { id });
    return r.length > 0;
}

/** Việc chưa ai nhận của một page — worker soát xem sale đã nhắn thẳng trong Pancake chưa. */
export async function openItemsOfPage(q: QueryFn, pageId: string): Promise<{ id: number; conversation_id: string; created_at: string; updated_at: string }[]> {
    return q(`SELECT id, conversation_id, created_at, updated_at FROM sale_queue WHERE page_id = @pageId AND status = 'open' ORDER BY created_at LIMIT 200`, { pageId });
}

/** Sale đã trả lời khách thẳng trong Pancake (không bấm gì ở đây) → đóng việc. Không đụng thời gian nghỉ của AI (sale_quiet_minutes lo). */
export async function autoCloseSaleItem(q: QueryFn, id: number): Promise<boolean> {
    const r = await q(`UPDATE sale_queue SET status = 'done', closed_by = 'sale trả lời trong Pancake', closed_at = now(), updated_at = now()
        WHERE id = @id AND status = 'open' RETURNING id`, { id });
    return r.length > 0;
}

/** Nhận việc rồi quên bấm "Xong" → quá hạn thì đóng, trả hội thoại cho AI (kẻo khách cũ quay lại không ai trả lời). */
export async function closeStaleClaims(q: QueryFn, nowMs: number, hours: number): Promise<number> {
    const r = await q(`UPDATE sale_queue SET status = 'done', closed_by = 'tự đóng (quá hạn)', closed_at = now(), updated_at = now()
        WHERE status = 'claimed' AND updated_at < @before RETURNING id`, { before: iso(nowMs - hours * 3600_000) });
    return r.length;
}
