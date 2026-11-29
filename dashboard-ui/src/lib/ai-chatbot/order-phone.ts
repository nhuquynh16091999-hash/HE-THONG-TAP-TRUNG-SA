// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — LÊN ĐƠN: SĐT (THUẦN, có test — tách khỏi order-rules.ts 29/11/2026). Lấy SĐT từ chữ khách bằng CODE (SĐT không gửi cho
// AI), chuẩn theo nước, che SĐT trước khi đưa AI. order-rules.ts re-export các hàm này — nơi khác import từ đó như cũ.
// ═══════════════════════════════════════════════════════════════════
import type { CountryRule } from "./order-rules";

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
