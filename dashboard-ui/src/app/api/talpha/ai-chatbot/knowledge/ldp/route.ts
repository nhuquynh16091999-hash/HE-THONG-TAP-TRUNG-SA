import { NextRequest } from "next/server";
import { query } from "@/lib/db";
import { getAccess, unauthorized } from "@/lib/talpha/access";
import { canWriteKbScope } from "@/lib/ai-chatbot/admin-store";
import { scriptSlug } from "@/lib/ai-chatbot/kb-quick-replies";
import { LDP_MAX_PER_PAGE, normalizeLdpUrl } from "@/lib/ai-chatbot/ldp";
import { importLdp, LdpError, pageLdps, removeLdp } from "@/lib/ai-chatbot/ldp-import";
import { bad, ok, readJson, scopeOf, serverError } from "@/lib/ai-chatbot/route-helpers";

export const dynamic = "force-dynamic";

// Chatbot Sỹ Anh → Tổng quan → box page → "Link landing page" (29/12/2026). POST JSON:
//   {page_id, url, product?}            → máy chủ đọc trang, AI rút ý bán hàng, lưu thành kiến thức của RIÊNG page đó (đọc lại = cập nhật)
//   {action: "remove", page_id, url}    → gỡ link (tắt các mục của link đó)
// Quyền: như thêm kiến thức cho page (giám đốc, hoặc leader nước của page). Chìa nội bộ không dùng được.
export async function POST(req: NextRequest) {
    const a = await getAccess(req);
    if (!a) return unauthorized();
    if (a.kind === "internal") return bad("Chỉ người dùng đăng nhập thêm được landing page", 403);
    const scope = scopeOf(a);
    try {
        const b = await readJson(req);
        const pageId = String(b?.page_id || "").trim();
        if (!/^[\w.:-]{1,80}$/.test(pageId)) return bad("Chưa chọn page");
        const url = normalizeLdpUrl(b?.url);
        if (!url) return bad("Link không đúng. Dán link đầy đủ của landing page, ví dụ https://tenmien.com/san-pham");
        const [page] = await query<{ page_id: string; name: string; market: string | null }>(
            `SELECT page_id, name, market FROM pancake_pages WHERE page_id = @pageId`, { pageId });
        if (!page) return bad("Page không có trong hộp thư Pancake", 404);
        if (!(await canWriteKbScope(query, scope, { scope: "page", market: null, page_id: pageId }))) {
            return bad("Không được thêm kiến thức cho page này (page chưa gán nước của bạn)", 403);
        }
        if (b?.action === "remove") {
            const n = await removeLdp(pageId, url, scope.actor);
            console.log(`[ai-chatbot] ${scope.actor} gỡ landing page ${url} khỏi page ${page.name}: tắt ${n} mục`);
            return ok({ ok: true, disabled: n });
        }
        const current = (await pageLdps(query, [pageId])).get(pageId) || [];
        if (!current.some((x) => x.url === url) && current.length >= LDP_MAX_PER_PAGE) return bad(`Mỗi page tối đa ${LDP_MAX_PER_PAGE} landing page. Gỡ bớt link cũ trước`);
        const productName = String(b?.product || "").replace(/\s+/g, " ").trim().slice(0, 80);
        const script = productName && scriptSlug(productName) ? { key: scriptSlug(productName), name: productName } : null;
        const r = await importLdp(scope, page, url, script);
        console.log(`[ai-chatbot] ${scope.actor} đọc landing page ${url} → page ${page.name}: ${r.notes} mục${r.by_ai ? "" : " (cắt đoạn, không qua AI)"}, tắt ${r.disabled}, kịch bản tự soạn ${r.script} câu${r.script_why ? ` (${r.script_why})` : ""}`);
        return ok({ ok: true, page: page.name, ...r });
    } catch (e) {
        if (e instanceof LdpError) return bad(e.message);
        return serverError(e, "knowledge ldp");
    }
}
