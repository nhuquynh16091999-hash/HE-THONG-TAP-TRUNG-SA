// Chatbot Sỹ Anh — chat theo KỊCH BẢN PANCAKE của page (29/12/2026, Sỹ Anh: "tao muốn mày dựa vào pancake và trả lời khách").
// Page tải file "Trả lời nhanh" (kb-quick-replies.ts) mà KHÔNG chọn sản phẩm chính:
//   • khách mới → gửi nguyên câu CHÀO HÀNG của kịch bản + ảnh của câu đó (không gọi AI), như Botcake vẫn làm;
//   • AI trả lời bằng câu nào của kịch bản có ảnh (GIÁ, FEEDBACK, CHẤT LIỆU…) → gửi kèm ảnh của câu đó, mỗi câu MỘT lần / hội thoại.
// Ảnh của kịch bản là link (metadata.photos) → tải về rồi đẩy lên Pancake như ảnh sản phẩm.
import type { ImageFile, KbEntry, TraceStep } from "./types";
import type { RouterDeps, RouterOutcome } from "./router";
import type { ImageStepCtx } from "./image-step";
import type { Greeted } from "./focus-step";
import { sendExtra } from "./focus-step";
import { errText, saveState } from "./router-support";
import { canSendLive } from "./settings";
import { MESSAGE_BREAK } from "./generator";

const plain = (s: unknown) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase();
const OPENING_MARK = /chao ?hang|chao ?khach|loi ?chao|opening|welcome|gioi ?thieu/;
const PHOTO_MAX_BYTES = 5 * 1024 * 1024;
const MESSAGE_MAX_CHARS = 1900;

export const isScriptEntry = (e: KbEntry) => (e.metadata as { origin?: string })?.origin === "pancake_quick_reply";
export const scriptPhotos = (e: KbEntry): string[] => {
    const p = (e.metadata as { photos?: unknown })?.photos;
    return Array.isArray(p) ? p.map(String).filter((u) => /^https:\/\//i.test(u)).slice(0, 10) : [];
};

/** Câu CHÀO HÀNG trong kịch bản của ĐÚNG page này (chủ đề / phím tắt có "chào hàng"). Không có → null. */
export function scriptOpening(entries: KbEntry[], pageId: string): KbEntry | null {
    return entries.filter((e) => isScriptEntry(e) && e.scope === "page" && e.pageId === pageId)
        .filter((e) => { const m = e.metadata as { topic?: string; shortcut?: string }; return OPENING_MARK.test(plain(m.topic)) || OPENING_MARK.test(plain(m.shortcut)); })
        .sort((a, b) => a.id - b.id)[0] || null;
}

/** Thay biến của Pancake: #{FULL_NAME} → tên khách (không có tên thì bỏ, không để lộ "#{…}"). */
export function fillScript(text: string, customerName: string | null): string {
    const name = String(customerName || "").trim();
    return text.replace(/[ \t]*#\{\s*(FULL_NAME|FIRST_NAME|LAST_NAME|NAME)\s*\}/gi, name ? ` ${name}` : "")
        .replace(/[ \t]*#\{[^}\n]{0,40}\}/g, "").replace(/^[ \t]+/gm, "").trim();
}

/** Tách câu dài thành các tin ≤ 1900 ký tự theo đoạn (Messenger chặn 2000). */
export function scriptMessages(text: string): string[] {
    const out: string[] = [];
    let cur = "";
    for (const para of text.split(/\n{2,}/)) {
        for (let p = para.trim(); p; p = p.slice(MESSAGE_MAX_CHARS)) {
            const piece = p.slice(0, MESSAGE_MAX_CHARS);
            if (cur && cur.length + 2 + piece.length > MESSAGE_MAX_CHARS) { out.push(cur); cur = ""; }
            cur = cur ? `${cur}\n\n${piece}` : piece;
        }
    }
    if (cur) out.push(cur);
    return out;
}

const MIME_EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" };

/** Tải một ảnh theo link https (≤ 5 MB, đúng là ảnh). Lỗi → null. */
export async function fetchPhoto(url: string): Promise<{ mime: string; bytes: Uint8Array } | null> {
    if (!/^https:\/\//i.test(url)) return null;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 10_000);
    try {
        const r = await fetch(url, { signal: ctl.signal, redirect: "follow" });
        const mime = String(r.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
        if (!r.ok || !MIME_EXT[mime]) return null;
        const bytes = new Uint8Array(await r.arrayBuffer());
        return bytes.length && bytes.length <= PHOTO_MAX_BYTES ? { mime, bytes } : null;
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Gửi ảnh của MỘT câu kịch bản. Khoá outbox "qr<id>#img" theo hội thoại → mỗi câu chỉ gửi ảnh một lần cho một khách.
 * Trả số ảnh đã gửi (0 = đã gửi trước đó / tải lỗi / Pancake lỗi — không làm hỏng lượt).
 */
export async function sendScriptPhotos(deps: RouterDeps, pageId: string, conversationId: string, entry: KbEntry, trace: TraceStep[], max: number): Promise<number> {
    const urls = scriptPhotos(entry).slice(0, Math.max(0, max));
    if (!urls.length) return 0;
    const key = `qr${entry.id}#img`;
    try {
        if (!(await deps.store.reserveOutbox(pageId, conversationId, key, `[ảnh kịch bản #${entry.id}: ${urls.length}]`))) return 0;
        const got = await Promise.all(urls.map((u) => (deps.fetchPhoto || fetchPhoto)(u).catch(() => null)));
        const files: ImageFile[] = got.flatMap((g, i) => g ? [{ id: -(entry.id * 100 + i), mime: g.mime, bytes: g.bytes, filename: `kich-ban-${entry.id}-${i + 1}.${MIME_EXT[g.mime] || "jpg"}` }] : []);
        if (!files.length) {
            await deps.store.finishOutbox(pageId, conversationId, key, "failed", null, "không tải được ảnh của kịch bản");
            trace.push({ step: "script_photos", ok: false, detail: `#${entry.id}: không tải được ảnh (link hỏng / hết hạn)` });
            return 0;
        }
        const r = await deps.chat.sendImages(pageId, conversationId, files);
        await deps.store.finishOutbox(pageId, conversationId, key, r.ok ? "sent" : r.ambiguous ? "unknown" : "failed", r.messageId || null, r.error || null);
        trace.push({ step: "script_photos", ok: r.ok, detail: r.ok ? `#${entry.id}: ${files.length} ảnh của kịch bản` : r.error });
        return r.ok ? files.length : 0;
    } catch (e) {
        trace.push({ step: "script_photos", ok: false, detail: errText(e) });
        return 0;
    }
}

/** Tin chào hàng của kịch bản ở tin ĐẦU của khách: gửi nguyên văn + ảnh, không gọi AI. Khuôn như runGreeting (focus-step.ts). */
export async function runScriptOpening(c: Omit<ImageStepCtx, "classification" | "questions"> & { entry: KbEntry; customerName: string | null }):
Promise<{ stop: RouterOutcome } | { greeted: Greeted } | null> {
    const { deps, pageId, conversationId, turnId, trace, entry } = c;
    const texts = scriptMessages(fillScript(entry.content, c.customerName));
    if (!texts.length) return null;
    const photos = c.S.images.enabled ? scriptPhotos(entry) : [];
    const all = texts.join(MESSAGE_BREAK);
    trace.push({ step: "opening", ok: true, detail: `khách mới — tin chào hàng của kịch bản Pancake (#${entry.id}): ${texts.length} tin + ${photos.length} ảnh` });

    const pre = await c.preSend(all, null, []);
    if ("stop" in pre) return { stop: pre.stop };
    const { S2, page2 } = pre;
    const remember = (replied: boolean) => saveState(deps, pageId, conversationId, c.state,
        { language: c.state?.language || S2.voice.language.split("-")[0] || "", products: [], intent: "greeting", replied });
    if (!canSendLive(S2, conversationId)) {
        await remember(false);
        return { greeted: { text: all, imageIds: [], sentMessageId: null, shadow: true } };
    }
    if (!page2.canSend) return { stop: await c.escalate("no_page_token", { draft: all }) };
    const paced = await c.pace(S2);
    if (paced) return { stop: paced };

    const delivered = await c.send(texts[0], []);
    if ("stop" in delivered) return { stop: delivered.stop };
    for (let i = 1; i < texts.length; i++) if (!(await sendExtra(c, `${turnId}#g${i}`, texts[i], trace, `tin chào ${i + 1}`))) break;
    if (photos.length) await sendScriptPhotos(deps, pageId, conversationId, entry, trace, 10);
    await remember(true);
    return { greeted: { text: all, imageIds: [], sentMessageId: delivered.sent.messageId || null, shadow: false } };
}
