import { NextRequest } from "next/server";
import { query } from "@/lib/db";
import { getAccess, unauthorized } from "@/lib/talpha/access";
import { loadSettings } from "@/lib/ai-chatbot/runtime";
import { bad, intParam, ok, scopeOf, serverError } from "@/lib/ai-chatbot/route-helpers";

export const dynamic = "force-dynamic";

// AI Chatbot → Khách hẹn (tab ai-reservations, 21/12/2026 — Tuân): khách hẹn mua sau mà AI đã có SĐT (bảng ai_reservations, migration 0021,
// router.ts ghi). Cắt theo nước của người xem (dòng chưa rõ nước chỉ giám đốc thấy).
//   GET                → { rows, pancake_url_template } — ngày lên đơn gần nhất trước (quá hạn lên đầu), chưa hẹn ngày xuống cuối.
//   DELETE ?id=        → xoá HẲN dòng (Tuân: "xoá là bay màu luôn nhé cho nhẹ dữ liệu").
const SCOPE = "(@full OR market = ANY(@codes))";

export async function GET(req: NextRequest) {
    const a = await getAccess(req);
    if (!a) return unauthorized();
    const s = scopeOf(a);
    try {
        const rows = await query(`SELECT id, page_id, conversation_id, market, page_name, customer_name, phone, contact_name, address, items, wanted,
                to_char(order_date, 'YYYY-MM-DD') AS order_date, product, created_at, updated_at
            FROM ai_reservations WHERE ${SCOPE}
            ORDER BY order_date ASC NULLS LAST, updated_at DESC LIMIT 1000`, { full: s.full, codes: s.codes });
        const S = await loadSettings();
        return ok({ rows, pancake_url_template: S.pancake_url_template || null });
    } catch (e) {
        if (/relation .*ai_reservations.* does not exist/i.test(String(e))) return bad("Chưa chạy migration 0021_ai_reservations.sql", 503);
        return serverError(e, "reservations GET");
    }
}

export async function DELETE(req: NextRequest) {
    const a = await getAccess(req);
    if (!a) return unauthorized();
    const s = scopeOf(a);
    const id = intParam(req.nextUrl.searchParams.get("id"));
    if (!id) return bad("id không hợp lệ");
    try {
        const r = await query(`DELETE FROM ai_reservations WHERE id = @id AND ${SCOPE} RETURNING id`, { id, full: s.full, codes: s.codes });
        return r.length ? ok({ ok: true }) : bad("Không có dòng này, hoặc không thuộc nước của bạn", 404);
    } catch (e) {
        return serverError(e, "reservations DELETE");
    }
}
