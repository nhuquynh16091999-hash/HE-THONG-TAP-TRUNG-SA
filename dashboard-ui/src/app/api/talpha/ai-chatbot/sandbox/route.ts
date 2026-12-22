import { NextRequest } from "next/server";
import { query } from "@/lib/db";
import { getAccess, unauthorized } from "@/lib/talpha/access";
import { previewFollowup, runSandbox } from "@/lib/ai-chatbot/sandbox-run";
import { bad, canSeePage, ok, readJson, scopeOf, serverError } from "@/lib/ai-chatbot/route-helpers";

export const dynamic = "force-dynamic";

// AI Chatbot → "Chạy thử" (sandbox): chạy ĐỦ quy trình Router trên hội thoại GIẢ do người dùng gõ, với kiến thức + ảnh + cài
// đặt riêng của page thật (lib/ai-chatbot/sandbox-run.ts) — KHÔNG đọc / gửi Pancake, KHÔNG ghi nhật ký / Learning.
//   POST {page_id?, market?, messages: [{from: "customer" | "page", text}], first_turn?: boolean, telegram?: boolean, last_products?, objection_rounds?}
//   POST {action: "followup", page_id, messages, step, last_products?} → xem trước tin nhắc lần `step` + 1 (khách im), không gửi
// telegram: true (người dùng tích ô) → chuyển Sale thì báo THẬT vào nhóm Telegram ở Cài đặt AI, gắn nhãn CHẠY THỬ.
// Chạy thử gọi AI thật và tính chung trần chi phí — giới hạn mỗi người 20 lượt / 10 phút, kẻo bấm nhiều chạm trần ngày
// làm bot thật phải chuyển Sale mọi tin.
const SANDBOX_LIMIT = 20;
const SANDBOX_WINDOW_MS = 10 * 60_000;
const sandboxHits = new Map<string, number[]>();

export async function POST(req: NextRequest) {
    const a = await getAccess(req);
    if (!a) return unauthorized();
    const scope = scopeOf(a);
    const t = Date.now();
    const hits = (sandboxHits.get(scope.actor) || []).filter((x) => t - x < SANDBOX_WINDOW_MS);
    if (hits.length >= SANDBOX_LIMIT) return bad(`Chạy thử tối đa ${SANDBOX_LIMIT} lượt / 10 phút — thử lại sau`, 429);
    hits.push(t);
    sandboxHits.set(scope.actor, hits);
    try {
        const b = await readJson(req, 20_000);
        const msgs = Array.isArray(b?.messages) ? b.messages.slice(-20) : [];
        const followup = b?.action === "followup";
        if (!msgs.length || (!followup && msgs[msgs.length - 1]?.from !== "customer")) return bad("Tin cuối phải là của khách");
        if (msgs.some((m: any) => typeof m?.text !== "string" || m.text.length > 2000)) return bad("Mỗi tin tối đa 2000 ký tự");
        const pageId = b.page_id ? String(b.page_id) : "";
        let market: string | null = b.market ? String(b.market).toUpperCase() : null;
        let pageName = "Shop thử";
        if (pageId) {
            if (!/^[\w.:-]{1,80}$/.test(pageId) || !(await canSeePage(scope, pageId))) return bad("Page không hợp lệ / không thuộc nước của bạn", 403);
            const [p] = await query<{ name: string; market: string | null }>("SELECT name, market FROM pancake_pages WHERE page_id = @pageId", { pageId });
            market = p?.market || market;
            pageName = p?.name || pageId;
        }
        if (!scope.full && !(market && scope.codes.includes(market))) return bad("Chọn page / nước thuộc team của bạn", 403);

        const messages = msgs.map((m: any) => ({ from: m.from === "customer" ? "customer" as const : "page" as const, text: String(m.text) }));
        const lastProducts = (Array.isArray(b.last_products) ? b.last_products : []).map(Number).filter((x: number) => Number.isInteger(x) && x > 0).slice(0, 10);
        if (followup) {
            if (!pageId) return bad("Chọn page để xem tin nhắc");
            return ok(await previewFollowup({ pageId, market, pageName, messages, step: Number(b.step) || 0, lastProducts }));
        }
        return ok(await runSandbox({ pageId, market, pageName, messages, firstTurn: b.first_turn === true, lastProducts, objectionRounds: Number(b.objection_rounds) || 0,
            orderDraft: pageId && b.order_draft && typeof b.order_draft === "object" ? b.order_draft : null, telegram: b.telegram === true }));
    } catch (e: any) {
        if (e?.status) return bad(e.message, e.status);
        if (e?.name === "AiError") return bad(e.message, 502);
        return serverError(e, "sandbox");
    }
}
