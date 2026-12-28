// ═══════════════════════════════════════════════════════════════════
// Chatbot Sỹ Anh — NHẮC KHÁCH IM (thay chuỗi +1 giờ / +4 giờ / +20 giờ của Botcake). 22/12/2026. THUẦN như router.ts: chỉ nói chuyện
// qua các cổng (kho, Pancake, AI).
//
// Lịch do router đặt sau mỗi câu AI trả lời thật (router.ts → trackFollowup). Tới giờ, worker chạy job của hội thoại: processTurn trước
// (khách vừa nhắn thêm thì trả lời, không nhắc), không còn gì để trả lời mới tới runFollowup. Mỗi lần nhắc đọc TƯƠI hội thoại hai lượt
// (trước khi soạn + ngay trước khi gửi) và chỉ gửi khi: vẫn đúng tin khách đó, chưa ai phía shop (Sale / Botcake / bot khác) nói gì
// thêm, chưa có thẻ đã mua / đơn / SĐT, còn trong cửa sổ 24 giờ, không phải giờ khuya của khách. Soạn hỏng = bỏ lần nhắc đó, không
// chuyển Sale (khách không hỏi gì). Mỗi lần nhắc giữ chỗ outbox riêng "<lượt>#fu<n>" — không gửi trùng.
// ═══════════════════════════════════════════════════════════════════
import type { ConversationSnapshot, ConversationState, GeneratedAnswer, KbEntry, PageConfig, TraceStep } from "./types";
import type { RouterDeps } from "./router";
import { canSendLive, type AiSettings } from "./settings";
import { applyPageSettings, withinActiveHours } from "./page-settings";
import { analyzeTurn, pauseTagHit, type TurnAnalysis } from "./pos-detect";
import { historyLines, turnLines } from "./context";
import { inScope, isPriceStale, renderKnowledge } from "./retrieval";
import { buildGeneratorPrompt, checkAnswer, parseGenerated } from "./generator";
import { stripPlaceholders } from "./sales";
import { customerTimeZone, followupTime, mainProduct, ownerRulesItem, quietMinutesLeft, WINDOW_MS } from "./takeover";
import { callJson, errText, markUnreadForSale, readSnapshot, saleGuards, saveState, type Usage } from "./router-support";
import { detectLanguage, extractPhones, truncate } from "./text";
import { vnDayStart, vnMonthStart } from "./router";

const MIN = 60_000;
const WEEK_MS = 7 * 86_400_000;

export type FollowupOutcome = { kind: "none" | "sent" | "stopped" | "moved" | "skipped"; reason: string; answer?: string; trace: TraceStep[] };

/** Có gì khiến KHÔNG được nhắc không (đọc trên hội thoại vừa lấy). null = nhắc được. */
export async function followupBlock(deps: RouterDeps, S: AiSettings, pageId: string, conversationId: string, turnMessageId: string,
    snap: ConversationSnapshot, turn: TurnAnalysis, now: number): Promise<string | null> {
    if (turn.turnMessageId !== turnMessageId) return "customer_replied";
    const at = turn.lastCustomerAt || 0;
    // Phía shop có ai khác ngoài AI này nói sau tin khách: Sale đã vào, hoặc Botcake / luật Pancake vẫn đang chạy → không chen.
    const other = snap.messages.find((m) => m.at >= at && ["human", "botcake", "pos_auto", "other_bot"].includes(m.kind));
    if (other) return other.kind === "human" ? "sale" : "other_bot";
    if (now > at + WINDOW_MS) return "window_closed";
    const bought = pauseTagHit(snap.conversation?.tags || [], [...S.takeover.stop_tags, S.orders.tag]);
    if (bought) return `bought:${bought}`;
    if (await deps.store.lastSettledOrder(pageId, conversationId, now - 30 * 86_400_000)) return "ordered";
    const guard = await saleGuards(deps, S, pageId, conversationId, snap, turn, now);
    if (guard) return guard;
    // Khách đã để SĐT = khách nóng, Sale gọi. Trừ khi AI đang lên đơn dở (còn thiếu địa chỉ…) thì vẫn nhắc.
    const drafting = S.orders.enabled && !!(await deps.store.getOrderDraft(pageId, conversationId, S.orders.draft_hours * 3600_000));
    if (!drafting && snap.messages.some((m) => m.kind === "customer" && extractPhones(m.text).length > 0)) return "has_phone";
    return null;
}

export type ComposeCtx = {
    deps: RouterDeps; S: AiSettings; page: PageConfig; turn: TurnAnalysis; snap: ConversationSnapshot; state: ConversationState | null;
    usage: Usage; trace: TraceStep[]; now: number;
};

/** Soạn tin nhắc lần `step + 1` (gọi AI) + soát căn cứ. null = không nên nhắc / soạn không đạt. Dùng chung cho gửi thật và Chạy thử. */
export async function composeFollowup(c: ComposeCtx, step: number): Promise<{ answer: string; gen: GeneratedAnswer; language: string } | null> {
    const { deps, S, page, turn, snap, state, now } = c;
    const all = (await deps.store.knowledgeCandidates({ pageId: page.pageId, market: page.market })).filter((e) => inScope(e, page.pageId, page.market, now));
    const main = mainProduct(all, S.takeover.product_key);
    const talked = (state?.lastProducts || []).map((id) => all.find((e) => e.id === id)).filter((e): e is KbEntry => !!e);
    const entries = [...new Map([...talked, ...(main ? [main] : [])].map((e) => [e.id, e])).values()].slice(0, 3);
    const items = [...entries.map((entry) => ({ entry, score: 0.9, stalePrice: isPriceStale(entry, now, S.price_max_age_hours * 3600_000), matchedTerms: [] })),
        ...(S.house_rules ? [ownerRulesItem()] : [])];
    const lastText = turn.turnMessages.map((m) => m.text).join("\n");
    const det = detectLanguage(lastText);
    const language = state?.language || (det !== "unknown" ? det : "") || S.voice.language.split("-")[0] || "en";
    // Lịch sử gồm cả câu AI vừa trả lời (đứng SAU lượt khách) — đó là câu khách đang im.
    const history = historyLines(snap.messages, S.context_messages, S.context_chars);
    const hours = S.takeover.followup_hours[step] ?? 1;
    const knowledge = stripPlaceholders(renderKnowledge(items, Math.max(1500, S.context_chars), now));
    const p = buildGeneratorPrompt({
        pageName: page.name, persona: S.persona, language, maxChars: 300, knowledge, history, turn: turnLines(turn.turnMessages),
        questions: [{ text: "(no new question — write the follow-up message)", intent: "general" }], voice: { ...S.voice, greeting: "", closing: "" }, greet: false,
        followup: { round: step + 1, last: step + 1 >= S.takeover.followup_hours.length, hours }, detailIcons: S.order_detail_icons,
    });
    const gen = await callJson(deps, c.usage, "generate", p.system, p.user, S.max_tokens, S.temperature, parseGenerated);
    if (!gen) { c.trace.push({ step: "generate", ok: false, detail: "JSON không hợp lệ (2 lần)" }); return null; }
    if (!gen.answer) { c.trace.push({ step: "generate", ok: true, detail: "AI thấy không nên nhắc khách này" }); return null; }
    const chk = checkAnswer(gen, {
        retrievedIds: items.map((it) => it.entry.id), sourceText: `${knowledge}\n${S.house_rules}`, customerText: lastText, revealPhrases: S.reveal_phrases,
        claimPhrases: S.claim_phrases, expectedLanguage: language, maxChars: 400,
    });
    const problems = chk.problems.filter((x) => x !== "no_source");     // "mình còn quan tâm không ạ?" không cần nguồn
    const repeated = snap.messages.some((m) => m.kind !== "customer" && m.text.replace(/\s+/g, " ").trim() === gen.answer.replace(/\s+/g, " ").trim());
    if (repeated) problems.push("repeated");
    c.trace.push({ step: "check_answer", ok: !problems.length, detail: problems.join(", ") || "đạt" });
    return problems.length ? null : { answer: gen.answer, gen, language };
}

export async function runFollowup(job: { jobId: number | null; pageId: string; conversationId: string }, deps: RouterDeps): Promise<FollowupOutcome> {
    const trace: TraceStep[] = [];
    const { pageId, conversationId } = job;
    const t0 = deps.now();
    const none = (reason: string): FollowupOutcome => ({ kind: "none", reason, trace });
    const f = await deps.store.getFollowup(pageId, conversationId);
    if (!f || f.status !== "waiting" || !f.nextAt || f.nextAt > t0) return none("not_due");
    const stop = async (reason: string): Promise<FollowupOutcome> => {
        await deps.store.stopFollowup(pageId, conversationId, reason);
        deps.log?.(`[ai-chatbot] ${pageId}/${conversationId} thôi nhắc khách (${reason})`);
        return { kind: "stopped", reason, trace };
    };
    const move = async (nextAt: number, reason: string): Promise<FollowupOutcome> => {
        if (nextAt > f.anchorAt + WINDOW_MS) return stop("window_closed");
        await deps.store.moveFollowup(pageId, conversationId, f.turnMessageId, { step: f.step, nextAt, reason });
        return { kind: "moved", reason, trace };
    };

    const load = async () => {
        const raw = deps.refreshSettings ? await deps.refreshSettings() : deps.settings();
        const page = await deps.store.getPage(pageId);
        return { page, S: page ? applyPageSettings(raw, page.settings, page.market) : raw, on: raw.enabled && !!page?.enabled };
    };
    const first = await load();
    if (!first.on || !first.page) return stop("ai_disabled");
    const { S, page } = first;
    if (!S.takeover.followup) return stop("followup_off");
    if (!canSendLive(S, conversationId) || !page.canSend) return stop("shadow");
    const now = deps.now();
    if (now > f.anchorAt + WINDOW_MS) return stop("window_closed");
    const tz = customerTimeZone(S, page.market);
    const quiet = quietMinutesLeft(now, S.takeover, tz);
    if (quiet) return move(now + quiet * MIN, "quiet_hours");
    if (!withinActiveHours(S.active_hours, now)) return move(now + 30 * MIN, "outside_hours");
    if (await deps.store.countFollowupsSince(pageId, conversationId, now - WEEK_MS) >= S.takeover.followup_max_per_week) return stop("weekly_cap");
    const [day, month] = await Promise.all([deps.store.costSince(vnDayStart(now)), deps.store.costSince(vnMonthStart(now))]);
    if (day >= S.daily_cost_limit_usd || month >= S.monthly_cost_limit_usd) return move(now + 60 * MIN, "budget_exceeded");
    const lastSend = await deps.store.lastPageSendAt(pageId);
    if (lastSend && now - lastSend < S.min_seconds_between_sends_page * 1000) return move(lastSend + S.min_seconds_between_sends_page * 1000, "page_pacing");

    const state = await deps.store.getConversationState(pageId, conversationId);
    const sinceMs = f.anchorAt - 10 * MIN;
    const untilMs = Math.max(f.anchorAt, state?.lastAiReplyAt || 0) + 10 * MIN;
    /** Đọc tươi + soát. Không đọc được thẻ / người phụ trách = không biết Sale đã nhận chưa → chưa nhắc. */
    const read = async (cfg: AiSettings, fresh: boolean): Promise<{ snap: ConversationSnapshot; turn: TurnAnalysis } | { out: FollowupOutcome }> => {
        let snap: ConversationSnapshot;
        try { snap = await readSnapshot(deps, pageId, conversationId, fresh, sinceMs, undefined, untilMs); }
        catch (e) { trace.push({ step: "read_conversation", ok: false, detail: errText(e) }); return { out: await move(deps.now() + 15 * MIN, "pancake_read_failed") }; }
        if (!snap.conversation) return { out: await move(deps.now() + 15 * MIN, "conversation_info_unavailable") };
        const turn = analyzeTurn(snap.messages, cfg.takeover.instant_reply_seconds * 1000);
        const block = await followupBlock(deps, cfg, pageId, conversationId, f.turnMessageId, snap, turn, deps.now());
        // Khách vừa nhắn: để luồng trả lời lo — nó sẽ tự đặt lịch mới theo tin đó.
        return block ? { out: await stop(block) } : { snap, turn };
    };
    const r1 = await read(S, false);
    if ("out" in r1) return r1.out;

    const usage: Usage = { provider: null, model: null, inputTokens: 0, outputTokens: 0, costUsd: 0 };
    const hours = Math.max(1, Math.round((now - f.anchorAt) / 3600_000));
    const nextStep = f.step + 1;
    const key = `${f.turnMessageId}#fu${nextStep}`;
    const log = (decision: "answered" | "skipped" | "error", reason: string, answer: string | null, language: string | null, messageId: string | null = null) =>
        deps.store.insertRun({
            jobId: job.jobId, pageId, conversationId, turnMessageId: key, market: page.market, customerText: `(khách im ${hours} giờ — nhắc lần ${nextStep})`,
            language, intent: "followup", classification: null, retrieved: [], answer, decision, reason, provider: usage.provider, model: usage.model,
            inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, costUsd: usage.costUsd, confidence: null, durationMs: Math.max(0, deps.now() - t0),
            sentMessageId: messageId, tagStatus: null, mode: S.mode, trace,
        });
    /** Sang mốc kế tiếp (hết mốc / hết cửa sổ → xong). */
    const advance = (reason: string | null) => deps.store.moveFollowup(pageId, conversationId, f.turnMessageId, {
        step: nextStep, nextAt: followupTime(S.takeover, { anchorAt: f.anchorAt, step: nextStep, timeZone: tz, after: deps.now() }), reason });

    let made: Awaited<ReturnType<typeof composeFollowup>>;
    try {
        made = await composeFollowup({ deps, S, page, turn: r1.turn, snap: r1.snap, state, usage, trace, now }, f.step);
    } catch (e) {
        trace.push({ step: "generate", ok: false, detail: errText(e) });
        return move(deps.now() + 10 * MIN, "ai_error");
    }
    if (!made) {
        await log("skipped", "followup_skipped", null, state?.language || null);
        await advance("followup_skipped");
        return { kind: "skipped", reason: "followup_skipped", trace };
    }

    // Ngay trước khi gửi: AI / page vừa tắt, khách vừa nhắn, Sale vừa vào?
    const again = await load();
    if (!again.on || !again.page?.canSend || !again.S.takeover.followup || !canSendLive(again.S, conversationId)) return stop("ai_disabled");
    const r2 = await read(again.S, true);
    if ("out" in r2) return r2.out;
    if (!(await deps.store.reserveOutbox(pageId, conversationId, key, made.answer))) {
        await advance("duplicate_send_prevented");
        return { kind: "skipped", reason: "duplicate_send_prevented", trace };
    }
    const sent = await deps.chat.sendText(pageId, conversationId, made.answer);
    await deps.store.finishOutbox(pageId, conversationId, key, sent.ok ? "sent" : sent.ambiguous ? "unknown" : "failed", sent.messageId || null, sent.error || null);
    trace.push({ step: "send", ok: sent.ok, detail: sent.ok ? sent.messageId || "đã gửi" : sent.error });
    if (!sent.ok) {
        await log("error", `followup_failed:${truncate(sent.error || "", 80)}`, made.answer, made.language);
        await stop("send_failed");
        return { kind: "stopped", reason: "send_failed", trace };
    }
    // Luật chat của chủ shop (28/12/2026): bot gửi xong câu nào cũng tích CHƯA ĐỌC cho Sale xem lại — tin nhắc cũng là câu bot gửi, mà gửi
    // qua API thì Pancake coi hội thoại là đã đọc (Sale chưa kịp xem lượt trước sẽ bị trôi).
    if (S.mark_unread_after_reply) await markUnreadForSale(deps, S, { pageId, conversationId }, trace);
    await log("answered", "followup", made.answer, made.language, sent.messageId || null);
    await saveState(deps, pageId, conversationId, state, { language: made.language, products: [], intent: state?.lastIntent || "", replied: true });
    await advance(null);
    deps.log?.(`[ai-chatbot] ${pageId}/${conversationId} đã nhắc khách lần ${nextStep}`);
    return { kind: "sent", reason: "followup", answer: made.answer, trace };
}
