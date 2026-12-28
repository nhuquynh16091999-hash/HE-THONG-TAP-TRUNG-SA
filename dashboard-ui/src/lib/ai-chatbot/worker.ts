// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — WORKER chạy trong tiến trình Next (instrumentation.ts gọi startAiChatbotWorker). Không thêm dịch vụ / Redis
// (VPS 1 GB RAM). Nhiều tiến trình cùng chạy vẫn an toàn: claim FOR UPDATE SKIP LOCKED + khoá thuê theo hội thoại.
//
//   • AI tắt (cài đặt) → chỉ đọc cài đặt mỗi 15 giây, KHÔNG gọi Pancake / AI / POS.
//   • Poller: page bật AI, mỗi poll_interval_seconds → hội thoại có tin khách mới → job.
//   • Job: khoá hội thoại → router.processTurn → xong / chờ / thử lại (giãn dần) / hỏng.
//   • Nhắc khách im (followup.ts) + trả lời bình luận (comments.ts) của page bật Chatbot Sỹ Anh.
//   • Hàng chờ sale: thấy Sale đã trả lời trong Pancake → tự đóng việc; nhận việc mà bỏ quên → trả lại cho AI.
//   • Mỗi phút: job treo quá hạn → về chờ. Mỗi 6 giờ: dọn sổ vận hành. Mỗi kb_sync_hours: đồng bộ sản phẩm POS.
// Tắt hẳn worker trong một tiến trình: TALPHA_AI_WORKER=0.
// ═══════════════════════════════════════════════════════════════════
import os from "os";
import { processTurn } from "./router";
import { loadSettings, routerDeps, runtime, sendOpsAlert, syncPageTokens } from "./runtime";
import { conversationsNeedingCheck, freshForQueue, PancakeError } from "./pancake-client";
import { pageErrorCode } from "./page-policy";
import { escapeHtml } from "./text";
import type { Job } from "./store-pg";
import { runFollowup } from "./followup";
import { createCommentStore, dueFollowups } from "./store-followups";
import { runComments, type CommentMemo } from "./comments";
import { applyPageSettings } from "./page-settings";
import { autoCloseSaleItem, closeStaleClaims, openItemsOfPage } from "./store-sale-queue";
import { lastSentByPage } from "./pancake-parse";
import { query } from "@/lib/db";
import type { AiSettings } from "./settings";

const CONCURRENCY = 2;
/** Hạn thuê job + khoá hội thoại; gia hạn mỗi 60 giây khi đang chạy. */
const LEASE_SECONDS = 180;
/** Số trang (60 hội thoại / trang) tối đa mỗi lượt quét một page. */
const POLL_MAX_PAGES = 10;
/** Số page quét song song (giới hạn Pancake 5 lượt / giây / page — tính riêng từng page). */
const POLL_PARALLEL = 4;
/** Tự đọc token page (page mới nối Pancake / token đổi) mỗi chừng này. */
const TOKEN_SYNC_MS = 30 * 60_000;
/** Đơn AI ở "đang tạo" quá chừng này mà router chưa tự xử lý (hạn của router: 5 phút — order-step.ts) → worker ghi "không rõ". */
const ORDER_SWEEP_MS = 10 * 60_000;
const SLOT = Symbol.for("talpha.aiChatbotWorker");
/** Hội thoại đã đưa vào hàng chờ: mã → updated_at lúc đưa (pancake-client.ts → freshForQueue). Mất khi khởi động lại — xếp lại một lần. */
const queuedAt = new Map<string, { u: string; at: number }>();
// Mã worker giữ trên globalThis: Next nạp module này ở nhiều bundle (instrumentation, route) — mỗi bản tự sinh mã là
// khoá thuê do bản này lấy, bản kia không nhả được.
const ID_SLOT = Symbol.for("talpha.aiChatbotWorkerId");
const gid = globalThis as unknown as { [ID_SLOT]?: string };
const WORKER_ID = gid[ID_SLOT] ??= `${os.hostname()}:${process.pid}:${Math.random().toString(36).slice(2, 8)}`;

type State = {
    started: boolean; stopping: boolean; lastRecover: number; lastCleanup: number; lastKbSync: number; lastTokenSync?: number; lastKbFirstCheck?: number;
    /** Lần học kiến thức từ tin nhắn Pancake gần nhất (kb-chat-sync.ts) + lúc worker khởi động (học lần đầu sau 10 phút). */
    lastChatKb?: number; startedAt?: number;
    /** Lần tìm khách tới giờ nhắc gần nhất. */
    lastFollowupScan?: number;
    /** Lần quét bình luận gần nhất của từng page. */
    lastCommentScan?: Map<string, number>;
    /** Lần quét đơn AI kẹt ở bước tạo · lần kiểm dữ liệu mã bưu chính gần nhất. */
    lastOrderSweep?: number; lastPostalCheck?: number;
    /** Lần quét Chăm khách gần nhất (nurture-pg.ts) · Điền đơn POS (pos-fill-pg.ts). */
    lastNurture?: number; lastPosFill?: number;
    lastPoll: Map<string, number>; active: number; lastTickAt: number; lastError: string | null; processed: number;
};
const g = globalThis as unknown as { [SLOT]?: State };

export function workerStatus() {
    const s = g[SLOT];
    return s ? { id: WORKER_ID, started: s.started, active: s.active, last_tick_at: s.lastTickAt ? new Date(s.lastTickAt).toISOString() : null,
        last_error: s.lastError, processed: s.processed } : { id: WORKER_ID, started: false };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function startAiChatbotWorker() {
    if (process.env.TALPHA_AI_WORKER === "0") { console.log("[ai-chatbot] worker tắt (TALPHA_AI_WORKER=0)"); return; }
    if (g[SLOT]?.started) return;
    g[SLOT] = { started: true, stopping: false, lastRecover: 0, lastCleanup: 0, lastKbSync: Date.now(), lastPoll: new Map(),
        active: 0, lastTickAt: 0, lastError: null, processed: 0, startedAt: Date.now() };
    console.log(`[ai-chatbot] worker ${WORKER_ID} chạy`);
    void loop();
}

async function loop() {
    const st = g[SLOT]!;
    // Chờ server dựng xong (khoá kết nối nạp ở instrumentation).
    await sleep(5000);
    while (!st.stopping) {
        let busy = false;
        try {
            st.lastTickAt = Date.now();
            const S = await loadSettings();
            if (!S.enabled) { await sleep(15_000); continue; }
            await housekeeping(S, st);
            if (S.poll_enabled) await pollDue(S, st);
            await scanFollowups(st);
            if (S.poll_enabled) await scanComments(S, st);
            busy = await drain(S, st);
            st.lastError = null;
        } catch (e) {
            st.lastError = errText(e);
            // Bảng chưa có (chưa migrate) → nghỉ lâu, đừng ghi log dồn dập.
            const missing = /relation .* does not exist/i.test(st.lastError);
            console.error("[ai-chatbot] worker lỗi:", st.lastError);
            await sleep(missing ? 300_000 : 10_000);
            continue;
        }
        await sleep(busy ? 500 : 2000);
    }
}

async function housekeeping(S: AiSettings, st: State) {
    const rt = runtime();
    const now = Date.now();
    if (now - st.lastRecover > 60_000) {
        st.lastRecover = now;
        const n = await rt.pg.queue.recoverStuck();
        if (n) console.log(`[ai-chatbot] ${n} job treo quá hạn → về hàng chờ`);
        const stale = await closeStaleClaims(query, now, S.claim_stale_hours).catch((e) => { console.error("[ai-chatbot] hàng chờ sale:", errText(e)); return 0; });
        if (stale) console.log(`[ai-chatbot] ${stale} việc Sale nhận rồi bỏ quên > ${S.claim_stale_hours} giờ → trả hội thoại cho AI`);
    }
    if (now - st.lastCleanup > 6 * 3600_000) {
        st.lastCleanup = now;
        await rt.pg.queue.cleanup().catch((e) => console.error("[ai-chatbot] dọn sổ lỗi:", errText(e)));
    }
    if (S.kb_sync_hours > 0 && now - st.lastKbSync > S.kb_sync_hours * 3600_000) {
        st.lastKbSync = now;
        void import("./kb-sync").then((m) => m.syncPosKnowledge("lịch đồng bộ")).catch((e) => console.error("[ai-chatbot] đồng bộ KB lỗi:", errText(e)));
    } else if (S.kb_sync_hours > 0 && now - (st.lastKbFirstCheck || 0) > 3600_000) {
        // Shop POS MỚI (thêm ở /admin → Thị trường) chưa có sản phẩm nào trong kiến thức → đồng bộ ngay, không chờ lịch.
        st.lastKbFirstCheck = now;
        void import("./kb-sync").then(async (m) => {
            if (await m.hasUnsyncedShop()) { st.lastKbSync = Date.now(); await m.syncPosKnowledge("shop POS mới"); }
        }).catch((e) => console.error("[ai-chatbot] kiểm shop POS mới lỗi:", errText(e)));
    }
    // Học kiến thức từ tin mẫu Pancake (28/11/2026): lần đầu 10 phút sau khi worker chạy (khỏi dồn lúc deploy), rồi mỗi
    // chat_kb_hours giờ. Mẫu không đổi thì không gọi AI (kb-chat-sync.ts) — lượt lặp gần như không tốn tiền.
    if (S.chat_kb_hours > 0 && now - (st.startedAt || 0) > 10 * 60_000 && now - (st.lastChatKb || 0) > S.chat_kb_hours * 3600_000) {
        st.lastChatKb = now;
        void import("./kb-chat-sync").then((m) => m.syncChatKnowledge("lịch học tin nhắn"))
            .catch((e) => console.error("[ai-chatbot] học tin nhắn Pancake lỗi:", errText(e)));
    }
    // Đơn AI kẹt ở bước tạo mà không lượt nào quay lại xử lý (khách không nhắn nữa, lượt chạy lại bị bỏ vì ngoài giờ / tag Sale) →
    // ghi "không rõ" + báo người vận hành: POS có thể ĐÃ có đơn — tìm theo SĐT trước khi tạo tay.
    if (now - (st.lastOrderSweep || 0) > 60_000) {
        st.lastOrderSweep = now;
        const stuck = await rt.pg.store.recoverStuckOrders(ORDER_SWEEP_MS).catch((e) => { console.error("[ai-chatbot] quét đơn kẹt lỗi:", errText(e)); return []; });
        if (stuck.length) {
            console.log(`[ai-chatbot] ${stuck.length} đơn AI kẹt ở bước tạo → ghi "không rõ"`);
            void sendOpsAlert(`⚠️ <b>AI lên đơn</b>: ${stuck.length} đơn kẹt ở bước tạo đơn POS (tiến trình dừng giữa chừng) — <b>không rõ POS đã tạo chưa</b>. `
                + `Tìm đơn theo SĐT trên POS trước khi tạo tay.\n${stuck.slice(0, 5).map((o) => `• page ${escapeHtml(o.pageId)} · hội thoại ${escapeHtml(o.conversationId)}`).join("\n")}`);
        }
    }
    // Mã bưu chính (AI lên đơn tự tra từ địa chỉ): chưa có dữ liệu / đã cũ → tự tải file của bưu điện (chạy nền, mỗi giờ kiểm một lần).
    if (Object.keys(S.postal_sources).length && now - (st.lastPostalCheck || 0) > 3600_000) {
        st.lastPostalCheck = now;
        void import("./postal-store").then(async (m) => {
            for (const country of await m.postalDue(S.postal_sources)) await m.loadPostalCodes(country, S.postal_sources[country], "lịch tự nạp").catch(() => {});
        }).catch((e) => console.error("[ai-chatbot] kiểm mã bưu chính lỗi:", errText(e)));
    }
    // Chăm khách (22/12/2026, nurture-run.ts): mỗi nurture.scan_minutes — chấm hội thoại đã yên, gửi tin tối / sáng theo giờ của khách.
    // Chạy nền (không chặn job trả lời); page chưa bật Chăm khách thì vòng quét không gọi Pancake / AI.
    if (now - (st.lastNurture || 0) > S.nurture.scan_minutes * 60_000 && now - (st.startedAt || 0) > 2 * 60_000) {
        st.lastNurture = now;
        void import("./nurture-pg").then((m) => m.nurtureScanNow()).catch((e) => console.error("[ai-chatbot] chăm khách lỗi:", errText(e)));
    }
    // Điền đơn POS tạo từ chat (22/12/2026, pos-fill-run.ts): mỗi pos_fill.scan_minutes — đơn "Mới" chưa có địa chỉ của page đã bật.
    if (now - (st.lastPosFill || 0) > S.pos_fill.scan_minutes * 60_000 && now - (st.startedAt || 0) > 2 * 60_000) {
        st.lastPosFill = now;
        void import("./pos-fill-pg").then((m) => m.posFillScanNow()).catch((e) => console.error("[ai-chatbot] điền đơn POS lỗi:", errText(e)));
    }
    // Token page: page mới nối Pancake / token đổi → tự đọc (không cần bấm, không cấu hình từng page).
    if (now - (st.lastTokenSync || 0) > TOKEN_SYNC_MS) {
        st.lastTokenSync = now;
        void syncPageTokens().catch((e) => console.error("[ai-chatbot] đọc token page lỗi:", errText(e)));
    }
}

const FOLLOWUP_SCAN_MS = 30_000;

/** Khách tới giờ nhắc → job của hội thoại (runJob: trả lời tin mới trước, không có gì mới thì nhắc). */
async function scanFollowups(st: State) {
    const now = Date.now();
    if (now - (st.lastFollowupScan || 0) < FOLLOWUP_SCAN_MS) return;
    st.lastFollowupScan = now;
    try {
        const q = runtime().pg.queue;
        const due = await dueFollowups(query, (await q.enabledPages()).map((p) => p.pageId));
        for (const d of due) await q.enqueue(d.page_id, d.conversation_id, "followup", now);
    } catch (e) {
        console.error("[ai-chatbot] tìm khách tới giờ nhắc lỗi:", errText(e));
    }
}

const COMMENT_SCAN_MS = 60_000;
/** Lần quét đầu sau khi khởi động lùi lại chừng này (sổ ai_bot_comments chặn trả lời trùng). */
const COMMENT_BACK_MS = 2 * 3600_000;
const commentMemo: CommentMemo = new Map();

/** Bình luận mới của page bật "Trả lời bình luận" (comments.ts). Lỗi một page không chặn page khác. */
async function scanComments(S: AiSettings, st: State) {
    const rt = runtime();
    const last = st.lastCommentScan ??= new Map();
    const now = Date.now();
    for (const p of await rt.pg.queue.enabledPages()) {
        const prev = last.get(p.pageId) || 0;
        if (now - prev < COMMENT_SCAN_MS) continue;
        last.set(p.pageId, now);
        const page = await rt.pg.store.getPage(p.pageId);
        if (!page?.canSend) continue;
        const cfg = applyPageSettings(S, page.settings, page.market);
        if (!cfg.takeover.comments) continue;
        try {
            await runComments(p.pageId, cfg, prev ? prev - 2 * 60_000 : now - COMMENT_BACK_MS,
                { chat: rt.pancake, store: createCommentStore(query), now: () => Date.now(), log: (m) => console.log(m) }, commentMemo);
        } catch (e) {
            console.error(`[ai-chatbot] quét bình luận page ${p.pageId} lỗi:`, errText(e));
        }
    }
}

/**
 * Quét page ĐANG CHẠY (luật page tự động) tới lượt, song song POLL_PARALLEL page: hội thoại cập nhật từ mốc lần trước (lùi
 * 60 s cho chắc) có lượt cuối KHÔNG phải page → job. Lỗi CỦA PAGE (die / hết gói / mất quyền / token hỏng) → ghi sức khoẻ
 * (page tự nghỉ page_error_backoff_minutes rồi thử lại), báo Telegram 1 lần / ngày, token hỏng thì đọc lại token.
 */
async function pollDue(S: AiSettings, st: State) {
    const rt = runtime();
    const now = Date.now();
    const due = (await rt.pg.queue.enabledPages()).filter((p) => now - (st.lastPoll.get(p.pageId) || 0) >= S.poll_interval_seconds * 1000);
    for (const p of due) st.lastPoll.set(p.pageId, now);
    let i = 0;
    const lane = async () => { while (i < due.length) await pollPage(S, due[i++], now); };
    await Promise.all(Array.from({ length: Math.min(POLL_PARALLEL, due.length) }, lane));
}

async function pollPage(S: AiSettings, p: { pageId: string; name: string; pollCursor: number | null }, now: number) {
    const rt = runtime();
    try {
        const floor = now - S.max_turn_age_minutes * 60_000;
        const since = Math.floor(Math.max(floor, (p.pollCursor || floor) - 60_000) / 1000);
        // Lật trang (60 / lượt) tới hết hội thoại cập nhật từ mốc — không bỏ sót hội thoại đứng sau vị trí 60.
        const rows = await rt.pancake.listRecentConversations(p.pageId, since, Math.floor(now / 1000) + 60, POLL_MAX_PAGES);
        let cursor: number | null = null;
        for (const c of freshForQueue(conversationsNeedingCheck(rows, p.pageId), queuedAt, now)) {
            const id = await rt.pg.queue.enqueue(p.pageId, c.id, "poll", now);
            if (id !== null && c.updatedAt) queuedAt.set(c.id, { u: c.updatedAt, at: now });
        }
        for (const r of rows) {
            const t = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(String(r.updated_at)) ? String(r.updated_at) : `${r.updated_at}Z`);
            if (!Number.isNaN(t)) cursor = Math.max(cursor ?? 0, t);
        }
        await rt.pg.queue.savePoll(p.pageId, cursor, null);
        await rt.pg.queue.setPageHealth(p.pageId, true, null, null);
        await closeAnsweredItems(p.pageId, rows).catch((e) => console.error("[ai-chatbot] hàng chờ sale:", errText(e)));
    } catch (e) {
        const msg = errText(e);
        await rt.pg.queue.savePoll(p.pageId, null, msg).catch(() => {});
        const code = pageErrorCode(msg, e instanceof PancakeError ? e.code : null);
        if (!code) return;                                    // lỗi mạng tạm thời — lượt sau quét lại
        if (code === "token") void syncPageTokens("token hỏng", 5 * 60_000).catch(() => {});
        const alert = await rt.pg.queue.setPageHealth(p.pageId, false, code, msg).catch(() => false);
        if (alert && await sendOpsAlert(`⚠️ <b>AI Chatbot: page tạm nghỉ</b>\n📄 ${escapeHtml(p.name)} (<code>${escapeHtml(p.pageId)}</code>)\n` +
            `Lỗi: ${escapeHtml(msg.slice(0, 300))}\nAI tự thử lại sau ${S.page_error_backoff_minutes} phút — page die / hết gói thì không cần làm gì.`)) {
            await rt.pg.queue.markAlerted(p.pageId).catch(() => {});
        }
    }
}

/** Hội thoại đã soát ở mốc cập nhật này rồi (khỏi đọc lại khi chưa có gì mới). */
const checkedAt = new Map<string, string>();

/** Việc đang chờ mà sale đã trả lời thẳng trong Pancake (tin cuối là NGƯỜI của page, sau lúc vào hàng chờ) → tự đóng. */
async function closeAnsweredItems(pageId: string, rows: Record<string, any>[]) {
    const open = await openItemsOfPage(query, pageId);
    if (!open.length) return;
    const byId = new Map(rows.map((r) => [String(r.id), r]));
    for (const it of open) {
        const row = byId.get(it.conversation_id);
        if (!row || lastSentByPage(row, pageId) !== true) continue;
        const key = `${pageId}|${it.conversation_id}`, stamp = String(row.updated_at || "");
        if (checkedAt.get(key) === stamp) continue;
        if (checkedAt.size > 5000) checkedAt.clear();
        checkedAt.set(key, stamp);
        const since = Date.parse(it.created_at);
        const snap = await runtime().pancake.fetchConversation(pageId, it.conversation_id, { fresh: false, sinceMs: since });
        if (snap.messages.some((m) => m.kind === "human" && m.at > since)) await autoCloseSaleItem(query, it.id);
    }
}

/** Nhận job tới hạn, chạy song song tối đa CONCURRENCY. Trả true nếu đã làm được việc (vòng sau nhanh hơn). */
async function drain(S: AiSettings, st: State): Promise<boolean> {
    const rt = runtime();
    const running: Promise<unknown>[] = [];
    let did = false;
    while (st.active < CONCURRENCY) {
        // Mã khoá RIÊNG cho lượt nhận này: hai job cùng tiến trình không "lấy lại" được khoá của nhau.
        const job = await rt.pg.queue.claim(`${WORKER_ID}:${Math.random().toString(36).slice(2, 10)}`, LEASE_SECONDS);
        if (!job) break;
        did = true;
        st.active++;
        running.push(runJob(job, S).finally(() => { st.active--; st.processed++; }));
    }
    await Promise.all(running);
    return did;
}

/** Chạy một job đã nhận: khoá hội thoại (mã của job), gia hạn thuê mỗi phút khi AI / Pancake chậm, router, ghi kết quả. */
export async function runJob(job: Job, S: AiSettings): Promise<string> {
    const rt = runtime();
    const q = rt.pg.queue;
    const token = job.lockedBy || `${WORKER_ID}:${job.id}`;
    if (!(await q.acquireLock(job.pageId, job.conversationId, token, LEASE_SECONDS))) {
        await q.requeue(job, Date.now() + 5000, "conversation_locked", false);
        return "conversation_locked";
    }
    const renew = setInterval(() => { void q.renewLease(job, LEASE_SECONDS).catch(() => {}); }, 60_000);
    try {
        const out = await processTurn({ jobId: job.id, pageId: job.pageId, conversationId: job.conversationId, attempt: job.attempts, source: job.source || "" }, routerDeps(job.pageId));
        switch (out.kind) {
            case "done":
                await q.finish(job, "done", `${out.decision}:${out.reason}`, out.runId, null);
                return `${out.decision}:${out.reason}`;
            case "noop": {
                // Lượt khách đã xử lý xong từ trước → tới giờ nhắc thì nhắc (cùng khoá hội thoại, không chạy chồng với câu trả lời).
                const fu = out.reason.startsWith("already_decided") ? await runFollowup({ jobId: job.id, pageId: job.pageId, conversationId: job.conversationId }, routerDeps(job.pageId)) : null;
                const result = fu && fu.kind !== "none" ? `followup:${fu.kind}:${fu.reason}` : out.reason;
                await q.finish(job, "done", result, null, null);
                return result;
            }
            case "requeue":
                await q.requeue(job, out.runAfter, out.reason, false);
                return `requeue:${out.reason}`;
            case "retry":
                return await retryOrFail(job, S, out.reason, out.error);
        }
    } catch (e) {
        return await retryOrFail(job, S, "internal_error", errText(e));
    } finally {
        clearInterval(renew);
        await q.releaseLock(job.pageId, job.conversationId, token).catch(() => {});
    }
}

async function retryOrFail(job: Job, S: AiSettings, reason: string, error: string): Promise<string> {
    const rt = runtime();
    const q = rt.pg.queue;
    if (job.attempts >= S.max_attempts) {
        // Hết lượt thử mà vẫn không đọc được hội thoại → KHÔNG gửi gì (an toàn). Ghi một lượt 'error' vào nhật ký (khoá lượt
        // = "job:<id>" — không biết tin nào của khách) để Tổng quan / Nhật ký thấy, rồi job 'failed'.
        const page = await rt.pg.store.getPage(job.pageId).catch(() => null);
        const runId = await rt.pg.store.insertRun({
            jobId: job.id, pageId: job.pageId, conversationId: job.conversationId, turnMessageId: `job:${job.id}`, market: page?.market ?? null,
            customerText: "", language: null, intent: null, classification: null, retrieved: [], answer: null, decision: "error",
            reason: `job_failed:${reason}`.slice(0, 200), provider: null, model: null, inputTokens: 0, outputTokens: 0, costUsd: 0,
            confidence: null, durationMs: 0, sentMessageId: null, tagStatus: null, mode: S.mode,
            trace: [{ step: "job", ok: false, detail: `${job.attempts} lần thử: ${error}`.slice(0, 500) }],
        }).catch(() => null);
        await q.finish(job, "failed", reason, runId, error);
        console.error(`[ai-chatbot] job ${job.id} hỏng sau ${job.attempts} lần: ${reason} — ${error}`);
        return `failed:${reason}`;
    }
    const backoff = Math.min(300_000, 15_000 * Math.pow(2, job.attempts - 1));
    await q.requeue(job, Date.now() + backoff, reason, true, error);
    return `retry:${reason}`;
}

/** Một vòng làm việc ngay (nút "Chạy ngay" ở AI Settings / route worker): quét page tới lượt + xử lý job tới hạn. */
export async function tickOnce(): Promise<{ enabled: boolean; processed: boolean }> {
    if (!g[SLOT]) g[SLOT] = { started: false, stopping: false, lastRecover: 0, lastCleanup: Date.now(), lastKbSync: Date.now(),
        lastPoll: new Map(), active: 0, lastTickAt: 0, lastError: null, processed: 0 };
    const st = g[SLOT]!;
    const S = await loadSettings(true);
    if (!S.enabled) return { enabled: false, processed: false };
    st.lastPoll.clear();
    await housekeeping(S, st);
    if (S.poll_enabled) await pollDue(S, st);
    st.lastFollowupScan = 0;
    await scanFollowups(st);
    st.lastCommentScan?.clear();
    if (S.poll_enabled) await scanComments(S, st);
    return { enabled: true, processed: await drain(S, st) };
}

/** Nút "Xử lý ngay" / webhook: đưa hội thoại vào hàng chờ chạy ngay. */
export async function enqueueConversation(pageId: string, conversationId: string, source: string): Promise<number | null> {
    return runtime().pg.queue.enqueue(pageId, conversationId, source, Date.now());
}
