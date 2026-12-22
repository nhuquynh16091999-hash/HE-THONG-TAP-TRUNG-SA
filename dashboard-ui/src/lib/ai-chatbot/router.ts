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
    type AiPort, type ChatPort, type Classification, type ConversationSnapshot, type Decision, type GeneratedAnswer, type KbEntry,
    type NotifierPort, type PageConfig, type PosPort, PostalPort, type Question, type RouterStore, type RunInput, type SendResult, type TraceStep,
} from "./types";
import { canSendLive, type AiSettings } from "./settings";
import { applyPageSettings, forbiddenTopicHit, withinActiveHours } from "./page-settings";
import { analyzeTurn, intentsCoveredByPos, matchPreRules, SENDER_LABEL, turnText, type TurnAnalysis } from "./pos-detect";
import { runOrderStep } from "./order-step";
import { runGreetingReply, runImageReply, runOffTopicReply } from "./image-step";
import { isClosingOnly, objectionKnowledge, settleObjection, shopJustAsked, stripPlaceholders } from "./sales";
import { customerTimeZone, focusProduct, followupTime, INTRO_QUESTION, mainProduct, ownerRulesItem, silentFirstContact } from "./takeover";
import { historyLines, turnLines } from "./context";
import { buildClassifierPrompt, fallbackClassify, parseClassification } from "./classifier";
import { inScope, isPriceStale, rankKnowledge, renderKnowledge } from "./retrieval";
import { buildGeneratorPrompt, checkAnswer, LANGUAGE_NAMES, parseGenerated } from "./generator";
import { evaluateConfidence } from "./confidence";
import { conversationLanguage, detectLanguage, dominantLanguage, keywordHit, redactPii, resolveTurnLanguage, truncate } from "./text";
import {
    callJson, doEscalate, errText, mergeRetrieved, MIN, notifySale, offerImages, pickImages, questionQueries, readSnapshot,
    recordLearning, round3, saleGuards, saveState, sendTurnImages, type Usage,
} from "./router-support";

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
};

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

export async function processTurn(job: RouterJob, deps: RouterDeps): Promise<RouterOutcome> {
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
    const S = applyPageSettings(S0, page.settings);
    step("page", true, `${page.name || pageId}${page.market ? ` · ${page.market}` : ""}${S.mode !== S0.mode ? ` · chế độ riêng: ${S.mode}` : ""}`);

    // ── 1. Đọc hội thoại TƯƠI — nguồn sự thật (payload webhook chỉ là gợi ý) ──
    // Tìm hội thoại trong danh sách cập nhật từ mốc này (tin cũ hơn max_turn_age đằng nào cũng bỏ qua).
    const sinceMs = deps.now() - (S.max_turn_age_minutes + 10) * MIN;
    let snap: ConversationSnapshot;
    try {
        snap = await readSnapshot(deps, pageId, conversationId, false, sinceMs);
    } catch (e) {
        step("read_conversation", false, errText(e));
        return { kind: "retry", reason: "pancake_read_failed", error: errText(e), trace };
    }
    const instantMs = S.takeover.opening ? S.takeover.instant_reply_seconds * 1000 : 0;
    const turn = analyzeTurn(snap.messages, instantMs);
    if (!turn.hasTurn || !turn.turnMessageId) return { kind: "noop", reason: "no_customer_message", trace };
    const turnId = turn.turnMessageId;
    step("read_conversation", true, `${snap.messages.length} tin · lượt khách ${turn.turnMessages.length} tin`);

    // ── 2. Idempotency theo message id: lượt này đã có quyết định cuối → thôi ──
    const existing = await deps.store.getRunForTurn(pageId, conversationId, turnId);
    if (existing) return { kind: "noop", reason: `already_decided:${existing.decision}`, trace };

    const text = turnText(turn);
    // Chữ khách đưa cho AI (phân loại, đoán ngôn ngữ, câu hỏi) là bản đã che SĐT / email. Nhật ký AI + Telegram báo Sale (nội bộ, chỉ
    // người có quyền xem) giữ chữ THẬT — Sale cần thấy số khách gửi (30/11/2026, user: "sao chỉ hiện [sđt] chứ không hiện số").
    const safeText = redactPii(text);
    const now = deps.now();
    const base = {
        jobId: job.jobId, pageId, conversationId, turnMessageId: turnId, market: page.market,
        customerText: truncate(text, 2000),
    };
    let classification: Classification | null = null;
    let retrievedLog: RunInput["retrieved"] = [];

    const finish = async (decision: Decision, reason: string, extra: Partial<RunInput> = {}, displayAnswer?: string): Promise<RouterOutcome> => {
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
                if (!S.takeover.followup || !at) return;
                const nextAt = followupTime(S.takeover, { anchorAt: at, step: 0, timeZone: customerTimeZone(S, page!.market), after: deps.now() });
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
    if (turn.handledBy) {
        step("already_handled", true, SENDER_LABEL[turn.handledBy]);
        if (turn.handledBy === "other_bot") await deps.store.markOtherBot(pageId);
        return finish("skipped", `already_handled:${turn.handledBy}`);
    }
    if (now - (turn.lastCustomerAt || 0) > S.max_turn_age_minutes * MIN) return finish("skipped", "too_old");
    // Giờ AI làm việc của page (giờ VN) — ngoài giờ AI im, Sale trực.
    if (!withinActiveHours(S.active_hours, now)) {
        step("active_hours", true, `ngoài giờ ${S.active_hours.start}–${S.active_hours.end}`);
        return finish("skipped", "outside_hours");
    }

    // ── 4. Chờ khách gõ xong (debounce) + chờ luật tự động của POS chạy (ân hạn) ──
    const waitMs = Math.max(S.debounce_seconds, S.pos_grace_seconds) * 1000;
    if (now - (turn.lastCustomerAt || 0) < waitMs) {
        return { kind: "requeue", runAfter: (turn.lastCustomerAt || now) + waitMs, reason: "waiting_pos_grace", trace };
    }

    // Ngữ cảnh dùng chung cho chuyển Sale
    // Ngôn ngữ của câu chờ gửi khách: ngôn ngữ đã phân loại (nếu tới bước đó) → đoán từ câu khách → ngôn ngữ chính của page.
    const turnLanguage = () => {
        const det = detectLanguage(safeText);
        return classification?.language || (det !== "unknown" ? det : "") || S.voice.language.split("-")[0];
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
        const S2 = applyPageSettings(S2raw, page2.settings);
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
        if (turn2.handledBy) {
            step("recheck", true, `${SENDER_LABEL[turn2.handledBy]} vừa trả lời`);
            return { stop: await finish("skipped", `handled_during_processing:${turn2.handledBy}`, kept) };
        }
        const guard2 = await saleGuards(deps, S2, pageId, conversationId, snap2, turn2, deps.now());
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
    const send = async (answer: string, qs: Question[], logAnswer = answer): Promise<{ stop: RouterOutcome } | { sent: SendResult }> => {
        if (!(await deps.store.reserveOutbox(pageId, conversationId, turnId, answer))) return { stop: { kind: "noop", reason: "duplicate_send_prevented", trace } };
        const sent = await deps.chat.sendText(pageId, conversationId, answer);
        if (!sent.ok) {
            await deps.store.finishOutbox(pageId, conversationId, turnId, sent.ambiguous ? "unknown" : "failed", null, sent.error || null);
            step("send", false, sent.error || "lỗi");
            return { stop: await escalate(sent.ambiguous ? "send_unknown" : `send_failed:${truncate(sent.error || "", 80)}`, { questions: qs, draft: logAnswer }) };
        }
        await deps.store.finishOutbox(pageId, conversationId, turnId, "sent", sent.messageId || null, null);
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
    const ob = await deps.store.getOutbox(pageId, conversationId, turnId);
    if (ob) {
        if (ob.status === "sent") return finish("answered", "answered_recovered", { answer: ob.text });
        if (ob.status === "sending" && now - ob.updatedAt < OUTBOX_STUCK_MS) return { kind: "noop", reason: "send_in_progress", trace };
        return escalate("send_unknown");
    }

    // ── 5. Sale / tạm dừng ──
    const guard = await saleGuards(deps, S, pageId, conversationId, snap, turn, now);
    if (guard) { step("sale_guard", true, guard); return finish("skipped", guard); }

    // ── 6. Sổ luật POS (tin đầu tiên / từ khoá / regex) — xét TRƯỚC tin không chữ: ảnh ở tin đầu vẫn là việc của POS ──
    const rules = await deps.store.listPosRules(pageId);
    const pre = matchPreRules(rules, text, turn.isFirstTurn);
    if (pre) { step("pos_rule", true, pre.label); return finish("skipped", `pos_rule:${pre.rule.id}`); }
    step("pos_rule", true, "không luật nào khớp");
    // AI làm thay Botcake: lần đầu khách nhắn (chưa ai phía shop nói gì) và page đã chọn sản phẩm có hồ sơ ĐÃ DUYỆT → chào hàng.
    const state = await deps.store.getConversationState(pageId, conversationId);
    const candidatesAll = await deps.store.knowledgeCandidates({ pageId, market: page.market });
    const candidates = candidatesAll.filter((e) => inScope(e, pageId, page.market, now));
    const main = mainProduct(candidates, S.takeover.product_key);
    const nobodySpoke = !turn.priorMessages.some((m) => m.kind !== "customer" && m.kind !== "system");
    const opening = S.takeover.opening && !!main && nobodySpoke && !state?.lastAiReplyAt;
    // Ghi vào dấu vết: lượt NGHE THỬ có lý do "shadow_mode" nên Tổng quan đếm "khách mới đã chào" theo bước này (admin-takeover.ts).
    if (opening) step("opening", true, "khách mới — soạn tin chào hàng");
    if (S.takeover.product_key && !main) step("main_product", false, "sản phẩm của page chưa duyệt hồ sơ (hoặc chưa đồng bộ POS)");
    if (!text && !opening) return escalate("non_text");
    // Chủ đề page không cho AI trả lời (giá sỉ, đối thủ, cam kết chữa bệnh…) → chuyển Sale, không tốn lượt AI.
    const forbidden = forbiddenTopicHit(text, S.forbidden_topics);
    if (forbidden) { step("forbidden_topic", true, forbidden); return escalate(`forbidden_topic:${forbidden}`); }

    // Lời kết ("ok po", "cảm ơn shop", 👍) khi shop không hỏi gì và không có đơn dở → im, khỏi nhắn thừa, không tốn AI.
    if (isClosingOnly(text, S.closing_phrases) && turn.priorMessages.some((m) => m.kind !== "customer" && m.kind !== "system")
        && !shopJustAsked(turn.priorMessages)
        && !(S.orders.enabled && await deps.store.getOrderDraft(pageId, conversationId, S.orders.draft_hours * 3600_000))) {
        step("closing_only", true);
        return finish("skipped", "closing_only");
    }

    // ── 7. Trần chi phí + số lượt trả lời ──
    const [costDay, costMonth] = await Promise.all([deps.store.costSince(vnDayStart(now)), deps.store.costSince(vnMonthStart(now))]);
    if (costDay >= S.daily_cost_limit_usd || costMonth >= S.monthly_cost_limit_usd) {
        step("budget", false, `ngày $${costDay.toFixed(4)} / tháng $${costMonth.toFixed(4)}`);
        return escalate("budget_exceeded");
    }
    const recentReplies = await deps.store.countAiRepliesSince(pageId, conversationId, now - 60 * MIN);
    // Đang lên đơn dở thì KHÔNG cắt vì trần số câu / giờ (khách vừa "ok" mà bị chuyển Sale, không có đơn) — đơn có trần riêng `orders.max_turns`.
    const midOrder = S.orders.enabled && recentReplies >= S.max_replies_per_conversation_hour
        && !!(await deps.store.getOrderDraft(pageId, conversationId, S.orders.draft_hours * 3600_000));
    if (recentReplies >= S.max_replies_per_conversation_hour && !midOrder) return escalate("reply_limit");

    // ── 8. Phân loại (model nhẹ; lỗi → bộ dự phòng không cần AI) ──
    // Ngôn ngữ quen của page = ngôn ngữ chủ đạo của kiến thức RIÊNG page (trả lời nhanh Pancake, mục tự học) — để câu rất ngắn
    // như "cod ba?" không bị AI phân loại đoán thành tiếng Việt (28/11/2026).
    // Page đặt ngôn ngữ chính (Cài đặt theo page → giọng) thì dùng luôn.
    const shopLanguage = (S.voice.language ? S.voice.language.split("-")[0].toLowerCase() : "")
        || dominantLanguage(candidates.filter((e) => e.scope === "page" && e.pageId === pageId).map((e) => `${e.title}\n${e.content}`));
    const recentProductTitles = (state?.lastProducts || [])
        .map((id) => candidates.find((e) => e.id === id)?.title).filter((x): x is string => !!x);
    const history = historyLines(turn.priorMessages, S.context_messages, S.context_chars);
    const turnTextLines = turnLines(turn.turnMessages);
    let classifierDown = false;
    if (!text) classification = silentFirstContact(shopLanguage || "en");       // tin đầu chỉ có sticker / ảnh → chào hàng, không cần phân loại
    else try {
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
    if (!classification) classification = fallbackClassify(safeText);
    const convLanguage = conversationLanguage(turn.priorMessages.filter((m) => m.kind === "customer").map((m) => m.text), state?.language);
    const language = resolveTurnLanguage(classification.language, safeText, shopLanguage, S.kanji_language[page.market || ""], convLanguage);
    if (language !== classification.language) {
        step("language", true, `${classification.language || "?"} → ${language} (khách đang dùng: ${convLanguage || "chưa rõ"} · ngôn ngữ quen của page: ${shopLanguage || "chưa rõ"})`);
        classification = { ...classification, language };
    }

    // "Mắc quá", "để suy nghĩ": chỉ tính là do dự khi khách đã nghe giá (sales.ts → settleObjection).
    const settled = settleObjection(classification, turn.priorMessages);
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
    const handoff = questions.find((q) => HANDOFF_INTENTS.has(q.intent) && !(openingOrder && q.intent === "order"));
    if ((classification.needsHuman && !openingOrder) || handoff) return escalate(`intent:${handoff?.intent || "needs_human"}`, { questions });
    // Câu ngoài luồng (giải toán, thời sự…): CHỈ toàn câu ngoài luồng → từ chối khéo (image-step.ts → runOffTopicReply), không chuyển Sale;
    // lẫn với câu hỏi thật → chỉ trả lời câu thật (luật 7 của lời nhắc: không trả lời câu ngoài luồng, không tính là "chưa trả lời được").
    const offTopic = questions.filter((q) => q.intent === "off_topic");
    let real = questions.filter((q) => q.intent !== "greeting" && q.intent !== "off_topic");
    if (!real.length && offTopic.length) {
        const declined = await runOffTopicReply({ deps, S, page, pageId, conversationId, turnId, state, classification, questions: offTopic,
            trace, base, finish, escalate, preSend, pace, send });
        if (declined) return declined;
        return escalate("no_knowledge", { questions: offTopic });
    }
    // Chỉ "hi" / sticker / "I want to order": chào hàng; soạn không xong thì chào bằng câu mẫu, không làm phiền Sale vì một chữ "hi".
    const introOnly = opening && (!real.length || openingOrder);
    if (introOnly) real = [INTRO_QUESTION];
    const giveUp = async (reason: string, o: Parameters<typeof escalate>[1] = {}) => {
        if (!introOnly) return escalate(reason, o);
        step("opening", false, `không soạn được tin chào hàng (${reason}) — chào bằng câu mẫu`);
        return (await runGreetingReply({ deps, S, page, pageId, conversationId, turnId, state, classification: classification!, questions, trace, base,
            finish, escalate, preSend, pace, send })) || escalate(reason, { ...o, questions });
    };
    if (!real.length) {
        // Khách mới nhắn "hi" mà chưa ai từng nhắn → chào; còn lại (cảm ơn, ok…) thì im.
        const greeted = S.greet_first_turn && nobodySpoke ? await runGreetingReply({ deps, S, page, pageId, conversationId, turnId, state, classification,
            questions, trace, base, finish, escalate, preSend, pace, send }) : null;
        return greeted || finish("skipped", "greeting_only");
    }
    if (classification.injectionSuspected && real.every((q) => q.intent === "unknown" || q.intent === "general")) {
        return escalate("suspicious_input", { questions: real });
    }

    let objectionRound = 0;
    if (settled.objection) {
        objectionRound = 1 + await deps.store.countObjectionReplies(pageId, conversationId, now - OBJECTION_WINDOW_MS);
        step("objection", objectionRound <= S.objection_max_rounds, `khách do dự — lượt thuyết phục ${objectionRound}/${S.objection_max_rounds}`);
        if (objectionRound > S.objection_max_rounds) return escalate("objection_limit", { questions: real });
    }

    // ── 10. Truy xuất kiến thức cho từng câu hỏi ──
    const opts = {
        topK: S.top_k, minScore: S.min_retrieval_score, now, priceMaxAgeMs: S.price_max_age_hours * 3600_000,
        boostIds: [...(classification.isFollowUp && !classification.topicChanged ? state?.lastProducts || [] : []), ...(main ? [main.id] : [])],
        synonyms: S.synonyms,
    };
    const mainStale = main ? isPriceStale(main, now, S.price_max_age_hours * 3600_000) : false;
    const found = real.map((q) => {
        const queries = questionQueries(q, classification!, real.length);
        const items = q.intent === "unknown" ? []
            : q.intent === "objection" ? objectionKnowledge(rankKnowledge(candidates, [...queries, ...S.objection_queries], opts), candidates, state?.lastProducts || [], S.top_k)
            : rankKnowledge(candidates, queries, opts);
        return { q, items };
    });
    const perQuestion = found.map(({ q, items }) => {
        // Page bán một món: khách không gọi tên món nào thì kiến thức sản phẩm là món của page, không phải món khác cùng nước. Câu không về
        // sản phẩm mà tìm không ra gì (vd "có cửa hàng ở đâu") thì để nguyên → chuyển Sale như cũ, trừ tin chào hàng.
        const aboutProduct = opening || PRODUCT_QUESTION.has(q.intent) || items.some((it) => it.entry.kind === "product");
        const kept = aboutProduct ? focusProduct(items, main, { mentions: classification!.productMentions, lastProducts: state?.lastProducts || [], stale: mainStale, opening }) : [...items];
        // Chủ shop có viết luật chat → AI được đọc luật để trả lời câu không có trong kiến thức; luật cũng không nói thì model bỏ trống → Sale.
        if (S.house_rules && q.intent !== "unknown") kept.push(ownerRulesItem());
        return { q, items: kept, best: kept[0]?.score ?? 0 };
    });
    const answerable = perQuestion.filter((x) => x.best >= S.min_retrieval_score);
    const unanswerable = perQuestion.filter((x) => x.best < S.min_retrieval_score).map((x) => x.q);
    const merged = mergeRetrieved(answerable.flatMap((x) => x.items).filter((it) => it.entry.id), S.top_k);
    if (answerable.length && S.house_rules) merged.push(ownerRulesItem());                       // không chiếm chỗ của kiến thức trong top-k
    retrievedLog = merged.map((it) => ({ id: it.entry.id, title: it.entry.title, score: round3(it.score), stale: it.stalePrice }));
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
    const knowledge = stripPlaceholders(renderKnowledge(merged, Math.max(1500, S.context_chars), now));
    // Ảnh được đưa cho AI chọn: ảnh sản phẩm gắn mục kiến thức vừa truy xuất + (tuỳ luật) ảnh phản hồi của khách.
    // Khách nghi ngờ / còn do dự ở lượt thuyết phục thứ hai → được đưa ảnh phản hồi thật cho AI chọn.
    const doubt = forbiddenTopicHit(text, S.feedback_doubt_keywords) !== null || objectionRound > 1;
    const offeredImages = S.images.enabled ? offerImages(await deps.store.pageImages(pageId), merged, S.images.feedback, doubt, wantsImages) : [];
    let gen: GeneratedAnswer | null = null;
    let genPrompt: { system: string; user: string } | null = null;
    const regenerateInLanguage = async (): Promise<GeneratedAnswer | null> => {
        if (!genPrompt) return null;
        const lang = LANGUAGE_NAMES[classification!.language] || classification!.language;
        try {
            return await callJson(deps, usage, "generate", `${genPrompt.system}\nIMPORTANT: the customer writes in ${lang} (see <history>) — write the whole answer ONLY in ${lang}, no other language.`,
                genPrompt.user, S.max_tokens, S.temperature, parseGenerated);
        } catch (e) { step("generate", false, errText(e)); return null; }
    };
    try {
        const p = buildGeneratorPrompt({
            pageName: page.name, persona: S.persona, language: classification.language, maxChars,
            knowledge, history, turn: turnTextLines, questions: answerable.map((x) => x.q),
            // Lời chào chỉ ở lần ĐẦU AI trả lời trong hội thoại (chưa có lượt AI nào — theo sổ hoặc theo tin trong hội thoại).
            voice: S.voice, greet: !state?.lastAiReplyAt && !turn.priorMessages.some((m) => m.kind === "ai_self"),
            images: offeredImages, maxImages, feedbackImages: S.images.feedback,
            selling: S.selling_style, objectionRound, opening,
        });
        genPrompt = p;
        gen = await callJson(deps, usage, "generate", p.system, p.user, S.max_tokens, S.temperature, parseGenerated);
    } catch (e) {
        if (e instanceof AiError && e.code === "budget") return escalate("budget_exceeded", { questions: real });
        step("generate", false, errText(e));
        if (!lastAttempt && (!(e instanceof AiError) || e.retryable)) return { kind: "retry", reason: "ai_error", error: errText(e), trace };
        return giveUp("ai_error", { questions: real });
    }
    if (!gen) { step("generate", false, "JSON không hợp lệ (2 lần)"); return giveUp("generation_invalid", { questions: real }); }
    step("generate", true, `${gen.answer.length} ký tự · tự chấm ${gen.confidence}`);

    if (introOnly) gen = { ...gen, unanswered: [] };            // "hi" không có câu hỏi nào để ghi "chưa trả lời được"
    const unansweredAll = [...unanswerable.map((q) => q.text), ...gen.unanswered];
    if (!gen.answer) return giveUp("no_knowledge", { questions: real });
    const checkOpts = {
        // Lời chào / câu kết của page + luật chat chủ shop viết cũng là căn cứ (hotline, thời gian giao, bảo hành ghi trong luật).
        retrievedIds: merged.map((it) => it.entry.id), sourceText: `${knowledge}\n${S.voice.greeting}\n${S.voice.closing}\n${S.house_rules}`, customerText: text,
        revealPhrases: S.reveal_phrases, claimPhrases: S.claim_phrases,
        expectedLanguage: classification.language, maxChars,
    };
    let check = checkAnswer(gen, checkOpts);
    // Sai NGÔN NGỮ không phải lý do chuyển Sale (30/11/2026, user: "vẫn trao đổi bình thường"): viết lại MỘT lần, nhắc rõ ngôn ngữ khách đang
    // dùng; vẫn lệch thì vẫn gửi câu đó (chỉ ghi lại), các lỗi khác (số bịa, link lạ, lộ AI…) vẫn chặn như cũ.
    if (check.problems.includes("language_mismatch")) {
        const again = await regenerateInLanguage();
        if (again) { gen = again; check = checkAnswer(gen, checkOpts); }
        if (check.problems.includes("language_mismatch")) {
            step("language", false, `câu trả lời chưa đúng ngôn ngữ ${classification.language} — vẫn gửi`);
            check = { ok: check.problems.length === 1, problems: check.problems.filter((x) => x !== "language_mismatch") };
        }
    }
    step("check_answer", check.ok, check.problems.join(", ") || "đạt");
    if (!check.ok) return giveUp(`answer_rejected:${check.problems[0]}`, { questions: real, draft: gen.answer });

    const conf = evaluateConfidence({
        classification, generated: gen, retrievalScores: answerable.map((x) => x.best), checkProblems: check.problems,
        answeredQuestions: Math.max(0, answerable.length - gen.unanswered.length), totalQuestions: real.length,
    });
    step("confidence", conf.score >= S.confidence_threshold, `${conf.score} (ngưỡng ${S.confidence_threshold})`);
    if (conf.score < S.confidence_threshold) {
        return giveUp("low_confidence", { questions: real, draft: gen.answer, confidence: conf.score });
    }
    if (unansweredAll.length && !S.allow_partial_answers) {
        return escalate("no_knowledge_partial", { questions: unansweredAll.map((t) => ({ text: t, intent: "unknown" })), draft: gen.answer });
    }

    // Ảnh AI chọn: chỉ ảnh đã đưa cho nó; ảnh sản phẩm phải thuộc mục kiến thức câu trả lời dùng; tối đa theo luật page.
    const chosenImages = pickImages(gen, offeredImages, maxImages, wantsImages);
    if (gen.imageIds.length || chosenImages.length) step("images", true, `chọn ${chosenImages.map((im) => `#${im.id}`).join(", ") || "—"}${gen.imageIds.length > chosenImages.length ? ` (bỏ ${gen.imageIds.length - chosenImages.length} ảnh ngoài danh sách / quá số)` : ""}`);
    const imageIds = chosenImages.map((im) => im.id);

    // ── 12. Đọc lại NGAY TRƯỚC KHI GỬI: khách nhắn thêm / page vừa trả lời / sale vừa nhận / AI bị tắt ──
    const checked = await preSend(gen.answer, conf.score, real);
    if ("stop" in checked) return checked.stop;
    const { S2, page2, snap2, turn2 } = checked;

    const partial = unansweredAll.length > 0;
    const usedIds = gen.usedSourceIds.filter((id) => merged.find((it) => it.entry.id === id)?.entry.kind === "product");
    const usedProducts = usedIds.length || !opening ? usedIds : [main!.id];

    // ── 13. Gửi (chỉ live + hội thoại được phép) ──
    if (!canSendLive(S2, conversationId)) {
        if (partial) await recordLearning(deps, base, page, unansweredAll.map((t) => ({ text: t, intent: "unknown" })), classification, "answered_partial");
        await saveState(deps, pageId, conversationId, state, { language: classification.language, products: usedProducts, intent: classification.primaryIntent, replied: false });
        return finish("shadow", S2.mode === "live" ? "not_in_live_test_list" : "shadow_mode", { answer: gen.answer, confidence: conf.score, imageIds });
    }
    if (!page2.canSend) return escalate("no_page_token", { questions: real, draft: gen.answer });
    const paced = await pace(S2);
    if (paced) return paced;
    const delivered = await send(gen.answer, real);
    if ("stop" in delivered) return delivered.stop;
    const sent = delivered.sent;
    // Ảnh: MỘT tin riêng sau câu chữ (API cấm gửi chung). Giữ chỗ outbox riêng "<lượt>#img" — không gửi trùng; ảnh lỗi không
    // làm hỏng lượt (khách đã có câu trả lời).
    const sentImageIds = chosenImages.length ? await sendTurnImages(deps, pageId, conversationId, turnId, imageIds, trace) : [];

    const tag: { ok: boolean; error?: string; skipped?: boolean } = await deps.chat.addTag(pageId, conversationId, S2.tag_answered)
        .catch((e) => ({ ok: false, error: errText(e) }));
    step("tag", tag.ok, tag.skipped ? tag.error : tag.ok ? S2.tag_answered : tag.error);
    await saveState(deps, pageId, conversationId, state, { language: classification.language, products: usedProducts, intent: classification.primaryIntent, replied: true });

    if (partial) {
        // Phần chưa trả lời: học + báo Sale (không tạm dừng AI vì khách đã được trả lời một phần).
        await recordLearning(deps, base, page, unansweredAll.map((t) => ({ text: t, intent: "unknown" })), classification, "answered_partial");
        const helpTag = await deps.chat.addTag(pageId, conversationId, S2.tag_needs_help).catch((e) => ({ ok: false, error: errText(e) }));
        step("tag_needs_help", helpTag.ok, helpTag.ok ? S2.tag_needs_help : helpTag.error);
        await notifySale(deps, S2, page, snap2, turn2, base, "answered_partial", unansweredAll.join(" · "), trace);
    }
    return finish("answered", partial ? "answered_partial" : opening ? "opening" : "answered", {
        answer: gen.answer, confidence: conf.score, sentMessageId: sent.messageId || null, imageIds: sentImageIds,
        tagStatus: tag.skipped ? "skipped: page chưa tạo tag" : tag.ok ? "ok" : `failed: ${truncate(tag.error || "", 120)}`,
    });
}

/** Dùng ở trang "Chạy thử" và log: mục KB → dòng ngắn. */
export function describeEntry(e: KbEntry): string {
    return `#${e.id} ${e.title} (${e.kind}${e.market ? ` · ${e.market}` : ""})`;
}
