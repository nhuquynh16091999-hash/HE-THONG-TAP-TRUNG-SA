// Đoạn tóm tắt đầu báo cáo của Agent kế toán — THUẦN. AI chỉ viết lại điều bộ soát đã tìm thấy: con số nào không có trong
// danh sách lỗi thì bỏ cả đoạn, dùng bản dựng bằng luật. AI không bao giờ tự thêm lỗi.
import type { AuditFinding, AuditResult } from "./audit";
import { vnd } from "../risk/format";

export type AuditSummary = { source: "ai" | "rule"; text: string; first: string[] };

export function ruleSummary(r: AuditResult): AuditSummary {
    const n = (s: AuditFinding["severity"]) => r.findings.filter((f) => f.severity === s).length;
    if (!r.findings.length) return { source: "rule", text: "Không thấy lỗi nào trong phần kế toán.", first: [] };
    return {
        source: "rule",
        text: `Tìm thấy ${r.findings.length} việc: ${n("critical")} nguy cấp, ${n("warning")} cần xử lý, ${n("info")} để biết.`,
        // Mỗi loại lỗi một dòng — ba nước cùng thiếu sao kê thì không chiếm hết ba dòng.
        first: r.findings.filter((f, i, all) => all.findIndex((x) => x.id.split(":")[0] === f.id.split(":")[0]) === i).slice(0, 3).map((f) => `${f.title}. ${f.action}`),
    };
}

export const AUDIT_SYSTEM_PROMPT = `Bạn là kế toán trưởng của một công ty bán hàng COD nhiều nước. Bộ soát đã đối chiếu số và đưa cho bạn danh sách lỗi (JSON). Viết tóm tắt cho giám đốc.

Luật:
- CHỈ dùng số có trong danh sách, chép đúng như đã ghi. KHÔNG cộng trừ, KHÔNG làm tròn lại, KHÔNG cộng dồn tiền của nhiều lỗi (cùng một khoản có thể nằm ở nhiều lỗi).
- KHÔNG thêm lỗi mới, KHÔNG đoán nguyên nhân ngoài điều đã ghi.
- Lỗi làm các con số khác sai theo (đọc sai sao kê, thiếu giá vốn) nói trước, rồi tới tiền phải đòi.
- Tiếng Việt thường ngày, câu ngắn, gọi nước bằng tên. Không nhắc JSON hay tên trường.

Trả về DUY NHẤT JSON: {"tom_tat": "2–4 câu: phần kế toán đang sai ở đâu, tiền nào đáng lo nhất", "lam_truoc": ["đúng 3 việc nên làm trước, mỗi việc một câu"]}`;

export const auditUserPrompt = (r: AuditResult) =>
    JSON.stringify(r.findings.map((f) => ({ muc: f.severity === "critical" ? "nguy cấp" : f.severity === "warning" ? "cần xử lý" : "để biết", loi: f.title, chi_tiet: f.detail, viec: f.action, tien: f.money_vnd ? vnd(f.money_vnd) : undefined })));

const numbersIn = (s: string) => (s.match(/\d+(?:[.,/]\d+)*/g) || []);

/** Làm sạch bản AI viết; thiếu ô hoặc có con số lạ → null (dùng bản dựng bằng luật). */
export function acceptAiSummary(raw: unknown, r: AuditResult): AuditSummary | null {
    const o = raw as { tom_tat?: unknown; lam_truoc?: unknown } | null;
    const text = typeof o?.tom_tat === "string" ? o.tom_tat.trim().slice(0, 900) : "";
    const first = Array.isArray(o?.lam_truoc) ? o!.lam_truoc.filter((x): x is string => typeof x === "string" && !!x.trim()).map((x) => x.trim().slice(0, 300)).slice(0, 3) : [];
    if (!text || !first.length) return null;
    const known = new Set(numbersIn(auditUserPrompt(r)));
    const ownCount = String(r.findings.length);
    const unknown = numbersIn([text, ...first].join(" ")).filter((n) => !known.has(n) && n !== ownCount && !(/^\d$/.test(n)));
    return unknown.length ? null : { source: "ai", text, first };
}
