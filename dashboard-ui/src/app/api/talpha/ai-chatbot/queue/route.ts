import { NextRequest } from "next/server";
import { query } from "@/lib/db";
import { getAccess, unauthorized } from "@/lib/talpha/access";
import { bad, ok, readJson, scopeOf, serverError } from "@/lib/ai-chatbot/route-helpers";
import { conversationLinks, loadSettings } from "@/lib/ai-chatbot/runtime";
import {
    claimSaleItem, closeSaleItem, countSaleQueue, listSaleQueue, releaseSaleItem, saleItemInScope,
} from "@/lib/ai-chatbot/store-sale-queue";

export const dynamic = "force-dynamic";

// Chatbot Sỹ Anh → Hàng chờ sale: hội thoại AI chuyển người.
//   GET  ?status=active|done&page_id=      → danh sách (cắt theo nước của người xem) + số đang chờ
//   POST {action: "claim" | "release" | "close", id} → "Tôi xử lý" (AI im hẳn) · trả lại hàng chờ · xong, trả hội thoại cho AI
export async function GET(req: NextRequest) {
    const a = await getAccess(req);
    if (!a) return unauthorized();
    const scope = scopeOf(a);
    const sp = req.nextUrl.searchParams;
    try {
        const status = sp.get("status") === "done" ? "done" as const : "active" as const;
        const [items, counts, S] = await Promise.all([
            listSaleQueue(query, scope, { status, pageId: sp.get("page_id") }), countSaleQueue(query, scope), loadSettings(),
        ]);
        return ok({
            items: items.map((i) => ({ ...i, id: Number(i.id), pancake_url: conversationLinks(S, i.page_id, i.conversation_id).pancakeUrl })),
            counts, me: scope.actor,
        });
    } catch (e) {
        return serverError(e, "queue GET");
    }
}

export async function POST(req: NextRequest) {
    const a = await getAccess(req);
    if (!a) return unauthorized();
    if (a.kind !== "user") return bad("Chỉ người đăng nhập nhận được việc", 403);
    const scope = scopeOf(a);
    try {
        const b = await readJson(req, 4000);
        const id = Number(b?.id);
        if (!Number.isInteger(id) || id < 1) return bad("id không hợp lệ");
        if (!(await saleItemInScope(query, scope, id))) return bad("Việc này không thuộc nước của bạn", 404);
        if (b.action === "claim") {
            return (await claimSaleItem(query, id, scope.actor)) ? ok({ ok: true }) : bad("Việc này đã có người nhận hoặc đã xong", 409);
        }
        if (b.action === "release") return (await releaseSaleItem(query, id)) ? ok({ ok: true }) : bad("Việc này không còn ở trạng thái đang xử lý", 409);
        if (b.action === "close") return (await closeSaleItem(query, id, scope.actor)) ? ok({ ok: true }) : bad("Việc này đã xong rồi", 409);
        return bad("action không hợp lệ");
    } catch (e: any) {
        if (e?.status) return bad(e.message, e.status);
        return serverError(e, "queue POST");
    }
}
