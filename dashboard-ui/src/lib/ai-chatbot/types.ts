// ═══════════════════════════════════════════════════════════════════
// AI Chatbot (25/11/2026) — kiểu dữ liệu dùng chung. File THUẦN: không import gì ngoài thư mục này
// (test biên dịch bằng tsc trần, không hiểu đường dẫn "@/…"). Xem docs/ai-chatbot/ARCHITECTURE.md.
// ═══════════════════════════════════════════════════════════════════

/** Ý định câu hỏi của khách. `price` mặc định là việc của luật POS (sổ luật `intent:price`). */
export const INTENTS = [
    "product_info", "product_usage", "product_comparison", "service_info", "warranty", "shipping",
    "return_policy", "promotion", "price", "objection", "order", "decline", "greeting", "general", "off_topic", "human_support", "complaint", "unknown",
] as const;
export type Intent = (typeof INTENTS)[number];

/** `objection` = khách do dự / từ chối SAU KHI đã nghe giá ("mắc quá", "để suy nghĩ đã") — AI thuyết phục nhẹ, có giới hạn lượt. */
/** Ý định phải chuyển Sale ngay, AI không trả lời (khách muốn chốt đơn, khiếu nại, đòi gặp người). */
export const HANDOFF_INTENTS: ReadonlySet<Intent> = new Set<Intent>(["order", "complaint", "human_support"]);

/** Ai gửi tin: khách · luật trả lời của POS (`is_automated`) · Botcake · tin hệ thống (không admin_name) · chính AI này ·
 *  BOT KHÁC gửi qua Public API (cùng tên gửi "Public API" mà không phải tin của module — vd bot AI Sale cũ) · người thật. */
export type SenderKind = "customer" | "pos_auto" | "botcake" | "system" | "ai_self" | "other_bot" | "human";

export type ChatMessage = {
    id: string;
    kind: SenderKind;
    text: string;
    /** epoch ms */
    at: number;
    senderName?: string | null;
    hasAttachment?: boolean;
    /** Loại tệp đính kèm (photo, sticker, audio…) trừ tin hệ thống — sticker / like không phải "tin không chữ" cần Sale (21/12/2026). */
    attachmentTypes?: string[];
    /** Đường dẫn ảnh đính kèm (photo / image) — để máy đọc ảnh của khách (image-read.ts, 31/12/2026). */
    imageUrls?: string[];
    /**
     * Chữ máy đọc từ ảnh của tin này (image-read.ts — model nhìn ảnh tả ảnh + chép chữ trong ảnh). CHỈ đưa vào lời nhắc AI và tin báo
     * Sale (context.ts, order-prompts.ts); luật từ khoá, tách SĐT bằng code… vẫn chỉ đọc `text` — chữ trong ảnh không kích luật.
     */
    imageText?: string;
};

export type ConversationInfo = {
    id: string;
    pageId: string;
    type?: string | null;
    tags: string[];
    assigneeIds: string[];
    customerName?: string | null;
    insertedAt?: number | null;
    /** Quảng cáo / bài viết khách bấm vào (Pancake `ad_ids` / `ads`, `post_id`) — AI lên đơn gắn vào đơn POS để gán marketer. */
    adId?: string | null;
    postId?: string | null;
};

/** Hội thoại đọc TƯƠI từ Pancake — tin xếp cũ → mới. `complete` = đọc được tới tin đầu tiên của hội thoại. */
export type ConversationSnapshot = {
    conversation: ConversationInfo | null;
    messages: ChatMessage[];
    complete: boolean;
};

export type PageConfig = {
    pageId: string;
    name: string;
    market: string | null;
    enabled: boolean;
    /** Có token page (admin dán) — chỉ khi có mới gửi / gắn tag được. */
    canSend: boolean;
    /** Cài đặt RIÊNG của page (ai_bot_pages.settings, page-settings.ts) — router phủ lên cài đặt chung. */
    settings?: unknown;
};

/** Ảnh của page (migration 0011): ảnh sản phẩm / ảnh phản hồi của khách. Gắn mục kiến thức (`entryId`) thì AI được gửi khi
 *  trả lời bằng mục đó; ảnh phản hồi không gắn = ảnh chung của page. */
import type { OrderAddress, OrderDraft, OrderStatus, PosOrderInput } from "./order-rules";
import type { PostalAdvice } from "./postal";

/** Cổng POS cho AI lên đơn (runtime: API POS chính thức của shop theo nước; chạy thử / test: giả). Tiền theo đơn vị HIỂN THỊ. */
export interface PosPort {
    /** `warning`: đơn đã tạo nhưng có điều Sale cần xem (POS tính tổng khác số đã báo khách, shop nhiều kho chưa chọn kho…). */
    createOrder(market: string, order: PosOrderInput): Promise<{ ok: boolean; orderId?: string | null; error?: string; ambiguous?: boolean; warning?: string | null }>;
    /** Tên tỉnh → mã tỉnh theo danh mục địa lý chính thức của POS (GET /geo/provinces?country_code — có cả Nhật, Đài…); nước khai
     *  `geo` (VN) thì khớp thêm huyện / xã nếu được. Tỉnh không có trong danh mục → `problem` để AI hỏi lại khách. */
    resolveGeo?(market: string, address: OrderAddress): Promise<{ ids: { province_id: string; district_id?: string; commune_id?: string } } | { problem: string }>;
}

/** Cổng tra mã bưu chính từ địa chỉ (postal-store.ts; test: giả). Chỉ đọc kho — không gọi mạng. */
export interface PostalPort {
    advise(market: string, address: OrderAddress): Promise<PostalAdvice>;
}

export type KbImage = { id: number; pageId: string; entryId: number | null; kind: "product" | "feedback"; title: string;
    /** Ảnh từ hồ sơ sản phẩm (chung cả nước) — chỉ đưa khi câu trả lời dùng đúng mục sản phẩm đó. */ fromProfile?: boolean };
export type ImageFile = { id: number; mime: string; bytes: Uint8Array; filename: string };

export type PosRuleKind = "first_message" | "keyword" | "regex" | "intent";
export type PosRule = {
    id: number;
    pageId: string | null;
    kind: PosRuleKind;
    pattern: string;
    enabled: boolean;
    note?: string | null;
};

export type KbScope = "global" | "market" | "page";
export type KbKind = "product" | "service" | "policy" | "guide" | "faq" | "page_info" | "pos_rule" | "document";
export type KbSource = "pos_sync" | "admin" | "learning";

export type KbEntry = {
    id: number;
    scope: KbScope;
    market: string | null;
    pageId: string | null;
    kind: KbKind;
    source: KbSource;
    isOfficial: boolean;
    title: string;
    content: string;
    keywords: string[];
    metadata: Record<string, unknown>;
    /** epoch ms lần đồng bộ nguồn gần nhất (giá / tồn kho) — null = nhập tay */
    syncedAt: number | null;
    /** epoch ms hết hiệu lực — null = không hạn */
    validUntil: number | null;
};

/** `queries` = truy vấn tìm kiếm RIÊNG của câu hỏi này (model viết lại — không dấu + ngôn ngữ khách). */
export type Question = { text: string; intent: Intent; queries?: string[] };

export type Classification = {
    language: string;
    primaryIntent: Intent;
    questions: Question[];
    productMentions: string[];
    searchQueries: string[];
    isFollowUp: boolean;
    topicChanged: boolean;
    needsHuman: boolean;
    injectionSuspected: boolean;
    confidence: number;
    /** "rule" = code tự đặt, chắc chắn (lượt khách chỉ thả sticker — 21/12/2026). */
    source: "model" | "fallback" | "rule";
};

export type RetrievedItem = {
    entry: KbEntry;
    score: number;
    /** Giá / tồn kho đã cũ hơn `price_max_age_hours` — không đưa giá cho AI. */
    stalePrice: boolean;
    matchedTerms: string[];
};

export type GeneratedAnswer = {
    answer: string;
    language: string;
    usedSourceIds: number[];
    confidence: number;
    unanswered: string[];
    /** Ảnh AI chọn gửi kèm (chỉ trong danh sách ảnh được đưa cho nó — router soát lại). */
    imageIds: number[];
    /**
     * Các tin gửi lần lượt (21/12/2026 — Tuân: "khách hỏi 3 câu 1 lần thì mình cũng nên tách thành 3 tin nhắn"): AI tách bằng dòng "---",
     * `answer` = các tin nối lại. Thiếu (dữ liệu cũ / phép thử) = một tin `answer`.
     */
    parts?: string[];
    /** Ảnh gửi ngay sau tin thứ mấy (1 = tin đầu); thiếu = sau tin cuối. */
    photoAfter?: number;
    /** Khách hẹn mua sau và đã đưa đủ thông tin: ngày shop liên hệ lại (YYYY-MM-DD) — router báo Sale (21/12/2026). */
    callbackDate?: string;
    /** Khách đang hẹn mua sau (chưa đủ thông tin cũng có): AI tóm thông tin đặt hàng đã có — router ghi tab Khách hẹn khi có SĐT. */
    laterOrder?: LaterOrder;
    /** Tên địa danh AI xin TRA trên bản đồ (địa chỉ khách thiếu phần / sai chính tả) — router tra rồi gọi AI lần hai (address-lookup.ts). */
    addressLookup?: string[];
    /** Dòng địa chỉ đầy đủ AI đọc lại để khách xác nhận (sau khi tra). */
    addressGuess?: string;
    /** Phần địa chỉ khách còn thiếu (theo AI) — ghi nhật ký lượt; AI phải nói rõ với khách đang thiếu phần nào. */
    addressMissing?: string[];
    /** Chatbot Sỹ Anh: luật chat của chủ shop bảo ca này phải có NGƯỜI xử lý → ghi chú nội bộ cho Sale (router báo Sale, tích chưa đọc, AI tạm dừng). */
    saleNote?: string;
    /** Khách vừa gửi ĐỦ thông tin đặt hàng (mua ngay): đơn AI đọc lại — router soát rồi dựng tin đọc lại cho khách xác nhận (readback.ts). */
    orderReadback?: RawReadback;
    /** Khách vừa đồng ý tin đọc lại đơn — AI đã viết câu cảm ơn; router báo Sale lên đơn. */
    orderConfirmed?: boolean;
};

/** Đơn AI đọc lại (readback.ts): tên + địa chỉ khách đưa, từng món: mô tả ngắn (tháng / mẫu), số set, giá CHÉP từ hồ sơ. Không có SĐT. */
export type ReadbackItem = { what: string; sets: number; price: string };
export type RawReadback = { name: string; address: string; items: ReadbackItem[] };

/** Thông tin đặt hàng của khách hẹn mua sau, AI tóm từ hội thoại (nguyên lời khách; không có SĐT — SĐT code tự lấy). */
export type LaterOrder = { name?: string; address?: string; items?: string; wanted?: string; date?: string };

/** Một dòng tab Khách hẹn (bảng ai_reservations, migration 0021). */
export type ReservationInput = {
    pageId: string; conversationId: string; market: string | null; pageName: string; customerName: string | null;
    /** null = khách chưa cho SĐT (vẫn ghi — Tuân 21/12/2026). */
    phone: string | null; contactName: string | null; address: string | null; items: string | null; wanted: string | null;
    /** YYYY-MM-DD — ngày lên đơn / liên hệ lại; null = khách chưa nói ngày. */
    orderDate: string | null; product: string | null; turnMessageId: string;
};

/** Lượt đã ghi của một lượt khách (idempotency + "Xét lại ngay"). */
export type TurnRun = { id: number; decision: Decision; reason?: string; answer?: string | null; imageIds?: number[]; sentMessageId?: string | null };

export type Decision = "answered" | "shadow" | "escalated" | "skipped" | "error";

export type TraceStep = { step: string; ok: boolean; detail?: string };

export type ConversationState = {
    pageId: string;
    conversationId: string;
    pausedUntil: number | null;
    pausedReason: string | null;
    language: string | null;
    lastProducts: number[];
    lastIntent: string | null;
    lastAiReplyAt: number | null;
    /** Chatbot Sỹ Anh: kịch bản (sản phẩm) đang dùng cho hội thoại ở page nhiều kịch bản (migration 0027, script-step.ts). */
    scriptKey?: string | null;
    /** Lần đầu hội thoại được ghi vào tab Khách hẹn (migration 0022) — dòng Sale đã xoá không tự ghi lại. */
    reservationLoggedAt?: number | null;
};

export type RunInput = {
    jobId: number | null;
    pageId: string;
    conversationId: string;
    turnMessageId: string;
    market: string | null;
    customerText: string;
    language: string | null;
    intent: string | null;
    classification: Classification | null;
    retrieved: { id: number; title: string; score: number; stale: boolean }[];
    answer: string | null;
    decision: Decision;
    reason: string;
    provider: string | null;
    model: string | null;
    inputTokens: number;
    outputTokens: number;
    costUsd: number;
    confidence: number | null;
    durationMs: number;
    sentMessageId: string | null;
    tagStatus: string | null;
    mode: string;
    trace: TraceStep[];
    /** Ảnh đã gửi (live) / định gửi (shadow) ở lượt này. */
    imageIds?: number[];
};

// ─── Cổng ra ngoài (router chỉ biết các interface này — Postgres / Pancake / AI thật hay giả đều được) ───

export type AiPurpose = "classify" | "generate" | "test" | "sandbox" | "kb_extract" | "nurture" | "pos_fill" | "vision";
/** Một phần của tin gửi model: chữ, hoặc ảnh (base64) — chỉ bước đọc ảnh (image-read.ts) gửi ảnh. */
export type AiContentPart = { type: "text"; text: string } | { type: "image"; mime: string; base64: string };
export type AiChatRequest = {
    purpose: AiPurpose;
    system: string;
    messages: { role: "user" | "assistant"; content: string | AiContentPart[] }[];
    json: boolean;
    temperature: number;
    maxTokens: number;
    /** false = xin model trả lời thẳng, không "suy nghĩ" trước (DeepSeek `thinking: disabled`) — đọc ảnh cần nhanh (31/12/2026). */
    thinking?: boolean;
};
export type AiChatResult = {
    text: string;
    provider: string;
    model: string;
    inputTokens: number;
    outputTokens: number;
    costUsd: number;
    latencyMs: number;
};
export type AiErrorCode = "config" | "timeout" | "rate_limited" | "http" | "bad_response" | "budget" | "network";

export class AiError extends Error {
    code: AiErrorCode;
    retryable: boolean;
    status?: number;
    /** Token hãng VẪN tính dù lượt lỗi (vd Gemini MAX_TOKENS) — để ghi chi phí đúng. */
    usage?: { inputTokens: number; outputTokens: number };
    constructor(code: AiErrorCode, message: string, retryable: boolean, status?: number) {
        super(message);
        this.name = "AiError";
        this.code = code;
        this.retryable = retryable;
        this.status = status;
    }
}

export interface AiPort {
    chat(req: AiChatRequest): Promise<AiChatResult>;
}

export type SendResult = { ok: boolean; messageId?: string | null; error?: string; ambiguous?: boolean };

export interface ChatPort {
    /**
     * Đọc TƯƠI. `fresh` = bỏ qua bộ đệm danh sách hội thoại (lần soát cuối trước khi gửi); `sinceMs` = hội thoại cập nhật
     * từ mốc này (để tìm đúng hội thoại trong danh sách); `untilMs` = nhiều khả năng không có gì mới sau mốc này (nhắc khách im). Lỗi → ném. `conversation = null` = KHÔNG đọc được tag / người
     * phụ trách → router coi là "không chắc", không gửi.
     */
    /** `hintMs` = giờ cập nhật đã biết của hội thoại — tìm bản ghi trong khung ±1 phút quanh đó (một lần gọi) trước khi lật danh sách.
     *  `untilMs` = chỉ lấy tin tới mốc này (Chatbot Sỹ Anh).
     *  `images` = "read": ảnh khách gửi gần đây chưa đọc thì cho AI đọc ngay (router, điền đơn POS); bỏ trống: chỉ lấy chữ đã đọc sẵn. */
    fetchConversation(pageId: string, conversationId: string, opts?: { fresh?: boolean; sinceMs?: number; hintMs?: number; untilMs?: number; images?: "read" | "cache" }): Promise<ConversationSnapshot>;
    /** Cho AI đọc ảnh khách gửi trong các tin ĐÃ đọc từ Pancake (không đọc lại Pancake) — router gọi sau khi qua các bước chặn (image-read.ts).
     *  Không có (bản giả / chưa bật) = không đọc ảnh. Lỗi một ảnh không ném — tin đó giữ nguyên "[ảnh/tệp]". */
    readImages?(pageId: string, conversationId: string, messages: ChatMessage[]): Promise<ChatMessage[]>;
    sendText(pageId: string, conversationId: string, text: string): Promise<SendResult>;
    /** Gửi ảnh (tải lên Pancake rồi gửi content_ids — MỘT tin, không kèm chữ: API cấm gửi chung). */
    sendImages(pageId: string, conversationId: string, files: ImageFile[]): Promise<SendResult>;
    /** Gắn tag theo TÊN (tag phải có sẵn trên Pancake — public API không tạo tag). Không bao giờ tạo tag. Page chưa tạo tag
     *  → `skipped` (tag là TUỲ CHỌN — không phải lỗi, không cần cấu hình từng page). */
    addTag(pageId: string, conversationId: string, tagName: string): Promise<{ ok: boolean; error?: string; skipped?: boolean }>;
    /** Đánh dấu hội thoại CHƯA ĐỌC (chuyển Sale — hội thoại nổi lên đầu hộp thư Pancake). Không có = bỏ qua. */
    markUnread?(pageId: string, conversationId: string): Promise<{ ok: boolean; error?: string }>;
}

/**
 * Chat theo SẢN PHẨM (21/12/2026): món của hội thoại — từ camp khách bấm vào (ad_ids → camp → món, màn "Camp → Sản phẩm"),
 * không có camp thì món mặc định của page. knowledge = hồ sơ ĐÃ DUYỆT của món (phần chung + phần riêng nước) + nội dung riêng
 * của camp; AI chỉ chat món này. approved = false → hồ sơ chưa duyệt, AI không có gì để nói → chuyển Sale.
 */
export type ProductFocus = {
    key: string;
    name: string;
    /** Mã nước của hồ sơ (AE, TW…) — chọn phần riêng nước + ảnh in giá. */
    country: string | null;
    source: "camp" | "page_default";
    campaignId: string | null;
    campaignName: string | null;
    approved: boolean;
    knowledge: string;
    /** Tin chào soạn sẵn của nước (hồ sơ → phần riêng nước). Rỗng = không có. */
    greeting: string;
    /** Ảnh của món dùng được ở nước này (đã bỏ ảnh giới hạn nước khác), theo thứ tự gửi. */
    images: { id: number; title: string; tags: string[] }[];
};

export interface FocusPort {
    resolve(o: { pageId: string; pageMarket: string | null; adId: string | null; defaultKey: string }): Promise<ProductFocus | null>;
    /** Id ảnh đã gửi cho hội thoại này (không gửi lại). */
    sentImageIds(pageId: string, conversationId: string): Promise<number[]>;
}

export type EscalationPayload = {
    pageId: string;
    pageName: string;
    market: string | null;
    conversationId: string;
    customerName: string | null;
    question: string;
    context: string[];
    reason: string;
    reasonLabel: string;
    dashboardUrl: string | null;
    pancakeUrl: string | null;
    mode: string;
};

export interface NotifierPort {
    notify(p: EscalationPayload): Promise<{ ok: boolean; error?: string }>;
}

export type UnansweredInput = {
    pageId: string;
    market: string | null;
    conversationId: string;
    messageId: string;
    text: string;
    intent: string | null;
    language: string | null;
    reason: string;
    runId: number | null;
};

/** Việc cho Hàng chờ sale: một việc đang mở / hội thoại, khách nhắn tiếp thì gộp vào. */
export type SaleQueueInput = {
    pageId: string;
    conversationId: string;
    market: string | null;
    customerName: string | null;
    reason: string;
    customerText: string;
    /** Câu AI soạn dở mà chưa gửi — sale xem / chép dùng được. */
    draft: string | null;
    /** Thông tin kèm (đơn khách đã đưa, câu còn thiếu…). */
    note: string | null;
    mode: string;
};

/** Lịch nhắc khách chưa chốt (followup.ts) — một dòng / hội thoại. `step` = đã nhắc mấy lần. */
export type Followup = { pageId: string; conversationId: string; turnMessageId: string; anchorAt: number; step: number; nextAt: number | null; status: "waiting" | "done" | "stopped" };

export interface RouterStore {
    getPage(pageId: string): Promise<PageConfig | null>;
    getRunForTurn(pageId: string, conversationId: string, turnMessageId: string): Promise<TurnRun | null>;
    /** null = lượt này đã có quyết định (UNIQUE) — không ghi đè. */
    insertRun(run: RunInput): Promise<number | null>;
    /** "Xét lại ngay": giữ lượt cũ trong nhật ký nhưng nhả khoá lượt (đổi turn_message_id thành "<lượt>#redo<id>") để ghi lượt mới. */
    archiveRun(runId: number): Promise<void>;
    getConversationState(pageId: string, conversationId: string): Promise<ConversationState | null>;
    /** Nhớ kịch bản của hội thoại (page nhiều kịch bản). Kho không có thì lượt sau tự nhận lại theo quảng cáo. */
    setConversationScript?(pageId: string, conversationId: string, scriptKey: string): Promise<void>;
    /** Lưu ngôn ngữ / sản phẩm đang bàn / lần AI trả lời — KHÔNG đụng cột tạm dừng (lệnh tạm dừng của Sale không bị đè). */
    saveConversationState(s: ConversationState): Promise<void>;
    /** Tạm dừng AI ở hội thoại tới `untilMs` (chỉ kéo DÀI — không rút ngắn lệnh tạm dừng đang có). */
    pauseConversation(pageId: string, conversationId: string, untilMs: number, reason: string): Promise<void>;
    /** Dòng outbox của lượt (null = chưa giữ chỗ). */
    getOutbox(pageId: string, conversationId: string, turnMessageId: string): Promise<{ status: string; updatedAt: number; text: string } | null>;
    /** Sale đã bấm "Tôi xử lý" hội thoại này ở Hàng chờ → AI im. */
    isAssignedOnDashboard(pageId: string, conversationId: string): Promise<boolean>;
    /** Đưa hội thoại vào Hàng chờ sale (đang chờ rồi thì cập nhật). */
    openSaleQueue(item: SaleQueueInput): Promise<number>;
    /** Số lần AI đã đáp lại lời do dự / từ chối của khách ở hội thoại này từ `sinceMs`. */
    countObjectionReplies(pageId: string, conversationId: string, sinceMs: number): Promise<number>;
    countAiRepliesSince(pageId: string, conversationId: string, sinceMs: number): Promise<number>;
    lastPageSendAt(pageId: string): Promise<number | null>;
    costSince(sinceMs: number): Promise<number>;
    listPosRules(pageId: string): Promise<PosRule[]>;
    knowledgeCandidates(scope: { pageId: string; market: string | null }): Promise<KbEntry[]>;
    /** Ảnh đang bật của page (không kèm file). */
    pageImages(pageId: string): Promise<KbImage[]>;
    /** File ảnh để gửi (null = đã xoá / tắt). */
    imageFiles(ids: number[]): Promise<ImageFile[]>;
    /** Đơn nháp ĐANG LÀM của hội thoại (collecting / confirming / creating) — null = chưa có. */
    getOrderDraft(pageId: string, conversationId: string, maxAgeMs?: number): Promise<OrderDraft | null>;
    /** Lưu đơn nháp (thêm mới / cập nhật theo id). Trả id. */
    saveOrderDraft(d: OrderDraft): Promise<number>;
    /** Đơn của hội thoại đã kết thúc gần đây (AI lên xong / không rõ / POS lỗi / Sale tiếp nhận) — khách đặt tiếp thì Sale xem. */
    lastSettledOrder(pageId: string, conversationId: string, sinceMs: number): Promise<{ status: OrderStatus; posOrderId: string | null; at: number } | null>;
    /** Đơn kẹt ở "đang tạo" quá `ms` → ghi "không rõ", trả danh sách để worker báo người vận hành. */
    recoverStuckOrders(ms: number): Promise<{ id: number; pageId: string; conversationId: string }[]>;
    /** Giữ chỗ tạo đơn POS: confirming → creating (MỘT lần — false = đã / đang tạo ở nơi khác). */
    claimOrderCreate(id: number): Promise<boolean>;
    finishOrder(id: number, status: OrderStatus, posOrderId: string | null, error: string | null): Promise<void>;
    ownSentMessageIds(pageId: string, conversationId: string): Promise<Set<string>>;
    /** Chữ các tin module đã gửi ở hội thoại (đã gọn khoảng trắng) — nhận ra tin của mình khi id Pancake khác id lúc gửi. */
    ownSentTexts(pageId: string, conversationId: string): Promise<Set<string>>;
    /** Lúc (epoch ms) module gửi được tin ảnh ở hội thoại (outbox "<lượt>#img" đã gửi) — nhận ra tin chỉ-ảnh của mình. */
    ownImageSendTimes(pageId: string, conversationId: string): Promise<number[]>;
    /** Ghi nhận page đang có bot khác trả lời (page ở chế độ tự động sẽ tự nghỉ). */
    markOtherBot(pageId: string): Promise<void>;
    /** Giữ chỗ gửi (UNIQUE theo lượt) — false = lượt này đã gửi / đang gửi ở nơi khác. */
    reserveOutbox(pageId: string, conversationId: string, turnMessageId: string, text: string): Promise<boolean>;
    finishOutbox(pageId: string, conversationId: string, turnMessageId: string, status: "sent" | "failed" | "unknown",
        pancakeMessageId?: string | null, error?: string | null): Promise<void>;
    recordUnanswered(q: UnansweredInput): Promise<void>;
    /** Ghi / bổ sung khách hẹn mua sau (mỗi hội thoại một dòng). `allowCreate` false → chỉ bổ sung dòng đang có ("skipped" khi chưa có
     *  dòng — vd Sale đã xoá). Ô trống không đè ô đã có. Tạo dòng thì ghi `reservationLoggedAt` của hội thoại. */
    saveReservation(r: ReservationInput, allowCreate: boolean): Promise<"created" | "updated" | "skipped">;
    /** Đặt lịch nhắc MỚI cho hội thoại (tính lại từ đầu theo tin khách vừa trả lời xong). */
    scheduleFollowup(f: { pageId: string; conversationId: string; turnMessageId: string; anchorAt: number; nextAt: number }): Promise<void>;
    /** Khách nhắn lời kết ("ok po") mà AI im: lịch đang chờ giữ nguyên giờ, chỉ dời mốc sang tin mới. */
    rebaseFollowup(pageId: string, conversationId: string, turnMessageId: string, anchorAt: number): Promise<void>;
    /** Dừng lịch đang chờ (Sale vào, đã mua, khách từ chối…). */
    stopFollowup(pageId: string, conversationId: string, reason: string): Promise<void>;
    getFollowup(pageId: string, conversationId: string): Promise<Followup | null>;
    /** Dời / kết thúc lịch — chỉ khi lịch vẫn tính từ đúng `turnMessageId` (khách nhắn thêm trong lúc soạn thì không đè lịch mới). */
    moveFollowup(pageId: string, conversationId: string, turnMessageId: string, u: { step: number; nextAt: number | null; reason?: string | null }): Promise<void>;
    /** Số tin nhắc đã gửi cho khách này từ `sinceMs`. */
    countFollowupsSince(pageId: string, conversationId: string, sinceMs: number): Promise<number>;
    reserveNotification(dedupKey: string, payload: unknown): Promise<boolean>;
    finishNotification(dedupKey: string, ok: boolean, error?: string | null): Promise<void>;
}
