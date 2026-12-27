// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — xử lý chữ (THUẦN, có test): bỏ dấu tiếng Việt, viết tắt chat, tách từ, trigram (sai chính tả),
// đoán ngôn ngữ, che số điện thoại / email trước khi gửi ra AI, tách số / link / SĐT để soát căn cứ câu trả lời.
// ═══════════════════════════════════════════════════════════════════

/** "Kem dưỡng Đà Lạt" → "Kem duong Da Lat". */
export function stripDiacritics(s: string): string {
    return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D");
}

/** Chữ thường, bỏ dấu, chỉ còn chữ / số / khoảng trắng. Giữ chữ Hán / Nhật / Ả Rập (không có \p{M} để bỏ). */
export function normalizeText(s: string): string {
    return stripDiacritics(String(s || "").normalize("NFKC")).toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
}

/** Viết tắt hay gặp khi chat tiếng Việt (đã bỏ dấu) → dạng đủ. Luật nghiệp vụ không nằm ở đây — chỉ là ngôn ngữ. */
const ABBREVIATIONS: Record<string, string> = {
    sp: "san pham", ko: "khong", k: "khong", kh: "khong", hok: "khong", hong: "khong", hem: "khong",
    dc: "duoc", dk: "duoc", bn: "bao nhieu", bnh: "bao nhieu", j: "gi", ntn: "nhu the nao", sdt: "so dien thoai",
    ship: "ship giao hang", sd: "su dung", hdsd: "huong dan su dung", tk: "tai khoan", ck: "chuyen khoan",
    cod: "cod thanh toan khi nhan hang", bh: "bao hanh", ad: "admin", shp: "shop", vs: "voi", mk: "minh", mn: "moi nguoi",
    trc: "truoc", r: "roi", ok: "ok", oke: "ok", okie: "ok", tl: "tra loi", lm: "lam", nc: "nuoc", ib: "nhan tin",
};

const STOPWORDS = new Set([
    // tiếng Việt (bỏ dấu)
    "a", "ah", "ak", "ạ", "oi", "nhe", "nha", "nhen", "voi", "cho", "minh", "em", "anh", "chi", "ban", "shop", "la", "thi", "ma",
    "co", "cua", "nay", "kia", "do", "vay", "the", "nao", "gi", "khong", "duoc", "roi", "va", "hay", "hoac", "cung", "de", "o",
    "tai", "tu", "den", "lai", "nua", "di", "len", "xuong", "ra", "vao", "nhieu", "it", "rat", "qua", "lam", "hoi", "biet",
    "muon", "can", "xin", "giup", "dum", "ho", "voi", "nhi", "sao", "ne", "day", "ay", "ok", "vang", "uh", "um", "dc",
    // tiếng Anh
    "the", "a", "an", "is", "are", "am", "be", "to", "of", "and", "or", "in", "on", "at", "for", "with", "it", "this", "that",
    "do", "does", "can", "could", "would", "should", "i", "you", "me", "my", "your", "we", "please", "pls", "hi", "hello",
    "what", "how", "which", "about", "there", "have", "has", "any", "some", "po", "ba", "dear", "sis", "maam", "sir",
]);

/** Thêm từ đồng nghĩa từ cấu hình (`ai_chatbot.synonyms`): { "kem chong nang": ["sunscreen", "spf"] }. */
export type SynonymMap = Record<string, string[]>;

function expandAbbreviations(normalized: string): string {
    return normalized.split(" ").map((w) => ABBREVIATIONS[w] ?? w).join(" ");
}

/** Chuẩn hoá + mở viết tắt chat ("sp nay dung ntn" → "san pham nay dung nhu the nao") — cho bộ dò từ khoá. */
export function normalizeChat(s: string): string {
    return expandAbbreviations(normalizeText(s));
}

/** Tách từ để tìm kiếm: chuẩn hoá, mở viết tắt, bỏ từ dừng; giữ số (mã SP "012", dung tích "50"). */
export function tokenize(s: string): string[] {
    const n = expandAbbreviations(normalizeText(s));
    const out: string[] = [];
    for (const w of n.split(" ")) {
        if (!w) continue;
        if (/^\d+$/.test(w)) { out.push(w); continue; }
        if (w.length < 2 || STOPWORDS.has(w)) continue;
        out.push(w);
    }
    return out;
}

/** Cặp từ liền nhau ("kem duong", "duong am") — khớp cụm chính xác hơn từng từ lẻ. */
export function bigrams(tokens: string[]): string[] {
    const out: string[] = [];
    for (let i = 0; i + 1 < tokens.length; i++) out.push(`${tokens[i]} ${tokens[i + 1]}`);
    return out;
}

/** Mở rộng câu hỏi bằng từ đồng nghĩa (so trên dạng đã chuẩn hoá). */
export function expandSynonyms(text: string, synonyms: SynonymMap): string {
    const n = normalizeText(text);
    const extra: string[] = [];
    for (const [k, vs] of Object.entries(synonyms || {})) {
        const nk = normalizeText(k);
        const all = [nk, ...(vs || []).map(normalizeText)].filter(Boolean);
        if (all.some((v) => v && (` ${n} `).includes(` ${v} `))) extra.push(...all);
    }
    return extra.length ? `${text} ${extra.join(" ")}` : text;
}

/** Tập trigram ký tự của một từ — "dưỡng" gõ sai "duogn" vẫn gần "duong". */
export function trigrams(word: string): Set<string> {
    const w = `  ${word} `;
    const out = new Set<string>();
    for (let i = 0; i + 3 <= w.length; i++) out.add(w.slice(i, i + 3));
    return out;
}

/** Độ giống trigram (Jaccard) của hai từ, 0..1. */
export function trigramSimilarity(a: string, b: string): number {
    if (a === b) return 1;
    const ta = trigrams(a), tb = trigrams(b);
    let inter = 0;
    for (const t of ta) if (tb.has(t)) inter++;
    const union = ta.size + tb.size - inter;
    return union ? inter / union : 0;
}

/** Jaccard của hai tập từ. */
export function jaccard(a: Iterable<string>, b: Iterable<string>): number {
    const A = new Set(a), B = new Set(b);
    if (!A.size && !B.size) return 0;
    let inter = 0;
    for (const x of A) if (B.has(x)) inter++;
    return inter / (A.size + B.size - inter);
}

// ─── Ngôn ngữ ───────────────────────────────────────────────────────

const VI_DIACRITIC = /[ăâđêôơưàáạảãầấậẩẫằắặẳẵèéẹẻẽềếệểễìíịỉĩòóọỏõồốộổỗờớợởỡùúụủũừứựửữỳýỵỷỹ]/i;
// "shop" không tính là tiếng Việt: tiếng Anh / Tagalog cũng dùng ("Saan Ang shop nio" — 21/12/2026 bị đoán là tiếng Việt, AI trả lời lẫn tiếng Việt).
const VI_WORDS = new Set(["khong", "ko", "duoc", "dc", "bao", "nhieu", "minh", "ban", "nhe", "nha", "oi", "gi", "sao",
    "the", "nao", "san", "pham", "dung", "mua", "gia", "co", "cho", "em", "anh", "chi", "a", "vay", "nay", "lam", "roi", "voi",
    "hang", "giao", "bn", "j", "sp", "hok", "k", "muon", "can", "toi", "cach", "tac", "thi", "la", "cua", "nhu"]);
const TL_WORDS = new Set(["po", "ba", "ang", "ng", "mga", "salamat", "magkano", "pwede", "paano", "ito", "yung", "naman", "lang",
    "ako", "ko", "mo", "sa", "na", "kayo", "opo", "wala", "meron", "gamitin", "padala",
    // Từ Taglish khách Philippines hay gõ (21/12/2026, khách ở page Birthstone UAE).
    "saan", "nasaan", "punta", "nalang", "nlang", "lng", "aq", "nio", "nyo", "niyo", "yan", "iyan", "yun", "iyon", "pero", "pwde",
    "pede", "totoo", "talaga", "kasi", "sige", "oo", "hindi", "gusto", "kailan", "bakit", "din", "rin", "dito", "kami", "namin",
    "ung", "nmn", "ganda", "bayad", "kunin", "pano", "paki", "nga"]);
const ID_WORDS = new Set(["apa", "berapa", "bisa", "ini", "itu", "saya", "kak", "harga", "tidak", "ada", "dong", "gimana",
    "bagaimana", "kirim", "ongkir", "barang", "mau", "beli", "pakai", "cara", "yang", "dan", "untuk",
    // Từ Indonesia hay gõ (21/12/2026, khách Nurise page Birthstone: "Itu sudah yg mata merah..bgus").
    "sudah", "udah", "yg", "bagus", "bgus", "gak", "nggak", "aja", "juga", "belum", "blm", "nama", "alamat", "brp", "brapa", "mmberapa",
    "terima", "kasih", "tolong", "pesan", "ambil", "mbak"]);
const EN_WORDS = new Set(["the", "is", "are", "what", "how", "price", "much", "do", "does", "can", "you", "have", "this", "it",
    "use", "product", "shipping", "deliver", "where", "when", "please", "thanks", "thank", "want", "buy", "order", "my", "i"]);

/**
 * Bỏ các từ VIẾT HOA chữ đầu (tên người / địa danh: "Hồ Sỹ Anh", "Hà Nội") trước khi soi dấu tiếng Việt — 30/11/2026 khách gõ địa chỉ Nhật
 * bằng tiếng Anh kèm tên "Hồ Sỹ Anh" thì cả tin bị coi là tiếng Việt, AI trả lời tiếng Việt cho khách tiếng Anh. Câu tiếng Việt thật luôn
 * có từ viết thường mang dấu ("cho mình hỏi", "giao mấy ngày"). Từ VIẾT HOA TOÀN BỘ ("YES PO") không phải tên — giữ lại.
 */
export const withoutProperNames = (s: string) => String(s || "").replace(/(^|[^\p{L}\p{M}])\p{Lu}[\p{Ll}\p{M}]*(?![\p{L}\p{M}])/gu, "$1 ");

/** Đoán ngôn ngữ tin nhắn: vi · en · tl (Tagalog) · id · zh · ja · ko · th · ar · unknown. Tiếng Việt không dấu vẫn nhận. */
export function detectLanguage(text: string): string {
    // Bỏ chỗ che "[sđt]" / "[email]" của chính máy — chữ "đ" trong đó từng làm "Maria Santos, [sđt]" bị đoán là tiếng Việt.
    const s = String(text || "").replace(/\[(sđt|email)\]/g, " ");
    if (!s.trim()) return "unknown";
    if (/[぀-ヿ]/.test(s)) return "ja";
    if (/[가-힯]/.test(s)) return "ko";
    if (/[一-鿿]/.test(s)) return "zh";
    if (/[฀-๿]/.test(s)) return "th";
    if (/[؀-ۿ]/.test(s)) return "ar";
    if (VI_DIACRITIC.test(withoutProperNames(s))) return "vi";
    // Đếm từ đặc trưng trên phần KHÔNG phải tên riêng ("Ho Sy Anh" → "anh" không tính là tiếng Việt); toàn tên riêng thì đếm cả câu.
    const all = normalizeText(s).split(" ").filter(Boolean);
    if (!all.length) return "unknown";
    const plain = normalizeText(withoutProperNames(s)).split(" ").filter(Boolean);
    const words = plain.length ? plain : all;
    const score = (set: Set<string>) => words.filter((w) => set.has(w)).length;
    const scores: [string, number][] = [["vi", score(VI_WORDS)], ["tl", score(TL_WORDS)], ["id", score(ID_WORDS)], ["en", score(EN_WORDS)]];
    scores.sort((a, b) => b[1] - a[1]);
    if (scores[0][1] === 0) return /^[\x00-\x7f]*$/.test(s) ? "en" : "unknown";
    // Hoà điểm thì không chọn tiếng Việt: tiếng Việt không dấu thật thường có nhiều từ đặc trưng, còn hoà là do một từ chung
    // ("August Ang need ko" — "ko" có ở cả tiếng Việt lẫn Tagalog).
    const top = scores.filter(([, n]) => n === scores[0][1]);
    return top.length > 1 ? top.find(([l]) => l !== "vi")![0] : scores[0][0];
}

/** Hai mã ngôn ngữ có coi là cùng ngôn ngữ trả lời không (unknown → không xét). Tiếng Anh ↔ Tagalog coi là một (28/11/2026):
 *  khách Philippines viết Taglish, trả lời tiếng Anh cho câu Taglish không phải "sai ngôn ngữ". */
export function sameLanguage(a: string | null | undefined, b: string | null | undefined): boolean {
    const x = String(a || "unknown").toLowerCase().slice(0, 2), y = String(b || "unknown").toLowerCase().slice(0, 2);
    if (x === "un" || y === "un") return true;
    const taglish = new Set(["en", "tl"]);
    return x === y || (taglish.has(x) && taglish.has(y));
}

// Chữ CHỈ tiếng Việt có (ă â đ ê ô ơ ư, dấu nặng / hỏi / ngã) — không tính à á é… vì tiếng Pháp / Tây Ban Nha cũng có.
const VI_STRONG = /[ăâđêôơưạảãầấậẩẫằắặẳẵẹẻẽềếệểễịỉĩọỏõồốộổỗờớợởỡụủũừứựửữỳỵỷỹ]/i;
const NON_LATIN = new Set(["ja", "ko", "zh", "th", "ar"]);

/**
 * Cách bày phần XIN THÔNG TIN đặt hàng trong tin gửi khách (27/12/2026 — Tuân: "tin nhắn nó bị dồn quá, đọc 1 lần hơi mệt… mỗi trường sẽ
 * xuống 1 dòng và có icon kèm theo"): một dòng dẫn, rồi MỖI mục còn thiếu một dòng, icon đi đầu — như mẫu khách chép rồi điền. Icon theo
 * <knowledge> (hồ sơ món — sửa trên web); mục hồ sơ không ghi icon thì lấy bộ mặc định `icons` (talpha_rules.json →
 * ai_chatbot.order_detail_icons). Icon của mục không tính vào trần emoji. Page tắt emoji → chỉ xuống dòng, không icon.
 * Dùng chung cho câu trả lời (generator.ts) và tin chăm khách (nurture.ts).
 */
export function detailFormRule(icons: string[], emoji: boolean): string {
    // Địa chỉ xin MỘT dòng (Tuân 27/12/2026: "address là được, tách như vậy khách nhập lâu") — thiếu phần nào thì luật địa chỉ hỏi sau.
    const base = "When you ask the customer for order details (name, phone, address, how many…), never squeeze them into one sentence: write one short line that leads in, then put EACH detail still needed on its own line, like a short form they can copy and fill in. The delivery address is ONE line (e.g. \"Delivery address:\") — never split it into separate lines for city / emirate, area, building or landmark; if the address they send later misses a part, ask for that part then";
    if (!emoji) return `${base} (e.g. "Full name:"), without icons.`;
    const fallback = icons.length ? ` For a detail <knowledge> gives no icon for, use: ${icons.join(" · ")}.` : "";
    return `${base}, each line starting with its icon (e.g. "👤 Full name:"). Use the icons <knowledge> gives for those details.${fallback} These detail icons do not count toward the emoji limit.`;
}

/**
 * Câu có cụm nào trong danh sách không — trả cụm khớp đầu tiên. Cụm có DẤU / chữ không-Latin ("ảnh", "hình ảnh", "写真") so trên chữ
 * GỐC hạ thường (chuỗi con) — "ảnh" không khớp "anh ơi"; cụm ASCII ("pic", "gui hinh") so không dấu, NGUYÊN TỪ.
 */
export function keywordHit(text: string, keywords: string[]): string | null {
    const raw = String(text || "").toLowerCase().normalize("NFC");
    const norm = ` ${normalizeText(text)} `;
    for (const k of keywords) {
        const kw = String(k || "").trim().toLowerCase().normalize("NFC");
        if (!kw) continue;
        if (/^[a-z0-9 ]+$/.test(kw) ? norm.includes(` ${kw} `) : raw.includes(kw)) return k;
    }
    return null;
}

/** Cụm chữ KHÔNG phải Latin: kana + Hán (kèm dấu câu Nhật / Trung), Hàn, Thái, Ả Rập, ký tự toàn chiều rộng. */
const NON_LATIN_RUN = /[\u3000-\u30ff\u3400-\u9fff\uac00-\ud7af\u0e00-\u0e7f\u0600-\u06ff\uff00-\uffef]+/g;

/**
 * Câu AI viết có đúng ngôn ngữ cần viết không. Cần viết bằng ngôn ngữ chữ Latin (en, tl, vi, id…) thì vài chữ Nhật / Hán / Ả Rập
 * chen vào — tên địa danh "新宿区", địa chỉ khách gõ, "〒" — KHÔNG làm cả câu thành "tiếng Nhật": bỏ các cụm đó rồi mới đoán (đo
 * 29/11/2026: câu tiếng Anh hỏi lại "is it 新宿区?" từng bị loại → chuyển Sale oan). Câu mà chữ không-Latin chiếm đa số thì vẫn đoán
 * trên cả câu (AI trả lời hẳn bằng tiếng Nhật cho khách nói tiếng Anh = sai). Câu ngắn hơn `minChars` không xét.
 */
export function answerLanguageOk(text: string, expected: string | null | undefined, minChars = 25): boolean {
    let s = String(text || "");
    const exp = String(expected || "").toLowerCase().slice(0, 2);
    if (exp && exp !== "un" && !NON_LATIN.has(exp)) {
        const other = (s.match(NON_LATIN_RUN) || []).join("").length;
        const latin = s.replace(NON_LATIN_RUN, " ");
        if (other <= latin.replace(/[^\p{L}]/gu, "").length) s = latin;
    }
    if (s.trim().length < minChars) return true;
    const det = detectLanguage(s);
    return sameLanguage(NON_LATIN.has(det) ? det : latinAnswerLanguage(s), expected);
}

// Từ nối tiếng Anh hay gặp trong CÂU DÀI AI viết — không dùng cho tin ngắn của khách (nhiều từ trùng tiếng Việt không dấu: "to", "me", "an").
const EN_ANSWER_WORDS = new Set(["a", "an", "of", "and", "to", "in", "for", "with", "your", "our", "we", "will", "be", "here", "that", "on", "or",
    "not", "yes", "would", "like", "get", "from", "at", "if", "any", "all", "has", "there", "they", "us", "me", "s", "re", "ll", "sure", "set", "sets"]);

/**
 * Ngôn ngữ của một câu chữ Latin DO AI VIẾT. Khác `detectLanguage` (đoán tin ngắn của khách, nhận cả tiếng Việt không dấu): AI viết
 * tiếng Việt luôn có dấu, nên câu KHÔNG dấu không thể là tiếng Việt — chỉ so tl / id / en. Đo 29/11/2026: "Sure po! Here's a photo of
 * the … Set" bị đoán là tiếng Việt ("a" = "ạ", "the" = "thế") → câu trả lời đúng bị loại, chuyển Sale oan.
 */
function latinAnswerLanguage(s: string): string {
    if (VI_DIACRITIC.test(s)) return "vi";
    const words = normalizeText(s).split(" ").filter(Boolean);
    const score = (set: Set<string>, extra?: Set<string>) => words.filter((w) => set.has(w) || !!extra?.has(w)).length;
    const scores: [string, number][] = [["tl", score(TL_WORDS)], ["id", score(ID_WORDS)], ["en", score(EN_WORDS, EN_ANSWER_WORDS)]];
    scores.sort((a, b) => b[1] - a[1]);
    if (scores[0][1] === 0) return /^[\x00-\x7f]*$/.test(s) ? "en" : "unknown";
    // Hoà điểm thì không chọn tiếng Việt: tiếng Việt không dấu thật thường có nhiều từ đặc trưng, còn hoà là do một từ chung
    // ("August Ang need ko" — "ko" có ở cả tiếng Việt lẫn Tagalog).
    const top = scores.filter(([, n]) => n === scores[0][1]);
    return top.length > 1 ? top.find(([l]) => l !== "vi")![0] : scores[0][0];
}

/**
 * Ngôn ngữ GIỮ NGUYÊN suốt một việc nhiều lượt (AI lên đơn): lượt sau khách chỉ gõ tên / SĐT / "ok" thì không đoán lại — chỉ đổi khi
 * lượt đó rõ ràng là ngôn ngữ khác (chữ không Latin, hoặc tiếng Việt có dấu).
 */
export function stickyLanguage(prev: string | null | undefined, current: string, text: string, hanDefault?: string | null): string {
    if (!prev) return current;
    const clean = String(text || "").replace(/\[(sđt|email)\]/g, " ");
    const det = detectLanguage(clean);
    if (NON_LATIN.has(det)) return det === "zh" ? hanLanguage(current, hanDefault) : det;
    if (VI_STRONG.test(withoutProperNames(clean))) return "vi";
    return prev;
}

/**
 * Chữ Hán KHÔNG kèm kana ("京都府京都市右京区嵯峨") là tiếng Nhật hay tiếng Trung thì máy không tự biết: tin bộ phân loại nếu nó nói
 * ja / zh, không thì theo nước của page (`kanji_language` — page Nhật → "ja"), cuối cùng mới "zh".
 */
function hanLanguage(classified: string | null | undefined, hanDefault?: string | null): string {
    const c = String(classified || "").trim().toLowerCase();
    return c.startsWith("ja") ? "ja" : c.startsWith("zh") ? "zh" : hanDefault || "zh";
}

/** Ngôn ngữ chủ đạo của một loạt chữ (vd kiến thức riêng của page): cần ≥ minCount mẫu đoán được và ngôn ngữ đứng đầu chiếm
 *  ≥ minShare. Không đủ → null. Tiếng Anh + Tagalog gộp phiếu (Taglish) rồi trả bên nhiều phiếu hơn. */
export function dominantLanguage(texts: string[], minCount = 3, minShare = 0.6): string | null {
    const votes = new Map<string, number>();
    let total = 0;
    for (const t of texts) {
        const l = detectLanguage(t);
        if (l === "unknown") continue;
        votes.set(l, (votes.get(l) || 0) + 1);
        total++;
    }
    if (total < minCount) return null;
    const en = votes.get("en") || 0, tl = votes.get("tl") || 0;
    const ranked = [...votes.entries()].filter(([l]) => l !== "en" && l !== "tl");
    if (en + tl) ranked.push([en >= tl ? "en" : "tl", en + tl]);
    ranked.sort((a, b) => b[1] - a[1]);
    return ranked[0] && ranked[0][1] / total >= minShare ? ranked[0][0] : null;
}

/**
 * Chốt ngôn ngữ trả lời một lượt khách (28/11/2026). AI phân loại hay đoán câu rất ngắn không dấu là tiếng Việt ("cod ba?" →
 * "vi") vì luật "tiếng Việt không dấu vẫn là vi" — ở page bán cho khách Philippines / Nhật là trả lời sai tiếng.
 *   • Chữ không Latin (Nhật, Hàn, Trung, Thái, Ả Rập) → theo chữ viết.  • Có chữ chỉ tiếng Việt có → "vi".
 *   • AI không đoán được → ngôn ngữ quen của page, rồi bộ đoán theo từ.
 *   • AI nói "vi" ở page KHÔNG nói tiếng Việt mà bộ đoán theo từ cũng không ra "vi" → theo bộ đoán / ngôn ngữ page.
 *   • Còn lại giữ kết quả AI.
 */
/**
 * Ngôn ngữ khách ĐANG dùng trong hội thoại: tin trước của khách, mới nhất trước — tin đầu tiên đủ dài để đoán (≥ 3 từ, không chỉ số /
 * SĐT) quyết định; không có thì ngôn ngữ đã lưu của hội thoại (lần AI trả lời trước). null = chưa rõ.
 */
export function conversationLanguage(priorCustomerTexts: string[], savedLanguage?: string | null, window = 6): string | null {
    // Bầu theo ĐA SỐ trong tối đa `window` tin gần nhất đủ dài (21/12/2026: khách Nurise viết tiếng Indonesia / Anh, một tin "Orderr mmberapa
    // PO.." — chữ PO bị đoán là Tagalog — từng quyết cả lượt, AI trả lời tiếng Tagalog). Anh + Tagalog gộp phiếu (Taglish), hoà thì tin mới hơn.
    const langs: string[] = [];
    for (const raw of [...priorCustomerTexts].reverse()) {
        if (langs.length >= window) break;
        const t = String(raw || "").replace(/\[(sđt|email)\]/g, " ");
        const words = t.split(/\s+/).filter((w) => /\p{L}{2,}/u.test(w));
        if (words.length < 3 && !/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\u0e00-\u0e7f\u0600-\u06ff]/.test(t)) continue;
        const det = detectLanguage(t);
        if (det !== "unknown") langs.push(det);
    }
    if (!langs.length) return savedLanguage ? String(savedLanguage).toLowerCase().slice(0, 2) : null;
    const group = (l: string) => (l === "en" || l === "tl" ? "en+tl" : l);
    const votes = new Map<string, number>();
    for (const l of langs) votes.set(group(l), (votes.get(group(l)) || 0) + 1);
    let best = group(langs[0]);
    for (const l of langs) if ((votes.get(group(l)) || 0) > (votes.get(best) || 0)) best = group(l);
    if (best !== "en+tl") return best;
    const en = langs.filter((l) => l === "en").length, tl = langs.filter((l) => l === "tl").length;
    return en === tl ? langs.find((l) => l === "en" || l === "tl")! : en > tl ? "en" : "tl";
}

export function resolveTurnLanguage(classified: string | null | undefined, rawText: string, shopLanguage: string | null, hanDefault?: string | null,
    convLanguage?: string | null, vietnameseAllowed = true): string {
    const lang = turnLanguageRaw(classified, rawText, shopLanguage, hanDefault, convLanguage);
    if (vietnameseAllowed || !lang.toLowerCase().startsWith("vi")) return lang;
    // Tiếng Việt CHỈ cho camp / page bán ở Việt Nam (21/12/2026, Tuân: "tiếng việt chỉ thực hiện với các camp chạy ở Việt Nam thôi") —
    // nước khác: khách gõ tiếng Việt cũng trả lời bằng ngôn ngữ khác đoán được của khách, rồi ngôn ngữ quen của page, rồi tiếng Anh.
    const det = detectLanguage(String(rawText || "").replace(/\[(sđt|email)\]/g, " "));
    return [det, convLanguage, shopLanguage].map((l) => String(l || "").toLowerCase())
        .find((l) => l && l !== "unknown" && !l.startsWith("vi")) || "en";
}

/** Câu có chữ CHỈ tiếng Việt có (ă â đ ê ô ơ ư, dấu nặng / hỏi / ngã) ngoài tên riêng viết hoa — soát câu AI viết ở nước không nói tiếng Việt. */
export function hasVietnamese(text: string): boolean {
    return VI_STRONG.test(withoutProperNames(String(text || "")));
}

function turnLanguageRaw(classified: string | null | undefined, rawText: string, shopLanguage: string | null, hanDefault?: string | null,
    convLanguage?: string | null): string {
    const text = String(rawText || "").replace(/\[(sđt|email)\]/g, " ");
    const c = String(classified || "").trim().toLowerCase();
    const det = detectLanguage(text);
    if (NON_LATIN.has(det)) return det === "zh" ? hanLanguage(classified, hanDefault) : det;
    if (VI_STRONG.test(withoutProperNames(text))) return "vi";
    // Page không bán cho người Việt, tin này không có chữ chỉ tiếng Việt có, AI cũng không nói "vi" → "khách đang dùng tiếng Việt"
    // là đoán nhầm từ tin trước (Taglish không dấu) — bỏ (21/12/2026: khách viết Tagalog, AI trả lời lẫn tiếng Việt, bị loại câu, chuyển Sale).
    if (convLanguage && convLanguage.startsWith("vi") && shopLanguage && !shopLanguage.startsWith("vi") && !c.startsWith("vi")) convLanguage = null;
    // Tin quá ngắn ("1 set", "ok", tên, SĐT) không đủ để biết ngôn ngữ → theo ngôn ngữ khách đang dùng ở các tin trước (30/11/2026, user:
    // "lấy ngôn ngữ từ những tin trước chứ").
    const words = text.split(/\s+/).filter((w) => /\p{L}{2,}/u.test(w));
    if (convLanguage && words.length < 3) return convLanguage;
    // Khách đã nhắn một ngôn ngữ ở các tin trước mà AI đoán tin này là ngôn ngữ KHÁC (gõ sai, viết tắt, lẫn tiếng — 21/12/2026: sau mấy
    // tin tiếng Anh, "Nani juluk yak irupn pvn" bị đoán là tiếng Indonesia, AI trả lời tiếng Indonesia; Tuân: "ngôn ngữ trước là tiếng anh
    // thì rep tiếng anh luôn") → chỉ đổi khi bộ đoán theo từ cũng ra đúng ngôn ngữ đó, không thì giữ ngôn ngữ khách đang dùng.
    if (convLanguage && c && c !== "unknown" && !sameLanguage(c, convLanguage) && det !== c.slice(0, 2)) return convLanguage;
    if (!c || c === "unknown") return shopLanguage || det;
    if (c.startsWith("vi") && shopLanguage && shopLanguage !== "vi" && det !== "vi") return det !== "unknown" ? det : shopLanguage;
    return classified as string;
}

// ─── Dữ liệu cá nhân ────────────────────────────────────────────────

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// Số điện thoại: 8–15 chữ số, cho phép +, khoảng trắng, chấm, gạch giữa các nhóm. Không che số ngắn (giá, mã SP).
const PHONE_RE = /(?<![\d])(?:\+?\d[\d .-]{6,18}\d)(?![\d])/g;

/** Che SĐT / email trước khi gửi nội dung khách ra nhà cung cấp AI. */
export function redactPii(text: string): string {
    return String(text || "")
        .replace(EMAIL_RE, "[email]")
        .replace(PHONE_RE, (m) => (m.replace(/\D/g, "").length >= 8 ? "[sđt]" : m));
}

// ─── Soát căn cứ câu trả lời ─────────────────────────────────────────

// Ngày ranh giới 12 cung hoàng đạo (tháng → ngày; các nguồn lệch nhau một ngày nên giữ cả hai) — kiến thức chung, không phải giá / hứa hẹn.
// Khách page đá tháng sinh hỏi theo cung (22/12/2026, Abby Grace Gonzales "birthstone po ng saguittarius": AI trả lời đúng "Sagittarius is
// November 22 – December 21" nhưng 22, 21 không có trong hồ sơ → loại câu, chuyển Sale, khách chờ).
const ZODIAC_DAYS: Record<number, number[]> = { 1: [19, 20], 2: [18, 19], 3: [20, 21], 4: [19, 20], 5: [20, 21], 6: [20, 21, 22], 7: [22, 23],
    8: [22, 23], 9: [22, 23], 10: [22, 23, 24], 11: [21, 22, 23], 12: [21, 22] };
const MONTH_WORDS: [RegExp, number][] = [
    [/^(january|jan|enero)$/, 1], [/^(february|feb|pebrero)$/, 2], [/^(march|mar|marso)$/, 3], [/^(april|apr|abril)$/, 4], [/^(may|mayo)$/, 5],
    [/^(june|jun|hunyo)$/, 6], [/^(july|jul|hulyo)$/, 7], [/^(august|aug|agosto)$/, 8], [/^(september|sept|sep|setyembre)$/, 9],
    [/^(october|oct|oktubre)$/, 10], [/^(november|nov|nobyembre)$/, 11], [/^(december|dec|disyembre)$/, 12],
];
const ZODIAC_SIGN = /\b(aries|taurus|gemini|cancer|leo|virgo|libra|scorpio|sagitt?arius|saguitt?arius|capricorn|aquarius|pisces|zodiac)\b/i;
const MONTH_RE = "(january|jan|enero|february|feb|pebrero|march|mar|marso|april|apr|abril|may|mayo|june|jun|hunyo|july|jul|hulyo|august|aug|agosto|september|sept|sep|setyembre|october|oct|oktubre|november|nov|nobyembre|december|dec|disyembre)";
const monthOf = (w: string) => MONTH_WORDS.find(([re]) => re.test(w.toLowerCase()))?.[1] ?? 0;

/**
 * Bỏ các NGÀY RANH GIỚI CUNG HOÀNG ĐẠO ("November 22", "22 Nov") khỏi chữ trước khi soát số — chỉ khi câu có nhắc tên cung, và ngày đúng là
 * ngày ranh giới của tháng đó. Số khác (giá, số ngày giao…) vẫn soát như cũ.
 */
export function stripZodiacDates(text: string): string {
    const t = String(text || "");
    if (!ZODIAC_SIGN.test(t)) return t;
    const ok = (m: string, d: string) => (ZODIAC_DAYS[monthOf(m)] || []).includes(Number(d));
    return t
        .replace(new RegExp(`\\b${MONTH_RE}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, "gi"), (all, m: string, d: string) => (ok(m, d) ? m : all))
        .replace(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH_RE}\\b`, "gi"), (all, d: string, m: string) => (ok(m, d) ? m : all));
}

/** Mọi con số trong chữ, bỏ dấu ngăn cách (350.000đ → "350000", 1,5 → "15"). Chỉ số ≥ 2 chữ số. */
export function extractNumbers(text: string): string[] {
    const out = new Set<string>();
    for (const m of String(text || "").matchAll(/\d[\d.,\s]*\d|\d/g)) {
        // Nhóm cách bằng khoảng trắng chỉ gộp khi là kiểu ngăn nghìn ("350 000"), không gộp "2 3" (hai số).
        const raw = m[0];
        const parts = /\s/.test(raw) && !/^\d{1,3}(\s\d{3})+$/.test(raw.trim()) ? raw.split(/\s+/) : [raw];
        for (const p of parts) {
            const d = p.replace(/\D/g, "");
            if (d.length >= 2) out.add(d.replace(/^0+(?=\d)/, ""));
        }
    }
    return [...out];
}

export function extractUrls(text: string): string[] {
    return [...String(text || "").matchAll(/\b(?:https?:\/\/|www\.)[^\s<>"')]+/gi)].map((m) => m[0].replace(/[.,;:!?]+$/, "").toLowerCase());
}

export function extractPhones(text: string): string[] {
    return [...String(text || "").matchAll(PHONE_RE)].map((m) => m[0].replace(/\D/g, "")).filter((d) => d.length >= 8);
}

export function extractEmails(text: string): string[] {
    return [...String(text || "").matchAll(EMAIL_RE)].map((m) => m[0].toLowerCase());
}

/** Chữ an toàn cho parse_mode HTML của Telegram. */
export function escapeHtml(s: string): string {
    return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Cắt chuỗi theo ký tự, thêm "…". */
/**
 * Chữ viết tắt của khách → chú thích nghĩa ngay sau chữ cho AI đọc: "hm po 2 set" → "hm [= how much] po 2 set" (khách Philippines gõ
 * "hm" là hỏi giá, AI hiểu thành "hmm" — 21/12/2026). Chỉ khớp NGUYÊN CHỮ, không phân biệt hoa thường ("hmm" không khớp "hm").
 * `map`: talpha_rules.json → ai_chatbot.chat_shorthand (khoá viết thường).
 */
export function annotateShorthand(text: string, map: Record<string, string>): string {
    const keys = Object.keys(map || {}).filter((k) => k && !k.startsWith("_")).sort((a, b) => b.length - a.length);
    if (!keys.length || !text) return text;
    const esc = keys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    const re = new RegExp(`(^|[^\\p{L}\\p{N}])(${esc.join("|")})(?=$|[^\\p{L}\\p{N}])`, "giu");
    return text.replace(re, (_all, pre: string, w: string) => `${pre}${w} [= ${map[w.toLowerCase()]}]`);
}

export function truncate(s: string, max: number): string {
    const t = String(s || "");
    if (t.length <= max) return t;
    // Không cắt đôi emoji (cặp surrogate): nửa lẻ làm JSON gửi DeepSeek hỏng — "unexpected end of hex escape" (22/12/2026, Chăm khách).
    let end = Math.max(0, max - 1);
    if (end > 0 && /[\uD800-\uDBFF]/.test(t[end - 1])) end--;
    return `${t.slice(0, end)}…`;
}

/** Dấu hiệu chữ nội bộ của khối kiến thức (tiêu đề điều cấm, nhãn nguồn) — không bao giờ được nằm trong câu gửi khách. */
export const INTERNAL_MARK_RE = /không được nói với khách|dữ liệu chính thức/i;

const BAN_VERBS = "nói|hứa|nhắc|cam kết|khẳng định|tiết lộ|quảng cáo|báo giá|gọi là|dùng từ";
const BAN_RE = new RegExp(`(?:^|[^\\p{L}])(?:không|ko|đừng|cấm|tránh)\\s+(?:được\\s+|bao giờ\\s+|nên\\s+)?(?:${BAN_VERBS})(?![\\p{L}])`
    + "|\\b(?:never|do not|don['’]t|must not)\\s+(?:say|claim|promise|mention|tell|state|call|reveal)\\b", "iu");

/**
 * Phần chữ được tính là CĂN CỨ khi soát câu trả lời: bỏ các câu CẤM nói. Hồ sơ ghi "KHÔNG ĐƯỢC NÓI VỚI KHÁCH: vàng thật, 18K" hay
 * luật chat ghi "không nói là vàng thật" thì chính các chữ đó không được dùng để cho câu "vàng 18K" lọt qua (22/12/2026).
 * Bỏ theo câu; dòng tiêu đề cấm (viết hoa hết hoặc kết bằng dấu hai chấm) thì bỏ cả các dòng dưới nó tới dòng trống.
 */
export function groundingText(source: string): string {
    const out: string[] = [];
    let inBan = false;
    for (const line of String(source || "").normalize("NFC").split("\n")) {
        const t = line.trim();
        if (!t) { inBan = false; out.push(line); continue; }
        if (/không được nói với khách/i.test(t)) continue;
        if (BAN_RE.test(t) && t.length <= 60 && (t.endsWith(":") || t === t.toUpperCase())) { inBan = true; continue; }
        if (inBan) continue;
        out.push(line.split(/(?<=[.!?;])\s+/).filter((x) => !BAN_RE.test(x)).join(" "));
    }
    return out.join("\n");
}
