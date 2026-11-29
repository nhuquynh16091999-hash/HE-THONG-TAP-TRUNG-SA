// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — HỌC KIẾN THỨC TỪ TIN NHẮN PANCAKE (THUẦN, có test: tests/ai-chatbot-kb-chat.test.cjs). 28/11/2026.
//
// Vì sao: sản phẩm POS chỉ có mã nội bộ ("040", "TW-LO-01"), không mô tả, tồn kho 0 ở nhiều nước → AI không có gì để
// trả lời. Pancake KHÔNG có API chính thức đọc sản phẩm / mẫu trả lời nhanh / kịch bản Botcake. Nhưng chính các mẫu đó
// đã được sale / bot GỬI LẶP LẠI trong hội thoại — nằm sẵn ở bảng pancake_messages (việc nền hộp thư kéo về).
//
// Cách làm (an toàn, không tin tin lẻ):
//   1. pickScripts: chỉ lấy tin PHÍA PAGE xuất hiện y hệt (hoặc gần y hệt) ở ≥ N hội thoại khác nhau — tức là mẫu soạn sẵn,
//      không phải câu sale gõ riêng cho một khách. Bỏ tin có SĐT / email (thường là thông tin khách / đơn).
//   2. buildExtractPrompt: AI rút ra mục kiến thức (sản phẩm, chính sách, giới thiệu shop) CHỈ từ các mẫu đó.
//   3. parseExtracted: soát — mọi con số / link trong mục phải có trong mẫu gốc; sai thì bỏ mục.
// Phần chạy (đọc DB, gọi AI, ghi ai_kb_entries) ở kb-chat-sync.ts.
// ═══════════════════════════════════════════════════════════════════
import { compactText } from "./pancake-parse";
import { parseModelJson, validate, type FieldSchema } from "./json";
import { extractEmails, extractNumbers, extractPhones, extractUrls, jaccard, normalizeText, redactPii, tokenize, truncate } from "./text";
import { simpleHash } from "./kb-pos";

export type PageMessage = { conversationId: string; body: string; sentAt: number };
export type Script = { text: string; conversations: number; uses: number; lastAt: number };

export type PickOptions = {
    /** Mẫu phải xuất hiện ở ít nhất chừng này hội thoại khác nhau. */
    minConversations: number;
    minChars?: number;
    maxScripts?: number;
    /** Tổng ký tự mẫu gửi AI một lượt. */
    maxChars?: number;
    /** Hai tin coi là cùng một mẫu khi giống nhau ≥ ngưỡng này (Jaccard theo từ). */
    nearDuplicate?: number;
};

const MAX_GROUPS = 3000;

/** Tin mẫu của page: gom tin y hệt / gần y hệt, đếm số hội thoại, giữ mẫu dùng ở ≥ minConversations hội thoại. */
export function pickScripts(messages: PageMessage[], opts: PickOptions): Script[] {
    const minChars = opts.minChars ?? 40;
    const maxScripts = opts.maxScripts ?? 40;
    const maxChars = opts.maxChars ?? 12_000;
    const near = opts.nearDuplicate ?? 0.9;
    type Group = { key: string; tokens: string[]; text: string; lastAt: number; convs: Set<string>; uses: number };
    const groups: Group[] = [];
    const byKey = new Map<string, Group>();
    for (const m of messages) {
        const text = compactText(m.body);
        if (text.length < minChars) continue;
        // SĐT / email trong tin phía page = thường là xác nhận đơn / thông tin khách → không phải mẫu sản phẩm.
        if (extractPhones(text).length || extractEmails(text).length) continue;
        const key = normalizeText(text);
        if (!key) continue;
        let g = byKey.get(key);
        if (!g) {
            const tokens = [...new Set(tokenize(text))];
            g = tokens.length >= 5 ? groups.find((x) => jaccard(x.tokens, tokens) >= near) : undefined;
            if (!g) {
                if (groups.length >= MAX_GROUPS) continue;
                g = { key, tokens, text, lastAt: m.sentAt, convs: new Set(), uses: 0 };
                groups.push(g);
            }
            byKey.set(key, g);
        }
        g.convs.add(m.conversationId);
        g.uses++;
        if (m.sentAt >= g.lastAt) { g.lastAt = m.sentAt; g.text = text; }   // giữ bản mới nhất (giá mới nhất)
    }
    const picked = groups
        .filter((g) => g.convs.size >= opts.minConversations)
        .sort((a, b) => b.convs.size - a.convs.size || b.text.length - a.text.length);
    const out: Script[] = [];
    let total = 0;
    for (const g of picked) {
        if (out.length >= maxScripts) break;
        const text = truncate(redactPii(g.text), 2500);
        if (total + text.length > maxChars && out.length > 0) continue;
        total += text.length;
        out.push({ text, conversations: g.convs.size, uses: g.uses, lastAt: g.lastAt });
    }
    return out;
}

/** Vân tay bộ mẫu: mẫu không đổi so với lần trước → khỏi gọi AI lại. */
export function scriptsHash(scripts: Script[]): string {
    return simpleHash(scripts.map((s) => s.text).sort().join("\n"));
}

export const CHAT_KB_KINDS = ["product", "policy", "faq", "page_info"] as const;
export type ChatKbKind = (typeof CHAT_KB_KINDS)[number];
export type ChatKbEntry = { kind: ChatKbKind; title: string; content: string; keywords: string[] };

export function buildExtractPrompt(input: { pageName: string; market: string | null; scripts: Script[] }): { system: string; user: string } {
    const system = `You turn a shop's own saved chat replies into a knowledge base for its customer-care assistant.

The <scripts> are messages the shop "${input.pageName}"${input.market ? ` (market ${input.market})` : ""} sent to many different customers (saved replies, sales scripts, bot flows). Extract the FACTS they state.

RULES
1. Use ONLY what is written in <scripts>. Never add facts, prices, discounts, delivery times, ingredients, sizes or health claims that are not written there.
2. Copy every price, quantity, combo, discount, fee, duration, size and link EXACTLY as written (same digits, same currency).
3. One "product" entry per product: its name as customers would say it, what it is, benefits, how to use, material / size / variants, price or combos — only what the scripts say.
4. "policy" entries: shipping, delivery time, payment / COD, returns / exchange, warranty. "faq": a recurring question and the shop's answer. "page_info": who the shop is, what it sells.
5. Skip greetings, thank-you messages, order confirmations, anything about one specific customer, and anything you are unsure about.
6. Write "title" and "content" in the SAME language as the scripts. "content" is plain text, at most 1500 characters. "keywords": up to 10 words customers might use to ask about it (product name variants, product type).
7. If a later script contradicts an earlier one, keep the version that appears in more conversations; if unclear, leave the fact out.

Return ONLY one JSON object: {"entries": [{"kind": "product" | "policy" | "faq" | "page_info", "title": string, "content": string, "keywords": [string]}]}
At most 25 entries. If the scripts contain no usable facts: {"entries": []}.`;
    const user = `<scripts>\n${input.scripts.map((s, i) => `--- script ${i + 1} (sent in ${s.conversations} conversations)\n${s.text}`).join("\n")}\n</scripts>`;
    return { system, user };
}

const EXTRACT_SCHEMA: FieldSchema = {
    type: "object",
    properties: {
        entries: {
            type: "array", maxItems: 40,
            items: {
                type: "object",
                properties: {
                    kind: { type: "string", maxLength: 20 },
                    title: { type: "string", maxLength: 300 },
                    content: { type: "string", maxLength: 6000 },
                    keywords: { type: "array", maxItems: 30, items: { type: "string", maxLength: 80 }, optional: true },
                },
            },
        },
    },
};

export type ExtractResult = { entries: ChatKbEntry[]; dropped: { title: string; why: string }[] };

/**
 * Đọc kết quả AI + SOÁT CĂN CỨ: mục có con số / link không nằm trong mẫu gốc → bỏ (AI tự thêm giá / số là lỗi nặng nhất).
 * JSON hỏng → null (nơi gọi thử lại một lần).
 */
export function parseExtracted(text: string, sourceText: string): ExtractResult | null {
    const raw = parseModelJson(text);
    const v = validate<{ entries: { kind: string; title: string; content: string; keywords?: string[] }[] }>(raw, EXTRACT_SCHEMA);
    if (!v.ok) return null;
    const srcNumbers = new Set(extractNumbers(sourceText));
    const srcUrls = new Set(extractUrls(sourceText));
    const entries: ChatKbEntry[] = [];
    const dropped: ExtractResult["dropped"] = [];
    const seen = new Set<string>();
    for (const e of v.value.entries) {
        const title = compactText(e.title).slice(0, 200);
        const content = String(e.content || "").replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim().slice(0, 3000);
        const drop = (why: string) => { dropped.push({ title: title || "(không tên)", why }); };
        if (!(CHAT_KB_KINDS as readonly string[]).includes(e.kind)) { drop(`loại "${e.kind}" không nhận`); continue; }
        if (title.length < 2 || content.length < 10) { drop("thiếu tiêu đề / nội dung"); continue; }
        const both = `${title}\n${content}`;
        if (extractPhones(both).length || extractEmails(both).length) { drop("có SĐT / email"); continue; }
        const strayNumbers = extractNumbers(both).filter((n) => !srcNumbers.has(n));
        if (strayNumbers.length) { drop(`số không có trong tin mẫu: ${strayNumbers.slice(0, 3).join(", ")}`); continue; }
        const strayUrls = extractUrls(both).filter((u) => !srcUrls.has(u));
        if (strayUrls.length) { drop("link không có trong tin mẫu"); continue; }
        const key = `${e.kind}:${normalizeText(title)}`;
        if (seen.has(key)) { drop("trùng tiêu đề"); continue; }
        seen.add(key);
        const keywords = [...new Set((e.keywords || []).map((k) => compactText(k).slice(0, 60)).filter(Boolean))].slice(0, 15);
        entries.push({ kind: e.kind as ChatKbKind, title, content, keywords });
    }
    return { entries, dropped };
}

/** Khoá đồng bộ của mục học từ tin nhắn: cùng page + cùng loại + cùng tên → cập nhật thay vì thêm bản mới. */
export function chatEntryRef(pageId: string, kind: string, title: string): string {
    return `pancake_chat:${pageId}:${kind}:${simpleHash(normalizeText(title))}`;
}

export const CHAT_REF_PREFIX = "pancake_chat:";
export const isChatEntryRef = (ref: string | null | undefined) => !!ref && ref.startsWith(CHAT_REF_PREFIX);

/** URL ảnh mẫu được phép tải về (kb-chat-images.ts): https + đúng máy chủ ảnh trong danh sách — không tải từ máy chủ lạ. */
export function allowedImageUrl(url: string, hosts: string[]): boolean {
    try {
        const u = new URL(url);
        return u.protocol === "https:" && hosts.some((h) => u.hostname.toLowerCase() === h.toLowerCase());
    } catch { return false; }
}
