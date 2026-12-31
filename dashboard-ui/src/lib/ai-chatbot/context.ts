// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — ngữ cảnh hội thoại gửi cho model (THUẦN, có test). Không gửi cả lịch sử: N tin gần nhất trong ngân sách
// ký tự, mỗi tin cắt ngắn, SĐT / email đã che. Tin phía page (sale, POS, AI) gộp nhãn "Shop".
// ═══════════════════════════════════════════════════════════════════
import type { ChatMessage } from "./types";
import { redactPii, truncate } from "./text";
import { isStickerMessage } from "./pos-detect";
import { imageNote } from "./image-read";

/** Tin không chữ: sticker / like ghi "[sticker]" (khách thả cảm xúc — AI đáp ngắn), còn lại "[ảnh/tệp]". */
const noTextLabel = (m: ChatMessage) => (isStickerMessage(m) ? "[sticker]" : m.hasAttachment ? "[ảnh/tệp]" : "");

/** Chữ tin + chữ máy đọc từ ảnh (image-read.ts, 31/12/2026); không có gì → nhãn tin không chữ. */
function messageBody(m: ChatMessage, max: number, redact: boolean): string {
    const text = m.text ? truncate((redact ? redactPii(m.text) : m.text).replace(/\s+/g, " ").trim(), max) : "";
    return [text, imageNote(m, redact)].filter(Boolean).join(" ") || noTextLabel(m);
}

const PER_MESSAGE_CHARS = 600;

/** Các dòng "Khách: …" / "Shop: …" của lịch sử TRƯỚC lượt hiện tại — mới nhất được giữ khi vượt ngân sách. */
/** `redact` = false: giữ chữ thật (SĐT…) — chỉ dùng cho tin báo Sale nội bộ (Telegram); lời nhắc AI luôn dùng bản đã che. */
export function historyLines(prior: ChatMessage[], maxMessages: number, maxChars: number, redact = true): string[] {
    const out: string[] = [];
    let used = 0;
    for (let i = prior.length - 1; i >= 0 && out.length < maxMessages; i--) {
        const m = prior[i];
        const body = messageBody(m, PER_MESSAGE_CHARS, redact);
        if (!body) continue;
        const line = `${m.kind === "customer" ? "Khách" : "Shop"}: ${body}`;
        if (used + line.length > maxChars) break;
        out.unshift(line);
        used += line.length;
    }
    return out;
}

/** Chữ lượt khách hiện tại (đã che PII), mỗi tin một dòng. */
export function turnLines(turn: ChatMessage[]): string[] {
    return turn.map((m) => {
        const text = m.text ? truncate(redactPii(m.text).trim(), 1500) : "";
        return [text, imageNote(m)].filter(Boolean).join("\n") || noTextLabel(m);
    }).filter(Boolean);
}
