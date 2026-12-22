// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — kho của Điền đơn POS (bảng ai_pos_fills, migration 0025). pos-fill-run.ts chỉ thấy PosFillStore.
// ═══════════════════════════════════════════════════════════════════
import type { FillRow, PosFillStore } from "./pos-fill-run";

type QueryFn = <T = any>(sql: string, params?: Record<string, unknown>) => Promise<T[]>;

const toMs = (v: unknown): number | null => {
    if (v === null || v === undefined) return null;
    const t = v instanceof Date ? v.getTime() : Date.parse(String(v));
    return Number.isNaN(t) ? null : t;
};

export function mapFill(r: any): FillRow {
    return {
        market: r.market, orderId: String(r.pos_order_id), pageId: r.page_id, conversationId: r.conversation_id || null, customerName: r.customer_name || null,
        status: r.status, detail: r.detail || null, address: r.address || null, recipient: r.recipient || null, geo: r.geo || null, marketer: r.marketer || null,
        seenMessageId: r.seen_message_id || null, tries: Number(r.tries || 0), checkedAt: toMs(r.checked_at),
    };
}

export function createPosFillStore(q: QueryFn): PosFillStore & { recent(pageId: string, limit?: number): Promise<(FillRow & { updatedAt: number | null })[]> } {
    return {
        async get(market, orderId) {
            const [r] = await q("SELECT * FROM ai_pos_fills WHERE market = @market AND pos_order_id = @orderId", { market, orderId });
            return r ? mapFill(r) : null;
        },
        async save(x) {
            await q(`INSERT INTO ai_pos_fills (market, pos_order_id, page_id, conversation_id, customer_name, status, detail, address, recipient, geo, marketer,
                    seen_message_id, tries, checked_at)
                VALUES (@market, @orderId, @pageId, @conversationId, @customerName, @status, @detail, @address, @recipient, @geo, @marketer, @seen, @tries, @checkedAt)
                ON CONFLICT (market, pos_order_id) DO UPDATE SET page_id = EXCLUDED.page_id, conversation_id = EXCLUDED.conversation_id,
                    customer_name = EXCLUDED.customer_name, status = EXCLUDED.status, detail = EXCLUDED.detail, address = EXCLUDED.address,
                    recipient = EXCLUDED.recipient, geo = EXCLUDED.geo, marketer = EXCLUDED.marketer, seen_message_id = EXCLUDED.seen_message_id,
                    tries = EXCLUDED.tries, checked_at = EXCLUDED.checked_at, updated_at = now()`, {
                market: x.market, orderId: x.orderId, pageId: x.pageId, conversationId: x.conversationId, customerName: x.customerName, status: x.status,
                detail: x.detail, address: x.address, recipient: x.recipient, geo: x.geo, marketer: x.marketer, seen: x.seenMessageId, tries: x.tries,
                checkedAt: x.checkedAt === null ? null : new Date(x.checkedAt).toISOString(),
            });
        },
        async recent(pageId, limit = 30) {
            const rows = await q("SELECT * FROM ai_pos_fills WHERE page_id = @pageId ORDER BY updated_at DESC LIMIT @limit", { pageId, limit });
            return rows.map((r) => ({ ...mapFill(r), updatedAt: toMs(r.updated_at) }));
        },
    };
}
