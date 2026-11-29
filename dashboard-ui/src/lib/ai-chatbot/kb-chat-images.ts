// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — HỌC ẢNH từ tin chào hàng của page (29/11/2026, user yêu cầu). Page thường có sẵn tin chào hàng (POS / Botcake / sale)
// kèm ảnh sản phẩm, gửi lặp lại ở rất nhiều hội thoại — ảnh nằm sẵn ở pancake_messages.attachments (việc nền hộp thư đã kéo,
// không gọi Pancake). Ảnh phía page xuất hiện ở ≥ `chat_kb_min_conversations` hội thoại = ảnh MẪU → tải về ai_kb_images làm
// "ảnh sản phẩm chung của page" (không gắn mục) để AI gửi khi khách xin xem ảnh.
//
// An toàn:
//   • Chỉ tải từ máy chủ ảnh trong `chat_kb_image_hosts` (content.pancake.vn), https, ≤ 3 MB, đúng định dạng ảnh (soát byte đầu).
//   • Mỗi ảnh một `source_ref` = "pancake_chat_img:<url>": đã học rồi — kể cả người dùng đã XOÁ / tắt — thì không tải, không thêm lại.
//   • Trùng nội dung (sha256) với ảnh page đã có (người tải tay) → không thêm bản thứ hai, chỉ ghi nhớ nguồn.
//   • Tối đa `chat_kb_max_images` ảnh học được mỗi page (ảnh dùng ở nhiều hội thoại nhất trước). `chat_kb_auto_enable` = false → để TẮT.
// Chạy chung lượt "Học từ tin nhắn" (kb-chat-sync.ts). Ảnh phản hồi của khách không học ở đây (không phân biệt được bằng máy) —
// ảnh nào không phải ảnh sản phẩm thì người dùng đổi loại / xoá ở tab Ảnh.
// ═══════════════════════════════════════════════════════════════════
import { createHash } from "crypto";
import { query } from "@/lib/db";
import { IMAGE_MAX_BYTES, sniffImageMime } from "./admin-pages";
import type { AiSettings } from "./settings";
import { truncate } from "./text";
import { allowedImageUrl } from "./kb-chat";

export const CHAT_IMAGE_REF = "pancake_chat_img:";
const FETCH_TIMEOUT_MS = 20_000;

export type ChatImageResult = { found: number; added: number; known: number; error: string | null };

async function download(url: string): Promise<Buffer> {
    const r = await fetch(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const declared = Number(r.headers.get("content-length") || 0);
    if (declared > IMAGE_MAX_BYTES) throw new Error("ảnh quá 3 MB");
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > IMAGE_MAX_BYTES) throw new Error("ảnh quá 3 MB");
    return buf;
}

export async function learnPageImages(page: { page_id: string; name: string }, S: AiSettings, actor: string): Promise<ChatImageResult> {
    const res: ChatImageResult = { found: 0, added: 0, known: 0, error: null };
    if (S.chat_kb_max_images <= 0 || !S.chat_kb_image_hosts.length) return res;
    const rows = await query<{ url: string; convs: number }>(
        `SELECT x.url, count(DISTINCT x.conversation_id)::int AS convs, max(x.sent_at) AS last_at
         FROM (SELECT m.conversation_id, m.sent_at, a->>'url' AS url
               FROM pancake_messages m, jsonb_array_elements(m.attachments) a
               WHERE m.page_id = @pageId AND m.from_page AND jsonb_typeof(m.attachments) = 'array' AND a->>'type' = 'photo'
                 AND m.sent_at > now() - make_interval(days => @days::int)) x
         WHERE x.url IS NOT NULL
         GROUP BY x.url HAVING count(DISTINCT x.conversation_id) >= @min::int
         ORDER BY convs DESC, last_at DESC LIMIT 60`,
        { pageId: page.page_id, days: S.chat_kb_days, min: S.chat_kb_min_conversations });
    const urls = rows.filter((r) => allowedImageUrl(r.url, S.chat_kb_image_hosts));
    res.found = urls.length;
    if (!urls.length) return res;
    const refs = urls.map((r) => `${CHAT_IMAGE_REF}${r.url}`);
    // Ảnh đã học (kể cả đã xoá / tắt) — đếm vào hạn mức, không tải lại.
    const known = new Set((await query<{ source_ref: string }>(
        `SELECT source_ref FROM ai_kb_images WHERE page_id = @pageId AND source_ref LIKE @prefix`, { pageId: page.page_id, prefix: `${CHAT_IMAGE_REF}%` }))
        .map((r) => r.source_ref));
    res.known = refs.filter((r) => known.has(r)).length;
    let room = S.chat_kb_max_images - known.size;
    const errors: string[] = [];
    for (const r of urls) {
        if (room <= 0) break;
        const ref = `${CHAT_IMAGE_REF}${r.url}`;
        if (known.has(ref)) continue;
        try {
            const bytes = await download(r.url);
            const mime = sniffImageMime(bytes);
            if (!mime) throw new Error("không phải JPG / PNG / WEBP / GIF");
            const sha256 = createHash("sha256").update(bytes).digest("hex");
            // Page đã có đúng ảnh này (người tải tay, hoặc đã xoá) → không thêm bản nữa; ghi nhớ nguồn để lần sau khỏi tải.
            const [same] = await query<{ id: number }>(`SELECT id FROM ai_kb_images WHERE page_id = @pageId AND sha256 = @sha256 ORDER BY id LIMIT 1`, { pageId: page.page_id, sha256 });
            if (same) {
                await query(`UPDATE ai_kb_images SET source_ref = @ref WHERE id = @id AND source_ref IS NULL`, { id: same.id, ref });
                known.add(ref); room--;
                continue;
            }
            const ins = await query(
                `INSERT INTO ai_kb_images (page_id, entry_id, kind, title, mime, bytes, size, sha256, enabled, source_ref, created_by, updated_by)
                 VALUES (@pageId, NULL, 'product', @title, @mime, @bytes, @size, @sha256, @enabled, @ref, @actor, @actor)
                 ON CONFLICT (page_id, sha256) WHERE deleted_at IS NULL DO NOTHING RETURNING id`,
                { pageId: page.page_id, title: `Ảnh trong tin chào hàng của page (gửi ở ${r.convs} hội thoại)`, mime, bytes, size: bytes.length, sha256,
                    enabled: S.chat_kb_auto_enable, ref, actor });
            if (ins.length) res.added++;
            known.add(ref); room--;
        } catch (e) {
            errors.push(`${truncate(r.url.split("/").pop() || r.url, 40)}: ${e instanceof Error ? e.message : String(e)}`);
        }
    }
    if (errors.length) res.error = truncate(`tải ảnh lỗi — ${errors.slice(0, 3).join("; ")}${errors.length > 3 ? ` (+${errors.length - 3})` : ""}`, 300);
    return res;
}
