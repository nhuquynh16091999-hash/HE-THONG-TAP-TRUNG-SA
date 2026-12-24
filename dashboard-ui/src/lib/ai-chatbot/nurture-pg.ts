// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — Chăm khách: ráp cổng THẬT cho nurture-run.ts (Postgres, Pancake, AI, món theo camp). Worker gọi mỗi nurture.scan_minutes.
// Chỉ chạy trong tiến trình Next — không vào bản build test.
// ═══════════════════════════════════════════════════════════════════
import os from "os";
import { query } from "@/lib/db";
import { aiPort, cachedSettings, loadSettings, runtime } from "./runtime";
import { createPgFocus } from "./focus-pg";
import { createNurtureStore } from "./store-nurture";
import { draftManual, runNurtureScan, sendManual, type NurtureDeps, type ScanResult } from "./nurture-run";

/** Hạn khoá hội thoại khi gửi tin chăm (cùng bảng khoá với job trả lời). */
const LEASE_SECONDS = 120;

let running: Promise<ScanResult> | null = null;
/** Hội thoại đã đọc mà không có gì để chăm (xem NurtureDeps.memo) — giữ qua các vòng, quá MEMO_MAX dòng thì làm lại từ đầu. */
const memo = new Map<string, number>();
const MEMO_MAX = 20_000;

/** Cổng thật của Chăm khách — dùng chung cho vòng quét và nút "Gửi ngay". */
function liveDeps(): NurtureDeps {
    const rt = runtime();
    const nurture = createNurtureStore(query, async (pageId, conversationId) => {
        const token = `nurture:${os.hostname()}:${process.pid}:${Math.random().toString(36).slice(2, 8)}`;
        if (!(await rt.pg.queue.acquireLock(pageId, conversationId, token, LEASE_SECONDS))) return null;
        return async () => { await rt.pg.queue.releaseLock(pageId, conversationId, token).catch(() => {}); };
    });
    return {
        store: rt.pg.store, nurture, chat: rt.pancake,
        ai: (pageId) => aiPort(() => cachedSettings(), { pageId, purposeOverride: "nurture" }),
        focus: createPgFocus(),
        now: () => Date.now(),
        settings: () => loadSettings(true),
        pages: async () => (await rt.pg.queue.enabledPages()).map((p) => ({
            pageId: p.pageId, name: p.name, market: p.market, enabled: p.enabled, canSend: p.hasPageToken, settings: p.settings,
        })),
        log: (m) => console.log(m),
        memo,
    };
}

/** "Gửi ngay": soạn câu cho Sale xem (không gửi). */
export const nurtureDraft = (pageId: string, conversationId: string) => draftManual(liveDeps(), pageId, conversationId);
/** "Gửi ngay": Sale đã xem và bấm gửi. */
export const nurtureSend = (pageId: string, conversationId: string, text: string, by: string) => sendManual(liveDeps(), pageId, conversationId, text, by);

/** Một vòng quét Chăm khách. Đang có vòng chạy thì trả vòng đó (không chạy chồng). */
export function nurtureScanNow(): Promise<ScanResult> {
    if (running) return running;
    if (memo.size > MEMO_MAX) memo.clear();
    running = runNurtureScan(liveDeps()).finally(() => { running = null; });
    return running;
}
