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

/**
 * Đáp lại lời do dự / trì hoãn / từ chối theo luật chat của chủ shop (28/12/2026): GIỮ lời mời, mỗi lượt một góc khác — lượt 1 trả lời đúng
 * nỗi lo, lượt giữa đưa phản hồi khách thật, lượt cuối hỏi thật lòng khách còn lo điều gì. Không "cứ từ từ / khi nào cần thì nhắn".
 * `round` tính từ 1, `maxRounds` = objection_max_rounds (quá số này router chuyển Sale, không gọi tới đây). Chỉ lối Chatbot Sỹ Anh có lượt
 * thuyết phục (router.ts: `settled.objection && syAnh`) nên page khác không đọc các câu này.
 */
export function objectionRules(round: number, maxRounds = 3): string[] {
    const last = round >= maxRounds;
    return [
        "The customer is hesitating, postponing or declining (too expensive, will think about it, must ask someone, no money now, later, \"no thanks\", or a thank-you / goodbye right after refusing). This is not a question: never put it in \"unanswered\".",
        "Keep the offer open. In 1-2 short sentences: answer exactly the worry they named with ONE concrete fact from <knowledge> or the shop owner's rules, then ONE short question that makes the next step easy. The shop owner's rules say what you may offer in this situation (which pack, delivery on a later day, when a lower price is allowed): follow them.",
        "Never tell them to take their time, that there is no rush, to come back whenever they are ready, or to message you later, and never agree that they should not buy. Do not paste the price list again unless they ask for it.",
        "No guilt, no pressure words. Never invent a discount, gift, stock level or deadline: say only what <knowledge> or the shop owner's rules give.",
        "If they sound annoyed (stop, spam, too many messages): open with one short apology, be softer, and use a different angle.",
        round <= 1 ? "This is your first try: answer the worry and keep the current offer."
            : last ? `This is your LAST try (${round} of ${maxRounds}): do not repeat earlier reasons. Ask sincerely what is really holding them back, so you can help with exactly that. If their worry is the price and the shop owner's rules allow a lower price at this point, offer it exactly as written there.`
                : `This is try ${round} of ${maxRounds}: use a DIFFERENT angle from the ones already in <history>, and be shorter. If <images> lists a customer feedback photo, attach one and say in a few words what real customers noticed.`,
    ];
}

// Lời cảm ơn / chào tạm biệt (khách vừa từ chối xong mà gõ thế này = vẫn đang từ chối) · lời đồng ý (thì KHÔNG phải từ chối).
const GOODBYE_RE = /thank|thanks|thx|salamat|god bless|bye|next time|maybe later|shukran|terima kasih|makasih|cảm ơn|cam on|شكرا|مع السلامة|谢谢|謝謝|ありがとう|감사/i;
const AGREE_RE = /(^|[^\p{L}])(ok|okay|okey|oki|yes|yep|yeah|sige|opo|oo|sure|go|order|buy|take|kukunin|g|deal|نعم|تمام|好|はい|vâng|dạ|được)([^\p{L}]|$)/iu;

/**
 * Chatbot Sỹ Anh — luật chat của chủ shop (28/12/2026): khách nói "không mua nữa" (ý định `decline`), hoặc cảm ơn / chào tạm biệt NGAY SAU
 * lượt bot vừa thuyết phục ("Salamat, God bless"), cũng là TỪ CHỐI → thuyết phục tiếp khi còn lượt. Chỉ khi khách đã nghe giá. "Ok po",
 * "yes" là đồng ý — không tính. `lastIntent` = ý định lượt bot trả lời gần nhất (ai_bot_conversations.last_intent).
 */
export function refusalAsObjection(c: Classification, prior: ChatMessage[], lastIntent: string | null | undefined, customerText: string):
    { classification: Classification; objection: boolean } {
    const declined = c.primaryIntent === "decline" || c.questions.some((q) => q.intent === "decline");
    const greetingOnly = c.primaryIntent === "greeting" && c.questions.every((q) => q.intent === "greeting");
    const goodbye = lastIntent === "objection" && greetingOnly && GOODBYE_RE.test(customerText) && !AGREE_RE.test(customerText);
    if ((!declined && !goodbye) || !priceWasShown(prior)) return { classification: c, objection: false };
    const to = (i: Question["intent"]): Question["intent"] => (i === "decline" || (goodbye && i === "greeting") ? "objection" : i);
    const questions = c.questions.length ? c.questions.map((q) => ({ ...q, intent: to(q.intent) })) : [{ text: customerText, intent: "objection" as const }];
    return { classification: { ...c, primaryIntent: "objection", questions }, objection: true };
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
