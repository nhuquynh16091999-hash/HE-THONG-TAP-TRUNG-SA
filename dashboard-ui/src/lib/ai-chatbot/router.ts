// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — MESSAGE ROUTER: mọi quyết định cho MỘT lượt khách (docs/ai-chatbot/ARCHITECTURE.md §2).
//
// File THUẦN về phụ thuộc: chỉ nói chuyện qua các cổng (RouterStore, ChatPort, AiPort, NotifierPort) — Postgres /
// Pancake / AI thật ở worker, bản giả trong bộ nhớ ở test + trang "Chạy thử". Không giữ transaction khi chờ AI: mọi lần
// ghi là câu lệnh ngắn qua store.
//
// Nguyên tắc: không chắc = KHÔNG GỬI. Đọc Pancake lỗi, POS / Sale có dấu hiệu đã xử lý, thiếu kiến thức, câu trả lời
// không có căn cứ, độ tin cậy thấp → không gửi (bỏ qua hoặc chuyển Sale).
// ═══════════════════════════════════════════════════════════════════
import {
    AiError, HANDOFF_INTENTS,
    type AiPort, type ChatPort, type Classification, type ConversationSnapshot, type Decision, type FocusPort, type GeneratedAnswer, type KbEntry,
    type ProductFocus,
    type NotifierPort, type PageConfig, type PosPort, PostalPort, type Question, type RouterStore, type RunInput, type SendResult, type TraceStep,
} from "./types";
import { canSendLive, type AiSettings } from "./settings";
import { applyPageSettings, forbiddenTopicHit, withinActiveHours } from "./page-settings";
import { analyzeTurn, intentsCoveredByPos, isStickerOnlyTurn, matchPreRules, mediaOnlyTurn, pageSideAfterTurn, SENDER_LABEL, turnText, type TurnAnalysis } from "./pos-detect";
import { addressPartsText, localTimeLabel, ruleRegex, validCallbackDate } from "./order-rules";
import { distinctPlaces, lookupAvailable, lookupSummary, renderLookup, type AddressLookupPort, type LookupResult } from "./address-lookup";
import { runOrderStep } from "./order-step";
import { hasScript, ldpProducts, scriptForms, scriptOnlyKnowledge, withoutScriptExtras, isScriptEntry, labelScripts, matchScript, mentionedScript, runScriptOpening, scopeToScript, scriptOpening, scriptOpenings, scriptPhotos, scriptSets, sendScriptPhotos, usedScript,
    ASKS_CATALOG_RE, chosenEntry, hintsProduct, menuChoice, menuWasSent, productMenu, sendMenuPhotos,
    type ScriptCamp, type ScriptSet } from "./script-step";
import { runGreetingReply, runImageReply, runOffTopicReply, runVoiceNoteReply } from "./image-step";
import { addCertificateImages, addPriceImages, focusOffered, isFirstContact, pickFocusImages, runGreeting, sendExtra, turnJitterSeconds, type Greeted } from "./focus-step";
import { isClosingOnly, objectionKnowledge, refusalAsObjection, settleObjection, shopJustAsked, stripPlaceholders } from "./sales";
import { hasOwnScript, requestedLanguage, writtenInScript } from "./language-request";
import { customerTimeZone as marketTimeZone, focusProduct, followupTime, holdDeadline, INTRO_QUESTION, mainProduct, ownerRulesItem, PICK_QUESTION, silentFirstContact, syAnhLane } from "./takeover";
import { historyLines, turnLines } from "./context";
import { hasUnreadImage, turnImageText } from "./image-read";
import { buildClassifierPrompt, fallbackClassify, looksLikeInjection, parseClassification } from "./classifier";
import { inScope, isPriceStale, rankKnowledge, renderKnowledge } from "./retrieval";
import { buildGeneratorPrompt, checkAnswer, MESSAGE_BREAK, parseGenerated, rewriteNote, type AddressContext, hasHouseNumber } from "./generator";
import { evaluateConfidence } from "./confidence";
import { annotateShorthand, conversationLanguage, detectLanguage, dominantLanguage, extractPhones, keywordHit, redactPii, resolveTurnLanguage, truncate } from "./text";
import {
    callJson, customerPhone, doEscalate, errText, markUnreadForSale, mergeRetrieved, MIN, notifySale, offerImages, pickImages, questionQueries, readSnapshot, reservationFor,
    recordLearning, round3, saleGuards, saveState, sendTurnImages, thanksNudgeOk, type Usage,
} from "./router-support";
import { checkReadback, isPlainYes, pendingReadback, readbackLabels, readbackMessage, readbackThanks, readbackTitles } from "./readback";

// Hàm thuần dùng ở test / trang khác — giữ đường import cũ.
export { offerImages, pickImages, questionQueries };

export type RouterJob = { jobId: number | null; pageId: string; conversationId: string; attempt: number; source: string };

export type RouterOutcome =
    | { kind: "done"; decision: Decision; reason: string; runId: number | null; answer?: string | null; trace: TraceStep[] }
    | { kind: "requeue"; runAfter: number; reason: string; trace: TraceStep[] }
    | { kind: "retry"; reason: string; error: string; trace: TraceStep[] }
    | { kind: "noop"; reason: string; trace: TraceStep[] };

export type RouterDeps = {
    store: RouterStore;
    chat: ChatPort;
    ai: AiPort;
    notifier: NotifierPort | null;
    now: () => number;
    /** Cài đặt đang dùng (bộ đệm). */
    settings: () => AiSettings;
    /** Đọc LẠI cài đặt từ kho ngay trước khi gửi — tắt AI / chuyển shadow giữa chừng là dừng ngay. Không có → settings(). */
    refreshSettings?: () => Promise<AiSettings>;
    links: (pageId: string, conversationId: string) => { dashboardUrl: string | null; pancakeUrl: string | null };
    log?: (msg: string) => void;
    /** POS cho AI lên đơn — không có thì page bật lên đơn cũng chuyển Sale. */
    pos?: PosPort;
    /** Tra mã bưu chính từ địa chỉ (nước khai `postal_lookup`) — thiếu thì luồng lên đơn hỏi mã của khách như cũ. */
    postal?: PostalPort;
    /** Món của hội thoại (camp → món / món mặc định của page) — không có thì AI chạy theo kiến thức page như trước. */
    focus?: FocusPort;
    /** Tải ảnh của kịch bản Pancake theo link (script-step.ts) — không có thì dùng fetch thật; phép thử thay bằng bản giả. */
    fetchPhoto?: (url: string) => Promise<{ mime: string; bytes: Uint8Array } | null>;
    /** Page nhiều kịch bản: camp của quảng cáo khách bấm + tên gọi trong camp đã gắn cho từng kịch bản (script-camp-pg.ts). */
    scriptCamp?: (pageId: string, adId: string) => Promise<ScriptCamp | null>;
    /** Tra địa danh trên bản đồ (address-lookup.ts) — không có thì AI hỏi khách phần địa chỉ còn thiếu như cũ. */
    addressLookup?: AddressLookupPort;
};

/** Số hiệu nguồn của hồ sơ món trong <knowledge> (chat theo sản phẩm) — AI ghi vào used_source_ids như một mục kiến thức. */
const FOCUS_SOURCE_ID = 1;

/**
 * "Xét lại ngay" (Sale bấm ở Nhật ký AI, job source "manual"): tin khách cũ hơn max_turn_age vẫn xét, tới mức này — Messenger chỉ cho
 * page nhắn khách trong 24 giờ kể từ tin cuối của khách.
 */
const MANUAL_MAX_TURN_AGE_MIN = 23 * 60;

/** Câu hỏi về món hàng: page bán một món thì trả lời theo món đó dù khách không gọi tên. */
const PRODUCT_QUESTION = new Set(["price", "promotion", "product_info", "product_usage", "product_comparison", "warranty", "shipping", "return_policy", "objection"]);
/** Đếm số lượt đã thuyết phục khách do dự trong khoảng này. */
const OBJECTION_WINDOW_MS = 7 * 86_400_000;
/** Dòng outbox "đang gửi" cũ hơn mức này = tiến trình chết giữa lúc gửi → không rõ đã gửi chưa. */
const OUTBOX_STUCK_MS = 15 * MIN;
const VN_OFFSET = 7 * 3600_000;
/** 00:00 hôm nay / ngày 1 tháng này theo giờ Việt Nam (trần chi phí tính theo ngày VN). */
export function vnDayStart(now: number): number { return Math.floor((now + VN_OFFSET) / 86_400_000) * 86_400_000 - VN_OFFSET; }
export function vnMonthStart(now: number): number {
    const d = new Date(now + VN_OFFSET);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - VN_OFFSET;
}

/** Tắt gắn tag (tags_enabled = false, 21/12/2026 — user: không gắn thẻ): mọi bước gắn tag thành "bỏ qua", các bước khác giữ nguyên. */
function withoutTags(c: ChatPort): ChatPort {
    return {
        fetchConversation: (p, id, o) => c.fetchConversation(p, id, o),
        sendText: (p, id, t) => c.sendText(p, id, t),
        sendImages: (p, id, f) => c.sendImages(p, id, f),
        addTag: async () => ({ ok: true, skipped: true, error: "không gắn tag (tags_enabled tắt)" }),
        ...(c.markUnread ? { markUnread: (p: string, id: string) => c.markUnread!(p, id) } : {}),
    };
}

/** Câu "hỏi" thay cho lượt khách chỉ thả sticker / like — AI đáp ngắn giữ nhịp (luật SALES của generator). */
export const MEDIA_QUESTION = "The customer sent a photo / voice message without any text.";
export const STICKER_QUESTION = "The customer replied with a sticker / like to the shop's last message.";
/** Câu "hỏi" thay cho lượt khách chỉ cảm ơn / chào giữa cuộc chat (router-support.ts → thanksNudgeOk). */
export const THANKS_QUESTION = "The customer only said thanks / a greeting after the shop's last message — thank them back and ask for the next order step (see SALES).";
/** Câu "hỏi" thay cho lượt khách chỉ "ok" / cảm ơn / 👍 ngay sau tin ĐỌC LẠI ĐƠN (readback.ts) — AI xét như câu trả lời cho tin đọc lại. */
export const READBACK_QUESTION = "The customer answered the shop's order read-back (see ORDER READ-BACK).";

export async function processTurn(job: RouterJob, depsIn: RouterDeps): Promise<RouterOutcome> {
    const deps: RouterDeps = depsIn.settings().tags_enabled ? depsIn : { ...depsIn, chat: withoutTags(depsIn.chat) };
    const t0 = deps.now();
    const trace: TraceStep[] = [];
    const step = (s: string, ok: boolean, detail?: string) => { trace.push({ step: s, ok, detail }); };
    const S0 = deps.settings();
    const usage: Usage = { provider: null, model: null, inputTokens: 0, outputTokens: 0, costUsd: 0 };
    const { pageId, conversationId } = job;
    const lastAttempt = job.attempt >= S0.max_attempts;

    if (!S0.enabled) return { kind: "noop", reason: "ai_disabled", trace };
    const page = await deps.store.getPage(pageId);
    if (!page || !page.enabled) return { kind: "noop", reason: "page_disabled", trace };
    // Cài đặt RIÊNG của page (chế độ, giọng, giờ làm việc, câu chuyển Sale, chủ đề cấm, ảnh — page-settings.ts) phủ lên chung.
    const S = applyPageSettings(S0, page.settings, page.market);
    step("page", true, `${page.name || pageId}${page.market ? ` · ${page.market}` : ""}${S.mode !== S0.mode ? ` · chế độ riêng: ${S.mode}` : ""}`);

    const manual = job.source === "manual";
    const maxTurnAgeMin = manual ? Math.max(S.max_turn_age_minutes, MANUAL_MAX_TURN_AGE_MIN) : S.max_turn_age_minutes;

    // ── 1. Đọc hội thoại TƯƠI — nguồn sự thật (payload webhook chỉ là gợi ý) ──
    // Tìm hội thoại trong danh sách cập nhật từ mốc này (tin cũ hơn max_turn_age đằng nào cũng bỏ qua).
    const sinceMs = deps.now() - (maxTurnAgeMin + 10) * MIN;
    let snap: ConversationSnapshot;
    try {
        // Ảnh khách gửi: lần đọc này chỉ lấy chữ đã đọc sẵn (kho) — ảnh MỚI chỉ gửi AI đọc sau khi qua hết các bước chặn (bước 5c), kẻo
        // ảnh ở hội thoại AI phải đứng ngoài (tag tạm dừng, Sale đang làm, ngoài giờ…) cũng bị gửi đi.
        snap = await readSnapshot(deps, pageId, conversationId, false, sinceMs);
    } catch (e) {
        step("read_conversation", false, errText(e));
        return { kind: "retry", reason: "pancake_read_failed", error: errText(e), trace };
    }
    const instantMs = S.takeover.opening ? S.takeover.instant_reply_seconds * 1000 : 0;
    let turn = analyzeTurn(snap.messages, instantMs);
    if (!turn.hasTurn || !turn.turnMessageId) return { kind: "noop", reason: "no_customer_message", trace };
    const turnId = turn.turnMessageId;
    step("read_conversation", true, `${snap.messages.length} tin · lượt khách ${turn.turnMessages.length} tin`);

    // ── 2. Idempotency theo message id: lượt này đã có quyết định cuối → thôi ──
    // "Xét lại ngay" (21/12/2026 — user: nút bấm "không có tác dụng"): lượt CHƯA có câu trả lời gửi khách (bỏ qua / chuyển Sale / thử /
    // lỗi) thì xét lại — lượt cũ giữ trong nhật ký (đổi khoá lượt), outbox giữ nguyên nên tin đã gửi (câu báo chuyển Sale, ảnh) không
    // gửi lại. Lượt AI đã trả lời thì không xét lại (khách nhận hai câu cho một lượt).
    // Lượt đầu AI CHỈ gửi tin chào (bản trước 21/12/2026 không trả lời câu khách hỏi kèm tin đầu): "Xét lại ngay" trả lời tiếp các câu đó.
    let greeted: Greeted | null = null;
    const existing = await deps.store.getRunForTurn(pageId, conversationId, turnId);
    if (existing) {
        const greetingOnly = existing.decision === "answered" && existing.reason === "greeting";
        if (!manual || (existing.decision === "answered" && !greetingOnly)) return { kind: "noop", reason: `already_decided:${existing.decision}`, trace };
        await deps.store.archiveRun(existing.id);
        if (greetingOnly) greeted = { text: existing.answer || "", imageIds: existing.imageIds || [], sentMessageId: existing.sentMessageId ?? null, shadow: false };
        step("redo", true, greetingOnly ? "trả lời câu khách hỏi kèm tin đầu — lần trước AI chỉ gửi tin chào" : `xét lại theo yêu cầu — lần trước: ${existing.decision}`);
    }

    const text = turnText(turn);
    // Chữ máy đọc từ ảnh khách gửi trong lượt (image-read.ts, 31/12/2026) — AI đọc qua turnLines; luật từ khoá vẫn chỉ xét `text`.
    let imageText = turnImageText(turn.turnMessages);
    // Chữ của ảnh ở LƯỢT TRƯỚC mà tới lượt này mới đọc được (bước 5c) — soát chủ đề cấm / lệnh lạ / căn cứ số như chữ trong lượt.
    let lateImageText = "";
    // Khách chỉ thả sticker / like (21/12/2026, Florencia: thả sticker sau câu hỏi của page → bị chuyển Sale, không ai đáp): chat theo sản
    // phẩm thì AI đáp một câu ngắn giữ nhịp, không gọi AI phân loại.
    const stickerOnly = isStickerOnlyTurn(turn);
    let media = mediaOnlyTurn(turn);
    // Chữ khách đưa cho AI (phân loại, đoán ngôn ngữ, câu hỏi) là bản đã che SĐT / email. Nhật ký AI + Telegram báo Sale (nội bộ, chỉ
    // người có quyền xem) giữ chữ THẬT — Sale cần thấy số khách gửi (30/11/2026, user: "sao chỉ hiện [sđt] chứ không hiện số").
    const safeText = redactPii(text);
    const now = deps.now();
    const base = {
        jobId: job.jobId, pageId, conversationId, turnMessageId: turnId, market: page.market,
        // Nhật ký AI ghi cả chữ đọc từ ảnh — Sale soát được máy đã đọc ảnh ra gì.
        customerText: "",
    };
    const logText = () => truncate([text, imageText ? `[ảnh — máy đọc: ${imageText}]` : ""].filter(Boolean).join("\n"), 2000);
    base.customerText = logText();
    let classification: Classification | null = null;
    let retrievedLog: RunInput["retrieved"] = [];
    // Chatbot Sỹ Anh — luật chat của chủ shop (28/12/2026): bot gửi xong câu nào cũng tích CHƯA ĐỌC để Sale xem lại bot đã nói gì
    // (`mark_unread_after_reply`). Bật ở bước 6 khi biết hội thoại chạy lối của Sỹ Anh; page khác không đổi.
    let markEveryReply = false;

    const finish = async (decision: Decision, reason: string, extra: Partial<RunInput> = {}, displayAnswer?: string): Promise<RouterOutcome> => {
        // Lượt đầu đã gửi tin chào: nhật ký ghi cả tin chào + phần trả lời; lượt dừng ở bước sau (bỏ qua…) vẫn là "đã trả lời" vì khách
        // đã nhận tin chào.
        if (greeted) {
            const g = greeted;
            const join = (a?: string | null) => [g.text, a].filter(Boolean).join(MESSAGE_BREAK);
            extra = { ...extra, answer: join(extra.answer), sentMessageId: extra.sentMessageId ?? g.sentMessageId, imageIds: [...g.imageIds, ...(extra.imageIds || [])] };
            if (displayAnswer !== undefined) displayAnswer = join(displayAnswer);
            if (decision === "skipped" && reason === "greeting_only") { decision = g.shadow ? "shadow" : "answered"; reason = g.shadow ? "shadow_mode" : "greeting"; }
            else if (decision === "skipped" && !g.shadow) { decision = "answered"; reason = `greeting+${reason}`; }
        }
        if (decision === "answered" && markEveryReply && !trace.some((x) => x.step === "mark_unread" && x.ok)) await markUnreadForSale(deps, S, base, trace);
        const run: RunInput = {
            ...base,
            language: classification?.language ?? null,
            intent: classification?.primaryIntent ?? null,
            classification,
            retrieved: retrievedLog,
            answer: null,
            decision,
            reason,
            provider: usage.provider,
            model: usage.model,
            inputTokens: usage.inputTokens,
            outputTokens: usage.outputTokens,
            costUsd: usage.costUsd,
            confidence: null,
            durationMs: Math.max(0, deps.now() - t0),
            sentMessageId: null,
            tagStatus: null,
            mode: S.mode,
            trace,
            ...extra,
        };
        const runId = await deps.store.insertRun(run);
        await trackFollowup(decision, reason);
        deps.log?.(`[ai-chatbot] ${pageId}/${conversationId} → ${decision} (${reason})`);
        return { kind: "done", decision, reason, runId, answer: displayAnswer ?? run.answer, trace };
    };

    /** Lịch nhắc khách (followup.ts): AI vừa trả lời → đặt lịch từ tin này; Sale vào / đã lên đơn → dừng; khách "ok" → giữ lịch. */
    async function trackFollowup(decision: Decision, reason: string) {
        try {
            const at = turn.lastCustomerAt;
            if (decision === "answered" && reason !== "off_topic") {
                if (reason === "order_created" || reason === "order_cancelled") return await deps.store.stopFollowup(pageId, conversationId, reason);
                if (reason === "answered_sale_requested") return await deps.store.stopFollowup(pageId, conversationId, "sale");
                // Trùng "Chăm khách" (nurture.ts) của nhánh AI theo camp → page bật Chăm khách thì lịch nhắc của Sỹ Anh không chạy (Tuân, 26/12/2026).
                if (!S.takeover.followup || S.nurture.enabled || !at) return;
                const nextAt = followupTime(S.takeover, { anchorAt: at, step: 0, timeZone: marketTimeZone(S, page!.market), after: deps.now() });
                if (nextAt) await deps.store.scheduleFollowup({ pageId, conversationId, turnMessageId: turnId, anchorAt: at, nextAt });
                else await deps.store.stopFollowup(pageId, conversationId, "no_slot");
            } else if (reason === "closing_only") {
                if (at) await deps.store.rebaseFollowup(pageId, conversationId, turnId, at);
            } else if (decision === "escalated" || /^(sale_|pause_tag|already_handled:human|handled_during_processing:human)/.test(reason)) {
                await deps.store.stopFollowup(pageId, conversationId, "sale");
            }
        } catch (e) { deps.log?.(`[ai-chatbot] lịch nhắc khách lỗi: ${errText(e)}`); }
    }

    // ── 3. Đã có người / luật tự động trả lời sau lượt khách → không chen ──
    // Tin phía page sau lượt khách chỉ là tin chào của chính AI (xét lại lượt đầu) → vẫn trả lời tiếp câu khách hỏi.
    const ownOnly = (ms: ConversationSnapshot["messages"]) => pageSideAfterTurn(ms).every((k) => k === "ai_self");
    if (turn.handledBy && !(greeted && ownOnly(snap.messages))) {
        const by = greeted ? pageSideAfterTurn(snap.messages).find((k) => k !== "ai_self") || turn.handledBy : turn.handledBy;
        step("already_handled", true, SENDER_LABEL[by]);
        if (by === "other_bot") await deps.store.markOtherBot(pageId);
        return finish("skipped", `already_handled:${by}`);
    }
    if (now - (turn.lastCustomerAt || 0) > maxTurnAgeMin * MIN) return finish("skipped", "too_old");
    // Giờ AI làm việc của page (giờ VN) — ngoài giờ AI im, Sale trực. Sale bấm "Xét lại ngay" = muốn AI trả lời lượt này ngay.
    if (!manual && !withinActiveHours(S.active_hours, now)) {
        step("active_hours", true, `ngoài giờ ${S.active_hours.start}–${S.active_hours.end}`);
        return finish("skipped", "outside_hours");
    }

    // ── 4. Chờ khách gõ xong (debounce) + chờ luật tự động của POS chạy (ân hạn) ──
    // Cộng thêm 0…reply_jitter_seconds giây cố định theo lượt — AI trả lời 15–20 giây sau tin cuối của khách, giống người (21/12/2026).
    // Tin ĐẦU của khách ở page bật AI chào hàng: tin chào soạn sẵn, không gọi AI → chờ ngắn `greeting_wait_seconds` (user: "các câu chào hàng
    // nhanh nhanh chút"); vẫn đủ chờ POS / Botcake (pos_grace_seconds).
    const greetingTurn = S.product.greeting && isFirstContact(snap, turn);
    // Chat theo món: tin đầu mà chưa thấy mã quảng cáo → chờ ngắn cho Meta ghi dấu bấm quảng cáo (tới sau tin khách vài giây), kẻo chào sai món.
    const adWait = deps.focus && !snap.conversation?.adId && isFirstContact(snap, turn) ? S.ad_marker_wait_seconds : 0;
    const waitMs = Math.max(adWait, greetingTurn ? Math.max(S.greeting_wait_seconds, S.pos_grace_seconds)
        : Math.max(S.debounce_seconds, S.pos_grace_seconds) + turnJitterSeconds(turnId, S.reply_jitter_seconds)) * 1000;
    if (now - (turn.lastCustomerAt || 0) < waitMs) {
        return { kind: "requeue", runAfter: (turn.lastCustomerAt || now) + waitMs, reason: "waiting_pos_grace", trace };
    }

    // Ngữ cảnh dùng chung cho chuyển Sale
    // Tiếng Việt CHỈ cho camp / page bán ở Việt Nam (21/12/2026, Tuân: "tiếng việt chỉ thực hiện với các camp chạy ở Việt Nam thôi"):
    // nước của camp (khi biết món theo camp) hoặc của page có ngôn ngữ khách là tiếng Việt (`market_language`).
    let languageMarket = page.market || "";
    const vietnameseOk = () => String(S.market_language[languageMarket] || "").startsWith("vi");
    // Múi giờ của khách (luật nước `order_countries[*].timezone`): AI chúc theo buổi, tính ngày "tháng sau".
    const customerTimeZone = () => S.order_countries[languageMarket]?.timezone || S.order_countries[page.market || ""]?.timezone;
    // Ngôn ngữ của câu chờ gửi khách: ngôn ngữ đã phân loại (nếu tới bước đó) → đoán từ câu khách → ngôn ngữ chính của page.
    const turnLanguage = () => {
        const det = detectLanguage(safeText);
        const ok = (l: string | null | undefined) => !!l && l !== "unknown" && (vietnameseOk() || !l.toLowerCase().startsWith("vi"));
        return [classification?.language, det, S.voice.language.split("-")[0], S.market_language[languageMarket]].find(ok) || (vietnameseOk() ? "vi" : "en");
    };
    const escalate = async (reason: string, opts: Parameters<typeof doEscalate>[7] = {}) => {
        // Chuyển Sale = Sale tiếp nhận cả đơn đang hỏi dở: bỏ đơn nháp (kẻo lát khách "ok" AI lại lên đơn trùng với Sale).
        if (S.orders.enabled) {
            try {
                // Có hạn tuổi: đơn nháp đã bỏ dở quá `draft_hours` không bị ghi "Sale tiếp nhận" (sẽ chặn lên đơn 24 giờ vô cớ).
                const d = await deps.store.getOrderDraft(pageId, conversationId, S.orders.draft_hours * 3600_000);
                if (d?.id && d.status !== "creating") await deps.store.finishOrder(d.id, "handed_off", null, truncate(reason, 200));
            } catch (e) { step("order", false, errText(e)); }
        }
        return doEscalate(deps, S, page, snap, turn, base, reason, { language: turnLanguage(), ...opts }, trace, finish, sinceMs);
    };

    /**
     * Đọc lại NGAY TRƯỚC KHI GỬI (câu trả lời / câu hỏi lên đơn): AI vừa bị tắt, khách nhắn thêm, page / Sale vừa trả lời, Sale vừa
     * nhận hội thoại. `stop` = kết quả lượt (không gửi); không thì trả cài đặt + hội thoại mới nhất.
     */
    const preSend = async (draftAnswer: string, confidence: number | null, qs: Question[]): Promise<
        { stop: RouterOutcome } | { S2: AiSettings; page2: PageConfig; snap2: ConversationSnapshot; turn2: TurnAnalysis }> => {
        const kept = { answer: draftAnswer, confidence };
        const S2raw = deps.refreshSettings ? await deps.refreshSettings() : deps.settings();
        const page2 = await deps.store.getPage(pageId);
        if (!S2raw.enabled || !page2?.enabled) return { stop: await finish("skipped", "ai_disabled_during_processing", kept) };
        const S2 = applyPageSettings(S2raw, page2.settings, page2.market);
        let snap2: ConversationSnapshot;
        try {
            snap2 = await readSnapshot(deps, pageId, conversationId, true, sinceMs);
        } catch (e) {
            step("recheck", false, errText(e));
            if (!lastAttempt) return { stop: { kind: "retry", reason: "recheck_failed", error: errText(e), trace } };
            return { stop: await escalate("recheck_failed", { questions: qs, draft: draftAnswer }) };
        }
        if (!snap2.conversation) {
            step("recheck", false, "không đọc được tag / người phụ trách");
            if (!lastAttempt) return { stop: { kind: "retry", reason: "conversation_info_unavailable", error: "không thấy hội thoại khi đọc lại", trace } };
            return { stop: await escalate("conversation_info_unavailable", { questions: qs, draft: draftAnswer }) };
        }
        const turn2 = analyzeTurn(snap2.messages, instantMs);
        if (turn2.turnMessageId !== turnId) {
            step("recheck", true, "khách nhắn thêm — soạn lại cả lượt");
            return { stop: { kind: "requeue", runAfter: deps.now() + S2.debounce_seconds * 1000, reason: "customer_sent_more", trace } };
        }
        // Đã gửi tin chào cho lượt này: tin của chính AI không tính — chỉ dừng khi Sale / bot / luật khác vừa nhắn.
        const handled = greeted ? pageSideAfterTurn(snap2.messages).find((k) => k !== "ai_self") || null : turn2.handledBy;
        if (handled) {
            step("recheck", true, `${SENDER_LABEL[handled]} vừa trả lời`);
            return { stop: await finish("skipped", `handled_during_processing:${handled}`, kept) };
        }
        const guard2 = await saleGuards(deps, S2, pageId, conversationId, snap2, turn2, deps.now(), manual ? now : 0);
        if (guard2) { step("recheck", true, guard2); return { stop: await finish("skipped", guard2, kept) }; }
        step("recheck", true, "không có gì mới");
        return { S2, page2, snap2, turn2 };
    };
    /** Giãn cách gửi cùng page (Facebook chặn gửi dồn) — chưa tới lượt thì trả job về chờ. */
    const pace = async (S2: AiSettings): Promise<RouterOutcome | null> => {
        const lastSend = await deps.store.lastPageSendAt(pageId);
        const gap = S2.min_seconds_between_sends_page * 1000;
        return lastSend && deps.now() - lastSend < gap ? { kind: "requeue", runAfter: lastSend + gap, reason: "page_pacing", trace } : null;
    };
    /** Giữ chỗ outbox của lượt (không gửi trùng) rồi gửi. Gửi lỗi → chuyển Sale. */
    const send = async (answer: string, qs: Question[], logAnswer = answer, key = turnId): Promise<{ stop: RouterOutcome } | { sent: SendResult }> => {
        if (!(await deps.store.reserveOutbox(pageId, conversationId, key, answer))) return { stop: { kind: "noop", reason: "duplicate_send_prevented", trace } };
        const sent = await deps.chat.sendText(pageId, conversationId, answer);
        if (!sent.ok) {
            await deps.store.finishOutbox(pageId, conversationId, key, sent.ambiguous ? "unknown" : "failed", null, sent.error || null);
            step("send", false, sent.error || "lỗi");
            return { stop: await escalate(sent.ambiguous ? "send_unknown" : `send_failed:${truncate(sent.error || "", 80)}`, { questions: qs, draft: logAnswer }) };
        }
        await deps.store.finishOutbox(pageId, conversationId, key, "sent", sent.messageId || null, null);
        step("send", true, sent.messageId || "đã gửi");
        return { sent };
    };

    // Không đọc được tag / người phụ trách = không biết Sale đã nhận chưa → không gửi: thử lại, hết lượt thì chuyển Sale.
    if (!snap.conversation) {
        step("read_conversation", false, "không đọc được tag / người phụ trách của hội thoại");
        if (!lastAttempt) return { kind: "retry", reason: "conversation_info_unavailable", error: "không thấy hội thoại trong danh sách Pancake", trace };
        return escalate("conversation_info_unavailable");
    }

    // Lượt này đã giữ chỗ gửi (tiến trình dừng giữa chừng lần trước): đang gửi ở nơi khác → thôi; kẹt / không rõ → chuyển
    // Sale (không gửi lại, không tốn AI); đã gửi mà chưa kịp ghi nhật ký → ghi bù.
    // Xét lại lượt đầu đã chào: outbox "<lượt>" là tin chào — phần trả lời giữ chỗ ở "<lượt>#a".
    const ob = await deps.store.getOutbox(pageId, conversationId, greeted ? `${turnId}#a` : turnId);
    if (ob) {
        if (ob.status === "sent") return finish("answered", "answered_recovered", { answer: ob.text });
        if (ob.status === "sending" && now - ob.updatedAt < OUTBOX_STUCK_MS) return { kind: "noop", reason: "send_in_progress", trace };
        return escalate("send_unknown");
    }

    // ── 5. Sale / tạm dừng ──
    const guard = await saleGuards(deps, S, pageId, conversationId, snap, turn, now, manual ? now : 0);
    // Sale vừa nhắn → chờ Sale trả lời tin khách; hết giờ chờ chạy lại lượt này, Sale vẫn chưa trả lời thì AI trả lời.
    if (guard === "sale_active") {
        return { kind: "requeue", runAfter: (turn.lastCustomerAt ?? now) + S.sale_reply_wait_minutes * MIN + 1000, reason: "waiting_sale_reply", trace };
    }
    // Dừng NGẮN sau khi AI tự chuyển Sale (câu hỏng — doEscalate): tin khách trong lúc dừng chờ hết dừng rồi xét lại; Sale trả lời trong lúc
    // đó thì lượt thành "đã có người trả lời", không thì AI trả lời. Dừng dài (khách đòi người, khiếu nại, Sale tiếp nhận) vẫn bỏ qua như cũ.
    if (guard === "paused:escalated") {
        const until = (await deps.store.getConversationState(pageId, conversationId))?.pausedUntil ?? 0;
        if (until > now && until - now <= Math.max(1, S.sale_reply_wait_minutes) * MIN + 1000) {
            step("sale_guard", true, "AI vừa chuyển Sale — chờ hết dừng ngắn rồi xét lại");
            return { kind: "requeue", runAfter: until + 1000, reason: "waiting_escalation_pause", trace };
        }
    }
    if (guard) { step("sale_guard", true, guard); return finish("skipped", guard); }

    // ── 5c. Đọc ảnh khách gửi (image-read.ts, 31/12/2026) — chỉ khi lượt này AI thật sự xét. Ảnh đọc rồi có sẵn chữ từ bước 1. ──
    // Xét ảnh CHƯA đọc của cả hội thoại (trong `vision.max_age_hours`), không chỉ của lượt này: khách gửi ảnh địa chỉ ở lượt trước
    // (lúc đó đọc lỗi / bản chưa đọc ảnh) rồi nhắn "địa chỉ đó", "đọc ảnh mà" thì AI phải thấy chữ trong tấm ảnh đó (Tuân 31/12/2026).
    if (deps.chat.readImages && hasUnreadImage(snap.messages, now, S.vision)) {
        try {
            const msgs = await deps.chat.readImages(pageId, conversationId, snap.messages);
            const unread = new Set(snap.messages.filter((m) => m.imageText === undefined).map((m) => m.id));
            const fresh = msgs.filter((m) => m.kind === "customer" && unread.has(m.id) && m.imageText).map((m) => m.imageText!).join(" | ");
            const turnB = analyzeTurn(msgs, instantMs);
            if (turnB.turnMessageId === turnId) {
                snap = { ...snap, messages: msgs };
                turn = turnB;
                imageText = turnImageText(turn.turnMessages);
                const inTurn = new Set(turn.turnMessages.map((m) => m.id));
                lateImageText = msgs.filter((m) => m.kind === "customer" && unread.has(m.id) && !inTurn.has(m.id) && m.imageText)
                    .map((m) => m.imageText!).join("\n");
                media = mediaOnlyTurn(turn);
                base.customerText = logText();
            }
            step("image_read", !!fresh, fresh ? truncate(fresh, 160) : "không đọc được chữ nào từ ảnh");
        } catch (e) { step("image_read", false, errText(e)); }
    }

    // ── 5b. Món của hội thoại (21/12/2026): camp khách bấm vào → món (màn "Camp → Sản phẩm"), không có thì món mặc định của page.
    // Có món → AI chỉ chat món đó, kiến thức = hồ sơ ĐÃ DUYỆT của món (bỏ truy xuất). Hồ sơ chưa duyệt → chuyển Sale (AI không nói ngoài hồ sơ).
    let focus: ProductFocus | null = null;
    // Page bật từ màn Chatbot Sỹ Anh (takeover.lane) không chat theo hồ sơ món của kho: chỉ kịch bản Pancake + landing page (30/12/2026).
    if (deps.focus && !S.takeover.lane) {
        try {
            focus = await deps.focus.resolve({ pageId, pageMarket: page.market, adId: snap.conversation?.adId || null, defaultKey: S.product.key });
            if (focus?.country) languageMarket = focus.country;
        } catch (e) {
            step("product", false, errText(e));
            if (!lastAttempt) return { kind: "retry", reason: "product_read_failed", error: errText(e), trace };
        }
        if (focus) {
            step("product", focus.approved, `${focus.name}${focus.source === "camp" ? ` · camp ${focus.campaignName}` : " · món mặc định của page"}`
                + `${focus.country ? ` · ${focus.country}` : ""}${focus.approved ? "" : " · hồ sơ CHƯA duyệt"}`);
            if (!focus.approved) return escalate("product_not_ready");
        } else if (snap.conversation?.adId) step("product", false, `quảng cáo ${snap.conversation.adId} chưa nối được món — dùng kiến thức page`);
    }

    // ── 6. Sổ luật POS (tin đầu tiên / từ khoá / regex) — xét TRƯỚC tin không chữ: ảnh ở tin đầu vẫn là việc của POS ──
    const rules = await deps.store.listPosRules(pageId);
    const pre = matchPreRules(rules, text, turn.isFirstTurn);
    if (pre) { step("pos_rule", true, pre.label); return finish("skipped", `pos_rule:${pre.rule.id}`); }
    step("pos_rule", true, "không luật nào khớp");
    // Chatbot Sỹ Anh — AI làm thay Botcake: lần đầu khách nhắn (chưa ai phía shop nói gì) và page đã chọn sản phẩm có hồ sơ ĐÃ DUYỆT
    // (takeover.product_key) → chào hàng. Gộp nhánh chat theo sản phẩm (26/12/2026): hội thoại đã có MÓN theo camp (focus) dùng tin chào
    // soạn sẵn của món (runGreeting) — lối này không chạy ở đó, kẻo khách nhận hai tin chào.
    const state0 = await deps.store.getConversationState(pageId, conversationId);
    const candidatesAll = await deps.store.knowledgeCandidates({ pageId, market: page.market });
    let candidates = candidatesAll.filter((e) => inScope(e, pageId, page.market, now));
    // Gộp main (26/12/2026, Tuân: "những cái trùng nhau thì bạn chọn tôi làm", "có thể bỏ qua Sỹ Anh"): lối bán hàng của Chatbot Sỹ Anh
    // (luật SELLING, thuyết phục khách do dự, chào khi khách chỉ "hi", im khi khách chỉ "ok", luật chat chung, cụm hay bịa) CHỈ chạy ở page
    // bật một công tắc của Sỹ Anh (chào / nhắc / bình luận — mặc định tắt) và không chat theo món. Page khác chạy y như trước khi gộp.
    const syAnh = !focus?.approved && syAnhLane(S.takeover);
    markEveryReply = !!syAnh && S.mark_unread_after_reply;
    const main = focus?.approved ? null : mainProduct(candidates, S.takeover.product_key);
    // Chatbot Sỹ Anh ĐỘC LẬP với AI Chatbot: page chạy lối Sỹ Anh, không chọn sản phẩm chính → chỉ đọc kiến thức của RIÊNG page (kịch bản
    // Pancake, landing page, mục nhập tay cho page) — không đọc kho POS, kiến thức chung / theo nước của AI Chatbot, mục máy học từ tin cũ
    // (script-step.ts → scriptOnlyKnowledge). Page khác: bỏ mẫu điền thông tin và câu chỉ có ảnh của kịch bản (trước đây không được nhập)
    // → chạy y như cũ.
    const scriptPage = !!syAnh && !main;
    if (scriptPage) {
        const before = candidates.length;
        candidates = ldpProducts(scriptOnlyKnowledge(candidates, pageId), pageId);
        step("script_only", hasScript(candidates, pageId), `Chatbot Sỹ Anh chỉ đọc kiến thức riêng của page: còn ${candidates.length} mục, bỏ ${before - candidates.length} mục của kho / AI Chatbot / học từ tin cũ`
            + `${hasScript(candidates, pageId) ? "" : " · page CHƯA có kịch bản Pancake"}`);
    } else candidates = withoutScriptExtras(candidates);
    const nobodySpoke = !turn.priorMessages.some((m) => m.kind !== "customer" && m.kind !== "system");
    const opening = S.takeover.opening && !!main && nobodySpoke && !state0?.lastAiReplyAt && !greeted;
    // Ghi vào dấu vết: lượt NGHE THỬ có lý do "shadow_mode" nên Tổng quan đếm "khách mới đã chào" theo bước này (admin-takeover.ts).
    if (opening) step("opening", true, "khách mới — soạn tin chào hàng");
    // Chat theo KỊCH BẢN PANCAKE (29/12/2026, Sỹ Anh: "dựa vào pancake và trả lời khách"): page bật Chào khách mới mà KHÔNG chọn sản phẩm
    // chính → khách mới nhận nguyên câu CHÀO HÀNG của kịch bản + ảnh (script-step.ts). Chỉ ở lối Sỹ Anh; page khác không đổi.
    // Page NHIỀU kịch bản, mỗi kịch bản một sản phẩm (29/12/2026): quảng cáo khách bấm → camp → kịch bản cùng tên; không thì kịch bản đã dùng
    // ở lượt trước / khách gọi tên món. Ra kịch bản → chỉ chat bằng kịch bản đó (+ kịch bản chung). Không ra → AI hỏi khách quan tâm món nào.
    let scriptPick: ScriptSet[] = [];
    let scriptChosen = "";
    /** Khách vừa gõ số chọn món trong danh sách → gửi bảng giá món đó, không gọi AI. */
    let pickedByNumber = false;
    const sets = syAnh && !main ? scriptSets(candidates, pageId) : [];
    if (sets.length) {
        let how = "";
        let camp: ScriptCamp | null = null;
        const adId = snap.conversation?.adId || null;
        const lastShop = [...turn.priorMessages].reverse().find((m) => m.kind !== "customer" && m.kind !== "system" && !!m.text)?.text || "";
        const byNumber = menuChoice(text, lastShop, sets);
        if (byNumber) { scriptChosen = byNumber; how = "khách chọn số trong danh sách"; pickedByNumber = true; }
        if (!byNumber && adId && deps.scriptCamp) {
            try { camp = await deps.scriptCamp(pageId, adId); } catch (e) { step("script", false, `không tra được quảng cáo ${adId}: ${errText(e)}`); }
            if (camp) {
                const names = camp.campNames;
                scriptChosen = matchScript(camp.productText, sets.map((s) => ({ ...s, campNames: names[s.key] || [] }))) || "";
                if (scriptChosen) how = `quảng cáo khách bấm · camp ${camp.campaignName}`;
            }
        }
        if (!scriptChosen && state0?.scriptKey && sets.some((s) => s.key === state0.scriptKey)) { scriptChosen = state0.scriptKey; how = "món của hội thoại từ lượt trước"; }
        if (!scriptChosen) { scriptChosen = mentionedScript(text, sets) || ""; if (scriptChosen) how = "khách gọi tên món"; }
        if (!scriptChosen && sets.length === 1) { scriptChosen = sets[0].key; how = "page chỉ có một kịch bản theo sản phẩm"; }
        if (scriptChosen) {
            step("script", true, `kịch bản "${sets.find((s) => s.key === scriptChosen)?.name}" — ${how}`);
            candidates = scopeToScript(candidates, scriptChosen);
            if (scriptChosen !== state0?.scriptKey) await deps.store.setConversationScript?.(pageId, conversationId, scriptChosen).catch(() => undefined);
        } else {
            scriptPick = sets;
            candidates = labelScripts(candidates);
            step("script", false, `page có ${sets.length} kịch bản (${sets.map((s) => s.name).join(", ")}) — chưa rõ khách hỏi món nào`
                + `${camp ? ` · camp "${camp.campaignName}"${camp.productText ? ` (ô sản phẩm "${camp.productText}")` : ""} chưa gắn kịch bản` : adId ? ` · quảng cáo ${adId} chưa tra ra camp` : " · khách không đến từ quảng cáo"}`);
        }
    }
    const firstContact = nobodySpoke && !state0?.lastAiReplyAt && !greeted;
    /** Khách mới ở page nhiều kịch bản mà chưa rõ món → AI chào + hỏi khách quan tâm món nào (thay tin chào hàng). */
    const pickHello = !!syAnh && S.takeover.opening && firstContact && scriptPick.length > 1;
    const scriptHello = syAnh && S.takeover.opening && !main && firstContact && !pickHello ? scriptOpening(candidates, pageId) : null;
    if (S.takeover.product_key && !main && !focus?.approved) step("main_product", false, "sản phẩm của page chưa duyệt hồ sơ (hoặc chưa đồng bộ POS)");
    // Chatbot Sỹ Anh — khách CHỈ gửi ghi âm (luật chat 28/12/2026): nhờ khách nhắn chữ bằng câu soạn sẵn theo ngôn ngữ khách, không gọi AI.
    // Ghi âm lần hai liền nhau thì `media` = null → dòng dưới chuyển Sale. Chưa khai câu cho ngôn ngữ nào → cũng chuyển Sale như cũ.
    if (!text && media === "voice" && syAnh && !opening && !scriptHello && !pickHello) {
        const priorTexts = turn.priorMessages.filter((m) => m.kind === "customer").map((m) => m.text);
        const lang = [requestedLanguage(priorTexts), conversationLanguage(priorTexts, state0?.language), S.voice.language.split("-")[0].toLowerCase(), S.market_language[page.market || ""]]
            .find((l) => !!l && (vietnameseOk() || !String(l).startsWith("vi"))) || "en";
        classification = { language: lang, primaryIntent: "general", questions: [{ text: "[ghi âm]", intent: "general" }], productMentions: [], searchQueries: [],
            isFollowUp: true, topicChanged: false, needsHuman: false, injectionSuspected: false, confidence: 1, source: "rule" };
        const askedToType = await runVoiceNoteReply({ deps, S, page, pageId, conversationId, turnId, state: state0, classification, questions: classification.questions,
            trace, base, finish, escalate, preSend, pace, send });
        if (askedToType) return askedToType;
    }
    if (!text && !imageText && !((stickerOnly || media) && focus?.approved) && !opening && !scriptHello && !pickHello) return escalate("non_text");
    // Khách hỏi "bạn là bot à?" → Sale vào (AI không nhận là người, cũng không tự khai là máy — 20/12/2026).
    const botQ = keywordHit(text, S.bot_question_keywords);
    if (botQ) { step("bot_question", true, botQ); return escalate("asked_if_bot"); }
    // Tin chào soạn sẵn của món ở tin ĐẦU của khách (page bật "AI chào hàng" — Botcake tắt chào hàng): không gọi AI.
    // Khách hỏi luôn ở tin đầu → sau tin chào AI trả lời tiếp các câu đó (answerTurn); không hỏi gì thì lượt ghi là "greeting".
    if (!greeted && focus?.approved && S.product.greeting && focus.greeting.trim() && isFirstContact(snap, turn)) {
        const g = await runGreeting({ deps, S, page, pageId, conversationId, turnId, state: await deps.store.getConversationState(pageId, conversationId),
            trace, base, finish, escalate, preSend, pace, send, focus });
        // `"… in g"` cả hai nhánh: bản build test (tsc không strict) không thu hẹp union sau `return`.
        if (g && "stop" in g) return g.stop;
        if (g && "greeted" in g) greeted = g.greeted;
    }
    if (!greeted && scriptHello) {
        const g = await runScriptOpening({ deps, S, page, pageId, conversationId, turnId, state: state0, trace, base, finish, escalate, preSend, pace, send,
            entry: scriptHello, customerName: snap.conversation?.customerName || null });
        if (g && "stop" in g) return g.stop;
        if (g && "greeted" in g) greeted = g.greeted;
    }
    const chosen = pickedByNumber && !greeted ? chosenEntry(candidates, scriptChosen) : null;
    if (chosen) {
        const g = await runScriptOpening({ deps, S, page, pageId, conversationId, turnId, state: state0, trace, base, finish, escalate, preSend, pace, send,
            entry: chosen, customerName: snap.conversation?.customerName || null });
        if (g && "stop" in g) return g.stop;
        if (g && "greeted" in g) {
            const done = g.greeted;
            return finish(done.shadow ? "shadow" : "answered", done.shadow ? "shadow_mode" : "product_chosen", { answer: done.text, sentMessageId: done.sentMessageId });
        }
    }
    const answerTurn = async (): Promise<RouterOutcome> => {
        // Lượt đầu chỉ là sticker: tin chào đã đủ.
        if (greeted && stickerOnly) return finish("skipped", "greeting_only");
        if (greeted && media) { await markUnreadForSale(deps, S, base, trace); return finish("skipped", "greeting_only"); }
        // Chủ đề page không cho AI trả lời (giá sỉ, đối thủ, cam kết chữa bệnh…) → chuyển Sale, không tốn lượt AI.
        // Chữ trong ảnh khách gửi cũng xét (ảnh trang đối thủ, bảng giá sỉ…) — luật này chỉ CHUYỂN Sale nên báo nhầm vẫn an toàn.
        const anyImageText = [imageText, lateImageText].filter(Boolean).join("\n");
        const forbidden = forbiddenTopicHit(text, S.forbidden_topics) || (anyImageText ? forbiddenTopicHit(anyImageText, S.forbidden_topics) : null);
        if (forbidden) { step("forbidden_topic", true, forbidden); return escalate(`forbidden_topic:${forbidden}`); }

        // Chatbot Sỹ Anh — lời kết ("ok po", "cảm ơn shop", 👍) khi shop không hỏi gì và không có đơn dở → im, khỏi nhắn thừa, không tốn AI.
        // Hội thoại chat theo món (focus) giữ lối riêng: khách chỉ cảm ơn sau bảng giá → AI đáp ngắn giữ nhịp về đơn (thanksNudgeOk, Tuân 21/12/2026).
        // Lượt bot trước là lượt thuyết phục thì "salamat, bye" vẫn là lời từ chối (xét ở bước phân loại) — không im ở đây.
        if (syAnh && isClosingOnly(text, S.closing_phrases) && turn.priorMessages.some((m) => m.kind !== "customer" && m.kind !== "system")
            && !shopJustAsked(turn.priorMessages) && state0?.lastIntent !== "objection"
            && !(S.orders.enabled && await deps.store.getOrderDraft(pageId, conversationId, S.orders.draft_hours * 3600_000))) {
            step("closing_only", true);
            return finish("skipped", "closing_only");
        }

        // ── 7. Trần chi phí + số lượt trả lời ──
        const [costDay, costMonth] = await Promise.all([deps.store.costSince(vnDayStart(now)), deps.store.costSince(vnMonthStart(now))]);
        if (costDay >= S.daily_cost_limit_usd || costMonth >= S.monthly_cost_limit_usd) {
            step("budget", false, `ngày $${costDay.toFixed(4)} / tháng $${costMonth.toFixed(4)}`);
            // Đã gửi tin chào: không gửi thêm câu báo chuyển Sale sau một câu "hi" — lượt ghi là đã chào (câu hỏi kèm theo: Sale thấy chưa đọc).
            return greeted ? finish("skipped", "budget_exceeded") : escalate("budget_exceeded");
        }
        // Trần câu AI theo TỪNG hội thoại (từng người nhắn): quá N câu / giờ hoặc M câu / 24 giờ thì dừng, còn lại trả lời thoải mái (21/12/2026).
        const [hourReplies, dayReplies] = await Promise.all([
            deps.store.countAiRepliesSince(pageId, conversationId, now - 60 * MIN),
            deps.store.countAiRepliesSince(pageId, conversationId, now - 24 * 60 * MIN),
        ]);
        const overDay = dayReplies >= S.max_replies_per_conversation_day;
        const overLimit = overDay || hourReplies >= S.max_replies_per_conversation_hour;
        // Đang lên đơn dở thì KHÔNG cắt vì trần số câu (khách vừa "ok" mà bị chuyển Sale, không có đơn) — đơn có trần riêng `orders.max_turns`.
        const midOrder = S.orders.enabled && overLimit
            && !!(await deps.store.getOrderDraft(pageId, conversationId, S.orders.draft_hours * 3600_000));
        if (overLimit && !midOrder) return escalate(overDay ? "reply_limit_day" : "reply_limit");

        // ── 8. Phân loại (model nhẹ; lỗi → bộ dự phòng không cần AI) ──
        const state = await deps.store.getConversationState(pageId, conversationId);
        // ── Đọc lại đơn (readback.ts, 28/12/2026 — Tuân): chat theo sản phẩm, khách gửi ĐỦ thông tin mua ngay → tin đọc lại (tên, SĐT, địa chỉ,
        // số set, tổng tiền); khách "ok" với tin đó → cảm ơn + báo Sale. "Ok" khi đơn CHƯA đủ thì AI hỏi tiếp phần thiếu, không phải chốt.
        const rbOn = !!focus?.approved && S.order_readback.enabled;
        const rbTitles = rbOn ? readbackTitles(S.order_readback) : [];
        const rbSent = rbOn && turn.priorMessages.some((m) => m.kind === "ai_self" && !!m.text && rbTitles.some((t) => m.text.includes(t)));
        // Tin đọc lại đang chờ khách trả lời: trạng thái hội thoại "order_readback" + tin đọc lại của AI là tin shop gần nhất (Sale chưa vào).
        const rbWaiting = rbOn && state?.lastIntent === "order_readback" ? pendingReadback(turn.priorMessages, rbTitles) : null;
        if (rbWaiting) step("order_readback", true, "khách trả lời tin đọc lại đơn");
        const plainYes = !!rbWaiting && isPlainYes(text, [...S.order_readback.yes_phrases, ...S.closing_phrases], stickerOnly);
        // Ngôn ngữ quen của page = ngôn ngữ chủ đạo của kiến thức RIÊNG page (trả lời nhanh Pancake, mục tự học) — để câu rất ngắn
        // như "cod ba?" không bị AI phân loại đoán thành tiếng Việt (28/11/2026).
        // Page đặt ngôn ngữ chính (Cài đặt theo page → giọng) thì dùng luôn.
        // Page chưa đặt + chưa có kiến thức riêng (page chat theo sản phẩm) → ngôn ngữ thường dùng của khách nước đó (`market_language`, 21/12/2026:
        // "hm po 1set" ở page UAE bị đoán tiếng Việt, AI trả lời tiếng Việt).
        const shopLanguage = (S.voice.language ? S.voice.language.split("-")[0].toLowerCase() : "")
            || dominantLanguage(candidates.filter((e) => e.scope === "page" && e.pageId === pageId).map((e) => `${e.title}\n${e.content}`))
            || S.market_language[page.market || ""] || "";
        const recentProductTitles = (state?.lastProducts || [])
            .map((id) => candidates.find((e) => e.id === id)?.title).filter((x): x is string => !!x);
        // Chữ viết tắt của khách ("hm" = how much) → chú thích nghĩa cho AI phân loại + AI viết (`chat_shorthand`, 21/12/2026).
        const withShorthand = <M extends { kind: string; text: string }>(ms: M[]) =>
            ms.map((m) => (m.kind === "customer" && m.text ? { ...m, text: annotateShorthand(m.text, S.chat_shorthand) } : m));
        const history = historyLines(withShorthand(turn.priorMessages), S.context_messages, S.context_chars);
        const turnTextLines = turnLines(withShorthand(turn.turnMessages));
        let classifierDown = false;
        if (!text && (opening || pickHello)) {
            classification = silentFirstContact(shopLanguage || "en");       // tin đầu chỉ có sticker / ảnh → chào hàng, không cần phân loại
        } else if (stickerOnly || media) {
            classification = { language: "", primaryIntent: "general", questions: [{ text: media ? MEDIA_QUESTION : STICKER_QUESTION, intent: "general" }], productMentions: [], searchQueries: [],
                isFollowUp: true, topicChanged: false, needsHuman: false, injectionSuspected: false, confidence: 1, source: "rule" };
            step("classify", true, media ? "khách chỉ gửi ảnh / ghi âm — hỏi lại bằng chữ, Sale xem ảnh" : "khách thả sticker / like — đáp ngắn, không gọi AI phân loại");
        } else try {
            const p = buildClassifierPrompt({ pageName: page.name, history, turn: turnTextLines, recentProducts: recentProductTitles, shopLanguage });
            const r = await callJson(deps, usage, "classify", p.system, p.user, S.classifier_max_tokens, 0, (t) => parseClassification(t, safeText));
            classification = r;
            step("classify", !!r, r ? `${r.primaryIntent} · ${r.language} · ${r.confidence}` : "JSON không hợp lệ → dự phòng");
        } catch (e) {
            if (e instanceof AiError && e.code === "budget") return escalate("budget_exceeded");
            step("classify", false, errText(e));
            // AI nghẽn tạm thời (quá lượt / phút, mạng, 5xx) → chờ rồi thử lại, đừng đoán ý khách bằng bộ dự phòng khi còn lượt thử.
            if (!lastAttempt && e instanceof AiError && e.retryable) return { kind: "retry", reason: "ai_error", error: errText(e), trace };
            classifierDown = true;
        }
        // Lượt CHỈ có ảnh mà AI phân loại hỏng: bộ dự phòng không có chữ nào để đoán → chuyển Sale như trước khi đọc ảnh (bot không im lặng).
        if (!classification && !text && imageText) return escalate("non_text");
        if (!classification) classification = fallbackClassify(safeText);
        if (!text && imageText) {
            // Câu hỏi rỗng (AI không tách câu nào, bộ phân loại lấy chữ gõ = "") → câu hỏi là tấm ảnh; chữ trong ảnh có câu lệnh lạ → nghi chèn lệnh.
            const photo = `[photo the customer sent: ${redactPii(truncate(imageText, 400))}]`;
            classification = { ...classification, questions: classification.questions.map((q) => (q.text ? q : { ...q, text: photo })) };
        }
        const seenImageText = [imageText, lateImageText].filter(Boolean).join("\n");
        if (seenImageText && !classification.injectionSuspected && looksLikeInjection(seenImageText)) classification = { ...classification, injectionSuspected: true };
        let convLanguage = conversationLanguage(turn.priorMessages.filter((m) => m.kind === "customer").map((m) => m.text), state?.language);
        // Ảnh / sticker không có chữ, khách trước đó mới chỉ "hi": nói tiếp thứ tiếng shop vừa nhắn, không đổi sang tiếng quen của nước (Đài Loan → Trung).
        if (!convLanguage && (stickerOnly || media)) {
            const shopText = [...turn.priorMessages].reverse().find((m) => m.kind !== "customer" && m.kind !== "system" && m.text)?.text;
            const d = shopText ? detectLanguage(shopText) : "unknown";
            if (d !== "unknown") convLanguage = d;
        }
        // Chatbot Sỹ Anh — khách XIN ngôn ngữ khác ("Urdu please", "my language Hindi"): từ đó viết hẳn bằng ngôn ngữ ấy (language-request.ts).
        const wanted = syAnh ? requestedLanguage([...turn.priorMessages, ...turn.turnMessages].filter((m) => m.kind === "customer").map((m) => m.text)) : null;
        const language = wanted && (vietnameseOk() || wanted !== "vi") ? wanted
            : resolveTurnLanguage(classification.language, safeText, shopLanguage, S.kanji_language[page.market || ""], convLanguage, vietnameseOk());
        if (language !== classification.language) {
            step("language", true, `${classification.language || "?"} → ${language} (khách đang dùng: ${convLanguage || "chưa rõ"} · ngôn ngữ quen của page: ${shopLanguage || "chưa rõ"})`);
            classification = { ...classification, language };
        }

        // "Mắc quá", "để suy nghĩ": chỉ tính là do dự khi khách đã nghe giá (sales.ts → settleObjection).
        let settled = settleObjection(classification, turn.priorMessages);
        // Chatbot Sỹ Anh: "không mua nữa" / cảm ơn-tạm biệt ngay sau lượt thuyết phục cũng là từ chối (sales.ts → refusalAsObjection).
        if (syAnh && !settled.objection) settled = refusalAsObjection(settled.classification, turn.priorMessages, state?.lastIntent, safeText);
        classification = settled.classification;

        const allQuestions = classification.questions.length ? classification.questions : [{ text: safeText, intent: classification.primaryIntent }];

        // ── 8b. LÊN ĐƠN (page bật `orders.enabled`): khách chốt đơn / đang có đơn dở → AI hỏi thông tin, soát, khách xác nhận, tạo đơn POS ──
        // Khách mới bấm "I want to order" từ quảng cáo mà chưa nói lấy mấy → gửi bảng giá trước (như Botcake), chưa hỏi địa chỉ / chưa chuyển Sale.
        const openingOrder = opening && classification.primaryIntent === "order" && !/[0-9０-９]/.test(text);
        const orderRule = S.orders.enabled && deps.pos && !openingOrder ? S.order_countries[page.market || ""] : undefined;
        if (orderRule) {
            const out = await runOrderStep({
                deps, S, page, rule: orderRule, pageId, conversationId, turnId, turn, snap, state, candidates, classification, questions: allQuestions,
                now, usage, trace, base, text, lastAttempt, finish, escalate, preSend, pace, send,
            });
            if (out) return out;
        }

        // ── 9. Luật POS theo ý định (vd hỏi giá) + ý định phải chuyển Sale ──
        const covered = intentsCoveredByPos(rules);
        const posQs = allQuestions.filter((q) => covered.has(q.intent));
        const questions = allQuestions.filter((q) => !covered.has(q.intent));
        if (!questions.length) {
            step("pos_rule_intent", true, posQs.map((q) => q.intent).join(", "));
            return finish("skipped", `pos_rule:intent:${[...new Set(posQs.map((q) => q.intent))].join(",")}`);
        }
        // Chat theo sản phẩm, AI chưa tự lên đơn (21/12/2026, test page Marikit): câu đặt hàng do AI trả lời theo hồ sơ — khách chọn số lượng
        // ("2 po") → hỏi thông tin đặt hàng như Botcake; khách GỬI thông tin (có SĐT) → AI cảm ơn + nói bước tiếp theo hồ sơ (vd khách hẹn ngày
        // nhận: "hôm đó shop nhắn xác nhận rồi gửi hàng"), sau đó đánh dấu chưa đọc để Sale lên đơn (orderInfo). Page không chat theo sản phẩm
        // hoặc page bật AI tự lên đơn: như cũ.
        // Chatbot Sỹ Anh (28/12/2026 — luật chat của chủ shop: "khách nói muốn mua = đã chốt → xin thông tin giao hàng ngay"): page của Sỹ Anh
        // cũng để AI tự xin tên / SĐT / địa chỉ rồi báo Sale lên đơn, không chuyển Sale ngay từ câu "I'll take 2".
        const orderAsk = (q: { intent: string }) => q.intent === "order" && (!!focus?.approved || !!syAnh) && !orderRule;
        const orderInfo = questions.some(orderAsk) && safeText.includes("[sđt]");
        const handoff = questions.find((q) => HANDOFF_INTENTS.has(q.intent) && !orderAsk(q) && !(openingOrder && q.intent === "order"));
        // Bộ phân loại bật needs_human cho mọi câu "muốn đặt hàng" — lượt CHỈ gồm câu chọn số lượng (orderAsk) thì không tính.
        // Khách vừa đặt vừa hỏi giá / ship ("I want to order 1 set how much") cũng là lượt mua: khiếu nại / đòi gặp người đã nằm ở `handoff`.
        const needsHuman = classification.needsHuman && !questions.some(orderAsk) && !openingOrder;
        if (needsHuman || handoff) return escalate(`intent:${handoff?.intent || "needs_human"}`, { questions });
        // Câu ngoài luồng (giải toán, thời sự…): CHỈ toàn câu ngoài luồng → từ chối khéo (image-step.ts → runOffTopicReply), không chuyển Sale;
        // lẫn với câu hỏi thật → chỉ trả lời câu thật (luật 7 của lời nhắc: không trả lời câu ngoài luồng, không tính là "chưa trả lời được").
        const offTopic = questions.filter((q) => q.intent === "off_topic");
        // Sau tin chào: câu không rõ ý ("Hm", "?") coi như chỉ chào — tin chào đã đủ, không trả lời thêm một tin cho có.
        const asked = questions.filter((q) => q.intent !== "greeting" && q.intent !== "off_topic" && !(greeted && q.intent === "unknown"));
        // Lượt CHỈ có ảnh mà AI không thấy câu hỏi nào (ảnh tự chụp, ảnh hàng đã nhận…) → Sale xem ảnh, như trước khi đọc ảnh.
        if (!text && imageText && !asked.length && !rbWaiting && !greeted) return escalate("non_text", { questions });
        // Khách chỉ cảm ơn / chào giữa cuộc chat ("Thanks Po Maam" sau bảng giá) → đáp một câu ngắn giữ nhịp về đơn (như sticker).
        const thanks = !asked.length && !rbWaiting && thanksNudgeOk({
            focus: !!focus?.approved, greeted: !!greeted, intents: questions.map((q) => q.intent), lastIntent: state?.lastIntent,
            reserved: !!state?.reservationLoggedAt,
            customerTexts: [...turn.priorMessages, ...turn.turnMessages].filter((m) => m.kind === "customer").map((m) => m.text),
            readback: rbOn, readbackSent: rbSent,
        });
        if (thanks) {
            step("thanks", true, "khách chỉ cảm ơn / chào giữa chừng — đáp một câu ngắn giữ nhịp về đơn");
            classification = { ...classification, primaryIntent: "greeting" };
        }
        let real: Question[] = thanks ? [{ text: THANKS_QUESTION, intent: "general" as const }] : asked;
        // Khách chỉ "ok" / cảm ơn sau tin đọc lại đơn → lượt này là câu trả lời cho tin đọc lại (đồng ý → cảm ơn).
        if (rbWaiting && !real.length) real = [{ text: READBACK_QUESTION, intent: "order" as const }];
        // Câu cảm ơn không phải việc của Sale: AI không viết được / câu bị loại thì im, không chuyển Sale.
        const quiet = (why: string) => { step("thanks", false, `${why} — câu cảm ơn, không chuyển Sale`); return finish("skipped", "greeting_only"); };
        if (greeted && !real.length) return finish("skipped", "greeting_only");
        if (!real.length && offTopic.length) {
            const declined = await runOffTopicReply({ deps, S, page, pageId, conversationId, turnId, state, classification, questions: offTopic,
                trace, base, finish, escalate, preSend, pace, send });
            if (declined) return declined;
            return escalate("no_knowledge", { questions: offTopic });
        }
        // Page nhiều sản phẩm chưa rõ món: chào / hỏi giá / muốn mua / hỏi "bán gì" → gửi DANH SÁCH sản phẩm (ảnh + số) cho khách chọn,
        // mỗi hội thoại một lần. Câu hỏi khác (giao hàng, chất liệu…) AI vẫn trả lời như cũ.
        const menuIntents = new Set(["general", "unknown", "price", "promotion", "order"]);
        if (scriptPick.length > 1 && !greeted && !rbWaiting && !classification.productMentions.length && !hintsProduct(text, scriptPick)
            && asked.every((q) => menuIntents.has(q.intent) || ASKS_CATALOG_RE.test(text))
            && !menuWasSent(turn.priorMessages.filter((m) => m.kind !== "customer").map((m) => m.text || ""), scriptPick)) {
            const menu = productMenu(candidates, scriptPick, turnLanguage());
            step("product_menu", true, `gửi danh sách ${scriptPick.length} sản phẩm cho khách chọn`);
            const checked = await preSend(menu.text, null, questions);
            if ("stop" in checked) return checked.stop;
            const { S2, page2 } = checked;
            if (!canSendLive(S2, conversationId)) return finish("shadow", S2.mode === "live" ? "not_in_live_test_list" : "shadow_mode", { answer: menu.text });
            if (!page2.canSend) return escalate("no_page_token", { draft: menu.text });
            const paced = await pace(S2);
            if (paced) return paced;
            if (S2.images.enabled) await sendMenuPhotos(deps, pageId, conversationId, turnId, menu.photos, trace);
            const d = await send(menu.text, questions);
            if ("stop" in d) return d.stop;
            await saveState(deps, pageId, conversationId, state, { language: classification.language || "", products: [], intent: "product_menu", replied: true });
            return finish("answered", "product_menu", { answer: menu.text, sentMessageId: d.sent.messageId || null });
        }
        // Chatbot Sỹ Anh — chỉ "hi" / sticker / "I want to order": chào hàng; soạn không xong thì chào bằng câu mẫu, không làm phiền Sale vì một chữ "hi".
        const introOnly = opening && (!real.length || openingOrder);
        if (introOnly) real = [INTRO_QUESTION];
        // Page nhiều kịch bản, khách mới chỉ "hi" / bấm quảng cáo chưa gắn kịch bản → hỏi khách quan tâm món nào.
        const pickOnly = pickHello && !real.length;
        if (pickOnly) real = [PICK_QUESTION];
        /** Khách "ok" với tin đọc lại mà AI không viết được câu cảm ơn → câu soạn sẵn (`order_readback.thanks_messages`), báo Sale lên đơn. */
        const readbackThanksReply = async (why: string): Promise<RouterOutcome | null> => {
            const w = rbWaiting;
            const msg = readbackThanks(S.order_readback, classification?.language);
            if (!w || !plainYes || !msg) return null;
            step("order_readback", true, `AI không viết được câu cảm ơn (${why}) — gửi câu soạn sẵn`);
            const checked = await preSend(msg, null, questions);
            if ("stop" in checked) return checked.stop;
            const { S2, page2, snap2, turn2 } = checked;
            if (!canSendLive(S2, conversationId)) return finish("shadow", S2.mode === "live" ? "not_in_live_test_list" : "shadow_mode", { answer: msg });
            if (!page2.canSend) return null;
            const paced = greeted ? null : await pace(S2);
            if (paced) return paced;
            const d = await send(msg, questions, msg, greeted ? `${turnId}#a` : turnId);
            if ("stop" in d) return d.stop;
            await saveState(deps, pageId, conversationId, state, { language: classification?.language || "", products: [], intent: "order_confirmed", replied: true });
            await notifySale(deps, S2, page, snap2, turn2, base, "answered_order_confirmed", truncate(w.text, 900), trace);
            await markUnreadForSale(deps, S2, base, trace);
            return finish("answered", "answered_order_confirmed", { answer: msg, sentMessageId: d.sent.messageId || null });
        };
        const giveUp = async (reason: string, o: Parameters<typeof escalate>[1] = {}) => {
            const thanked = await readbackThanksReply(reason);
            if (thanked) return thanked;
            if (!introOnly && !pickOnly) return escalate(reason, o);
            step("opening", false, `không soạn được tin chào hàng (${reason}) — chào bằng câu mẫu`);
            return (await runGreetingReply({ deps, S, page, pageId, conversationId, turnId, state, classification: classification!, questions, trace, base,
                finish, escalate, preSend, pace, send })) || escalate(reason, { ...o, questions });
        };
        if (!real.length) {
            // Khách mới nhắn "hi" mà chưa ai từng nhắn → chào (greet_first_turn); còn lại (cảm ơn, ok…) thì im.
            const hello = S.greet_first_turn && syAnh && nobodySpoke && !greeted ? await runGreetingReply({ deps, S, page, pageId, conversationId, turnId, state, classification,
                questions, trace, base, finish, escalate, preSend, pace, send }) : null;
            return hello || finish("skipped", "greeting_only");
        }
        if (classification.injectionSuspected && real.every((q) => q.intent === "unknown" || q.intent === "general")) {
            return escalate("suspicious_input", { questions: real });
        }

        const objectionMax = S.objection_max_rounds;       // chỉ lối Chatbot Sỹ Anh có lượt thuyết phục (điều kiện ngay dưới)
        let objectionRound = 0;
        if (settled.objection && syAnh) {
            objectionRound = 1 + await deps.store.countObjectionReplies(pageId, conversationId, now - OBJECTION_WINDOW_MS);
            step("objection", objectionRound <= objectionMax, `khách do dự — lượt thuyết phục ${objectionRound}/${objectionMax}`);
            if (objectionRound > objectionMax) return escalate("objection_limit", { questions: real });
        }

        // ── 10. Truy xuất kiến thức cho từng câu hỏi ──
        const opts = {
            topK: S.top_k, minScore: S.min_retrieval_score, now, priceMaxAgeMs: S.price_max_age_hours * 3600_000,
            boostIds: [...(classification.isFollowUp && !classification.topicChanged ? state?.lastProducts || [] : []), ...(main ? [main.id] : [])],
            synonyms: S.synonyms,
        };
        const mainStale = main ? isPriceStale(main, now, S.price_max_age_hours * 3600_000) : false;
        // Chat theo sản phẩm: kiến thức = hồ sơ của món, không truy xuất — mọi câu coi là có dữ liệu, AI tự báo câu hồ sơ không có (unanswered).
        const perQuestion = real.map((q) => {
            if (focus?.approved) return { q, items: [] as ReturnType<typeof rankKnowledge>, best: 1 };
            if (q === PICK_QUESTION) {
                const items = scriptOpenings(candidates, scriptPick).map((entry) => ({ entry, score: 0.9, stalePrice: false, matchedTerms: [] as string[] }));
                return { q, items, best: items.length ? 0.9 : 0 };
            }
            const queries = questionQueries(q, classification!, real.length);
            const items = q.intent === "unknown" ? []
                : q.intent === "objection" ? objectionKnowledge(rankKnowledge(candidates, [...queries, ...S.objection_queries], opts), candidates, state?.lastProducts || [], S.top_k)
                : rankKnowledge(candidates, queries, opts);
            // Page bán một món (Chatbot Sỹ Anh): khách không gọi tên món nào thì kiến thức sản phẩm là món của page, không phải món khác cùng nước.
            const aboutProduct = opening || PRODUCT_QUESTION.has(q.intent) || (!!syAnh && q.intent === "order") || items.some((it) => it.entry.kind === "product");
            const kept = aboutProduct ? focusProduct(items, main, { mentions: classification!.productMentions, lastProducts: state?.lastProducts || [], stale: mainStale, opening }) : [...items];
            // Chủ shop có viết luật chat → AI được đọc luật để trả lời câu không có trong kiến thức; luật cũng không nói thì model bỏ trống → Sale.
            // Khách chốt mua ở page chat theo kịch bản → đưa mẫu xin thông tin / xác nhận đơn của kịch bản lên đầu để AI gửi đúng mẫu đó.
            if (scriptPage && q.intent === "order") {
                const have = new Set(kept.map((it) => it.entry.id));
                const forms = scriptForms(candidates, pageId);
                // Mẫu đã được tìm ra sẵn ở bước truy xuất cũng phải mang nhãn "gửi nguyên văn" như mẫu đưa thêm.
                for (let i = 0; i < kept.length; i++) { const f = forms.find((e) => e.id === kept[i].entry.id); if (f) kept[i] = { ...kept[i], entry: f }; }
                kept.unshift(...forms.filter((e) => !have.has(e.id)).map((entry) => ({ entry, score: 0.95, stalePrice: false, matchedTerms: [] as string[] })));
            }
            if (syAnh && S.house_rules && q.intent !== "unknown") kept.push(ownerRulesItem());
            return { q, items: kept, best: kept[0]?.score ?? 0 };
        });
        const answerable = perQuestion.filter((x) => x.best >= S.min_retrieval_score);
        const unanswerable = perQuestion.filter((x) => x.best < S.min_retrieval_score).map((x) => x.q);
        const merged = mergeRetrieved(answerable.flatMap((x) => x.items).filter((it) => it.entry.id), S.top_k);
        if (answerable.length && S.house_rules && syAnh) merged.push(ownerRulesItem());     // không chiếm chỗ của kiến thức trong top-k
        retrievedLog = focus?.approved
            ? [{ id: FOCUS_SOURCE_ID, title: `Hồ sơ: ${focus.name}${focus.campaignName ? ` · camp ${focus.campaignName}` : ""}`, score: 1, stale: false }]
            : merged.map((it) => ({ id: it.entry.id, title: it.entry.title, score: round3(it.score), stale: it.stalePrice }));
        step("retrieve", answerable.length > 0, `${candidates.length} mục trong phạm vi · ${answerable.length}/${real.length} câu có dữ liệu`);
        // Khách xin xem ảnh ("gửi ảnh", "pic po") → ảnh sản phẩm của page được gửi, kể cả ảnh chưa gắn mục kiến thức.
        const wantsImages = S.images.enabled && (keywordHit(text, S.image_request_keywords) !== null || (opening && S.takeover.opening_images > 0));
        const maxImages = opening ? S.takeover.opening_images : S.images.max_per_turn;
        const maxChars = opening ? Math.max(S.max_answer_chars, S.takeover.opening_max_chars) : S.max_answer_chars;
        if (!answerable.length) {
            // Không có gì để trả lời bằng chữ nhưng page có ảnh → câu ngắn + ảnh (image-step.ts); không có ảnh → Sale.
            const img = wantsImages ? await runImageReply({ deps, S, page, pageId, conversationId, turnId, state, classification, questions: real,
                trace, base, finish, escalate, preSend, pace, send }) : null;
            // AI phân loại hỏng → tìm không ra vì bot không hiểu câu, không phải vì shop thiếu kiến thức (đừng đưa vào Dạy AI).
            return img || escalate(classifierDown ? "ai_error" : "no_knowledge", { questions: real });
        }
        if (unanswerable.length && !S.allow_partial_answers) return escalate("no_knowledge_partial", { questions: unanswerable });

        // ── 11. Sinh câu trả lời + soát căn cứ ──
        const knowledge = focus?.approved ? `[#${FOCUS_SOURCE_ID}] ${focus.name} (hồ sơ sản phẩm)\n${focus.knowledge}` : stripPlaceholders(renderKnowledge(merged, Math.max(1500, S.context_chars), now));
        // Ảnh được đưa cho AI chọn: ảnh sản phẩm gắn mục kiến thức vừa truy xuất + (tuỳ luật) ảnh phản hồi của khách.
        // Khách nghi ngờ / còn do dự ở lượt thuyết phục thứ hai → được đưa ảnh phản hồi thật cho AI chọn.
        const doubt = forbiddenTopicHit(text, S.feedback_doubt_keywords) !== null || objectionRound > 1;
        const offeredImages = !S.images.enabled ? []
            // Ảnh tin chào VỪA gửi ở lượt này chưa vào sổ (lượt ghi lúc xong) — loại thẳng, kẻo khách nhận hai lần.
            : focus?.approved && deps.focus ? focusOffered(focus, [...await deps.focus.sentImageIds(pageId, conversationId), ...(greeted?.imageIds || [])], S.images.feedback, doubt)
                // Page chat theo kịch bản: ảnh sản phẩm chỉ lấy từ kịch bản (gửi ở cuối lượt theo câu AI dùng) — không đưa ảnh hồ sơ kho / ảnh
                // máy nhặt từ tin cũ, kẻo khách hỏi tháng 7 nhận ảnh món khác. Ảnh phản hồi của khách vẫn theo luật page.
                : offerImages((await deps.store.pageImages(pageId)).filter((im) => !scriptPage || im.kind === "feedback"), merged, S.images.feedback, doubt, wantsImages);
        let gen: GeneratedAnswer | null = null;
        let genPrompt: { system: string; user: string } | null = null;
        // Hạn giữ đơn (luật chat của chủ shop): máy tính sẵn ngày cuối theo nước, AI chỉ nhắc khi khách hẹn quá ngày đó (takeover.ts → holdDeadline).
        const hold = syAnh && !opening ? holdDeadline(now, customerTimeZone(), S.order_hold_months[page.market || ""] ?? S.order_hold_months["*"] ?? 0) : null;
        // Địa chỉ khách gõ thiếu phần / sai chính tả ("Camila 1 house 170", 25/12/2026): AI xin tra tên khu trên bản đồ, router tra rồi AI
        // đọc lại địa chỉ đầy đủ và HỎI khách xác nhận. Chỉ nước khai `lookup_country`; page bật AI tự lên đơn có bước đọc lại riêng.
        // Chữ khách gõ + chữ máy đọc từ ảnh khách gửi (ảnh địa chỉ / hoá đơn cửa hàng) của CẢ hội thoại — số nhà, mã cửa hàng khách đưa qua ảnh
        // được viết lại trong dòng địa chỉ / tin đọc lại đơn (khách tự soát lại ở đó, máy đọc nhầm thì khách sửa).
        const customerWords = [...turn.priorMessages, ...turn.turnMessages].filter((m) => m.kind === "customer").map((m) => [m.text, m.imageText].filter(Boolean).join("\n")).join("\n");
        const addrRule = orderRule ? undefined : S.order_countries[languageMarket] || S.order_countries[page.market || ""];
        // Khách chọn NHẬN Ở CỬA HÀNG (Đài: 7-11 / FamilyMart, gõ hoặc gửi ảnh hoá đơn — 31/12/2026): không tra / soát địa chỉ nhà, không đòi số nhà.
        const pickup = !!addrRule?.lookup_country && !!ruleRegex(addrRule.pickup_pattern)?.test(customerWords);
        if (pickup) step("address_lookup", true, "khách nhận ở cửa hàng — không soát địa chỉ nhà");
        // Tra bản đồ (đang bật) hoặc danh sách hành chính trong kho (address_lookup.offline_countries — Đài Loan).
        const addrCountry = addrRule?.lookup_country && !pickup && deps.addressLookup && lookupAvailable(S.address_lookup, addrRule.lookup_country) ? addrRule.lookup_country : null;
        const addrParts = addrCountry && addrRule ? addressPartsText(addrRule) : "";
        const addrNotes = addrCountry ? addrRule?.address_notes : undefined;
        // Khách đã gõ số nhà / villa chưa (máy soát, cả hội thoại) — chưa thì AI phải báo khách địa chỉ còn thiếu phần đó (Tuân 25/12/2026).
        const houseGiven = hasHouseNumber(customerWords, addrRule?.house_number_pattern);
        let lookupBlock = "";
        let addrChoices = 0;
        const regenerate = async (note: string): Promise<GeneratedAnswer | null> => {
            if (!genPrompt || !note) return null;
            try {
                return await callJson(deps, usage, "generate", `${genPrompt.system}\n${note}`, genPrompt.user, S.max_tokens, S.temperature, parseGenerated);
            } catch (e) { step("generate", false, errText(e)); return null; }
        };
        try {
            const prompt = (address: AddressContext | null) => buildGeneratorPrompt({
                address,
                pageName: page.name, persona: S.persona, language: classification!.language, maxChars,
                knowledge, history, turn: turnTextLines, questions: answerable.map((x) => x.q),
                // Lời chào chỉ ở lần ĐẦU AI trả lời trong hội thoại (chưa có lượt AI nào — theo sổ hoặc theo tin trong hội thoại).
                voice: S.voice, greet: !greeted && !state?.lastAiReplyAt && !turn.priorMessages.some((m) => m.kind === "ai_self"),
                images: offeredImages, maxImages, feedbackImages: S.images.feedback,
                selling: S.selling_style && syAnh, objectionRound, opening,
                multiProduct: scriptPick.length > 1 ? scriptPick.map((s) => s.name) : undefined,
                objectionMax, ownerLane: !!syAnh, holdDeadline: hold?.label,
                alreadySent: greeted?.text || undefined,
                localNow: localTimeLabel(now, customerTimeZone()) || undefined, sticker: stickerOnly, media, thanks, singleProduct: !!focus?.approved,
                detailIcons: S.order_detail_icons,
                readback: rbOn ? (rbWaiting ? "pending" : "offer") : null,
            });
            const p = prompt(addrCountry ? { parts: addrParts, houseGiven, notes: addrNotes } : null);
            genPrompt = p;
            gen = await callJson(deps, usage, "generate", p.system, p.user, S.max_tokens, S.temperature, parseGenerated);
            // AI xin tra địa danh → hỏi bản đồ MỘT lượt rồi viết lại câu trả lời theo kết quả (không thấy / lỗi → AI hỏi phần còn thiếu).
            if (gen?.addressLookup?.length && addrCountry && deps.addressLookup) {
                const results = await deps.addressLookup.search(addrCountry, gen.addressLookup, customerWords).catch((): LookupResult[] => []);
                addrChoices = distinctPlaces(results).length;
                step("address_lookup", results.some((r) => r.hits.length > 0), `${lookupSummary(results)}${addrChoices > 1 ? ` — ${addrChoices} nơi khác nhau, hỏi khách chọn` : ""}`);
                lookupBlock = renderLookup(results);
                const p2 = prompt({ parts: addrParts, lookup: lookupBlock, houseGiven, notes: addrNotes });
                genPrompt = p2;
                gen = await callJson(deps, usage, "generate", p2.system, p2.user, S.max_tokens, S.temperature, parseGenerated);
            }
        } catch (e) {
            if (e instanceof AiError && e.code === "budget") return escalate("budget_exceeded", { questions: real });
            step("generate", false, errText(e));
            if (!lastAttempt && (!(e instanceof AiError) || e.retryable)) return { kind: "retry", reason: "ai_error", error: errText(e), trace };
            return giveUp("ai_error", { questions: real });
        }
        if (!gen) { step("generate", false, "JSON không hợp lệ (2 lần)"); return giveUp("generation_invalid", { questions: real }); }
        step("generate", true, `${gen.answer.length} ký tự · tự chấm ${gen.confidence}`);

        if (introOnly || pickOnly) gen = { ...gen, unanswered: [] };            // "hi" không có câu hỏi nào để ghi "chưa trả lời được"
        // Lượt cảm ơn không có câu hỏi nào để "chưa trả lời được" (không ghi Learning, không báo Sale).
        const unansweredAll = thanks ? [] : [...unanswerable.map((q) => q.text), ...gen.unanswered];
        // Đọc lại đơn: AI ghi "order_readback" → code soát (giá theo hồ sơ, SĐT code lấy) rồi dựng tin đọc lại. Khách hẹn mua sau thì không.
        const customerTexts = [...turn.priorMessages, ...turn.turnMessages].filter((m) => m.kind === "customer" && m.text).map((m) => m.text);
        const readbackOf = (g: GeneratedAnswer) => !rbOn || !g.orderReadback || g.callbackDate || g.laterOrder ? null
            : checkReadback(g.orderReadback, {
                knowledge: focus?.knowledge || "",
                conversation: `${[...turn.priorMessages, ...turn.turnMessages].filter((m) => m.kind !== "system").map((m) => [m.text, m.imageText].filter(Boolean).join("\n")).join("\n")}\n${lookupBlock}`,
                phone: customerPhone(S, languageMarket || page.market, turn).phone || [...customerTexts].reverse().flatMap((t) => extractPhones(t).reverse())[0] || null,
            });
        let rb = readbackOf(gen);
        // Tin chào đã trả lời hết câu khách hỏi (vd "price?") → AI trả "" — không gửi thêm.
        if (!gen.answer && greeted && !unansweredAll.length && !rb?.ok) return finish("skipped", "greeting_only");
        // Chatbot Sỹ Anh — luật chat của chủ shop bảo ca này phải có NGƯỜI xử lý: AI ghi "sale_note" (generator.ts). Không kèm câu nào → chuyển Sale luôn.
        const noteFirst = syAnh && !introOnly ? gen.saleNote || "" : "";
        if (noteFirst) step("sale_note", true, noteFirst);
        if (!gen.answer && noteFirst) return escalate("sale_requested", { questions: real, note: noteFirst });
        if (!gen.answer && !rb?.ok) return thanks ? quiet("AI không viết câu nào") : giveUp("no_knowledge", { questions: real });
        const ownScript = !!syAnh && hasOwnScript(classification.language);
        const checkOpts = {
            // Lời chào / câu kết của page cũng là căn cứ (hotline, link trong câu kết).
            // Luật chat chủ shop viết (Chatbot Sỹ Anh) cũng là căn cứ (hotline, thời gian giao, bảo hành ghi trong luật).
            // Kết quả tra bản đồ cũng là căn cứ (tên khu có số: "Arabian Ranches 2", "Wadi Al Safa 7").
            retrievedIds: focus?.approved ? [FOCUS_SOURCE_ID] : merged.map((it) => it.entry.id), sourceText: `${knowledge}\n${S.voice.greeting}\n${S.voice.closing}\n${syAnh ? S.house_rules : ""}${hold ? `\n${hold.label}` : ""}${lookupBlock ? `\n${lookupBlock}` : ""}`,
            // Chữ trong ảnh khách gửi tính như chữ khách gõ: số NHỎ / số nhà / mã cửa hàng được lặp lại, giá / link / SĐT vẫn phải có trong kiến thức.
            customerText: [text, imageText, lateImageText].filter(Boolean).join("\n"),
            addressSource: customerWords, addressChoices: addrChoices, lookupText: lookupBlock,
            revealPhrases: S.reveal_phrases, claimPhrases: syAnh ? S.claim_phrases : undefined,
            // Ngôn ngữ có chữ viết riêng khách xin (Hindi, Urdu, Bengali…): bộ đoán chung không biết các chữ này → soát bằng chữ viết (runCheck).
            expectedLanguage: ownScript ? "unknown" : classification.language, maxChars,
            // Chat theo sản phẩm: câu xã giao ("take your time", "you're welcome") không trích hồ sơ — không loại vì thiếu nguồn, miễn
            // không có số / link / SĐT (21/12/2026: khách gõ "hm" bị loại câu, chuyển Sale, AI im 60 phút).
            // Page nhiều sản phẩm chưa rõ món: câu hỏi lại "bạn quan tâm món nào" không có nguồn để trích — vẫn gửi nếu không có số / link.
            allowSmallTalk: !!focus?.approved || scriptPick.length > 1,
            vietnameseAllowed: vietnameseOk(),
        };
        const runCheck = (g: GeneratedAnswer) => {
            // AI chỉ ghi order_readback, không viết câu nào → chỉ gửi tin đọc lại (code dựng, đã soát riêng).
            if (!g.answer && readbackOf(g)?.ok) return { ok: true, problems: [] as string[] };
            const c = checkAnswer(g, checkOpts);
            return ownScript && g.answer && !writtenInScript(g.answer, classification!.language) && !c.problems.includes("language_mismatch")
                ? { ok: false, problems: [...c.problems, "language_mismatch"] } : c;
        };
        let check = runCheck(gen);
        // Câu bị loại vì LỜI LẼ (số không có trong hồ sơ, quá dài, sai ngôn ngữ, lộ AI…) → viết lại MỘT lần, nói rõ lỗi; vẫn hỏng mới chuyển
        // Sale (21/12/2026: khách viết "100% totoo yan", AI lặp "100%" → loại → chuyển Sale, AI im 60 phút; Tuân: "tại sao cần sale trả lời").
        const note = check.ok ? "" : rewriteNote(check.problems, classification.language, maxChars);
        if (note) {
            step("check_answer", false, `${check.problems.join(", ")} → viết lại`);
            const again = await regenerate(note);
            if (again) {
                gen = again; check = runCheck(gen);
                // Bản viết lại làm rơi / hỏng tin đọc lại mà bản đầu đúng → giữ bản đầu (lời nhắc viết lại chỉ nói về câu chữ).
                const r2 = readbackOf(gen);
                if (r2?.ok || !rb?.ok) rb = r2 ?? rb;
            }
        }
        if (rb && "problems" in rb) step("order_readback", false, `bỏ tin đọc lại đơn: ${rb.problems.join(", ")}`);
        // Sai NGÔN NGỮ không phải lý do chuyển Sale (30/11/2026, user: "vẫn trao đổi bình thường"): viết lại rồi vẫn lệch thì vẫn gửi câu đó
        // (chỉ ghi lại), các lỗi khác (số bịa, link lạ, lộ AI…) vẫn chặn như cũ.
        if (check.problems.includes("language_mismatch")) {
            step("language", false, `câu trả lời chưa đúng ngôn ngữ ${classification.language} — vẫn gửi`);
            check = { ok: check.problems.length === 1, problems: check.problems.filter((x) => x !== "language_mismatch") };
        }
        // Câu AI viết kèm tin đọc lại vẫn hỏng sau khi viết lại → bỏ câu đó, chỉ gửi tin đọc lại (code dựng, đã soát riêng).
        if (!check.ok && rb?.ok) {
            step("check_answer", false, `${check.problems.join(", ")} — bỏ câu AI, chỉ gửi tin đọc lại`);
            gen = { ...gen, answer: "", parts: [] };
            check = { ok: true, problems: [] };
        }
        step("check_answer", check.ok, check.problems.join(", ") || "đạt");
        if (check.ok && gen.addressGuess) step("address_guess", true, `đọc lại địa chỉ để khách xác nhận: ${truncate(gen.addressGuess, 200)}`);
        if (check.ok && addrCountry && gen.addressMissing?.length) step("address_missing", true, `báo khách địa chỉ còn thiếu: ${truncate(gen.addressMissing.join(", "), 200)}`);
        const saleNote = syAnh && !introOnly ? gen.saleNote || noteFirst : "";
        // Câu kèm theo bị loại nhưng luật chat đã bảo chuyển người → Sale nhận ghi chú + bản nháp (khách chưa nhận câu nào).
        if (!check.ok && saleNote) return escalate("sale_requested", { questions: real, draft: gen.answer, note: saleNote });
        if (!check.ok) return thanks ? quiet(`câu bị loại: ${check.problems[0]}`) : giveUp(`answer_rejected:${check.problems[0]}`, { questions: real, draft: gen.answer });

        const conf = evaluateConfidence({
            classification, generated: gen, retrievalScores: answerable.map((x) => x.best), checkProblems: check.problems,
            answeredQuestions: Math.max(0, answerable.length - gen.unanswered.length), totalQuestions: real.length,
        });
        step("confidence", conf.score >= S.confidence_threshold || !!rb?.ok, `${conf.score} (ngưỡng ${S.confidence_threshold})${rb?.ok && conf.score < S.confidence_threshold ? " — vẫn gửi tin đọc lại đơn (code soát, khách tự kiểm)" : ""}`);
        if (conf.score < S.confidence_threshold && !rb?.ok) {
            if (thanks) return quiet(`độ tin ${conf.score}`);
            return giveUp("low_confidence", { questions: real, draft: gen.answer, confidence: conf.score });
        }
        if (unansweredAll.length && !S.allow_partial_answers) {
            return escalate("no_knowledge_partial", { questions: unansweredAll.map((t) => ({ text: t, intent: "unknown" })), draft: gen.answer });
        }

        // Ảnh AI chọn: chỉ ảnh đã đưa cho nó; ảnh sản phẩm phải thuộc mục kiến thức câu trả lời dùng; tối đa theo luật page.
        let chosenImages = focus?.approved ? pickFocusImages(gen, offeredImages, S.images.max_per_turn, wantsImages)
            : pickImages(gen, offeredImages, maxImages, wantsImages);
        // Khách hỏi giá → kèm ảnh báo giá của món (focus-step.ts → addPriceImages).
        if (focus?.approved && S.images.enabled && (classification.primaryIntent === "price" || real.some((q) => q.intent === "price"))) {
            const before = new Set(chosenImages.map((im) => im.id));
            chosenImages = addPriceImages(chosenImages, offeredImages, focus.images, S.images.max_per_turn);
            const added = chosenImages.filter((im) => !before.has(im.id));
            if (added.length) step("price_images", true, `khách hỏi giá → kèm ${added.map((im) => `#${im.id}`).join(", ")}`);
        }
        // Khách hỏi có phải vàng / vàng thật không → kèm ảnh Giấy chứng nhận của món, gửi lại cả khi tin chào đã gửi (focus-step.ts →
        // addCertificateImages). Ảnh vừa đi trong tin chào của chính lượt này thì không gửi lần hai.
        if (focus?.approved && S.images.enabled && keywordHit(text, S.certificate_keywords) !== null) {
            const before = new Set(chosenImages.map((im) => im.id));
            chosenImages = addCertificateImages(chosenImages, focus.images, S.images.max_per_turn, greeted?.imageIds || []);
            const added = chosenImages.filter((im) => !before.has(im.id));
            if (added.length) step("certificate_images", true, `khách hỏi vàng → kèm giấy chứng nhận ${added.map((im) => `#${im.id}`).join(", ")}`);
        }
        if (gen.imageIds.length || chosenImages.length) step("images", true, `chọn ${chosenImages.map((im) => `#${im.id}`).join(", ") || "—"}${gen.imageIds.length > chosenImages.length ? ` (bỏ ${gen.imageIds.length - chosenImages.length} ảnh ngoài danh sách / quá số)` : ""}`);
        const imageIds = chosenImages.map((im) => im.id);

        // Tin đọc lại đơn (code dựng, nhãn theo ngôn ngữ khách) gửi SAU câu AI. Khách đồng ý tin đọc lại → AI cảm ơn, báo Sale lên đơn.
        const rbText = rb?.ok ? readbackMessage(rb.value, readbackLabels(S.order_readback, classification.language), S.voice.emoji) : "";
        if (rb?.ok) step("order_readback", true, `đọc lại đơn: ${rb.value.items.map((it) => `${it.sets} set${it.what ? ` (${it.what})` : ""}`).join(" + ")} · ${rb.value.total}`);
        // Lượt chỉ có ảnh không phải lời "đồng ý" tin đọc lại (AI đọc thấy chữ "OK" trong ảnh chụp màn hình…) — khách phải gõ / like.
        const confirmed = !!rbWaiting && !rbText && ((!!gen.orderConfirmed && !(!text && imageText)) || plainYes);
        if (confirmed) step("order_readback", true, "khách đồng ý tin đọc lại — cảm ơn, báo Sale lên đơn");
        const rbReason = rbText ? "answered_order_readback" : confirmed ? "answered_order_confirmed" : "";
        // AI định đọc lại đơn mà tin đọc lại bị bỏ (giá lệch hồ sơ, chưa thấy SĐT…) → Sale xem giúp như khách vừa gửi thông tin.
        const rbDropped = !!rb && !rb.ok;
        // Ý định lưu cho lượt sau: tin đọc lại đang chờ khách trả lời giữ "order_readback" (khách hỏi thêm rồi mới "ok" vẫn là chốt).
        const savedIntent = rbText ? "order_readback" : confirmed ? "order_confirmed"
            : rbWaiting && classification.primaryIntent !== "decline" ? "order_readback" : classification.primaryIntent;

        // ── 12. Đọc lại NGAY TRƯỚC KHI GỬI: khách nhắn thêm / page vừa trả lời / sale vừa nhận / AI bị tắt ──
        const checked = await preSend(gen.answer || rbText, conf.score, real);
        if ("stop" in checked) return checked.stop;
        const { S2, page2, snap2, turn2 } = checked;

        const partial = unansweredAll.length > 0;
        // Mỗi câu hỏi một tin (21/12/2026 — Tuân: "khách hỏi 3 câu 1 lần thì mình cũng nên tách thành 3 tin nhắn để rep khách").
        const aiParts = gen.answer ? (gen.parts?.length ? gen.parts : [gen.answer]) : [];
        const parts = rbText ? [...aiParts, rbText] : aiParts;
        const logged = parts.join(MESSAGE_BREAK);
        const usedIds = gen.usedSourceIds.filter((id) => merged.find((it) => it.entry.id === id)?.entry.kind === "product");
        const usedProducts = usedIds.length || !opening ? usedIds : [main!.id];
        // Chưa rõ món mà câu trả lời chỉ dẫn câu của MỘT kịch bản (khách vừa chọn món) → nhớ món đó cho các lượt sau.
        const pickedNow = scriptPick.length && !pickOnly ? usedScript(gen.usedSourceIds.map((id) => merged.find((it) => it.entry.id === id)?.entry).filter((e): e is KbEntry => !!e)) : null;
        if (pickedNow) {
            step("script", true, `khách chọn "${scriptPick.find((s) => s.key === pickedNow)?.name}" — nhớ cho hội thoại`);
            await deps.store.setConversationScript?.(pageId, conversationId, pickedNow).catch(() => undefined);
        }
        // Khách hẹn mua sau và đã đưa đủ thông tin → ngày shop liên hệ lại (Tuân 21/12/2026): báo Sale + đánh dấu chưa đọc.
        const callback = validCallbackDate(gen.callbackDate, now, customerTimeZone());
        const callbackText = callback ? `khách hẹn mua sau — liên hệ lại ngày ${callback.split("-").reverse().join("/")}` : "";
        if (gen.callbackDate) step("callback", !!callback, callbackText || `ngày hẹn AI trả không hợp lệ: ${gen.callbackDate}`);
        // Khách hẹn mua sau → tab Khách hẹn (Tuân 21/12/2026; chưa có SĐT cũng ghi) — SĐT code lấy, ghi khi gửi thật.
        const later = gen.laterOrder || (callback ? {} : undefined);
        const resv = later ? reservationFor({ S, page, market: languageMarket || page.market, conversationId, snap, turn, turnId, later, callback, now,
            timeZone: customerTimeZone(), product: focus?.name || null, loggedBefore: !!state?.reservationLoggedAt }) : null;

        // ── 13. Gửi (chỉ live + hội thoại được phép) ──
        if (!canSendLive(S2, conversationId)) {
            if (partial) await recordLearning(deps, base, page, unansweredAll.map((t) => ({ text: t, intent: "unknown" })), classification, "answered_partial");
            if (resv) step("reservation", true, "chỉ soạn thử — gửi thật mới ghi Khách hẹn");
            await saveState(deps, pageId, conversationId, state, { language: classification.language, products: usedProducts, intent: savedIntent, replied: false });
            return finish("shadow", S2.mode === "live" ? "not_in_live_test_list" : "shadow_mode", { answer: logged, confidence: conf.score, imageIds });
        }
        if (!page2.canSend) return escalate("no_page_token", { questions: real, draft: gen.answer });
        // Ngay sau tin chào của chính lượt này: không giãn nhịp (như các tin chào gửi liền nhau) — trả job về chờ là mất lượt.
        const paced = greeted ? null : await pace(S2);
        if (paced) return paced;
        // Khoá outbox: tin đầu "<lượt>" (sau tin chào: "<lượt>#a"), tin sau "<khoá>#m<n>", ảnh "<lượt>#img" (sau tin chào "<lượt>#a#img").
        const key = greeted ? `${turnId}#a` : turnId;
        const delivered = await send(parts[0], real, parts[0], key);
        if ("stop" in delivered) return delivered.stop;
        const sent = delivered.sent;
        // Ảnh: MỘT tin riêng (API cấm gửi chung chữ + ảnh), ngay sau tin AI chọn (`photoAfter`, mặc định tin cuối). Ảnh / tin sau lỗi không
        // làm hỏng lượt (khách đã có tin đầu); tin sau lỗi thì ảnh vẫn gửi.
        const photoAfter = Math.min(Math.max(1, gen.photoAfter || aiParts.length || parts.length), parts.length);
        let sentImageIds: number[] = [];
        let imagesTried = false;
        const sendImages = async () => {
            if (imagesTried || !chosenImages.length) return;
            imagesTried = true;
            sentImageIds = await sendTurnImages(deps, pageId, conversationId, turnId, imageIds, trace, `${greeted ? `${turnId}#a` : turnId}#img`);
        };
        if (photoAfter === 1) await sendImages();
        let sentParts = 1;
        for (let i = 1; i < parts.length; i++) {
            if (!(await sendExtra({ deps, pageId, conversationId }, `${key}#m${i}`, parts[i], trace, `tin ${i + 1}/${parts.length}`))) break;
            sentParts = i + 1;
            if (photoAfter === i + 1) await sendImages();
        }
        await sendImages();
        // Ảnh của câu kịch bản Pancake mà AI vừa dùng (bảng giá, feedback…): mỗi câu một lần / hội thoại, tối đa 2 câu một lượt.
        if (syAnh && S2.images.enabled && !pickOnly) {
            const used = gen.usedSourceIds.map((id) => merged.find((it) => it.entry.id === id)?.entry)
                .filter((e): e is KbEntry => !!e && isScriptEntry(e) && scriptPhotos(e).length > 0).slice(0, 2);
            for (const e of used) await sendScriptPhotos(deps, pageId, conversationId, e, trace, 10);
        }

        const tag: { ok: boolean; error?: string; skipped?: boolean } = !S2.tags_enabled ? { ok: true, skipped: true, error: "không gắn tag (tags_enabled tắt)" }
            : await deps.chat.addTag(pageId, conversationId, S2.tag_answered).catch((e) => ({ ok: false, error: errText(e) }));
        step("tag", tag.ok, tag.skipped ? tag.error : tag.ok ? S2.tag_answered : tag.error);
        await saveState(deps, pageId, conversationId, state, { language: classification.language, products: usedProducts, intent: savedIntent, replied: true });
        if (resv) {
            const saved = await deps.store.saveReservation({ ...resv.input, customerName: snap2.conversation?.customerName || resv.input.customerName }, resv.allowCreate)
                .catch((e) => `lỗi: ${errText(e)}`);
            const noPhone = resv.input.phone ? "" : " (chưa có SĐT)";
            step("reservation", !saved.startsWith("lỗi"), saved === "created" ? `ghi Khách hẹn${resv.input.orderDate ? ` — lên đơn ${resv.input.orderDate}` : ""}${noPhone}`
                : saved === "updated" ? `bổ sung Khách hẹn${noPhone}` : saved === "skipped" ? "không ghi Khách hẹn (Sale đã xoá dòng; lượt này khách không gửi SĐT / ngày hẹn mới)" : saved);
        }

        if (partial) {
            // Phần chưa trả lời: học + báo Sale (không tạm dừng AI vì khách đã được trả lời một phần).
            await recordLearning(deps, base, page, unansweredAll.map((t) => ({ text: t, intent: "unknown" })), classification, "answered_partial");
            if (S2.tags_enabled) {
                const helpTag = await deps.chat.addTag(pageId, conversationId, S2.tag_needs_help).catch((e) => ({ ok: false, error: errText(e) }));
                step("tag_needs_help", helpTag.ok, helpTag.ok ? S2.tag_needs_help : helpTag.error);
            }
            await notifySale(deps, S2, page, snap2, turn2, base, "answered_partial", [unansweredAll.join(" · "), callbackText, saleNote].filter(Boolean).join(" · "), trace);
            await markUnreadForSale(deps, S2, base, trace);
        } else if (saleNote && !callback && !orderInfo) {
            // Luật chat của chủ shop: trả lời xong thì chuyển người (khách hỏi quảng cáo lần hai, đòi cam kết ngoài kịch bản…) → Sale nhận kèm ghi chú,
            // AI tạm dừng ở hội thoại như mọi lần chuyển Sale.
            await notifySale(deps, S2, page, snap2, turn2, base, "answered_sale_requested", saleNote, trace);
            await markUnreadForSale(deps, S2, base, trace);
            if (S2.escalation_pause_minutes > 0) await deps.store.pauseConversation(pageId, conversationId, deps.now() + S2.escalation_pause_minutes * MIN, "escalated");
        } else if (rbReason && sentParts === parts.length) {
            // Đã đọc lại đơn (chờ khách xác nhận) / khách đã đồng ý tin đọc lại → Sale thấy đơn (Hàng chờ + Telegram + chưa đọc), lên đơn.
            await notifySale(deps, S2, page, snap2, turn2, base, rbReason, confirmed ? truncate(rbWaiting!.text, 900) : rbText, trace);
            await markUnreadForSale(deps, S2, base, trace);
        } else if (callback || orderInfo || rbDropped) {
            // Khách gửi thông tin đặt hàng (hoặc hẹn mua sau): AI đã cảm ơn / hẹn bước tiếp → Sale lên đơn / liên hệ đúng ngày hẹn.
            await notifySale(deps, S2, page, snap2, turn2, base, callback ? "answered_order_later" : "answered_order_info",
                callbackText || (rb && "problems" in rb ? `AI định đọc lại đơn nhưng bị bỏ (${rb.problems.join(", ")}) — Sale soát thông tin giúp` : ""), trace);
            await markUnreadForSale(deps, S2, base, trace);
        }
        // Khách gửi ảnh: AI đã hỏi lại, nhưng chỉ người xem được ảnh → hội thoại nổi lên cho Sale.
        if (media && !partial && !callback && !orderInfo && !rbReason) await markUnreadForSale(deps, S2, base, trace);
        // Tin sau gửi lỗi: nhật ký chỉ ghi phần khách ĐÃ nhận, hội thoại nổi lên cho Sale (câu còn lại khách chưa được trả lời).
        if (sentParts < parts.length) {
            step("delivery", false, `khách mới nhận ${sentParts}/${parts.length} tin`);
            if (!partial && !callback && !orderInfo && !media) await markUnreadForSale(deps, S2, base, trace);
        }
        return finish("answered", partial ? "answered_partial" : callback ? "answered_order_later"
            : rbReason && sentParts === parts.length ? rbReason : orderInfo || rbDropped ? "answered_order_info"
            : saleNote ? "answered_sale_requested" : opening ? "opening" : "answered", {
            answer: sentParts < parts.length ? parts.slice(0, sentParts).join(MESSAGE_BREAK) : logged, confidence: conf.score, sentMessageId: sent.messageId || null, imageIds: sentImageIds,
            tagStatus: tag.skipped ? "skipped: page chưa tạo tag" : tag.ok ? "ok" : `failed: ${truncate(tag.error || "", 120)}`,
        });
    };
    const out = await answerTurn();
    // Tin chào đã tới khách mà phần trả lời dừng giữa chừng (chờ / thử lại / trùng): ghi lượt "đã chào" ngay — job chạy lại sẽ thấy tin chào là
    // "đã có người trả lời" rồi bỏ qua, câu khách hỏi mất dấu. Câu chưa trả lời: đánh dấu chưa đọc cho Sale (trừ khi khách nhắn thêm —
    // lượt mới của khách được xét riêng).
    if (greeted && !greeted.shadow && out.kind !== "done") {
        step("after_greeting", false, out.reason);
        if (out.reason !== "customer_sent_more") await markUnreadForSale(deps, S, base, trace);
        return finish("skipped", out.reason);
    }
    return out;
}

/** Dùng ở trang "Chạy thử" và log: mục KB → dòng ngắn. */
export function describeEntry(e: KbEntry): string {
    return `#${e.id} ${e.title} (${e.kind}${e.market ? ` · ${e.market}` : ""})`;
}
