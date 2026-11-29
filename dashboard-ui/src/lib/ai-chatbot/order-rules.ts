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
export const DEFAULT_ORDERS: OrderSettings = { enabled: false, status: 0, max_turns: 12, shipping_fee: 0, tag: "AI lên đơn", note: "AI Chatbot lên đơn từ chat",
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
    /** Số chữ số lẻ của tiền nước đó (Nhật / Đài / Việt Nam: 0; Singapore / UAE: 2) — tiền lẻ hơn mức này không gửi POS được. */
    money_decimals?: number;
    /** Cách chia địa chỉ nước đó thành từng phần (cho AI đọc đơn) + tên từng phần khi hỏi khách ("prefecture", "emirate"…). */
    address_help?: string;
    labels?: Record<string, string>;
};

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
    return { id: null, pageId, conversationId, market, status: "collecting", items: [], name: null, phone: null, address: {},
        issues: [], issueRounds: 0, language: null, geo: null, confirm: null, postalSource: null, asked: [], turns: 0, posOrderId: null, error: null, updatedAt: null };
}

/** Kết quả AI đọc lượt khách (order-flow.ts → parseExtraction). null = khách không nói tới mục đó (giữ giá trị cũ). */
export type OrderExtraction = {
    items: { variation_id: string; quantity: number }[] | null;
    name: string | null;
    address: OrderAddress | null;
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

// ─── SĐT ───────────────────────────────────────────────────────────

/**
 * Chuỗi số → SĐT dạng trong nước (+81 90… → 090…; SG bỏ 65). Không khớp luật → null. Thiếu số 0 đầu ("9012345678") chỉ tự thêm
 * khi ra đúng dạng DI ĐỘNG (`mobile_regex`, không khai thì `phone_regex`) — kẻo dãy số bất kỳ thành "số bàn" hợp lệ.
 */
export function normalizePhone(raw: string, rule: CountryRule): string | null {
    let d = String(raw || "").replace(/\D/g, "");
    if (!d) return null;
    const valid = (x: string) => new RegExp(rule.phone_regex).test(x);
    if (d.startsWith("00")) d = d.slice(2);
    if (d.startsWith(rule.country_code) && d.length > rule.country_code.length + 6) {
        const local = d.slice(rule.country_code.length);
        const withZero = rule.trunk_zero && !local.startsWith("0") ? `0${local}` : local;
        if (valid(withZero)) return withZero;
    }
    if (valid(d)) return d;
    if (rule.trunk_zero && !d.startsWith("0") && new RegExp(rule.mobile_regex || rule.phone_regex).test(`0${d}`)) return `0${d}`;
    return null;
}

/**
 * Cụm số trong MỘT DÒNG chữ: từng "từ" số (090-1234-5678) và các từ số liền nhau ghép lại (+81 90 1234 5678, 0912 345 678) — không
 * ghép qua xuống dòng, không ghép qua mã bưu chính (từ khớp `postal_regex` có ≥ 5 chữ số: 〒637-1556, 238801 — cụm 3 số "345" của
 * SĐT Đài không tính là mã bưu chính). Trả cả vị trí để che đúng chỗ.
 */
export function phoneCandidates(text: string, rule: CountryRule, includePostal = false): { text: string; start: number; end: number }[] {
    const postal = rule.postal_regex ? new RegExp(rule.postal_regex) : null;
    const out: { text: string; start: number; end: number }[] = [];
    let offset = 0;
    for (const line of String(text || "").split("\n")) {
        for (const run of line.matchAll(/[+\d][\d \t.()+-]*\d/g)) {
            const tokens = [...run[0].matchAll(/\S+/g)].map((m) => ({ t: m[0], at: offset + (run.index || 0) + (m.index || 0) }));
            const isPostal = tokens.map(({ t }) => { const s = t.replace(/[().]/g, ""); return !!postal && postal.test(s) && s.replace(/\D/g, "").length >= 5; });
            for (let i = 0; i < tokens.length; i++) {
                for (let j = i; j < Math.min(tokens.length, i + 5); j++) {
                    if (!includePostal && j > i && isPostal.slice(i, j + 1).some(Boolean)) break;
                    if (!includePostal && j === i && isPostal[i]) continue;
                    const start = tokens[i].at, end = tokens[j].at + tokens[j].t.length;
                    out.push({ text: tokens.slice(i, j + 1).map((x) => x.t).join(" "), start, end });
                }
            }
        }
        offset += line.length + 1;
    }
    return out;
}

/** SĐT hợp lệ CUỐI CÙNG khách gõ trong các tin (tin mới trước). Chữ thô — không qua AI. */
export function phoneFromTexts(texts: string[], rule: CountryRule): string | null {
    for (const t of texts) {
        for (const c of phoneCandidates(t, rule).reverse()) {
            const p = normalizePhone(c.text, rule);
            if (p) return p;
        }
    }
    return null;
}

/** Không có SĐT hợp lệ nhưng có cụm số trông như SĐT (8–15 số, không phải mã bưu chính) → để AI hỏi lại. */
export function looksLikeBadPhone(texts: string[], rule: CountryRule): boolean {
    if (phoneFromTexts(texts, rule)) return false;
    return texts.some((t) => phoneCandidates(t, rule).some((c) => { const n = c.text.replace(/\D/g, "").length; return n >= 8 && n <= 15; }));
}

/**
 * Che mọi cụm là SĐT hợp lệ của nước đó bằng "[sđt]" (cụm dài trước), giữ nguyên số nhà / mã bưu chính. Kèm che email.
 * `loose`: che thêm dãy TRÔNG NHƯ SĐT mà không hợp lệ ở nước này (gõ thiếu số, SĐT nước khác "+84 912 345 678") — một từ liền có
 * ≥ 9 chữ số, hoặc cụm bắt đầu bằng "+" có 9–15 chữ số. Số nhà kiểu "2-15-10 1203" (nhiều từ ngắn) không bị che.
 */
export function maskPhones(text: string, rule: CountryRule, loose = false): string {
    const src = String(text || "");
    const all = phoneCandidates(src, rule);
    const digits = (t: string) => t.replace(/\D/g, "").length;
    const byLen = (a: { start: number; end: number }, b: { start: number; end: number }) => (b.end - b.start) - (a.end - a.start);
    const hits = all.filter((c) => normalizePhone(c.text, rule)).sort(byLen);
    if (loose) {
        hits.push(...all.filter((c) => (!/\s/.test(c.text) && digits(c.text) >= 9) || (c.text.startsWith("+") && digits(c.text) >= 9 && digits(c.text) <= 15)).sort(byLen));
        // SĐT di động bị ngắt giữa chừng ("090-1234" rồi "5678"): nửa đầu trông như mã bưu chính nên bước lấy SĐT bỏ qua — che thì cứ che.
        const mobile = new RegExp(rule.mobile_regex || rule.phone_regex);
        hits.push(...phoneCandidates(src, rule, true).filter((c) => { const n = /\s/.test(c.text) ? normalizePhone(c.text, rule) : null; return !!n && mobile.test(n); }).sort(byLen));
    }
    const taken: { start: number; end: number }[] = [];
    for (const h of hits) if (!taken.some((t) => h.start < t.end && t.start < h.end)) taken.push(h);
    let out = src;
    for (const t of taken.sort((a, b) => b.start - a.start)) out = `${out.slice(0, t.start)}[sđt]${out.slice(t.end)}`;
    return out.replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[email]");
}

// ─── Gộp ───────────────────────────────────────────────────────────

const clean = (s: unknown, max = 200) => {
    const t = String(s ?? "").replace(/\s+/g, " ").trim();
    return t ? t.slice(0, max) : "";
};

/** Thông tin khách vừa đưa → đơn nháp (khoá AI trả null = giữ cũ; sản phẩm lạ / số lượng sai bị bỏ). */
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
        const shipping = Math.max(0, orders.shipping_fee);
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

export function orderHash(d: OrderDraft, chk: OrderCheck): string {
    const s = JSON.stringify([sortedItems(d.items), chk.pricing?.lines.map((l) => [l.label, l.quantity, l.unitPrice]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))), chk.pricing?.discount, chk.pricing?.shipping,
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

/** Nhãn của khối đơn đọc lại — AI dịch sang ngôn ngữ khách (chỉ chữ, không số); thiếu thì dùng bản tiếng Anh này. */
export const SUMMARY_LABELS = { total: "Total to pay on delivery (COD)", discount: "Combo discount", shipping: "Shipping", free: "free", name: "Recipient", phone: "Phone", address: "Address" };
export type SummaryLabels = typeof SUMMARY_LABELS;

/**
 * Khối đơn ĐỌC LẠI cho khách — CODE dựng từ đơn nháp + bảng tính tiền (đúng thứ sẽ gửi POS): món × số lượng, [giảm combo], ship, tổng
 * COD, tên, SĐT, địa chỉ. AI chỉ viết câu mở / câu kết bao quanh, không được chạm con số.
 */
export function orderSummary(d: OrderDraft, chk: OrderCheck, labels: SummaryLabels = SUMMARY_LABELS): string {
    const p = chk.pricing!;
    return [
        ...p.lines.map((l) => `• ${l.label} × ${l.quantity}${p.lines.length > 1 || !p.discount ? ` — ${money(l.amount)} ${p.currency}` : ""}`),
        // Nhiều món mà có giảm combo: ghi rõ dòng giảm để từng dòng cộng lại ra đúng tổng.
        ...(p.lines.length > 1 && p.discount ? [`${labels.discount}: −${money(p.discount)} ${p.currency}`] : []),
        `${labels.shipping}: ${p.shipping ? `${money(p.shipping)} ${p.currency}` : labels.free}`,
        `${labels.total}: ${money(p.total)} ${p.currency}`,
        `${labels.name}: ${d.name}`,
        `${labels.phone}: ${d.phone}`,
        `${labels.address}: ${fullAddress(d.address, d.market)}`,
    ].join("\n");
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
        "ORDER ITEMS:", lines.join("\n") || "(none yet)",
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
