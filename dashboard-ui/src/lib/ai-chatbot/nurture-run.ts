// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — CHĂM KHÁCH, phần chạy (22/12/2026, nurture.ts là phần thuần). Worker gọi `runNurtureScan` mỗi `nurture.scan_minutes`
// (nurture-pg.ts ráp cổng thật). File THUẦN về phụ thuộc như router.ts: chỉ nói chuyện qua cổng (Pancake, AI, kho) — test dùng bản giả.
//
// Mỗi page đã chọn + đang chạy + bật Chăm khách: hội thoại cập nhật trong `lookback_days` ngày, tin cuối là của page, đã yên
// `quiet_minutes` phút (bật tin nhắc chờ thông tin thì từ `chase_minutes[0]` phút — firstQuietMs) →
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
import { detectLanguage, truncate } from "./text";
import {
    buildNurturePrompt, buildScorePrompt, chatLines, firstName, isWindowError, messagingWindow, parseNurtureMessage, parseScore, planWithChase,
    sendAt, ANY_TIME_KINDS, DAYPART_RE, inChaseHours, tooSimilar, WINDOW_24H_MS, worthChasing, worthNurturing, type NurtureKind, type NurtureScore, type NurtureSettings, type PlanStep, type Stage, customerTurns, orderConfirmedBy, stopRequested, orderedTagHit,
    rowTagNames } from "./nurture";

const DAY = 86_400_000;
/**
 * Tin nhắc chờ thông tin chỉ cho lần im MỚI (tin cuối của page trong chừng này): luật "qua rồi thì chạy lại luôn" không nhắn khách quảng cáo
 * đã im 5–6 ngày "shop vẫn đang chờ thông tin của bạn".
 */
const CHASE_MAX_AGE_MS = DAY;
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
    for (const page of await deps.pages()) {
        const S = applyPageSettings(S0, page.settings, page.market);
        if (!page.enabled || !S.nurture.enabled) continue;
        // Trần chấm / đọc tính THEO PAGE (24/12/2026): trần chung cả vòng thì page đứng trước dùng hết (Birthstone chấm 19 khách một lượt khi
        // mới bật tin nhắc) và page sau (Marikit Gold Taiwan — Oliver, Wiwik, Devie) không tới lượt.
        const budget = { scores: S0.nurture.max_scores_per_scan, reads: S0.nurture.max_reads_per_scan };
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

/** Hội thoại yên chừng này thì xét (chấm): `quiet_minutes`, hoặc sớm hơn nếu tin nhắc chờ thông tin đầu tiên tới trước. */
export function firstQuietMs(N: Pick<NurtureSettings, "quiet_minutes" | "chase_minutes">): number {
    return Math.min(N.quiet_minutes, ...N.chase_minutes) * MIN;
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
    const gate = firstQuietMs(N);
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
    if (updatedAt && now - updatedAt < gate) return;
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
    // readSnapshot đọc cài đặt (tin mời từ bình luận của Chatbot Sỹ Anh = tin hệ thống, không phải bot khác) — gộp main 26/12/2026.
    const read = (fresh = true) => readSnapshot({ chat: deps.chat, store: deps.store, settings: () => S } as unknown as RouterDeps, page.pageId, conversationId, fresh, sinceMs, hintMs);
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
    if (stopRequested(real)) {
        if (prev) await deps.nurture.save({ ...prev, convUpdatedAt: updatedAt, customerTurns: customerTurns(real), status: "stopped", plan: [], stopReason: "Khách bảo đừng nhắn nữa" });
        return nothing();
    }
    // Khách mới hỏi một lần (bấm quảng cáo hỏi giá rồi im) → không chấm, không vào danh sách. Dòng đã có thì ẩn + thôi chăm.
    // Trừ khi còn được TIN NHẮC (24/12/2026 — Devie Oblena chỉ nhắn "1 set po", page xin tên + SĐT rồi khách im; Tuân: "tương tự Devie Oblena
    // cũng thế"): vẫn chấm, chỉ lập tin nhắc — không chào tối / sáng; không đủ điều kiện nhắc thì vẫn ẩn như cũ.
    const turns = customerTurns(real);
    const chaseable = N.chase_minutes.length > 0 && now - anchor.at <= CHASE_MAX_AGE_MS;
    const fewTurns = turns < N.min_customer_turns;
    if (fewTurns && !(chaseable && turns >= 1)) {
        if (prev) {
            const stop = prev.status === "active";
            await deps.nurture.save({ ...prev, convUpdatedAt: updatedAt, customerTurns: turns, plan: stop ? [] : prev.plan, status: stop ? "watching" : prev.status });
        }
        return nothing();
    }
    if (now - anchor.at < gate) return;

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
        const ok = !fewTurns && !!score && worthNurturing(score, N.min_score);
        const chase = chaseable && !!score && worthChasing(score, N.chase_min_score);
        // Đủ điểm chăm → tin nhắc (nếu page đang chờ) + tin theo buổi; chỉ đủ điểm nhắc → chỉ tin nhắc.
        const plan = ok ? planWithChase(anchor.at, now, tz, N, chase, lastCustomer.at)
            : chase ? planWithChase(anchor.at, now, tz, N, true, lastCustomer.at).filter((x) => x.kind === "chase") : [];
        const manualStop = prev?.manualStop ?? false;
        row = {
            pageId: page.pageId, conversationId, market, pageName: page.name, customerName: snap.conversation.customerName || null,
            anchorId: anchor.id, anchorAt: anchor.at, convUpdatedAt: updatedAt, lastCustomerAt: lastCustomer.at, fromAd: !!snap.conversation.adId, customerTurns: turns,
            score: score?.score ?? null, stage: score?.stage ?? null, reason: score ? score.reason : "AI chưa chấm được (trả lời sai khuôn)",
            missing: score?.missing || null, language: score?.language || null, product: focus?.name || null, scoredAt: now,
            // Lịch tính từ lúc hội thoại yên — hội thoại im từ trước khi bật chăm (hay máy tắt) thì từ BÂY GIỜ: các mốc tới, không phải mốc đã qua.
            // Page đang chờ khách gửi thông tin → tin nhắc chờ thông tin đứng trước (giờ tính từ tin cuối của page; mốc đã qua thì gửi bù ngay).
            plan, steps: [],
            status: manualStop ? "stopped" : plan.length ? "active" : "watching", stopReason: manualStop ? prev?.stopReason ?? null : null, manualStop,
        };
    } else {
        row = { ...prev, convUpdatedAt: updatedAt, customerTurns: turns, customerName: snap.conversation.customerName || prev.customerName, pageName: page.name };
    }

    // Mốc đã lỡ khung giờ (máy tắt, vòng quét chậm) → ghi "lỡ mốc", xét mốc sau ngay trong vòng này. Tin NHẮC chờ thông tin thì gửi bù (Tuân
    // 24/12/2026: "qua rồi thì chạy lại luôn") — chỉ bỏ khi tin nhắc kế tiếp cũng đã tới giờ (gộp làm một, không nhắn hai tin liền).
    let step = dueStep(row, now, N);
    while (step && now > step.at + N.window_minutes * MIN) {
        const cur: PlanStep = step;
        const after = row.plan.find((p) => p.step > cur.step && p.kind === "chase" && !row.steps.some((x) => x.step === p.step));
        if (cur.kind === "chase" && !(after?.kind === "chase" && now >= after.at)) {
            if (!inChaseHours(now, tz, N)) step = null;                // gửi bù nhưng không lúc khách đang ngủ — chờ tới sáng
            break;
        }
        row.steps.push({ step: cur.step, kind: cur.kind, at: now, status: "skipped", detail: cur.kind === "chase" ? "gộp vào tin nhắc sau" : "lỡ mốc (quá khung giờ gửi)" });
        step = dueStep(row, now, N);
    }
    // Tin nhắc và tin theo buổi là hai luồng riêng (Tuân 25/12/2026) — chỉ không gửi hai tin tự động sát nhau: tin sau chờ min_gap_minutes
    // (tin theo buổi quá khung trong lúc chờ thì vòng sau ghi "lỡ mốc"). Tin Sale gửi tay có luật riêng (MANUAL_GAP_MS trong runStep).
    const lastSent = Math.max(0, ...row.steps.filter((x) => x.status === "sent" && x.kind !== "now").map((x) => x.at));
    // Tin nhắc mà khung 24 giờ của Facebook sắp đóng (mốc 23h45 sau tin cuối của khách) thì không chờ — chờ là mất tin.
    const closing = step?.kind === "chase" && row.lastCustomerAt !== null && now - row.lastCustomerAt <= WINDOW_24H_MS
        && row.lastCustomerAt + WINDOW_24H_MS - now < N.min_gap_minutes * MIN;
    if (step && lastSent && now - lastSent < N.min_gap_minutes * MIN && !closing) step = null;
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

/** AI soạn một tin chăm + soát (số bịa, link lạ, lộ AI…). `problems` rỗng = dùng được. */
async function composeMessage(deps: NurtureDeps, S: AiSettings, page: PageConfig, row: NurtureRow, kind: NurtureKind,
    ctx: { snap: ConversationSnapshot; focus: ProductFocus | null; tz: string; language?: string | null; step?: PlanStep }): Promise<{ text: string | null; problems: string[] }> {
    const N = S.nurture;
    // Mỗi tin chăm khác tin trước (Tuân 25/12/2026: "nhớ là các lời nhắc khác nhau chút nhé"): đưa AI các tin chăm đã gửi + tin nhắc thứ mấy.
    const own = await deps.nurture.ownNurture(row.pageId, row.conversationId).catch(() => ({ texts: new Set<string>() }));
    const previous = [...new Set([...row.steps.filter((x) => x.status === "sent" && x.text).map((x) => x.text!.replace(/\s+/g, " ").trim()), ...own.texts])];
    const chases = row.plan.filter((p) => p.kind === "chase");
    const chaseIdx = ctx.step ? chases.findIndex((p) => p.step === ctx.step!.step) : -1;
    const vietnameseOk = String(S.market_language[row.market || ""] || "").startsWith("vi");
    // Ngôn ngữ page đang dùng với khách (bot ghi ở trạng thái hội thoại), không phải ngôn ngữ khách gõ — khách Phi gõ Taglish thì page vẫn
    // nhắn tiếng Anh (Tuân: "ngôn ngữ trước là tiếng anh thì rep tiếng anh luôn"). Chưa có thì theo nước.
    const language = (() => {
        // Bot chưa từng trả lời hội thoại này (Sale nhắn tay) → thứ tiếng tin gần nhất của shop, rồi mới tới tiếng quen của nước (23/12/2026: khách
        // Đài Loan chat tiếng Anh bị soạn tiếng Trung). Taglish của Sale → tiếng Anh.
        const shop = [...ctx.snap.messages].reverse().find((m) => m.kind !== "customer" && m.kind !== "system" && (m.text || "").trim().length > 15)?.text;
        const d = shop ? detectLanguage(shop) : "unknown";
        const l = ctx.language || (d === "tl" ? "en" : d !== "unknown" ? d : "") || S.market_language[row.market || ""] || "en";
        return l === "vi" && !vietnameseOk ? "en" : l;
    })();
    const knowledge = ctx.focus?.approved ? `[#${SOURCE_ID}] ${ctx.focus.name} (hồ sơ sản phẩm)\n${ctx.focus.knowledge}` : "";
    const p = buildNurturePrompt({
        pageName: page.name, persona: S.persona, kind, language, maxChars: N.max_chars, knowledge, lines: chatLines(ctx.snap.messages, ctx.tz),
        customerName: firstName(row.customerName), missing: row.missing || "", localNow: ANY_TIME_KINDS.has(kind) ? "" : localTimeLabel(deps.now(), ctx.tz), addressForm: S.voice.address, emoji: S.voice.emoji,
        previous, chaseNo: chaseIdx >= 0 ? chaseIdx + 1 : undefined, chaseLast: chaseIdx >= 0 && chaseIdx === chases.length - 1, detailIcons: S.order_detail_icons,
    });
    const ai = deps.ai(page.pageId);
    const shopText = ctx.snap.messages.filter((m) => m.kind !== "customer").map((m) => m.text).join("\n");
    const customerText = ctx.snap.messages.filter((m) => m.kind === "customer").map((m) => m.text).join("\n");
    const check = (text: string) => {
        const g: GeneratedAnswer = { answer: text, parts: [text], language, usedSourceIds: [SOURCE_ID], confidence: 1, unanswered: [], imageIds: [] };
        const c = checkAnswer(g, { retrievedIds: [SOURCE_ID], sourceText: `${knowledge}\n${shopText}`, customerText, expectedLanguage: language,
            maxChars: N.max_chars, revealPhrases: S.reveal_phrases, allowSmallTalk: true, vietnameseAllowed: vietnameseOk });
        // Lệch ngôn ngữ không chặn (như câu trả lời thường) — các lỗi khác (số bịa, link lạ, lộ AI, tiếng Việt) chặn.
        return [...c.problems.filter((x) => x !== "language_mismatch"), ...(ANY_TIME_KINDS.has(kind) && DAYPART_RE.test(text) ? ["time_greeting"] : []),
            ...(tooSimilar(text, previous) ? ["too_similar"] : [])];
    };
    let text = await askJson(ai, "generate", p.system, p.user, 400, 0.6, parseNurtureMessage);
    let problems = text ? check(text) : ["empty_answer"];
    if (text && problems.length) {
        const note = [rewriteNote(problems.filter((x) => x !== "time_greeting" && x !== "too_similar"), language, N.max_chars),
            problems.includes("time_greeting") ? "Your previous message used a time-of-day greeting. Write it again with a plain hello and no mention of morning, afternoon, evening or night." : "",
            problems.includes("too_similar") ? "Your previous message was too close to one already in <sent>. Write it again with a different opening, different wording and a different angle." : ""].filter(Boolean).join("\n");
        const again = note ? await askJson(ai, "generate", `${p.system}\n${note}`, p.user, 400, 0.6, parseNurtureMessage) : null;
        if (again) { text = again; problems = check(again); }
    }
    // Giống tin trước là lỗi MỀM: đã nhờ viết lại một lần — còn giống thì vẫn gửi (mất tin nhắc còn tệ hơn).
    return { text, problems: problems.filter((x) => x !== "too_similar") };
}

async function runStep(deps: NurtureDeps, S: AiSettings, page: PageConfig, row: NurtureRow, step: PlanStep,
    ctx: { snap: ConversationSnapshot; focus: ProductFocus | null; tz: string; read: () => Promise<ConversationSnapshot>; res: ScanResult }) {
    const N = S.nurture;
    const now = deps.now();
    const log = (status: StepStatus, extra: { text?: string; detail?: string } = {}) => { row.steps.push({ step: step.step, kind: step.kind, at: now, status, ...extra }); };
    const { pageId, conversationId } = row;

    // Sale vừa bấm "Gửi ngay" → bỏ mốc tự động kế bên, khách không nhận hai tin liền.
    const manual = [...row.steps].reverse().find((x) => x.kind === "now" && x.status === "sent");
    if (manual && now - manual.at < MANUAL_GAP_MS) return log("skipped", { detail: "Sale vừa gửi tay — bỏ mốc này" });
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
    // Khách đã đồng ý tin AI đọc lại đơn (router.ts → readback.ts, 28/12/2026) → đã chốt, Sale lên đơn: không nhắn chăm nữa.
    if (state?.lastIntent === "order_confirmed") {
        Object.assign(row, { stage: "ordered", status: "stopped", stopReason: "Khách đã xác nhận đơn AI đọc lại", plan: [] });
        return log("skipped", { detail: row.stopReason || "" });
    }
    const order = await deps.store.lastSettledOrder(pageId, conversationId, now - 7 * DAY);
    if (order?.status === "created") { row.status = "stopped"; row.stopReason = "AI đã lên đơn cho khách"; return log("skipped", { detail: row.stopReason }); }
    const week = await deps.nurture.sentSince(pageId, conversationId, now - 7 * DAY);
    if (week >= N.max_per_week) return log("skipped", { detail: `đã đủ ${N.max_per_week} tin chăm trong 7 ngày` });

    const { text, problems } = await composeMessage(deps, S, page, row, step.kind, { snap: ctx.snap, focus: ctx.focus, tz: ctx.tz, language: state?.language, step });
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

// ─── Gửi tay ("Gửi ngay" ở tab Chăm khách, 23/12/2026) ───────────────
/** Vừa gửi tay thì mốc tự động trong chừng này không gửi nữa. */
const MANUAL_GAP_MS = 6 * 3600_000;
export const MANUAL_MAX_CHARS = 1000;
export type ManualResult = { ok: true; text: string; note?: string } | { ok: false; error: string };

/** Đọc TƯƠI + soát xem khách này có nhắn được lúc này không. Trả chữ (lý do) khi không. */
async function manualContext(deps: NurtureDeps, pageId: string, conversationId: string) {
    const S0 = await deps.settings();
    const page = (await deps.pages()).find((p) => p.pageId === pageId);
    if (!page || !page.enabled) return "Page đang tắt AI";
    const S = applyPageSettings(S0, page.settings, page.market);
    const N = S.nurture;
    const row = await deps.nurture.get(pageId, conversationId);
    if (!row) return "Không có khách này trong danh sách";
    const now = deps.now();
    const snap = await readSnapshot({ chat: deps.chat, store: deps.store, settings: () => S } as unknown as RouterDeps, pageId, conversationId, true, now - (N.lookback_days + 1) * DAY,
        row.convUpdatedAt ?? row.anchorAt ?? undefined);
    if (!snap.conversation) return "Không đọc được hội thoại từ Pancake — thử lại";
    const real = realMessages(snap, await deps.nurture.ownNurture(pageId, conversationId));
    const last = real[real.length - 1];
    const lastCustomer = [...real].reverse().find((m) => m.kind === "customer");
    if (!last || !lastCustomer) return "Không thấy tin của khách trong hội thoại";
    if (last.kind === "customer") return "Khách vừa nhắn, đang chờ trả lời — mở hội thoại trả lời khách";
    const tag = orderedTagHit(snap.conversation.tags || [], N.ordered_tags) || pauseTagHit(snap.conversation.tags || [], S.pause_tags);
    if (tag) return `Hội thoại có thẻ "${tag}" — không nhắn`;
    if (orderConfirmedBy(real, N.ordered_phrases) || (await deps.store.lastSettledOrder(pageId, conversationId, now - 7 * DAY))?.status === "created") return "Khách đã chốt đơn — không nhắn chăm nữa";
    if (stopRequested(real)) return "Khách đã bảo đừng nhắn nữa";
    const window = messagingWindow(now, lastCustomer.at, !!snap.conversation.adId || row.fromAd);
    if (!window) return "Đã quá khung Facebook cho nhắn (24 giờ, khách từ quảng cáo 7 ngày)";
    if (await deps.nurture.sentSince(pageId, conversationId, now - 7 * DAY) >= N.max_per_week) return `Khách đã nhận đủ ${N.max_per_week} tin chăm trong 7 ngày`;
    return { S, page, row, snap, window, lastId: last.id };
}

/** Soạn câu cho Sale xem — KHÔNG gửi, không ghi gì. */
export async function draftManual(deps: NurtureDeps, pageId: string, conversationId: string): Promise<ManualResult> {
    const c = await manualContext(deps, pageId, conversationId);
    if (typeof c === "string") return { ok: false, error: c };
    const focus = deps.focus ? await deps.focus.resolve({ pageId, pageMarket: c.page.market, adId: c.snap.conversation?.adId || null, defaultKey: c.S.product.key }).catch(() => null) : null;
    const market = focus?.country || c.page.market || null;
    const tz = (market && c.S.order_countries[market]?.timezone) || FALLBACK_TZ;
    const state = await deps.store.getConversationState(pageId, conversationId);
    const { text, problems } = await composeMessage(deps, c.S, c.page, c.row, "now", { snap: c.snap, focus, tz, language: state?.language });
    if (!text || problems.length) return { ok: false, error: "AI soạn chưa đạt — bấm Soạn câu khác, hoặc tự gõ" };
    return { ok: true, text, note: c.window === "ad" ? "Khách đã im quá 24 giờ (đến từ quảng cáo) — Facebook có thể từ chối" : undefined };
}

/** Sale bấm gửi: đúng chữ Sale đã xem / sửa. Soát lại hết ngay trước khi gửi; cùng một chữ không gửi hai lần cho một lần im. */
export async function sendManual(deps: NurtureDeps, pageId: string, conversationId: string, rawText: string, by: string): Promise<ManualResult> {
    const text = rawText.trim();
    if (!text || text.length > MANUAL_MAX_CHARS) return { ok: false, error: `Tin phải có chữ, tối đa ${MANUAL_MAX_CHARS} ký tự` };
    const release = await deps.nurture.lock(pageId, conversationId);
    if (!release) return { ok: false, error: "Bot đang xử lý hội thoại này — chờ vài giây rồi bấm lại" };
    try {
        const c = await manualContext(deps, pageId, conversationId);
        if (typeof c === "string") return { ok: false, error: c };
        // Chế độ "Thử" của Chăm khách chỉ chặn tin TỰ ĐỘNG; ở đây người bấm gửi. Page chưa gửi thật thì vẫn chặn.
        if (!canSendLive(c.S, conversationId) || !c.page.canSend) return { ok: false, error: "Page chưa bật gửi thật / chưa có token page" };
        const key = `${c.lastId}#nurture-now-${textKey(text)}`;
        if (!(await deps.store.reserveOutbox(pageId, conversationId, key, text))) return { ok: false, error: "Tin này đã bấm gửi rồi — sửa chữ nếu muốn gửi tin khác" };
        const sent = await deps.chat.sendText(pageId, conversationId, text);
        await deps.store.finishOutbox(pageId, conversationId, key, sent.ok ? "sent" : sent.ambiguous ? "unknown" : "failed", sent.messageId || null, sent.error || null);
        const row = (await deps.nurture.get(pageId, conversationId)) || c.row;
        row.steps.push({ step: 0, kind: "now", at: deps.now(), status: sent.ok ? "sent" : "failed", text, detail: sent.ok ? `gửi tay: ${by}` : truncate(sent.error || "gửi lỗi", 300) });
        await deps.nurture.save(row);
        if (sent.ok) return { ok: true, text };
        return { ok: false, error: isWindowError(sent.error) ? "Facebook không cho nhắn — ngoài khung nhắn tin" : sent.ambiguous ? "Không rõ đã gửi chưa — mở hội thoại xem trước khi gửi lại" : `Gửi lỗi: ${truncate(sent.error || "", 200)}` };
    } finally {
        await release();
    }
}

/** Khoá ngắn theo chữ (FNV-1a) — bấm đúp / bấm lại cùng chữ thì outbox chặn. */
function textKey(t: string): string {
    let h = 0x811c9dc5;
    for (const ch of compactText(t)) h = Math.imul(h ^ ch.codePointAt(0)!, 0x01000193) >>> 0;
    return h.toString(36);
}

/** Sale bấm "Dừng chăm" / "Chăm lại" (route). */
export function setManualStop(row: NurtureRow, stop: boolean, by: string): NurtureRow {
    return stop
        ? { ...row, manualStop: true, status: "stopped", stopReason: `Sale dừng chăm (${by})` }
        : { ...row, manualStop: false, status: row.plan.length && row.plan.some((p) => !row.steps.some((s) => s.step === p.step)) ? "active" : "watching", stopReason: null };
}
