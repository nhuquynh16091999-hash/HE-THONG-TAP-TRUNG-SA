// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — khách hẹn mua sau (bảng ai_reservations, migration 0021; tab 🧠 AI Chatbot → Khách hẹn). Mỗi hội thoại MỘT dòng:
// lượt sau chỉ bổ sung ô còn trống / ô AI tóm được mới, ô trống không đè ô đã có. Xoá trên tab = xoá hẳn dòng.
// ═══════════════════════════════════════════════════════════════════
import type { QueryFn } from "./store-pg";
import type { ReservationInput } from "./types";

export function createReservationStore(q: QueryFn) {
    return {
        async saveReservation(r: ReservationInput, allowCreate: boolean): Promise<"created" | "updated" | "skipped"> {
            const p = {
                pageId: r.pageId, conversationId: r.conversationId, market: r.market, pageName: r.pageName, customerName: r.customerName,
                phone: r.phone, contactName: r.contactName, address: r.address, items: r.items, wanted: r.wanted,
                orderDate: r.orderDate, product: r.product, turn: r.turnMessageId,
            };
            const upd = await q<{ id: number }>(`UPDATE ai_reservations SET
                    market = COALESCE(@market, market), page_name = COALESCE(NULLIF(@pageName, ''), page_name),
                    customer_name = COALESCE(NULLIF(@customerName, ''), customer_name), phone = COALESCE(NULLIF(@phone, ''), phone),
                    contact_name = COALESCE(NULLIF(@contactName, ''), contact_name), address = COALESCE(NULLIF(@address, ''), address),
                    items = COALESCE(NULLIF(@items, ''), items), wanted = COALESCE(NULLIF(@wanted, ''), wanted),
                    order_date = COALESCE(@orderDate::date, order_date), product = COALESCE(NULLIF(@product, ''), product),
                    turn_message_id = @turn, updated_at = now()
                WHERE page_id = @pageId AND conversation_id = @conversationId RETURNING id`, p);
            if (upd.length) return "updated";
            if (!allowCreate) return "skipped";
            const ins = await q<{ id: number }>(`INSERT INTO ai_reservations (page_id, conversation_id, market, page_name, customer_name, phone,
                    contact_name, address, items, wanted, order_date, product, turn_message_id)
                VALUES (@pageId, @conversationId, @market, @pageName, @customerName, NULLIF(@phone, ''), NULLIF(@contactName, ''), NULLIF(@address, ''),
                    NULLIF(@items, ''), NULLIF(@wanted, ''), @orderDate::date, NULLIF(@product, ''), @turn)
                ON CONFLICT (page_id, conversation_id) DO NOTHING RETURNING id`, p);
            if (!ins.length) return "updated";
            // Nhớ hội thoại đã từng được ghi (migration 0022): Sale xoá dòng rồi khách nhắn câu khác thì không tự ghi lại.
            await q(`INSERT INTO ai_bot_conversation_state (page_id, conversation_id, reservation_logged_at, updated_at)
                VALUES (@pageId, @conversationId, now(), now())
                ON CONFLICT (page_id, conversation_id) DO UPDATE SET reservation_logged_at = COALESCE(ai_bot_conversation_state.reservation_logged_at, now())`,
                { pageId: r.pageId, conversationId: r.conversationId });
            return "created";
        },
    };
}
