// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — adapter Pancake chat. CHỈ Public API chính thức (developer.pancake.biz/openapi/openapi.yaml) với token PAGE
// do admin dán / đọc token có sẵn — không sinh token mới (sinh mới VÔ HIỆU token cũ: bot AI Sale + tích hợp khác chết).
// Không dùng API nội bộ giao diện pancake.vn. Đọc dự phòng bằng token TÀI KHOẢN (đường tab Tin nhắn đang chạy) chỉ để
// chạy shadow ở page chưa có token page.
//
// Giới hạn chính thức: 5 lượt / giây / page → giãn ≥ 250 ms / page. HTTP 200 + success:false = lỗi (Pancake hay làm vậy).
// `fetch` tiêm vào được (test).
// ═══════════════════════════════════════════════════════════════════
import type { ChatMessage, ChatPort, ConversationSnapshot, SendResult } from "./types";
import type { CommentPort } from "./comments";
import { lastSentByPage, normalizeConversation, normalizeMessages, pancakeCustomerId, type SenderContext } from "./pancake-parse";
import type { FetchLike } from "./providers";

export const PANCAKE_PUBLIC_V1 = "https://pages.fm/api/public_api/v1";
export const PANCAKE_PUBLIC_V2 = "https://pages.fm/api/public_api/v2";
export const PANCAKE_ACCOUNT_V1 = "https://pages.fm/api/v1";
/** Tìm một hội thoại trong danh sách: tối đa chừng này trang (60 / trang). */
const ROW_MAX_PAGES = 10;
/** Ảnh một tin gửi khách (content_ids) — trần ảnh một lượt là 20, dư thì tin sau. Tải ảnh lên bị 429 thì thử lại, chờ tăng dần. */
const IMAGES_PER_MESSAGE = 10;
const UPLOAD_RETRIES = 3;
const UPLOAD_RETRY_MS = 1500;

export class PancakeError extends Error {
    code: string | null;
    status: number | null;
    retryable: boolean;
    ambiguous: boolean;
    constructor(message: string, o: { code?: string | null; status?: number | null; retryable?: boolean; ambiguous?: boolean } = {}) {
        super(message);
        this.name = "PancakeError";
        this.code = o.code ?? null;
        this.status = o.status ?? null;
        this.retryable = !!o.retryable;
        this.ambiguous = !!o.ambiguous;
    }
}

export type PancakeAuth = { pageToken: string | null; accountToken: string | null };

export type PancakeClientOptions = {
    fetch: FetchLike;
    timeoutMs: number;
    auth: (pageId: string) => Promise<PancakeAuth>;
    /** Tên gửi + id tin của module (để nhận ra tin của chính mình). */
    senderContext: (pageId: string, conversationId: string) => Promise<Omit<SenderContext, "pageId">>;
    /** Gắn chữ đọc từ ảnh khách gửi (image-read-run.ts). Không có / lỗi → tin giữ nguyên ("[ảnh/tệp]"). */
    readImages?: (pageId: string, conversationId: string, messages: ChatMessage[], mode: "read" | "cache") => Promise<ChatMessage[]>;
    sleep?: (ms: number) => Promise<void>;
    now?: () => number;
};

type Raw = Record<string, any>;

export function createPancakeClient(o: PancakeClientOptions) {
    const sleep = o.sleep || ((ms: number) => new Promise((r) => setTimeout(r, ms)));
    const now = o.now || Date.now;
    const lastCall = new Map<string, number>();
    const listCache = new Map<string, { at: number; rows: Raw[] }>();
    const tagCache = new Map<string, { at: number; tags: { id: string; text: string }[] }>();

    async function pace(pageId: string) {
        const wait = (lastCall.get(pageId) || 0) + 250 - now();
        if (wait > 0) await sleep(wait);
        lastCall.set(pageId, now());
    }

    async function call(pageId: string, method: "GET" | "POST", url: string, query: Record<string, string>, body?: unknown, attempt = 0): Promise<Raw> {
        await pace(pageId);
        const qs = new URLSearchParams(query).toString();
        let res: Response;
        try {
            // FormData (tải ảnh lên) — để fetch tự đặt Content-Type kèm boundary.
            const form = typeof FormData !== "undefined" && body instanceof FormData;
            res = await o.fetch(`${url}?${qs}`, {
                method,
                headers: body !== undefined && !form ? { "Content-Type": "application/json" } : undefined,
                body: body === undefined ? undefined : form ? (body as FormData) : JSON.stringify(body),
                signal: AbortSignal.timeout(o.timeoutMs),
                cache: "no-store",
            } as RequestInit);
        } catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            // POST hết giờ: KHÔNG biết Pancake đã gửi chưa → mơ hồ, không thử lại (tránh gửi trùng).
            throw new PancakeError(`Pancake không trả lời: ${msg}`, { retryable: method === "GET", ambiguous: method === "POST" });
        }
        const raw = await res.text().catch(() => "");
        let j: Raw | null = null;
        try { j = raw ? JSON.parse(raw) : null; } catch { j = null; }
        if (res.status === 429 && method === "GET" && attempt < 2) {
            await sleep(1000 * (attempt + 1));
            return call(pageId, method, url, query, body, attempt + 1);
        }
        if (!res.ok || !j || j.success === false) {
            const code = j?.error_code !== undefined ? String(j.error_code) : j?.message_code ? String(j.message_code) : null;
            const msg = j?.message || j?.error || `HTTP ${res.status}`;
            throw new PancakeError(`Pancake từ chối: ${String(msg).slice(0, 200)}${code ? ` (mã ${code})` : ""}`, {
                code, status: res.status, retryable: res.status === 429 || res.status >= 500,
            });
        }
        return j;
    }

    /**
     * Hội thoại cập nhật trong khoảng [since, until] (giây), mới → cũ. Public API v2 trả tối đa 60 / lượt — lật trang bằng
     * `last_conversation_id` (OFFICIAL) tới `maxPages` trang hoặc hết.
     */
    async function listRecentConversations(pageId: string, sinceSec: number, untilSec: number, maxPages = 1,
        stopWhen?: (rows: Raw[]) => boolean): Promise<Raw[]> {
        const a = await o.auth(pageId);
        if (a.pageToken) {
            const out: Raw[] = [];
            let last: string | null = null;
            for (let i = 0; i < Math.max(1, maxPages); i++) {
                const j = await call(pageId, "GET", `${PANCAKE_PUBLIC_V2}/pages/${encodeURIComponent(pageId)}/conversations`, {
                    page_access_token: a.pageToken, since: String(sinceSec), until: String(untilSec), order_by: "updated_at",
                    ...(last ? { last_conversation_id: last } : {}),
                });
                const rows = (j.conversations || []) as Raw[];
                out.push(...rows);
                if (rows.length < 60 || (stopWhen && stopWhen(rows))) break;
                const next = rows[rows.length - 1]?.id ? String(rows[rows.length - 1].id) : null;
                if (!next || next === last) break;
                last = next;
            }
            return out;
        }
        if (a.accountToken) {
            const j = await call(pageId, "GET", `${PANCAKE_ACCOUNT_V1}/pages/${encodeURIComponent(pageId)}/conversations`, {
                access_token: a.accountToken, current_count: "0", type: "INBOX",
            });
            const rows = (j.conversations || []) as Raw[];
            return rows.filter((c) => {
                const t = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(String(c.updated_at)) ? String(c.updated_at) : `${c.updated_at}Z`);
                return !Number.isNaN(t) && t / 1000 >= sinceSec;
            });
        }
        throw new PancakeError("Page chưa có token (token page hoặc token tài khoản Pancake)", { code: "no_token" });
    }

    /** Bản ghi hội thoại (tag, người phụ trách) — tìm trong danh sách cập nhật từ `sinceMs`, lật trang tới khi thấy. */
    async function conversationRow(pageId: string, conversationId: string, fresh: boolean, sinceMs?: number, hintMs?: number, untilMs?: number): Promise<Raw | null> {
        const want = String(conversationId);
        const c = listCache.get(pageId);
        const cached = c && !fresh && now() - c.at < 15_000 ? c.rows.find((r) => String(r.id) === want) : null;
        if (cached) return cached;
        // Biết giờ cập nhật (Chăm khách: hội thoại cũ 1–2 ngày, nằm sau vị trí 300 — 22/12/2026) → một lần gọi khung ±1 phút; hội thoại đã đổi
        // từ đó (không thấy) thì lật danh sách như thường — khi ấy nó mới cập nhật, nằm ở đầu.
        if (hintMs) {
            const near = await listRecentConversations(pageId, Math.floor((hintMs - 60_000) / 1000), Math.floor((hintMs + 60_000) / 1000), 1);
            const hit = near.find((r) => String(r.id) === want);
            if (hit) return hit;
        }
        const until = Math.floor(now() / 1000) + 60;
        const since = Math.floor((sinceMs ?? now() - 2 * 86400_000) / 1000);
        // Nhắc khách im từ hôm qua: hội thoại nằm cuối danh sách của page đông khách → tìm trong khoảng hẹp trước (một hai lượt gọi).
        // Không thấy = hội thoại có gì mới sau `untilMs` → tìm cả khoảng như thường.
        if (untilMs && untilMs / 1000 < until - 300) {
            const near = await listRecentConversations(pageId, since, Math.ceil(untilMs / 1000), 5, (batch) => batch.some((r) => String(r.id) === want));
            const hit = near.find((r) => String(r.id) === want);
            if (hit) return hit;
        }
        const rows = await listRecentConversations(pageId, since, until, ROW_MAX_PAGES, (batch) => batch.some((r) => String(r.id) === want));
        listCache.set(pageId, { at: now(), rows });
        return rows.find((r) => String(r.id) === want) || null;
    }

    async function listTags(pageId: string): Promise<{ id: string; text: string }[]> {
        const c = tagCache.get(pageId);
        if (c && now() - c.at < 10 * 60_000) return c.tags;
        const a = await o.auth(pageId);
        if (!a.pageToken) throw new PancakeError("Page chưa có token page — không đọc được tag", { code: "no_page_token" });
        const j = await call(pageId, "GET", `${PANCAKE_PUBLIC_V1}/pages/${encodeURIComponent(pageId)}/tags`, { page_access_token: a.pageToken });
        const tags = ((j.tags || []) as Raw[]).filter((t) => t && t.id !== undefined).map((t) => ({ id: String(t.id), text: String(t.text || "") }));
        tagCache.set(pageId, { at: now(), tags });
        return tags;
    }

    const messagesUrl = (pageId: string, conversationId: string) =>
        `${PANCAKE_PUBLIC_V1}/pages/${encodeURIComponent(pageId)}/conversations/${encodeURIComponent(conversationId)}/messages`;
    const post = async (pageId: string, conversationId: string, body: Raw): Promise<SendResult> => {
        const a = await o.auth(pageId);
        if (!a.pageToken) return { ok: false, error: "Page chưa có token page" };
        try {
            const j = await call(pageId, "POST", messagesUrl(pageId, conversationId), { page_access_token: a.pageToken }, body);
            return { ok: true, messageId: j.id ? String(j.id) : j.message_id ? String(j.message_id) : null };
        } catch (e) {
            const pe = e instanceof PancakeError ? e : new PancakeError(String(e), { ambiguous: true });
            return { ok: false, error: pe.message, ambiguous: pe.ambiguous };
        }
    };
    // Bình luận (comments.ts) — cùng đường gửi tin, khác `action` (OpenAPI: PrivateReply, ReplyComment).
    const comments: CommentPort = {
        async listComments(pageId, sinceSec, untilSec) {
            const a = await o.auth(pageId);
            if (!a.pageToken) return [];
            const j = await call(pageId, "GET", `${PANCAKE_PUBLIC_V2}/pages/${encodeURIComponent(pageId)}/conversations`,
                { page_access_token: a.pageToken, "type[]": "COMMENT", since: String(sinceSec), until: String(untilSec), order_by: "updated_at" });
            return (j.conversations || []) as Raw[];
        },
        async fetchComments(pageId, conversationId) {
            const a = await o.auth(pageId);
            const j = await call(pageId, "GET", messagesUrl(pageId, conversationId), { page_access_token: a.pageToken || "" });
            return (j.messages || []) as Raw[];
        },
        privateReply: (pageId, conversationId, c) => post(pageId, conversationId,
            { action: "private_replies", post_id: c.postId, message_id: c.messageId, from_id: c.fromId, message: c.text }),
        replyComment: (pageId, conversationId, messageId, text) => post(pageId, conversationId, { action: "reply_comment", message_id: messageId, message: text }),
    };

    const port: ChatPort & CommentPort & {
        listRecentConversations: typeof listRecentConversations;
        listTags: typeof listTags;
    } = {
        listRecentConversations,
        listTags,
        ...comments,
        ...(o.readImages ? { readImages: (pageId: string, conversationId: string, messages: ChatMessage[]) => o.readImages!(pageId, conversationId, messages, "read") } : {}),

        async fetchConversation(pageId, conversationId, opts): Promise<ConversationSnapshot> {
            const a = await o.auth(pageId);
            const row = await conversationRow(pageId, conversationId, !!opts?.fresh, opts?.sinceMs, opts?.hintMs, opts?.untilMs).catch((e) => {
                if (a.pageToken) throw e;
                return null;
            });
            let msgs: Raw;
            if (a.pageToken) {
                msgs = await call(pageId, "GET", `${PANCAKE_PUBLIC_V1}/pages/${encodeURIComponent(pageId)}/conversations/${encodeURIComponent(conversationId)}/messages`,
                    { page_access_token: a.pageToken });
            } else if (a.accountToken) {
                const cid = row ? pancakeCustomerId(row) : null;
                if (!cid) throw new PancakeError("Không tìm được mã khách Pancake của hội thoại (đọc bằng token tài khoản cần customer_id)", { code: "no_customer_id" });
                msgs = await call(pageId, "GET", `${PANCAKE_ACCOUNT_V1}/pages/${encodeURIComponent(pageId)}/conversations/${encodeURIComponent(conversationId)}/messages`,
                    { access_token: a.accountToken, customer_id: cid });
            } else {
                throw new PancakeError("Page chưa có token", { code: "no_token" });
            }
            const ctx = { pageId, ...(await o.senderContext(pageId, conversationId)) };
            const list = (msgs.messages || []) as Raw[];
            let tagNames = new Map<string, string>();
            if (row && Array.isArray(row.tags) && row.tags.some((t: unknown) => typeof t === "number" || typeof t === "string")) {
                // Tag dạng id: PHẢI tra được tên (không tra được = không biết hội thoại có tag tắt AI không → ném lỗi, router
                // không gửi), không lặng lẽ coi như không có tag.
                if (!a.pageToken) throw new PancakeError("Không tra được tên tag (chưa có token page)", { code: "tag_names", retryable: true });
                const tags = await listTags(pageId);
                tagNames = new Map(tags.map((t): [string, string] => [t.id, t.text]));
            }
            // Không tìm thấy hội thoại trong danh sách = KHÔNG biết tag / người phụ trách → conversation null (router không gửi).
            const conversation = row ? normalizeConversation(row, pageId, tagNames)
                : msgs.conversation && typeof msgs.conversation === "object" ? normalizeConversation(msgs.conversation as Raw, pageId) : null;
            let messages = normalizeMessages(list, ctx);
            if (o.readImages) {
                const plain = messages;
                messages = await o.readImages(pageId, conversationId, plain, opts?.images || "cache").catch((e) => {
                    console.error("[ai-chatbot] đọc ảnh lỗi:", e instanceof Error ? e.message : e);
                    return plain;
                });
            }
            return {
                conversation,
                messages,
                // Pancake trả ~25–30 tin mới nhất mỗi lượt: ít hơn 25 = đã tới tin đầu tiên.
                complete: list.length < 25,
            };
        },

        sendText: (pageId, conversationId, text) => post(pageId, conversationId, { action: "reply_inbox", message: text }),

        /**
         * Gửi ảnh: tải từng ảnh lên page (OFFICIAL: POST public_api/v1/pages/{id}/upload_contents, multipart "file" →
         * {id, attachment_type}) rồi gửi tin {action: "reply_inbox", content_ids} — KHÔNG kèm "message" (API: gửi cả hai = 500).
         * Tải lên lỗi = chưa gửi gì cho khách (không mơ hồ); lỗi / hết giờ lúc gửi tin = mơ hồ như gửi chữ.
         * 21/12/2026 (page Birthstone, 10 ảnh mẫu tháng): Pancake trả 429 "Too many requests" khi tải liền tay → tải lên bị 429 thì chờ rồi
         * thử lại (tải lên chưa gửi gì cho khách nên thử lại không trùng). Trần ảnh một lượt nâng lên 20 → mỗi tin tối đa
         * IMAGES_PER_MESSAGE ảnh, dư thì tin sau; tin sau lỗi khi tin trước đã đi = mơ hồ.
         */
        async sendImages(pageId, conversationId, files): Promise<SendResult> {
            const a = await o.auth(pageId);
            if (!a.pageToken) return { ok: false, error: "Page chưa có token page" };
            if (!files.length) return { ok: false, error: "Không có ảnh để gửi" };
            const contentIds: string[] = [];
            const upload = async (f: (typeof files)[number]) => {
                for (let attempt = 0; ; attempt++) {
                    const fd = new FormData();
                    fd.append("file", new Blob([new Uint8Array(f.bytes)], { type: f.mime }), f.filename);
                    try {
                        return await call(pageId, "POST", `${PANCAKE_PUBLIC_V1}/pages/${encodeURIComponent(pageId)}/upload_contents`,
                            { page_access_token: a.pageToken as string }, fd);
                    } catch (e) {
                        if (!(e instanceof PancakeError) || e.status !== 429 || attempt >= UPLOAD_RETRIES) throw e;
                        await sleep(UPLOAD_RETRY_MS * (attempt + 1));
                    }
                }
            };
            try {
                for (const f of files) {
                    const j = await upload(f);
                    if (!j.id) throw new PancakeError("Pancake không trả id ảnh vừa tải lên", {});
                    contentIds.push(String(j.id));
                }
            } catch (e) {
                return { ok: false, error: `Tải ảnh lên Pancake lỗi: ${e instanceof Error ? e.message : String(e)}`, ambiguous: false };
            }
            let firstId: string | null = null;
            for (let i = 0; i < contentIds.length; i += IMAGES_PER_MESSAGE) {
                try {
                    const j = await call(pageId, "POST", `${PANCAKE_PUBLIC_V1}/pages/${encodeURIComponent(pageId)}/conversations/${encodeURIComponent(conversationId)}/messages`,
                        { page_access_token: a.pageToken }, { action: "reply_inbox", content_ids: contentIds.slice(i, i + IMAGES_PER_MESSAGE) });
                    firstId = firstId ?? (j.id ? String(j.id) : j.message_id ? String(j.message_id) : null);
                } catch (e) {
                    const pe = e instanceof PancakeError ? e : new PancakeError(String(e), { ambiguous: true });
                    const err = i > 0 ? `${pe.message} (đã gửi ${i}/${contentIds.length} ảnh)` : pe.message;
                    return { ok: false, error: err, ambiguous: i > 0 || pe.ambiguous };
                }
            }
            return { ok: true, messageId: firstId };
        },

        async addTag(pageId, conversationId, tagName) {
            try {
                const want = tagName.trim().toLowerCase();
                let tag = (await listTags(pageId)).find((t) => t.text.trim().toLowerCase() === want);
                if (!tag) {
                    tagCache.delete(pageId);                          // admin vừa tạo tag thì lần sau nhận ngay
                    tag = (await listTags(pageId)).find((t) => t.text.trim().toLowerCase() === want);
                }
                if (!tag) return { ok: true, skipped: true, error: `page chưa tạo tag "${tagName}" — bỏ qua (tag là tuỳ chọn)` };
                const a = await o.auth(pageId);
                const j = await call(pageId, "POST", `${PANCAKE_PUBLIC_V1}/pages/${encodeURIComponent(pageId)}/conversations/${encodeURIComponent(conversationId)}/tags`,
                    { page_access_token: a.pageToken || "" }, { action: "add", tag_id: tag.id });
                // OpenAPI: data = danh sách id tag SAU khi cập nhật — soát tag đã có thật.
                if (Array.isArray(j.data) && !j.data.map(String).includes(tag.id)) {
                    return { ok: false, error: "Pancake trả thành công nhưng tag không có trong danh sách sau cập nhật" };
                }
                return { ok: true };
            } catch (e) {
                return { ok: false, error: e instanceof Error ? e.message : String(e) };
            }
        },
        // Chuyển Sale (21/12/2026): hội thoại CHƯA ĐỌC nổi lên đầu hộp thư Pancake — API không có lệnh ghim (soát openapi 20/12/2026).
        async markUnread(pageId, conversationId) {
            try {
                const a = await o.auth(pageId);
                const j = await call(pageId, "POST", `${PANCAKE_PUBLIC_V1}/pages/${encodeURIComponent(pageId)}/conversations/${encodeURIComponent(conversationId)}/unread`,
                    { page_access_token: a.pageToken || "" }, {});
                return j && j.success === false ? { ok: false, error: String(j.message || "Pancake từ chối") } : { ok: true };
            } catch (e) {
                return { ok: false, error: e instanceof Error ? e.message : String(e) };
            }
        },
    };
    return port;
}

export type PancakeClient = ReturnType<typeof createPancakeClient>;

/** Poller: hội thoại cần xem (lượt cuối KHÔNG phải page, hoặc không biết). */
export function conversationsNeedingCheck(rows: Raw[], pageId: string): { id: string; updatedAt: string | null }[] {
    return rows
        .filter((r) => r && r.id && String(r.type || "INBOX").toUpperCase() === "INBOX" && lastSentByPage(r, pageId) !== true)
        .map((r) => ({ id: String(r.id), updatedAt: r.updated_at ? String(r.updated_at) : null }));
}

/**
 * Lượt quét lùi 60 s trước mốc nên thấy lại cùng hội thoại mỗi vòng (5 s) — page không có hội thoại nào mới hơn thì mốc đứng yên, hội
 * thoại khách nhắn cuối mà AI đã quyết (bỏ qua / chuyển Sale) bị xếp lại liên tục, mỗi lượt đọc Pancake 1–2 lần (22/12/2026: 231 job
 * trong 27 phút cho một hội thoại → nguy cơ 429 chung với job trả lời). Chỉ đưa vào hàng chờ khi `updated_at` KHÁC lần đã đưa, hoặc đã
 * quá `recheckMs` (lưới an toàn). Mọi lượt chờ (POS, Sale, giãn nhịp) tự hẹn giờ trong job, không nhờ lượt quét. `seen` do bên gọi giữ.
 */
export function freshForQueue<T extends { id: string; updatedAt: string | null }>(list: T[], seen: Map<string, { u: string; at: number }>,
    now: number, recheckMs = 10 * 60_000, maxSeen = 5000): T[] {
    if (seen.size > maxSeen) seen.clear();
    return list.filter((c) => {
        const prev = seen.get(c.id);
        return !prev || !c.updatedAt || prev.u !== c.updatedAt || now - prev.at >= recheckMs;
    });
}

export type AccountPage = { id: string; name: string; platform: string | null; pageToken: string | null };

/**
 * Page tài khoản Pancake đang nối + token page CÓ SẴN, MỘT lượt gọi (OFFICIAL: GET /pages?fields=activated{id,name,platform,
 * settings{page_access_token}} — đo 29/11/2026: trả `categorized.activated` đủ tên + nền tảng + token). Chỉ ĐỌC, không sinh mới.
 */
export async function readAccountPages(fetchFn: FetchLike, accountToken: string, timeoutMs = 20_000): Promise<AccountPage[]> {
    const qs = new URLSearchParams({ access_token: accountToken, fields: "activated{id,name,platform,username,settings{page_access_token}}" });
    const res = await fetchFn(`${PANCAKE_ACCOUNT_V1}/pages?${qs}`, { signal: AbortSignal.timeout(timeoutMs), cache: "no-store" } as RequestInit);
    const j = await res.json().catch(() => null);
    if (!res.ok || !j || j.success === false) throw new PancakeError(`Pancake từ chối: ${j?.message || `HTTP ${res.status}`}`, { status: res.status });
    const pages = (j.activated || j.categorized?.activated || j.pages || []) as Raw[];
    return pages.filter((p) => p?.id).map((p) => {
        const tok = p?.settings?.page_access_token;
        return {
            id: String(p.id),
            name: String(p.name || p.username || ""),
            platform: p.platform ? String(p.platform) : null,
            pageToken: typeof tok === "string" && tok.length > 10 ? tok : null,
        };
    });
}

/** Đọc token page CÓ SẴN bằng token tài khoản admin — page id → token (page chưa đọc được token thì không có). */
export async function readExistingPageTokens(fetchFn: FetchLike, accountToken: string, timeoutMs = 20_000): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    for (const p of await readAccountPages(fetchFn, accountToken, timeoutMs)) if (p.pageToken) out.set(p.id, p.pageToken);
    return out;
}
