// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — cài đặt RIÊNG từng page (THUẦN, có test). 29/11/2026, migration 0011: ai_bot_pages.settings (jsonb) PHỦ lên
// cài đặt chung. Khoá không có = theo cài đặt chung. Gồm: chế độ thử / gửi thật + hội thoại thử, mô tả shop (persona), giọng
// (xưng hô, ngôn ngữ chính, lời chào, câu kết, emoji), giờ AI làm việc, câu báo khách khi chuyển Sale, tag, chủ đề không trả lời,
// luật gửi ảnh.
//
// Công tắc tổng (`enabled`), model, trần chi phí… CHỈ ở cài đặt chung — page không phủ được.
// ═══════════════════════════════════════════════════════════════════
import type { AiSettings } from "./settings";
import { normalizeText } from "./text";
import { parseOrderProducts, type OrderProduct } from "./order-rules";
import { parseNurture } from "./nurture";
import { parsePosFill } from "./pos-fill";
import { ownerRulesBlock, rulesForMarket, parseTakeover, syAnhLane, type Takeover } from "./takeover";

/** Giọng của page. Rỗng = AI tự chọn theo khách (ngôn ngữ: theo câu khách hỏi). */
export type Voice = {
    /** Xưng hô, vd "em – anh/chị", "shop – bạn", "私 – お客様". */
    address: string;
    /** Ngôn ngữ chính của page (mã: vi, en, zh-TW, ja, ar, th, id, ms…). Rỗng = theo câu khách. */
    language: string;
    /** Câu chào ở lượt đầu AI trả lời (rỗng = không thêm). */
    greeting: string;
    /** Câu kết cuối câu trả lời (rỗng = không thêm). */
    closing: string;
    emoji: boolean;
};

/** Giờ AI làm việc — GIỜ VIỆT NAM. Ngoài giờ AI im (Sale trực). start > end = qua đêm (vd 20:00 → 08:00). */
export type ActiveHours = { enabled: boolean; start: string; end: string; days: number[] };

/** Luật gửi ảnh: feedback = "never" (không gửi ảnh phản hồi) · "when_doubt" (chỉ khi khách nghi ngờ / hỏi review) · "always". */
export type ImageRules = { enabled: boolean; max_per_turn: number; feedback: "never" | "when_doubt" | "always" };

export const DEFAULT_VOICE: Voice = { address: "", language: "", greeting: "", closing: "", emoji: true };
export const DEFAULT_ACTIVE_HOURS: ActiveHours = { enabled: false, start: "00:00", end: "23:59", days: [0, 1, 2, 3, 4, 5, 6] };
/** Trần ảnh một lượt: 20, mặc định 20 (21/12/2026 — Tuân: "đổi sang trần 12 ảnh" rồi "mặc định 20 luôn đi"; đủ 12 mẫu đá tháng sinh). */
export const MAX_IMAGES_PER_TURN = 20;
export const DEFAULT_IMAGES: ImageRules = { enabled: true, max_per_turn: 20, feedback: "when_doubt" };

export type PageSettings = Partial<{
    mode: "shadow" | "live";
    live_test_conversations: string[];
    persona: string;
    voice: Voice;
    active_hours: ActiveHours;
    handoff_enabled: boolean;
    handoff_message: string;
    tag_answered: string;
    tag_needs_help: string;
    forbidden_topics: string[];
    images: ImageRules;
    /** AI lên đơn ở page này: bật, phí ship riêng, sản phẩm page bán + tên gọi với khách. */
    orders: { enabled?: boolean; shipping_fee?: number; free_ship_qty?: number; products?: OrderProduct[] };
    /**
     * Chat theo SẢN PHẨM (21/12/2026): key = món mặc định của page (khoá productKey() — khách không đến từ camp đã nối món);
     * greeting = AI tự gửi tin chào hàng soạn sẵn của món (hồ sơ sản phẩm, phần riêng nước) ở tin đầu của khách — Botcake tắt chào hàng.
     */
    product: ProductSettings;
    /** Chăm khách (22/12/2026): bật ở page này + chế độ (thử / gửi thật) — đặt ở tab Chăm khách; số khác theo cài đặt chung. */
    nurture: { enabled: boolean; mode: "shadow" | "live" };
    /** Điền đơn POS tạo từ chat (22/12/2026): bật ở page này + chế độ (thử / ghi thật) — Cài đặt theo page → AI tự lên đơn. */
    pos_fill: { enabled: boolean; mode: "shadow" | "live" };
    /** Chatbot Sỹ Anh: AI làm thay Botcake ở page này + sản phẩm chính của page (takeover.ts). */
    takeover: Partial<Pick<Takeover, "opening" | "followup" | "comments" | "lane" | "product_key">>;
    /** Luật RIÊNG của page — nối sau luật chat chung. */
    house_rules: string;
    /**
     * Ô khoá DeepSeek page này dùng (30/12/2026): 1 (mặc định) hay 2 — tách số dư / hạn mức giữa các page. Khoá nhập ở Quản trị →
     * Khoá kết nối → AI Chatbot. Ô 2 trống thì rơi về ô 1 lúc gọi (runtime.ts → providerKey).
     */
    deepseek_key_slot: 1 | 2;
}>;

export type ProductSettings = { key: string; greeting: boolean };
export const DEFAULT_PRODUCT: ProductSettings = { key: "", greeting: false };

/** Khoá do mục Chatbot Sỹ Anh lưu — form "Cài đặt theo page" cũ không gửi hai khoá này lên thì giữ nguyên, không xoá. */
export const TAKEOVER_PAGE_KEYS = ["takeover", "house_rules"] as const;
export const PAGE_RULES_MAX = 4000;

export const PAGE_SETTING_KEYS = [
    "mode", "live_test_conversations", "persona", "voice", "active_hours", "handoff_enabled", "handoff_message", "tag_answered", "tag_needs_help",
    "forbidden_topics", "images", "orders", "product", "nurture", "pos_fill", "takeover", "house_rules", "deepseek_key_slot",
] as const;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const strList = (v: unknown, max: number, len = 200): string[] =>
    Array.isArray(v) ? [...new Set(v.map((x) => String(x ?? "").trim()).filter((x) => x && x.length <= len))].slice(0, max) : [];
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const LANG = /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/;

/** Đọc giọng (giá trị lạ → mặc định). `errors` chỉ ghi khi `path` có (đang kiểm phần người dùng sửa). */
export function parseVoice(v: unknown, fallback: Voice = DEFAULT_VOICE, errors?: string[]): Voice {
    if (!isObj(v)) return fallback;
    const s = (k: keyof Voice, max: number): string => {
        const x = v[k];
        if (x === undefined || x === null) return String(fallback[k] ?? "");
        const t = String(x).trim();
        if (t.length > max) { errors?.push(`voice.${k}: tối đa ${max} ký tự`); return String(fallback[k] ?? ""); }
        return t;
    };
    const language = s("language", 12);
    if (language && !LANG.test(language)) errors?.push("voice.language: mã ngôn ngữ như vi, en, zh-TW, ja");
    return {
        address: s("address", 60), language: language && LANG.test(language) ? language : "",
        greeting: s("greeting", 300), closing: s("closing", 300),
        emoji: typeof v.emoji === "boolean" ? v.emoji : fallback.emoji,
    };
}

export function parseActiveHours(v: unknown, fallback: ActiveHours = DEFAULT_ACTIVE_HOURS, errors?: string[]): ActiveHours {
    if (!isObj(v)) return fallback;
    const start = String(v.start ?? fallback.start), end = String(v.end ?? fallback.end);
    if (!HHMM.test(start) || !HHMM.test(end)) errors?.push("active_hours: giờ dạng HH:MM (00:00–23:59)");
    const days = Array.isArray(v.days)
        ? [...new Set(v.days.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort()
        : fallback.days;
    const enabled = typeof v.enabled === "boolean" ? v.enabled : fallback.enabled;
    if (enabled && !days.length) errors?.push("active_hours: chọn ít nhất một ngày");
    if (enabled && HHMM.test(start) && start === end) errors?.push("active_hours: giờ bắt đầu phải khác giờ kết thúc");
    // Bật mà không chọn ngày nào = page im mãi → coi như TẮT giờ làm việc (lỗi vẫn báo để trang không lưu).
    return { enabled: enabled && days.length > 0, start: HHMM.test(start) ? start : fallback.start, end: HHMM.test(end) ? end : fallback.end, days };
}

export function parseImageRules(v: unknown, fallback: ImageRules = DEFAULT_IMAGES, errors?: string[]): ImageRules {
    if (!isObj(v)) return fallback;
    const n = Number(v.max_per_turn ?? fallback.max_per_turn);
    if (!Number.isInteger(n) || n < 1 || n > MAX_IMAGES_PER_TURN) errors?.push(`images.max_per_turn: 1–${MAX_IMAGES_PER_TURN} ảnh`);
    const fb = String(v.feedback ?? fallback.feedback);
    if (!["never", "when_doubt", "always"].includes(fb)) errors?.push("images.feedback: never / when_doubt / always");
    return {
        enabled: typeof v.enabled === "boolean" ? v.enabled : fallback.enabled,
        max_per_turn: Number.isInteger(n) && n >= 1 && n <= MAX_IMAGES_PER_TURN ? n : fallback.max_per_turn,
        feedback: (["never", "when_doubt", "always"].includes(fb) ? fb : fallback.feedback) as ImageRules["feedback"],
    };
}

/**
 * Kiểm phần cài đặt riêng của page người dùng gửi lên. Chỉ giữ khoá hợp lệ; `null` / chuỗi rỗng ở khoá chế độ = bỏ phủ
 * (về theo cài đặt chung). Lỗi → danh sách tiếng Việt (trang báo, không lưu gì).
 */
export function normalizePageSettings(raw: unknown): { value: PageSettings; errors: string[] } {
    const errors: string[] = [];
    const o = isObj(raw) ? raw : {};
    const v: PageSettings = {};
    const has = (k: string) => k in o && o[k] !== null && o[k] !== undefined && o[k] !== "";
    if (has("mode")) {
        if (o.mode === "shadow" || o.mode === "live") v.mode = o.mode; else errors.push("mode: shadow hoặc live");
    }
    if (has("live_test_conversations")) v.live_test_conversations = strList(o.live_test_conversations, 500, 120);
    if ("persona" in o && typeof o.persona === "string") {
        if (o.persona.length > 3000) errors.push("persona: tối đa 3000 ký tự"); else if (o.persona.trim()) v.persona = o.persona.trim();
    }
    if (isObj(o.voice)) v.voice = parseVoice(o.voice, DEFAULT_VOICE, errors);
    if (isObj(o.active_hours)) v.active_hours = parseActiveHours(o.active_hours, DEFAULT_ACTIVE_HOURS, errors);
    if (typeof o.handoff_enabled === "boolean") v.handoff_enabled = o.handoff_enabled;
    if ("handoff_message" in o && typeof o.handoff_message === "string") {
        if (o.handoff_message.length > 500) errors.push("handoff_message: tối đa 500 ký tự"); else v.handoff_message = o.handoff_message.trim();
    }
    for (const k of ["tag_answered", "tag_needs_help"] as const) {
        if (has(k)) {
            const t = String(o[k]).trim();
            if (!t || t.length > 60) errors.push(`${k}: 1–60 ký tự`); else v[k] = t;
        }
    }
    if ("forbidden_topics" in o) v.forbidden_topics = strList(o.forbidden_topics, 100, 120);
    if (isObj(o.images)) v.images = parseImageRules(o.images, DEFAULT_IMAGES, errors);
    if (isObj(o.orders)) {
        const ord: { enabled?: boolean; shipping_fee?: number; free_ship_qty?: number; products?: OrderProduct[] } = {};
        if (Array.isArray(o.orders.products)) ord.products = parseOrderProducts(o.orders.products, errors);
        if (typeof o.orders.enabled === "boolean") ord.enabled = o.orders.enabled;
        if (o.orders.shipping_fee !== undefined && o.orders.shipping_fee !== null && o.orders.shipping_fee !== "") {
            const f = Number(o.orders.shipping_fee);
            if (Number.isFinite(f) && f >= 0 && f <= 1_000_000) ord.shipping_fee = f; else errors.push("orders.shipping_fee: số ≥ 0");
        }
        if (o.orders.free_ship_qty !== undefined && o.orders.free_ship_qty !== null && o.orders.free_ship_qty !== "") {
            const q = Number(o.orders.free_ship_qty);
            if (Number.isInteger(q) && q >= 0 && q <= 99) ord.free_ship_qty = q; else errors.push("orders.free_ship_qty: số nguyên 0–99");
        }
        // Bật lên đơn thì PHẢI chọn sản phẩm page bán: không thì bản đọc lại chỉ hiện mã POS, khách không soát được AI chọn đúng món chưa.
        // Chưa chọn sản phẩm / chưa đặt tên gọi KHÔNG chặn lưu: AI vẫn hỏi thông tin khách rồi gửi Sale lên đơn tay (order-flow.ts → manual).
        if (Object.keys(ord).length) v.orders = ord;
    }
    if (isObj(o.product)) {
        const key = String(o.product.key ?? "").trim();
        if (key.length > 200) errors.push("product.key: tối đa 200 ký tự");
        else v.product = { key, greeting: o.product.greeting === true };
    }
    if (isObj(o.nurture)) {
        const n = parseNurture({ enabled: o.nurture.enabled, mode: o.nurture.mode }, undefined, errors);
        v.nurture = { enabled: o.nurture.enabled === true, mode: n.mode };
    }
    if (isObj(o.pos_fill)) {
        const n = parsePosFill({ enabled: o.pos_fill.enabled, mode: o.pos_fill.mode }, undefined, errors);
        v.pos_fill = { enabled: o.pos_fill.enabled === true, mode: n.mode };
    }
    if (isObj(o.takeover)) {
        const t: NonNullable<PageSettings["takeover"]> = {};
        const full = parseTakeover(o.takeover, undefined, errors);
        for (const k of ["opening", "followup", "comments", "lane"] as const) if (typeof o.takeover[k] === "boolean") t[k] = full[k];
        if (typeof o.takeover.product_key === "string" && full.product_key) t.product_key = full.product_key;
        if (Object.keys(t).length) v.takeover = t;
    }
    if (typeof o.house_rules === "string" && o.house_rules.trim()) {
        if (o.house_rules.length > PAGE_RULES_MAX) errors.push(`Luật riêng của page tối đa ${PAGE_RULES_MAX} ký tự`); else v.house_rules = o.house_rules.trim();
    }
    if (o.deepseek_key_slot !== undefined && o.deepseek_key_slot !== null && o.deepseek_key_slot !== "") {
        const s = Number(o.deepseek_key_slot);
        if (s === 1 || s === 2) v.deepseek_key_slot = s; else errors.push("Ô khoá DeepSeek: chỉ chọn 1 hoặc 2");
    }
    if (v.tag_answered && v.tag_needs_help && v.tag_answered === v.tag_needs_help) errors.push("tag_answered và tag_needs_help phải khác nhau");
    return { value: v, errors };
}

/** Cài đặt chung + phần riêng của page → cài đặt dùng cho page đó. Phần riêng lỗi thì bỏ (dùng giá trị chung). */
export function applyPageSettings(S: AiSettings, raw: unknown, market?: string | null): AiSettings {
    const { value: p } = normalizePageSettings(raw);
    const out: AiSettings = { ...S };
    if (p.mode) out.mode = p.mode;
    if (p.live_test_conversations) out.live_test_conversations = p.live_test_conversations;
    if (p.persona) out.persona = p.persona;
    if (p.voice) out.voice = p.voice;
    if (p.active_hours) out.active_hours = p.active_hours;
    if (p.handoff_enabled !== undefined) out.handoff_enabled = p.handoff_enabled;
    if (p.handoff_message !== undefined) out.handoff_message = p.handoff_message;
    if (p.tag_answered) out.tag_answered = p.tag_answered;
    if (p.tag_needs_help) out.tag_needs_help = p.tag_needs_help;
    if (p.forbidden_topics) out.forbidden_topics = p.forbidden_topics;
    if (p.images) out.images = p.images;
    if (p.orders) out.orders = { ...S.orders, ...p.orders };
    if (p.product) out.product = p.product;
    if (p.nurture) out.nurture = { ...S.nurture, ...p.nurture };
    if (p.pos_fill) out.pos_fill = { ...S.pos_fill, ...p.pos_fill };
    if (p.takeover) out.takeover = { ...S.takeover, ...p.takeover };
    // Luật chat của chủ shop đi cùng mô tả shop → mọi lời nhắc (trả lời, chào, nhắc, lên đơn) đều có. Hàm này luôn chạy trên cài đặt CHUNG
    // đọc từ kho, không chạy chồng lên kết quả của chính nó.
    // Luật chat CHUNG là của Chatbot Sỹ Anh (28/12/2026): chỉ vào page bật một công tắc của Sỹ Anh (chào / nhắc / bình luận) — page của nhánh
    // AI theo camp không nhận. Đoạn đánh dấu riêng thị trường lọc theo nước của page (takeover.ts → rulesForMarket). Luật RIÊNG của page
    // (chủ page tự ghi cho page đó) thì luôn áp dụng như trước.
    const syAnhPage = syAnhLane(out.takeover);
    out.house_rules = [syAnhPage ? rulesForMarket(S.house_rules, market) : "", p.house_rules].map((x) => (x || "").trim()).filter(Boolean).join("\n\n");
    out.persona = [out.persona, ownerRulesBlock(out.house_rules)].filter(Boolean).join("\n\n");
    if (out.tag_answered === out.tag_needs_help) { out.tag_answered = S.tag_answered; out.tag_needs_help = S.tag_needs_help; }
    return out;
}

/**
 * Câu CHỜ gửi khách khi chuyển Sale: câu riêng của page, không có thì câu mặc định theo ngôn ngữ khách → ngôn ngữ chính của page →
 * tiếng Anh. Tắt gửi → "". Viết như chính người của shop ("đợi em kiểm tra rồi báo ngay") — Sale vào trả lời như cùng một người.
 */
export function handoffText(S: Pick<AiSettings, "handoff_enabled" | "handoff_message" | "handoff_messages" | "handoff_messages_order" | "voice">,
    language: string | null | undefined, reason?: string | null): string {
    if (!S.handoff_enabled) return "";
    if (S.handoff_message) return S.handoff_message;
    const lang = String(language || "").toLowerCase().split("-")[0].slice(0, 2);
    const pageLang = String(S.voice?.language || "").toLowerCase().split("-")[0].slice(0, 2);
    // Khách CHỐT ĐƠN ("2 set", "lấy cái này") → câu ghi nhận ("dạ vâng ạ, đợi em chút") tự nhiên hơn "đợi em kiểm tra". KHÔNG hứa
    // "em lên đơn ngay" (29/11/2026 — user: chưa có tên / SĐT / địa chỉ nào mà đã báo lên đơn): Sale vào hỏi tiếp thông tin.
    const order = /^(intent:order|order_)/.test(String(reason || "")) ? S.handoff_messages_order || {} : {};
    return order[lang] || S.handoff_messages[lang] || order[pageLang] || S.handoff_messages[pageLang] || order.en || S.handoff_messages.en || "";
}

const VN_OFFSET = 7 * 3600_000;

/** Lúc `now` có nằm trong giờ AI làm việc không (giờ Việt Nam). Tắt giờ làm việc = luôn làm. */
export function withinActiveHours(h: ActiveHours, now: number): boolean {
    if (!h.enabled) return true;
    const d = new Date(now + VN_OFFSET);
    const day = d.getUTCDay();
    const minutes = d.getUTCHours() * 60 + d.getUTCMinutes();
    const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
    const start = toMin(h.start), end = toMin(h.end);
    if (start === end) return h.days.includes(day);           // cấu hình lỗi (trang chặn lưu) — coi là cả ngày, không im 23 tiếng
    if (start < end) return h.days.includes(day) && minutes >= start && minutes <= end;
    // Qua đêm: phần tối thuộc ngày bắt đầu, phần sáng thuộc ngày hôm trước.
    if (minutes >= start) return h.days.includes(day);
    if (minutes <= end) return h.days.includes((day + 6) % 7);
    return false;
}

/**
 * Câu khách có chạm chủ đề không trả lời không (so không dấu, không hoa thường). Cụm chữ Latin phải trùng nguyên từ
 * ("gia si" không khớp "gia sim"); chữ Hán / Nhật / Ả Rập so chuỗi con. Trả cụm khớp đầu tiên.
 */
export function forbiddenTopicHit(text: string, topics: string[]): string | null {
    const t = ` ${normalizeText(text)} `;
    for (const raw of topics) {
        const k = normalizeText(raw);
        if (!k) continue;
        if (/^[a-z0-9 ]+$/.test(k) ? t.includes(` ${k} `) : t.includes(k)) return raw;
    }
    return null;
}
