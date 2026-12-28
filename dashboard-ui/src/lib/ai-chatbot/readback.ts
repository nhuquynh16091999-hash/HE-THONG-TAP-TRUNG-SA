// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — ĐỌC LẠI ĐƠN cho khách xác nhận (28/12/2026 — Tuân: "sau khi có đầy đủ thông tin đơn hàng, tôi cần gửi 1 tin xác nhận thông tin
// gồm tên, sđt, địa chỉ, bao nhiêu set và giá tiền, khách ok thì nhắn cảm ơn"). THUẦN, có test.
//
// Chỉ ở page chat theo SẢN PHẨM (hồ sơ món đã duyệt). Hai bước:
//   1. Khách gửi đủ thông tin đặt hàng → AI ghi "order_readback" (tên, địa chỉ, từng món: mấy set + giá CHÉP từ hồ sơ); CODE soát rồi dựng
//      MỘT tin đọc lại (nhãn theo ngôn ngữ khách ở talpha_rules.json → ai_chatbot.order_readback.labels). SĐT KHÔNG qua AI (AI chỉ thấy
//      "[sđt]") — code lấy từ chữ khách. Tổng tiền nhiều món do code cộng, AI không tự tính.
//   2. Lượt khách ngay sau tin đọc lại: đồng ý → AI cảm ơn ("order_confirmed"); sửa → đọc lại bản mới; hỏi chuyện khác → trả lời, vẫn chờ.
//      AI hỏng mà khách chỉ "ok" / "yes" / 👍 → câu cảm ơn soạn sẵn (`thanks_messages`).
// Giá soát chặt: số tiền phải có trong hồ sơ, và hồ sơ có ghi giá cho đúng số set đó ("2 sets – AED 249") thì phải đúng cặp đó.
// Tên / địa chỉ soát nhẹ (không SĐT / email / link, số nhà phải là số đã có trong hội thoại) — khách đọc lại và sửa được, đó là mục đích bước này.
// ═══════════════════════════════════════════════════════════════════
import type { ChatMessage, RawReadback, ReadbackItem } from "./types";
import { extractEmails, extractNumbers, extractPhones, extractUrls, groundingText, keywordHit } from "./text";

export type ReadbackLabels = { title: string; name: string; phone: string; address: string; sets: string; total: string; question: string };

export type ReadbackSettings = {
    enabled: boolean;
    /** Nhãn của tin đọc lại theo ngôn ngữ khách (mã 2 chữ); thiếu ngôn ngữ thì dùng "en". */
    labels: Record<string, ReadbackLabels>;
    /** Khách CHỈ trả lời một cụm này (hoặc thả 👍) sau tin đọc lại = đồng ý — dùng khi AI hỏng để vẫn gửi câu cảm ơn soạn sẵn. */
    yes_phrases: string[];
    /** Câu cảm ơn soạn sẵn theo ngôn ngữ (dự phòng khi AI không viết được). */
    thanks_messages: Record<string, string>;
};

export const DEFAULT_READBACK_LABELS: ReadbackLabels = {
    title: "📋 Please check your order details:", name: "👤 Name", phone: "📱 Phone", address: "🏡 Address", sets: "🛍️ Sets",
    total: "💰 Total (pay on delivery)", question: "Is everything correct? 💛",
};

const LABEL_KEYS = Object.keys(DEFAULT_READBACK_LABELS) as (keyof ReadbackLabels)[];
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

export function parseReadbackSettings(v: unknown): ReadbackSettings {
    const r = isObj(v) ? v : {};
    const labels: Record<string, ReadbackLabels> = {};
    if (isObj(r.labels)) {
        for (const [lang, x] of Object.entries(r.labels)) {
            if (!/^[a-z]{2}$/.test(lang) || !isObj(x)) continue;
            const base = labels.en || DEFAULT_READBACK_LABELS;
            labels[lang] = Object.fromEntries(LABEL_KEYS.map((k) => [k, typeof x[k] === "string" && String(x[k]).trim()
                ? String(x[k]).trim().slice(0, 120) : base[k]])) as ReadbackLabels;
        }
    }
    if (!labels.en) labels.en = DEFAULT_READBACK_LABELS;
    const thanks = isObj(r.thanks_messages) ? Object.fromEntries(Object.entries(r.thanks_messages)
        .filter(([k, x]) => /^[a-z]{2}$/.test(k) && typeof x === "string" && x.trim()).map(([k, x]) => [k, String(x).trim().slice(0, 500)])) : {};
    return {
        enabled: r.enabled !== false,
        labels,
        yes_phrases: Array.isArray(r.yes_phrases) ? [...new Set(r.yes_phrases.map((x) => String(x ?? "").trim()).filter(Boolean))].slice(0, 200) : [],
        thanks_messages: thanks,
    };
}

/** Nhãn theo ngôn ngữ khách: đúng mã → "en" (Taglish đọc tiếng Anh) → bộ mặc định. */
export function readbackLabels(R: ReadbackSettings, language: string | null | undefined): ReadbackLabels {
    const l = String(language || "").slice(0, 2).toLowerCase();
    return R.labels[l] || R.labels.en || DEFAULT_READBACK_LABELS;
}

/** Câu cảm ơn soạn sẵn theo ngôn ngữ (thiếu thì "en"); không khai gì → "". */
export function readbackThanks(R: ReadbackSettings, language: string | null | undefined): string {
    const l = String(language || "").slice(0, 2).toLowerCase();
    return R.thanks_messages[l] || R.thanks_messages.en || "";
}

// ─── Ô "order_readback" của AI ───────────────────────────────────────

export type { RawReadback, ReadbackItem };

/** Đọc DỄ DÃI (như later_order): sai kiểu thì bỏ ô đó; không có món nào dùng được → undefined. */
export function parseRawReadback(raw: unknown): RawReadback | undefined {
    if (!isObj(raw)) return undefined;
    const s = (v: unknown, max: number) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "").replace(/\s+/g, " ").trim().slice(0, max);
    const items = (Array.isArray(raw.items) ? raw.items : []).filter(isObj).slice(0, 5).map((it) => ({
        what: s(it.what, 120).replace(/^(n\/?a|none|null|-)$/i, ""),
        sets: Number(typeof it.sets === "string" ? it.sets.replace(/[^\d]/g, "") : it.sets),
        price: s(it.price, 40),
    }));
    if (!items.length) return undefined;
    return { name: s(raw.name, 120), address: s(raw.address, 400), items };
}

// ─── Soát + dựng tin ─────────────────────────────────────────────────

export type Readback = { name: string; phone: string; address: string; items: ReadbackItem[]; total: string };

/** Số tiền trong chữ giá ("AED 249", "NT$2,199", "SGD 69.90") → số; không đúng MỘT số → null. */
export function priceAmount(price: string): number | null {
    const nums = String(price || "").match(/\d[\d.,]*/g) || [];
    if (nums.length !== 1) return null;
    let n = nums[0].replace(/[.,]$/, "");
    if (/^\d{1,3}([.,]\d{3})+$/.test(n)) n = n.replace(/[.,]/g, "");             // 2,199 · 1.299 (ngăn nghìn)
    else if (/^\d+[.,]\d{1,2}$/.test(n)) n = n.replace(",", ".");                  // 69.90 · 69,9 (số lẻ)
    else if (/[.,]/.test(n)) return null;
    const v = Number(n);
    return Number.isFinite(v) && v > 0 ? v : null;
}

/** Cặp (số set → giá, chỉ chữ số) trong hồ sơ: "1 set – AED 149", "2 Sets = NT$2,199", "1 bộ 799 NT$". */
export function listedSetPrices(text: string): { qty: number; price: string }[] {
    return [...String(text || "").matchAll(/\b(\d{1,2})\s*(?:sets?|bộ|組|套|セット)(?![\p{L}])(?:\s*(?:=|:|-|–|—|is|are|for|at|only|just|costs?|giá))*\s*(?:AED|NT\$|NTD|TWD|SAR|SGD|S\$|\$|¥|円|元)?\s*(\d[\d.,]*\d)/giu)]
        .map((m) => ({ qty: Number(m[1]), price: m[2].replace(/\D/g, "") }));
}

/** Viết số tiền theo kiểu của chữ giá mẫu: mẫu có ngăn nghìn "," thì giữ, có số lẻ thì 2 chữ số lẻ. */
function formatLike(sample: string, n: number): string {
    const raw = (String(sample).match(/\d[\d.,]*\d|\d/) || [""])[0];
    const decimals = /[.,]\d{1,2}$/.test(raw) && !/^\d{1,3}([.,]\d{3})+$/.test(raw) ? 2 : 0;
    const fixed = n.toFixed(decimals);
    const grouped = /^\d{1,3}(,\d{3})+/.test(raw) ? Number(fixed).toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
        : /^\d{1,3}(\.\d{3})+$/.test(raw) ? Number(fixed).toLocaleString("de-DE") : fixed;
    return String(sample).replace(/\d[\d.,]*\d|\d/, grouped);
}

/**
 * Soát ô "order_readback" của AI. `knowledge` = hồ sơ món đã đưa AI; `conversation` = chữ cả hội thoại (khách + shop, kết quả tra bản đồ) —
 * nguồn cho số nhà / mã cửa hàng trong địa chỉ; `phone` = SĐT code lấy từ chữ khách.
 */
export function checkReadback(rb: RawReadback, o: { knowledge: string; conversation: string; phone: string | null }):
    { ok: true; value: Readback } | { ok: false; problems: string[] } {
    const problems: string[] = [];
    if (!o.phone) problems.push("no_phone");
    const leaks = (t: string) => extractPhones(t).length > 0 || extractEmails(t).length > 0 || extractUrls(t).length > 0;
    if (!rb.name || rb.name.length > 80 || leaks(rb.name)) problems.push("name");
    if (!rb.address || rb.address.length < 4 || leaks(rb.address)) problems.push("address");
    const convNums = new Set(extractNumbers(o.conversation));
    const strayAddr = extractNumbers(rb.address).filter((n) => !convNums.has(n));
    if (rb.address && strayAddr.length) problems.push(`address_number:${strayAddr.slice(0, 3).join(",")}`);

    const source = groundingText(o.knowledge);
    const okNums = new Set(extractNumbers(source));
    const listed = listedSetPrices(source);
    const items: ReadbackItem[] = [];
    let currency: string | null = null;
    let sum = 0;
    for (const it of rb.items) {
        if (!Number.isInteger(it.sets) || it.sets < 1 || it.sets > 20) { problems.push("sets"); continue; }
        const amount = priceAmount(it.price);
        const digits = (String(it.price).match(/\d[\d.,]*\d|\d/) || [""])[0].replace(/\D/g, "");
        if (amount === null || !okNums.has(digits.replace(/^0+(?=\d)/, ""))) { problems.push(`price:${it.price || "—"}`); continue; }
        // Hồ sơ có ghi giá cho đúng số set này → phải đúng một trong các giá đó (page bán hai món: mỗi món một giá cho cùng số set).
        const forQty = listed.filter((x) => x.qty === it.sets);
        if (forQty.length && !forQty.some((x) => x.price === digits)) { problems.push(`price_mismatch:${it.sets}=${digits}`); continue; }
        // Hồ sơ có bảng giá theo số set mà KHÔNG có dòng cho số set này (vd 4 set) → AI đã tự tính giá.
        if (!forQty.length && listed.length) { problems.push(`price_unlisted:${it.sets}`); continue; }
        if (it.what && (leaks(it.what) || extractNumbers(it.what).some((n) => !okNums.has(n) && !convNums.has(n)))) { problems.push("what"); continue; }
        const cur = String(it.price).replace(/\d[\d.,]*\d|\d/, "#").replace(/\s+/g, " ").trim();
        if (currency !== null && cur !== currency) { problems.push("currency"); continue; }
        currency = cur;
        sum += amount;
        items.push(it);
    }
    if (!items.length && !problems.some((p) => p.startsWith("price") || p === "sets" || p === "what" || p === "currency")) problems.push("items");
    if (problems.length) return { ok: false, problems };
    const total = items.length === 1 ? items[0].price : formatLike(items[0].price, Math.round(sum * 100) / 100);
    return { ok: true, value: { name: rb.name, phone: o.phone!, address: rb.address, items, total } };
}

/** Bỏ emoji đầu nhãn (page tắt emoji). */
const stripIcon = (s: string) => s.replace(/^[\p{Extended_Pictographic}\u{FE0F}\u{200D}\s]+/u, "").trim();

/** Tin đọc lại: tiêu đề · tên · SĐT · địa chỉ · số set (mỗi món một dòng) · tổng tiền · câu hỏi. */
export function readbackMessage(v: Readback, L: ReadbackLabels, emoji = true): string {
    const lab = (s: string) => (emoji ? s : stripIcon(s));
    const multi = v.items.length > 1;
    return [
        lab(L.title),
        `${lab(L.name)}: ${v.name}`,
        `${lab(L.phone)}: ${v.phone}`,
        `${lab(L.address)}: ${v.address}`,
        ...v.items.map((it) => `${lab(L.sets)}: ${it.sets}${it.what ? ` (${it.what})` : ""}${multi ? ` — ${it.price}` : ""}`),
        `${lab(L.total)}: ${v.total}`,
        "",
        lab(L.question),
    ].join("\n");
}

/** Tiêu đề tin đọc lại của MỌI ngôn ngữ khai — để nhận ra tin đọc lại trong hội thoại (bỏ icon, so chữ). */
export function readbackTitles(R: ReadbackSettings): string[] {
    return [...new Set([DEFAULT_READBACK_LABELS, ...Object.values(R.labels)].map((l) => stripIcon(l.title).replace(/[:：]\s*$/, "")).filter((t) => t.length >= 6))];
}

/**
 * Tin đọc lại của AI mà khách CHƯA đáp: tin đọc lại gần nhất (tin của chính AI có tiêu đề đọc lại) trong `prior`, sau nó không có tin của
 * Sale / bot khác (Sale đã vào thì Sale lo). Tin AI sau đó (tin nhắc của Chăm khách, câu AI trả lời khách hỏi thêm) không làm mất.
 * Router còn đòi trạng thái hội thoại = "order_readback" (khách chưa xác nhận).
 */
export function pendingReadback(prior: ChatMessage[], titles: string[]): ChatMessage | null {
    for (let i = prior.length - 1; i >= 0; i--) {
        const m = prior[i];
        if (m.kind === "customer" || m.kind === "system") continue;
        if (m.kind !== "ai_self") return null;
        if (m.text && titles.some((t) => m.text.includes(t))) return m;
    }
    return null;
}

/** Khách chỉ đồng ý ("ok", "yes po", "correct", 👍) — cho câu cảm ơn soạn sẵn khi AI hỏng. */
export function isPlainYes(text: string, phrases: string[], stickerOnly: boolean): boolean {
    if (stickerOnly) return true;
    const t = String(text || "").replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, " ").replace(/[!.,~?…]+/g, " ").replace(/\s+/g, " ").trim();
    if (!t) return /👍|❤|💛|🥰|😊/u.test(text);
    if (t.length > 40) return false;
    return phrases.some((p) => keywordHit(t, [p]) !== null && t.toLowerCase().replace(/\s+/g, " ").length <= p.length + 12);
}
