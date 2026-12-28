// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — KHÁCH XIN XEM ẢNH mà kiến thức không có gì để trả lời bằng chữ (29/11/2026). Trước đây lượt này chuyển Sale
// ("no_knowledge") dù page đã có ảnh. Nay: gửi một câu ngắn (talpha_rules.json → image_request_messages, theo ngôn ngữ khách) + ảnh
// sản phẩm của page (kể cả ảnh chưa gắn mục — vd ảnh tự học từ tin chào hàng), tối đa `images.max_per_turn`.
// Vẫn đi đủ các chốt của một tin gửi khách: đọc lại hội thoại ngay trước khi gửi (preSend), giãn nhịp page, outbox của lượt,
// ảnh là MỘT tin riêng sau câu chữ (outbox "<lượt>#img"). Chế độ thử: không gửi, nhật ký ghi câu + ảnh ĐỊNH gửi.
// Trả null = không có ảnh / chưa khai câu kèm ảnh → router chuyển Sale như cũ.
// ═══════════════════════════════════════════════════════════════════
import type { Classification, ConversationSnapshot, ConversationState, Decision, PageConfig, Question, RunInput, SendResult, TraceStep } from "./types";
import type { RouterDeps, RouterOutcome } from "./router";
import { canSendLive, type AiSettings } from "./settings";
import type { TurnAnalysis } from "./pos-detect";
import { errText, markUnreadForSale, notifySale, offerImages, pickImages, recordLearning, saveState, sendTurnImages, type TurnBase } from "./router-support";
import { keywordHit, truncate } from "./text";

export type ImageStepCtx = {
    deps: RouterDeps; S: AiSettings; page: PageConfig; pageId: string; conversationId: string; turnId: string;
    state: ConversationState | null; classification: Classification; questions: Question[]; trace: TraceStep[]; base: TurnBase;
    finish: (d: Decision, r: string, extra?: Partial<RunInput>, displayAnswer?: string) => Promise<RouterOutcome>;
    escalate: (reason: string, opts?: { questions?: Question[]; draft?: string | null }) => Promise<RouterOutcome>;
    preSend: (draftAnswer: string, confidence: number | null, qs: Question[]) => Promise<
        { stop: RouterOutcome } | { S2: AiSettings; page2: PageConfig; snap2: ConversationSnapshot; turn2: TurnAnalysis }>;
    pace: (S2: AiSettings) => Promise<RouterOutcome | null>;
    send: (answer: string, qs: Question[], logAnswer?: string) => Promise<{ stop: RouterOutcome } | { sent: SendResult }>;
};

/** Câu soạn sẵn theo ngôn ngữ: ngôn ngữ khách → ngôn ngữ chính của page → tiếng Anh. Không có → "". */
export function pickByLanguage(m: Record<string, string> | undefined, S: Pick<AiSettings, "voice">, language: string | null | undefined): string {
    m = m || {};
    const lang = String(language || "").toLowerCase().slice(0, 2);
    const pageLang = String(S.voice?.language || "").toLowerCase().slice(0, 2);
    return m[lang] || m[pageLang] || m.en || "";
}
/** Câu ngắn gửi kèm ảnh khi khách xin ảnh. */
export const imageCaption = (S: Pick<AiSettings, "image_request_messages" | "voice">, language: string | null | undefined) =>
    pickByLanguage(S.image_request_messages, S, language);

/**
 * Khách CHỈ hỏi chuyện ngoài luồng (giải toán, thời sự, nhờ làm việc khác…) → từ chối khéo bằng câu soạn sẵn theo ngôn ngữ khách
 * (talpha_rules.json → off_topic_messages) — như người của shop, không chuyển Sale, không "đợi em kiểm tra" (29/11/2026, user: "như này thì
 * khách biết AI rep"). Vẫn qua đủ chốt gửi: đọc lại hội thoại, giãn nhịp, outbox; chế độ thử không gửi. Chưa khai câu → null (chuyển Sale như cũ).
 */
export const runOffTopicReply = (c: ImageStepCtx) =>
    runCannedReply(c, pickByLanguage(c.S.off_topic_messages, c.S, c.classification.language), "off_topic", "off_topic");

/** Khách mới chỉ nhắn "hi" mà chưa ai trả lời → chào bằng lời chào của page, không có thì câu mẫu theo ngôn ngữ khách. */
export const runGreetingReply = (c: ImageStepCtx) =>
    runCannedReply(c, c.S.voice.greeting || pickByLanguage(c.S.greeting_messages, c.S, c.classification.language), "greeting", "greeting");

/** Chatbot Sỹ Anh — khách CHỈ gửi ghi âm: nhờ khách nhắn chữ bằng câu soạn sẵn theo ngôn ngữ khách (talpha_rules.json → voice_note_messages). */
export const runVoiceNoteReply = (c: ImageStepCtx) =>
    runCannedReply(c, pickByLanguage(c.S.voice_note_messages, c.S, c.classification.language), "voice_note", "general");

/** Gửi một câu soạn sẵn (không gọi AI). Câu rỗng → null (nơi gọi xử lý như chưa khai câu). */
async function runCannedReply(c: ImageStepCtx, text: string, reason: string, intent: string): Promise<RouterOutcome | null> {
    if (!text) return null;
    c.trace.push({ step: reason, ok: true, detail: c.questions.map((q) => q.text).join(" · ").slice(0, 200) });
    const pre = await c.preSend(text, null, c.questions);
    if ("stop" in pre) return pre.stop;
    const { S2, page2 } = pre;
    const remember = (replied: boolean) => saveState(c.deps, c.pageId, c.conversationId, c.state,
        { language: c.classification.language, products: [], intent, replied });
    if (!canSendLive(S2, c.conversationId)) {
        await remember(false);
        return c.finish("shadow", S2.mode === "live" ? "not_in_live_test_list" : "shadow_mode", { answer: text });
    }
    if (!page2.canSend) return c.escalate("no_page_token", { questions: c.questions, draft: text });
    const paced = await c.pace(S2);
    if (paced) return paced;
    const delivered = await c.send(text, c.questions);
    if ("stop" in delivered) return delivered.stop;
    const tag: { ok: boolean; error?: string; skipped?: boolean } = await c.deps.chat.addTag(c.pageId, c.conversationId, S2.tag_answered).catch((e) => ({ ok: false, error: errText(e) }));
    c.trace.push({ step: "tag", ok: tag.ok, detail: tag.skipped ? tag.error : tag.ok ? S2.tag_answered : tag.error });
    await remember(true);
    return c.finish("answered", reason, {
        answer: text, sentMessageId: delivered.sent.messageId || null,
        tagStatus: tag.skipped ? "skipped: page chưa tạo tag" : tag.ok ? "ok" : `failed: ${truncate(tag.error || "", 120)}`,
    });
}

export async function runImageReply(c: ImageStepCtx): Promise<RouterOutcome | null> {
    const { deps, S, page, pageId, conversationId, trace } = c;
    const offered = offerImages(await deps.store.pageImages(pageId), [], "never", false, true);
    const images = pickImages({ usedSourceIds: [], imageIds: [] }, offered, S.images.max_per_turn, true);
    const caption = imageCaption(S, c.classification.language);
    if (!images.length || !caption) return null;
    const ids = images.map((im) => im.id);
    trace.push({ step: "images", ok: true, detail: `khách xin xem ảnh — gửi ${ids.map((id) => `#${id}`).join(", ")} (kiến thức không có gì để trả lời bằng chữ)` });
    // Câu hỏi KHÁC ngoài chuyện xin ảnh mà chưa có dữ liệu → vẫn gửi ảnh, phần còn lại ghi AI Learning + báo Sale.
    const rest = c.questions.length > 1 ? c.questions.filter((q) => keywordHit(q.text, S.image_request_keywords) === null) : [];

    const pre = await c.preSend(caption, null, c.questions);
    if ("stop" in pre) return pre.stop;
    const { S2, page2, snap2, turn2 } = pre;
    const remember = (replied: boolean) => saveState(deps, pageId, conversationId, c.state,
        { language: c.classification.language, products: [], intent: c.classification.primaryIntent, replied });
    if (!canSendLive(S2, conversationId)) {
        if (rest.length) await recordLearning(deps, c.base, page, rest, c.classification, "answered_partial");
        await remember(false);
        return c.finish("shadow", S2.mode === "live" ? "not_in_live_test_list" : "shadow_mode", { answer: caption, imageIds: ids });
    }
    if (!page2.canSend) return c.escalate("no_page_token", { questions: c.questions, draft: caption });
    const paced = await c.pace(S2);
    if (paced) return paced;
    const delivered = await c.send(caption, c.questions);
    if ("stop" in delivered) return delivered.stop;
    const sentIds = await sendTurnImages(deps, pageId, conversationId, c.turnId, ids, trace);
    const tag: { ok: boolean; error?: string; skipped?: boolean } = await deps.chat.addTag(pageId, conversationId, S2.tag_answered).catch((e) => ({ ok: false, error: errText(e) }));
    trace.push({ step: "tag", ok: tag.ok, detail: tag.skipped ? tag.error : tag.ok ? S2.tag_answered : tag.error });
    await remember(true);
    // Còn câu chưa trả lời, hoặc ảnh gửi lỗi (khách đã nhận câu "em gửi ảnh" mà không có ảnh) → Sale vào giúp.
    const failed = !sentIds.length;
    if (rest.length || failed) {
        if (rest.length) await recordLearning(deps, c.base, page, rest, c.classification, "answered_partial");
        const helpTag = await deps.chat.addTag(pageId, conversationId, S2.tag_needs_help).catch((e) => ({ ok: false, error: errText(e) }));
        trace.push({ step: "tag_needs_help", ok: helpTag.ok, detail: helpTag.ok ? S2.tag_needs_help : helpTag.error });
        await notifySale(deps, S2, page, snap2, turn2, c.base, "answered_partial",
            [failed ? "gửi ảnh lỗi — khách chưa nhận được ảnh" : "", ...rest.map((q) => q.text)].filter(Boolean).join(" · "), trace);
        await markUnreadForSale(deps, S2, c.base, trace);
    }
    return c.finish("answered", rest.length || failed ? "answered_partial" : "answered_images", {
        answer: caption, sentMessageId: delivered.sent.messageId || null, imageIds: sentIds,
        tagStatus: tag.skipped ? "skipped: page chưa tạo tag" : tag.ok ? "ok" : `failed: ${truncate(tag.error || "", 120)}`,
    });
}
