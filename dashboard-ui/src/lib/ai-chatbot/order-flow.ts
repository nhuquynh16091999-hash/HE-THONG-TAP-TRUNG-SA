// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — một lượt LÊN ĐƠN (29/11/2026, THUẦN qua các cổng). Router gọi khi page bật lên đơn (`orders.enabled`) và khách chốt
// đơn / hội thoại đang có đơn dở. Hai lượt gọi AI:
//   (1) ĐỌC thông tin khách đưa: sản phẩm theo danh mục POS, tên, địa chỉ từng phần, chỗ địa chỉ nghi sai, khách xác nhận / huỷ.
//       SĐT KHÔNG gửi cho AI — code tự lấy từ chữ khách (order-rules.ts), cụm là SĐT hợp lệ bị che "[sđt]" (theo từng dòng).
//   (2) VIẾT câu cho khách: hỏi phần thiếu / hỏi lại chỗ nghi sai ("có phải … không ạ?") · câu mở + câu kết của BẢN ĐỌC LẠI ĐƠN ·
//       câu báo đã lên đơn. Khối đơn trong bản đọc lại (món × số lượng, tổng COD, tên, SĐT, địa chỉ) do CODE dựng từ đơn nháp —
//       AI chỉ dịch nhãn + viết câu bao quanh, không được viết con số nào.
// Khách "ok" chỉ thành đơn khi: đơn đang chờ xác nhận, tin page NGAY TRƯỚC lượt khách đúng là bản đọc lại đã đưa, đơn (món, giá, tên,
// SĐT, địa chỉ) không đổi gì từ lúc đó, và bản đó đã GỬI THẬT nếu đang ở chế độ gửi thật.
// Tạo đơn POS KHÔNG ở đây — router làm ngay trước khi gửi (order-step.ts), chỉ chế độ gửi thật.
// ═══════════════════════════════════════════════════════════════════
import type { ChatMessage, KbEntry, PageConfig, TraceStep } from "./types";
import type { AiSettings } from "./settings";
import type { RouterDeps } from "./router";
import { callJson, errText, type Usage } from "./router-support";
import { LANGUAGE_NAMES } from "./generator";
import { compactText } from "./pancake-parse";
import { answerLanguageOk, redactPii, stickyLanguage, truncate } from "./text";
import { buildComposePrompt, buildConfirmPrompt, buildExtractPrompt, checkConfirmWrap, checkOrderMessage, orderLines, PART_LABELS, parseCompose,
    parseConfirmWrap, parseExtraction } from "./order-prompts";
import {
    ADDRESS_PARTS, buildPosOrder, checkOrder, dayPart, durationDigits, looksLikeBadPhone, manualItems, manualSummary, MAX_ISSUE_ROUNDS, mergeOrder, newDraft, orderCatalog,
    orderFacts, orderHash, orderSummary, phoneFromTexts, PHONE_SLOT, sortedItems,
    type ConfirmRecord, type CountryRule, type OrderCheck, type OrderDraft, type OrderExtraction, type OrderSettings, type PosOrderInput,
} from "./order-rules";

/** "handoff": khách đã xác nhận nhưng CHƯA lên đơn POS được (page chưa cấu hình xong sản phẩm / giá) — gửi Sale lên đơn tay. */
export type OrderStep = "ask" | "confirm" | "created" | "handoff" | "cancelled";

// Lời nhắc AI + đọc / soát câu AI viết: order-prompts.ts (tách 29/11/2026, file > 500 dòng) — re-export cho nơi khác import như cũ.
export { orderLines, buildExtractPrompt, parseExtraction, buildComposePrompt, buildConfirmPrompt, parseCompose, parseConfirmWrap, checkOrderMessage,
    checkConfirmWrap } from "./order-prompts";

export type OrderTurnResult =
    | { kind: "not_order" }
    | { kind: "escalate"; reason: string }
    | { kind: "reply"; step: OrderStep; answer: string; draft: OrderDraft; check: OrderCheck; create: PosOrderInput | null; summary: string;
        /** Bước "confirm": bản đọc lại vừa soạn — order-step lưu kèm mã tin sau khi gửi. */
        confirm: Omit<ConfirmRecord, "messageId" | "live"> | null;
        /** Câu khách hỏi kèm mà AI CHƯA trả lời được từ kiến thức (đã nói "để em kiểm tra") — order-step báo Sale trả lời giúp. */
        sideUnanswered: string[];
        /** Đơn này CHƯA lên POS được — lý do (thiếu cấu hình sản phẩm / giá). Có = không tạo đơn POS, xác nhận xong gửi Sale lên tay. */
        manual: string | null;
        /** Món khách muốn (dạng chữ) cho tin báo Sale khi lên đơn tay. */
        items: string[] };

/** Lỗi giá của đơn → lý do chưa lên đơn POS được (Sale lên tay). Hết hàng không ở đây — vẫn chuyển Sale ngay. */
const PRICE_ISSUE = /^(price_unknown|unknown_item|combo_unknown|combo_invalid|amount_precision)/;
function priceIssueNote(x: string): string {
    const what = x.split(":").slice(1).join(":");
    if (x.startsWith("price_unknown")) return `chưa có giá POS (hoặc giá đồng bộ đã quá cũ) cho ${what}`;
    if (x.startsWith("combo_unknown")) return `chưa khai giá combo cho ${what} ở cài đặt`;
    if (x.startsWith("combo_invalid")) return `giá combo ở cài đặt không hợp lệ cho ${what}`;
    if (x.startsWith("amount_precision")) return "giá có số lẻ không gửi POS được";
    return "không khớp được món khách muốn với sản phẩm đã chọn ở cài đặt";
}

/** Tin page NGAY TRƯỚC lượt khách có đúng là bản đọc lại đã đưa không (theo mã tin, hoặc đúng chữ). */
export function readbackStillLast(c: ConfirmRecord | null, lastPage: ChatMessage | null): boolean {
    if (!c || !lastPage || lastPage.kind !== "ai_self") return false;
    return (!!c.messageId && lastPage.id === c.messageId) || compactText(lastPage.text) === compactText(c.text);
}

/**
 * Một lượt lên đơn. `prior` / `turnMsgs`: tin THÔ (cũ → mới) — code che SĐT trước khi đưa AI và tự lấy SĐT. `ordering`: lượt này
 * khách có ý đặt hàng. `liveNow`: lượt này sẽ gửi thật. Đơn dở mà lượt này không thêm / sửa / xác nhận gì và khách hỏi chuyện khác →
 * "not_order" (router trả lời như thường, đơn dở giữ nguyên — nhưng bản đọc lại không còn là tin cuối nên khách "ok" sau đó sẽ được
 * đọc lại đơn chứ không lên đơn ngay).
 */
export async function orderTurn(o: {
    deps: RouterDeps; S: AiSettings; page: PageConfig; rule: CountryRule; orders: OrderSettings; candidates: KbEntry[]; now: number;
    usage: Usage; trace: TraceStep[]; prior: ChatMessage[]; turnMsgs: ChatMessage[]; customerText: string; language: string;
    conversationId: string; draft: OrderDraft | null; ordering: boolean; sideQuestions: string[]; sideKnowledge: string;
    adId: string | null; postId: string | null; liveNow: boolean;
    /** Mục kiến thức của page có ghi thời gian giao hàng (order-step.ts → deliveryKnowledge) — câu chốt đơn nhắc thêm. */
    deliveryKnowledge?: string;
}): Promise<OrderTurnResult> {
    const step = (s: string, ok: boolean, detail?: string) => o.trace.push({ step: s, ok, detail });
    const market = o.page.market || "";
    // Cấu hình sản phẩm CHƯA xong (chưa chọn sản phẩm / chưa đặt tên gọi / chưa có sản phẩm POS kèm mã biến thể) → VẪN hỏi + soát thông
    // tin khách như thường, đọc lại cho khách xác nhận, rồi gửi Sale lên đơn tay kèm NOTE — không tạo đơn POS (29/11/2026, user: "nếu
    // config chưa có tên + giá thì vẫn hỏi lại thông tin khách hàng và gửi thông tin về sale kèm NOTE").
    const unnamed = o.orders.products.filter((p) => !p.name.trim());
    let manual: string | null = !o.orders.products.length ? "page chưa chọn sản phẩm bán (Cài đặt theo page → AI tự lên đơn)"
        : unnamed.length ? `sản phẩm #${unnamed.map((p) => p.id).join(", #")} chưa đặt tên gọi với khách (Cài đặt theo page → AI tự lên đơn)` : null;
    const catalog = manual ? [] : orderCatalog(o.candidates, o.now, o.S.price_max_age_hours * 3600_000, o.orders.products);
    if (!manual && !catalog.length) manual = "chưa có sản phẩm POS (kèm mã biến thể) trong kiến thức — chưa đồng bộ sản phẩm POS";
    if (manual) step("order", true, `chưa đủ cấu hình sản phẩm (${manual}) → vẫn hỏi thông tin khách, xác nhận xong gửi Sale lên đơn tay`);
    const fresh = !o.draft;
    const base = o.draft || newDraft(o.page.pageId, o.conversationId, market);
    // Một ngôn ngữ suốt đơn: lượt sau khách chỉ gõ tên / SĐT / "ok" thì không đoán lại.
    const language = stickyLanguage(base.language, o.language, o.customerText, o.S.kanji_language[market]);

    const usePostal = !!o.rule.postal_lookup && !!o.deps.postal;
    let ex: OrderExtraction | null = null;
    try {
        const p = buildExtractPrompt({ pageName: o.page.name, market, catalog, draft: base, fresh, addressHelp: o.rule.address_help, postalLookup: usePostal,
            history: orderLines(o.prior, o.rule, 14), turn: orderLines(o.turnMsgs, o.rule, 10) });
        ex = await callJson(o.deps, o.usage, "classify", p.system, p.user, Math.max(o.S.classifier_max_tokens, 700), 0, parseExtraction);
    } catch (e) {
        step("order_extract", false, errText(e));
        return { kind: "escalate", reason: "ai_error" };
    }
    if (!ex) { step("order_extract", false, "JSON không hợp lệ"); return { kind: "escalate", reason: "generation_invalid" }; }
    step("order_extract", true, `${ex.items ? `${ex.items.length} món` : "không đổi món"} · xác nhận ${ex.confirm}${ex.cancel ? " · HUỶ" : ""}${ex.address_issues.length ? ` · nghi địa chỉ: ${ex.address_issues.join("; ")}` : ""}`);
    if (ex.wants_human) return { kind: "escalate", reason: "intent:human_support" };

    // SĐT: đơn mới → mọi tin khách trong hội thoại (mới trước); đơn dở → chỉ lượt này.
    const rawTexts = (fresh ? [...o.prior, ...o.turnMsgs] : o.turnMsgs).filter((m) => m.kind === "customer").map((m) => m.text).reverse();
    const phone = phoneFromTexts(rawTexts, o.rule);
    const draft = mergeOrder(base, ex, catalog, phone);
    draft.language = language;
    // Mã bưu chính máy tra ở lượt trước không tính là "khách đưa": bỏ ra, tra lại theo địa chỉ hiện tại (khách vừa gõ mã thì giữ).
    if (usePostal) {
        if (ex.address?.post_code) draft.postalSource = "customer";
        else if (base.postalSource !== "customer") { delete draft.address.post_code; draft.postalSource = null; }
    }
    const baseCmp = usePostal && base.postalSource !== "customer" ? { ...base, address: { ...base.address, post_code: undefined } } : base;
    const snapshot = (d: OrderDraft) => JSON.stringify([sortedItems(d.items), manual ? d.wanted : "", d.name, d.phone, ADDRESS_PARTS.map((k) => d.address[k] || "")]);
    const changed = snapshot(draft) !== snapshot(baseCmp);
    // Khách hỏi chuyện khác giữa chừng → router trả lời như thường. KHÔNG áp dụng khi AI vừa hỏi lại một chỗ của đơn (`issues`): câu
    // "đúng rồi" của khách là câu trả lời cho câu hỏi đó, không phải chuyện khác.
    if (!fresh && !changed && ex.confirm === "none" && !ex.cancel && !o.ordering && !base.issues.length) return { kind: "not_order" };

    draft.turns = base.turns + 1;
    if (draft.turns > o.orders.max_turns) { step("order", false, `quá ${o.orders.max_turns} lượt chưa xong đơn`); return { kind: "escalate", reason: "order_too_long" }; }
    if (ex.cancel) return compose("cancelled", { ...draft, status: "cancelled", confirm: null }, checkOrder(draft, catalog, o.rule, o.orders));

    // Hỏi lại chỗ địa chỉ nghi sai tối đa MAX_ISSUE_ROUNDS vòng — sau đó đọc lại cả đơn cho khách tự soát.
    if (draft.issues.length && base.issueRounds >= MAX_ISSUE_ROUNDS) draft.issues = [];
    // Tên tỉnh phải có trong danh mục địa lý chính thức của POS — không có thì hỏi lại đúng phần đó.
    if (o.deps.pos?.resolveGeo && draft.address.province && (changed || !draft.geo)) {
        try {
            const g = await o.deps.pos.resolveGeo(market, draft.address);
            if ("ids" in g) draft.geo = g.ids;
            else { draft.geo = null; if (base.issueRounds < MAX_ISSUE_ROUNDS) draft.issues = [...draft.issues, g.problem]; }
        } catch (e) { step("order_geo", false, errText(e)); }
    }
    // Mã bưu chính: khách không phải gõ — máy tra từ địa chỉ (dữ liệu chính thức của bưu điện, postal.ts). Tra được → điền; chưa rõ
    // khu → hỏi lại ĐÚNG chỗ đó (mỗi điều một lần); khách đưa mã → soát mã có khớp tỉnh / thành phố không.
    let postalReady = false;
    if (usePostal) {
        try {
            const adv = await o.deps.postal!.advise(market, draft.address);
            postalReady = adv.available;
            if (adv.available) {
                for (const [k, v] of Object.entries(adv.fill || {})) if (v && !draft.address[k as keyof typeof draft.address]) draft.address[k as keyof typeof draft.address] = v;
                if (adv.code && !draft.address.post_code) { draft.address.post_code = adv.code; draft.postalSource = "lookup"; }
                if (adv.question && !base.asked.includes(adv.question.key) && base.issueRounds < MAX_ISSUE_ROUNDS) {
                    draft.issues = [...draft.issues, adv.question.text];
                    draft.asked = [...base.asked, adv.question.key].slice(-40);
                }
                step("order_postal", true, `${draft.address.post_code ? `〒${draft.address.post_code} (${draft.postalSource === "lookup" ? "máy tra từ địa chỉ" : "khách đưa"})` : "chưa tra được mã"}${adv.question ? ` · ${base.asked.includes(adv.question.key) ? "đã hỏi rồi" : "hỏi lại"}: ${truncate(adv.question.text, 160)}` : ""}`);
            }
        } catch (e) { step("order_postal", false, errText(e)); }
    }
    // Có dữ liệu bưu chính → mã bưu chính không còn là thứ ĐÒI khách (tra không ra thì đơn vẫn lên, Sale tra giúp).
    const chk = checkOrder(draft, catalog, o.rule, o.orders, postalReady ? ["post_code"] : []);
    if (!draft.phone && looksLikeBadPhone(rawTexts.slice(0, 3), o.rule)) chk.invalid.push("phone_format");
    step("order_check", chk.complete, `thiếu: ${chk.missing.join(", ") || "—"} · sai: ${chk.invalid.join(", ") || "—"}${chk.pricing ? ` · tổng ${chk.pricing.total} ${chk.pricing.currency}` : ""}`);
    const priceIssue = chk.invalid.find((x) => PRICE_ISSUE.test(x));
    if (!manual && priceIssue) { manual = priceIssueNote(priceIssue); step("order", true, `${manual} → vẫn hỏi thông tin khách, xác nhận xong gửi Sale lên đơn tay`); }
    // Lên đơn tay: chỉ cần đủ THÔNG TIN KHÁCH (món khách muốn — khớp sản phẩm hoặc lời tóm tắt —, tên, SĐT, địa chỉ); không có giá.
    const eff: OrderCheck = !manual ? chk : (() => {
        const missing = chk.missing.filter((m) => m !== "items" || (!draft.items.length && !draft.wanted));
        const invalid = chk.invalid.filter((x) => !PRICE_ISSUE.test(x) && !x.startsWith("combo_") && !x.startsWith("out_of_stock"));
        return { missing, invalid, pricing: null, complete: !missing.length && !invalid.length };
    })();
    const hashOf = (d: OrderDraft, c: OrderCheck) => orderHash(d, c, manual ? `manual|${manualItems(d, catalog).join("|")}` : "");

    // Khách xác nhận ĐÚNG bản đọc lại vừa đưa: bản đó là tin page ngay trước lượt này, đã gửi thật (nếu đang gửi thật), và đơn
    // — món, giá, giảm, ship, tổng, tên, SĐT, địa chỉ — không đổi gì từ lúc đó (giá POS / phí ship đổi giữa chừng cũng tính là đổi).
    // Lượt CHỈ có ảnh (máy đọc chữ trong ảnh — vd khách gửi lại ảnh chụp bản đọc lại có chữ "reply OK") không phải lời "đồng ý": phải gõ / like.
    const photoOnly = o.turnMsgs.some((m) => m.kind === "customer" && !!m.imageText)
        && o.turnMsgs.every((m) => m.kind !== "customer" || (!String(m.text || "").trim() && !!m.imageText));
    if (photoOnly && ex.confirm === "yes") step("order", true, "lượt khách chỉ có ảnh — không tính là lời đồng ý đơn");
    if (base.status === "confirming" && ex.confirm === "yes" && !photoOnly && eff.complete && !changed) {
        const lastPage = [...o.prior].reverse().find((m) => m.kind !== "customer") || null;
        const seen = readbackStillLast(base.confirm, lastPage) && (!o.liveNow || base.confirm!.live);
        const same = !!base.confirm && base.confirm.hash === hashOf(draft, eff);
        // Bản đọc lại quá cũ (khách "ok" từ hôm qua mà lượt đó bị bỏ vì ngoài giờ / tag Sale — Sale có thể đã tự lên đơn) → đọc lại.
        const fresh2 = !!base.confirm?.at && o.now - base.confirm.at <= o.orders.confirm_valid_minutes * 60_000;
        if (seen && same && !fresh2) step("order", true, `bản đọc lại đã quá ${o.orders.confirm_valid_minutes} phút → đọc lại đơn`);
        if (seen && same && fresh2 && manual) return compose("handoff", { ...draft, status: "confirming" }, eff);
        if (seen && same && fresh2) {
            const create = buildPosOrder(draft, chk, catalog, o.rule, o.orders);
            if (!create) return { kind: "escalate", reason: "order_failed:build" };
            return compose("created", { ...draft, status: "confirming" }, chk, { ...create, ad_id: o.adId, post_id: o.postId });
        }
        if (!(seen && same)) step("order", true, !seen ? "khách 'ok' nhưng bản đọc lại không phải tin cuối / chưa gửi thật → đọc lại đơn" : "đơn đã đổi (giá / phí) từ lúc đọc lại → đọc lại đơn");
    }
    // Hết hàng (khi page bật soát tồn kho) → Sale lo ngay. Chưa có giá / sản phẩm lạ / combo chưa khai → lên đơn tay (ở trên).
    const needSale = chk.invalid.find((x) => x.startsWith("out_of_stock"));
    if (needSale) return { kind: "escalate", reason: `order_needs_sale:${needSale}` };
    // Khách nói đơn chưa đúng mà không nói sai chỗ nào → hỏi cần sửa gì (đừng gửi lại y nguyên bản đọc lại).
    if (base.status === "confirming" && ex.confirm === "no" && !changed && !draft.issues.length) {
        return compose("ask", { ...draft, status: "collecting", confirm: null }, eff, null, ["what_to_fix"]);
    }
    if (eff.complete && !draft.issues.length) return composeConfirm({ ...draft, status: "confirming" }, eff);
    return compose("ask", { ...draft, status: "collecting", confirm: null, issueRounds: base.issueRounds + (draft.issues.length ? 1 : 0) }, eff);

    function summaryOf(c: OrderCheck, d: OrderDraft): string {
        return c.pricing ? `${c.pricing.lines.map((l) => `${l.label} × ${l.quantity}`).join(", ")} · COD ${c.pricing.total} ${c.pricing.currency}`
            : manualItems(d, catalog).join(", ");
    }

    /** Bản đọc lại: [câu mở AI] + [khối đơn code dựng] + [câu kết AI]. */
    async function composeConfirm(d: OrderDraft, c: OrderCheck): Promise<OrderTurnResult> {
        let wrap: ReturnType<typeof parseConfirmWrap> = null;
        let problems: string[] = [];
        try {
            const p = buildConfirmPrompt({ pageName: o.page.name, persona: o.S.persona, language, voice: o.S.voice, customerName: d.name,
                sideQuestions: o.sideQuestions, sideKnowledge: o.sideKnowledge });
            for (let i = 0; i < 2; i++) {
                const sys = i === 0 ? p.system : `${p.system}\nIMPORTANT: write everything ONLY in ${LANGUAGE_NAMES[language] || language}, and mention no price or amount.`;
                wrap = await callJson(o.deps, o.usage, "generate", sys, p.user, Math.min(o.S.max_tokens, 400), o.S.temperature, parseConfirmWrap);
                if (!wrap) break;
                const prose = `${wrap.intro}\n${wrap.outro}`.split(d.name || "\u0000").join(" ");
                problems = checkConfirmWrap(`${wrap.intro}\n${wrap.outro}`, o.S.reveal_phrases, `${catalog.map((x) => x.displayName).join("\n")}\n${o.sideQuestions.length ? o.sideKnowledge : ""}`,
                    c.pricing ? [...c.pricing.lines.flatMap((l) => [l.unitPrice, l.amount]), c.pricing.subtotal, c.pricing.discount, c.pricing.shipping, c.pricing.total] : []);
                if (!answerLanguageOk(prose, language)) problems.push("language_mismatch");
                if (!problems.length) break;
            }
        } catch (e) {
            step("order_compose", false, errText(e));
            return { kind: "escalate", reason: "ai_error" };
        }
        // AI viết hỏng → vẫn đọc lại được: câu mở / kết trống, nhãn tiếng Anh — khối đơn do code dựng mới là phần quan trọng.
        const usable = wrap && !problems.length ? wrap : null;
        step("order_compose", true, usable ? "bước confirm" : `bước confirm — câu mở / kết của AI bị bỏ (${problems.join(", ") || "JSON hỏng"}), chỉ gửi khối đơn`);
        const block = manual ? manualSummary(d, catalog, usable?.labels) : orderSummary(d, c, usable?.labels);
        const answer = [usable?.intro, block, usable?.outro].filter(Boolean).join("\n\n");
        return { kind: "reply", step: "confirm", answer, draft: d, check: c, create: null, summary: summaryOf(c, d), confirm: { text: answer, hash: hashOf(d, c) },
            manual, items: manualItems(d, catalog),
            // Câu hỏi kèm chưa được trả lời (không có dữ liệu / câu mở của AI bị bỏ) → order-step báo Sale trả lời giúp.
            sideUnanswered: o.sideQuestions.length && !(usable?.sideAnswered && o.sideKnowledge) ? o.sideQuestions : [] };
    }

    async function compose(s: Exclude<OrderStep, "confirm">, d: OrderDraft, c: OrderCheck, create: PosOrderInput | null = null, extra: string[] = []): Promise<OrderTurnResult> {
        const facts = orderFacts(d, c, catalog);
        // Địa chỉ còn trống HẾT → hỏi gộp "địa chỉ nhận hàng" (đừng liệt kê tỉnh / thành phố / khu / số nhà như điền biểu mẫu); thiếu một
        // phần thì mới hỏi đúng phần đó.
        const keys = [...c.missing, ...c.invalid, ...extra];
        const requiredAddr = o.rule.required.filter((part) => !(usePostal && part === "post_code")).map((part) => `address.${part}`);
        const wholeAddress = requiredAddr.length > 1 && requiredAddr.every((k) => keys.includes(k));
        const labels = (wholeAddress ? [...keys.filter((k) => !k.startsWith("address.")), "address.full"] : keys)
            .map((k) => o.rule.labels?.[k] || PART_LABELS[k] || k);
        // Khách ĐÃ xác nhận đơn: câu báo "đã lên đơn" của AI hỏng (sai ngôn ngữ, có số lạ, AI lỗi) không được làm mất đơn — dùng câu
        // soạn sẵn theo ngôn ngữ (talpha_rules.json → orders.created_messages).
        const fallback = s === "created" || s === "handoff" ? (o.orders.created_messages[String(language).slice(0, 2)] || o.orders.created_messages.en || "") : "";
        const reply = (text: string, sideAnswered: boolean): OrderTurnResult => ({ kind: "reply", step: s, answer: text.split(PHONE_SLOT).join(d.phone || ""), draft: d, check: c,
            create, summary: summaryOf(c, d), confirm: null, manual, items: manualItems(d, catalog),
            // Câu hỏi kèm chưa được trả lời (kể cả ở bước đã lên đơn / huỷ — câu đó không trả lời câu hỏi kèm) → order-step báo Sale.
            sideUnanswered: o.sideQuestions.length && !(s === "ask" && sideAnswered) ? o.sideQuestions : [] });
        const side = s === "ask" ? o.sideQuestions : [];
        let msg: string | null = null;
        let sideAnswered = false;
        // Câu chốt đơn được nhắc thời gian giao hàng — con số phải có trong mục kiến thức đã tìm (soát ở checkOrderMessage).
        const delivery = s === "created" || s === "handoff" ? o.deliveryKnowledge || "" : "";
        // Căn cứ con số: dữ kiện đơn + kiến thức + những gì SHOP đã nói trong hội thoại (giá shop vừa báo "1 set ¥8,999" không phải bịa).
        const shopSaid = o.prior.filter((m) => m.kind !== "customer").slice(-12).map((m) => m.text || "").join("\n");
        const source = `${facts}\n${side.length ? o.sideKnowledge : ""}\n${delivery}\n${shopSaid}`;
        let problems: string[] = [];
        try {
            const p = buildComposePrompt({ step: s, pageName: o.page.name, persona: o.S.persona, language, facts, maxChars: o.S.max_answer_chars,
                voice: o.S.voice, missingLabels: labels, sideQuestions: side, sideKnowledge: o.sideKnowledge,
                doubts: d.issues.length > 0, dayPart: dayPart(o.now, o.rule.timezone), deliveryKnowledge: delivery,
                history: orderLines([...o.prior, ...o.turnMsgs], o.rule, 12), itemsJustGiven: s === "ask" && !!(ex?.items?.length || ex?.wanted) });
            // Viết sai ngôn ngữ (model trôi theo chữ trong dữ kiện) → viết lại MỘT lần, nhắc rõ ngôn ngữ.
            for (let i = 0; i < 2; i++) {
                const sys = i === 0 ? p.system : problems.some((x) => x.startsWith("ungrounded_number"))
                    ? `${p.system}\nIMPORTANT: your previous message mentioned a price or number that is not in <order>. Do not mention any price or amount.`
                    : `${p.system}\nIMPORTANT: your previous message was in the wrong language. Write the whole message ONLY in ${LANGUAGE_NAMES[language] || language}.`;
                const out = await callJson(o.deps, o.usage, "generate", sys, p.user, o.S.max_tokens, o.S.temperature, parseCompose);
                msg = out?.message ?? null;
                if (!msg) break;
                sideAnswered = !!out?.sideAnswered && !!o.sideKnowledge;
                problems = checkOrderMessage(msg, source, o.customerText, o.S.reveal_phrases);
                // Câu chốt đơn: MỌI chữ số (kể cả một chữ số — "3-5 ngày") phải là số nằm trong KHOẢNG THỜI GIAN ghi ở mục kiến thức về giao
                // hàng (durationDigits — không tính giá / số lượng cũng nằm trong mục đó), hoặc trong tên sản phẩm ("18K"). checkOrderMessage
                // chỉ soát số ≥ 2 chữ số, và dữ kiện đơn có sẵn số lượng / giá nên "giao 1-2 ngày" bịa vẫn lọt.
                if (s === "created" || s === "handoff") {
                    const digits = (t: string) => t.normalize("NFKC").match(/\d+/g) || [];
                    const allowed = new Set([...durationDigits(delivery), ...digits(catalog.map((x) => x.displayName).join("\n"))]);
                    const stray = digits(msg.split(PHONE_SLOT).join(" ")).filter((n) => !allowed.has(n));
                    if (stray.length) problems.push(`ungrounded_number:${stray.slice(0, 3).join(",")}`);
                }
                // Đoán ngôn ngữ của CÂU, không tính tên / địa chỉ khách chép nguyên văn (địa chỉ chữ Nhật trong câu tiếng Anh là đúng).
                const quoted = [d.name, ...ADDRESS_PARTS.map((k) => d.address[k]), ...catalog.map((x) => x.displayName)].filter((x): x is string => !!x && x.length >= 2);
                const prose = quoted.sort((a, b) => b.length - a.length).reduce((m, part) => m.split(part).join(" "), msg);
                if (!answerLanguageOk(prose, language)) problems.push("language_mismatch");
                if (!problems.includes("language_mismatch") && !problems.some((x) => x.startsWith("ungrounded_number"))) break;
            }
        } catch (e) {
            step("order_compose", false, errText(e));
            if (fallback) return reply(fallback, false);
            return { kind: "escalate", reason: "ai_error" };
        }
        // Chỉ còn lệch ngôn ngữ sau 2 lần viết → vẫn gửi câu đó (không chuyển Sale — user 30/11/2026: "vẫn trao đổi bình thường").
        if (msg && problems.length && problems.every((x) => x === "language_mismatch")) {
            step("order_compose", true, `bước ${s} — câu chưa đúng ngôn ngữ ${language}, vẫn gửi · "${truncate(redactPii(msg), 120)}"`);
            return reply(msg, sideAnswered);
        }
        if (!msg || problems.length) {
            // Ghi kèm đầu câu AI đã viết (che SĐT) — để biết vì sao câu bị loại (vd sai ngôn ngữ) khi xem Nhật ký AI.
            step("order_compose", false, `${problems.join(", ") || "JSON không hợp lệ"}${fallback ? " → dùng câu soạn sẵn" : ""}${msg ? ` · AI viết: "${truncate(redactPii(msg), 160)}"` : ""}`);
            if (fallback) return reply(fallback, false);
            return { kind: "escalate", reason: msg ? `answer_rejected:${problems[0]}` : "generation_invalid" };
        }
        step("order_compose", true, `bước ${s}`);
        return reply(msg, sideAnswered);
    }
}
