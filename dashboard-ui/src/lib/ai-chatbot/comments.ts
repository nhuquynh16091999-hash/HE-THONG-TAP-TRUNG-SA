// ═══════════════════════════════════════════════════════════════════
// Chatbot Sỹ Anh — TRẢ LỜI BÌNH LUẬN (thay phần bình luận của Botcake). 22/12/2026. THUẦN: chỉ nói chuyện qua các cổng.
//
// Mỗi khách MỘT lần / bài viết (bảng ai_bot_comments): nhắn riêng một tin KHÔNG có giá, rồi mới trả lời công khai "đã nhắn tin riêng".
// Nhắn riêng hỏng thì không trả lời công khai (khỏi nói sai). Khách trả lời tin riêng → hộp thư: router coi đó là lần đầu khách nhắn
// (router-support.ts → readSnapshot nhận ra tin riêng của mình) và gửi tin chào hàng như thường.
//
// API chính thức của Pancake (openapi.yaml, đọc 22/12/2026): action "private_replies" (trong 7 ngày) và "reply_comment".
// CHƯA chạy trên page thật → công tắc từng page, mặc định TẮT; bật một page trước rồi xem sổ.
// Câu trả lời soạn sẵn theo ngôn ngữ ở talpha_rules.json → ai_chatbot.takeover.comment_public / comment_private. Không gọi AI.
// ═══════════════════════════════════════════════════════════════════
import type { SendResult } from "./types";
import type { AiSettings } from "./settings";
import { withinActiveHours } from "./page-settings";
import { pickByLanguage } from "./image-step";
import { htmlToText, parsePancakeTime } from "./pancake-parse";
import { detectLanguage, truncate } from "./text";

type Raw = Record<string, any>;

export type CommentPort = {
    listComments(pageId: string, sinceSec: number, untilSec: number): Promise<Raw[]>;
    /** Các bình luận trong một chuỗi (thô — cần `can_reply_privately`, `is_removed`). */
    fetchComments(pageId: string, conversationId: string): Promise<Raw[]>;
    privateReply(pageId: string, conversationId: string, o: { postId: string; messageId: string; fromId: string; text: string }): Promise<SendResult>;
    replyComment(pageId: string, conversationId: string, messageId: string, text: string): Promise<SendResult>;
};

export type CommentRow = { pageId: string; postId: string; fromId: string; commentId: string; conversationId: string; customerName: string | null; text: string; privateText: string; publicText: string };
export type CommentStore = {
    /** Khách đã được trả lời ở bài này chưa — khoá "<post>|<khách>". */
    commentsSeen(pageId: string, keys: string[]): Promise<Set<string>>;
    /** Giữ chỗ (một lần / khách / bài) — false = đã có. */
    reserveComment(c: CommentRow): Promise<boolean>;
    finishComment(c: CommentRow, r: { privateStatus: string; publicStatus: string; error: string | null }): Promise<void>;
};

export type CommentDeps = { chat: CommentPort; store: CommentStore; now: () => number; log?: (m: string) => void };

const URL_RE = /https?:\/\/|www\.|\b[a-z0-9-]+\.(?:com|net|org|vn|shop|info|link|xyz)\b/i;

/** Trong chuỗi bình luận này có câu nào của khách cần trả lời không. `skip` = lý do bỏ qua. */
export function pickComment(row: Raw, messages: Raw[], pageId: string, maxAgeHours: number, now: number):
    { skip: string } | { commentId: string; fromId: string; text: string; name: string | null } {
    const list = messages.filter((m) => m && (m.id || m.message_id))
        .map((m) => ({ m, at: parsePancakeTime(m.inserted_at ?? m.created_time) ?? 0, from: String(m.from?.id ?? "") }))
        .sort((a, b) => a.at - b.at);
    if (list.some((x) => x.from === pageId || x.m.is_page || x.m.from?.admin_name)) return { skip: "already_replied" };
    const first = list.find((x) => x.from && x.from !== pageId && !x.m.is_removed);
    if (!first) return { skip: "no_comment" };
    if (now - first.at > maxAgeHours * 3600_000) return { skip: "too_old" };
    if (first.m.is_hidden) return { skip: "hidden" };
    if (first.m.can_reply_privately === false) return { skip: "cannot_reply_privately" };
    const text = String(first.m.original_message ?? "").trim() || htmlToText(String(first.m.message ?? ""));
    if (URL_RE.test(text)) return { skip: "link" };
    return { commentId: String(first.m.id || first.m.message_id), fromId: first.from, text, name: first.m.from?.name || row.from?.name || null };
}

/** Chuỗi bình luận đã xem ở mốc cập nhật này (khỏi đọc lại khi chưa có gì mới) — giữ trong tiến trình. */
export type CommentMemo = Map<string, string>;

/** Quét bình luận mới của MỘT page. Trả số khách đã nhắn riêng được. */
export async function runComments(pageId: string, S: AiSettings, sinceMs: number, deps: CommentDeps, memo: CommentMemo, limit = 10): Promise<number> {
    const now = deps.now();
    // Chỉ gửi khi page đang trả lời thật cho MỌI khách (đang thử trên vài hội thoại thì không đụng bình luận).
    if (!S.takeover.comments || S.mode !== "live" || S.live_test_conversations.length || !withinActiveHours(S.active_hours, now)) return 0;
    const rows = (await deps.chat.listComments(pageId, Math.floor(sinceMs / 1000), Math.floor(now / 1000) + 60))
        .filter((r) => r?.id && r.post_id && String(r.type || "").toUpperCase() === "COMMENT" && String(r.from?.id ?? "") !== pageId
            && memo.get(`${pageId}|${r.id}`) !== String(r.updated_at || ""));
    if (!rows.length) return 0;
    const keyOf = (r: Raw) => `${r.post_id}|${r.from?.id ?? ""}`;
    const seen = await deps.store.commentsSeen(pageId, rows.map(keyOf));
    if (memo.size > 5000) memo.clear();
    let sent = 0;
    // Cũ → mới: bình luận đầu tiên của khách dưới bài được trả lời.
    for (const r of [...rows].reverse()) {
        if (sent >= limit) break;
        const remember = () => memo.set(`${pageId}|${r.id}`, String(r.updated_at || ""));
        if (seen.has(keyOf(r))) { remember(); continue; }
        const pick = pickComment(r, await deps.chat.fetchComments(pageId, String(r.id)), pageId, S.takeover.comment_max_age_hours, now);
        remember();
        if ("skip" in pick) continue;
        const det = detectLanguage(pick.text);
        const privateText = pickByLanguage(S.takeover.comment_private, S, det === "unknown" ? "" : det);
        if (!privateText) continue;
        const c: CommentRow = {
            pageId, postId: String(r.post_id), fromId: String(r.from?.id || pick.fromId), commentId: pick.commentId, conversationId: String(r.id),
            customerName: pick.name, text: truncate(pick.text, 1000), privateText, publicText: pickByLanguage(S.takeover.comment_public, S, det === "unknown" ? "" : det),
        };
        if (!(await deps.store.reserveComment(c))) continue;
        seen.add(keyOf(r));
        const priv = await deps.chat.privateReply(pageId, c.conversationId, { postId: c.postId, messageId: c.commentId, fromId: pick.fromId, text: privateText });
        const status = (x: SendResult) => (x.ok ? "sent" : x.ambiguous ? "unknown" : "failed");
        const pub: SendResult | null = priv.ok && c.publicText ? await deps.chat.replyComment(pageId, c.conversationId, c.commentId, c.publicText) : null;
        await deps.store.finishComment(c, { privateStatus: status(priv), publicStatus: pub ? status(pub) : "skipped", error: priv.error || pub?.error || null });
        if (priv.ok) sent++;
        deps.log?.(`[ai-chatbot] ${pageId} bình luận ${c.commentId}: tin riêng ${status(priv)}${pub ? ` · công khai ${status(pub)}` : ""}${priv.error ? ` (${priv.error})` : ""}`);
    }
    return sent;
}
