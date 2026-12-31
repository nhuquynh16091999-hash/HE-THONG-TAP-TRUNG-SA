// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — đọc ảnh khách gửi, phần CHẠY (31/12/2026). Mọi cổng tiêm vào (kho, AI, fetch, thu nhỏ ảnh) → test chạy không mạng, không
// Postgres. Router gọi SAU các bước chặn (ChatPort.readImages); điền đơn POS gọi qua fetchConversation(…, { images: "read" }). Ảnh mới
// thì tải về (chỉ máy được phép, trần dung lượng soát ngay lúc tải), thu nhỏ ảnh nặng, đưa model nhìn ảnh MỘT lượt cho cả tin, nhớ chữ
// vào bảng ai_image_reads — lần đọc sau (soát trước khi gửi, điền đơn, chăm khách) lấy lại, không gọi AI lần nữa. Lỗi → tin vẫn
// "[ảnh/tệp]" như trước; thử lại sau `retry_minutes` (lỗi tự hết) hoặc `hard_error_retry_minutes` (ảnh hết hạn, khoá AI sai…).
// ═══════════════════════════════════════════════════════════════════
import { AiError, type AiPort, type ChatMessage } from "./types";
import type { AiSettings } from "./settings";
import type { FetchLike } from "./providers";
import { cleanImageText, customerImageMessageIds, imagesToRead, sniffImageMime, visionPrompt, withImageTexts, type ImageJob, type VisionSettings } from "./image-read";

/** Chữ đã đọc của các tin (message_id → chữ; "" = đã đọc mà ảnh không có gì đáng chép). */
export interface ImageReadStore {
    known(pageId: string, messageIds: string[]): Promise<Map<string, string>>;
    save(row: { pageId: string; conversationId: string; messageId: string; urls: string[]; text: string; provider: string; model: string }): Promise<void>;
}

type Img = { mime: string; bytes: Uint8Array };

export type ImageReaderDeps = {
    store: ImageReadStore;
    ai: (pageId: string) => AiPort;
    fetch: FetchLike;
    settings: () => AiSettings;
    /** Thu nhỏ ảnh nặng (mặc định: sharp → JPEG cạnh dài `shrink_edge`). Lỗi → gửi ảnh gốc. */
    shrink?: (img: Img, edge: number) => Promise<Img>;
    now?: () => number;
    log?: (msg: string) => void;
};

export type ImageReader = (pageId: string, conversationId: string, messages: ChatMessage[], mode?: "read" | "cache") => Promise<ChatMessage[]>;

/** Lỗi không tự hết khi thử lại sớm: ảnh hết hạn / bị chặn (4xx), hãng AI từ chối (khoá sai, ảnh không nhận). */
class HardError extends Error {}
const isHard = (e: unknown) => e instanceof HardError || (e instanceof AiError && !e.retryable && e.code !== "budget");

async function sharpShrink(img: Img, edge: number): Promise<Img> {
    const sharp = (await import("sharp")).default;
    const out = await sharp(Buffer.from(img.bytes), { animated: false }).rotate()
        .resize({ width: edge, height: edge, fit: "inside", withoutEnlargement: true })
        .flatten({ background: "#ffffff" }).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
    return { mime: "image/jpeg", bytes: new Uint8Array(out) };
}

/** Đọc thân trả lời, dừng ngay khi vượt `max` byte (không giữ cả file lạ trong bộ nhớ). null = quá lớn. */
async function readCapped(r: Response, max: number): Promise<Uint8Array | null> {
    const reader = r.body?.getReader?.();
    if (!reader) {
        const b = new Uint8Array(await r.arrayBuffer());
        return b.length > max ? null : b;
    }
    const parts: Uint8Array[] = [];
    let n = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        n += value.length;
        if (n > max) { await reader.cancel().catch(() => {}); return null; }
        parts.push(value);
    }
    const out = new Uint8Array(n);
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
}

export function createImageReader(d: ImageReaderDeps): ImageReader {
    const now = d.now || Date.now;
    const shrink = d.shrink || sharpShrink;
    const inflight = new Map<string, Promise<string | null>>();
    /** Tin đọc lỗi → mốc được thử lại. */
    const retryAt = new Map<string, number>();

    async function download(url: string, V: VisionSettings): Promise<Img | null> {
        const r = await d.fetch(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(V.timeout_seconds * 1000) });
        if (!r.ok) {
            if (r.status >= 400 && r.status < 500 && r.status !== 429) throw new HardError(`tải ảnh HTTP ${r.status}`);
            throw new Error(`tải ảnh HTTP ${r.status}`);
        }
        if (Number(r.headers.get("content-length") || 0) > V.max_bytes) { await r.body?.cancel?.().catch(() => {}); return null; }
        const bytes = await readCapped(r, V.max_bytes);
        const mime = bytes ? sniffImageMime(bytes) : null;
        if (!bytes || !mime) return null;
        if (bytes.length <= V.shrink_over_bytes && (mime === "image/jpeg" || mime === "image/png")) return { mime, bytes };
        try { return await shrink({ mime, bytes }, V.shrink_edge); } catch { return { mime, bytes }; }
    }

    /** Một tin: tải ảnh → model nhìn ảnh → chữ gọn → lưu. null = lỗi (không lưu, thử lại sau). */
    async function readOne(pageId: string, conversationId: string, job: ImageJob, S: AiSettings): Promise<string | null> {
        const V = S.vision;
        try {
            const images = (await Promise.all(job.urls.map((u) => download(u, V)))).filter((x): x is Img => !!x);
            let text = "";
            if (images.length) {
                const p = visionPrompt(V, images.length);
                const r = await d.ai(pageId).chat({
                    purpose: "vision", system: p.system, json: false, temperature: 0, maxTokens: V.max_tokens, thinking: false,
                    messages: [{ role: "user", content: [{ type: "text", text: p.user },
                        ...images.map((x) => ({ type: "image" as const, mime: x.mime, base64: Buffer.from(x.bytes).toString("base64") }))] }],
                });
                text = cleanImageText(r.text, V.max_chars);
            }
            // Ảnh không tải được về đúng định dạng / quá lớn → lưu "" (đã xét, khỏi tải lại mãi).
            await d.store.save({ pageId, conversationId, messageId: job.messageId, urls: job.urls, text, provider: V.provider, model: V.model });
            return text;
        } catch (e) {
            const hard = isHard(e);
            retryAt.set(`${pageId}|${job.messageId}`, now() + (hard ? V.hard_error_retry_minutes : V.retry_minutes) * 60_000);
            d.log?.(`[ai-chatbot] đọc ảnh ${pageId}/${conversationId} tin ${job.messageId} lỗi${hard ? " (không tự hết — thử lại sau " + V.hard_error_retry_minutes + " phút)" : ""}: ${e instanceof Error ? e.message : String(e)}`);
            return null;
        }
    }

    return async function read(pageId, conversationId, messages, mode = "cache") {
        const S = d.settings();
        if (!S.vision.enabled) return messages;
        const ids = customerImageMessageIds(messages);
        if (!ids.length) return messages;
        const texts = await d.store.known(pageId, ids);
        if (mode === "read") {
            const t = now();
            for (const [k, at] of retryAt) if (t >= at) retryAt.delete(k);
            if (retryAt.size > 5000) retryAt.clear();
            const skip = new Set([...texts.keys(), ...ids.filter((id) => retryAt.has(`${pageId}|${id}`))]);
            const jobs = imagesToRead(messages, skip, t, S.vision);
            const got = await Promise.all(jobs.map((j) => {
                // Hai lượt đọc cùng một tin cùng lúc (router + điền đơn) → chung một lần gọi AI.
                const key = `${pageId}|${j.messageId}`;
                let p = inflight.get(key);
                if (!p) {
                    p = readOne(pageId, conversationId, j, S).finally(() => inflight.delete(key));
                    inflight.set(key, p);
                }
                return p;
            }));
            got.forEach((x, i) => { if (x !== null) texts.set(jobs[i].messageId, x); });
        }
        return withImageTexts(messages, texts);
    };
}
