// ═══════════════════════════════════════════════════════════════════
// LUẬT BÁN HÀNG (THUẦN, có test): giọng sale trong câu trả lời, nhận ra lời kết không cần đáp, lời do dự / từ chối sau khi nghe
// giá, cụm dễ bịa (xuất xứ, showroom, chứng nhận…), chỗ trống "#{FULL_NAME}" trong câu mẫu Pancake.
// ═══════════════════════════════════════════════════════════════════
import type { ChatMessage, Classification, KbEntry, Question, RetrievedItem } from "./types";
import { forbiddenTopicHit } from "./page-settings";
import { extractNumbers, normalizeText } from "./text";

/** Cách một sale COD giỏi nhắn tin — nối vào lời nhắc sinh câu trả lời khi `selling_style` bật. */
export const SELLING_RULES = [
    "Answer exactly what was asked FIRST, in the first sentence. Then, if natural, one short helpful detail.",
    "Keep it to 1-2 short sentences (3 at most, normally under 250 characters). Plain chat text: no bullet lists, no headings, no bold.",
    "State a price only when the customer asks for it, is choosing a pack, or the question cannot be answered without it.",
    "Copy pack / combo prices exactly as written. Never multiply, add or derive a price: if the customer wants a quantity that has no listed price, put that question in \"unanswered\". \"set 2\", \"combo 2\", \"option 2\" usually mean the pack number in the shop's list, not a quantity.",
    "Mention cash on delivery, returns or inspection at most once in the conversation, and only if <knowledge> says so.",
    "End with exactly ONE short question that moves the customer toward buying (which pack, which colour / size, where to deliver) — skip it if the customer only needed a fact after ordering, or if the shop's last message already asked the same thing.",
    "Use the customer's name at most once, only in the first reply.",
];

/** Đáp lại lời do dự / từ chối: thừa nhận → MỘT lý do có thật → một câu hỏi nhẹ. `round` tính từ 1. */
export function objectionRules(round: number): string[] {
    return [
        "The customer heard the price and is hesitating or declining. This is not a question: never put it in \"unanswered\".",
        "First acknowledge it warmly in a few words. Then give exactly ONE concrete reason from <knowledge> that fits what they said (a smaller or better-value pack, what is included, pay on delivery, return policy, real feedback). Then one light question, e.g. whether the smaller pack would suit them.",
        "No pressure, no guilt, no fake urgency. Never invent a discount, gift, stock level or deadline.",
        ...(round > 1 ? ["You already tried once in <history>: use a DIFFERENT reason, be shorter, and make it easy for them to say they will think about it."] : []),
    ];
}

/** Tin chỉ gồm lời kết ("ok po", "cảm ơn shop", 👍) — chữ khác ngoài danh sách thì không phải. */
export function isClosingOnly(text: string, phrases: string[]): boolean {
    if (!phrases.length || !String(text).trim() || /[?？؟]/.test(text)) return false;
    let rest = ` ${normalizeText(text)} `;
    if (/[0-9]/.test(rest)) return false;
    for (const p of [...phrases].sort((a, b) => b.length - a.length)) {
        const k = normalizeText(p);
        if (!k) continue;
        rest = /^[a-z ]+$/.test(k) ? rest.split(` ${k} `).join("  ") : rest.split(k).join(" ");
    }
    return !rest.replace(/[^\p{L}\p{N}]/gu, "").length;
}

/** Tin gần nhất phía shop có đang hỏi khách không (khách "ok" lúc đó là CÂU TRẢ LỜI, không phải lời kết). */
export function shopJustAsked(prior: ChatMessage[]): boolean {
    const last = [...prior].reverse().find((m) => m.kind !== "customer" && m.kind !== "system" && m.text);
    return !!last && /[?？؟]/.test(last.text);
}

const CURRENCY = /[₱$€£¥₫฿]|\b(php|vnd|vnđ|twd|ntd|nt|sgd|aed|sar|jpy|usd|dhs|idr|thb|peso|pesos|dirham|dirhams|riyal|đồng|yen)\b|元|円|درهم|ريال|\d\s?(k|đ)\b/i;
/** Khách đã nghe giá chưa: tin phía shop có số tiền, hoặc có ảnh (bảng giá thường gửi bằng ảnh). */
export function priceWasShown(prior: ChatMessage[]): boolean {
    return prior.some((m) => m.kind !== "customer" && m.kind !== "system"
        && (m.hasAttachment || (CURRENCY.test(m.text) && extractNumbers(m.text).some((n) => Number(n) >= 5))));
}

/**
 * "Mắc quá", "để suy nghĩ đã" chỉ là TỪ CHỐI khi khách đã nghe giá. Chưa nghe giá thì đó là câu hỏi thường ("giá sao?") → đổi ý định
 * thành `price`/`general` cho đường trả lời bình thường.
 */
export function settleObjection(c: Classification, prior: ChatMessage[]): { classification: Classification; objection: boolean } {
    const has = c.primaryIntent === "objection" || c.questions.some((q) => q.intent === "objection");
    if (!has) return { classification: c, objection: false };
    if (priceWasShown(prior)) return { classification: { ...c, primaryIntent: "objection" }, objection: true };
    const plain = (i: Question["intent"]): Question["intent"] => (i === "objection" ? "general" : i);
    return { classification: { ...c, primaryIntent: plain(c.primaryIntent), questions: c.questions.map((q) => ({ ...q, intent: plain(q.intent) })) }, objection: false };
}

/** Điểm tối thiểu gán cho kiến thức dùng để thuyết phục: lời "mắc quá" không khớp chữ nào trong kho nên không chấm theo chữ được. */
const OBJECTION_SCORE = 0.6;
/** Kiến thức để thuyết phục: sản phẩm đang bàn + mục tìm được (ưu đãi, đổi trả, COD). Không có gì → []. */
export function objectionKnowledge(found: RetrievedItem[], candidates: KbEntry[], lastProducts: number[], topK: number): RetrievedItem[] {
    const out = new Map(found.map((it) => [it.entry.id, { ...it, score: Math.max(it.score, OBJECTION_SCORE) }]));
    for (const id of lastProducts) {
        const entry = candidates.find((e) => e.id === id);
        if (entry && !out.has(id)) out.set(id, { entry, score: OBJECTION_SCORE, stalePrice: false, matchedTerms: [] });
    }
    return [...out.values()].slice(0, topK);
}

/** Cụm hay bị bịa: câu trả lời có mà kiến thức không có → cụm đó (chặn). */
export function ungroundedClaim(answer: string, source: string, phrases: string[]): string | null {
    return phrases.find((p) => forbiddenTopicHit(answer, [p]) && !forbiddenTopicHit(source, [p])) ?? null;
}

/** Bỏ chỗ trống của câu mẫu Pancake / Botcake ("#{FULL_NAME}", "{{first_name}}") — không bao giờ gửi nguyên ra khách. */
export function stripPlaceholders(s: string): string {
    return String(s || "").replace(/#\{[^{}\n]{0,40}\}|\{\{[^{}\n]{0,40}\}\}/g, "").replace(/[ \t]+([,.!?…])/g, "$1").replace(/[ \t]{2,}/g, " ");
}
