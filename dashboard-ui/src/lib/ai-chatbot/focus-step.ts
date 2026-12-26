// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — chat theo SẢN PHẨM (21/12/2026). Món của hội thoại (camp → món / món mặc định của page) do deps.focus đưa vào
// (focus-pg.ts); file này: tin CHÀO HÀNG soạn sẵn (không gọi AI — thay Botcake khi page bật "AI chào hàng"), ảnh của món theo tag,
// độ trễ trả lời từng lượt. Tin chào đi đủ các chốt của một tin gửi khách: đọc lại hội thoại ngay trước khi gửi (preSend), giãn nhịp
// page, outbox riêng từng tin ("<lượt>" tin đầu, "<lượt>#g<n>" tin sau, "<lượt>#img" ảnh). Chế độ thử: không gửi, nhật ký ghi tin + ảnh.
// ═══════════════════════════════════════════════════════════════════
import type { ConversationSnapshot, GeneratedAnswer, KbImage, ProductFocus, TraceStep } from "./types";
import type { RouterOutcome } from "./router";
import type { ImageStepCtx } from "./image-step";
import type { TurnAnalysis } from "./pos-detect";
import { canSendLive } from "./settings";
import { errText, saveState, sendTurnImages } from "./router-support";
import { MESSAGE_BREAK } from "./generator";

/**
 * Tin chào soạn sẵn → các phần gửi lần lượt. Dòng chỉ có "---" tách tin; dòng chỉ có "[ảnh]" là chỗ gửi ảnh tag Chào hàng.
 * Không có "[ảnh]" thì ảnh đi sau tin đầu (kiểu Botcake: lời chào → ảnh → giá → câu hỏi).
 */
export type GreetingPart = { kind: "text"; text: string } | { kind: "images" };
export function greetingParts(text: string): GreetingPart[] {
    const out: GreetingPart[] = [];
    let buf: string[] = [];
    const flush = () => { const t = buf.join("\n").trim(); if (t) out.push({ kind: "text", text: t }); buf = []; };
    for (const line of String(text || "").split(/\r?\n/)) {
        const t = line.trim();
        if (/^-{3,}$/.test(t)) flush();
        else if (/^\[(ảnh|anh|image|images|img)\]$/i.test(t)) { flush(); if (!out.some((p) => p.kind === "images")) out.push({ kind: "images" }); }
        else buf.push(line);
    }
    flush();
    if (out.some((p) => p.kind === "text") && !out.some((p) => p.kind === "images")) out.splice(1, 0, { kind: "images" });
    return out;
}

/** Chờ thêm 0…max giây, cố định theo lượt (xếp lại job không làm mốc chạy lùi / tiến). AI trả lời 25–30 giây sau tin cuối của khách. */
export function turnJitterSeconds(turnId: string, max: number): number {
    if (!(max > 0)) return 0;
    let h = 0;
    for (const ch of String(turnId)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return h % (Math.floor(max) + 1);
}

/** Lần đầu khách nhắn page: chưa có tin nào phía page (người / bot / AI) trước lượt này, và đọc được tới tin đầu hội thoại. */
export function isFirstContact(snap: ConversationSnapshot, turn: TurnAnalysis): boolean {
    // Tin "hệ thống" phía page (không tên người gửi) KHÔNG tính là page đã trả lời: khách bấm quảng cáo nhắn tin thì hội thoại mở đầu bằng
    // dấu ad_click, câu "… đã trả lời một quảng cáo" và câu chào mẫu của quảng cáo do Meta gửi (21/12/2026, đo trên page Marikit).
    return snap.complete && !turn.priorMessages.some((m) => m.kind !== "customer" && m.kind !== "system");
}

const TAG_LABEL: Record<string, string> = {
    greeting: "ảnh chào hàng", price: "ảnh báo giá", feedback: "ảnh khách phản hồi", certificate: "giấy chứng nhận", all_variants: "tất cả mẫu",
    closeup: "cận cảnh", size: "kích thước / đeo thử", box: "hộp, đóng gói", reminder: "ảnh nhắc khách",
};
/** Tag ảnh → chữ cho AI biết ảnh dùng khi nào ("mẫu Tháng 9", "cận cảnh"). */
export function imageTagText(tags: string[]): string {
    return tags.map((t) => t.startsWith("variant:") ? `mẫu ${t.slice(8)}` : t.startsWith("custom:") ? t.slice(7) : TAG_LABEL[t] || "").filter(Boolean).join(", ");
}

/**
 * Ảnh của món đưa AI chọn: bỏ ảnh đã gửi hội thoại này (trừ ảnh MẪU — khách chọn đúng mẫu thì gửi lại được), ảnh khách phản hồi theo
 * luật page (never / when_doubt / always). Ảnh tag Chào hàng chỉ dùng ở tin chào nhưng khách xin xem ảnh thì vẫn đưa.
 */
export function focusOffered(focus: ProductFocus, sentIds: number[], feedback: "never" | "when_doubt" | "always", doubt: boolean): KbImage[] {
    const sent = new Set(sentIds);
    return focus.images
        .filter((im) => !sent.has(im.id) || im.tags.some((t) => t.startsWith("variant:")))
        .filter((im) => !im.tags.includes("feedback") || feedback === "always" || (feedback === "when_doubt" && doubt))
        .map((im) => ({
            id: im.id, pageId: "", entryId: null, kind: im.tags.includes("feedback") ? "feedback" as const : "product" as const,
            title: [imageTagText(im.tags), im.title].filter(Boolean).join(" — "),
        }));
}

/** Ảnh AI chọn (chỉ ảnh đã đưa); khách xin xem ảnh mà AI không chọn → ảnh đầu của món (không phải ảnh phản hồi). */
export function pickFocusImages(gen: Pick<GeneratedAnswer, "imageIds">, offered: KbImage[], max: number, wantsImages: boolean): KbImage[] {
    let picked = gen.imageIds.map((id) => offered.find((o) => o.id === id)).filter((im): im is KbImage => !!im);
    if (wantsImages && !picked.length) picked = offered.filter((im) => im.kind === "product");
    return [...new Map(picked.map((im) => [im.id, im])).values()].slice(0, Math.max(0, max));
}

/**
 * Khách hỏi giá → gửi kèm ảnh báo giá, không chỉ chữ (21/12/2026 — Tuân: "quy luật chung cho bot khi hỏi giá sẽ gửi kèm ảnh báo giá chứ
 * không phải mỗi text"): ảnh tag Báo giá của món (chưa gửi ở hội thoại này — `offered` đã bỏ ảnh đã gửi) đứng đầu, rồi ảnh AI chọn. Món
 * chưa có ảnh Báo giá mà AI không chọn ảnh nào → ảnh Chào hàng đầu tiên chưa gửi, để câu báo giá có ảnh đi kèm.
 */
export function addPriceImages(chosen: KbImage[], offered: KbImage[], images: ProductFocus["images"], max: number): KbImage[] {
    const avail = new Map(offered.map((im) => [im.id, im]));
    const tagged = (tag: string) => images.filter((im) => im.tags.includes(tag) && avail.has(im.id)).map((im) => avail.get(im.id) as KbImage);
    let extra = tagged("price");
    if (!extra.length && !chosen.length) extra = tagged("greeting").filter((im) => im.kind === "product").slice(0, 1);
    return [...new Map([...extra, ...chosen].map((im) => [im.id, im])).values()].slice(0, Math.max(0, max));
}

/**
 * Khách hỏi có phải vàng / vàng thật không → kèm ảnh tag Giấy chứng nhận của món (26/12/2026 — Tuân: "khi khách hỏi vàng gold hay không
 * thì trả lời 18k gold saudi … kèm theo gửi ảnh chứng nhận"). Gửi LẠI cả khi tin chào đã gửi ảnh đó (tin chào Birthstone / cỏ 4 lá có sẵn
 * ảnh chứng nhận — `focusOffered` bỏ ảnh đã gửi nên AI không chọn lại được), trừ ảnh vừa đi ở chính lượt này (`skip`: tin chào lượt đầu).
 * Ảnh chứng nhận đứng đầu, rồi ảnh đã chọn.
 */
export function addCertificateImages(chosen: KbImage[], images: ProductFocus["images"], max: number, skip: number[] = []): KbImage[] {
    const skipped = new Set(skip);
    const certs: KbImage[] = images.filter((im) => im.tags.includes("certificate") && !skipped.has(im.id)).map((im) => ({
        id: im.id, pageId: "", entryId: null, kind: im.tags.includes("feedback") ? "feedback" as const : "product" as const,
        title: [imageTagText(im.tags), im.title].filter(Boolean).join(" — "),
    }));
    return [...new Map([...certs, ...chosen].map((im) => [im.id, im])).values()].slice(0, Math.max(0, max));
}

/**
 * Tin chào đã gửi (hoặc đã soạn — chế độ thử) cho lượt đầu. Router đi tiếp: khách hỏi luôn ở tin đầu (bấm câu hỏi có sẵn của quảng cáo:
 * "Can I customize this?" · "What are your available colors?" · "How long does it take to ship my item" — 21/12/2026, page Birthstone,
 * khách Meicey Debaudin chỉ nhận tin chào) thì AI trả lời các câu đó sau tin chào; không thì lượt ghi là "greeting".
 */
export type Greeted = { text: string; imageIds: number[]; sentMessageId: string | null; shadow: boolean };

/** Gửi tin chào soạn sẵn của món. null = không có tin chào → lượt đi tiếp như thường. */
export async function runGreeting(c: Omit<ImageStepCtx, "classification" | "questions"> & { focus: ProductFocus }): Promise<{ stop: RouterOutcome } | { greeted: Greeted } | null> {
    const { deps, pageId, conversationId, turnId, trace, focus } = c;
    const parts = greetingParts(focus.greeting);
    const texts = parts.filter((p): p is { kind: "text"; text: string } => p.kind === "text").map((p) => p.text);
    if (!texts.length) return null;
    const imageIds = focus.images.filter((im) => im.tags.includes("greeting")).map((im) => im.id).slice(0, Math.max(1, c.S.images.max_per_turn));
    const all = texts.join(MESSAGE_BREAK);
    trace.push({ step: "greeting", ok: true, detail: `${focus.name}: ${texts.length} tin + ${imageIds.length} ảnh chào hàng` });

    const pre = await c.preSend(all, null, []);
    if ("stop" in pre) return { stop: pre.stop };
    const { S2, page2 } = pre;
    const remember = (replied: boolean) => saveState(deps, pageId, conversationId, c.state,
        { language: c.state?.language || S2.voice.language.split("-")[0] || "", products: [], intent: "greeting", replied });
    if (!canSendLive(S2, conversationId)) {
        await remember(false);
        return { greeted: { text: all, imageIds, sentMessageId: null, shadow: true } };
    }
    if (!page2.canSend) return { stop: await c.escalate("no_page_token", { draft: all }) };
    const paced = await c.pace(S2);
    if (paced) return { stop: paced };

    let firstId: string | null = null;
    let sentImages: number[] = [];
    let n = 0;
    for (const p of parts) {
        if (p.kind === "images") {
            if (imageIds.length && !sentImages.length) sentImages = await sendTurnImages(deps, pageId, conversationId, turnId, imageIds, trace);
            continue;
        }
        if (n === 0) {
            const delivered = await c.send(p.text, []);
            if ("stop" in delivered) return { stop: delivered.stop };
            firstId = delivered.sent.messageId || null;
        } else if (!(await sendExtra(c, `${turnId}#g${n}`, p.text, trace, `tin chào ${n + 1}`))) break;
        n++;
    }
    await remember(true);
    return { greeted: { text: all, imageIds: sentImages, sentMessageId: firstId, shadow: false } };
}

/**
 * Tin thứ 2 trở đi của một lượt (tin chào, câu trả lời tách theo từng câu hỏi): outbox riêng, lỗi thì dừng (khách đã có tin đầu — không
 * chuyển Sale vì thiếu một tin).
 */
export async function sendExtra(c: { deps: ImageStepCtx["deps"]; pageId: string; conversationId: string }, key: string, text: string, trace: TraceStep[],
    label: string): Promise<boolean> {
    try {
        if (!(await c.deps.store.reserveOutbox(c.pageId, c.conversationId, key, text))) return false;
        const r = await c.deps.chat.sendText(c.pageId, c.conversationId, text);
        await c.deps.store.finishOutbox(c.pageId, c.conversationId, key, r.ok ? "sent" : r.ambiguous ? "unknown" : "failed", r.messageId || null, r.error || null);
        trace.push({ step: "send", ok: r.ok, detail: r.ok ? label : r.error });
        return r.ok;
    } catch (e) {
        trace.push({ step: "send", ok: false, detail: errText(e) });
        return false;
    }
}
