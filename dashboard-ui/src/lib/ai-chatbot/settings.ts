// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — cài đặt (THUẦN, có test). Giá trị gốc ở config/talpha_rules.json → ai_chatbot (luật nghiệp vụ không gõ
// vào code); trang AI Settings lưu phần sửa vào bảng ai_bot_settings và PHỦ lên gốc. File này chỉ chuẩn hoá + kiểm:
// giá trị lạ / thiếu → về mức AN TOÀN (AI tắt, chế độ shadow), số bị kẹp vào khoảng hợp lệ.
// Cài đặt riêng từng page (giọng, giờ làm việc, câu báo chuyển Sale, chủ đề không trả lời, ảnh…) phủ lên đây: page-settings.ts.
// ═══════════════════════════════════════════════════════════════════
import {
    DEFAULT_ACTIVE_HOURS, DEFAULT_IMAGES, DEFAULT_PRODUCT, DEFAULT_VOICE, parseActiveHours, parseImageRules, parseVoice,
    type ActiveHours, type ImageRules, type ProductSettings, type Voice,
} from "./page-settings";
import { DEFAULT_TAKEOVER, HOUSE_RULES_MAX, parseTakeover, type Takeover } from "./takeover";
import { DEFAULT_ORDERS, parseOrderProducts, type CountryRule, type OrderSettings } from "./order-rules";
import { DEFAULT_NURTURE, parseNurture, type NurtureSettings } from "./nurture";
import { DEFAULT_POS_FILL, parsePosFill, type PosFillSettings } from "./pos-fill";
import { DEFAULT_ADDRESS_LOOKUP, parseAddressLookup, type AddressLookupSettings } from "./address-lookup";
import { DEFAULT_VISION, parseVision, type VisionSettings } from "./image-read";
import { parseReadbackSettings, type ReadbackSettings } from "./readback";

export const PROVIDERS = ["deepseek", "openai", "gemini"] as const;
export type ProviderName = (typeof PROVIDERS)[number];
export type ModelChoice = { provider: ProviderName; model: string };
export type Pricing = Record<string, { input_per_m: number; output_per_m: number }>;

export type AiSettings = {
    enabled: boolean;
    mode: "shadow" | "live";
    live_test_conversations: string[];
    classifier: ModelChoice;
    generator: ModelChoice;
    temperature: number;
    max_tokens: number;
    classifier_max_tokens: number;
    confidence_threshold: number;
    min_retrieval_score: number;
    top_k: number;
    daily_cost_limit_usd: number;
    monthly_cost_limit_usd: number;
    provider_rpm: number;
    timeout_seconds: number;
    max_retries: number;
    debounce_seconds: number;
    pos_grace_seconds: number;
    sale_quiet_minutes: number;
    /** Sale vừa nhắn (trong sale_quiet_minutes) thì AI chờ Sale trả lời tin khách chừng này phút, quá thì AI trả lời (21/12/2026). */
    sale_reply_wait_minutes: number;
    max_turn_age_minutes: number;
    escalation_pause_minutes: number;
    max_replies_per_conversation_hour: number;
    /** Trần câu AI trong MỘT hội thoại 24 giờ gần nhất (cùng trần giờ: chặn hai bot nói qua nói lại) — quá thì chuyển Sale. */
    max_replies_per_conversation_day: number;
    min_seconds_between_sends_page: number;
    poll_interval_seconds: number;
    max_attempts: number;
    context_messages: number;
    context_chars: number;
    max_answer_chars: number;
    price_max_age_hours: number;
    allow_partial_answers: boolean;
    /** Thấy bot khác gửi trong chừng này giờ → AI né (hội thoại + page). */
    other_bot_quiet_hours: number;
    /** Page lỗi đọc Pancake → nghỉ chừng này phút rồi tự thử lại. */
    page_error_backoff_minutes: number;
    respect_dashboard_assignment: boolean;
    respect_pancake_assignee: boolean;
    pause_tags: string[];
    tag_answered: string;
    tag_needs_help: string;
    own_sender_names: string[];
    persona: string;
    /** Giọng của page (xưng hô, ngôn ngữ chính, lời chào, câu kết, emoji) — sửa ở "Cài đặt theo page". */
    voice: Voice;
    /** Giờ AI làm việc (giờ VN) — ngoài giờ AI im. */
    active_hours: ActiveHours;
    /** Gửi câu CHỜ cho khách khi chuyển Sale (chỉ chế độ gửi thật) — câu như người của shop, không nhắc nhân viên khác / AI. */
    handoff_enabled: boolean;
    /** Câu chờ RIÊNG của page. Rỗng = lấy `handoff_messages` theo ngôn ngữ khách. */
    handoff_message: string;
    /** Câu chờ mặc định theo ngôn ngữ (mã 2 chữ: vi, en, zh, ja…) — talpha_rules.json. */
    handoff_messages: Record<string, string>;
    /** Câu chờ khi khách CHỐT ĐƠN (ý định order) — ghi nhận + "đợi em chút", không hứa đã lên đơn. Thiếu ngôn ngữ → dùng handoff_messages. */
    handoff_messages_order: Record<string, string>;
    /** Cụm lộ là AI / chuyển người — câu trả lời có cụm này bị loại (generator.checkAnswer → reveals_ai). */
    reveal_phrases: string[];
    /** Khách hỏi chạm cụm này → AI không trả lời, chuyển Sale (giá sỉ, đối thủ, cam kết chữa bệnh…). */
    forbidden_topics: string[];
    /** Luật gửi ảnh sản phẩm / ảnh phản hồi của khách. */
    images: ImageRules;
    /** Ảnh phản hồi chế độ "when_doubt": chỉ đưa cho AI khi câu khách có một trong các cụm này (so không dấu, nguyên từ). */
    feedback_doubt_keywords: string[];
    /** Khách XIN XEM ẢNH ("gửi ảnh", "pic po", "写真") → gửi ảnh sản phẩm của page (text.ts → keywordHit: cụm có dấu so chữ gốc). */
    image_request_keywords: string[];
    /** Khách hỏi có phải vàng / vàng thật không ("is it real gold", "totoo po ba", "18k") → chat theo món kèm ảnh tag Giấy chứng nhận,
     *  gửi lại cả khi tin chào đã gửi (focus-step.ts → addCertificateImages; so như image_request_keywords). */
    certificate_keywords: string[];
    /** Icon mặc định của các mục khi xin thông tin đặt hàng ("👤 full name", "📱 phone / WhatsApp number"…) — mỗi mục một dòng, icon đi
     *  đầu (text.ts → detailFormRule); hồ sơ món ghi icon riêng thì theo hồ sơ. */
    order_detail_icons: string[];
    /** Đọc lại đơn cho khách xác nhận (tên, SĐT, địa chỉ, số set, tổng tiền) rồi cảm ơn khi khách đồng ý — chat theo sản phẩm (readback.ts). */
    order_readback: ReadbackSettings;
    /** Khách CHỈ hỏi chuyện ngoài luồng (giải toán, thời sự…) → AI từ chối khéo bằng câu này (theo ngôn ngữ khách), không chuyển Sale. */
    off_topic_messages: Record<string, string>;
    /** Câu ngắn gửi kèm ảnh khi khách xin ảnh mà kiến thức không có gì để nói thêm — theo ngôn ngữ khách. */
    image_request_messages: Record<string, string>;
    /** Chữ Hán không kèm kana ở page nước này coi là tiếng gì khi bộ phân loại không nói rõ (JP → ja). */
    kanji_language: Record<string, string>;
    /** Ngôn ngữ thường dùng của khách từng nước (mã shop → en / ja…) — page chưa đặt ngôn ngữ, chưa có kiến thức riêng thì theo đây. */
    market_language: Record<string, string>;
    /** Chữ viết tắt của khách → nghĩa (khoá viết thường, vd "hm" → "how much") — chú thích cho AI đọc (text.ts → annotateShorthand). */
    chat_shorthand: Record<string, string>;
    /** AI lên đơn (order-flow.ts). `enabled` mặc định tắt — bật từng page. */
    orders: OrderSettings;
    /** Chat theo sản phẩm (21/12/2026): món mặc định của page + AI tự chào hàng — chỉ đặt theo page (page-settings.ts). */
    product: ProductSettings;
    /** Chăm khách (22/12/2026, nurture.ts): số ở talpha_rules.json → ai_chatbot.nurture; bật + chế độ theo từng page (tab Chăm khách). */
    nurture: NurtureSettings;
    /** Điền đơn POS tạo từ chat (22/12/2026, pos-fill.ts): số ở talpha_rules.json → ai_chatbot.pos_fill; bật + chế độ theo từng page. */
    pos_fill: PosFillSettings;
    /** Tra địa danh trên bản đồ khi địa chỉ khách gõ thiếu / sai chính tả (25/12/2026, address-lookup.ts): talpha_rules.json → ai_chatbot.address_lookup. */
    address_lookup: AddressLookupSettings;
    /** Đọc ảnh khách gửi (31/12/2026, image-read.ts): model nhìn ảnh tả + chép chữ trong ảnh cho AI — talpha_rules.json → ai_chatbot.vision. */
    vision: VisionSettings;
    /** Gắn tag "Bot AI" / "Bot AI - Cần hỗ trợ" lên hội thoại Pancake. Tắt từ 21/12/2026 (user: không gắn thẻ, Sale thấy trên Pancake). */
    tags_enabled: boolean;
    /** Chuyển Sale = đánh dấu hội thoại CHƯA ĐỌC trên Pancake để nổi lên đầu (API không có lệnh ghim — 20/12/2026). */
    handoff_mark_unread: boolean;
    /** Chờ thêm 0…n giây (theo từng lượt) sau debounce — AI trả lời 15–20 giây sau tin cuối của khách cho giống người. */
    reply_jitter_seconds: number;
    /** Tin ĐẦU của khách ở page bật AI chào hàng (tin chào soạn sẵn, không gọi AI): chờ chừng này giây thay cho debounce + jitter. */
    greeting_wait_seconds: number;
    /**
     * Tin ĐẦU của khách mà hội thoại CHƯA có mã quảng cáo (chat theo món — món lấy theo camp khách bấm): chờ tối đa chừng này giây sau tin khách
     * để Meta ghi dấu bấm quảng cáo (có khi tới sau tin khách ~3 giây — pos-detect.ts) — kẻo AI chào / trả lời bằng món mặc định của page.
     * Chỉ tin đầu, chỉ khi chưa thấy mã quảng cáo; 0 = không chờ (31/12/2026, sau khi bỏ mọi thời gian chờ khác).
     */
    ad_marker_wait_seconds: number;
    /** Khách hỏi "bạn là bot à" → chuyển Sale, AI không nhận là người (so không dấu, nguyên cụm). */
    bot_question_keywords: string[];
    /** Luật SĐT / địa chỉ từng nước (mã shop_label) cho lên đơn. */
    order_countries: Record<string, CountryRule>;
    /** Truy vấn tìm mục kiến thức nói THỜI GIAN GIAO HÀNG ("7–10 days") — câu chốt đơn nhắc thêm khi kiến thức của page có. */
    delivery_time_queries: string[];
    /** Nguồn dữ liệu mã bưu chính từng nước (file chính thức của bưu điện) — postal-store.ts tự tải và làm mới. */
    postal_sources: Record<string, { url: string; format: "jp_rome" | "tw_county"; refresh_days: number; min_rows: number }>;
    telegram: { enabled: boolean; chat_id: string; notify_in_shadow: boolean };
    /** LUẬT CHAT CHUNG chủ shop viết (mục Chatbot Sỹ Anh) — vào mọi lời nhắc của AI. Sau applyPageSettings gồm cả luật riêng của page. */
    house_rules: string;
    /** AI làm thay Botcake: chào hàng khách mới, nhắc khách im, trả lời bình luận (takeover.ts). */
    takeover: Takeover;
    /** Viết câu trả lời theo luật bán hàng (sales.ts → SELLING_RULES): ngắn, đúng câu hỏi, kết bằng một câu hỏi chốt. */
    selling_style: boolean;
    /** Khách mới chỉ nhắn "hi" mà chưa ai chào → AI chào bằng lời chào của page / câu mẫu theo ngôn ngữ. */
    greet_first_turn: boolean;
    greeting_messages: Record<string, string>;
    /** Lời kết không cần đáp ("ok po", "cảm ơn") — AI im, khỏi nhắn thừa. Rỗng = không xét. */
    closing_phrases: string[];
    /** Số lượt AI được thuyết phục khi khách chê đắt / để suy nghĩ; hết lượt → Sale. 0 = chuyển Sale ngay. */
    objection_max_rounds: number;
    /** Truy vấn tìm lý do thuyết phục trong kiến thức (ưu đãi, đổi trả, COD). */
    objection_queries: string[];
    /** Cụm hay bị bịa (made in, showroom, FDA…): có trong câu trả lời mà không có trong kiến thức → chặn. */
    claim_phrases: string[];
    /** Chuyển Sale thì đánh dấu hội thoại CHƯA ĐỌC trong Pancake để Sale thấy ngay. */
    mark_unread: boolean;
    /** Chatbot Sỹ Anh (28/12/2026 — luật chat: "trả lời xong đều phải tích chưa đọc cho sale check"): SAU MỖI câu bot gửi ở page bật
     *  công tắc của Sỹ Anh, đánh dấu hội thoại chưa đọc. Page khác không đổi. */
    mark_unread_after_reply: boolean;
    /** Khách CHỈ gửi ghi âm ở page của Sỹ Anh → bot nhờ khách nhắn chữ bằng câu này (theo ngôn ngữ khách); ghi âm lần hai liền nhau → Sale. */
    voice_note_messages: Record<string, string>;
    /** Hạn giữ đơn: số tháng theo mã nước ("*" = mọi nước còn lại) — takeover.ts → holdDeadline. Thiếu / 0 = không có hạn. */
    order_hold_months: Record<string, number>;
    /** Sale bấm "Tôi xử lý" mà quá chừng này giờ không đụng tới → tự đóng việc, trả hội thoại cho AI. */
    claim_stale_hours: number;
    webhook_enabled: boolean;
    /** IP nguồn được nhận webhook (Pancake chính thức: 203.171.22.6). Rỗng = không soát IP (chỉ soát chìa). */
    webhook_allowed_ips: string[];
    poll_enabled: boolean;
    kb_sync_hours: number;
    /** Học kiến thức từ tin nhắn mẫu Pancake (kb-chat.ts, 28/11/2026): mỗi chừng này giờ (0 = tắt lịch, nút vẫn bấm được). */
    chat_kb_hours: number;
    /** Chỉ xét tin phía page trong chừng này ngày gần nhất (mẫu cũ hay mang giá cũ). */
    chat_kb_days: number;
    /** Một tin là "mẫu" khi page gửi nó ở ít nhất chừng này hội thoại khác nhau. */
    chat_kb_min_conversations: number;
    /** true = mục học được BẬT ngay; false = tắt, chờ người xem ở tab Kiến thức rồi bật. */
    chat_kb_auto_enable: boolean;
    /** Học ẢNH trong tin mẫu của page (tin chào hàng): tối đa chừng này ảnh / page (0 = không học ảnh), chỉ tải từ các máy chủ ảnh này. */
    chat_kb_max_images: number;
    chat_kb_image_hosts: string[];
    /** Link mở hội thoại trên Pancake trong tin Telegram — {page_id}, {conversation_id}. Dạng link CHƯA xác minh trong
     *  tài liệu chính thức → để trang sửa được. Rỗng = không gắn link Pancake. */
    pancake_url_template: string;
    pricing: Pricing;
    synonyms: Record<string, string[]>;
};

type NumSpec = { min: number; max: number; fallback: number; int?: boolean };

/** Khoảng hợp lệ + mức an toàn khi thiếu. Giá trị THẬT nằm ở talpha_rules.json → ai_chatbot. */
const NUMBERS: Record<string, NumSpec> = {
    temperature: { min: 0, max: 1.5, fallback: 0.2 },
    max_tokens: { min: 64, max: 4000, fallback: 600, int: true },
    classifier_max_tokens: { min: 64, max: 2000, fallback: 400, int: true },
    confidence_threshold: { min: 0, max: 1, fallback: 0.75 },
    min_retrieval_score: { min: 0, max: 1, fallback: 0.3 },
    top_k: { min: 1, max: 20, fallback: 6, int: true },
    daily_cost_limit_usd: { min: 0, max: 1000, fallback: 2 },
    monthly_cost_limit_usd: { min: 0, max: 10000, fallback: 30 },
    provider_rpm: { min: 1, max: 600, fallback: 30, int: true },
    timeout_seconds: { min: 5, max: 120, fallback: 30, int: true },
    max_retries: { min: 0, max: 5, fallback: 2, int: true },
    debounce_seconds: { min: 0, max: 300, fallback: 20, int: true },
    reply_jitter_seconds: { min: 0, max: 60, fallback: 5, int: true },
    greeting_wait_seconds: { min: 0, max: 120, fallback: 5, int: true },
    ad_marker_wait_seconds: { min: 0, max: 30, fallback: 3, int: true },
    pos_grace_seconds: { min: 0, max: 600, fallback: 45, int: true },
    sale_quiet_minutes: { min: 0, max: 1440, fallback: 30, int: true },
    sale_reply_wait_minutes: { min: 0, max: 240, fallback: 5, int: true },
    max_turn_age_minutes: { min: 1, max: 1440, fallback: 60, int: true },
    escalation_pause_minutes: { min: 0, max: 1440, fallback: 60, int: true },
    max_replies_per_conversation_hour: { min: 1, max: 60, fallback: 6, int: true },
    max_replies_per_conversation_day: { min: 1, max: 1000, fallback: 100, int: true },
    min_seconds_between_sends_page: { min: 0, max: 600, fallback: 20, int: true },
    poll_interval_seconds: { min: 3, max: 3600, fallback: 5, int: true },
    max_attempts: { min: 1, max: 10, fallback: 3, int: true },
    context_messages: { min: 2, max: 40, fallback: 12, int: true },
    context_chars: { min: 500, max: 20000, fallback: 4000, int: true },
    max_answer_chars: { min: 100, max: 4000, fallback: 1200, int: true },
    price_max_age_hours: { min: 1, max: 720, fallback: 24, int: true },
    kb_sync_hours: { min: 0, max: 168, fallback: 6, int: true },
    other_bot_quiet_hours: { min: 1, max: 720, fallback: 24, int: true },
    page_error_backoff_minutes: { min: 5, max: 1440, fallback: 30, int: true },
    chat_kb_hours: { min: 0, max: 720, fallback: 24, int: true },
    chat_kb_days: { min: 3, max: 180, fallback: 30, int: true },
    chat_kb_min_conversations: { min: 2, max: 100, fallback: 3, int: true },
    chat_kb_max_images: { min: 0, max: 30, fallback: 10, int: true },
    objection_max_rounds: { min: 0, max: 5, fallback: 2, int: true },
    claim_stale_hours: { min: 1, max: 720, fallback: 24, int: true },
};

const BOOLS: Record<string, boolean> = {
    chat_kb_auto_enable: true,
    handoff_enabled: true,
    selling_style: true,
    greet_first_turn: true,
    mark_unread: true,
    mark_unread_after_reply: false,
    enabled: false,
    allow_partial_answers: true,
    respect_dashboard_assignment: true,
    respect_pancake_assignee: false,
    webhook_enabled: false,
    poll_enabled: true,
};

const SAFE_MODEL: ModelChoice = { provider: "deepseek", model: "deepseek-chat" };

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
export function parseOrders(v: unknown, fb: OrderSettings): OrderSettings {
    if (!isObj(v)) return fb;
    const n = (k: keyof OrderSettings, min: number, max: number) => {
        const x = Number(v[k]);
        return Number.isFinite(x) && x >= min && x <= max ? x : (fb[k] as number);
    };
    return {
        enabled: typeof v.enabled === "boolean" ? v.enabled : fb.enabled,
        status: [0, 17, 1].includes(Number(v.status)) ? Number(v.status) : fb.status,
        max_turns: Math.round(n("max_turns", 3, 50)),
        shipping_fee: n("shipping_fee", 0, 1_000_000),
        free_ship_qty: Math.round(n("free_ship_qty", 0, 99)),
        tag: typeof v.tag === "string" && v.tag.trim() ? v.tag.trim().slice(0, 60) : fb.tag,
        note: typeof v.note === "string" ? v.note.trim().slice(0, 300) : fb.note,
        draft_hours: Math.round(n("draft_hours", 1, 720)),
        check_stock: typeof v.check_stock === "boolean" ? v.check_stock : fb.check_stock,
        reorder_block_hours: n("reorder_block_hours", 0, 720),
        min_combo_ratio: n("min_combo_ratio", 0, 1),
        confirm_valid_minutes: Math.round(n("confirm_valid_minutes", 5, 10_080)),
        created_messages: isObj(v.created_messages) ? langMessages(v.created_messages) : fb.created_messages,
        products: Array.isArray(v.products) ? parseOrderProducts(v.products) : fb.products,
    };
}

function parsePostalSources(v: unknown): AiSettings["postal_sources"] {
    if (!isObj(v)) return {};
    const out: AiSettings["postal_sources"] = {};
    for (const [k, r] of Object.entries(v)) {
        if (k.startsWith("_") || !isObj(r) || typeof r.url !== "string" || !/^https:\/\/[\w.-]+\//.test(r.url) || (r.format !== "jp_rome" && r.format !== "tw_county")) continue;
        const days = Number(r.refresh_days), min = Number(r.min_rows);
        out[k] = { url: r.url, format: r.format, refresh_days: Number.isFinite(days) && days >= 1 && days <= 365 ? days : 30,
            min_rows: Number.isInteger(min) && min > 0 ? min : r.format === "tw_county" ? 300 : 100_000 };
    }
    return out;
}

/** Mẫu regex trong luật nước: chuỗi ≤ 300 ký tự, dựng được (cờ "iu"); không thì bỏ. */
function validPattern(v: unknown): string | undefined {
    if (typeof v !== "string" || !v.trim() || v.length > 300) return undefined;
    try { new RegExp(v, "iu"); return v; } catch { return undefined; }
}

function parseCountries(v: unknown): Record<string, CountryRule> {
    if (!isObj(v)) return {};
    const out: Record<string, CountryRule> = {};
    for (const [k, r] of Object.entries(v)) {
        if (k.startsWith("_") || !isObj(r) || typeof r.phone_regex !== "string" || typeof r.country_code !== "string") continue;
        try {
            new RegExp(r.phone_regex);
            if (typeof r.postal_regex === "string") new RegExp(r.postal_regex);
            if (typeof r.mobile_regex === "string") new RegExp(r.mobile_regex);
        } catch { continue; }
        out[k] = {
            country_code: r.country_code, trunk_zero: r.trunk_zero === true, phone_regex: r.phone_regex,
            mobile_regex: typeof r.mobile_regex === "string" ? r.mobile_regex : undefined,
            postal_regex: typeof r.postal_regex === "string" ? r.postal_regex : undefined,
            required: (Array.isArray(r.required) ? r.required : []).map(String)
                .filter((x): x is CountryRule["required"][number] => ["post_code", "province", "city", "district", "ward", "street", "building"].includes(x)),
            geo: r.geo === true,
            postal_lookup: r.postal_lookup === true,
            infer_province: r.infer_province === true,
            lookup_country: typeof r.lookup_country === "string" && /^[a-z]{2}$/i.test(r.lookup_country) ? r.lookup_country.toLowerCase() : undefined,
            house_number_pattern: validPattern(r.house_number_pattern),
            pickup_pattern: validPattern(r.pickup_pattern),
            address_notes: Array.isArray(r.address_notes) ? r.address_notes.filter((x): x is string => typeof x === "string" && !!x.trim()).map((x) => x.trim().slice(0, 600)).slice(0, 6) : undefined,
            timezone: typeof r.timezone === "string" && /^[A-Za-z_]+\/[A-Za-z_\/+-]+$/.test(r.timezone) ? r.timezone : undefined,
            money_decimals: Number.isInteger(r.money_decimals) && Number(r.money_decimals) >= 0 && Number(r.money_decimals) <= 3 ? Number(r.money_decimals) : 2,
            address_help: typeof r.address_help === "string" ? r.address_help.slice(0, 600) : undefined,
            labels: isObj(r.labels) ? Object.fromEntries(Object.entries(r.labels).filter(([, x]) => typeof x === "string").map(([k2, x]) => [k2, String(x).slice(0, 120)])) : undefined,
        };
    }
    return out;
}

/** { "vi": "…", "en": "…" } — chỉ giữ mã 2 chữ + chuỗi có chữ. */
const langMessages = (v: unknown): Record<string, string> => isObj(v)
    ? Object.fromEntries(Object.entries(v).filter(([k, x]) => /^[a-z]{2}$/.test(k) && typeof x === "string" && x.trim())
        .map(([k, x]) => [k, String(x).trim().slice(0, 500)]))
    : {};
const strList = (v: unknown, max = 200): string[] =>
    Array.isArray(v) ? [...new Set(v.map((x) => String(x ?? "").trim()).filter(Boolean))].slice(0, max) : [];

function modelChoice(v: unknown, fallback: ModelChoice, errors: string[], path: string): ModelChoice {
    if (!isObj(v)) return fallback;
    const provider = String(v.provider || "");
    const model = String(v.model || "").trim();
    if (!(PROVIDERS as readonly string[]).includes(provider)) {
        errors.push(`${path}.provider: phải là ${PROVIDERS.join(" / ")}`);
        return fallback;
    }
    if (!model || model.length > 120 || !/^[\w.:\-/]+$/.test(model)) {
        errors.push(`${path}.model: tên model không hợp lệ`);
        return fallback;
    }
    return { provider: provider as ProviderName, model };
}

function pricing(v: unknown): Pricing {
    const out: Pricing = {};
    if (!isObj(v)) return out;
    for (const [k, p] of Object.entries(v)) {
        if (k.startsWith("_") || !isObj(p)) continue;
        const i = Number(p.input_per_m), o = Number(p.output_per_m);
        if (Number.isFinite(i) && Number.isFinite(o) && i >= 0 && o >= 0) out[k] = { input_per_m: i, output_per_m: o };
    }
    return out;
}

/**
 * Gốc (config) + phần sửa (DB) → cài đặt dùng được. `errors` chỉ báo lỗi của PHẦN SỬA (để trang báo người dùng);
 * trường lỗi giữ giá trị gốc.
 */
export function normalizeSettings(base: unknown, override: unknown = {}): { settings: AiSettings; errors: string[] } {
    const errors: string[] = [];
    const b0 = isObj(base) ? base : {};
    // Luật chat chung gốc trong file luật viết thành MẢNG DÒNG cho dễ đọc / dễ so khác biệt (28/12/2026) → nối lại thành chữ.
    const b: Record<string, unknown> = Array.isArray(b0.house_rules) ? { ...b0, house_rules: b0.house_rules.map((x) => String(x ?? "")).join("\n") } : b0;
    const o = isObj(override) ? override : {};
    const pick = (k: string) => (k in o ? o[k] : b[k]);
    const fromOverride = (k: string) => k in o;

    const num = (k: string): number => {
        const spec = NUMBERS[k];
        const read = (v: unknown) => (v === "" || v === null || v === undefined ? NaN : Number(v));
        let v = read(pick(k));
        if (!Number.isFinite(v) || v < spec.min || v > spec.max) {
            if (fromOverride(k)) errors.push(`${k}: phải trong khoảng ${spec.min}..${spec.max}`);
            v = read(b[k]);
            if (!Number.isFinite(v) || v < spec.min || v > spec.max) v = spec.fallback;
        }
        return spec.int ? Math.round(v) : v;
    };
    const bool = (k: string): boolean => {
        const v = pick(k);
        if (typeof v === "boolean") return v;
        if (fromOverride(k) && v !== undefined) errors.push(`${k}: phải là true/false`);
        return typeof b[k] === "boolean" ? (b[k] as boolean) : BOOLS[k];
    };
    const str = (k: string, fallback: string, max = 2000): string => {
        const v = pick(k);
        if (typeof v === "string" && v.trim().length <= max) return v.trim() || fallback;
        if (fromOverride(k) && v !== undefined) errors.push(`${k}: chuỗi quá dài hoặc sai kiểu`);
        return typeof b[k] === "string" ? String(b[k]).trim() || fallback : fallback;
    };

    const modeRaw = String(pick("mode") || "");
    if (fromOverride("mode") && !["shadow", "live"].includes(modeRaw)) errors.push("mode: phải là shadow hoặc live");
    const mode: "shadow" | "live" = modeRaw === "live" ? "live" : "shadow";

    const baseClassifier = modelChoice(b.classifier, SAFE_MODEL, [], "classifier");
    const baseGenerator = modelChoice(b.generator, SAFE_MODEL, [], "generator");
    const tg = isObj(pick("telegram")) ? (pick("telegram") as Record<string, unknown>) : {};
    const tgBase = isObj(b.telegram) ? b.telegram : {};
    const chatId = String(tg.chat_id ?? tgBase.chat_id ?? "").trim();
    if (chatId && !/^-?\d{3,20}$|^@[\w]{4,64}$/.test(chatId)) errors.push("telegram.chat_id: phải là số (vd -100…) hoặc @tên_kênh");

    const settings: AiSettings = {
        enabled: bool("enabled"),
        mode,
        live_test_conversations: strList(pick("live_test_conversations"), 500),
        classifier: fromOverride("classifier") ? modelChoice(o.classifier, baseClassifier, errors, "classifier") : baseClassifier,
        generator: fromOverride("generator") ? modelChoice(o.generator, baseGenerator, errors, "generator") : baseGenerator,
        temperature: num("temperature"),
        max_tokens: num("max_tokens"),
        classifier_max_tokens: num("classifier_max_tokens"),
        confidence_threshold: num("confidence_threshold"),
        min_retrieval_score: num("min_retrieval_score"),
        top_k: num("top_k"),
        daily_cost_limit_usd: num("daily_cost_limit_usd"),
        monthly_cost_limit_usd: num("monthly_cost_limit_usd"),
        provider_rpm: num("provider_rpm"),
        timeout_seconds: num("timeout_seconds"),
        max_retries: num("max_retries"),
        debounce_seconds: num("debounce_seconds"),
        pos_grace_seconds: num("pos_grace_seconds"),
        sale_quiet_minutes: num("sale_quiet_minutes"),
        sale_reply_wait_minutes: num("sale_reply_wait_minutes"),
        max_turn_age_minutes: num("max_turn_age_minutes"),
        escalation_pause_minutes: num("escalation_pause_minutes"),
        max_replies_per_conversation_hour: num("max_replies_per_conversation_hour"),
        max_replies_per_conversation_day: num("max_replies_per_conversation_day"),
        min_seconds_between_sends_page: num("min_seconds_between_sends_page"),
        poll_interval_seconds: num("poll_interval_seconds"),
        max_attempts: num("max_attempts"),
        context_messages: num("context_messages"),
        context_chars: num("context_chars"),
        max_answer_chars: num("max_answer_chars"),
        price_max_age_hours: num("price_max_age_hours"),
        allow_partial_answers: bool("allow_partial_answers"),
        other_bot_quiet_hours: num("other_bot_quiet_hours"),
        page_error_backoff_minutes: num("page_error_backoff_minutes"),
        respect_dashboard_assignment: bool("respect_dashboard_assignment"),
        respect_pancake_assignee: bool("respect_pancake_assignee"),
        pause_tags: strList(pick("pause_tags"), 50),
        tag_answered: str("tag_answered", "Bot AI", 60),
        tag_needs_help: str("tag_needs_help", "Bot AI - Cần hỗ trợ", 60),
        own_sender_names: strList(pick("own_sender_names"), 20),
        persona: str("persona", "", 3000),
        // Giá trị gốc ở talpha_rules.json; sửa theo TỪNG PAGE (page-settings.ts → applyPageSettings).
        voice: parseVoice(pick("voice"), parseVoice(b.voice, DEFAULT_VOICE)),
        active_hours: parseActiveHours(pick("active_hours"), parseActiveHours(b.active_hours, DEFAULT_ACTIVE_HOURS)),
        handoff_enabled: bool("handoff_enabled"),
        handoff_message: str("handoff_message", "", 500),
        handoff_messages: langMessages(b.handoff_messages),
        handoff_messages_order: langMessages(b.handoff_messages_order),
        reveal_phrases: strList(b.reveal_phrases, 200),
        forbidden_topics: strList(pick("forbidden_topics"), 100),
        images: parseImageRules(pick("images"), parseImageRules(b.images, DEFAULT_IMAGES)),
        feedback_doubt_keywords: strList(b.feedback_doubt_keywords, 200),
        image_request_keywords: strList(b.image_request_keywords, 200),
        certificate_keywords: strList(b.certificate_keywords, 200),
        order_detail_icons: strList(b.order_detail_icons, 30),
        order_readback: parseReadbackSettings(b.order_readback),
        image_request_messages: langMessages(b.image_request_messages),
        off_topic_messages: langMessages(b.off_topic_messages),
        kanji_language: isObj(b.kanji_language)
            ? Object.fromEntries(Object.entries(b.kanji_language).filter(([k, v]) => !k.startsWith("_") && (v === "ja" || v === "zh")).map(([k, v]) => [k, String(v)]))
            : {},
        chat_shorthand: isObj(b.chat_shorthand)
            ? Object.fromEntries(Object.entries(b.chat_shorthand).filter(([k, v]) => !k.startsWith("_") && typeof v === "string" && k.trim() && v.trim())
                .map(([k, v]) => [k.trim().toLowerCase(), String(v).trim().slice(0, 80)]))
            : {},
        market_language: isObj(b.market_language)
            ? Object.fromEntries(Object.entries(b.market_language).filter(([k, v]) => !k.startsWith("_") && typeof v === "string" && /^[a-z]{2}$/.test(v)).map(([k, v]) => [k, String(v)]))
            : {},
        orders: parseOrders(pick("orders"), parseOrders(b.orders, DEFAULT_ORDERS)),
        product: DEFAULT_PRODUCT,
        nurture: parseNurture(b.nurture, DEFAULT_NURTURE),
        pos_fill: parsePosFill(b.pos_fill, DEFAULT_POS_FILL),
        address_lookup: parseAddressLookup(b.address_lookup, DEFAULT_ADDRESS_LOOKUP),
        vision: parseVision(b.vision, DEFAULT_VISION, PROVIDERS),
        tags_enabled: bool("tags_enabled"),
        handoff_mark_unread: bool("handoff_mark_unread"),
        reply_jitter_seconds: num("reply_jitter_seconds"),
        greeting_wait_seconds: num("greeting_wait_seconds"),
        ad_marker_wait_seconds: num("ad_marker_wait_seconds"),
        bot_question_keywords: strList(b.bot_question_keywords, 200),
        order_countries: parseCountries(b.order_countries),
        delivery_time_queries: strList(b.delivery_time_queries, 40),
        postal_sources: parsePostalSources(b.postal_sources),
        telegram: {
            enabled: typeof tg.enabled === "boolean" ? tg.enabled : tgBase.enabled === true,
            chat_id: chatId,
            notify_in_shadow: typeof tg.notify_in_shadow === "boolean" ? tg.notify_in_shadow : tgBase.notify_in_shadow === true,
        },
        webhook_enabled: bool("webhook_enabled"),
        webhook_allowed_ips: strList(pick("webhook_allowed_ips"), 20),
        poll_enabled: bool("poll_enabled"),
        // Bộ luật gốc nằm ở file luật (ai_chatbot.house_rules); chủ shop sửa ở Chatbot Sỹ Anh → Luật chat chung thì bản sửa thay bản gốc.
        // Lưu TRỐNG = quay về bộ luật gốc (không bao giờ chạy "không luật" vì lỡ tay xoá trắng).
        house_rules: str("house_rules", typeof b.house_rules === "string" ? b.house_rules.trim() : "", HOUSE_RULES_MAX),
        takeover: parseTakeover(o.takeover, parseTakeover(b.takeover, DEFAULT_TAKEOVER), errors),
        selling_style: bool("selling_style"),
        greet_first_turn: bool("greet_first_turn"),
        greeting_messages: langMessages(b.greeting_messages),
        closing_phrases: strList(b.closing_phrases, 200),
        objection_max_rounds: num("objection_max_rounds"),
        objection_queries: strList(b.objection_queries, 20),
        claim_phrases: strList(b.claim_phrases, 100),
        mark_unread: bool("mark_unread"),
        mark_unread_after_reply: bool("mark_unread_after_reply"),
        voice_note_messages: langMessages(b.voice_note_messages),
        order_hold_months: isObj(b.order_hold_months)
            ? Object.fromEntries(Object.entries(b.order_hold_months).filter(([k, v]) => /^(\*|[A-Z0-9]{2,5})$/.test(k) && Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= 12)
                .map(([k, v]) => [k, Math.round(Number(v))]))
            : {},
        claim_stale_hours: num("claim_stale_hours"),
        kb_sync_hours: num("kb_sync_hours"),
        chat_kb_hours: num("chat_kb_hours"),
        chat_kb_days: num("chat_kb_days"),
        chat_kb_min_conversations: num("chat_kb_min_conversations"),
        chat_kb_auto_enable: bool("chat_kb_auto_enable"),
        chat_kb_max_images: num("chat_kb_max_images"),
        chat_kb_image_hosts: strList(b.chat_kb_image_hosts, 10).filter((h) => /^[a-z0-9.-]+$/i.test(h)),
        pancake_url_template: (() => {
            const v = str("pancake_url_template", "", 300);
            if (v && !/^https:\/\/[\w.-]+\//.test(v)) { errors.push("pancake_url_template: phải bắt đầu bằng https://"); return ""; }
            return v;
        })(),
        // Bảng giá + từ đồng nghĩa chỉ đọc từ config (không sửa trên trang).
        pricing: pricing(b.pricing),
        synonyms: isObj(b.synonyms)
            ? Object.fromEntries(Object.entries(b.synonyms).filter(([k]) => !k.startsWith("_")).map(([k, v]) => [k, strList(v, 30)]))
            : {},
    };
    if (settings.tag_answered === settings.tag_needs_help) errors.push("tag_answered và tag_needs_help phải khác nhau");
    if (settings.monthly_cost_limit_usd < settings.daily_cost_limit_usd) {
        errors.push("monthly_cost_limit_usd phải ≥ daily_cost_limit_usd");
    }
    return { settings, errors };
}

/** Khoá được sửa trên trang (phần còn lại — bảng giá, từ đồng nghĩa — chỉ ở config). */
export const EDITABLE_KEYS = [
    "enabled", "mode", "live_test_conversations", "classifier", "generator", "temperature", "max_tokens",
    "classifier_max_tokens", "confidence_threshold", "min_retrieval_score", "top_k", "daily_cost_limit_usd",
    "monthly_cost_limit_usd", "provider_rpm", "timeout_seconds", "max_retries", "debounce_seconds", "pos_grace_seconds",
    "sale_quiet_minutes", "sale_reply_wait_minutes", "max_turn_age_minutes", "escalation_pause_minutes", "max_replies_per_conversation_hour", "max_replies_per_conversation_day",
    "min_seconds_between_sends_page", "poll_interval_seconds", "max_attempts", "context_messages", "context_chars",
    "max_answer_chars", "price_max_age_hours", "allow_partial_answers", "other_bot_quiet_hours",
    "page_error_backoff_minutes", "respect_dashboard_assignment",
    "respect_pancake_assignee", "pause_tags", "tag_answered", "tag_needs_help", "own_sender_names", "persona", "telegram",
    "webhook_enabled", "webhook_allowed_ips", "poll_enabled", "kb_sync_hours", "pancake_url_template",
    "chat_kb_hours", "chat_kb_days", "chat_kb_min_conversations", "chat_kb_auto_enable",
    "tags_enabled", "handoff_mark_unread", "reply_jitter_seconds", "greeting_wait_seconds", "ad_marker_wait_seconds",
    "house_rules", "takeover", "selling_style", "greet_first_turn", "mark_unread", "mark_unread_after_reply", "objection_max_rounds", "claim_stale_hours",
] as const;

/** Chỉ giữ khoá sửa được — trang gửi thừa khoá (pricing…) thì bỏ. */
export function pickEditable(o: unknown): Record<string, unknown> {
    if (!isObj(o)) return {};
    return Object.fromEntries(Object.entries(o).filter(([k]) => (EDITABLE_KEYS as readonly string[]).includes(k)));
}

/** Giá (USD) của một lượt gọi theo bảng giá. Model không có trong bảng → dòng "*" (đặt cao để trần chi phí chặn sớm). */
export function costUsd(p: Pricing, provider: string, model: string, inputTokens: number, outputTokens: number): number {
    const row = p[`${provider}:${model}`] || p[`${provider}:*`] || p["*"] || { input_per_m: 1, output_per_m: 3 };
    return (inputTokens * row.input_per_m + outputTokens * row.output_per_m) / 1_000_000;
}

/** Lượt này có được GỬI thật không: chế độ live + (không giới hạn hội thoại thử, hoặc hội thoại nằm trong danh sách). */
export function canSendLive(s: AiSettings, conversationId: string): boolean {
    if (s.mode !== "live") return false;
    return s.live_test_conversations.length === 0 || s.live_test_conversations.includes(conversationId);
}
