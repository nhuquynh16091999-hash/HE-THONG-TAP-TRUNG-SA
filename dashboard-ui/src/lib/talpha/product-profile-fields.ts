// Các ô của hồ sơ sản phẩm + luật duyệt — THUẦN, dùng cả ở trình duyệt (không import rules.ts vì file đó đọc ổ đĩa).
export const PROFILE_FIELDS = [
    { id: "name", label: "Tên gọi với khách", hint: "Tên khách hiểu, không phải mã kho", max: 200, core: true },
    { id: "aliases", label: "Tên khác / từ khoá khách hay gọi", hint: "Cách nhau bằng dấu phẩy, ghi cả tiếng Anh, Tagalog, Indonesia", max: 600, core: false },
    { id: "description", label: "Mô tả", hint: "Món này là gì, trông thế nào", max: 2000, core: true },
    { id: "includes", label: "Trong hộp có gì", hint: "1 dây chuyền + 1 đôi bông tai + hộp", max: 600, core: true },
    { id: "material", label: "Chất liệu / thành phần", hint: "Ghi đúng như nhà cung cấp hoặc bao bì", max: 1000, core: true },
    { id: "size", label: "Kích thước / khối lượng / dung tích", hint: "", max: 600, core: true },
    { id: "colors", label: "Màu / phân loại", hint: "", max: 400, core: false },
    { id: "benefits", label: "Công dụng / điểm nổi bật", hint: "", max: 1500, core: true },
    { id: "usage", label: "Cách dùng", hint: "", max: 2000, core: true },
    { id: "care", label: "Bảo quản", hint: "", max: 800, core: false },
    { id: "audience", label: "Hợp với ai", hint: "", max: 500, core: false },
    { id: "cautions", label: "Lưu ý / ai không nên dùng", hint: "", max: 1000, core: false },
    { id: "pricing", label: "Giá combo từng nước", hint: "Mỗi dòng một combo, ghi rõ nước", max: 1500, core: true },
    { id: "shipping", label: "Giao hàng, thanh toán, đổi trả", hint: "", max: 1000, core: true },
    { id: "faq", label: "Khách hay hỏi", hint: "H: … rồi xuống dòng Đ: …", max: 3000, core: true },
    { id: "forbidden", label: "AI không được nói", hint: "", max: 1000, core: false },
    { id: "evidence", label: "Bằng chứng (nội bộ, AI không thấy)", hint: "Giấy kiểm định, phiếu công bố, link hoá đơn nhà cung cấp…", max: 1000, core: false },
] as const;
export type ProfileFieldId = (typeof PROFILE_FIELDS)[number]["id"];
export type ProfileInfo = Partial<Record<ProfileFieldId, string>>;

export function sanitizeInfo(raw: unknown): ProfileInfo {
    const src = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const out: ProfileInfo = {};
    for (const f of PROFILE_FIELDS) {
        const v = typeof src[f.id] === "string" ? (src[f.id] as string).replace(/\r\n/g, "\n").trim().slice(0, f.max) : "";
        if (v) out[f.id] = v;
    }
    return out;
}

/** Các ô chính đã điền / tổng ô chính (phần trăm hồ sơ trên danh sách). */
export function completeness(info: ProfileInfo): { filled: number; total: number; missing: string[] } {
    const core = PROFILE_FIELDS.filter((f) => f.core);
    const missing = core.filter((f) => !info[f.id]).map((f) => f.label);
    return { filled: core.length - missing.length, total: core.length, missing };
}

const NOT_PLATED = /\b(not|never)\s+(gold[- ]?)?plated|không (phải )?(vàng )?(xi )?mạ/i;
const GOLD_PURITY = /\b(9|10|14|18|21|22|24)\s*k(t|arat)?\b|\bau\s?\d{3}\b/i;
const GOLD_REAL = /\b(real|genuine|authentic|solid|pure|legit)\b[^.\n]{0,20}\bgold\b|vàng (thật|nguyên chất|tây)|\bpawn|cầm (đồ|được|vàng)/i;
const PLATED = /\bplated\b|\btone\b|mạ|\bmàu vàng\b/i;
const MEDICAL = /\b(cures?|heals?|healing|treats?|treatment)\b|chữa|điều trị|đặc trị|khỏi bệnh|trị (mụn|bệnh|dứt|tận gốc|sâu răng)/i;
const NEGATED = /không (phải|chữa|điều trị|thay|dùng để)|\bnot\b/i;

/** Câu nói quá phải có bằng chứng mới được đưa cho AI (vàng thật / tuổi vàng / cầm được; chữa bệnh). Bỏ ô "AI không được nói". */
export function riskyClaims(info: ProfileInfo): { field: string; text: string; kind: "gold" | "medical" }[] {
    const out: { field: string; text: string; kind: "gold" | "medical" }[] = [];
    for (const f of PROFILE_FIELDS) {
        if (f.id === "forbidden" || f.id === "evidence") continue;
        for (const line of String(info[f.id] || "").split(/\n|(?<=[.!?])\s+/)) {
            const text = line.trim();
            if (!text) continue;
            const notPlated = NOT_PLATED.test(text);
            const gold = notPlated || ((GOLD_PURITY.test(text) || GOLD_REAL.test(text)) && !PLATED.test(text) && !NEGATED.test(text));
            if (gold) out.push({ field: f.label, text: text.slice(0, 160), kind: "gold" });
            else if (MEDICAL.test(text) && !NEGATED.test(text)) out.push({ field: f.label, text: text.slice(0, 160), kind: "medical" });
        }
    }
    return out;
}

/** Duyệt được chưa: cần tên, mô tả; câu nói quá cần ô Bằng chứng. Trả các lý do chưa được. */
export function approvalErrors(info: ProfileInfo): string[] {
    const errs: string[] = [];
    if (!info.name) errs.push("Chưa có tên gọi với khách");
    if (!info.description) errs.push("Chưa có mô tả");
    const risky = riskyClaims(info);
    if (risky.length && (info.evidence || "").length < 10) {
        errs.push(`Có ${risky.length} câu cần bằng chứng (vàng thật, cầm được, chữa bệnh): điền ô Bằng chứng, hoặc sửa lại câu đó`);
    }
    return errs;
}

/** Hồ sơ → chữ đưa cho AI (không kèm ô Bằng chứng). Điều cấm nói đứng ĐẦU: hồ sơ dài bị cắt đuôi khi đưa vào prompt. */
export function renderProfile(info: ProfileInfo): string {
    const lines = PROFILE_FIELDS.filter((f) => f.id !== "evidence" && f.id !== "name" && f.id !== "forbidden" && info[f.id]).map((f) => `${f.label}: ${info[f.id]}`);
    // Luôn MỘT dòng: khâu soát câu trả lời bỏ đúng dòng này khỏi phần căn cứ (ai-chatbot/text.ts → groundingText).
    if (info.forbidden) lines.unshift(`KHÔNG ĐƯỢC NÓI VỚI KHÁCH: ${info.forbidden.replace(/\s*\n+\s*/g, "; ")}`);
    return lines.join("\n");
}
