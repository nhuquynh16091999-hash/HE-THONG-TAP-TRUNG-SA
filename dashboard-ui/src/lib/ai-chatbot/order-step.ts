// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — bước LÊN ĐƠN của Router (29/11/2026, THUẦN qua các cổng). Router gọi sau khi phân loại lượt khách, khi page bật
// `orders.enabled` và nước của page có luật (`order_countries`). Trả kết quả lượt, hoặc null = lượt này không phải lên đơn (router
// trả lời như thường).
//
// An toàn (đơn COD giao thật):
//   • Đơn POS chỉ tạo khi khách XÁC NHẬN đúng bản đọc lại AI vừa đưa (order-flow.ts: bản đó là tin page ngay trước lượt khách, đã
//     GỬI THẬT, đơn không đổi gì từ lúc đó), ở chế độ GỬI THẬT, sau bước đọc lại hội thoại ngay trước khi gửi.
//   • Tạo MỘT lần cho mỗi đơn nháp: confirming → creating giữ chỗ trong kho rồi mới gọi POS; POS hết giờ = không rõ → chuyển Sale,
//     không tạo lại; đơn kẹt ở "creating" quá ORDER_CREATE_STUCK_MS (tiến trình chết giữa chừng) → "không rõ" + chuyển Sale.
//   • Hội thoại vừa có đơn AI lên xong / không rõ / POS lỗi / Sale tiếp nhận trong `orders.reorder_block_hours` giờ → khách nhắn đặt
//     tiếp thì CHUYỂN SALE — AI không mở đơn thứ hai ("lấy thêm 1 hộp", gõ lại SĐT, "?" sau khi POS hết giờ…).
//   • Đơn nháp chỉ lưu khi khách ĐÃ nhận câu của AI (gửi xong) — lượt bị huỷ giữa chừng không làm đơn nhảy bước.
//   • Sale nhắn trong hội thoại sau lần AI cập nhật đơn / mọi lần chuyển Sale → bỏ đơn nháp (Sale tiếp nhận).
//   • Chế độ thử: không tạo đơn POS (ghi "simulated"); bản đọc lại soạn ở chế độ thử KHÔNG được tính là khách đã thấy khi chuyển
//     sang gửi thật. AI không thấy SĐT (code lấy); nhật ký AI + Telegram nội bộ hiện đúng câu đã gửi khách.
// ═══════════════════════════════════════════════════════════════════
import type {
    Classification, ConversationSnapshot, ConversationState, Decision, KbEntry, PageConfig, Question, RunInput, SendResult, TraceStep,
} from "./types";
import type { RouterDeps, RouterOutcome } from "./router";
import { canSendLive, type AiSettings } from "./settings";
import type { TurnAnalysis } from "./pos-detect";
import { rankKnowledge, renderKnowledge } from "./retrieval";
import { errText, notifySale, questionQueries, recordLearning, saveState, type TurnBase, type Usage } from "./router-support";
import { orderTurn } from "./order-flow";
import { durationDigits, fullAddress, phoneFromTexts, type CountryRule, type OrderDraft } from "./order-rules";
import { redactPii, truncate } from "./text";

export type OrderStepCtx = {
    deps: RouterDeps; S: AiSettings; page: PageConfig; rule: CountryRule; pageId: string; conversationId: string; turnId: string;
    turn: TurnAnalysis; snap: ConversationSnapshot; state: ConversationState | null; candidates: KbEntry[]; classification: Classification;
    questions: Question[]; now: number; usage: Usage; trace: TraceStep[]; base: TurnBase; text: string; lastAttempt: boolean;
    finish: (d: Decision, r: string, extra?: Partial<RunInput>, displayAnswer?: string) => Promise<RouterOutcome>;
    escalate: (reason: string, opts?: { questions?: Question[]; draft?: string | null }) => Promise<RouterOutcome>;
    preSend: (draftAnswer: string, confidence: number | null, qs: Question[]) => Promise<
        { stop: RouterOutcome } | { S2: AiSettings; page2: PageConfig; snap2: ConversationSnapshot; turn2: TurnAnalysis }>;
    pace: (S2: AiSettings) => Promise<RouterOutcome | null>;
    send: (answer: string, qs: Question[], logAnswer?: string) => Promise<{ stop: RouterOutcome } | { sent: SendResult }>;
};

/** Câu hỏi THÔNG TIN khách hỏi kèm lúc đặt hàng — AI trả lời ngắn từ kiến thức trong cùng câu. Ý định khác ("general", "unknown":
 *  thường là khách đang đưa tên / địa chỉ) không tính là câu hỏi. */
const SIDE_INTENTS = new Set(["product_info", "product_usage", "product_comparison", "service_info", "warranty", "shipping", "return_policy", "promotion", "price"]);
const STEP_REASON = { ask: "order_collecting", confirm: "order_confirming", created: "order_created", handoff: "order_manual", cancelled: "order_cancelled" } as const;

/**
 * Mục kiến thức của page nói THỜI GIAN GIAO HÀNG — để câu chốt đơn nhắc thêm "giao khoảng 7–10 ngày" (user 29/11/2026: "nhớ kiểm tra ở
 * kiến thức"). Tìm bằng các truy vấn ở talpha_rules.json → delivery_time_queries, CHỈ nhận mục có ghi số ngày / tuần. Không có → "".
 */
export function deliveryKnowledge(candidates: KbEntry[], S: AiSettings, now: number): string {
    if (!S.delivery_time_queries.length) return "";
    const items = rankKnowledge(candidates, S.delivery_time_queries, { topK: 8, minScore: S.min_retrieval_score, now, priceMaxAgeMs: S.price_max_age_hours * 3600_000,
        boostIds: [], synonyms: S.synonyms })
        .filter((it) => it.score >= S.min_retrieval_score && it.entry.source !== "pos_sync" && durationDigits(`${it.entry.title}\n${it.entry.content}`).length > 0).slice(0, 2);
    return items.length ? renderKnowledge(items, 1200, now) : "";
}

/** Tin báo Sale lên đơn TAY (page chưa cấu hình xong sản phẩm / giá): NOTE + đủ thông tin khách vừa xác nhận để Sale tạo đơn ngay. */
export function manualOrderNote(r: { manual: string | null; items: string[]; draft: OrderDraft }): string {
    return [`⚠️ NOTE: chưa có thông tin sản phẩm ở cài đặt nên chưa lên được đơn hàng${r.manual ? ` (${r.manual})` : ""} — Sale lên đơn tay giúp.`,
        `Khách muốn: ${r.items.join(", ") || "(xem hội thoại)"}`,
        `Tên: ${r.draft.name || "—"} · SĐT: ${r.draft.phone || "—"}`,
        `Địa chỉ: ${fullAddress(r.draft.address, r.draft.market) || "—"}`].join("\n");
}
/** Đơn giữ chỗ "đang tạo" quá mức này mà chưa có kết quả = tiến trình chết giữa lúc gọi POS → không rõ POS đã tạo chưa. */
export const ORDER_CREATE_STUCK_MS = 5 * 60_000;

export async function runOrderStep(c: OrderStepCtx): Promise<RouterOutcome | null> {
    const { deps, S, page, pageId, conversationId, trace } = c;
    const step = (s: string, ok: boolean, detail?: string) => trace.push({ step: s, ok, detail });
    let draft = await deps.store.getOrderDraft(pageId, conversationId, S.orders.draft_hours * 3600_000);

    // Đơn kẹt ở bước tạo (tiến trình khởi động lại giữa lúc gọi POS): không rõ POS đã tạo chưa → Sale kiểm tra, không tạo lại.
    // Chưa quá hạn kẹt → HẸN CHẠY LẠI đúng lúc hết hạn (không bỏ lượt: khách không nhắn nữa thì Sale vẫn phải được báo).
    if (draft?.id && draft.status === "creating") {
        const stuckAt = (draft.updatedAt || c.now) + ORDER_CREATE_STUCK_MS;
        if (c.now < stuckAt) return { kind: "requeue", runAfter: stuckAt, reason: "order_create_in_progress", trace };
        await deps.store.finishOrder(draft.id, "unknown", null, "kẹt ở bước tạo đơn — tiến trình dừng giữa lúc gọi POS");
        step("order_create", false, "đơn kẹt ở bước tạo quá 5 phút — không rõ POS đã tạo chưa");
        return c.escalate("order_unknown", { questions: c.questions });
    }
    // Sale đã nhắn sau lần AI cập nhật đơn → Sale tiếp nhận đơn này: bỏ đơn nháp.
    if (draft?.id && draft.updatedAt && c.turn.lastHumanAt && c.turn.lastHumanAt > draft.updatedAt) {
        await deps.store.finishOrder(draft.id, "handed_off", null, "Sale đã nhắn trong hội thoại");
        step("order", true, "Sale đã nhắn sau khi AI hỏi đơn — bỏ đơn nháp");
        draft = null;
    }
    // Khiếu nại / đòi gặp người → router chuyển Sale (và bỏ đơn nháp ở đó).
    if (c.questions.some((q) => q.intent === "complaint" || q.intent === "human_support")) return null;
    // Lượt ĐẶT HÀNG: bộ phân loại nói "order" (ở ý định chính hoặc từng câu — hai chỗ không phải lúc nào cũng khớp), HOẶC bật
    // `needs_human` mà không phải khiếu nại / đòi gặp người (nó bật cờ đó cho mọi lượt "muốn đặt hàng"; khách đòi người thật thì
    // bước đọc đơn bắt `wants_human`), HOẶC khách vừa gõ một SĐT hợp lệ.
    const ordering = c.classification.primaryIntent === "order" || c.questions.some((q) => q.intent === "order") || c.classification.needsHuman
        || !!phoneFromTexts(c.turn.turnMessages.filter((m) => m.kind === "customer").map((m) => m.text), c.rule);
    if (!ordering && !draft) return null;
    // Không có đơn đang làm mà hội thoại vừa có đơn đã kết thúc (AI lên xong / không rõ / POS lỗi / Sale tiếp nhận) → khách đặt tiếp
    // là việc của Sale: AI mở đơn mới ở đây sẽ đọc lại cả hội thoại cũ và dễ ra đơn thứ hai / trùng đơn Sale.
    if (!draft) {
        const settled = await deps.store.lastSettledOrder(pageId, conversationId, c.now - S.orders.reorder_block_hours * 3600_000);
        if (settled) {
            step("order", true, `hội thoại đã có đơn "${settled.status}"${settled.posOrderId ? ` (POS ${settled.posOrderId})` : ""} gần đây — không mở đơn mới, chuyển Sale`);
            return c.escalate("order_followup", { questions: c.questions });
        }
    }

    // Khách hỏi kèm chuyện khác ("ship mấy ngày?") → AI trả lời ngắn từ kiến thức trong cùng câu.
    const side = c.questions.filter((q) => SIDE_INTENTS.has(q.intent));
    const sideItems = side.length ? rankKnowledge(c.candidates, side.flatMap((q) => questionQueries(q, c.classification, side.length)), {
        topK: 3, minScore: S.min_retrieval_score, now: c.now, priceMaxAgeMs: S.price_max_age_hours * 3600_000, boostIds: c.state?.lastProducts || [],
        synonyms: S.synonyms,
    }) : [];

    const r = await orderTurn({
        deps, S, page, rule: c.rule, orders: S.orders, candidates: c.candidates, now: c.now, usage: c.usage, trace,
        prior: c.turn.priorMessages, turnMsgs: c.turn.turnMessages, customerText: c.text, language: c.classification.language,
        conversationId, draft, ordering, sideQuestions: side.map((q) => q.text), sideKnowledge: sideItems.length ? renderKnowledge(sideItems, 1500, c.now) : "",
        adId: c.snap.conversation?.adId || null, postId: c.snap.conversation?.postId || null,
        liveNow: canSendLive(S, conversationId) && page.canSend,
        deliveryKnowledge: deliveryKnowledge(c.candidates, S, c.now),
    });
    if (r.kind === "not_order") return null;
    if (r.kind === "escalate") {
        // AI lỗi tạm thời (mạng, quá tải): thử lại lượt này như nhánh trả lời thường, hết lượt mới chuyển Sale.
        if (r.reason === "ai_error" && !c.lastAttempt) return { kind: "retry", reason: "ai_error", error: "AI lỗi khi xử lý đơn", trace };
        return c.escalate(r.reason, { questions: c.questions });
    }

    const logAnswer = r.answer;                                  // nhật ký AI (nội bộ) giữ đúng câu đã gửi khách, kể cả SĐT
    const pre = await c.preSend(logAnswer, null, c.questions);
    if ("stop" in pre) return pre.stop;
    const { S2, page2, snap2, turn2 } = pre;
    const reason = STEP_REASON[r.step];
    const products = r.draft.items.map((it) => c.candidates.find((e) => (e.metadata as { variants?: { id?: string }[] }).variants?.some((v) => v.id === it.variationId))?.id)
        .filter((x): x is number => typeof x === "number");
    const remember = (replied: boolean) => saveState(deps, pageId, conversationId, c.state,
        { language: r.draft.language || c.classification.language, products, intent: "order", replied });
    const live = canSendLive(S2, conversationId);
    // Khách hỏi kèm mà AI chưa có dữ liệu (đã nói "để em kiểm tra"): ghi AI Learning + báo Sale trả lời giúp — AI vẫn lên đơn tiếp.
    // Sale vào trả lời thì đơn nháp chuyển cho Sale (luật "Sale đã nhắn" ở trên).
    const sideUnanswered = side.filter((q) => r.sideUnanswered.includes(q.text));
    const reportSide = async () => {
        if (!sideUnanswered.length) return;
        await recordLearning(deps, c.base, page, sideUnanswered, c.classification, "order_side_question");
        await notifySale(deps, S2, page, snap2, turn2, c.base, "order_side_question", sideUnanswered.map((q) => q.text).join(" · "), trace, "side");
    };

    // Chế độ thử: không gửi, KHÔNG tạo đơn POS — lưu đơn nháp để lượt sau nối tiếp (đủ luồng trong Nhật ký AI / Chạy thử). Bản đọc
    // lại ghi `live: false`: chuyển sang gửi thật thì khách "ok" KHÔNG thành đơn (khách chưa hề thấy bản đó) — AI đọc lại đơn.
    if (!live) {
        // Khách đã thấy bản đọc lại GỬI THẬT và vừa xác nhận, nhưng giờ page không gửi thật nữa (đổi chế độ giữa chừng) → không âm thầm
        // ghi "thử" rồi bỏ: Sale lên đơn giúp.
        if (r.step === "created" && r.draft.confirm?.live) return c.escalate("order_needs_sale:mode_changed", { questions: c.questions, draft: logAnswer });
        if (r.step === "handoff") {
            const id = r.draft.id ?? await deps.store.saveOrderDraft({ ...r.draft, status: "confirming" });
            await deps.store.finishOrder(id, "simulated", null, `lên đơn tay: ${r.manual}`);
            step("order", true, `THỬ — khi gửi thật: KHÔNG tạo đơn POS, gửi Sale lên đơn tay (${r.manual}): ${r.summary}`);
            await notifySale(deps, S2, page, snap2, turn2, c.base, "order_manual", manualOrderNote(r), trace, "order");
        } else if (r.step === "created") {
            const id = await deps.store.saveOrderDraft({ ...r.draft, status: "confirming" });
            await deps.store.finishOrder(id, "simulated", null, null);
            step("order", true, `THỬ — khi gửi thật sẽ tạo đơn POS: ${r.summary}`);
        } else if (r.draft.id || r.draft.status !== "cancelled") {
            await deps.store.saveOrderDraft({ ...r.draft, confirm: r.confirm ? { ...r.confirm, messageId: null, live: false, at: deps.now() } : r.draft.confirm });
        }
        await reportSide();
        await remember(false);
        return c.finish("shadow", S2.mode === "live" ? "not_in_live_test_list" : "shadow_mode", { answer: logAnswer }, r.answer);
    }
    if (!page2.canSend) return c.escalate("no_page_token", { questions: c.questions, draft: logAnswer });
    // Lượt này tính là "gửi thật" lúc soạn chưa chắc còn đúng sau khi đọc lại cài đặt — bước tạo đơn đòi bản đọc lại đã gửi thật.
    if (r.step === "created" && !r.draft.confirm?.live) return { kind: "requeue", runAfter: deps.now() + 1000, reason: "order_mode_changed", trace };
    // Page vừa TẮT lên đơn trong lúc lượt này đang chạy → không tạo đơn POS nữa, Sale lo.
    if (r.step === "created" && !S2.orders.enabled) return c.escalate("intent:order", { questions: c.questions, draft: logAnswer });
    const paced = await c.pace(S2);
    if (paced) return paced;

    // Khách đã xác nhận nhưng chưa lên đơn POS được (thiếu cấu hình sản phẩm / giá): báo Sale ĐỦ thông tin + NOTE (khoá chống trùng riêng
    // "order" — gửi tin cho khách lỗi thì Sale vẫn có thông tin), gửi khách câu chốt, đơn nháp → Sale tiếp nhận, tag cần hỗ trợ.
    if (r.step === "handoff") {
        await notifySale(deps, S2, page, snap2, turn2, c.base, "order_manual", manualOrderNote(r), trace, "order");
        const sentHandoff = await c.send(r.answer, c.questions, logAnswer);
        if ("stop" in sentHandoff) return sentHandoff.stop;
        const id = r.draft.id ?? await deps.store.saveOrderDraft({ ...r.draft, status: "confirming" });
        await deps.store.finishOrder(id, "handed_off", null, `lên đơn tay: ${r.manual}`);
        step("order", true, `chưa lên đơn POS (${r.manual}) — đã gửi Sale lên đơn tay: ${r.summary}`);
        await reportSide();
        const help: { ok: boolean; error?: string; skipped?: boolean } = await deps.chat.addTag(pageId, conversationId, S2.tag_needs_help).catch((e) => ({ ok: false, error: errText(e) }));
        step("tag_needs_help", help.ok, help.skipped ? help.error : help.ok ? S2.tag_needs_help : help.error);
        await remember(true);
        return c.finish("answered", reason, {
            answer: logAnswer, sentMessageId: sentHandoff.sent.messageId || null,
            tagStatus: help.skipped ? "skipped: page chưa tạo tag" : help.ok ? "ok" : `failed: ${truncate(help.error || "", 120)}`,
        }, r.answer);
    }

    if (r.step === "created" && r.create) {
        const id = r.draft.id;
        if (!id || !(await deps.store.claimOrderCreate(id))) return { kind: "noop", reason: "order_create_in_progress", trace };
        let res: Awaited<ReturnType<NonNullable<RouterDeps["pos"]>["createOrder"]>>;
        try { res = await deps.pos!.createOrder(page.market || "", r.create); }
        catch (e) { res = { ok: false, ambiguous: true, error: errText(e) }; }
        if (!res.ok) {
            // Chữ lỗi POS trả về có thể chép lại SĐT / địa chỉ → che trước khi vào nhật ký AI / Telegram (bản gốc nằm ở ai_order_drafts).
            const posError = redactPii(res.error || "");
            await deps.store.finishOrder(id, res.ambiguous ? "unknown" : "failed", null, res.error || null);
            step("order_create", false, posError);
            return c.escalate(res.ambiguous ? "order_unknown" : `order_failed:${truncate(posError, 80)}`, { questions: c.questions, draft: logAnswer });
        }
        await deps.store.finishOrder(id, "created", res.orderId || null, res.warning || null);
        const notes = [res.warning, r.draft.issues.length ? `AI còn nghi địa chỉ: ${r.draft.issues.join("; ")}` : "",
            c.rule.required.includes("post_code") && !r.draft.address.post_code ? "chưa có mã bưu chính (máy không tra được từ địa chỉ) — tra giúp trước khi gửi hàng" : "",
        ].filter(Boolean).join(" · ");
        step("order_create", true, `đơn POS ${res.orderId}${notes ? ` · ⚠ ${notes}` : ""}`);
        // Khoá chống trùng RIÊNG ("order") — nếu sau đó gửi tin cho khách lỗi, báo chuyển Sale của lượt vẫn tới được Sale.
        await notifySale(deps, S2, page, snap2, turn2, c.base, "order_created", `đơn POS ${res.orderId} · ${r.summary}${notes ? ` · ⚠ ${notes}` : ""}`, trace, "order");
    }

    const delivered = await c.send(r.answer, c.questions, logAnswer);
    if ("stop" in delivered) return delivered.stop;
    // Khách đã nhận câu hỏi / bản đọc lại → giờ mới lưu bước của đơn nháp (bản đọc lại kèm mã tin vừa gửi + "đã gửi thật").
    if (r.step !== "created" && (r.draft.id || r.draft.status !== "cancelled")) {
        await deps.store.saveOrderDraft({ ...r.draft, confirm: r.confirm ? { ...r.confirm, messageId: delivered.sent.messageId || null, live: true, at: deps.now() } : r.draft.confirm });
    }
    await reportSide();
    const tagName = r.step === "created" ? S2.orders.tag : S2.tag_answered;
    const tag: { ok: boolean; error?: string; skipped?: boolean } = await deps.chat.addTag(pageId, conversationId, tagName).catch((e) => ({ ok: false, error: errText(e) }));
    step("tag", tag.ok, tag.skipped ? tag.error : tag.ok ? tagName : tag.error);
    await remember(true);
    return c.finish("answered", reason, {
        answer: logAnswer, sentMessageId: delivered.sent.messageId || null,
        tagStatus: tag.skipped ? "skipped: page chưa tạo tag" : tag.ok ? "ok" : `failed: ${truncate(tag.error || "", 120)}`,
    }, r.answer);
}
