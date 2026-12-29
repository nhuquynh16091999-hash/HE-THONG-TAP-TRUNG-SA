// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — RouterStore trong bộ nhớ (THUẦN). Dùng cho test tự động và trang "Chạy thử" (sandbox): chạy đủ quy trình
// router mà không ghi database, không gọi Pancake. Hành vi UNIQUE (lượt, outbox, thông báo) giống bản Postgres.
// ═══════════════════════════════════════════════════════════════════
import type {
    ConversationState, Decision, Followup, ImageFile, KbEntry, KbImage, PageConfig, PosRule, ReservationInput, RouterStore, RunInput, SaleQueueInput, UnansweredInput,
} from "./types";
import { ACTIVE_ORDER_STATUSES, SETTLED_ORDER_STATUSES, type OrderDraft, type OrderStatus } from "./order-rules";

export class MemoryStore implements RouterStore {
    pages = new Map<string, PageConfig>();
    runs: (RunInput & { id: number; createdAt: number })[] = [];
    states = new Map<string, ConversationState>();
    assigned = new Set<string>();
    rules: PosRule[] = [];
    kb: KbEntry[] = [];
    /** Ảnh của page (không cần file thật — trang Chạy thử chỉ cần biết AI chọn ảnh nào). */
    images: KbImage[] = [];
    outbox = new Map<string, { status: string; text: string; messageId?: string | null; at: number }>();
    unanswered: UnansweredInput[] = [];
    notifications = new Map<string, { ok: boolean | null; error?: string | null }>();
    cost: { at: number; usd: number }[] = [];
    constructor(private now: () => number = Date.now) {}

    private k(pageId: string, conversationId: string) { return `${pageId}|${conversationId}`; }

    async getPage(pageId: string) { return this.pages.get(pageId) || null; }
    async getRunForTurn(pageId: string, conversationId: string, turnMessageId: string) {
        const r = this.runs.find((x) => x.pageId === pageId && x.conversationId === conversationId && x.turnMessageId === turnMessageId);
        return r ? { id: r.id, decision: r.decision as Decision, reason: r.reason, answer: r.answer, imageIds: r.imageIds || [], sentMessageId: r.sentMessageId } : null;
    }
    async insertRun(run: RunInput) {
        if (this.runs.some((x) => x.pageId === run.pageId && x.conversationId === run.conversationId && x.turnMessageId === run.turnMessageId)) return null;
        const id = this.runs.length + 1;
        this.runs.push({ ...run, id, createdAt: this.now() });
        if (run.costUsd) this.cost.push({ at: this.now(), usd: run.costUsd });
        return id;
    }
    async archiveRun(runId: number) {
        const r = this.runs.find((x) => x.id === runId);
        if (r && !r.turnMessageId.includes("#redo")) r.turnMessageId = `${r.turnMessageId}#redo${r.id}`;
    }
    async getConversationState(pageId: string, conversationId: string) { return this.states.get(this.k(pageId, conversationId)) || null; }
    async saveConversationState(s: ConversationState) {
        const cur = this.states.get(this.k(s.pageId, s.conversationId));
        this.states.set(this.k(s.pageId, s.conversationId), { ...s, pausedUntil: cur?.pausedUntil ?? null, pausedReason: cur?.pausedReason ?? null,
            reservationLoggedAt: cur?.reservationLoggedAt ?? null, scriptKey: cur?.scriptKey ?? null });
    }
    async setConversationScript(pageId: string, conversationId: string, scriptKey: string) {
        const k = this.k(pageId, conversationId);
        const cur = this.states.get(k) || { pageId, conversationId, pausedUntil: null, pausedReason: null, language: null, lastProducts: [], lastIntent: null, lastAiReplyAt: null };
        this.states.set(k, { ...cur, scriptKey });
    }
    async pauseConversation(pageId: string, conversationId: string, untilMs: number, reason: string) {
        const k = this.k(pageId, conversationId);
        const cur = this.states.get(k) || { pageId, conversationId, pausedUntil: null, pausedReason: null, language: null, lastProducts: [], lastIntent: null, lastAiReplyAt: null };
        if (cur.pausedUntil && cur.pausedUntil >= untilMs) return;
        this.states.set(k, { ...cur, pausedUntil: untilMs, pausedReason: reason });
    }
    async getOutbox(pageId: string, conversationId: string, turnMessageId: string) {
        const r = this.outbox.get(`${pageId}|${conversationId}|${turnMessageId}`);
        return r ? { status: r.status, updatedAt: r.at, text: r.text } : null;
    }
    async isAssignedOnDashboard(pageId: string, conversationId: string) { return this.assigned.has(this.k(pageId, conversationId)); }
    saleQueue: SaleQueueInput[] = [];
    async openSaleQueue(item: SaleQueueInput) {
        const i = this.saleQueue.findIndex((x) => x.pageId === item.pageId && x.conversationId === item.conversationId);
        if (i >= 0) { this.saleQueue[i] = { ...item, note: item.note ?? this.saleQueue[i].note }; return i + 1; }
        return this.saleQueue.push(item);
    }
    /** Chạy thử: số lượt thuyết phục đã dùng ở các lượt trước (trình duyệt giữ giữa các lượt). */
    objectionRounds = 0;
    async countObjectionReplies(pageId: string, conversationId: string, sinceMs: number) {
        return this.objectionRounds + this.runs.filter((r) => r.pageId === pageId && r.conversationId === conversationId
            && r.decision === "answered" && r.intent === "objection" && r.createdAt >= sinceMs).length;
    }
    async countAiRepliesSince(pageId: string, conversationId: string, sinceMs: number) {
        return this.runs.filter((r) => r.pageId === pageId && r.conversationId === conversationId && r.decision === "answered" && r.createdAt >= sinceMs).length;
    }
    async lastPageSendAt(pageId: string) {
        const ts = [...this.outbox.entries()].filter(([k, v]) => k.startsWith(`${pageId}|`) && v.status === "sent").map(([, v]) => v.at);
        return ts.length ? Math.max(...ts) : null;
    }
    async costSince(sinceMs: number) { return this.cost.filter((c) => c.at >= sinceMs).reduce((a, c) => a + c.usd, 0); }
    async listPosRules(pageId: string) { return this.rules.filter((r) => r.pageId === null || r.pageId === pageId); }
    async knowledgeCandidates() { return this.kb; }
    async pageImages(pageId: string) { return this.images.filter((im) => im.pageId === pageId); }
    /** Khách hẹn mua sau (như bảng ai_reservations: mỗi hội thoại một dòng, ô trống không đè ô đã có). */
    reservations = new Map<string, ReservationInput>();
    async saveReservation(r: ReservationInput, allowCreate: boolean) {
        const k = this.k(r.pageId, r.conversationId);
        const cur = this.reservations.get(k);
        if (!cur && !allowCreate) return "skipped" as const;
        const keep = <T>(a: T | null, b: T | null) => (a === null || a === "" ? b : a);
        this.reservations.set(k, cur ? {
            ...cur, market: r.market ?? cur.market, pageName: r.pageName || cur.pageName, customerName: keep(r.customerName, cur.customerName),
            phone: keep(r.phone, cur.phone), contactName: keep(r.contactName, cur.contactName), address: keep(r.address, cur.address), items: keep(r.items, cur.items),
            wanted: keep(r.wanted, cur.wanted), orderDate: keep(r.orderDate, cur.orderDate), product: keep(r.product, cur.product), turnMessageId: r.turnMessageId,
        } : { ...r });
        if (cur) return "updated" as const;
        const st = this.states.get(k);
        this.states.set(k, st ? { ...st, reservationLoggedAt: st.reservationLoggedAt ?? this.now() } : {
            pageId: r.pageId, conversationId: r.conversationId, pausedUntil: null, pausedReason: null, language: null, lastProducts: [], lastIntent: null,
            lastAiReplyAt: null, reservationLoggedAt: this.now() });
        return "created" as const;
    }
    orders = new Map<number, OrderDraft>();
    async getOrderDraft(pageId: string, conversationId: string, maxAgeMs?: number) {
        const d = [...this.orders.values()].reverse().find((x) => x.pageId === pageId && x.conversationId === conversationId && ACTIVE_ORDER_STATUSES.includes(x.status));
        // Như Postgres: đơn nháp bỏ dở quá hạn (chưa tới bước tạo) coi như không có.
        if (d && maxAgeMs && d.status !== "creating" && d.updatedAt !== null && this.now() - d.updatedAt > maxAgeMs) return null;
        return d ? { ...d, address: { ...d.address }, items: [...d.items] } : null;
    }
    /** Chạy thử: nạp đơn nháp của lượt trước (trình duyệt giữ giữa các lượt). */
    seedOrder(d: OrderDraft) { const id = d.id ?? this.orders.size + 1; this.orders.set(id, { ...d, id }); }
    async saveOrderDraft(d: OrderDraft) {
        const cur = d.id ? this.orders.get(d.id) : [...this.orders.values()].find((x) => x.pageId === d.pageId && x.conversationId === d.conversationId && ACTIVE_ORDER_STATUSES.includes(x.status));
        if (cur && !["collecting", "confirming"].includes(cur.status)) return cur.id!;
        if (d.id && !cur) return d.id;                      // như Postgres: id không còn trong kho → không chèn dòng mới
        const id = cur?.id ?? this.orders.size + 1;
        this.orders.set(id, { ...d, id, updatedAt: this.now() });
        return id;
    }
    async lastSettledOrder(pageId: string, conversationId: string, sinceMs: number) {
        const d = [...this.orders.values()].reverse().find((x) => x.pageId === pageId && x.conversationId === conversationId
            && SETTLED_ORDER_STATUSES.includes(x.status) && (x.updatedAt || 0) >= sinceMs);
        return d ? { status: d.status, posOrderId: d.posOrderId, at: d.updatedAt || 0 } : null;
    }
    async recoverStuckOrders(ms: number) {
        const out: { id: number; pageId: string; conversationId: string }[] = [];
        for (const [id, d] of this.orders) {
            if (d.status !== "creating" || this.now() - (d.updatedAt || 0) < ms) continue;
            this.orders.set(id, { ...d, status: "unknown", error: "kẹt ở bước tạo đơn", updatedAt: this.now() });
            out.push({ id, pageId: d.pageId, conversationId: d.conversationId });
        }
        return out;
    }
    async claimOrderCreate(id: number) {
        const d = this.orders.get(id);
        if (!d || d.status !== "confirming") return false;
        this.orders.set(id, { ...d, status: "creating", updatedAt: this.now() });
        return true;
    }
    async finishOrder(id: number, status: OrderStatus, posOrderId: string | null, error: string | null) {
        const d = this.orders.get(id);
        if (d) this.orders.set(id, { ...d, status, posOrderId, error, updatedAt: this.now() });
    }
    async imageFiles(ids: number[]): Promise<ImageFile[]> {
        return ids.filter((id) => this.images.some((im) => im.id === id))
            .map((id) => ({ id, mime: "image/jpeg", bytes: new Uint8Array([0xff, 0xd8, 0xff]), filename: `anh-${id}.jpg` }));
    }
    async ownSentMessageIds(pageId: string, conversationId: string) {
        const prefix = `${pageId}|${conversationId}|`;
        return new Set([...this.outbox.entries()].filter(([k, v]) => k.startsWith(prefix) && v.messageId).map(([, v]) => String(v.messageId)));
    }
    otherBotPages = new Map<string, number>();
    async ownSentTexts(pageId: string, conversationId: string) {
        const prefix = `${pageId}|${conversationId}|`;
        return new Set([...this.outbox.entries()].filter(([k, v]) => k.startsWith(prefix) && v.status === "sent").map(([, v]) => v.text.replace(/\s+/g, " ").trim()));
    }
    async ownImageSendTimes(pageId: string, conversationId: string) {
        const prefix = `${pageId}|${conversationId}|`;
        return [...this.outbox.entries()].filter(([k, v]) => k.startsWith(prefix) && k.endsWith("#img") && v.status === "sent").map(([, v]) => v.at);
    }
    async markOtherBot(pageId: string) { this.otherBotPages.set(pageId, this.now()); }
    async reserveOutbox(pageId: string, conversationId: string, turnMessageId: string, text: string) {
        const key = `${pageId}|${conversationId}|${turnMessageId}`;
        if (this.outbox.has(key)) return false;
        this.outbox.set(key, { status: "sending", text, at: this.now() });
        return true;
    }
    async finishOutbox(pageId: string, conversationId: string, turnMessageId: string, status: "sent" | "failed" | "unknown", messageId?: string | null) {
        const key = `${pageId}|${conversationId}|${turnMessageId}`;
        const cur = this.outbox.get(key);
        if (cur) this.outbox.set(key, { ...cur, status, messageId: messageId ?? null, at: this.now() });
    }
    async recordUnanswered(q: UnansweredInput) { this.unanswered.push(q); }
    followups = new Map<string, Followup & { reason?: string | null }>();
    async scheduleFollowup(f: { pageId: string; conversationId: string; turnMessageId: string; anchorAt: number; nextAt: number }) {
        this.followups.set(this.k(f.pageId, f.conversationId), { ...f, step: 0, status: "waiting", reason: null });
    }
    async rebaseFollowup(pageId: string, conversationId: string, turnMessageId: string, anchorAt: number) {
        const f = this.followups.get(this.k(pageId, conversationId));
        if (f?.status === "waiting") this.followups.set(this.k(pageId, conversationId), { ...f, turnMessageId, anchorAt });
    }
    async stopFollowup(pageId: string, conversationId: string, reason: string) {
        const f = this.followups.get(this.k(pageId, conversationId));
        if (f?.status === "waiting") this.followups.set(this.k(pageId, conversationId), { ...f, status: "stopped", nextAt: null, reason });
    }
    async getFollowup(pageId: string, conversationId: string) { return this.followups.get(this.k(pageId, conversationId)) || null; }
    async moveFollowup(pageId: string, conversationId: string, turnMessageId: string, u: { step: number; nextAt: number | null; reason?: string | null }) {
        const f = this.followups.get(this.k(pageId, conversationId));
        if (f?.status === "waiting" && f.turnMessageId === turnMessageId) {
            this.followups.set(this.k(pageId, conversationId), { ...f, step: u.step, nextAt: u.nextAt, status: u.nextAt ? "waiting" : "done", reason: u.reason ?? null });
        }
    }
    async countFollowupsSince(pageId: string, conversationId: string, sinceMs: number) {
        return this.runs.filter((r) => r.pageId === pageId && r.conversationId === conversationId && r.decision === "answered" && r.reason === "followup" && r.createdAt >= sinceMs).length;
    }
    async reserveNotification(key: string) {
        if (this.notifications.has(key)) return false;
        this.notifications.set(key, { ok: null });
        return true;
    }
    async finishNotification(key: string, ok: boolean, error?: string | null) { this.notifications.set(key, { ok, error }); }
}
