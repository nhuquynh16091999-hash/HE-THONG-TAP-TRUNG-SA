// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — CHĂM KHÁCH, phần chạy (22/12/2026, nurture.ts là phần thuần). Worker gọi `runNurtureScan` mỗi `nurture.scan_minutes`
// (nurture-pg.ts ráp cổng thật). File THUẦN về phụ thuộc như router.ts: chỉ nói chuyện qua cổng (Pancake, AI, kho) — test dùng bản giả.
//
// Mỗi page đã chọn + đang chạy + bật Chăm khách: hội thoại cập nhật trong `lookback_days` ngày, tin cuối là của page, đã yên
// `quiet_minutes` phút →
//   1. "Mốc" = tin cuối không phải tin chăm. Mốc mới (khách / Sale vừa nhắn rồi im) → AI chấm 0–100 + giai đoạn, lập lịch 3 tin.
//   2. Tới mốc gửi → soát (khung 24 giờ / quảng cáo 7 ngày, Sale tạm dừng, tag tắt AI, đã lên đơn, trần tuần) → AI soạn → soát lời
//      lẽ như câu trả lời thường → chế độ thử: chỉ ghi câu; gửi thật: khoá hội thoại, đọc lại (khách / Sale vừa nhắn → thôi), outbox, gửi.
// Không chắc = KHÔNG GỬI. Facebook từ chối vì ngoài khung nhắn tin → dừng hẳn với khách đó (không thử lại).
// ═══════════════════════════════════════════════════════════════════
import type { AiPort, ChatMessage, ChatPort, ConversationSnapshot, FocusPort, GeneratedAnswer, PageConfig, ProductFocus, RouterStore } from "./types";
import type { RouterDeps } from "./router";
import { applyPageSettings } from "./page-settings";
import { canSendLive, type AiSettings } from "./settings";
import { errText, MIN, readSnapshot } from "./router-support";
import { pauseTagHit } from "./pos-detect";
import { checkAnswer, rewriteNote } from "./generator";
import { localTimeLabel } from "./order-rules";
import { compactText, lastSentByPage, parsePancakeTime } from "./pancake-parse";
import { truncate } from "./text";
import {
    buildNurturePrompt, buildScorePrompt, chatLines, firstName, isWindowError, messagingWindow, parseNurtureMessage, parseScore, planSteps,
    sendAt, worthNurturing, type NurtureKind, type NurtureScore, type NurtureSettings, type PlanStep, type Stage, customerTurns, orderConfirmedBy, orderedTagHit,
    rowTagNames } from "./nurture";

const DAY = 86_400_000;
/** Nguồn số hiệu của hồ sơ món trong lần soát câu (checkAnswer cần một nguồn). */
const SOURCE_ID = 1;
/** Múi giờ khi nước không khai `order_countries[*].timezone`. */
const FALLBACK_TZ = "Asia/Ho_Chi_Minh";

export type StepStatus = "sent" | "shadow" | "failed" | "skipped";
/** Nhật ký từng tin của lần im hiện tại (mốc đổi = nhật ký mới). `at` = lúc xử lý. */
export type StepLog = { step: number; kind: NurtureKind; at: number; status: StepStatus; text?: string; detail?: string };
export type NurtureStatus = "watching" | "active" | "done" | "stopped";

/** Một dòng danh sách Chăm khách (bảng ai_nurture, migration 0023) — mỗi hội thoại một dòng. */
export type NurtureRow = {
    pageId: string; conversationId: string; market: string | null; pageName: string; customerName: string | null;
    /** Tin cuối KHÔNG phải tin chăm lúc chấm — đổi (khách / Sale nhắn) thì chấm lại, lập lịch mới. */
    anchorId: string | null; anchorAt: number | null;
    /** `updated_at` của hội thoại lúc đọc gần nhất — không đổi + chưa tới mốc thì không đọc lại Pancake. */
    convUpdatedAt: number | null;
    lastCustomerAt: number | null; fromAd: boolean;
    /** Số lượt khách nhắn (`customerTurns`) lúc đọc gần nhất — dưới `min_customer_turns` thì ẩn khỏi danh sách, không chăm. null = dòng cũ chưa đếm. */
    customerTurns: number | null;
    score: number | null; stage: Stage | null; reason: string | null; missing: string | null; language: string | null; product: string | null;
    scoredAt: number | null;
    plan: PlanStep[]; steps: StepLog[];
    status: NurtureStatus; stopReason: string | null;
    /** Sale bấm "Dừng chăm" — giữ cả khi khách nhắn lại, tới khi Sale bấm "Chăm lại". */
    manualStop: boolean;
};

export interface NurtureStore {
    get(pageId: string, conversationId: string): Promise<NurtureRow | null>;
    save(row: NurtureRow): Promise<void>;
    /** Số tin chăm ĐÃ GỬI ở hội thoại từ mốc này (outbox "…#nurture<n>"). */
    sentSince(pageId: string, conversationId: string, sinceMs: number): Promise<number>;
    /** Id Pancake + chữ các tin chăm đã gửi — để nhận ra tin chăm trong hội thoại (không tính là "mốc"). */
    ownNurture(pageId: string, conversationId: string): Promise<{ ids: Set<string>; texts: Set<string> }>;
    /** Lúc Sale bấm xoá khách khỏi danh sách (ms) — hội thoại không có tin mới sau lúc đó thì không chấm lại. */
    dismissedAt(pageId: string, conversationId: string): Promise<number | null>;
    /** Dòng đang chăm (status active, chưa dừng tay) của page — vòng quét xét cả dòng nằm ngoài danh sách hội thoại gần nhất. */
    activeRows(pageId: string): Promise<NurtureRow[]>;
    /** Khoá hội thoại (cùng khoá với job trả lời của router) — trả hàm nhả; null = đang bận. */
    lock(pageId: string, conversationId: string): Promise<(() => Promise<void>) | null>;
}

type ConvRow = Record<string, any>;
export type NurtureDeps = {
    store: RouterStore;
    nurture: NurtureStore;
    chat: ChatPort & { listRecentConversations(pageId: string, sinceSec: number, untilSec: number, maxPages?: number): Promise<ConvRow[]> };
    /** Cổng AI theo page (ghi chi phí theo page; trần chi phí soát trong cổng). */
    ai: (pageId: string) => AiPort;
    focus?: FocusPort;
    now: () => number;
    /** Cài đặt chung đọc TƯƠI (tắt AI / tắt chăm giữa chừng là dừng ngay). */
    settings: () => Promise<AiSettings>;
    /** Page đã chọn + đang chạy (luật page). */
    pages: () => Promise<PageConfig[]>;
    log?: (m: string) => void;
    /**
     * Hội thoại đã đọc mà không có gì để chăm (khách nhắn cuối, quá lâu, chưa có tin khách) → updated_at lúc đọc. Còn nguyên
     * updated_at thì vòng sau không đọc lại Pancake. Sống trong bộ nhớ tiến trình (khởi động lại thì đọc lại một lượt).
     */
    memo?: Map<string, number>;
};

export type ScanResult = { pages: number; checked: number; scored: number; sent: number; shadow: number; errors: string[] };

export async function runNurtureScan(deps: NurtureDeps): Promise<ScanResult> {
    const res: ScanResult = { pages: 0, checked: 0, scored: 0, sent: 0, shadow: 0, errors: [] };
    const S0 = await deps.settings();
    if (!S0.enabled) return res;
    const budget = { scores: S0.nurture.max_scores_per_scan, reads: S0.nurture.max_reads_per_scan };
    for (const page of await deps.pages()) {
        const S = applyPageSettings(S0, page.settings);
        if (!page.enabled || !S.nurture.enabled) continue;
        res.pages++;
        const now = deps.now();
        let rows: ConvRow[];
        try {
            rows = await deps.chat.listRecentConversations(page.pageId, Math.floor((now - S.nurture.lookback_days * DAY) / 1000), Math.floor(now / 1000) + 60, 5);
        } catch (e) {
            res.errors.push(`${page.pageId}: ${errText(e)}`);
            continue;
        }
        // Khách ĐANG CHĂM nằm ngoài danh sách hội thoại gần nhất (page nhiều khách: 300 hội thoại gần nhất chỉ còn vài giờ — 22/12/2026, Marnely /
        // Aileen 1–2 ngày trước không bao giờ được xét lại, lịch chăm không chạy): tới mốc gửi, hoặc cần đọc lại, thì tìm đúng hội thoại theo giờ
        // cập nhật đã biết (một lần gọi khung ±1 phút). Xét TRƯỚC hội thoại mới — kẻo hội thoại mới tiêu hết trần lượt đọc của vòng. Không thấy =
        // hội thoại đã đổi từ đó → nó nằm đầu danh sách, xét ở vòng dưới.
        const seen = new Set(rows.map((r) => String(r?.id)));
        const active = await deps.nurture.activeRows(page.pageId);
        for (const row of active) {
            if (seen.has(row.conversationId) || budget.reads <= 0) continue;
            if (row.convUpdatedAt !== null && !dueStep(row, now, S.nurture)) continue;
            const hint = row.convUpdatedAt ?? row.anchorAt;
            if (!hint) continue;
            try {
                budget.reads--;
                const near = await deps.chat.listRecentConversations(page.pageId, Math.floor((hint - 60_000) / 1000), Math.floor((hint + 60_000) / 1000), 1);
                const r = near.find((x) => String(x?.id) === row.conversationId);
                if (r) await handleConversation(deps, S, page, r, res, budget);
            } catch (e) {
                res.errors.push(`${page.pageId}/${row.conversationId}: ${errText(e)}`);
            }
        }
        // Hội thoại trong danh sách: khách đang chăm trước, rồi tới hội thoại mới cần chấm.
        const activeIds = new Set(active.map((x) => x.conversationId));
        const ordered = [...rows].sort((a, b) => Number(activeIds.has(String(b?.id))) - Number(activeIds.has(String(a?.id))));
        for (const r of ordered) {
            if (!r?.id || String(r.type || "INBOX").toUpperCase() !== "INBOX") continue;
            try {
                await handleConversation(deps, S, page, r, res, budget);
            } catch (e) {
                res.errors.push(`${page.pageId}/${r.id}: ${errText(e)}`);
            }
        }
    }
    if (res.sent || res.shadow || res.errors.length) {
        deps.log?.(`[ai-chatbot] chăm khách: ${res.pages} page · chấm ${res.scored} · gửi ${res.sent} · soạn thử ${res.shadow}`
            + `${res.errors.length ? ` · lỗi: ${res.errors.slice(0, 3).join("; ")}` : ""}`);
    }
    return res;
}

/** Mốc kế tiếp chưa xử lý của lần im hiện tại, đã tới giờ gửi (kể cả đã lỡ khung — để ghi "lỡ mốc"). */
export function dueStep(row: NurtureRow, now: number, N: NurtureSettings): PlanStep | null {
    if (row.status !== "active" || row.manualStop || row.anchorAt === null) return null;
    const quietFrom = row.anchorAt + N.quiet_minutes * MIN;
    const done = new Set(row.steps.map((s) => s.step));
    const next = row.plan.find((s) => !done.has(s.step));
    return next && now >= sendAt(next, quietFrom) ? next : null;
}

/** Tin chăm trong hội thoại (đã gửi qua outbox "…#nurture<n>") — không phải "mốc". */
function realMessages(snap: ConversationSnapshot, own: { ids: Set<string>; texts: Set<string> }): ChatMessage[] {
    return snap.messages.filter((m) => m.kind !== "system"
        && !(m.kind !== "customer" && (own.ids.has(m.id) || (!!m.text && own.texts.has(compactText(m.text))))));
}

/** Dòng chăm → đã chốt (tin xác nhận đơn của page): giai đoạn "Đã chốt đơn", dừng, bỏ lịch — rời danh sách "đủ điểm". */
function orderedStop(phrase: string): Pick<NurtureRow, "stage" | "status" | "stopReason" | "plan"> {
    return { stage: "ordered", status: "stopped", stopReason: `Sale đã chốt đơn (tin xác nhận: "${phrase}")`, plan: [] };
}

/** Như orderedStop, lý do là thẻ "đã lên đơn" Sale gắn trên hội thoại. */
function taggedStop(tag: string): Pick<NurtureRow, "stage" | "status" | "stopReason" | "plan"> {
    return { stage: "ordered", status: "stopped", stopReason: `Sale đã lên đơn (thẻ "${tag}")`, plan: [] };
}

async function handleConversation(deps: NurtureDeps, S: AiSettings, page: PageConfig, r: ConvRow, res: ScanResult, budget: { scores: number; reads: number }) {
    const N = S.nurture;
    const now = deps.now();
    const conversationId = String(r.id);
    const quiet = N.quiet_minutes * MIN;
    // Thẻ "đã lên đơn" đọc thẳng từ danh sách (không tốn lượt đọc): khách đã chốt → không chấm; dòng đang có thì dừng hẳn. Xét trước mọi
    // điều kiện khác — Sale gắn thẻ không đổi giờ cập nhật hội thoại, đợi "có tin mới" thì không bao giờ tới.
    const doneTag = orderedTagHit(rowTagNames(r), N.ordered_tags);
    if (doneTag) {
        const p = await deps.nurture.get(page.pageId, conversationId);
        if (p && (p.status !== "stopped" || p.stage !== "ordered")) await deps.nurture.save({ ...p, ...taggedStop(doneTag) });
        return;
    }
    // Khách nhắn mà chưa ai trả lời → việc của AI trả lời / Sale. Hội thoại đang chat dở → chờ.
    if (lastSentByPage(r, page.pageId) !== true) return;
    const updatedAt = parsePancakeTime(r.updated_at);
    if (updatedAt && now - updatedAt < quiet) return;
    const prev = await deps.nurture.get(page.pageId, conversationId);
    // Dòng cũ chưa đếm lượt khách (trước 22/12/2026) thì đọc lại một lần để đếm.
    if (prev && updatedAt && prev.convUpdatedAt === updatedAt && prev.customerTurns !== null && !dueStep(prev, now, N)) return;
    const memoKey = `${page.pageId}|${conversationId}`;
    if (!prev && updatedAt && deps.memo?.get(memoKey) === updatedAt) return;
    // Sale đã xoá khách này khỏi danh sách và từ đó chưa có tin mới → thôi.
    if (!prev && updatedAt) {
        const gone = await deps.nurture.dismissedAt(page.pageId, conversationId);
        if (gone !== null && updatedAt <= gone) { deps.memo?.set(memoKey, updatedAt); return; }
    }
    // Hội thoại mới cần AI chấm — hết lượt chấm thì đừng đọc Pancake vô ích; hết lượt đọc thì để vòng sau.
    if ((!prev && budget.scores <= 0) || budget.reads <= 0) return;
    budget.reads--;
    res.checked++;
    const nothing = () => { if (!prev && updatedAt && deps.memo) deps.memo.set(memoKey, updatedAt); };

    const sinceMs = now - (N.lookback_days + 1) * DAY;
    // Lần đọc để chấm dùng bộ đệm danh sách hội thoại của Pancake client (15 giây); lần đọc ngay trước khi gửi thì đọc tươi.
    // Giờ cập nhật đã biết → tìm bản ghi hội thoại một lần gọi (không lật tới 10 trang danh sách cho hội thoại cũ).
    const hintMs = updatedAt ?? prev?.convUpdatedAt ?? prev?.anchorAt ?? undefined;
    const read = (fresh = true) => readSnapshot({ chat: deps.chat, store: deps.store } as unknown as RouterDeps, page.pageId, conversationId, fresh, sinceMs, hintMs);
    const snap = await read(false);
    if (!snap.conversation) return;                           // không đọc được tag → không chắc, thôi
    const tagHit = orderedTagHit(snap.conversation.tags || [], N.ordered_tags);
    if (tagHit) {
        if (prev) await deps.nurture.save({ ...prev, convUpdatedAt: updatedAt, ...taggedStop(tagHit) });
        return nothing();
    }
    const own = await deps.nurture.ownNurture(page.pageId, conversationId);
    const real = realMessages(snap, own);
    const anchor = real[real.length - 1];
    const lastCustomer = [...real].reverse().find((m) => m.kind === "customer");
    if (!anchor || !lastCustomer || anchor.kind === "customer" || now - lastCustomer.at > N.lookback_days * DAY) return nothing();
    // Sale đã gửi tin xác nhận đơn → đã chốt: không chấm, không vào danh sách; dòng đang chăm thì dừng hẳn.
    const confirmed = orderConfirmedBy(real, N.ordered_phrases);
    if (confirmed) {
        if (prev) await deps.nurture.save({ ...prev, convUpdatedAt: updatedAt, customerTurns: customerTurns(real), ...orderedStop(confirmed) });
        return nothing();
    }
    // Khách mới hỏi một lần (bấm quảng cáo hỏi giá rồi im) → không chấm, không vào danh sách. Dòng đã có thì ẩn + thôi chăm.
    const turns = customerTurns(real);
    if (turns < N.min_customer_turns) {
        if (prev) {
            const stop = prev.status === "active";
            await deps.nurture.save({ ...prev, convUpdatedAt: updatedAt, customerTurns: turns, plan: stop ? [] : prev.plan, status: stop ? "watching" : prev.status });
        }
        return nothing();
    }
    if (now - anchor.at < quiet) return;

    // Món của hội thoại (camp khách bấm → món, không có thì món mặc định của page): tên cho AI chấm, hồ sơ cho tin chào hàng.
    let focus: ProductFocus | null = null;
    if (deps.focus) {
        focus = await deps.focus.resolve({ pageId: page.pageId, pageMarket: page.market, adId: snap.conversation.adId || null, defaultKey: S.product.key })
            .catch(() => null);
    }
    const market = focus?.country || page.market || null;
    const tz = (market && S.order_countries[market]?.timezone) || (page.market && S.order_countries[page.market]?.timezone) || FALLBACK_TZ;

    let row: NurtureRow;
    if (!prev || prev.anchorId !== anchor.id) {
        if (budget.scores <= 0) return;                       // hết lượt chấm của vòng này — vòng sau
        budget.scores--;
        const score = await scoreConversation(deps, page, snap.messages, focus, tz, now);
        res.scored++;
        const ok = !!score && worthNurturing(score, N.min_score);
        const manualStop = prev?.manualStop ?? false;
        row = {
            pageId: page.pageId, conversationId, market, pageName: page.name, customerName: snap.conversation.customerName || null,
            anchorId: anchor.id, anchorAt: anchor.at, convUpdatedAt: updatedAt, lastCustomerAt: lastCustomer.at, fromAd: !!snap.conversation.adId, customerTurns: turns,
            score: score?.score ?? null, stage: score?.stage ?? null, reason: score ? score.reason : "AI chưa chấm được (trả lời sai khuôn)",
            missing: score?.missing || null, language: score?.language || null, product: focus?.name || null, scoredAt: now,
            // Lịch tính từ lúc hội thoại yên — hội thoại im từ trước khi bật chăm (hay máy tắt) thì từ BÂY GIỜ: các mốc tới, không phải mốc đã qua.
            plan: ok ? planSteps(Math.max(anchor.at + quiet, now), tz, N) : [], steps: [],
            status: manualStop ? "stopped" : ok ? "active" : "watching", stopReason: manualStop ? prev?.stopReason ?? null : null, manualStop,
        };
    } else {
        row = { ...prev, convUpdatedAt: updatedAt, customerTurns: turns, customerName: snap.conversation.customerName || prev.customerName, pageName: page.name };
    }

    // Mốc đã lỡ khung giờ (máy tắt, vòng quét chậm) → ghi "lỡ mốc", xét mốc sau ngay trong vòng này.
    let step = dueStep(row, now, N);
    while (step && now > step.at + N.window_minutes * MIN) {
        row.steps.push({ step: step.step, kind: step.kind, at: now, status: "skipped", detail: "lỡ mốc (quá khung giờ gửi)" });
        step = dueStep(row, now, N);
    }
    if (step) await runStep(deps, S, page, row, step, { snap, focus, tz, read, res });
    if (row.status === "active" && row.plan.length && row.plan.every((p) => row.steps.some((s) => s.step === p.step))) row.status = "done";
    await deps.nurture.save(row);
}

async function scoreConversation(deps: NurtureDeps, page: PageConfig, messages: ChatMessage[], focus: ProductFocus | null, tz: string, now: number): Promise<NurtureScore | null> {
    const p = buildScorePrompt({ pageName: page.name, product: focus?.name || null, lines: chatLines(messages, tz), localNow: localTimeLabel(now, tz) });
    return askJson(deps.ai(page.pageId), "classify", p.system, p.user, 400, 0, parseScore);
}

/** Gọi model đọc JSON; hỏng thì nhắc MỘT lần. Lỗi gọi (mạng, trần chi phí) ném ra — vòng sau thử lại. */
async function askJson<T>(ai: AiPort, purpose: "classify" | "generate", system: string, user: string, maxTokens: number, temperature: number,
    parse: (t: string) => T | null): Promise<T | null> {
    const messages: { role: "user" | "assistant"; content: string }[] = [{ role: "user", content: user }];
    for (let i = 0; i < 2; i++) {
        const r = await ai.chat({ purpose, system, messages, json: true, temperature, maxTokens });
        const v = parse(r.text);
        if (v) return v;
        messages.push({ role: "assistant", content: truncate(r.text, 2000) }, { role: "user", content: "That was not valid JSON for the required schema. Reply again with ONLY the JSON object." });
    }
    return null;
}

async function runStep(deps: NurtureDeps, S: AiSettings, page: PageConfig, row: NurtureRow, step: PlanStep,
    ctx: { snap: ConversationSnapshot; focus: ProductFocus | null; tz: string; read: () => Promise<ConversationSnapshot>; res: ScanResult }) {
    const N = S.nurture;
    const now = deps.now();
    const log = (status: StepStatus, extra: { text?: string; detail?: string } = {}) => { row.steps.push({ step: step.step, kind: step.kind, at: now, status, ...extra }); };
    const { pageId, conversationId } = row;

    const window = messagingWindow(now, row.lastCustomerAt ?? 0, row.fromAd);
    if (!window) return log("skipped", { detail: row.fromAd ? "quá 7 ngày từ tin cuối của khách" : "quá 24 giờ từ tin cuối của khách (khách không đến từ quảng cáo) — Sale nhắn tay / gọi" });
    const state = await deps.store.getConversationState(pageId, conversationId);
    if (state?.pausedUntil && state.pausedUntil > now) return log("skipped", { detail: `AI đang tạm dừng ở hội thoại (${state.pausedReason || "Sale tiếp nhận"})` });
    const tag = pauseTagHit(ctx.snap.conversation?.tags || [], S.pause_tags);
    if (tag) return log("skipped", { detail: `hội thoại có tag tắt AI: ${tag}` });
    const doneTag = orderedTagHit(ctx.snap.conversation?.tags || [], N.ordered_tags);
    if (doneTag) { Object.assign(row, taggedStop(doneTag)); return log("skipped", { detail: row.stopReason || "" }); }
    const confirmed = orderConfirmedBy(ctx.snap.messages, N.ordered_phrases);
    if (confirmed) { Object.assign(row, orderedStop(confirmed)); return log("skipped", { detail: row.stopReason || "" }); }
    const order = await deps.store.lastSettledOrder(pageId, conversationId, now - 7 * DAY);
    if (order?.status === "created") { row.status = "stopped"; row.stopReason = "AI đã lên đơn cho khách"; return log("skipped", { detail: row.stopReason }); }
    const week = await deps.nurture.sentSince(pageId, conversationId, now - 7 * DAY);
    if (week >= N.max_per_week) return log("skipped", { detail: `đã đủ ${N.max_per_week} tin chăm trong 7 ngày` });

    // ── Soạn tin ──
    const vietnameseOk = String(S.market_language[row.market || ""] || "").startsWith("vi");
    // Ngôn ngữ page đang dùng với khách (bot ghi ở trạng thái hội thoại), không phải ngôn ngữ khách gõ — khách Phi gõ Taglish thì page vẫn
    // nhắn tiếng Anh (Tuân: "ngôn ngữ trước là tiếng anh thì rep tiếng anh luôn"). Chưa có thì theo nước.
    const language = (() => {
        const l = state?.language || S.market_language[row.market || ""] || "en";
        return l === "vi" && !vietnameseOk ? "en" : l;
    })();
    const knowledge = ctx.focus?.approved ? `[#${SOURCE_ID}] ${ctx.focus.name} (hồ sơ sản phẩm)\n${ctx.focus.knowledge}` : "";
    const p = buildNurturePrompt({
        pageName: page.name, persona: S.persona, kind: step.kind, language, maxChars: N.max_chars, knowledge, lines: chatLines(ctx.snap.messages, ctx.tz),
        customerName: firstName(row.customerName), missing: row.missing || "", localNow: localTimeLabel(now, ctx.tz), addressForm: S.voice.address, emoji: S.voice.emoji,
    });
    const ai = deps.ai(pageId);
    const shopText = ctx.snap.messages.filter((m) => m.kind !== "customer").map((m) => m.text).join("\n");
    const customerText = ctx.snap.messages.filter((m) => m.kind === "customer").map((m) => m.text).join("\n");
    const check = (text: string) => {
        const g: GeneratedAnswer = { answer: text, parts: [text], language, usedSourceIds: [SOURCE_ID], confidence: 1, unanswered: [], imageIds: [] };
        const c = checkAnswer(g, { retrievedIds: [SOURCE_ID], sourceText: `${knowledge}\n${shopText}`, customerText, expectedLanguage: language,
            maxChars: N.max_chars, revealPhrases: S.reveal_phrases, allowSmallTalk: true, vietnameseAllowed: vietnameseOk });
        // Lệch ngôn ngữ không chặn (như câu trả lời thường) — các lỗi khác (số bịa, link lạ, lộ AI, tiếng Việt) chặn.
        return c.problems.filter((x) => x !== "language_mismatch");
    };
    let text = await askJson(ai, "generate", p.system, p.user, 400, 0.6, parseNurtureMessage);
    let problems = text ? check(text) : ["empty_answer"];
    if (text && problems.length) {
        const note = rewriteNote(problems, language, N.max_chars);
        const again = note ? await askJson(ai, "generate", `${p.system}\n${note}`, p.user, 400, 0.6, parseNurtureMessage) : null;
        if (again) { text = again; problems = check(again); }
    }
    if (!text || problems.length) return log("skipped", { text: text || undefined, detail: `câu AI soạn chưa đạt: ${problems.join(", ")}` });

    // ── Chế độ thử: chỉ ghi câu ──
    const live = N.mode === "live" && canSendLive(S, conversationId) && page.canSend;
    if (!live) {
        ctx.res.shadow++;
        return log("shadow", { text, detail: N.mode !== "live" ? "chế độ thử — chưa gửi" : "page chưa gửi thật / chưa có token page — chưa gửi" });
    }

    // ── Gửi thật: khoá hội thoại, đọc lại ngay trước khi gửi ──
    const release = await deps.nurture.lock(pageId, conversationId);
    if (!release) return;                                     // job trả lời đang chạy — vòng sau (còn trong khung giờ thì gửi)
    try {
        const fresh = await ctx.read();
        const own = await deps.nurture.ownNurture(pageId, conversationId);
        const real = realMessages(fresh, own);
        const last = real[real.length - 1];
        if (!fresh.conversation || !last || last.id !== row.anchorId) return;   // khách / Sale vừa nhắn → vòng sau chấm lại
        const lastSend = await deps.store.lastPageSendAt(pageId);
        if (lastSend && deps.now() - lastSend < S.min_seconds_between_sends_page * 1000) return;   // giãn cách gửi cùng page — vòng sau
        const key = `${row.anchorId}#nurture${step.step}`;
        if (!(await deps.store.reserveOutbox(pageId, conversationId, key, text))) return log("skipped", { detail: "mốc này đã gửi / đang gửi ở nơi khác" });
        const sent = await deps.chat.sendText(pageId, conversationId, text);
        await deps.store.finishOutbox(pageId, conversationId, key, sent.ok ? "sent" : sent.ambiguous ? "unknown" : "failed", sent.messageId || null, sent.error || null);
        if (sent.ok) { ctx.res.sent++; return log("sent", { text, detail: window === "ad" ? "ngoài 24 giờ — khách đến từ quảng cáo" : undefined }); }
        if (isWindowError(sent.error)) { row.status = "stopped"; row.stopReason = "Facebook không cho nhắn — ngoài khung nhắn tin"; }
        return log("failed", { text, detail: truncate(sent.error || "gửi lỗi", 300) });
    } finally {
        await release();
    }
}

/** Sale bấm "Dừng chăm" / "Chăm lại" (route). */
export function setManualStop(row: NurtureRow, stop: boolean, by: string): NurtureRow {
    return stop
        ? { ...row, manualStop: true, status: "stopped", stopReason: `Sale dừng chăm (${by})` }
        : { ...row, manualStop: false, status: row.plan.length && row.plan.some((p) => !row.steps.some((s) => s.step === p.step)) ? "active" : "watching", stopReason: null };
}
