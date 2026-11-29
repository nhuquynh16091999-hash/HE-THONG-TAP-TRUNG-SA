// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — kho đơn nháp AI lên đơn (bảng ai_order_drafts, migration 0012). Tách khỏi store-pg.ts (file > 500 dòng). Mỗi hội
// thoại tối đa MỘT đơn đang làm (collecting / confirming / creating); giữ chỗ tạo đơn POS đúng một lần (confirming → creating).
// ═══════════════════════════════════════════════════════════════════
import type { QueryFn } from "./store-pg";
import { ACTIVE_ORDER_STATUSES, SETTLED_ORDER_STATUSES, type OrderDraft, type OrderStatus } from "./order-rules";

const toMs = (v: unknown): number | null => {
    if (v === null || v === undefined) return null;
    const t = v instanceof Date ? v.getTime() : Date.parse(String(v));
    return Number.isFinite(t) ? t : null;
};

export function createOrderStore(q: QueryFn, now: () => number) {
    return {
        /** Đơn nháp đang làm của hội thoại (AI lên đơn — order-flow.ts). */
        async getOrderDraft(pageId: string, conversationId: string, maxAgeMs?: number): Promise<OrderDraft | null> {
            const [r] = await q(`SELECT * FROM ai_order_drafts WHERE page_id = @pageId AND conversation_id = @conversationId
                AND status = ANY(@active::text[]) ORDER BY id DESC LIMIT 1`, { pageId, conversationId, active: ACTIVE_ORDER_STATUSES });
            if (!r) return null;
            // Đơn nháp bỏ dở quá lâu (chưa tới bước tạo) → coi như không có; lượt lưu sau ghi đè (cùng khoá hội thoại).
            const at = toMs(r.updated_at);
            if (maxAgeMs && r.status !== "creating" && at !== null && now() - at > maxAgeMs) return null;
            const d = (r.draft || {}) as Partial<OrderDraft>;
            return {
                id: Number(r.id), pageId: r.page_id, conversationId: r.conversation_id, market: r.market || null, status: r.status as OrderStatus,
                items: d.items || [], wanted: typeof d.wanted === "string" ? d.wanted : null, name: d.name || null, phone: d.phone || null, address: d.address || {},
                issues: d.issues || [], issueRounds: Number(d.issueRounds || 0), language: d.language || null, geo: d.geo || null,
                confirm: d.confirm && typeof d.confirm.text === "string" && typeof d.confirm.hash === "string"
                    ? { messageId: d.confirm.messageId || null, text: d.confirm.text, live: d.confirm.live === true, hash: d.confirm.hash,
                        at: Number.isFinite(Number(d.confirm.at)) && d.confirm.at ? Number(d.confirm.at) : null } : null,
                postalSource: d.postalSource === "customer" || d.postalSource === "lookup" ? d.postalSource : null,
                asked: Array.isArray(d.asked) ? d.asked.map(String).slice(0, 40) : [],
                turns: Number(d.turns || 0),
                posOrderId: r.pos_order_id || null, error: r.error || null, updatedAt: at,
            };
        },

        /** Lưu đơn nháp. Chỉ ghi đè đơn còn collecting / confirming — đơn đang tạo / đã tạo không bị lượt khác đè. */
        async saveOrderDraft(d: OrderDraft): Promise<number> {
            const draft = JSON.stringify({ items: d.items, wanted: d.wanted, name: d.name, phone: d.phone, address: d.address, issues: d.issues,
                issueRounds: d.issueRounds, language: d.language, geo: d.geo, confirm: d.confirm, postalSource: d.postalSource, asked: d.asked,
                turns: d.turns });
            if (d.id) {
                const rows = await q(`UPDATE ai_order_drafts SET status = @status, draft = @draft::jsonb, market = @market, updated_at = now()
                    WHERE id = @id AND status IN ('collecting', 'confirming') RETURNING id`, { id: d.id, status: d.status, draft, market: d.market });
                return rows.length ? Number(rows[0].id) : d.id;
            }
            const [r] = await q(`INSERT INTO ai_order_drafts (page_id, conversation_id, market, status, draft)
                VALUES (@pageId, @conversationId, @market, @status, @draft::jsonb)
                ON CONFLICT (page_id, conversation_id) WHERE status IN ('collecting', 'confirming', 'creating')
                DO UPDATE SET draft = CASE WHEN ai_order_drafts.status = 'creating' THEN ai_order_drafts.draft ELSE EXCLUDED.draft END,
                    status = CASE WHEN ai_order_drafts.status = 'creating' THEN ai_order_drafts.status ELSE EXCLUDED.status END,
                    updated_at = CASE WHEN ai_order_drafts.status = 'creating' THEN ai_order_drafts.updated_at ELSE now() END
                RETURNING id`, { pageId: d.pageId, conversationId: d.conversationId, market: d.market, status: d.status, draft });
            return Number(r.id);
        },

        /**
         * Đơn của hội thoại đã KẾT THÚC gần đây theo kiểu "có đơn / có người rồi" (AI lên xong, không rõ, POS lỗi, Sale tiếp nhận) —
         * khách nhắn đặt tiếp thì Sale xem, AI không mở đơn mới (kẻo đơn thứ hai / trùng đơn Sale).
         */
        async lastSettledOrder(pageId: string, conversationId: string, sinceMs: number): Promise<{ status: OrderStatus; posOrderId: string | null; at: number } | null> {
            const [r] = await q(`SELECT status, pos_order_id, updated_at FROM ai_order_drafts WHERE page_id = @pageId AND conversation_id = @conversationId
                AND status = ANY(@settled::text[]) AND updated_at >= @since ORDER BY updated_at DESC LIMIT 1`,
            { pageId, conversationId, settled: SETTLED_ORDER_STATUSES, since: new Date(sinceMs).toISOString() });
            return r ? { status: r.status as OrderStatus, posOrderId: r.pos_order_id || null, at: toMs(r.updated_at) || 0 } : null;
        },

        /**
         * Đơn kẹt ở "creating" quá `ms` (tiến trình chết giữa lúc gọi POS) mà không lượt nào quay lại xử lý (khách không nhắn nữa, lượt
         * chạy lại bị bỏ vì ngoài giờ / tag Sale) → ghi "không rõ" và trả danh sách để worker báo người vận hành.
         */
        async recoverStuckOrders(ms: number): Promise<{ id: number; pageId: string; conversationId: string }[]> {
            const rows = await q(`UPDATE ai_order_drafts SET status = 'unknown', error = 'kẹt ở bước tạo đơn — tiến trình dừng giữa lúc gọi POS', updated_at = now()
                WHERE status = 'creating' AND updated_at < now() - make_interval(secs => @secs::int) RETURNING id, page_id, conversation_id`, { secs: Math.round(ms / 1000) });
            return rows.map((r) => ({ id: Number(r.id), pageId: String(r.page_id), conversationId: String(r.conversation_id) }));
        },

        async claimOrderCreate(id: number): Promise<boolean> {
            const rows = await q(`UPDATE ai_order_drafts SET status = 'creating', updated_at = now() WHERE id = @id AND status = 'confirming' RETURNING id`, { id });
            return rows.length > 0;
        },

        async finishOrder(id: number, status: OrderStatus, posOrderId: string | null, error: string | null) {
            await q(`UPDATE ai_order_drafts SET status = @status, pos_order_id = @posOrderId, error = @error, updated_at = now() WHERE id = @id`,
                { id, status, posOrderId, error: error ? error.slice(0, 500) : null });
        },
    };
}
