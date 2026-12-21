import { NextRequest } from "next/server";
import { query } from "@/lib/db";
import { getAccess, unauthorized } from "@/lib/talpha/access";
import { getRun, listRuns } from "@/lib/ai-chatbot/admin-store";
import { bad, canSeePage, dateParam, intParam, ok, scopeOf, serverError } from "@/lib/ai-chatbot/route-helpers";

export const dynamic = "force-dynamic";

// AI Chatbot → Nhật ký AI (tab ai-logs): mỗi lượt khách AI đã xét — quyết định, lý do, câu trả lời (gửi / chỉ soạn thử),
// token, chi phí. Cắt theo nước của người xem (listRuns / getRun lọc market).
//   GET ?decision&reason&page_id&conversation_id&from&to&q&page&size → { rows, total, page, size }
//       decision: answered (trả lời đủ) · not_answered (chưa trả lời / chỉ một phần) · shadow · escalated · skipped · error.
//       Mỗi dòng kèm `unanswered` — câu khách hỏi AI chưa trả lời được ở lượt đó.
//   GET ?id=                                                          → { run } (đủ cột: phân loại, kiến thức dùng, trace)
//
// 28/11/2026: file này VẮNG trong commit đầu (4f02cc6) vì .gitignore có dòng `logs/` (thư mục log) — khớp luôn thư mục
// route này, máy chủ trả 404 cho cả tab. .gitignore nay có ngoại lệ cho đúng thư mục này.
export async function GET(req: NextRequest) {
    const a = await getAccess(req);
    if (!a) return unauthorized();
    const scope = scopeOf(a);
    const sp = req.nextUrl.searchParams;
    try {
        if (sp.get("id")) {
            const id = intParam(sp.get("id"));
            if (!id) return bad("id không hợp lệ");
            const run = await getRun(query, scope, id);
            return run ? ok({ run }) : bad("Không có lượt này, hoặc không thuộc nước của bạn", 404);
        }
        const pageId = (sp.get("page_id") || "").trim() || undefined;
        if (pageId && !(await canSeePage(scope, pageId))) return bad("Page không thuộc nước của bạn", 403);
        const from = dateParam(sp.get("from")) || undefined;
        const to = dateParam(sp.get("to")) || undefined;
        if (from && to && from > to) return bad("Khoảng ngày không hợp lệ");
        const decision = sp.get("decision") || undefined;
        if (decision && !["answered", "not_answered", "shadow", "escalated", "skipped", "error"].includes(decision)) return bad("decision không hợp lệ");
        return ok(await listRuns(query, scope, {
            decision,
            reason: (sp.get("reason") || "").slice(0, 80) || undefined,
            pageId,
            conversationId: (sp.get("conversation_id") || "").slice(0, 120) || undefined,
            from, to,
            q: (sp.get("q") || "").slice(0, 100) || undefined,
            page: sp.get("page"),
            size: sp.get("size"),
        }));
    } catch (e) {
        return serverError(e, "logs GET");
    }
}
