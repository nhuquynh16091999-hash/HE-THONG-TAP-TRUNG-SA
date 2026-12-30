// CHẤM TỪNG HỘI THOẠI BOT ĐÃ CHAT — THUẦN (có test). Vào: tin nhắn đã che SĐT + dấu hiệu chốt đơn (load.ts). Ra: kết cục từng
// hội thoại, chỗ khách rớt, phễu, bảng theo page, bản chép hội thoại gọn để đưa AI. Mọi CON SỐ trên màn do file này đếm; AI
// (report.ts) chỉ đọc hội thoại và viết nhận xét, không được tự đếm.
import type { CoachConfig } from "./config";

export type Speaker = "khach" | "bot" | "page";
export type Msg = { from: Speaker; at: string | null; text: string; images: number };
export type RunRow = { at: string; decision: string; reason: string; intent: string | null };
/** Cách nối được hội thoại với đơn POS: SĐT khách nhắn = SĐT trên đơn · bot điền đơn POS · tên khách + page trùng. */
export type OrderMatch = "sdt" | "pos_fill" | "ten" | null;
export type ConvInput = {
    page_id: string; conversation_id: string; page_name: string; market: string | null;
    messages: Msg[]; runs: RunRow[]; has_phone: boolean; order: OrderMatch; draft_status: string | null; sale_queue: boolean;
};

export type Outcome = "co_don" | "de_sdt" | "chuyen_sale" | "cho_tra_loi" | "khach_im" | "dang_chat";
export const OUTCOME_LABELS: Record<Outcome, string> = {
    co_don: "Có đơn POS", de_sdt: "Khách để SĐT, chưa thấy đơn", chuyen_sale: "Chuyển sale, chưa có SĐT",
    cho_tra_loi: "Khách hỏi câu cuối không ai trả lời", khach_im: "Khách im sau câu của page", dang_chat: "Còn đang chat",
};
export type DropStage = "chua_bao_gia" | "sau_bao_gia" | "dang_tu_van" | "luc_xin_thong_tin" | "co_sdt_chua_don";
export const DROP_LABELS: Record<DropStage, string> = {
    chua_bao_gia: "Chưa kịp báo giá", sau_bao_gia: "Im ngay sau khi báo giá", dang_tu_van: "Đang hỏi thêm thì bỏ",
    luc_xin_thong_tin: "Bỏ lúc xin thông tin đặt hàng", co_sdt_chua_don: "Đã để SĐT nhưng chưa có đơn",
};

export type ConvView = {
    code: string; page_id: string; conversation_id: string; page_name: string; market: string | null;
    outcome: Outcome; drop: DropStage | null; order: OrderMatch;
    first_at: string | null; last_at: string | null;
    customer_msgs: number; bot_msgs: number; page_msgs: number;
    got_price: boolean; replied_after_price: boolean; repeated: boolean; slow_waits: number; reply_seconds: number[];
    escalations: string[]; transcript: string; hash: string;
};

const MSG_CAP = 280, HEAD_CAP = 1500, TAIL_CAP = 1100;
// Tiền kèm số: "AED 149", "¥8,999", "249 AED", "1.290.000đ", "NT$ 1,280".
const PRICE_RE = /(?:AED|SAR|SGD|S\$|NT\$|NTD|TWD|JPY|USD|VND|¥|￥|\$|₫|円|元|﷼|د\.إ)\s?\d|\d[\d.,]*\s?(?:AED|SAR|SGD|NTD|TWD|JPY|USD|VND|yen|円|元|₫|đ\b|k\b)/i;
// Câu kết của khách, không cần ai trả lời ("ok", "thanks po", 👍…).
const ACK_RE = /^(?:(?:ok+(?:ay)?|oke+|k+|yes|yep|sure|noted|thanks?(?: you)?|thank u|ty|po|salamat|sige|cảm ơn|cam on|ạ|vâng|dạ|nhé|はい|ありがとう(?:ございます)?|謝謝|谢谢|好的?|شكرا|تمام)[\s,!.。~]*)+$/i;
const squash = (s: string) => String(s || "").replace(/\s+/g, " ").trim();
// Cắt chuỗi có thể chém đôi một biểu tượng cảm xúc (2 nửa mã): nửa lẻ làm cả lượt gọi AI bị từ chối (HTTP 400 — đo 30/12/2026, 1 trong
// 8 lô thật). Mọi chỗ cắt chữ trước khi đưa AI phải qua hàm này.
export const wellFormed = (s: string) => s.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "");
const cut = (s: string, max: number) => (s.length > max ? `${wellFormed(s.slice(0, max - 1))}…` : s);
const hasLetters = (s: string) => /[\p{L}\p{N}]/u.test(s);

/** Mã ngắn đứng yên qua các lượt (H + 5 ký tự) — bằng chứng trong bản đề xuất trỏ về hội thoại bằng mã này. */
export function fnv(s: string): string {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return (h >>> 0).toString(36);
}
export const convCode = (pageId: string, conversationId: string) => `H${fnv(`${pageId}|${conversationId}`).padStart(5, "0").slice(-5).toUpperCase()}`;

const gapText = (ms: number) => (ms >= 86_400_000 ? `+${Math.round(ms / 86_400_000)} ngày` : ms >= 3_600_000 ? `+${Math.round(ms / 3_600_000)} giờ` : `+${Math.round(ms / 60_000)} phút`);
const LABEL: Record<Speaker, string> = { khach: "KHÁCH", bot: "BOT", page: "PAGE" };

/** Bản chép gọn để đưa AI: mỗi tin một dòng, ghi khoảng lặng ≥ 30 phút, cắt giữa nếu quá dài. */
export function renderTranscript(messages: Msg[]): string {
    const lines: string[] = [];
    let prev: number | null = null;
    for (const m of messages) {
        const t = m.at ? Date.parse(m.at) : NaN;
        if (prev != null && Number.isFinite(t) && t - prev >= 30 * 60_000) lines.push(`(${gapText(t - prev)})`);
        if (Number.isFinite(t)) prev = t;
        const body = [cut(squash(m.text), MSG_CAP), m.images ? `[${m.images} ảnh]` : ""].filter(Boolean).join(" ");
        if (body) lines.push(`${LABEL[m.from]}: ${body}`);
    }
    const all = lines.join("\n");
    if (all.length <= HEAD_CAP + TAIL_CAP) return all;
    return `${wellFormed(all.slice(0, HEAD_CAP))}\n(… lược đoạn giữa …)\n${wellFormed(all.slice(-TAIL_CAP))}`;
}

export function viewConversation(c: ConvInput, cfg: CoachConfig, nowMs: number): ConvView {
    const msgs = c.messages.filter((m) => squash(m.text) || m.images);
    const times = msgs.map((m) => (m.at ? Date.parse(m.at) : NaN)).filter(Number.isFinite);
    const firstPrice = msgs.findIndex((m) => m.from !== "khach" && PRICE_RE.test(m.text));
    const repliedAfterPrice = firstPrice >= 0 && msgs.slice(firstPrice + 1).some((m) => m.from === "khach" && hasLetters(m.text));

    // Khách nhắn → tin kế tiếp của page: tính từ tin ĐẦU của một lượt khách nhắn liền nhau.
    const replySeconds: number[] = [];
    let waitFrom: number | null = null;
    for (const m of msgs) {
        const t = m.at ? Date.parse(m.at) : NaN;
        if (!Number.isFinite(t)) continue;
        if (m.from === "khach") { if (waitFrom == null) waitFrom = t; }
        else if (waitFrom != null) { replySeconds.push(Math.max(0, Math.round((t - waitFrom) / 1000))); waitFrom = null; }
    }
    // Cùng một câu dài gửi lại ≥ 2 lần (bot chào giá lại từ đầu thay vì trả lời câu hỏi).
    const seen = new Map<string, number>();
    for (const m of msgs) {
        if (m.from === "khach") continue;
        const k = squash(m.text).toLowerCase().slice(0, 90);
        if (k.length >= 40) seen.set(k, (seen.get(k) || 0) + 1);
    }
    const last = msgs[msgs.length - 1];
    const lastMs = times.length ? Math.max(...times) : NaN;
    const open = Number.isFinite(lastMs) && nowMs - lastMs < cfg.open_hours * 3_600_000;
    const escalated = c.sale_queue || c.runs.some((r) => r.decision === "escalated");
    const lastNeedsReply = !!last && last.from === "khach" && hasLetters(last.text) && !ACK_RE.test(squash(last.text));

    const outcome: Outcome = c.order ? "co_don" : c.has_phone ? "de_sdt" : open ? "dang_chat"
        : escalated ? "chuyen_sale" : lastNeedsReply ? "cho_tra_loi" : "khach_im";
    const asking = !!c.draft_status;
    const drop: DropStage | null = outcome === "co_don" || outcome === "dang_chat" ? null
        : c.has_phone ? "co_sdt_chua_don" : asking ? "luc_xin_thong_tin"
        : firstPrice < 0 ? "chua_bao_gia" : repliedAfterPrice ? "dang_tu_van" : "sau_bao_gia";

    const transcript = renderTranscript(msgs);
    return {
        code: convCode(c.page_id, c.conversation_id), page_id: c.page_id, conversation_id: c.conversation_id, page_name: c.page_name, market: c.market,
        outcome, drop, order: c.order,
        first_at: times.length ? new Date(Math.min(...times)).toISOString() : null, last_at: Number.isFinite(lastMs) ? new Date(lastMs).toISOString() : null,
        customer_msgs: msgs.filter((m) => m.from === "khach").length, bot_msgs: msgs.filter((m) => m.from === "bot").length, page_msgs: msgs.filter((m) => m.from === "page").length,
        got_price: firstPrice >= 0, replied_after_price: repliedAfterPrice, repeated: [...seen.values()].some((n) => n >= 2),
        slow_waits: replySeconds.filter((s) => s > cfg.slow_reply_minutes * 60).length, reply_seconds: replySeconds,
        escalations: [...new Set(c.runs.filter((r) => r.decision === "escalated").map((r) => r.reason.split(":").slice(0, 2).join(":")))],
        transcript, hash: fnv(`${outcome}|${transcript}`),
    };
}

export type PageRow = { page_id: string; page_name: string; market: string | null; convs: number; closed: number; phone: number; orders: number; silent_after_price: number; unanswered: number };
export type Metrics = {
    convs: number; closed: number; open: number;
    outcomes: Record<Outcome, number>; drops: Record<DropStage, number>;
    /** Phễu cộng dồn trên hội thoại ĐÃ KẾT THÚC (không tính hội thoại còn đang chat). */
    funnel: { khach_nhan: number; duoc_bao_gia: number; nhan_tiep_sau_gia: number; de_sdt: number; co_don: number };
    order_by: Record<"sdt" | "pos_fill" | "ten", number>;
    reply_median_seconds: number | null; slow_convs: number; repeated_convs: number;
    escalation_reasons: { reason: string; convs: number }[];
    pages: PageRow[];
    from: string | null; to: string | null;
};

const median = (xs: number[]) => {
    if (!xs.length) return null;
    const s = [...xs].sort((a, b) => a - b), mid = s.length >> 1;
    return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
};

/** `label`: đổi mã lý do chuyển sale thành nhãn trước khi đếm — hai mã cùng nhãn thì gộp, mỗi hội thoại đếm một lần. */
export function buildMetrics(views: ConvView[], label: (reason: string) => string = (r) => r): Metrics {
    const done = views.filter((v) => v.outcome !== "dang_chat");
    const count = <K extends string>(keys: readonly K[], pick: (v: ConvView) => K | null, from = views) =>
        Object.fromEntries(keys.map((k) => [k, from.filter((v) => pick(v) === k).length])) as Record<K, number>;
    const hasPhone = (v: ConvView) => v.outcome === "co_don" || v.outcome === "de_sdt";
    const reasons = new Map<string, number>();
    for (const v of views) for (const r of new Set(v.escalations.map(label))) reasons.set(r, (reasons.get(r) || 0) + 1);
    const pages = new Map<string, PageRow>();
    for (const v of views) {
        const p = pages.get(v.page_id) || { page_id: v.page_id, page_name: v.page_name, market: v.market, convs: 0, closed: 0, phone: 0, orders: 0, silent_after_price: 0, unanswered: 0 };
        p.convs++;
        if (v.outcome !== "dang_chat") p.closed++;
        if (hasPhone(v)) p.phone++;
        if (v.outcome === "co_don") p.orders++;
        if (v.drop === "sau_bao_gia") p.silent_after_price++;
        if (v.outcome === "cho_tra_loi") p.unanswered++;
        pages.set(v.page_id, p);
    }
    const days = views.flatMap((v) => [v.first_at, v.last_at]).filter((x): x is string => !!x).sort();
    return {
        convs: views.length, closed: done.length, open: views.length - done.length,
        outcomes: count(["co_don", "de_sdt", "chuyen_sale", "cho_tra_loi", "khach_im", "dang_chat"] as const, (v) => v.outcome),
        drops: count(["chua_bao_gia", "sau_bao_gia", "dang_tu_van", "luc_xin_thong_tin", "co_sdt_chua_don"] as const, (v) => v.drop),
        funnel: {
            khach_nhan: done.filter((v) => v.customer_msgs > 0).length,
            duoc_bao_gia: done.filter((v) => v.got_price).length,
            nhan_tiep_sau_gia: done.filter((v) => v.replied_after_price).length,
            de_sdt: done.filter(hasPhone).length,
            co_don: done.filter((v) => v.outcome === "co_don").length,
        },
        order_by: count(["sdt", "pos_fill", "ten"] as const, (v) => v.order),
        reply_median_seconds: median(views.flatMap((v) => v.reply_seconds)),
        slow_convs: views.filter((v) => v.slow_waits > 0).length, repeated_convs: views.filter((v) => v.repeated).length,
        escalation_reasons: [...reasons.entries()].map(([reason, convs]) => ({ reason, convs })).sort((a, b) => b.convs - a.convs).slice(0, 8),
        pages: [...pages.values()].sort((a, b) => b.convs - a.convs),
        from: days[0]?.slice(0, 10) || null, to: days[days.length - 1]?.slice(0, 10) || null,
    };
}
