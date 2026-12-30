// ĐỌC LỊCH SỬ CHAT CỦA BOT TỪ KHO SỐ — chỉ SELECT. Phạm vi: mọi hội thoại có dòng trong ai_bot_runs (bot đã xử lý ít nhất một
// lượt) trong cửa sổ ngày. Tin nhắn đầy đủ lấy ở pancake_messages (cả tin sale / kịch bản); hội thoại chưa kéo về thì dựng từ
// chính nhật ký bot. Dấu hiệu chốt đơn: SĐT khách nhắn khớp SĐT đơn POS (sale_order), bot đã điền đơn POS (ai_pos_fills), hoặc
// tên khách + page trùng một đơn sau ngày chat. SĐT / email được che NGAY TẠI ĐÂY (redactPii) — không đi ra khỏi file này.
import { query } from "@/lib/db";
import { extractPhones, redactPii } from "@/lib/ai-chatbot/text";
import type { ConvInput, Msg, OrderMatch } from "./analyze";
import type { CoachConfig } from "./config";

const SCOPE = `WITH c AS (
    SELECT page_id, conversation_id, min(created_at) AS t0 FROM ai_bot_runs
    WHERE created_at >= now() - make_interval(days => @days::int)
    GROUP BY 1, 2 ORDER BY max(created_at) DESC LIMIT @limit::int)`;

const squash = (s: unknown) => String(s || "").replace(/\s+/g, " ").trim();
const last8 = (p: string) => p.replace(/\D/g, "").slice(-8);
const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);

export async function loadConversations(cfg: CoachConfig): Promise<ConvInput[]> {
    const p = { days: Math.round(cfg.days), limit: Math.round(cfg.max_conversations) };
    const info = await query<{ page_id: string; conversation_id: string; t0: Date; page_name: string | null; market: string | null; phones: string[] | null;
        draft_status: string | null; draft_phone: string | null; sale_queue: boolean; pos_fill: boolean; by_name: boolean }>(`${SCOPE}
        SELECT c.page_id, c.conversation_id, c.t0, pp.name AS page_name, pp.market,
            (SELECT array_agg(x) FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(pc.phone_numbers) = 'array' THEN pc.phone_numbers ELSE '[]'::jsonb END) x) AS phones,
            d.status AS draft_status, d.draft->>'phone' AS draft_phone,
            EXISTS (SELECT 1 FROM sale_queue q WHERE q.page_id = c.page_id AND q.conversation_id = c.conversation_id) AS sale_queue,
            EXISTS (SELECT 1 FROM ai_pos_fills f WHERE f.page_id = c.page_id AND f.conversation_id = c.conversation_id) AS pos_fill,
            (length(btrim(coalesce(pc.customer_name, ''))) >= 5 AND EXISTS (SELECT 1 FROM sale_order o WHERE o.page_id = c.page_id
                AND lower(btrim(o.customer_name)) = lower(btrim(pc.customer_name)) AND left(o.inserted_at, 10) >= to_char(c.t0 - interval '1 day', 'YYYY-MM-DD'))) AS by_name
        FROM c
        LEFT JOIN pancake_pages pp ON pp.page_id = c.page_id
        LEFT JOIN pancake_conversations pc ON pc.page_id = c.page_id AND pc.conversation_id = c.conversation_id
        LEFT JOIN LATERAL (SELECT status, draft FROM ai_order_drafts d WHERE d.page_id = c.page_id AND d.conversation_id = c.conversation_id ORDER BY d.updated_at DESC LIMIT 1) d ON true`, p);
    if (!info.length) return [];
    const runs = await query<{ page_id: string; conversation_id: string; created_at: Date; decision: string; reason: string; intent: string | null; customer_text: string | null; answer: string | null; sent_message_id: string | null }>(`${SCOPE}
        SELECT r.page_id, r.conversation_id, r.created_at, r.decision, r.reason, r.intent, r.customer_text, r.answer, r.sent_message_id
        FROM ai_bot_runs r JOIN c USING (page_id, conversation_id) ORDER BY r.created_at, r.id`, p);
    const messages = await query<{ page_id: string; conversation_id: string; message_id: string; from_page: boolean; body: string | null; images: number; sent_at: Date | null }>(`${SCOPE}
        SELECT m.page_id, m.conversation_id, m.message_id, m.from_page, m.body, m.sent_at,
            CASE WHEN jsonb_typeof(m.attachments) = 'array' THEN jsonb_array_length(m.attachments) ELSE 0 END AS images
        FROM pancake_messages m JOIN c USING (page_id, conversation_id) ORDER BY m.sent_at NULLS FIRST, m.message_id`, p);
    const outbox = await query<{ page_id: string; conversation_id: string; pancake_message_id: string | null; text: string }>(`${SCOPE}
        SELECT o.page_id, o.conversation_id, o.pancake_message_id, o.text FROM ai_bot_outbox o JOIN c USING (page_id, conversation_id) WHERE o.status = 'sent'`, p);

    const key = (r: { page_id: string; conversation_id: string }) => `${r.page_id}|${r.conversation_id}`;
    const group = <T extends { page_id: string; conversation_id: string }>(rows: T[]) => {
        const m = new Map<string, T[]>();
        for (const r of rows) { const k = key(r); if (!m.has(k)) m.set(k, []); m.get(k)!.push(r); }
        return m;
    };
    const runsBy = group(runs), msgsBy = group(messages), outBy = group(outbox);

    // SĐT của từng hội thoại (8 số cuối) — chỉ dùng để nối đơn, không lưu, không trả ra.
    const phonesBy = new Map<string, Set<string>>();
    for (const c of info) {
        const set = new Set<string>();
        for (const x of [...(c.phones || []), c.draft_phone || ""]) if (last8(x).length === 8) set.add(last8(x));
        for (const m of msgsBy.get(key(c)) || []) if (!m.from_page) for (const x of extractPhones(m.body || "")) if (last8(x).length === 8) set.add(last8(x));
        phonesBy.set(key(c), set);
    }
    const digits = [...new Set([...phonesBy.values()].flatMap((s) => [...s]))];
    const orders = digits.length ? await query<{ d: string; day: string }>(
        `SELECT right(regexp_replace(bill_phone_number, '\\D', '', 'g'), 8) AS d, left(inserted_at, 10) AS day FROM sale_order
         WHERE inserted_at >= to_char(now() - make_interval(days => @days::int + 2), 'YYYY-MM-DD') AND right(regexp_replace(bill_phone_number, '\\D', '', 'g'), 8) = ANY(@digits::text[])`,
        { days: p.days, digits }) : [];

    return info.map((c): ConvInput => {
        const k = key(c), rs = runsBy.get(k) || [], ms = msgsBy.get(k) || [], phones = phonesBy.get(k)!;
        const botIds = new Set([...rs.map((r) => r.sent_message_id), ...(outBy.get(k) || []).map((o) => o.pancake_message_id)].filter(Boolean) as string[]);
        const botTexts = [...rs.map((r) => r.answer), ...(outBy.get(k) || []).map((o) => o.text)].map(squash).filter(Boolean);
        const out: Msg[] = [];
        let lastBotMs = -Infinity, lastMs = -Infinity;
        for (const m of ms) {
            const t = m.sent_at ? new Date(m.sent_at).getTime() : NaN, body = squash(m.body);
            let from: Msg["from"] = "khach";
            if (m.from_page) {
                // Tin của bot: đúng mã tin bot đã gửi, hoặc chữ nằm trong câu bot soạn (một câu chia nhiều bong bóng), hoặc ảnh gửi liền sau tin bot.
                const isBot = botIds.has(m.message_id) || (body.length >= 12 && botTexts.some((x) => x.includes(body))) || (!body && Number.isFinite(t) && t - lastBotMs <= 90_000);
                from = isBot ? "bot" : "page";
                if (isBot && Number.isFinite(t)) lastBotMs = t;
            }
            if (Number.isFinite(t)) lastMs = Math.max(lastMs, t);
            out.push({ from, at: iso(m.sent_at), text: redactPii(m.body || ""), images: Number(m.images) || 0 });
        }
        // Nhật ký bot mới hơn tin đã kéo về (hộp thư Pancake kéo 30 phút một lần), hoặc hội thoại chưa kéo về: dựng từ nhật ký.
        for (const r of rs) {
            const t = new Date(r.created_at).getTime();
            if (t <= lastMs + 60_000) continue;
            if (squash(r.customer_text)) out.push({ from: "khach", at: iso(r.created_at), text: redactPii(r.customer_text || ""), images: 0 });
            if (r.decision === "answered" && squash(r.answer)) out.push({ from: "bot", at: iso(r.created_at), text: redactPii(r.answer || ""), images: 0 });
        }
        const day0 = new Date(new Date(c.t0).getTime() - 86_400_000).toISOString().slice(0, 10);
        const byPhone = orders.some((o) => phones.has(o.d) && o.day >= day0);
        const order: OrderMatch = byPhone ? "sdt" : c.pos_fill ? "pos_fill" : c.by_name ? "ten" : null;
        return {
            page_id: c.page_id, conversation_id: c.conversation_id, page_name: c.page_name || c.page_id, market: c.market,
            messages: out, runs: rs.map((r) => ({ at: iso(r.created_at)!, decision: r.decision, reason: r.reason, intent: r.intent })),
            has_phone: phones.size > 0 || rs.some((r) => /\[sđt\]/i.test(r.customer_text || "")), order, draft_status: c.draft_status, sale_queue: c.sale_queue,
        };
    });
}
