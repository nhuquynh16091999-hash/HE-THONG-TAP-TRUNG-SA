import { NextRequest } from "next/server";
import { query } from "@/lib/db";
import { getAccess, unauthorized } from "@/lib/talpha/access";
import { canWriteKbScope } from "@/lib/ai-chatbot/admin-store";
import { fileBelongsToOtherPage, parseQuickReplyRows, quickRepliesToKb, scriptSlug } from "@/lib/ai-chatbot/kb-quick-replies";
import { enrichQuickReplyKeywords, importQuickReplies, readQuickReplyWorkbook } from "@/lib/ai-chatbot/kb-quick-replies-import";
import { bad, ok, scopeOf, serverError } from "@/lib/ai-chatbot/route-helpers";
import { runtime } from "@/lib/ai-chatbot/runtime";

export const dynamic = "force-dynamic";

// AI Chatbot → Kiến thức → "Tải trả lời nhanh Pancake" (28/11/2026). POST multipart: file (.xlsx Pancake xuất ở Cài đặt page →
// Trả lời nhanh), page_id. Mỗi câu trả lời sẵn → một mục kiến thức phạm vi page, giữ nguyên chữ (lib/ai-chatbot/kb-quick-replies.ts).
// Quyền: như thêm mục kiến thức cho page đó (giám đốc, hoặc leader nước của page). Chìa nội bộ không tải được.
// Trạng thái trả lời nhanh từng page (số câu, lần tải, từ khoá AI) nằm ở GET /api/talpha/ai-chatbot/pages (29/11/2026).
const MAX_BYTES = 5 * 1024 * 1024;

export async function POST(req: NextRequest) {
    const a = await getAccess(req);
    if (!a) return unauthorized();
    if (a.kind === "internal") return bad("Chỉ người dùng đăng nhập tải được file", 403);
    const scope = scopeOf(a);
    try {
        const form = await req.formData().catch(() => null);
        if (!form) return bad("Gửi file dạng form (multipart)");
        const file = form.get("file");
        const pageId = String(form.get("page_id") || "").trim();
        if (!(file instanceof File)) return bad("Chưa chọn file");
        if (!/\.xlsx$/i.test(file.name)) return bad("Chỉ nhận file .xlsx (Pancake → Trả lời nhanh → Xuất)");
        if (file.size > MAX_BYTES) return bad("File lớn quá 5 MB — có phải file Trả lời nhanh không?");
        if (!/^[\w.:-]{1,80}$/.test(pageId)) return bad("Chưa chọn page");
        // Kịch bản theo SẢN PHẨM (29/12/2026): gửi kèm `product` = tên sản phẩm → file này là kịch bản của riêng món đó. Bỏ trống = kịch bản chung.
        const productName = String(form.get("product") || "").replace(/\s+/g, " ").trim().slice(0, 80);
        const script = productName ? { key: scriptSlug(productName), name: productName } : null;
        if (productName && !script?.key) return bad("Tên sản phẩm phải có chữ hoặc số");
        const [page] = await query<{ page_id: string; name: string; market: string | null }>(
            `SELECT page_id, name, market FROM pancake_pages WHERE page_id = @pageId`, { pageId });
        if (!page) return bad("Page không có trong hộp thư Pancake", 404);
        if (!(await canWriteKbScope(query, scope, { scope: "page", market: null, page_id: pageId }))) {
            return bad("Không được thêm kiến thức cho page này (page chưa gán nước của bạn)", 403);
        }
        // Tên file trùng hẳn tên một page KHÁC → chặn (tải nhầm hàng). Cố ý tải thì gửi force=1.
        if (String(form.get("force") || "") !== "1") {
            const all = await query<{ page_id: string; name: string }>(`SELECT page_id, name FROM pancake_pages`);
            const other = fileBelongsToOtherPage(file.name, pageId, all);
            if (other) return bad(`File này là của page "${other.name}", không phải "${page.name}" — bấm Tải ở đúng hàng page đó`, 409);
        }

        let rows: unknown[][];
        try {
            rows = await readQuickReplyWorkbook(Buffer.from(await file.arrayBuffer()));
        } catch {
            return bad("Không đọc được file Excel — tải lại file xuất từ Pancake");
        }
        const parsed = parseQuickReplyRows(rows);
        if (parsed.error) return bad(parsed.error);
        const { entries, skipped } = quickRepliesToKb(pageId, parsed.replies, script);
        if (!entries.length) return bad(`Không có câu trả lời sẵn nào dùng được (${skipped.length} câu bị bỏ: ${skipped.slice(0, 5).map((s) => `${s.shortcut} — ${s.why}`).join("; ")})`);
        const r = await importQuickReplies(scope, page, entries, file.name, script);
        runtime().pg.invalidateKb();
        // Từ khoá tìm kiếm do AI viết (khách hỏi tiếng Anh / Taglish, phím tắt là tiếng Việt) — chạy nền, không bắt người tải chờ.
        void enrichQuickReplyKeywords(page)
            .then((k) => console.log(`[ai-chatbot] từ khoá AI cho trả lời nhanh ${page.name}: ${k.skipped || `${k.updated} câu`}`))
            .catch((e) => console.error(`[ai-chatbot] từ khoá AI cho trả lời nhanh ${page.name} lỗi:`, e instanceof Error ? e.message : e));
        console.log(`[ai-chatbot] ${scope.actor} tải trả lời nhanh "${file.name}" → page ${page.name}: +${r.inserted} ~${r.updated} =${r.unchanged} tắt ${r.disabled}, bỏ ${skipped.length}`);
        return ok({ ok: true, page: page.name, script: script?.name || null, total: parsed.replies.length, ...r, skipped });
    } catch (e) {
        return serverError(e, "knowledge import");
    }
}
