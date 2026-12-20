import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { getAccess, unauthorized } from "@/lib/talpha/access";
import { canWriteKbScope } from "@/lib/ai-chatbot/admin-store";
import {
    createImage, deleteImage, IMAGE_MAX_BYTES, imageBytes, imagePageId, listImages, sniffImageMime, updateImage,
} from "@/lib/ai-chatbot/admin-pages";
import { canSeeProduct, productShops } from "@/lib/talpha/product-profile-store";
import { bad, canSeePage, intParam, ok, readJson, scopeOf, serverError } from "@/lib/ai-chatbot/route-helpers";

export const dynamic = "force-dynamic";

// 🧠 AI Chatbot → Cài đặt theo page → Ảnh (29/11/2026, migration 0011). Ảnh sản phẩm + ảnh phản hồi của khách của MỘT page;
// gắn mục kiến thức thì AI được gửi kèm khi trả lời bằng mục đó (router.ts → offerImages / pickImages).
//   GET ?page_id=            → danh sách ảnh (không kèm file)
//   GET ?id=&raw=1           → file ảnh (xem / thu nhỏ trên trang)
//   POST multipart: file, page_id, kind (product | feedback), title, entry_id?  → thêm (≤ 3 MB, JPG / PNG / WEBP / GIF — soát byte đầu)
//   PUT {id, kind?, title?, entry_id?, enabled?}  → sửa
//   DELETE ?id=              → xoá mềm
// Quyền: xem = thấy page (nước của mình); thêm / sửa / xoá = như thêm kiến thức cho page đó, chỉ NGƯỜI đăng nhập (chìa nội bộ /
// chế độ công khai không ghi được — ảnh ở đây bot gửi cho khách).
const PAGE_ID = /^[\w.:-]{1,80}$/;

async function canWritePage(scope: ReturnType<typeof scopeOf>, pageId: string) {
    return canWriteKbScope(query, scope, { scope: "page", market: null, page_id: pageId });
}

async function entryOk(entryId: number | null, pageId: string): Promise<boolean> {
    if (entryId === null) return true;
    // Mục gắn phải là mục page này DÙNG được: riêng của page, theo nước của page, hoặc chung.
    const [r] = await query<{ ok: boolean }>(`SELECT (e.scope = 'global' OR (e.scope = 'page' AND e.page_id = @pageId)
            OR (e.scope = 'market' AND e.market = (SELECT market FROM pancake_pages WHERE page_id = @pageId))) AS ok
        FROM ai_kb_entries e WHERE e.id = @entryId AND e.deleted_at IS NULL`, { entryId, pageId });
    return !!r?.ok;
}

export async function GET(req: NextRequest) {
    const a = await getAccess(req);
    if (!a) return unauthorized();
    const scope = scopeOf(a);
    const sp = req.nextUrl.searchParams;
    try {
        const id = intParam(sp.get("id"));
        if (id && sp.get("raw") === "1") {
            const img = await imageBytes(query, id);
            // Ảnh hồ sơ sản phẩm (không thuộc page): nhật ký AI hiện ảnh đã gửi — người thấy sản phẩm đó thì xem được.
            if (!img || !(img.pageId ? await canSeePage(scope, img.pageId) : scope.full || canSeeProduct(await productShops(), img.productKey || "", scope.codes))) return bad("Không có ảnh này", 404);
            return new NextResponse(new Uint8Array(img.bytes), {
                headers: { "Content-Type": img.mime, "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" },
            });
        }
        const pageId = sp.get("page_id") || "";
        if (!PAGE_ID.test(pageId)) return bad("page không hợp lệ");
        if (!(await canSeePage(scope, pageId))) return bad("Page không thuộc nước của bạn", 403);
        return ok({ images: await listImages(query, pageId) });
    } catch (e) {
        return serverError(e, "images GET");
    }
}

export async function POST(req: NextRequest) {
    const a = await getAccess(req);
    if (!a) return unauthorized();
    if (a.kind !== "user") return bad("Chỉ người dùng đăng nhập tải được ảnh", 403);
    const scope = scopeOf(a);
    try {
        const form = await req.formData().catch(() => null);
        if (!form) return bad("Gửi ảnh dạng form (multipart)");
        const file = form.get("file");
        const pageId = String(form.get("page_id") || "").trim();
        const kind = String(form.get("kind") || "product");
        const title = String(form.get("title") || "").trim();
        const entryRaw = String(form.get("entry_id") || "").trim();
        const entryId = entryRaw ? intParam(entryRaw) : null;
        if (!(file instanceof File)) return bad("Chưa chọn ảnh");
        if (file.size > IMAGE_MAX_BYTES) return bad("Ảnh tối đa 3 MB — nén / thu nhỏ rồi tải lại");
        if (!PAGE_ID.test(pageId)) return bad("Chưa chọn page");
        if (kind !== "product" && kind !== "feedback") return bad("Loại ảnh: sản phẩm hoặc phản hồi của khách");
        if (entryRaw && !entryId) return bad("Mục kiến thức không hợp lệ");
        if (!(await canWritePage(scope, pageId))) return bad("Không được thêm ảnh cho page này", 403);
        if (!(await entryOk(entryId, pageId))) return bad("Mục kiến thức không thuộc page này", 400);
        const bytes = Buffer.from(await file.arrayBuffer());
        const mime = sniffImageMime(bytes);
        if (!mime) return bad("File không phải ảnh JPG / PNG / WEBP / GIF");
        const sha256 = crypto.createHash("sha256").update(bytes).digest("hex");
        const r = await createImage(query, scope, { pageId, kind, title: title || file.name.replace(/\.[^.]+$/, ""), entryId, mime, bytes, sha256 });
        if (r === "duplicate") return bad("Page đã có đúng ảnh này", 409);
        console.log(`[ai-chatbot] ${scope.actor} tải ảnh ${kind} #${r} cho page ${pageId} (${Math.round(bytes.length / 1024)} KB)`);
        return ok({ ok: true, id: r });
    } catch (e) {
        return serverError(e, "images POST");
    }
}

export async function PUT(req: NextRequest) {
    const a = await getAccess(req);
    if (!a) return unauthorized();
    if (a.kind !== "user") return bad("Chỉ người dùng đăng nhập sửa được ảnh", 403);
    const scope = scopeOf(a);
    try {
        const b = await readJson(req);
        const id = Number(b?.id);
        const pageId = Number.isInteger(id) ? await imagePageId(query, id) : null;
        if (!pageId) return bad("Không có ảnh này", 404);
        if (!(await canWritePage(scope, pageId))) return bad("Không được sửa ảnh của page này", 403);
        if (b.kind !== undefined && b.kind !== "product" && b.kind !== "feedback") return bad("Loại ảnh không hợp lệ");
        let entryId: number | null | undefined;
        if ("entry_id" in b) {
            entryId = b.entry_id === null || b.entry_id === "" ? null : intParam(String(b.entry_id));
            if (b.entry_id !== null && b.entry_id !== "" && !entryId) return bad("Mục kiến thức không hợp lệ");
            if (!(await entryOk(entryId ?? null, pageId))) return bad("Mục kiến thức không thuộc page này");
        }
        await updateImage(query, scope, id, {
            kind: b.kind, title: typeof b.title === "string" ? b.title.trim() : undefined, entryId,
            enabled: typeof b.enabled === "boolean" ? b.enabled : undefined,
        });
        return ok({ ok: true });
    } catch (e) {
        return serverError(e, "images PUT");
    }
}

export async function DELETE(req: NextRequest) {
    const a = await getAccess(req);
    if (!a) return unauthorized();
    if (a.kind !== "user") return bad("Chỉ người dùng đăng nhập xoá được ảnh", 403);
    const scope = scopeOf(a);
    try {
        const id = intParam(req.nextUrl.searchParams.get("id"));
        const pageId = id ? await imagePageId(query, id) : null;
        if (!id || !pageId) return bad("Không có ảnh này", 404);
        if (!(await canWritePage(scope, pageId))) return bad("Không được xoá ảnh của page này", 403);
        await deleteImage(query, scope, id);
        return ok({ ok: true });
    } catch (e) {
        return serverError(e, "images DELETE");
    }
}
