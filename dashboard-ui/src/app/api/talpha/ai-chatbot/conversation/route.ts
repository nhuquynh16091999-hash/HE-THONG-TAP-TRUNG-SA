import { NextRequest } from "next/server";
import { query } from "@/lib/db";
import { getAccess, unauthorized } from "@/lib/talpha/access";
import { pauseConversation, waitJobResult } from "@/lib/ai-chatbot/admin-store";
import { bad, canSeePage, ok, readJson, scopeOf, serverError } from "@/lib/ai-chatbot/route-helpers";
import { enqueueConversation } from "@/lib/ai-chatbot/worker";

export const dynamic = "force-dynamic";

// AI ở MỘT hội thoại — Sale tiếp nhận / trả lại:
//   POST {action: "pause", page_id, conversation_id, minutes}   → AI không chen vào hội thoại này (mặc định 24 giờ)
//   POST {action: "resume", page_id, conversation_id}           → bỏ tạm dừng
//   POST {action: "process_now", page_id, conversation_id}      → bật lại AI ở hội thoại + xét lại tin cuối của khách (vẫn qua đủ các bước
//        soát), chờ tối đa ~40 giây để trả kết quả. Lượt đã bỏ qua / chuyển Sale được xét lại; lượt AI đã trả lời thì không.
// pause / resume trả trạng thái mới (paused_until…) để trang hiện đúng.
//
// 21/12/2026 (user: ba nút "hình như không có tác dụng"): trước đây "Xét lại ngay" chỉ đưa vào hàng chờ — router thấy lượt đã có quyết
// định thì thôi, không ghi gì; trang không hiện hội thoại đang dừng hay đang bật.
const PROCESS_WAIT_MS = 40_000;

export async function POST(req: NextRequest) {
    const a = await getAccess(req);
    if (!a) return unauthorized();
    const scope = scopeOf(a);
    try {
        const b = await readJson(req, 4000);
        const pageId = String(b?.page_id || "");
        const conversationId = String(b?.conversation_id || "");
        if (!/^[\w.:-]{1,80}$/.test(pageId) || !/^[\w.:-]{1,120}$/.test(conversationId)) return bad("page_id / conversation_id không hợp lệ");
        if (!(await canSeePage(scope, pageId))) return bad("Hội thoại không thuộc nước của bạn", 403);
        if (b.action === "pause") {
            const minutes = Math.min(30 * 24 * 60, Math.max(1, Number(b.minutes) || 24 * 60));
            const state = await pauseConversation(query, scope, pageId, conversationId, minutes);
            return ok({ ok: true, paused_minutes: minutes, state });
        }
        if (b.action === "resume") {
            const state = await pauseConversation(query, scope, pageId, conversationId, 0);
            return ok({ ok: true, state });
        }
        if (b.action === "process_now") {
            // Bấm "Xét lại ngay" = trả hội thoại cho AI: bỏ tạm dừng (Sale tiếp nhận / chuyển Sale) rồi mới xét.
            const state = await pauseConversation(query, scope, pageId, conversationId, 0);
            const jobId = await enqueueConversation(pageId, conversationId, "manual");
            if (!jobId) return ok({ ok: true, state, job_id: null, status: "blocked", result: "recent_failure", run: null });
            return ok({ ok: true, state, job_id: jobId, ...(await waitJobResult(query, jobId, PROCESS_WAIT_MS)) });
        }
        return bad("action không hợp lệ");
    } catch (e: any) {
        if (e?.status) return bad(e.message, e.status);
        return serverError(e, "conversation");
    }
}
