// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — chạy thử MỘT lượt khách trên hội thoại giả (trang "Chạy thử" + "Bộ câu hỏi mẫu"). Chạy ĐỦ quy trình Router
// (phân loại, truy xuất, sinh câu trả lời, soát căn cứ, độ tin cậy, chọn ảnh) với kiến thức + ảnh + cài đặt RIÊNG của page
// thật — KHÔNG đọc / gửi Pancake, KHÔNG ghi nhật ký / Learning (kho trong bộ nhớ). Có gọi AI thật (tính tiền,
// ghi ai_bot_provider_calls purpose = sandbox, tính chung trần chi phí).
// Luôn chế độ thử (page đặt gửi thật cũng không gửi), bỏ qua giờ làm việc, không chờ debounce / ân hạn POS.
// Telegram: mặc định KHÔNG gửi. Người dùng tích "Gửi Telegram thật khi chuyển Sale" (`telegram: true`, 29/11/2026 — chỉ tab Chạy
// thử, Bộ câu hỏi mẫu không bao giờ) thì báo THẬT vào Chat ID ở Cài đặt AI, gắn nhãn CHẠY THỬ — để xem tin báo trông thế nào khi
// chưa có khách thật (máy local không nhận tin khách). Không cần ô "Bật báo Telegram" / "Báo cả ở chế độ shadow": tích ở đây là đủ.
// ═══════════════════════════════════════════════════════════════════
import { query } from "@/lib/db";
import { applyPageSettings, handoffText } from "./page-settings";
import { handoffApplies } from "./router-support";
import { detectLanguage } from "./text";
import { analyzeTurn } from "./pos-detect";
import { composeFollowup } from "./followup";
import { processTurn } from "./router";
import { MemoryStore } from "./memory-store";
import type { ChatMessage, ChatPort, NotifierPort } from "./types";
import { addressLookupPort, aiPort, loadSettings, posPort, postalPort, runtime, telegramNotifier } from "./runtime";
import { createPgFocus } from "./focus-pg";
import { ADDRESS_PARTS, newDraft, type OrderDraft } from "./order-rules";
import { readbackTitles } from "./readback";

/** Đơn nháp trình duyệt gửi lại (chạy thử) → chỉ giữ trường đúng kiểu. Không ảnh hưởng gì thật: chạy thử không tạo đơn, không gửi tin. */
function cleanDraft(raw: unknown, pageId: string, market: string | null): OrderDraft {
    const d = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>;
    const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
    const address: OrderDraft["address"] = {};
    for (const k of [...ADDRESS_PARTS, "province_en"] as const) { const v = str(d.address?.[k], 200); if (v) address[k] = v; }
    return {
        ...newDraft(pageId, "sandbox", market),
        status: d.status === "confirming" ? "confirming" : "collecting",
        items: (Array.isArray(d.items) ? d.items : []).filter((it: any) => it && typeof it.variationId === "string" && Number.isInteger(it.quantity) && it.quantity >= 1 && it.quantity <= 99)
            .slice(0, 10).map((it: any) => ({ variationId: it.variationId.slice(0, 80), quantity: it.quantity })),
        wanted: str(d.wanted, 200), name: str(d.name, 80), phone: str(d.phone, 20), address,
        issues: (Array.isArray(d.issues) ? d.issues : []).map((x: unknown) => String(x).slice(0, 200)).slice(0, 5),
        issueRounds: Math.max(0, Math.min(10, Number(d.issueRounds) || 0)),
        language: str(d.language, 8),
        geo: d.geo && typeof d.geo.province_id === "string" ? { province_id: d.geo.province_id.slice(0, 40) } : null,
        // Bản đọc lại của lượt trước (chạy thử: không gửi thật, `live` luôn false) — để lượt "ok" kế tiếp khớp đúng bản đó.
        confirm: d.confirm && typeof d.confirm.text === "string" && typeof d.confirm.hash === "string"
            ? { messageId: null, text: d.confirm.text.slice(0, 4000), hash: d.confirm.hash.slice(0, 80), live: false, at: Date.now() } : null,
        postalSource: d.postalSource === "customer" || d.postalSource === "lookup" ? d.postalSource : null,
        asked: (Array.isArray(d.asked) ? d.asked : []).map((x: unknown) => String(x).slice(0, 200)).slice(0, 40),
        turns: Math.max(0, Math.min(100, Number(d.turns) || 0)),
    };
}
export type SandboxMessage = { from: "customer" | "page"; text: string };

export type SandboxResult = {
    outcome: string; decision: string | null; reason: string | null; answer: string | null; confidence: number | null;
    classification: unknown; retrieved: { id: number; title: string; score: number; stale: boolean }[];
    images: { id: number; kind: string; title: string }[];
    /** Chuyển Sale: câu CHỜ khách sẽ nhận khi page ở chế độ gửi thật (null = lý do này không gửi / page tắt câu chờ). */
    handoff_preview: string | null;
    /** AI lên đơn: đơn nháp sau lượt này — trình duyệt gửi lại ở lượt sau (chạy thử không lưu kho). null = không có đơn dở. */
    order_draft: OrderDraft | null;
    /** Đơn đã "tạo" ở lượt này (chạy thử KHÔNG tạo đơn POS thật). */
    order_simulated: boolean;
    /** Khách xác nhận xong nhưng page chưa cấu hình đủ sản phẩm / giá → khi gửi thật AI KHÔNG tạo đơn POS mà gửi Sale lên đơn tay. Lý do. */
    order_manual: string | null;
    /** Trí nhớ để trình duyệt gửi lại ở lượt sau. */
    objection_rounds: number; last_products: number[];
    /** Việc đã vào Hàng chờ sale nếu đây là khách thật. */
    sale_queue: { reason: string; note: string | null } | null;
    /** Chỉ khi người dùng tích gửi Telegram VÀ lượt này có báo Sale. null = không tích / không có gì để báo. */
    telegram: { sent: boolean; error: string | null } | null;
    tokens: number; cost_usd: number; trace: { step: string; ok: boolean; detail?: string }[]; learning: string[]; kb_size: number;
};

export async function runSandbox(o: { pageId: string; market: string | null; pageName: string; messages: SandboxMessage[]; firstTurn?: boolean;
    orderDraft?: OrderDraft | null; objectionRounds?: number; lastProducts?: number[]; telegram?: boolean }): Promise<SandboxResult> {
    const base = await loadSettings(true);
    const sendTelegram = o.telegram === true;
    const S = { ...base, enabled: true, mode: "shadow" as const, debounce_seconds: 0, pos_grace_seconds: 0, ad_marker_wait_seconds: 0, escalation_pause_minutes: 0,
        telegram: { ...base.telegram, enabled: sendTelegram, notify_in_shadow: sendTelegram }, max_turn_age_minutes: 1440 };
    const notifier: NotifierPort | null = sendTelegram ? { notify: (p) => telegramNotifier(() => S).notify({ ...p, mode: "sandbox" }) } : null;
    const now = Date.now();
    const pid = o.pageId || "sandbox";
    const rt = runtime();
    // Cài đặt riêng của page (giọng, chủ đề cấm, ảnh…) — trừ chế độ (luôn thử) và giờ làm việc (chạy thử lúc nào cũng được).
    let pageSettings: Record<string, unknown> = {};
    if (o.pageId) {
        const [r] = await query<{ settings: Record<string, unknown> | null }>(`SELECT settings FROM ai_bot_pages WHERE page_id = @pageId`, { pageId: o.pageId });
        pageSettings = r?.settings && typeof r.settings === "object" ? r.settings : {};
    }
    const ah = pageSettings.active_hours && typeof pageSettings.active_hours === "object" ? pageSettings.active_hours as Record<string, unknown> : null;
    const sandboxSettings = { ...pageSettings, mode: "shadow", live_test_conversations: [], ...(ah ? { active_hours: { ...ah, enabled: false } } : {}) };

    const store = new MemoryStore(() => now);
    store.pages.set(pid, { pageId: pid, name: o.pageName, market: o.market, enabled: true, canSend: false, settings: sandboxSettings });
    store.rules = await rt.pg.store.listPosRules(pid);
    store.kb = await rt.pg.store.knowledgeCandidates({ pageId: pid, market: o.market });
    if (o.pageId) store.images = await rt.pg.store.pageImages(pid);
    store.costSince = (since: number) => rt.pg.store.costSince(since);
    if (o.orderDraft && typeof o.orderDraft === "object") store.seedOrder({ ...cleanDraft(o.orderDraft, pid, o.market), id: 1, updatedAt: now });
    // Trí nhớ giữa các lượt thử (máy chủ không lưu — trình duyệt giữ rồi gửi lại): đã thuyết phục mấy lượt, đang bàn sản phẩm nào.
    store.objectionRounds = Math.max(0, Math.min(10, Number(o.objectionRounds) || 0));
    const lastProducts = (o.lastProducts || []).map(Number).filter(Number.isInteger).slice(0, 10);
    // Tin cuối phía page là tin ĐỌC LẠI ĐƠN (readback.ts) → hội thoại đang chờ khách xác nhận, như máy thật nhớ ở trạng thái hội thoại.
    const lastPage = [...o.messages].reverse().find((m) => m.from === "page");
    const readbackWaiting = !!lastPage && readbackTitles(S.order_readback).some((t) => String(lastPage.text).includes(t));
    if (lastProducts.length || readbackWaiting) {
        await store.saveConversationState({ pageId: pid, conversationId: "sandbox", pausedUntil: null, pausedReason: null, language: null,
            lastProducts, lastIntent: readbackWaiting ? "order_readback" : null, lastAiReplyAt: now - 120_000 });
    }
    // Tin phía page trong hội thoại thử = câu AI đã trả lời ở lượt trước (ai_self) — gắn "human" thì router tưởng Sale vừa nhắn
    // và im (sale_active), không thử được câu hỏi nối.
    const messages: ChatMessage[] = o.messages.map((m, i) => ({
        id: `sb${i}`, kind: m.from === "customer" ? "customer" : "ai_self", text: String(m.text), at: now - (o.messages.length - i) * 120_000,
    }));
    if (o.firstTurn !== true && messages[0]?.kind === "customer") {
        messages.unshift({ id: "sb-sys", kind: "pos_auto", text: "(lời chào tự động của POS)", at: now - (o.messages.length + 1) * 120_000 });
    }
    const chat: ChatPort = {
        async fetchConversation() { return { conversation: { id: "sandbox", pageId: pid, tags: [], assigneeIds: [], customerName: "Khách thử" }, messages, complete: true }; },
        async sendText() { return { ok: false, error: "sandbox" }; },
        async sendImages() { return { ok: false, error: "sandbox" }; },
        async addTag() { return { ok: true }; },
    };
    const out = await processTurn({ jobId: null, pageId: pid, conversationId: "sandbox", attempt: 1, source: "sandbox" }, {
        store, chat, ai: aiPort(() => S, { pageId: o.pageId || null, purposeOverride: "sandbox" }), notifier,
        now: () => now, settings: () => S, links: () => ({ dashboardUrl: null, pancakeUrl: null }),
        // Lên đơn khi chạy thử: soát tỉnh bằng danh mục địa lý THẬT của POS (chỉ đọc); KHÔNG bao giờ tạo đơn POS.
        pos: { resolveGeo: (m, a) => posPort().resolveGeo!(m, a), createOrder: async () => ({ ok: false, error: "chạy thử không tạo đơn POS" }) },
        postal: postalPort(),                                  // tra mã bưu chính từ địa chỉ — chỉ đọc kho
        focus: createPgFocus(),                                // món của page (Cài đặt theo page → Sản phẩm) — chỉ đọc kho
        addressLookup: addressLookupPort(),                    // tra tên khu trên bản đồ như lúc chạy thật (chỉ gửi tên địa danh)
    });
    const orders = [...store.orders.values()];
    const active = orders.find((d) => ["collecting", "confirming"].includes(d.status)) || null;
    const run = store.runs[0] || null;
    const imageIds = run?.imageIds || [];
    let handoffPreview: string | null = null;
    if (run?.decision === "escalated" && handoffApplies(run.reason)) {
        const lastCustomer = [...o.messages].reverse().find((m) => m.from === "customer")?.text || "";
        const det = detectLanguage(lastCustomer);
        const lang = run.classification?.language || (det !== "unknown" ? det : "");
        handoffPreview = handoffText(applyPageSettings(base, pageSettings), lang, run.reason) || null;
    }
    // notifySale ghi bước "telegram" vào trace mỗi lần gửi; thiếu Chat ID thì nó im lặng bỏ qua — báo rõ ở đây.
    const tgSteps = out.trace.filter((s) => s.step === "telegram");
    const telegram: SandboxResult["telegram"] = !sendTelegram ? null
        : tgSteps.length ? { sent: tgSteps.every((s) => s.ok), error: tgSteps.find((s) => !s.ok)?.detail || null }
        : run?.decision === "escalated" && !S.telegram.chat_id ? { sent: false, error: "Chưa có Chat ID — nhập ở AI Chatbot → Cài đặt AI → Telegram" }
        : null;
    return {
        telegram,
        outcome: out.kind, decision: run?.decision ?? null, reason: "reason" in out ? out.reason : null,
        // Câu khách sẽ thấy (đơn hàng: nhật ký che SĐT, ở đây hiện câu thật).
        answer: (out.kind === "done" ? out.answer : null) ?? run?.answer ?? null,
        order_draft: active, order_simulated: orders.some((d) => d.status === "simulated"),
        order_manual: orders.find((d) => d.status === "simulated" && (d.error || "").startsWith("lên đơn tay:"))?.error?.replace(/^lên đơn tay:\s*/, "") ?? null,
        confidence: run?.confidence ?? null, classification: run?.classification ?? null, retrieved: run?.retrieved ?? [],
        images: imageIds.map((id) => store.images.find((im) => im.id === id)).filter((im) => !!im)
            .map((im) => ({ id: im!.id, kind: im!.kind, title: im!.title })),
        handoff_preview: handoffPreview,
        tokens: run ? run.inputTokens + run.outputTokens : 0, cost_usd: run?.costUsd ?? 0, trace: out.trace,
        learning: store.unanswered.map((u) => u.text), kb_size: store.kb.length,
        objection_rounds: store.objectionRounds + (run?.intent === "objection" && run.decision === "shadow" ? 1 : 0),
        last_products: store.states.get(`${pid}|sandbox`)?.lastProducts || [],
        sale_queue: store.saleQueue[0] ? { reason: store.saleQueue[0].reason, note: store.saleQueue[0].note } : null,
    };
}

/** Xem trước tin nhắc khách lần `step + 1` cho hội thoại đang thử (nút "Khách im — xem tin nhắc"). Gọi AI thật, không gửi gì. */
export async function previewFollowup(o: { pageId: string; market: string | null; pageName: string; messages: SandboxMessage[]; step: number; lastProducts?: number[] }):
    Promise<{ answer: string | null; note: string; hours: number; cost_usd: number }> {
    const base = await loadSettings(true);
    const [r] = await query<{ settings: Record<string, unknown> | null }>(`SELECT settings FROM ai_bot_pages WHERE page_id = @pageId`, { pageId: o.pageId });
    const S = applyPageSettings(base, r?.settings || {}, o.market);
    const now = Date.now();
    const step = Math.max(0, Math.min(S.takeover.followup_hours.length - 1, Math.trunc(o.step) || 0));
    const hours = S.takeover.followup_hours[step];
    const store = new MemoryStore(() => now);
    store.kb = await runtime().pg.store.knowledgeCandidates({ pageId: o.pageId, market: o.market });
    const messages: ChatMessage[] = o.messages.map((m, i) => ({
        id: `sb${i}`, kind: m.from === "customer" ? "customer" : "ai_self", text: String(m.text), at: now - hours * 3600_000 - (o.messages.length - i) * 60_000 }));
    const usage = { provider: null, model: null, inputTokens: 0, outputTokens: 0, costUsd: 0 };
    const trace: SandboxResult["trace"] = [];
    const made = await composeFollowup({
        deps: { store, ai: aiPort(() => base, { pageId: o.pageId, purposeOverride: "sandbox" }), notifier: null, now: () => now, settings: () => base,
            links: () => ({ dashboardUrl: null, pancakeUrl: null }),
            chat: { async fetchConversation() { return { conversation: null, messages, complete: true }; }, async sendText() { return { ok: false }; }, async sendImages() { return { ok: false }; }, async addTag() { return { ok: true }; } } },
        S, page: { pageId: o.pageId, name: o.pageName, market: o.market, enabled: true, canSend: false, settings: r?.settings || {} },
        snap: { conversation: null, messages, complete: true }, turn: analyzeTurn(messages), usage, trace, now,
        state: { pageId: o.pageId, conversationId: "sandbox", pausedUntil: null, pausedReason: null, language: null, lastProducts: (o.lastProducts || []).filter(Number.isInteger).slice(0, 10), lastIntent: null, lastAiReplyAt: now },
    }, step);
    return { answer: made?.answer || null, note: made ? "" : trace[trace.length - 1]?.detail || "AI không soạn được", hours, cost_usd: usage.costUsd };
}
