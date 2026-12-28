// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — phụ trợ của Message Router (THUẦN như router.ts — chỉ nói chuyện qua các cổng). Tách khỏi router.ts 29/11/2026
// (file > 500 dòng): đọc hội thoại + nhận tin của chính module, chốt Sale, gọi model đọc JSON, truy vấn theo câu hỏi, ảnh (đưa /
// chọn / gửi), chuyển Sale (câu báo khách, tag, Learning, Telegram, tạm dừng).
// ═══════════════════════════════════════════════════════════════════
import type {
    AiChatResult, ChatMessage, Classification, ConversationSnapshot, Decision, EscalationPayload, GeneratedAnswer, KbImage,
    LaterOrder, PageConfig, Question, ReservationInput, RetrievedItem, RouterStore, RunInput, TraceStep,
} from "./types";
import type { RouterDeps, RouterOutcome } from "./router";
import { canSendLive, type AiSettings } from "./settings";
import { applyPageSettings, handoffText } from "./page-settings";
import { analyzeTurn, pauseTagHit, type TurnAnalysis } from "./pos-detect";
import { historyLines } from "./context";
import { LEARNABLE_REASONS, reasonLabel } from "./reasons";
import { extractPhones, redactPii, tokenize, truncate } from "./text";
import { phoneFromTexts } from "./order-phone";
import { validCallbackDate } from "./order-rules";
import { compactText } from "./pancake-parse";

export const MIN = 60_000;

export type Usage = { provider: string | null; model: string | null; inputTokens: number; outputTokens: number; costUsd: number };
export type TurnBase = { jobId: number | null; pageId: string; conversationId: string; turnMessageId: string; market: string | null; customerText: string };

export const round3 = (n: number) => Math.round(n * 1000) / 1000;

export function errText(e: unknown): string {
    return e instanceof Error ? e.message : String(e);
}

/** Tin chỉ-ảnh của module hiện trong Pancake cách lúc gửi tối đa chừng này (id Pancake trả lúc gửi có thể khác id trong hội thoại). */
const OWN_IMAGE_WINDOW_MS = 5 * MIN;

/**
 * Đọc hội thoại + đánh dấu tin của chính module là ai_self: id có trong outbox; tin "bot khác" cùng chữ với tin module đã gửi;
 * tin CHỈ ẢNH gửi qua Public API sát giờ module gửi ảnh (outbox "<lượt>#img") — ngoài khoảng đó vẫn là bot khác.
 */
export async function readSnapshot(deps: RouterDeps, pageId: string, conversationId: string, fresh: boolean, sinceMs: number, hintMs?: number, untilMs?: number): Promise<ConversationSnapshot> {
    const [snap, own, ownTexts, imageTimes] = await Promise.all([
        deps.chat.fetchConversation(pageId, conversationId, { fresh, sinceMs, ...(hintMs ? { hintMs } : {}), ...(untilMs ? { untilMs } : {}) }),
        deps.store.ownSentMessageIds(pageId, conversationId),
        deps.store.ownSentTexts(pageId, conversationId),
        deps.store.ownImageSendTimes(pageId, conversationId),
    ]);
    // Tin riêng trả lời bình luận (comments.ts) = lời mời tự động, không phải bot khác và cũng chưa phải lời chào hàng.
    const invites = new Set(Object.values(deps.settings().takeover.comment_private).map(compactText));
    const ownImage = (m: ChatMessage) => !compactText(m.text) && !!m.hasAttachment && imageTimes.some((t) => Math.abs(m.at - t) <= OWN_IMAGE_WINDOW_MS);
    const mine = (m: ChatMessage) => m.kind !== "customer" && (own.has(m.id)
        || (m.kind === "other_bot" && (ownTexts.has(compactText(m.text)) || ownImage(m))));
    return { ...snap, messages: snap.messages.map((m): ChatMessage => (mine(m) ? { ...m, kind: "ai_self" } : m.kind === "other_bot" && invites.has(compactText(m.text)) ? { ...m, kind: "system" } : m)) };
}

/** Lý do chuyển Sale do câu của CHÍNH AI hỏng (không phải khách đòi người) — dừng ngắn (doEscalate), tin khách sau đó chờ hết dừng rồi xét. */
export const SELF_FAILURE: ReadonlySet<string> = new Set(["answer_rejected", "low_confidence", "no_knowledge", "no_knowledge_partial", "ai_error", "generation_invalid",
    // Khách gửi ảnh / ghi âm: AI không đọc được nhưng câu chữ ngay sau đó ("I would like 1 set") thì trả lời được — chỉ dừng ngắn.
    "non_text"]);

/** Sale đang xử lý / AI tạm dừng → mã lý do; không gì → null. */
export async function saleGuards(deps: RouterDeps, S: AiSettings, pageId: string, conversationId: string,
    snap: ConversationSnapshot, turn: TurnAnalysis, now: number, ignoreHumanBefore = 0): Promise<string | null> {
    const state = await deps.store.getConversationState(pageId, conversationId);
    if (state?.pausedUntil && state.pausedUntil > now) return `paused:${state.pausedReason || "manual"}`;
    if (S.respect_dashboard_assignment && await deps.store.isAssignedOnDashboard(pageId, conversationId)) return "sale_assigned_dashboard";
    const tag = pauseTagHit(snap.conversation?.tags || [], S.pause_tags);
    if (tag) return `pause_tag:${tag}`;
    if (S.respect_pancake_assignee && (snap.conversation?.assigneeIds.length || 0) > 0) return "sale_assigned_pancake";
    // "Xét lại ngay" (ignoreHumanBefore = lúc bấm): người bấm đã giao hội thoại cho AI — tin Sale CÓ TỪ TRƯỚC không chặn nữa (21/12/2026: khách
    // Nurise gửi tên / SĐT / địa chỉ 23 phút sau một tin Sale, AI im "sale_active"); Sale nhắn thêm sau lúc bấm thì vẫn nhường Sale.
    // Sale vừa nhắn: chờ Sale trả lời tin khách `sale_reply_wait_minutes` phút; quá mà chưa ai trả lời thì AI trả lời (Tuân 21/12/2026: "nếu sale nhắn
    // sau 5p mà chưa rep thì bot rep luôn") — router hẹn chạy lại đúng lúc hết chờ. Sale trả lời trong lúc chờ → lượt thành "đã có người trả lời".
    if (turn.lastHumanAt && turn.lastHumanAt > ignoreHumanBefore && now - turn.lastHumanAt < S.sale_quiet_minutes * MIN
        && now - (turn.lastCustomerAt ?? now) < S.sale_reply_wait_minutes * MIN) return "sale_active";
    // Bot KHÁC (gửi qua Public API — vd bot AI Sale cũ) đang trả lời hội thoại này → né, và đánh dấu page.
    if (turn.lastOtherBotAt && now - turn.lastOtherBotAt < S.other_bot_quiet_hours * 3600_000) {
        await deps.store.markOtherBot(pageId);
        return "other_bot_active";
    }
    return null;
}

/** Gọi model, đọc JSON; JSON hỏng → gọi lại MỘT lần nhắc trả JSON đúng. Cộng token / tiền vào `usage`. */
export async function callJson<T>(deps: RouterDeps, usage: Usage, purpose: "classify" | "generate", system: string, user: string,
    maxTokens: number, temperature: number, parse: (t: string) => T | null): Promise<T | null> {
    const messages: { role: "user" | "assistant"; content: string }[] = [{ role: "user", content: user }];
    for (let i = 0; i < 2; i++) {
        const r: AiChatResult = await deps.ai.chat({ purpose, system, messages, json: true, temperature, maxTokens });
        usage.provider = r.provider;
        usage.model = r.model;
        usage.inputTokens += r.inputTokens;
        usage.outputTokens += r.outputTokens;
        usage.costUsd += r.costUsd;
        const parsed = parse(r.text);
        if (parsed) return parsed;
        messages.push({ role: "assistant", content: truncate(r.text, 2000) });
        messages.push({ role: "user", content: "That was not valid JSON for the required schema. Reply again with ONLY the JSON object." });
    }
    return null;
}

const PRODUCT_INTENTS = new Set(["product_info", "product_usage", "product_comparison", "warranty", "promotion"]);

/**
 * Truy vấn tìm kiếm của MỘT câu hỏi: câu hỏi + truy vấn riêng model viết cho nó. Truy vấn / tên SP cấp lượt chỉ dùng khi
 * lượt có một câu hỏi, hoặc khi liên quan tới câu này — kẻo câu "có ship không?" mượn truy vấn về sản phẩm của câu bên
 * cạnh mà "khớp" kiến thức không trả lời nó.
 */
export function questionQueries(q: Question, cls: Classification, questionCount: number): string[] {
    const own = q.queries || [];
    if (questionCount <= 1) return [q.text, ...own, ...cls.searchQueries, ...cls.productMentions];
    const qTokens = new Set(tokenize(`${q.text} ${own.join(" ")}`));
    const related = (s: string) => tokenize(s).some((t) => qTokens.has(t));
    return [
        q.text, ...own,
        ...cls.searchQueries.filter(related),
        ...(PRODUCT_INTENTS.has(q.intent) ? cls.productMentions : cls.productMentions.filter(related)),
    ];
}

/** Gộp mục truy xuất của nhiều câu hỏi: giữ điểm cao nhất mỗi mục, top-k. */
export function mergeRetrieved(items: RetrievedItem[], topK: number): RetrievedItem[] {
    const best = new Map<number, RetrievedItem>();
    for (const it of items) {
        const cur = best.get(it.entry.id);
        if (!cur || it.score > cur.score) best.set(it.entry.id, it);
    }
    return [...best.values()].sort((a, b) => b.score - a.score).slice(0, topK);
}

// ─── Ảnh ───────────────────────────────────────────────────────────

/**
 * Ảnh đưa model chọn (thứ tự ưu tiên):
 *   1. Ảnh sản phẩm GẮN mục kiến thức vừa truy xuất.
 *   2. Khách XIN XEM ẢNH (`wantsImages` — cụm ở talpha_rules.json → image_request_keywords): mọi ảnh sản phẩm còn lại của page — ảnh
 *      CHƯA gắn mục (ảnh chung của page, vd ảnh tự học từ tin chào hàng) trước, rồi ảnh gắn mục khác.
 *   3. Ảnh phản hồi của khách (không gắn = ảnh chung của page) theo luật page — "when_doubt" chỉ khi câu khách có cụm nghi ngờ / hỏi
 *      review (`doubt`, cụm ở feedback_doubt_keywords).
 * Ảnh từ hồ sơ sản phẩm (fromProfile) là của cả nước, page này có thể không bán món đó → chỉ theo đường 1.
 * Ảnh sản phẩm chưa gắn mục KHÔNG tự gửi theo ngữ cảnh (không biết ảnh nói về gì) — chỉ khi khách xin ảnh.
 */
export function offerImages(all: KbImage[], merged: RetrievedItem[], feedback: "never" | "when_doubt" | "always", doubt: boolean, wantsImages = false): KbImage[] {
    const ids = new Set(merged.map((it) => it.entry.id));
    const feedbackOk = feedback === "always" || (feedback === "when_doubt" && doubt);
    const product = all.filter((im) => im.kind === "product");
    const linked = product.filter((im) => im.entryId !== null && ids.has(im.entryId));
    const general = wantsImages ? [...product.filter((im) => im.entryId === null), ...product.filter((im) => im.entryId !== null && !ids.has(im.entryId) && !im.fromProfile)] : [];
    const fb = all.filter((im) => im.kind === "feedback" && feedbackOk && (im.entryId === null || ids.has(im.entryId)));
    return [...linked, ...general, ...fb].slice(0, 24);
}

/**
 * Ảnh model chọn → ảnh được gửi: chỉ trong danh sách đã đưa, tối đa `max`. Ảnh sản phẩm gắn mục phải thuộc mục câu trả lời DÙNG —
 * trừ khi khách xin xem ảnh. Khách XIN ẢNH mà model không chọn ảnh sản phẩm nào → code tự lấy các ảnh sản phẩm đã đưa (gửi ảnh
 * không phụ thuộc model có nhớ đính kèm hay không).
 */
export function pickImages(gen: Pick<GeneratedAnswer, "usedSourceIds" | "imageIds">, offered: KbImage[], max: number, wantsImages = false): KbImage[] {
    const used = new Set(gen.usedSourceIds);
    let picked = gen.imageIds
        .map((id) => offered.find((o) => o.id === id))
        .filter((im): im is KbImage => !!im && (im.kind === "feedback" || wantsImages || (im.entryId !== null && used.has(im.entryId))));
    if (wantsImages && !picked.some((im) => im.kind === "product")) picked = [...offered.filter((im) => im.kind === "product"), ...picked];
    return [...new Map(picked.map((im) => [im.id, im])).values()].slice(0, Math.max(0, max));
}

/** Gửi ảnh của lượt (giữ chỗ "<lượt>#img"). Trả id ảnh đã gửi được. */
export async function sendTurnImages(deps: RouterDeps, pageId: string, conversationId: string, turnId: string, ids: number[], trace: TraceStep[],
    key = `${turnId}#img`): Promise<number[]> {
    // Khoá outbox phải tận cùng "#img" (store → ownImageSendTimes nhận tin chỉ-ảnh của module theo đuôi này).
    try {
        const files = await deps.store.imageFiles(ids);
        if (!files.length) { trace.push({ step: "send_images", ok: false, detail: "ảnh đã bị xoá / tắt" }); return []; }
        if (!(await deps.store.reserveOutbox(pageId, conversationId, key, `[ảnh ${files.map((f) => `#${f.id}`).join(", ")}]`))) return [];
        const r = await deps.chat.sendImages(pageId, conversationId, files);
        await deps.store.finishOutbox(pageId, conversationId, key, r.ok ? "sent" : r.ambiguous ? "unknown" : "failed", r.messageId || null, r.error || null);
        trace.push({ step: "send_images", ok: r.ok, detail: r.ok ? `${files.length} ảnh` : r.error });
        return r.ok ? files.map((f) => f.id) : [];
    } catch (e) {
        trace.push({ step: "send_images", ok: false, detail: errText(e) });
        return [];
    }
}

/**
 * Khách chỉ cảm ơn / chào GIỮA cuộc chat (22/12/2026 — Bernadeth Casinova "Thanks Po Maam" sau bảng giá + câu hỏi số bộ, AI bỏ qua
 * vì "chỉ chào hỏi", khách trôi; Tuân: "sao không rep khách này tiếp"): chat theo sản phẩm thì AI đáp MỘT câu ngắn giữ nhịp về đơn, như
 * khi khách thả sticker. Không đáp khi: lượt đầu (tin chào đã đủ) · lượt AI trước cũng là đáp câu cảm ơn (không cảm ơn qua lại mãi) ·
 * khách đã gửi SĐT hoặc đã hẹn mua sau (chốt xong — câu cảm ơn là lời kết).
 */
export function thanksNudgeOk(o: {
    focus: boolean; greeted: boolean; intents: string[]; lastIntent: string | null | undefined; reserved: boolean; customerTexts: string[];
    /** Đọc lại đơn bật (readback.ts): đơn XONG = shop đã gửi tin đọc lại (`readbackSent`), không phải "khách đã gửi SĐT". */
    readback?: boolean; readbackSent?: boolean;
}): boolean {
    if (!o.focus || o.greeted || o.reserved || !o.intents.length || !o.intents.every((i) => i === "greeting")) return false;
    // Lượt AI trước là đáp câu cảm ơn, hoặc khách vừa báo không cần nữa (AI đã chào kết) → "ok thanks" sau đó không kéo về đơn.
    if (o.lastIntent === "greeting" || o.lastIntent === "decline") return false;
    // Có SĐT mà đơn chưa đủ (thiếu địa chỉ / số set…) → "ok" vẫn được hỏi tiếp phần thiếu (Tuân 28/12/2026: "đơn chưa chốt xong mà ok thì
    // vẫn cần hỏi lại"); đã đọc lại đơn thì thôi (tin đọc lại đang chờ khách trả lời: router lo riêng).
    if (o.readback) return !o.readbackSent && o.lastIntent !== "order_confirmed";
    return !o.customerTexts.some((t) => redactPii(t).includes("[sđt]"));
}

// ─── Trạng thái, Learning, Telegram ────────────────────────────────

export async function saveState(deps: RouterDeps, pageId: string, conversationId: string,
    prev: Awaited<ReturnType<RouterStore["getConversationState"]>>,
    u: { language: string; products: number[]; intent: string; replied: boolean }) {
    // Cột tạm dừng KHÔNG ghi ở đây (store bỏ qua) — tạm dừng đi qua store.pauseConversation.
    await deps.store.saveConversationState({
        pageId, conversationId,
        pausedUntil: prev?.pausedUntil ?? null,
        pausedReason: prev?.pausedReason ?? null,
        language: u.language || prev?.language || null,
        lastProducts: u.products.length ? u.products : prev?.lastProducts || [],
        lastIntent: u.intent || prev?.lastIntent || null,
        lastAiReplyAt: u.replied ? deps.now() : prev?.lastAiReplyAt ?? null,
    });
}

export async function recordLearning(deps: RouterDeps, base: { pageId: string; conversationId: string; turnMessageId: string; market: string | null; customerText: string },
    page: PageConfig, questions: Question[], cls: Classification | null, reason: string): Promise<void> {
    const qs = questions.length ? questions : [{ text: base.customerText, intent: cls?.primaryIntent || "unknown" } as Question];
    for (const q of qs.slice(0, 5)) {
        try {
            await deps.store.recordUnanswered({
                pageId: page.pageId, market: page.market, conversationId: base.conversationId, messageId: base.turnMessageId,
                text: truncate(redactPii(q.text), 500), intent: q.intent, language: cls?.language || null, reason, runId: null,
            });
        } catch (e) { deps.log?.(`[ai-chatbot] ghi AI Learning lỗi: ${errText(e)}`); }
    }
}

/**
 * Đánh dấu hội thoại CHƯA ĐỌC để Sale thấy nó nổi đầu hộp thư Pancake (`handoff_mark_unread`). Gọi SAU khi đã gửi tin cho khách
 * (gửi tin làm hội thoại thành đã đọc). Dùng khi chuyển Sale và khi AI chỉ trả lời được MỘT PHẦN — câu "team sẽ báo bạn" phải có
 * người thật thấy (21/12/2026: test page Marikit, Telegram tắt thì không ai biết khách còn chờ).
 * Gộp với Chatbot Sỹ Anh (26/12/2026): hai cài đặt cùng việc — `handoff_mark_unread` (AI Chatbot) và `mark_unread` (Chatbot Sỹ Anh),
 * đều mặc định bật; tắt MỘT trong hai là thôi đánh dấu.
 */
export async function markUnreadForSale(deps: RouterDeps, S: Pick<AiSettings, "handoff_mark_unread" | "mark_unread">,
    base: { pageId: string; conversationId: string }, trace: TraceStep[]): Promise<void> {
    if (!S.handoff_mark_unread || !S.mark_unread || !deps.chat.markUnread) return;
    const u = await deps.chat.markUnread(base.pageId, base.conversationId).catch((e) => ({ ok: false, error: errText(e) }));
    trace.push({ step: "mark_unread", ok: u.ok, detail: u.ok ? "đánh dấu chưa đọc" : u.error });
}


/** Báo chỉ để sale BIẾT (đơn đã lên xong), không phải việc cần làm → không vào Hàng chờ. */
const INFO_ONLY_REASONS = new Set(["order_created"]);

/**
 * Báo Sale — chỗ DUY NHẤT mọi đường cần người đi qua: ghi vào Hàng chờ sale (luôn luôn, cả khi chạy thử nghiệm), rồi Telegram nếu
 * đã bật. Telegram chống trùng theo lượt khách (bảng ai_bot_notifications). Lỗi ở đây không làm hỏng lượt.
 */
export async function notifySale(deps: RouterDeps, S: AiSettings, page: PageConfig, snap: ConversationSnapshot, turn: TurnAnalysis,
    base: { pageId: string; conversationId: string; turnMessageId: string; customerText: string }, reason: string,
    extra: string, trace: TraceStep[], kind = "", draft: string | null = null): Promise<void> {
    const live = canSendLive(S, base.conversationId);
    if (!INFO_ONLY_REASONS.has(reason)) {
        try {
            await deps.store.openSaleQueue({
                pageId: base.pageId, conversationId: base.conversationId, market: page.market, customerName: snap.conversation?.customerName || null,
                reason, customerText: truncate(base.customerText, 2000), draft, note: extra || null, mode: live ? "live" : "shadow",
            });
            trace.push({ step: "sale_queue", ok: true });
        } catch (e) { trace.push({ step: "sale_queue", ok: false, detail: errText(e) }); }
    }
    if (!deps.notifier || !S.telegram.enabled || !S.telegram.chat_id || (!live && !S.telegram.notify_in_shadow)) return;
    // `kind` = loại báo riêng trong cùng lượt (vd "order": đơn đã lên) — không chiếm khoá chống trùng của báo chuyển Sale.
    const key = `esc:${base.pageId}:${base.conversationId}:${base.turnMessageId}${kind ? `:${kind}` : ""}`;
    try {
        if (!(await deps.store.reserveNotification(key, { reason }))) { trace.push({ step: "telegram", ok: true, detail: "đã báo lượt này" }); return; }
        const links = deps.links(base.pageId, base.conversationId);
        const payload: EscalationPayload = {
            pageId: base.pageId, pageName: page.name, market: page.market, conversationId: base.conversationId,
            customerName: snap.conversation?.customerName || null,
            question: truncate(base.customerText, 800),
            context: historyLines(turn.priorMessages, 4, 900, false),
            reason, reasonLabel: `${reasonLabel(reason)}${extra ? ` — ${truncate(extra, 900)}` : ""}`,
            dashboardUrl: links.dashboardUrl, pancakeUrl: links.pancakeUrl, mode: S.mode,
        };
        const r = await deps.notifier.notify(payload);
        await deps.store.finishNotification(key, r.ok, r.error || null);
        trace.push({ step: "telegram", ok: r.ok, detail: r.error });
    } catch (e) {
        trace.push({ step: "telegram", ok: false, detail: errText(e) });
    }
}

// ─── Chuyển Sale ───────────────────────────────────────────────────

/** Lý do chuyển Sale được gửi câu báo khách (cài đặt page `handoff_message`) — lý do kỹ thuật (gửi lỗi, không đọc được hội
 *  thoại, hết trần chi phí, quá số lượt) thì không. */
const HANDOFF_MESSAGE_REASONS = new Set(["intent", "no_knowledge", "no_knowledge_partial", "low_confidence", "answer_rejected",
    "forbidden_topic", "generation_invalid", "ai_error", "objection_limit", "suspicious_input", "non_text",
    // AI lên đơn không xong (POS lỗi / không rõ, hết hàng, quá nhiều lượt…) → khách nhận câu chờ (chốt đơn: "dạ vâng ạ, đợi em chút"), Sale làm nốt.
    "order_failed", "order_unknown", "order_too_long", "order_needs_sale", "order_no_catalog", "order_followup"]);

/** Lý do chuyển Sale này có gửi câu chờ cho khách không (trang Chạy thử hiện trước câu khách sẽ nhận). */
export const handoffApplies = (reason: string | null | undefined) => HANDOFF_MESSAGE_REASONS.has(String(reason || "").split(":")[0]);

/**
 * Câu báo khách là TIN GỬI KHÁCH → soát lại y như trước khi gửi câu trả lời (lúc chuyển Sale có thể đã 10–60 giây sau lần đọc
 * đầu): đọc lại cài đặt (công tắc tổng, page còn chọn + bật, chế độ gửi thật của page), lượt này chưa có tin gửi, đọc lại hội thoại
 * TƯƠI — khách chưa nhắn thêm, chưa ai trả lời, Sale chưa nhận / chưa nhắn. Không qua → chỉ tag + Telegram, không báo khách.
 */
async function handoffCheck(deps: RouterDeps, base: TurnBase, sinceMs: number, language: string | null | undefined, reason: string): Promise<{ ok: true; S: AiSettings; text: string } | { ok: false; why: string }> {
    const raw = deps.refreshSettings ? await deps.refreshSettings() : deps.settings();
    const page2 = await deps.store.getPage(base.pageId);
    if (!raw.enabled || !page2?.enabled) return { ok: false, why: "AI / page vừa tắt" };
    const S2 = applyPageSettings(raw, page2.settings, page2.market);
    if (!canSendLive(S2, base.conversationId) || !page2.canSend) return { ok: false, why: "page không ở chế độ gửi thật / chưa có token page" };
    const text = handoffText(S2, language, reason);
    if (!text) return { ok: false, why: "page tắt câu chờ / chưa có câu cho ngôn ngữ này" };
    if (await deps.store.getOutbox(base.pageId, base.conversationId, base.turnMessageId)) return { ok: false, why: "lượt này đã có tin gửi" };
    let snap2: ConversationSnapshot;
    try { snap2 = await readSnapshot(deps, base.pageId, base.conversationId, true, sinceMs); }
    catch (e) { return { ok: false, why: `không đọc lại được hội thoại: ${errText(e)}` }; }
    if (!snap2.conversation) return { ok: false, why: "không đọc được tag / người phụ trách" };
    const turn2 = analyzeTurn(snap2.messages, S2.takeover.opening ? S2.takeover.instant_reply_seconds * 1000 : 0);
    if (turn2.turnMessageId !== base.turnMessageId) return { ok: false, why: "khách vừa nhắn thêm" };
    if (turn2.handledBy) return { ok: false, why: "đã có người / luật tự động trả lời" };
    const guard = await saleGuards(deps, S2, base.pageId, base.conversationId, snap2, turn2, deps.now());
    if (guard) return { ok: false, why: guard };
    return { ok: true, S: S2, text };
}

/** Chuyển Sale: (gửi thật) câu báo khách (đã soát lại) + tag "Cần hỗ trợ" + AI Learning + Telegram + tạm dừng AI ở hội thoại. */
export async function doEscalate(
    deps: RouterDeps, S: AiSettings, page: PageConfig, snap: ConversationSnapshot, turn: TurnAnalysis, base: TurnBase,
    reason: string, opts: { questions?: Question[]; draft?: string | null; confidence?: number | null; language?: string | null; note?: string | null }, trace: TraceStep[],
    finish: (d: Decision, r: string, extra?: Partial<RunInput>) => Promise<RouterOutcome>, sinceMs: number,
): Promise<RouterOutcome> {
    const key = reason.split(":")[0];
    if (LEARNABLE_REASONS.has(key)) await recordLearning(deps, base, page, opts.questions || [], null, reason);
    let tagStatus: string | null = null;
    let handoffSent: { id: string | null } | null = null;
    if (canSendLive(S, base.conversationId) && page.canSend) {
        if (handoffText(S, opts.language, reason) && HANDOFF_MESSAGE_REASONS.has(key)) {
            try {
                const chk = await handoffCheck(deps, base, sinceMs, opts.language, reason);
                // `"why" in chk` thay vì `!chk.ok`: bản build test (tsc không strict) không thu hẹp union theo boolean.
                if ("why" in chk) {
                    trace.push({ step: "handoff_message", ok: true, detail: `không báo khách — ${chk.why}` });
                } else {
                    const hk = `${base.turnMessageId}#handoff`;
                    if (await deps.store.reserveOutbox(base.pageId, base.conversationId, hk, chk.text)) {
                        const r = await deps.chat.sendText(base.pageId, base.conversationId, chk.text);
                        await deps.store.finishOutbox(base.pageId, base.conversationId, hk, r.ok ? "sent" : r.ambiguous ? "unknown" : "failed", r.messageId || null, r.error || null);
                        trace.push({ step: "handoff_message", ok: r.ok, detail: r.ok ? "đã báo khách" : r.error });
                        if (r.ok) handoffSent = { id: r.messageId || null };
                    }
                }
            } catch (e) {
                trace.push({ step: "handoff_message", ok: false, detail: errText(e) });
            }
        }
        if (S.tags_enabled) {
            const t: { ok: boolean; error?: string; skipped?: boolean } = await deps.chat.addTag(base.pageId, base.conversationId, S.tag_needs_help)
                .catch((e) => ({ ok: false, error: errText(e) }));
            tagStatus = t.skipped ? "skipped: page chưa tạo tag" : t.ok ? "ok" : `failed: ${truncate(t.error || "", 120)}`;
            trace.push({ step: "tag_needs_help", ok: t.ok, detail: t.ok ? S.tag_needs_help : t.error });
        }
        // Chuyển Sale = hội thoại CHƯA ĐỌC (nổi lên đầu hộp thư Pancake) — sau câu báo khách (gửi tin làm hội thoại thành đã đọc).
        await markUnreadForSale(deps, S, base, trace);
    }
    await notifySale(deps, S, page, snap, turn, base, reason, opts.note || "", trace, "", opts.draft ?? null);
    if (S.escalation_pause_minutes > 0 && key !== "budget_exceeded") {
        // Chuyển Sale vì câu của CHÍNH AI hỏng (bị loại / độ tin thấp / không có dữ liệu / lỗi AI) → chỉ dừng bằng giờ chờ Sale: Sale không
        // trả lời thì câu sau của khách AI vẫn trả lời (22/12/2026, Abby Grace Gonzales: một câu cung hoàng đạo bị loại → AI dừng 60 phút, khách
        // hỏi tiếp "bao lâu nhận hàng", "Interested!" không ai đáp). Khách đòi gặp người / khiếu nại / chủ đề cấm → dừng đủ như cũ.
        const minutes = SELF_FAILURE.has(key) ? Math.min(S.escalation_pause_minutes, Math.max(1, S.sale_reply_wait_minutes)) : S.escalation_pause_minutes;
        await deps.store.pauseConversation(base.pageId, base.conversationId, deps.now() + minutes * MIN, "escalated");
    }
    return finish("escalated", reason, { answer: opts.draft ?? null, confidence: opts.confidence ?? null, tagStatus,
        sentMessageId: handoffSent?.id ?? null });
}

// ─── Khách hẹn mua sau (tab Khách hẹn, bảng ai_reservations — 21/12/2026) ──────────

/** SĐT khách — code lấy từ chữ khách (tin mới trước), KHÔNG qua AI. Nước có luật SĐT (order_countries) thì chỉ nhận số hợp lệ của nước đó.
 *  `inTurn` = số nằm trong chính lượt khách này. */
export function customerPhone(S: AiSettings, market: string | null, turn: TurnAnalysis): { phone: string | null; inTurn: boolean } {
    const rule = market ? S.order_countries[market] : undefined;
    const texts = (ms: ChatMessage[]) => ms.filter((m) => m.kind === "customer" && m.text).map((m) => m.text).reverse();
    const find = (ts: string[]) => (rule ? phoneFromTexts(ts, rule) : ts.flatMap((t) => extractPhones(t).reverse())[0] || null);
    const inTurn = find(texts(turn.turnMessages));
    return { phone: inTurn || find(texts(turn.priorMessages)), inTurn: !!inTurn };
}

/**
 * Dòng tab Khách hẹn cho lượt này. Chưa có SĐT cũng ghi (Tuân 21/12/2026: "chưa có sđt cũng log lại luôn"). TẠO dòng mới khi hội thoại
 * chưa từng được ghi (`loggedBefore`), khách vừa gửi SĐT trong lượt này, hoặc vừa chốt xong ngày hẹn (`callback`) — dòng Sale đã xoá không
 * tự hiện lại khi khách nhắn câu khác; lượt khác chỉ bổ sung dòng đang có.
 */
export function reservationFor(a: {
    S: AiSettings; page: PageConfig; market: string | null; conversationId: string; snap: ConversationSnapshot; turn: TurnAnalysis; turnId: string;
    later: LaterOrder; callback: string | null; now: number; timeZone: string | undefined; product: string | null; loggedBefore: boolean;
}): { input: ReservationInput; allowCreate: boolean } {
    const { phone, inTurn } = customerPhone(a.S, a.market, a.turn);
    const l = a.later;
    return {
        allowCreate: !a.loggedBefore || inTurn || !!a.callback,
        input: {
            pageId: a.page.pageId, conversationId: a.conversationId, market: a.market, pageName: a.page.name,
            customerName: a.snap.conversation?.customerName || null, phone,
            contactName: l.name || null, address: l.address || null, items: l.items || null, wanted: l.wanted || null,
            orderDate: a.callback || validCallbackDate(l.date, a.now, a.timeZone), product: a.product, turnMessageId: a.turnId,
        },
    };
}

