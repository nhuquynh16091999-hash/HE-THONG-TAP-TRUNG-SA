// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — CÂU TRẢ LỜI SẴN PANCAKE → KIẾN THỨC (THUẦN, có test: tests/ai-chatbot-kb-chat.test.cjs). 28/11/2026.
//
// Pancake không có API đọc "Trả lời nhanh", nhưng xuất được file Excel (Cài đặt page → Trả lời nhanh → Xuất). Sỹ Anh tải
// file đó lên tab Kiến thức → mỗi câu trả lời sẵn thành MỘT mục kiến thức phạm vi PAGE, GIỮ NGUYÊN CHỮ (không cho AI viết
// lại — đây là chữ shop đã duyệt). Phần đọc file (exceljs) + ghi DB ở kb-quick-replies-import.ts.
//
// Khuôn file Pancake (đo trên file thật 28/11/2026, page Luxeora Gold Jewelry):
//   sheet "topics"        : name | color
//   sheet "quick_replies" : quickReplyIndex | topic | shortcut | message | photos | folders | files
//   MỘT câu trả lời sẵn có thể chiếm nhiều dòng cùng quickReplyIndex (gửi lần lượt nhiều tin); photos = link ảnh cách nhau
//   bằng dấu cách.
// ═══════════════════════════════════════════════════════════════════
import { normalizeText } from "./text";
import { simpleHash } from "./kb-pos";
import { parseModelJson, validate } from "./json";

export type QuickReply = { index: string; topic: string; shortcut: string; messages: string[]; photos: string[] };

const HEADER_ALIASES: Record<string, string[]> = {
    index: ["quickreplyindex", "index", "stt"],
    topic: ["topic", "chu de", "chủ đề"],
    shortcut: ["shortcut", "phim tat", "phím tắt", "tu khoa", "từ khoá", "từ khóa"],
    message: ["message", "noi dung", "nội dung", "tin nhan", "tin nhắn"],
    photos: ["photos", "anh", "ảnh", "images"],
};

const cell = (v: unknown) => (v === null || v === undefined ? "" : String(v)).replace(/\r\n?/g, "\n").trim();

/** Bảng (mảng dòng, mỗi dòng mảng ô đã ra chữ) → các câu trả lời sẵn, theo thứ tự trong file. */
export function parseQuickReplyRows(rows: unknown[][]): { replies: QuickReply[]; error: string | null } {
    const want = (h: string, key: string) => HEADER_ALIASES[key].some((a) => normalizeText(h) === normalizeText(a));
    let headerAt = -1;
    let col: Record<string, number> = {};
    for (let i = 0; i < Math.min(rows.length, 10); i++) {
        const heads = (rows[i] || []).map(cell);
        const map: Record<string, number> = {};
        for (const key of Object.keys(HEADER_ALIASES)) {
            const j = heads.findIndex((h) => h && want(h, key));
            if (j >= 0) map[key] = j;
        }
        if (map.message !== undefined && (map.shortcut !== undefined || map.index !== undefined)) { headerAt = i; col = map; break; }
    }
    if (headerAt < 0) return { replies: [], error: "Không thấy cột shortcut / message — có phải file Trả lời nhanh xuất từ Pancake không?" };
    const byKey = new Map<string, QuickReply>();
    const order: QuickReply[] = [];
    for (const row of rows.slice(headerAt + 1)) {
        const get = (k: string) => (col[k] === undefined ? "" : cell((row || [])[col[k]]));
        const index = get("index"), shortcut = get("shortcut"), message = get("message"), photos = get("photos");
        const key = index || shortcut;
        if (!key || (!message && !photos)) continue;
        let q = byKey.get(key);
        if (!q) {
            q = { index, topic: get("topic"), shortcut, messages: [], photos: [] };
            byKey.set(key, q);
            order.push(q);
        }
        if (!q.shortcut && shortcut) q.shortcut = shortcut;
        if (message) q.messages.push(message);
        for (const u of photos.split(/\s+/)) if (/^https?:\/\//i.test(u)) q.photos.push(u);
    }
    return { replies: order, error: order.length ? null : "File không có câu trả lời sẵn nào" };
}

/** Mẫu để điền thông tin khách / xác nhận đơn ("Name:", "Phone:", "¥___") — việc của Sale, không phải kiến thức. */
export function isFormTemplate(text: string): boolean {
    if (/_{3,}/.test(text)) return true;
    const blankFields = text.split("\n").filter((l) => /[\p{L}\p{N})]\s*[:：]\s*$/u.test(l.trim())).length;
    return blankFields >= 3;
}

/** Loại mẫu: "confirm" = mẫu xác nhận đơn (sale điền lại thông tin khách), "ask" = mẫu xin thông tin (tên, SĐT, địa chỉ, ngày giao…). */
export function formKind(label: string, content: string): "ask" | "confirm" {
    const plain = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    // Nhãn (chủ đề + phím tắt): không xét chữ "chốt" — chủ đề "Chốt đơn" thường chứa cả mẫu XIN thông tin. Nội dung: chỉ nhận cụm nói rõ
    // "đơn đang được xử lý / xác nhận đơn" — "I will confirm with you" trong mẫu hẹn ngày giao không phải mẫu xác nhận.
    return /xac ?nhan|confirm/.test(plain(label)) || /processing your order|order confirmation|order (is|has been) (confirmed|placed)|xac nhan don/.test(plain(content)) ? "confirm" : "ask";
}

/**
 * Trả lời của Pancake (GET /pages/{id}/settings?load_quick_replies_only=true → quick_replies.data) → các câu trả lời sẵn.
 * Mỗi câu: `shortcut` + nhiều `messages[]` ({message, photos:[{url}]}) + `type_id` = mã chủ đề trong `quick_reply_topics`.
 */
export function quickRepliesFromApi(data: unknown): QuickReply[] {
    const d = (data && typeof data === "object" ? data : {}) as { quick_replies?: unknown; quick_reply_topics?: unknown };
    const arr = (v: unknown) => (Array.isArray(v) ? v : []) as Record<string, any>[];
    const topics = new Map(arr(d.quick_reply_topics).map((t) => [String(t?.id), cell(t?.name || t?.text || t?.title)]));
    return arr(d.quick_replies).map((q, i) => ({
        index: String(q?.id ?? i + 1), topic: topics.get(String(q?.type_id)) || "", shortcut: cell(q?.shortcut),
        messages: arr(q?.messages).map((m) => cell(m?.message)).filter(Boolean),
        photos: arr(q?.messages).flatMap((m) => arr(m?.photos).map((p) => String(p?.url || ""))).filter((u) => /^https?:\/\//i.test(u)),
    })).filter((q) => q.messages.length || q.photos.length);
}

/** Dòng chữ đầu tiên có nghĩa, bỏ emoji / ký hiệu đầu dòng — làm tiêu đề. */
export function cleanTitle(text: string): string {
    for (const raw of text.split("\n")) {
        const t = raw.replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}]/gu, "").replace(/^[\s\-–—•*#>|]+/, "").replace(/\s+/g, " ").trim();
        if (t.replace(/[^\p{L}\p{N}]/gu, "").length >= 3) return t.length > 120 ? `${t.slice(0, 119)}…` : t;
    }
    return "";
}

export type QuickReplyEntry = {
    ref: string; kind: "faq"; title: string; content: string; keywords: string[];
    metadata: { origin: "pancake_quick_reply"; shortcut: string; topic: string; photos: string[]; script_key?: string; script_name?: string };
};

/** Khoá của một kịch bản theo tên sản phẩm người dùng gõ ("Vòng trái tim" → "vong-trai-tim"). Rỗng = kịch bản chung của page. */
export function scriptSlug(name: string | null | undefined): string {
    return String(name || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase()
        .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
}

export const QR_REF_PREFIX = "pancake_qr:";
export const isQuickReplyRef = (ref: string | null | undefined) => !!ref && ref.startsWith(QR_REF_PREFIX);

/** Câu trả lời sẵn → mục kiến thức của page, hoặc lý do bỏ qua. */
export function quickRepliesToKb(pageId: string, replies: QuickReply[], script?: { key: string; name: string } | null): { entries: QuickReplyEntry[]; skipped: { shortcut: string; why: string }[] } {
    const entries: QuickReplyEntry[] = [];
    const skipped: { shortcut: string; why: string }[] = [];
    const usedRefs = new Set<string>();
    for (const q of replies) {
        const label = q.shortcut || `#${q.index}`;
        const content = q.messages.join("\n\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, 4000);
        const topic = q.topic.replace(/^\s*\d+[.)]\s*/, "").trim();
        // 29/12/2026 (Sỹ Anh: "form xin thông tin khách hàng mày cũng không bám sát với pancake", "khách mua tháng 7 nhưng gửi ảnh không liên quan"):
        // mẫu xin thông tin / xác nhận đơn và câu CHỈ CÓ ẢNH trước đây bị bỏ → nay giữ, đánh dấu `form` / `photo_only`. Chỉ lối Chatbot Sỹ Anh
        // (page chat theo kịch bản) dùng hai loại này — page khác router loại ra (script-step.ts → withoutScriptExtras), chạy y như trước.
        const textless = content.replace(/[^\p{L}\p{N}]/gu, "").length < 10;
        if (textless && !(q.photos.length && (topic || q.shortcut))) { skipped.push({ shortcut: label, why: "không có chữ (chỉ ảnh / quá ngắn)" }); continue; }
        const form = !textless && isFormTemplate(content) ? formKind(`${topic} ${q.shortcut}`, content) : null;
        // Kịch bản theo sản phẩm: khoá có thêm "<khoá kịch bản>~" — cùng phím tắt ở hai file của hai món không đè nhau.
        let ref = `${QR_REF_PREFIX}${pageId}:${script?.key ? `${script.key}~` : ""}${simpleHash(normalizeText(q.shortcut || q.index))}`;
        if (usedRefs.has(ref)) ref = `${ref}-${simpleHash(q.index || content)}`;   // trùng phím tắt trong cùng file
        usedRefs.add(ref);
        const shortcutWords = q.shortcut.split(/[,;/]+/).map((s) => s.trim()).filter(Boolean);
        const title = textless ? `Ảnh: ${topic || q.shortcut}` : cleanTitle(content) || label;
        entries.push({
            ref, kind: "faq", title: title.slice(0, 200), content: textless ? `Photo of: ${topic || q.shortcut}` : content,
            keywords: [...new Set([...shortcutWords, topic].filter(Boolean))].slice(0, 15),
            metadata: { origin: "pancake_quick_reply", shortcut: q.shortcut, topic: q.topic, photos: q.photos.slice(0, 10),
                ...(form ? { form } : {}), ...(textless ? { photo_only: true } : {}),
                ...(script?.key ? { script_key: script.key, script_name: script.name } : {}) },
        });
    }
    return { entries, skipped };
}

/** Phần tên page trong tên file Pancake xuất ("quick_replies_<tên page>_<số>.xlsx", có khi thêm " (1)"), đã chuẩn hoá. */
export function filePageKey(fileName: string): string {
    return normalizeText(String(fileName || "").replace(/\.xlsx?$/i, "").replace(/\s*\(\d+\)\s*$/, "")
        .replace(/^quick[_\s-]*replies[_\s-]*/i, "").replace(/[_\s-]*\d{6,}$/, ""));
}

/**
 * Page có tên TRÙNG HẲN tên trong file (sau chuẩn hoá: hoa thường, dấu, chữ kiểu 𝑯𝒐𝒏𝒈). 28/11/2026: bỏ khớp "tên page nằm
 * trong tên file" — file "HerbaLife Natural Care - KSA" bị gán nhầm vào page "HerbaLife Natural Care" (Đài).
 */
export function guessPageFromFileName<T extends { name: string }>(fileName: string, pages: T[]): T | null {
    const f = filePageKey(fileName);
    return f ? pages.find((p) => normalizeText(p.name) === f) || null : null;
}

/** Tải file vào hàng page X nhưng tên file trùng hẳn tên một page KHÁC → trả page đó (chặn tải nhầm). Không trùng page nào → null. */
export function fileBelongsToOtherPage<T extends { page_id: string; name: string }>(fileName: string, pageId: string, pages: T[]): T | null {
    const f = filePageKey(fileName);
    if (!f) return null;
    const same = pages.filter((p) => normalizeText(p.name) === f);
    if (!same.length || same.some((p) => p.page_id === pageId)) return null;
    return same[0];
}

// ─── Từ khoá tìm kiếm do AI viết thêm (28/11/2026) ─────────────────────────
// Phím tắt Pancake là tiếng Việt viết tắt ("gia", "saore", "giao") còn khách hỏi tiếng Anh / Taglish / Nhật ("how much",
// "magkano", "why so cheap") → bộ tìm kiến thức (từ khoá + trigram) có thể hụt. AI viết thêm CỤM TỪ KHÁCH HAY GÕ cho từng câu.
// Chỉ là từ khoá để TÌM — câu trả lời gửi khách vẫn là chữ gốc trong file, nên AI viết sai từ khoá không làm AI nói sai.

export function buildKeywordPrompt(pageName: string, items: { title: string; content: string; shortcut: string; topic: string }[]): { system: string; user: string } {
    const system = `You help a shop's customer-care search engine. Each <reply> is a saved answer the shop "${pageName}" sends to customers.
For EACH reply, list up to 8 short search phrases (1-4 words) that customers would type when this reply is the right answer.
Mix the languages the shop's customers use: English, Tagalog / Taglish, Vietnamese WITHOUT diacritics, and the reply's own language. Include common typos / slang (e.g. "hm", "magkano", "legit ba").
Phrases describe the QUESTION, not facts: no prices, numbers, names of people or promises.
Return ONLY one JSON object: {"items": [{"i": <reply number>, "keywords": [string]}]} with one item per reply.`;
    const user = items.map((it, i) => `<reply i="${i + 1}" shortcut="${it.shortcut}" topic="${it.topic}">\n${it.title}\n${it.content.slice(0, 500)}\n</reply>`).join("\n");
    return { system, user };
}

/** Kết quả AI → danh sách từ khoá theo đúng thứ tự `count` câu (câu thiếu = mảng rỗng). JSON hỏng → null. */
export function parseKeywordResult(text: string, count: number): string[][] | null {
    const v = validate<{ items: { i: number; keywords: string[] }[] }>(parseModelJson(text), {
        type: "object",
        properties: { items: { type: "array", maxItems: 200, items: { type: "object", properties: {
            i: { type: "number", min: 1, max: 1000 }, keywords: { type: "array", maxItems: 30, items: { type: "string", maxLength: 80 } },
        } } } },
    });
    if (!v.ok) return null;
    const out: string[][] = Array.from({ length: count }, () => []);
    for (const it of v.value.items) {
        const idx = Math.round(it.i) - 1;
        if (idx < 0 || idx >= count) continue;
        out[idx] = [...new Set(it.keywords.map((k) => compactKeyword(k)).filter((k) => k.length >= 2 && !/\d{3,}/.test(k)))].slice(0, 10);
    }
    return out;
}

const compactKeyword = (k: string) => String(k || "").replace(/\s+/g, " ").trim().slice(0, 40);
