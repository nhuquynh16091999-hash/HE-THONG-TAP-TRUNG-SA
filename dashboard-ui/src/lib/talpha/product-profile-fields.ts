// Hồ sơ sản phẩm — phần THUẦN, dùng cả ở trình duyệt (không import rules.ts vì file đó đọc ổ đĩa).
//
// Khuôn mới (21/12/2026, Tuân chốt — AI Chatbot bán theo SẢN PHẨM + camp, không cấu hình riêng từng page):
//   tên gọi với khách · tên gọi trong camp · từ khoá khách hay gọi · MỘT ô nội dung chung (mô tả, trong hộp, chất liệu, kịch bản
//   chat, khách hay hỏi, điều không được nói — mỗi mục một dòng "## Tên mục") · phần RIÊNG từng nước (giá từng set, thời gian
//   giao…) · bằng chứng (nội bộ, AI không thấy) · tag ảnh tự đặt.
// AI chỉ nhận phần chung + phần của ĐÚNG nước đang chat (renderProfile(info, nước)); phần nước thắng phần chung khi khác nhau.
// Hồ sơ khuôn cũ 17 ô (20/12/2026) đọc là tự chuyển — normalizeInfo → fromLegacy; dòng giá / giao hàng không rõ nước nằm ở phần chung
// và được liệt kê ở `unsure` để người duyệt xem lại.

export const PROFILE_LIMITS = { name: 200, camp_names: 600, aliases: 600, content: 8000, country: 2000, evidence: 1000, greeting: 2000, reminder: 1000 } as const;
/** Số ký tự đầu của một hồ sơ AI đang đọc khi trả lời — PHẢI khớp số 2800 ở retrieval.ts → renderKnowledge (file đó nằm trong bộ test
 *  ai-chatbot, không nhập được file này). Hồ sơ dài hơn thì phần cuối bị cắt. */
export const PROFILE_AI_CHARS = 2800;
const MAX_COUNTRIES = 12;
const MAX_CUSTOM_TAGS = 20;

export type CustomImageTag = { name: string; when: string };
export type ProfileInfo = {
    name?: string;
    camp_names?: string;
    aliases?: string;
    content?: string;
    /** mã nước (shop gốc của nhóm: TW, SG, AE, JP, VN, SA) → chữ riêng nước đó. */
    countries?: Record<string, string>;
    /** Tin chào soạn sẵn theo nước (21/12/2026): AI tự gửi ở tin đầu của khách khi page bật "AI chào hàng" — không gọi AI. */
    greetings?: Record<string, string>;
    /** Tin nhắc khách chưa chốt theo nước — chưa gửi tự động (làm sau). */
    reminders?: Record<string, string>;
    evidence?: string;
    custom_tags?: CustomImageTag[];
};

/** Một nước để chọn ở "+ Thêm nước". names: các tên gọi để đọc chữ hồ sơ cũ ("Nhật", "Đài Loan", "UAE"…). */
export type ProfileCountry = { code: string; label: string; flag: string; currency: string; names: string[] };

/** Khung gợi ý cho ô nội dung chung: CHỈ tiêu đề mục (khung chưa điền không được tính là có nội dung). Mục trống bị bỏ khi đưa cho AI. */
export const CONTENT_TEMPLATE = [
    "## Mô tả", "", "",
    "## Trong hộp có gì", "", "",
    "## Chất liệu / thành phần", "", "",
    "## Kích thước / màu / phân loại", "", "",
    "## Công dụng, điểm nổi bật", "", "",
    "## Cách dùng, bảo quản", "", "",
    "## Kịch bản chat", "", "",
    "## Khách hay hỏi", "", "",
    "## KHÔNG ĐƯỢC NÓI", "",
].join("\n");

export const COUNTRY_PLACEHOLDER = "Giá từng set:\n+ 1 set: …\n+ 2 set: … (BÁN CHẠY)\nGiao hàng: … ngày, thanh toán khi nhận (COD)\nGhi chú riêng nước này…";

// ─── Đọc ô nội dung chung ────────────────────────────────────────────

export const foldVi = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();

const HEADING = /^\s{0,3}#{1,3}\s*(\S.*?)\s*#*\s*$/;
const FORBIDDEN_TITLE = /khong (duoc )?(noi|nhac|hua)|cam (noi|nhac)|dung (noi|nhac)|tuyet doi khong/;

export const isForbiddenTitle = (title: string) => FORBIDDEN_TITLE.test(foldVi(title));

/** "## Tên mục" mở một mục mới; chữ trước mục đầu tiên là mục không tên. Mục không có chữ nào bị bỏ. */
export function splitSections(content: string): { title: string; body: string }[] {
    const out: { title: string; lines: string[] }[] = [{ title: "", lines: [] }];
    for (const line of String(content || "").replace(/\r\n/g, "\n").split("\n")) {
        const m = line.match(HEADING);
        if (m) out.push({ title: m[1], lines: [] });
        else out[out.length - 1].lines.push(line);
    }
    return out.map((s) => ({ title: s.title, body: s.lines.join("\n").trim() })).filter((s) => s.body);
}

// ─── Làm sạch ────────────────────────────────────────────────────────

const str = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim().slice(0, max) : "");
export const COUNTRY_CODE = /^[A-Z]{2,6}$/;
const TAG_NAME = 40;

function sanitizeCustomTags(raw: unknown): CustomImageTag[] {
    const seen = new Set<string>();
    const out: CustomImageTag[] = [];
    for (const t of Array.isArray(raw) ? raw : []) {
        const name = str((t as CustomImageTag)?.name, TAG_NAME).replace(/[\n:]/g, " ").trim();
        if (!name || seen.has(foldVi(name))) continue;
        seen.add(foldVi(name));
        out.push({ name, when: str((t as CustomImageTag)?.when, 300) });
        if (out.length >= MAX_CUSTOM_TAGS) break;
    }
    return out;
}

/** Hồ sơ khuôn mới từ trình duyệt / kho: bỏ ô lạ, cắt độ dài, bỏ nước rỗng. Mã nước lạ (nước đã tắt) vẫn giữ — lưu không làm mất chữ. */
export function sanitizeInfo(raw: unknown): ProfileInfo {
    const src = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const out: ProfileInfo = {};
    for (const k of ["name", "camp_names", "aliases", "content", "evidence"] as const) {
        const v = str(src[k], PROFILE_LIMITS[k]);
        if (v) out[k] = v;
    }
    const countries: Record<string, string> = {};
    const rawCountries = src.countries && typeof src.countries === "object" ? (src.countries as Record<string, unknown>) : {};
    for (const [code, text] of Object.entries(rawCountries)) {
        const v = str(text, PROFILE_LIMITS.country);
        if (COUNTRY_CODE.test(code) && v && Object.keys(countries).length < MAX_COUNTRIES) countries[code] = v;
    }
    if (Object.keys(countries).length) out.countries = countries;
    for (const [k, max] of [["greetings", PROFILE_LIMITS.greeting], ["reminders", PROFILE_LIMITS.reminder]] as const) {
        const raw = src[k] && typeof src[k] === "object" ? (src[k] as Record<string, unknown>) : {};
        const m: Record<string, string> = {};
        for (const [code, text] of Object.entries(raw)) {
            const v = str(text, max);
            if (COUNTRY_CODE.test(code) && v && Object.keys(m).length < MAX_COUNTRIES) m[code] = v;
        }
        if (Object.keys(m).length) out[k] = m;
    }
    const tags = sanitizeCustomTags(src.custom_tags);
    if (tags.length) out.custom_tags = tags;
    return out;
}

// ─── Hồ sơ khuôn cũ 17 ô (20/12/2026) ────────────────────────────────

export const LEGACY_FIELDS = [
    { id: "name", label: "Tên gọi với khách" },
    { id: "aliases", label: "Tên khác / từ khoá khách hay gọi" },
    { id: "description", label: "Mô tả" },
    { id: "includes", label: "Trong hộp có gì" },
    { id: "material", label: "Chất liệu / thành phần" },
    { id: "size", label: "Kích thước / khối lượng / dung tích" },
    { id: "colors", label: "Màu / phân loại" },
    { id: "benefits", label: "Công dụng / điểm nổi bật" },
    { id: "usage", label: "Cách dùng" },
    { id: "care", label: "Bảo quản" },
    { id: "audience", label: "Hợp với ai" },
    { id: "cautions", label: "Lưu ý / ai không nên dùng" },
    { id: "pricing", label: "Giá combo từng nước" },
    { id: "shipping", label: "Giao hàng, thanh toán, đổi trả" },
    { id: "faq", label: "Khách hay hỏi" },
    { id: "forbidden", label: "AI không được nói" },
    { id: "evidence", label: "Bằng chứng (nội bộ, AI không thấy)" },
] as const;
export type LegacyFieldId = (typeof LEGACY_FIELDS)[number]["id"];
export type LegacyInfo = Partial<Record<LegacyFieldId, string>>;

/** Mục của ô nội dung chung, theo thứ tự, lấy từ ô cũ. Giá + giao hàng xếp riêng (fromLegacy). */
const LEGACY_SECTIONS: [LegacyFieldId, string][] = [
    ["description", "Mô tả"], ["includes", "Trong hộp có gì"], ["material", "Chất liệu / thành phần"],
    ["size", "Kích thước / khối lượng / dung tích"], ["colors", "Màu / phân loại"], ["benefits", "Công dụng / điểm nổi bật"],
    ["usage", "Cách dùng"], ["care", "Bảo quản"], ["audience", "Hợp với ai"], ["cautions", "Lưu ý / ai không nên dùng"],
    ["faq", "Khách hay hỏi"], ["forbidden", "KHÔNG ĐƯỢC NÓI"],
];
const V2_KEYS = ["content", "countries", "camp_names", "custom_tags", "greetings", "reminders"];

export function sanitizeLegacy(raw: unknown): LegacyInfo {
    const src = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const out: LegacyInfo = {};
    for (const f of LEGACY_FIELDS) {
        const v = str(src[f.id], 3000);
        if (v) out[f.id] = v;
    }
    return out;
}

/** Khuôn cũ: không có ô nào của khuôn mới, có ít nhất một ô nội dung cũ. */
export function isLegacyInfo(raw: unknown): boolean {
    if (!raw || typeof raw !== "object") return false;
    const o = raw as Record<string, unknown>;
    if (V2_KEYS.some((k) => k in o)) return false;
    return LEGACY_FIELDS.some((f) => f.id !== "name" && f.id !== "aliases" && f.id !== "evidence" && typeof o[f.id] === "string" && !!(o[f.id] as string).trim());
}

/** Nước được gọi tên trong đoạn chữ (so không dấu, nguyên chữ). */
export function countriesIn(text: string, countries: ProfileCountry[]): string[] {
    const t = ` ${foldVi(text).replace(/[^a-z0-9]+/g, " ")} `;
    return countries.filter((c) => c.names.some((n) => {
        const f = foldVi(n).replace(/[^a-z0-9]+/g, " ").trim();
        return f && t.includes(` ${f} `);
    })).map((c) => c.code);
}

/**
 * 17 ô cũ → khuôn mới. Dòng giá / giao hàng mở đầu bằng tên nước ("Nhật: …", "Đài Loan, Singapore: …") về phần riêng các nước đó;
 * món chỉ bán một nước (khoá "VN:…", "AE:…") thì mọi dòng về nước đó. Dòng không nhắc nước nào → phần chung. Dòng nhắc nước giữa câu
 * (không mở đầu bằng tên nước) → phần chung + `unsure` để người duyệt xem lại.
 */
export function fromLegacy(legacy: LegacyInfo, opts: { countries: ProfileCountry[]; only?: string | null }): { info: ProfileInfo; unsure: string[] } {
    const sections: string[] = [];
    const add = (title: string, body?: string) => { if (body && body.trim()) sections.push(`## ${title}\n${body.trim()}`); };
    for (const [id, title] of LEGACY_SECTIONS.slice(0, -2)) add(title, legacy[id]);

    const byCountry = new Map<string, string[]>();
    const push = (code: string, line: string) => byCountry.set(code, [...(byCountry.get(code) || []), line]);
    const unsure: string[] = [];
    for (const [id, title] of [["pricing", "Giá"], ["shipping", "Giao hàng, thanh toán, đổi trả"]] as const) {
        const shared: string[] = [];
        for (const line of String(legacy[id] || "").split("\n").map((x) => x.trim()).filter(Boolean)) {
            if (opts.only) { push(opts.only, line); continue; }
            const pre = line.match(/^([^:\n]{1,40}):/);
            const named = pre ? countriesIn(pre[1], opts.countries) : [];
            if (named.length) { for (const c of named) push(c, line); continue; }
            if (countriesIn(line, opts.countries).length) unsure.push(line);
            shared.push(line);
        }
        add(title, shared.join("\n"));
    }
    for (const [id, title] of LEGACY_SECTIONS.slice(-2)) add(title, legacy[id]);

    const info = sanitizeInfo({
        name: legacy.name, aliases: legacy.aliases, evidence: legacy.evidence, content: sections.join("\n\n"),
        countries: Object.fromEntries([...byCountry].map(([c, lines]) => [c, lines.join("\n")])),
    });
    return { info, unsure };
}

/** Hồ sơ đọc từ kho / bản nháp soạn sẵn → khuôn mới. legacy = bản 17 ô gốc khi hồ sơ còn khuôn cũ. */
export function normalizeInfo(raw: unknown, opts: { countries: ProfileCountry[]; only?: string | null }): { info: ProfileInfo; legacy: LegacyInfo | null; unsure: string[] } {
    if (!isLegacyInfo(raw)) return { info: sanitizeInfo(raw), legacy: null, unsure: [] };
    const legacy = sanitizeLegacy(raw);
    return { ...fromLegacy(legacy, opts), legacy };
}

// ─── Đủ chưa, duyệt được chưa ────────────────────────────────────────

/** Mục đã điền / tổng mục: tên, nội dung chung, phần riêng mỗi nước đang bán món này. */
export function completeness(info: ProfileInfo, selling: string[] = []): { filled: number; total: number; missing: string[] } {
    const items = [
        { label: "Tên gọi với khách", ok: !!info.name },
        { label: "Nội dung chung", ok: splitSections(info.content || "").length > 0 },
        ...[...new Set(selling)].map((c) => ({ label: `Phần riêng ${c}`, ok: !!info.countries?.[c] })),
    ];
    const missing = items.filter((x) => !x.ok).map((x) => x.label);
    return { filled: items.length - missing.length, total: items.length, missing };
}

const NOT_PLATED = /\b(not|never)\s+(gold[- ]?)?plated|không (phải )?(vàng )?(xi )?mạ/i;
const GOLD_PURITY = /\b(9|10|14|18|21|22|24)\s*k(t|arat)?\b|\bau\s?\d{3}\b/i;
const GOLD_REAL = /\b(real|genuine|authentic|solid|pure|legit)\b[^.\n]{0,20}\bgold\b|vàng (thật|nguyên chất|tây)|\bpawn|cầm (đồ|được|vàng)/i;
const PLATED = /\bplated\b|\btone\b|mạ|\bmàu vàng\b/i;
const MEDICAL = /\b(cures?|heals?|healing|treats?|treatment)\b|chữa|điều trị|đặc trị|khỏi bệnh|trị (mụn|bệnh|dứt|tận gốc|sâu răng)/i;
const NEGATED = /không (phải|chữa|điều trị|thay|dùng để|được|nói|khẳng định|hứa)|đừng |cấm |\bnot\b|\bdon'?t\b/i;

/**
 * Câu nói mạnh cần người duyệt soát kỹ (vàng thật / tuổi vàng / cầm được; chữa bệnh) — chỉ cảnh báo. Xét tên, nội dung chung
 * (trừ mục "KHÔNG ĐƯỢC NÓI") và phần riêng từng nước; không xét tên trong camp / từ khoá (không nói với khách) và bằng chứng.
 */
export function riskyClaims(info: ProfileInfo): { field: string; text: string; kind: "gold" | "medical" }[] {
    const sources: { field: string; text: string }[] = [];
    if (info.name) sources.push({ field: "Tên gọi", text: info.name });
    for (const s of splitSections(info.content || "")) {
        if (!isForbiddenTitle(s.title)) sources.push({ field: s.title ? `Nội dung chung · ${s.title}` : "Nội dung chung", text: s.body });
    }
    for (const [code, text] of Object.entries(info.countries || {})) sources.push({ field: `Riêng ${code}`, text });
    for (const [code, text] of Object.entries(info.greetings || {})) sources.push({ field: `Tin chào ${code}`, text });
    for (const [code, text] of Object.entries(info.reminders || {})) sources.push({ field: `Tin nhắc ${code}`, text });
    const out: { field: string; text: string; kind: "gold" | "medical" }[] = [];
    for (const src of sources) {
        for (const line of src.text.split(/\n|(?<=[.!?])\s+/)) {
            const text = line.trim();
            if (!text) continue;
            const notPlated = NOT_PLATED.test(text);
            const gold = notPlated || ((GOLD_PURITY.test(text) || GOLD_REAL.test(text)) && !PLATED.test(text) && !NEGATED.test(text));
            if (gold) out.push({ field: src.field, text: text.slice(0, 160), kind: "gold" });
            else if (MEDICAL.test(text) && !NEGATED.test(text)) out.push({ field: src.field, text: text.slice(0, 160), kind: "medical" });
        }
    }
    return out;
}

/**
 * Duyệt được chưa: cần tên, nội dung chung. Trả các lý do chưa được. Câu nói mạnh (`riskyClaims`) chỉ CẢNH BÁO trên màn hồ sơ,
 * không chặn duyệt — Tuân bỏ bắt buộc ô Bằng chứng 21/12/2026; chỉ giám đốc duyệt, người duyệt chịu trách nhiệm câu đó.
 */
export function approvalErrors(info: ProfileInfo): string[] {
    const errs: string[] = [];
    if (!info.name) errs.push("Chưa có tên gọi với khách");
    if (!splitSections(info.content || "").length) errs.push("Chưa có nội dung chung");
    return errs;
}

/**
 * Hồ sơ → chữ đưa cho AI (không kèm bằng chứng, tên trong camp, từ khoá). Thứ tự: điều cấm nói → phần riêng nước → nội dung chung,
 * vì hồ sơ dài bị cắt ĐUÔI khi đưa vào prompt (PROFILE_AI_CHARS). country: chỉ phần của nước đó; bỏ trống: mọi nước, ghi mã nước
 * (để chép / xem lại, không đưa AI).
 */
export function renderProfile(info: ProfileInfo, country?: string): string {
    const secs = splitSections(info.content || "");
    const out: string[] = [];
    const forbidden = secs.filter((s) => isForbiddenTitle(s.title)).map((s) => s.body);
    // Luôn MỘT dòng: khâu soát câu trả lời bỏ đúng dòng này khỏi phần căn cứ (ai-chatbot/text.ts → groundingText) — nhiều dòng thì
    // các dòng dưới tiêu đề vẫn bị tính là căn cứ, câu "vàng 18K" lọt soát (gộp với Chatbot Sỹ Anh 26/12/2026).
    if (forbidden.length) out.push(`KHÔNG ĐƯỢC NÓI VỚI KHÁCH: ${forbidden.join("; ").replace(/\s*\n+\s*/g, "; ")}`);
    for (const [code, text] of Object.entries(info.countries || {})) {
        if (country === undefined) out.push(`RIÊNG ${code}:\n${text}`);
        else if (code === country) out.push(`RIÊNG NƯỚC KHÁCH ĐANG Ở (thắng phần chung khi khác nhau):\n${text}`);
    }
    for (const s of secs) if (!isForbiddenTitle(s.title)) out.push(s.title ? `${s.title}:\n${s.body}` : s.body);
    return out.join("\n\n");
}

/**
 * Chữ đưa AI khi chat theo MỘT món (21/12/2026, luồng chat theo camp): tên món + hồ sơ của nước khách + nội dung riêng của camp
 * (giá khuyến mãi — thắng giá chung). Tin chào / tin nhắc / bằng chứng / tên trong camp không vào.
 */
export function focusKnowledge(info: ProfileInfo, country: string | null, campNote = ""): string {
    const out = [`SẢN PHẨM KHÁCH ĐANG HỎI: ${info.name || "(chưa đặt tên)"} — khách đến từ quảng cáo của món này, CHỈ tư vấn món này.`,
        renderProfile(info, country || "")];
    if (campNote.trim()) out.push(`RIÊNG CAMP KHÁCH BẤM VÀO (thắng giá chung và phần riêng nước khi khác nhau):\n${campNote.trim()}`);
    return out.filter(Boolean).join("\n\n");
}

// ─── Tag ảnh (21/12/2026) ────────────────────────────────────────────
// Một ảnh nhiều tag. Lưu dạng chữ: tag có sẵn = id ("greeting"); mẫu = "variant:<tên mẫu>"; tag tự đặt = "custom:<tên>" (câu "gửi khi
// nào" nằm ở info.custom_tags). Khi nào gửi ảnh theo tag là việc của luồng chat (bước sau) — ở đây chỉ nhập.

export const IMAGE_TAGS = [
    { id: "greeting", label: "Chào hàng", when: "Gửi cùng lời chào đầu tiên", main: true },
    { id: "price", label: "Báo giá", when: "Khách hỏi giá — gửi kèm câu báo giá", main: true },
    { id: "variant", label: "Mẫu", when: "Khách hỏi hoặc chọn đúng mẫu này", main: true },
    { id: "feedback", label: "Feedback", when: "Khách cần thêm tin tưởng, hỏi hàng có tốt không", main: true },
    { id: "certificate", label: "Giấy chứng nhận", when: "Khách hỏi giấy tờ, chất lượng", main: true },
    { id: "all_variants", label: "Tất cả mẫu", when: "Khách muốn xem hết các mẫu để chọn", main: false },
    { id: "closeup", label: "Cận cảnh", when: "Khách muốn nhìn rõ chi tiết", main: false },
    { id: "size", label: "Kích thước", when: "Khách hỏi to nhỏ, dài bao nhiêu, đeo lên trông thế nào", main: false },
    { id: "box", label: "Hộp", when: "Khách hỏi đóng gói, mua làm quà", main: false },
    { id: "reminder", label: "Nhắc khách", when: "Gửi kèm tin nhắc khách chưa chốt", main: false },
] as const;
const BUILTIN = new Set<string>(IMAGE_TAGS.filter((t) => t.id !== "variant").map((t) => t.id));
const MAX_IMAGE_TAGS = 12;

/** Tag hợp lệ, bỏ trùng (mẫu / tag tự đặt so không dấu). */
export function sanitizeImageTags(raw: unknown): string[] {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const t of Array.isArray(raw) ? raw : []) {
        if (typeof t !== "string") continue;
        const m = t.match(/^(variant|custom):([\s\S]+)$/);
        const tag = m ? `${m[1]}:${m[2].replace(/\s+/g, " ").trim().slice(0, TAG_NAME)}` : t.trim();
        if (m ? !m[2].trim() : !BUILTIN.has(tag)) continue;
        const k = foldVi(tag);
        if (seen.has(k)) continue;
        seen.add(k);
        out.push(tag);
        if (out.length >= MAX_IMAGE_TAGS) break;
    }
    return out;
}

/** Chữ hiện của một tag: "variant:Tháng 9" → "Mẫu · Tháng 9", "custom:Bảng size" → "Bảng size". */
export function imageTagLabel(tag: string): string {
    if (tag.startsWith("variant:")) return `Mẫu · ${tag.slice(8)}`;
    if (tag.startsWith("custom:")) return tag.slice(7);
    return IMAGE_TAGS.find((t) => t.id === tag)?.label || tag;
}

/** Cột kind cũ của ai_kb_images (đường gửi ảnh hiện tại đọc cột này): có tag feedback → ảnh phản hồi. */
export const imageKindOf = (tags: string[]): "product" | "feedback" => (tags.includes("feedback") ? "feedback" : "product");
