// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — LÊN ĐƠN (THUẦN, có test). 29/11/2026: khách chốt đơn → AI hỏi phần còn thiếu, soát SĐT / địa chỉ theo nước, đọc lại
// đơn cho khách xác nhận rồi tạo đơn POS (trạng thái "Mới" — Sale kiểm tra). File này: danh mục sản phẩm (từ kiến thức POS), gộp
// thông tin khách vừa đưa vào đơn nháp, soát (thiếu / sai), tính tiền, khối đơn đọc lại cho khách, đơn gửi POS.
//
// Tiền KHÔNG qua AI: giá = giá biến thể POS (đã quy đổi) × số lượng; giá combo = BẢNG GIÁ THEO SỐ LƯỢNG người dùng khai cho từng sản
// phẩm ở cài đặt page (2 set = 15.999…) — số lượng không có trong bảng thì chuyển Sale, không tự suy. Khối đơn đọc lại cho khách
// (món × số lượng, tổng, tên, SĐT, địa chỉ) do CODE dựng từ đơn nháp — đúng thứ sẽ gửi POS. SĐT lấy bằng code từ chữ khách (không gửi
// cho AI). Luật từng nước: talpha_rules.json → ai_chatbot.order_countries.
// ═══════════════════════════════════════════════════════════════════
import type { KbEntry } from "./types";

/** Giá theo số lượng của một sản phẩm: mua `qty` cái thì TỔNG là `total` (đơn vị tiền hiển thị). */
export type PriceTier = { qty: number; total: number };
export type OrderProduct = { id: number; name: string; tiers: PriceTier[] };

export type OrderSettings = {
    enabled: boolean; status: number; max_turns: number; shipping_fee: number; tag: string; note: string; draft_hours: number;
    /** Mua từ chừng này món (cộng cả đơn) thì miễn phí giao — "mua 2 miễn phí ship" trong kịch bản. 0 = không có. */
    free_ship_qty: number;
    /** Chặn lên đơn khi tồn kho POS không đủ. Mặc định TẮT: nhiều shop không theo dõi kho (tồn âm) mà vẫn bán. */
    check_stock: boolean;
    /** Hội thoại vừa có đơn AI lên xong / Sale tiếp nhận trong chừng này giờ → khách nhắn đặt tiếp thì chuyển Sale, AI không mở đơn mới. */
    reorder_block_hours: number;
    /** Giá combo phải ≥ tỷ lệ này × giá lẻ cộng lại (chặn gõ thiếu số 0) và ≤ giá lẻ. */
    min_combo_ratio: number;
    /** Khách "ok" chỉ tính trong chừng này phút sau khi bản đọc lại được gửi — quá thì AI đọc lại đơn (khách xác nhận hôm sau, lúc đó
     *  Sale có thể đã tự lên đơn). */
    confirm_valid_minutes: number;
    /** Câu báo "đã lên đơn" theo ngôn ngữ — dùng khi câu AI viết bị loại (đơn khách đã xác nhận không vì thế mà bị bỏ). */
    created_messages: Record<string, string>;
    /** Sản phẩm page này bán (mục kiến thức POS) + TÊN GỌI VỚI KHÁCH (tên POS thường chỉ là mã "093") + giá theo số lượng. Rỗng = mọi sản phẩm POS của nước. */
    products: OrderProduct[];
};
export const DEFAULT_ORDERS: OrderSettings = { enabled: false, status: 0, max_turns: 12, shipping_fee: 0, free_ship_qty: 0, tag: "AI lên đơn", note: "AI Chatbot lên đơn từ chat",
    draft_hours: 72, check_stock: false, reorder_block_hours: 24, min_combo_ratio: 0.3, confirm_valid_minutes: 180, created_messages: {}, products: [] };

/**
 * Danh sách sản phẩm lên đơn của page (cài đặt người dùng nhập / trình duyệt gửi) → đúng kiểu. Giá theo số lượng: số lượng nguyên
 * 1–99, tổng > 0, mỗi số lượng một dòng (dòng sau đè dòng trước), tối đa 10 mức. Dòng sai bị bỏ + ghi vào `errors` (nếu đưa).
 */
export function parseOrderProducts(v: unknown, errors?: string[]): OrderProduct[] {
    if (!Array.isArray(v)) return [];
    const out: OrderProduct[] = [];
    for (const x of v.slice(0, 20)) {
        if (!x || typeof x !== "object" || Array.isArray(x)) continue;
        const r = x as Record<string, unknown>;
        const id = Number(r.id);
        if (!Number.isInteger(id) || id <= 0 || out.some((p) => p.id === id)) continue;
        const tiers = new Map<number, number>();
        for (const t of Array.isArray(r.tiers) ? r.tiers.slice(0, 30) : []) {
            const row = (t && typeof t === "object" ? t : {}) as Record<string, unknown>;
            const qty = Number(row.qty), total = Number(row.total);
            if (!Number.isInteger(qty) || qty < 1 || qty > 99 || !Number.isFinite(total) || total <= 0 || total > 1e12) {
                errors?.push(`orders.products: giá theo số lượng của sản phẩm ${id} có dòng sai (số lượng 1–99, tổng tiền > 0)`);
                continue;
            }
            tiers.set(qty, total);
        }
        out.push({
            id, name: typeof r.name === "string" ? r.name.trim().slice(0, 120) : "",
            tiers: [...tiers].sort((a, b) => a[0] - b[0]).slice(0, 10).map(([qty, total]) => ({ qty, total })),
        });
    }
    return out;
}

/** Hỏi lại chỗ địa chỉ nghi sai tối đa chừng này vòng — sau đó đọc lại cả đơn cho khách tự soát (khỏi hỏi mãi). */
export const MAX_ISSUE_ROUNDS = 2;

export const ADDRESS_PARTS = ["post_code", "province", "city", "district", "ward", "street", "building"] as const;
export type AddressPart = (typeof ADDRESS_PARTS)[number];
/** `province_en`: tên tỉnh dạng Latin (AI phiên âm 奈良県 → "Nara") — để khớp danh mục tỉnh của POS. */
export type OrderAddress = Partial<Record<AddressPart, string>> & { province_en?: string };

/** Luật một nước (mã shop_label: JP, TW, SG, AE, AEL, VN). */
export type CountryRule = {
    country_code: string; trunk_zero: boolean; phone_regex: string;
    /** Dạng số DI ĐỘNG — chỉ để tự thêm số 0 đầu khi khách gõ thiếu. Không khai = dùng phone_regex. */
    mobile_regex?: string;
    postal_regex?: string; required: AddressPart[]; geo?: boolean;
    /** Mã bưu chính TRA được từ địa chỉ (bảng postal_codes, postal.ts) — khách không phải gõ mã. Chưa nạp dữ liệu thì vẫn hỏi như cũ. */
    postal_lookup?: boolean;
    /**
     * Điền đơn POS (pos-fill-run.ts) được SUY tỉnh khi khách không ghi mà khu chỉ thuộc MỘT tỉnh (24/12/2026, Tuân duyệt: khách UAE hay
     * chỉ ghi "Mudon Al Ramin 6/villa 288" (đơn #774) — Mudon chỉ có ở Dubai). Chỉ bước điền đơn dùng; AI lên đơn / hỏi khách không đổi.
     */
    infer_province?: boolean;
    /**
     * Mã nước ISO 2 chữ để TRA ĐỊA DANH trên bản đồ (25/12/2026, address-lookup.ts — Tuân: "tôi cần chatbot tra được địa chỉ như thế, nếu
     * đoán thì confirm lại với khách xem đúng chưa"). Có khai → AI chat gặp địa chỉ thiếu phần / sai chính tả thì tra tên khu, đọc lại địa
     * chỉ đầy đủ và HỎI khách xác nhận; bước điền đơn POS nhận địa chỉ shop đọc lại mà khách đã xác nhận. Không khai = như cũ.
     */
    lookup_country?: string;
    /**
     * Mẫu (regex, không phân biệt hoa thường) nhận ra SỐ NHÀ kiểu riêng của nước, cộng với mẫu chung (villa / house / flat / #12 / 號 / 樓) —
     * máy soát khách đã gõ số nhà chưa trước khi AI nói "địa chỉ còn thiếu số nhà" (generator.ts → hasHouseNumber). Đài: "No. 100".
     */
    house_number_pattern?: string;
    /**
     * Mẫu (regex, không phân biệt hoa thường) nhận ra khách chọn NHẬN Ở CỬA HÀNG thay vì giao tận nhà (Đài: 7-11 / FamilyMart / 門市 —
     * 31/12/2026). Khớp chữ khách gõ hoặc chữ máy đọc từ ảnh (hoá đơn cửa hàng) → không tra / soát địa chỉ nhà, không đòi số nhà.
     */
    pickup_pattern?: string;
    /** Dặn thêm AI về địa chỉ nước đó (cách viết đọc lại, nhận ở cửa hàng…) — vào khối địa chỉ của lời nhắc (generator.ts → addressRules). */
    address_notes?: string[];
    /** Số chữ số lẻ của tiền nước đó (Nhật / Đài / Việt Nam: 0; Singapore / UAE: 2) — tiền lẻ hơn mức này không gửi POS được. */
    money_decimals?: number;
    /** Cách chia địa chỉ nước đó thành từng phần (cho AI đọc đơn) + tên từng phần khi hỏi khách ("prefecture", "emirate"…). */
    address_help?: string;
    labels?: Record<string, string>;
    /** Múi giờ của KHÁCH ở nước đó (IANA, vd "Asia/Tokyo") — câu chốt đơn chúc theo buổi của khách ("chúc bạn buổi tối tốt lành"). */
    timezone?: string;
};

/** Các phần một địa chỉ ĐỦ của nước đó, bằng tên hỏi khách ("emirate; area / community; street and building / villa") — bỏ mã bưu chính. */
export function addressPartsText(rule: CountryRule): string {
    return rule.required.filter((k) => k !== "post_code").map((k) => rule.labels?.[`address.${k}`] || k).join("; ");
}

/** Một khoảng thời gian ghi trong chữ: "7–10 days", "3-5 ngày", "2 週間", "5 天"… */
const DURATION_RE = /\d+\s*(?:[–—\-~〜至到]\s*\d+\s*)?(?:business\s+|working\s+)?(?:days?|ngày|hari|araw|日間?|天|วัน|일|يوم|أيام|weeks?|tuần|minggu|週間?|周)/gi;
/** Các con số nằm TRONG khoảng thời gian của một đoạn chữ ("…2 set ¥15,999… giao 3-5 ngày" → ["3", "5"]) — để soát thời gian giao hàng AI nhắc. */
export function durationDigits(text: string): string[] {
    return [...String(text || "").normalize("NFKC").matchAll(DURATION_RE)].flatMap((m) => m[0].match(/\d+/g) || []);
}

export type DayPart = "morning" | "afternoon" | "evening" | "night";
/** Buổi trong ngày theo giờ địa phương của khách: sáng 5–11h, chiều 11–18h, tối 18–22h, đêm 22–5h. Không có / sai múi giờ → null. */
export function dayPart(nowMs: number, timeZone: string | undefined): DayPart | null {
    if (!timeZone) return null;
    try {
        const h = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone }).format(new Date(nowMs)));
        if (!Number.isFinite(h)) return null;
        return h >= 5 && h < 11 ? "morning" : h >= 11 && h < 18 ? "afternoon" : h >= 18 && h < 22 ? "evening" : "night";
    } catch { return null; }
}

/** Giờ địa phương của khách cho lời nhắc AI: "Monday 21 December 2026, 18:30 (evening)". Không có / sai múi giờ → "". */
export function localTimeLabel(nowMs: number, timeZone: string | undefined): string {
    const part = dayPart(nowMs, timeZone);
    if (!part) return "";
    const d = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit",
        hourCycle: "h23", timeZone }).format(new Date(nowMs));
    return `${d} (${part})`;
}

/** Ngày hẹn AI trả (YYYY-MM-DD) hợp lệ: sau hôm nay (giờ của khách) và không quá `maxDays` ngày. Sai → null. */
export function validCallbackDate(date: string | undefined, nowMs: number, timeZone: string | undefined, maxDays = 120): string | null {
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    const t = Date.parse(`${date}T12:00:00Z`);
    if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== date) return null;
    let today: string;
    try { today = new Intl.DateTimeFormat("en-CA", { timeZone: timeZone || "UTC", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(nowMs)); }
    catch { today = new Date(nowMs).toISOString().slice(0, 10); }
    return date > today && t - nowMs <= maxDays * 86400_000 ? date : null;
}

export type CatalogItem = {
    entryId: number; productId: string; variationId: string;
    /** Tên trên POS (gửi lại POS) · tên gọi với khách (cài đặt page; không có = tên POS). */
    productName: string; displayName: string; variantName: string;
    /** Sản phẩm có mấy biến thể — chỉ có một thì không nhắc tên biến thể với khách. */
    variantCount: number;
    unitPrice: number | null; stock: number | null; currency: string;
    /** Giá theo số lượng của SẢN PHẨM này (cài đặt page). */
    tiers: PriceTier[];
};

/** Tên món nói với khách: tên gọi của page + tên biến thể (khi sản phẩm có nhiều biến thể). */
export const itemLabel = (c: CatalogItem) => `${c.displayName}${c.variantCount > 1 && c.variantName ? ` (${c.variantName})` : ""}`;
export type OrderItem = { variationId: string; quantity: number };
export type OrderStatus = "collecting" | "confirming" | "creating" | "created" | "simulated" | "failed" | "unknown" | "cancelled" | "handed_off";
export const ACTIVE_ORDER_STATUSES: OrderStatus[] = ["collecting", "confirming", "creating"];
/** Đơn đã kết thúc theo kiểu "có người / có đơn rồi" — khách nhắn đặt tiếp thì Sale xem, AI không mở đơn mới (order-step.ts). */
export const SETTLED_ORDER_STATUSES: OrderStatus[] = ["created", "unknown", "failed", "handed_off"];

/**
 * Bản đọc lại đơn ĐÃ đưa khách: chữ đúng như đã gửi, mã tin Pancake, có gửi thật không (chế độ thử = false), dấu của nội dung đơn
 * lúc đó (`hash` — món, giá, giảm, ship, tổng, tên, SĐT, địa chỉ). Khách "ok" chỉ được tính khi tin page NGAY TRƯỚC lượt khách là
 * đúng bản này và đơn chưa đổi gì.
 */
export type ConfirmRecord = { messageId: string | null; text: string; live: boolean; hash: string; /** Lúc gửi / soạn bản đọc lại (epoch ms). */ at?: number | null };

export type OrderDraft = {
    id: number | null; pageId: string; conversationId: string; market: string | null; status: OrderStatus;
    items: OrderItem[];
    /** Khách muốn mua gì — lời AI tóm tắt theo chữ khách ("2 set dây chuyền tim"), không có giá. Dùng khi chưa khớp được sản phẩm POS
     *  (page chưa cấu hình xong sản phẩm): bản đọc lại + tin báo Sale lên đơn tay dùng dòng này. */
    wanted: string | null;
    name: string | null; phone: string | null; address: OrderAddress;
    /** Chỗ AI nghi địa chỉ chưa đúng — câu tiếp theo hỏi lại "có phải … không". */
    issues: string[];
    /** Số vòng đã hỏi lại chỗ nghi sai. */
    issueRounds: number;
    /** Ngôn ngữ nói với khách suốt đơn này (text.ts → stickyLanguage). */
    language: string | null;
    /** Mã tỉnh (huyện / xã nếu khớp) theo danh mục địa lý chính thức của POS. */
    geo: { province_id: string; district_id?: string; commune_id?: string } | null;
    confirm: ConfirmRecord | null;
    /** Mã bưu chính trong đơn do khách gõ hay máy tra từ địa chỉ — mã máy tra được tra lại mỗi khi địa chỉ đổi. */
    postalSource: "customer" | "lookup" | null;
    /** Khoá các câu máy đã hỏi lại khách (tra mã bưu chính…) — mỗi điều chỉ hỏi một lần. */
    asked: string[];
    turns: number; posOrderId: string | null; error: string | null;
    /** Lần cập nhật gần nhất (epoch ms) — Sale nhắn SAU mốc này = Sale đã tiếp nhận, AI bỏ đơn nháp. */
    updatedAt: number | null;
};

export function newDraft(pageId: string, conversationId: string, market: string | null): OrderDraft {
    return { id: null, pageId, conversationId, market, status: "collecting", items: [], wanted: null, name: null, phone: null, address: {},
        issues: [], issueRounds: 0, language: null, geo: null, confirm: null, postalSource: null, asked: [], turns: 0, posOrderId: null, error: null, updatedAt: null };
}

/** Kết quả AI đọc lượt khách (order-flow.ts → parseExtraction). null = khách không nói tới mục đó (giữ giá trị cũ). */
export type OrderExtraction = {
    items: { variation_id: string; quantity: number }[] | null;
    /** Khách muốn mua gì (lời tóm tắt theo chữ khách, kèm số lượng, KHÔNG giá). null = không nói / không đổi. */
    wanted: string | null;
    name: string | null;
    address: OrderAddress | null;
    /** Tỉnh AI suy từ khu khi khách KHÔNG ghi tỉnh (tiếng Anh) — chỉ có khi lời nhắc xin (`inferProvince`). null = không chắc / khách đã ghi. */
    province_guess?: string | null;
    /** Shop (AI / Sale) đã đọc lại địa chỉ đầy đủ và khách XÁC NHẬN → phần shop bổ sung tính là khách đã đưa. Chỉ có khi lời nhắc xin (`shopConfirm`). */
    address_confirmed?: boolean;
    address_issues: string[];
    confirm: "yes" | "no" | "none";
    cancel: boolean;
    wants_human: boolean;
};

// ─── Danh mục ──────────────────────────────────────────────────────

/**
 * Biến thể lên đơn được: mục sản phẩm POS (chính thức) có id biến thể. Giá cũ hơn hạn → không có giá (không báo, không tính).
 * `products` (cài đặt page) có thì CHỈ các sản phẩm đó, kèm tên gọi với khách + giá theo số lượng.
 */
export function orderCatalog(entries: KbEntry[], now: number, priceMaxAgeMs: number, products: OrderProduct[] = []): CatalogItem[] {
    const out: CatalogItem[] = [];
    const chosen = new Map(products.map((p) => [p.id, p]));
    for (const e of entries) {
        if (e.kind !== "product" || e.source !== "pos_sync") continue;
        if (chosen.size && !chosen.has(e.id)) continue;
        const md = e.metadata as { product_id?: string; currency?: string; variants?: { id?: string; name?: string; price?: number | null; stock?: number | null }[] };
        const fresh = e.syncedAt !== null && now - e.syncedAt <= priceMaxAgeMs;
        const variants = (md.variants || []).filter((v) => v?.id && md.product_id);
        const cfg = chosen.get(e.id);
        for (const v of variants) {
            out.push({
                entryId: e.id, productId: String(md.product_id), variationId: String(v.id), productName: e.title,
                displayName: (cfg?.name || "").trim() || e.title, variantName: String(v.name || ""), variantCount: variants.length,
                unitPrice: fresh && typeof v.price === "number" ? v.price : null, stock: typeof v.stock === "number" ? v.stock : null,
                currency: String(md.currency || ""), tiers: cfg?.tiers || [],
            });
        }
    }
    return out;
}

// ─── SĐT (order-phone.ts — tách 29/11/2026, file > 500 dòng) ─────────
export { normalizePhone, phoneCandidates, phoneFromTexts, looksLikeBadPhone, maskPhones } from "./order-phone";

// ─── Gộp ───────────────────────────────────────────────────────────

const clean = (s: unknown, max = 200) => {
    const t = String(s ?? "").replace(/\s+/g, " ").trim();
    return t ? t.slice(0, max) : "";
};

/** Thông tin khách vừa đưa → đơn nháp (khoá AI trả null = giữ cũ; sản phẩm lạ / số lượng sai bị bỏ). */
const MONEY_IN_TEXT = /[¥$€£₫₱₩฿]|\b(jpy|yen|twd|ntd?|sgd|aed|vnd|usd|php|dhs?|dirhams?|pesos?)\b|円|元|đồng|درهم|\d{3,}|\d[.,]\d{3}/i;
/** Lời tóm tắt khách muốn mua gì: gọn, không có giá / số tiền (số ≥ 100). */
export function cleanWanted(v: unknown): string | null {
    const t = clean(v, 160);
    return t && t.length >= 2 && !MONEY_IN_TEXT.test(t) ? t : null;
}
const numbersOf = (s: string) => (s.match(/\d+/g) || []).join(",");
const wordsOf = (s: string) => new Set(s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").split(/[^\p{L}\p{N}]+/u).filter((x) => x.length > 1));
/** Hai lời tóm tắt cùng một ý: cùng các con số (số lượng) và ≥ 50% từ trùng nhau. */
export function sameWanted(a: string, b: string): boolean {
    if (numbersOf(a) !== numbersOf(b)) return false;
    const x = wordsOf(a), y = wordsOf(b);
    const both = [...x].filter((w) => y.has(w)).length;
    return both / Math.max(1, Math.min(x.size, y.size)) >= 0.5;
}

export function mergeOrder(draft: OrderDraft, ex: OrderExtraction, catalog: CatalogItem[], phone: string | null): OrderDraft {
    const out: OrderDraft = { ...draft, address: { ...draft.address }, items: [...draft.items] };
    if (ex.items) {
        const ids = new Set(catalog.map((c) => c.variationId));
        const merged = new Map<string, number>();
        for (const it of ex.items) {
            const id = String(it.variation_id);
            if (ids.has(id) && Number.isInteger(it.quantity) && it.quantity >= 1 && it.quantity <= 99) merged.set(id, it.quantity);
        }
        if (merged.size) out.items = [...merged].map(([variationId, quantity]) => ({ variationId, quantity }));
    }
    // Khách muốn gì (chữ AI tóm tắt): bỏ nếu có giá / số tiền (AI không được nói giá); cùng số lượng + gần cùng chữ với bản cũ → giữ bản
    // cũ (AI hay viết lại câu tóm tắt mỗi lượt — đừng để "khách 'ok'" thành "đơn đã đổi" rồi đọc lại mãi).
    const w = cleanWanted(ex.wanted);
    if (w && !(draft.wanted && sameWanted(draft.wanted, w))) out.wanted = w;
    if (ex.name && clean(ex.name, 80).length >= 2) out.name = clean(ex.name, 80);
    if (phone) out.phone = phone;
    if (ex.address) {
        for (const k of [...ADDRESS_PARTS, "province_en"] as const) {
            const v = clean(ex.address[k]);
            if (v) out.address[k] = v;
        }
    }
    out.issues = (ex.address_issues || []).map((x) => clean(x, 200)).filter(Boolean).slice(0, 5);
    return out;
}

// ─── Soát + tính tiền ──────────────────────────────────────────────

export type OrderLine = { label: string; quantity: number; unitPrice: number; amount: number };
export type OrderPricing = { lines: OrderLine[]; subtotal: number; discount: number; shipping: number; total: number; currency: string };
export type OrderCheck = { missing: string[]; invalid: string[]; pricing: OrderPricing | null; complete: boolean };

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Đơn đủ + đúng chưa. Thiếu: items / name / phone / address.<phần>. Sai: phone_format / post_code_format / unknown_item /
 * out_of_stock:<tên> / price_unknown:<tên> / combo_unknown:<tên> × n (sản phẩm có bảng giá theo số lượng mà số lượng này không có —
 * không tự suy giá) / combo_invalid:<tên> (giá combo cao hơn giá lẻ hoặc thấp bất thường).
 */
export function checkOrder(d: OrderDraft, catalog: CatalogItem[], rule: CountryRule, orders: OrderSettings, optional: AddressPart[] = []): OrderCheck {
    const missing: string[] = [], invalid: string[] = [];
    const lines: OrderLine[] = [];
    let currency = "";
    const byProduct = new Map<number, { c: CatalogItem; qty: number; amount: number }>();
    if (!d.items.length) missing.push("items");
    for (const it of d.items) {
        const c = catalog.find((x) => x.variationId === it.variationId);
        if (!c) { invalid.push("unknown_item"); continue; }
        currency = currency || c.currency;
        const label = itemLabel(c);
        if (orders.check_stock && c.stock !== null && c.stock < it.quantity) invalid.push(`out_of_stock:${label}`);
        if (c.unitPrice === null) { invalid.push(`price_unknown:${label}`); continue; }
        const amount = round2(c.unitPrice * it.quantity);
        lines.push({ label, quantity: it.quantity, unitPrice: c.unitPrice, amount });
        const g = byProduct.get(c.entryId) || { c, qty: 0, amount: 0 };
        byProduct.set(c.entryId, { c, qty: g.qty + it.quantity, amount: round2(g.amount + amount) });
    }
    if (!d.name) missing.push("name");
    if (!d.phone) missing.push("phone");
    else if (!new RegExp(rule.phone_regex).test(d.phone)) invalid.push("phone_format");
    // `optional`: phần bắt buộc mà lượt này không đòi khách (mã bưu chính khi máy tự tra được từ địa chỉ).
    for (const part of rule.required) if (!d.address[part] && !optional.includes(part)) missing.push(`address.${part}`);
    if (d.address.post_code && rule.postal_regex && !new RegExp(rule.postal_regex).test(d.address.post_code)) invalid.push("post_code_format");

    // Giá combo: CHỈ theo bảng giá theo số lượng người dùng khai cho sản phẩm (đúng số lượng đó). Không có dòng cho số lượng này:
    // 1 cái → giá lẻ; nhiều hơn → Sale lo (không tự suy "3 = combo 2 + 1").
    let discount = 0;
    for (const g of byProduct.values()) {
        if (!g.c.tiers.length) continue;
        // Bảng giá khai theo SẢN PHẨM: biến thể khác giá nhau (S 1000, L 1500) thì bảng không biết tính cho biến thể nào → Sale.
        if (new Set(catalog.filter((x) => x.entryId === g.c.entryId).map((x) => x.unitPrice)).size > 1) { invalid.push(`combo_invalid:${g.c.displayName} (variants priced differently)`); continue; }
        const tier = g.c.tiers.find((t) => t.qty === g.qty);
        if (!tier) { if (g.qty > 1) invalid.push(`combo_unknown:${g.c.displayName} × ${g.qty}`); continue; }
        if (tier.total > g.amount || tier.total < orders.min_combo_ratio * g.amount) { invalid.push(`combo_invalid:${g.c.displayName} × ${g.qty}`); continue; }
        discount = round2(discount + g.amount - tier.total);
    }
    let pricing: OrderPricing | null = null;
    if (lines.length && lines.length === d.items.length && !invalid.some((x) => x.startsWith("combo_"))) {
        const subtotal = round2(lines.reduce((a, l) => a + l.amount, 0));
        const count = lines.reduce((a, l) => a + l.quantity, 0);
        const shipping = orders.free_ship_qty > 0 && count >= orders.free_ship_qty ? 0 : Math.max(0, orders.shipping_fee);
        pricing = { lines, subtotal, discount, shipping, total: round2(subtotal - discount + shipping), currency };
        // Tiền lẻ hơn đơn vị nhỏ nhất của nước đó (1599.5 yên) → POS làm tròn từng khoản, tổng lệch số khách thấy → Sale lo.
        const unit = 10 ** (rule.money_decimals ?? 2);
        const whole = (n: number) => Math.abs(n * unit - Math.round(n * unit)) < 1e-6;
        if (![...lines.map((l) => l.unitPrice), discount, shipping, pricing.total].every(whole)) { invalid.push("amount_precision"); pricing = null; }
    }
    return { missing, invalid, pricing, complete: !missing.length && !invalid.length && !!pricing };
}

/** Dấu của nội dung đơn (món, giá, giảm, ship, tổng, tên, SĐT, địa chỉ) — đổi bất kỳ thứ gì sau khi đọc lại thì phải đọc lại. */
/** Món xếp theo mã biến thể — AI trả cùng danh sách món khác thứ tự không tính là "đơn đã đổi". */
export const sortedItems = (items: OrderItem[]) => [...items].sort((a, b) => a.variationId.localeCompare(b.variationId));

export function orderHash(d: OrderDraft, chk: OrderCheck, extra = ""): string {
    const s = JSON.stringify([extra, sortedItems(d.items), chk.pricing?.lines.map((l) => [l.label, l.quantity, l.unitPrice]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))), chk.pricing?.discount, chk.pricing?.shipping,
        chk.pricing?.total, chk.pricing?.currency, d.name, d.phone, ADDRESS_PARTS.map((k) => d.address[k] || "")]);
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return (h >>> 0).toString(16);
}

/** Địa chỉ một dòng theo thói quen nước đó (Nhật: 〒 → tỉnh → … ; còn lại: số nhà → … → tỉnh → mã bưu chính). */
export function fullAddress(a: OrderAddress, market: string | null): string {
    if (market === "JP") return [a.post_code ? `〒${a.post_code}` : "", a.province, a.city, a.district, a.ward, a.street, a.building].filter(Boolean).join(" ");
    if (market === "TW") return [a.post_code, a.province, a.city, a.district, a.ward, a.street, a.building].filter(Boolean).join(" ");
    return [a.building, a.street, a.ward, a.district, a.city, a.province, a.post_code].filter(Boolean).join(", ");
}

/** Số tiền hiển thị: 15999 → "15,999"; 39.9 → "39.90". */
export const money = (n: number) => (Number.isInteger(n) ? n.toLocaleString("en-US") : n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

/** Tiền kèm đơn vị, viết theo thói quen nước đó: VND → "30.000đ"; nước khác → "15,999 JPY". */
export const price = (n: number, currency: string) => (currency === "VND" ? `${Math.round(n).toLocaleString("vi-VN")}đ` : `${money(n)} ${currency}`);

/** Nhãn của khối đơn đọc lại — AI dịch sang ngôn ngữ khách (chỉ chữ, không số); thiếu thì dùng bản tiếng Anh này. */
export const SUMMARY_LABELS = { items: "Order", total: "Total to pay on delivery (COD)", discount: "Combo discount", shipping: "Shipping", free: "free", name: "Recipient", phone: "Phone", address: "Address" };
export type SummaryLabels = typeof SUMMARY_LABELS;

/**
 * Khối đơn ĐỌC LẠI cho khách — CODE dựng từ đơn nháp + bảng tính tiền (đúng thứ sẽ gửi POS): món × số lượng, [giảm combo], ship, tổng
 * COD, tên, SĐT, địa chỉ. AI chỉ viết câu mở / câu kết bao quanh, không được chạm con số.
 */
export function orderSummary(d: OrderDraft, chk: OrderCheck, labels: SummaryLabels = SUMMARY_LABELS): string {
    const p = chk.pricing!;
    return [
        ...p.lines.map((l) => `• ${l.label} × ${l.quantity}${p.lines.length > 1 || !p.discount ? ` — ${price(l.amount, p.currency)}` : ""}`),
        // Nhiều món mà có giảm combo: ghi rõ dòng giảm để từng dòng cộng lại ra đúng tổng.
        ...(p.lines.length > 1 && p.discount ? [`${labels.discount}: −${price(p.discount, p.currency)}`] : []),
        `${labels.shipping}: ${p.shipping ? `${price(p.shipping, p.currency)}` : labels.free}`,
        `${labels.total}: ${price(p.total, p.currency)}`,
        `${labels.name}: ${d.name}`,
        `${labels.phone}: ${d.phone}`,
        `${labels.address}: ${fullAddress(d.address, d.market)}`,
    ].join("\n");
}

/**
 * Khối đọc lại khi CHƯA lên đơn POS được (page chưa cấu hình xong sản phẩm / giá — Sale lên đơn tay): món khách muốn (tên gọi với
 * khách × số lượng nếu khớp được sản phẩm, không thì lời tóm tắt `wanted`), tên, SĐT, địa chỉ. KHÔNG có giá / tổng tiền.
 */
export function manualSummary(d: OrderDraft, catalog: CatalogItem[], labels: SummaryLabels = SUMMARY_LABELS): string {
    return [
        ...manualItems(d, catalog).map((x) => `• ${x}`),
        `${labels.name}: ${d.name}`,
        `${labels.phone}: ${d.phone}`,
        `${labels.address}: ${fullAddress(d.address, d.market)}`,
    ].join("\n");
}
/** Món khách muốn, dạng chữ: sản phẩm khớp được → "tên gọi × số lượng"; không → lời tóm tắt của khách. */
export function manualItems(d: OrderDraft, catalog: CatalogItem[]): string[] {
    const named = d.items.map((it) => { const c = catalog.find((x) => x.variationId === it.variationId); return c ? `${itemLabel(c)} × ${it.quantity}` : ""; }).filter(Boolean);
    return named.length ? named : d.wanted ? [d.wanted] : [];
}

/** Chỗ giữ SĐT trong câu AI viết — code điền SĐT thật trước khi gửi (SĐT không đi qua AI). */
export const PHONE_SLOT = "{PHONE}";

/** Dữ kiện đơn (cho AI viết câu hỏi / câu báo đã lên đơn + làm CĂN CỨ soát con số trong câu). SĐT chỉ là chỗ giữ. */
export function orderFacts(d: OrderDraft, chk: OrderCheck, catalog: CatalogItem[]): string {
    const lines: string[] = [];
    for (const it of d.items) {
        const c = catalog.find((x) => x.variationId === it.variationId);
        if (c) lines.push(`- ${itemLabel(c)} × ${it.quantity}${c.unitPrice !== null ? ` — ${c.unitPrice} ${c.currency} each` : ""}`);
    }
    const p = chk.pricing;
    return [
        "ORDER ITEMS:", lines.join("\n") || (d.wanted ? `- ${d.wanted}` : "(none yet)"),
        p ? `SUBTOTAL: ${p.subtotal} ${p.currency}${p.discount ? `\nCOMBO PRICE: ${round2(p.subtotal - p.discount)} ${p.currency} (discount ${p.discount})` : ""}\nSHIPPING: ${p.shipping ? `${p.shipping} ${p.currency}` : "free"}\nTOTAL TO PAY ON DELIVERY (COD): ${p.total} ${p.currency}` : "TOTAL: (not available yet)",
        `NAME: ${d.name || "(missing)"}`,
        `PHONE: ${d.phone ? PHONE_SLOT : "(missing)"}`,
        `ADDRESS: ${fullAddress(d.address, d.market) || "(missing)"}`,
        `ADDRESS PARTS: ${JSON.stringify(Object.fromEntries(Object.entries(d.address).filter(([k]) => k !== "province_en")))}`,
        `MISSING: ${chk.missing.join(", ") || "none"}`,
        `INVALID: ${chk.invalid.join(", ") || "none"}`,
        `ADDRESS DOUBTS: ${d.issues.join(" | ") || "none"}`,
    ].join("\n");
}

/** Đơn gửi POS (tiền theo đơn vị HIỂN THỊ — cổng POS đổi sang đơn vị lưu của shop). */
export type PosOrderInput = {
    status: number; bill_full_name: string; bill_phone_number: string; page_id: string; conversation_id: string; note: string;
    /** Quảng cáo / bài viết của hội thoại (Pancake `ad_ids`, `post_id`) — để đơn được gán marketer như đơn Sale tạo. */
    ad_id?: string | null; post_id?: string | null;
    items: { variation_id: string; product_id: string; quantity: number; name: string; unit_price: number }[];
    total_discount: number; shipping_fee: number; is_free_shipping: boolean;
    /** Tổng khách trả khi nhận (đúng số trong bản đọc lại khách đã xác nhận) — gửi POS làm tiền thu hộ, POS trả khác thì báo Sale. */
    expected_total: number; currency: string;
    shipping_address: { full_name: string; phone_number: string; address: string; full_address: string; post_code: string | null; country_code: string;
        province_id?: string; district_id?: string; commune_id?: string };
};

export function buildPosOrder(d: OrderDraft, chk: OrderCheck, catalog: CatalogItem[], rule: CountryRule, orders: OrderSettings): PosOrderInput | null {
    if (!chk.complete || !chk.pricing || !d.name || !d.phone) return null;
    const items = d.items.map((it) => {
        const c = catalog.find((x) => x.variationId === it.variationId)!;
        return { variation_id: c.variationId, product_id: c.productId, quantity: it.quantity,
            name: `${c.productName}${c.variantName ? ` (${c.variantName})` : ""}`, unit_price: c.unitPrice ?? 0 };
    });
    const full = fullAddress(d.address, d.market);
    // `address` = TOÀN BỘ địa chỉ khách đã xác nhận, trừ mã bưu chính và các phần đã gửi bằng MÃ (tỉnh / huyện / xã — POS tự ghép tên
    // từ mã). Trước đây chỉ gửi số nhà + toà nhà: nếu POS dựng địa chỉ in nhãn từ trường này thì mất thành phố (Nhật), quận (Đài).
    const byId = new Set<AddressPart>(["post_code", ...(d.geo?.province_id ? ["province" as const] : []), ...(d.geo?.district_id ? ["district" as const] : []),
        ...(d.geo?.commune_id ? ["ward" as const] : [])]);
    const street = fullAddress(Object.fromEntries(ADDRESS_PARTS.filter((k) => !byId.has(k) && d.address[k]).map((k) => [k, d.address[k]])), d.market);
    return {
        status: orders.status, bill_full_name: d.name, bill_phone_number: d.phone, page_id: d.pageId, conversation_id: d.conversationId,
        note: orders.note, items, total_discount: chk.pricing.discount, shipping_fee: chk.pricing.shipping,
        is_free_shipping: chk.pricing.shipping === 0, expected_total: chk.pricing.total, currency: chk.pricing.currency,
        shipping_address: {
            full_name: d.name, phone_number: d.phone, address: street || full, full_address: full, post_code: d.address.post_code || null,
            country_code: rule.country_code,
            ...(d.geo?.province_id ? { province_id: d.geo.province_id, ...(d.geo.district_id ? { district_id: d.geo.district_id } : {}), ...(d.geo.commune_id ? { commune_id: d.geo.commune_id } : {}) } : {}),
        },
    };
}

/**
 * Số POS trả về (đơn vị lưu của shop) so với đơn khách đã xác nhận: tiền thu hộ / tiền cần thu phải bằng tổng đã đọc lại, tổng tiền
 * hàng phải bằng giá × số lượng đã gửi. Lệch (POS tự tính lại giá, khuyến mãi của shop…) hoặc POS không trả số nào → báo Sale xem.
 */
export function moneyWarnings(d: Record<string, unknown>, o: PosOrderInput, div: number): string[] {
    const num = (v: unknown) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v) / div);
    const differs = (a: number, b: number) => Math.abs(a - b) > 0.01;
    const out: string[] = [];
    const collect = [num(d.cod), num(d.money_to_collect)].filter((n): n is number => n !== null);
    const wrong = collect.find((n) => differs(n, o.expected_total));
    if (wrong !== undefined) out.push(`POS ghi thu hộ ${wrong} ${o.currency}, khách đã xác nhận ${o.expected_total} ${o.currency}`);
    const goods = o.items.reduce((s, it) => s + it.unit_price * it.quantity, 0);
    const posGoods = num(d.total_price);
    if (posGoods !== null && differs(posGoods, goods)) out.push(`POS tính tiền hàng ${posGoods} ${o.currency}, AI tính ${goods} ${o.currency}`);
    if (!collect.length && posGoods === null) out.push("POS không trả số tiền của đơn — kiểm tra tổng tiền");
    return out;
}

/** Regex của luật nước (đã soát lúc đọc luật — settings.ts), không phân biệt hoa thường; rỗng / hỏng → null. */
export function ruleRegex(src: string | undefined | null): RegExp | null {
    if (!src) return null;
    try { return new RegExp(src, "iu"); } catch { return null; }
}
