// So lượt mới nhất với lượt trước — THUẦN: lỗi nào mới, lỗi nào đã hết, lỗi nào người dùng đã đánh dấu xử lý.
import type { AuditFinding, AuditResult } from "./audit";
import type { AuditSummary } from "./summary";

export type AuditRun = { at: string; by: string; ms: number; summary: AuditSummary; note: string; result: AuditResult };
export type HandledMark = { at: string; by: string; title: string };
export type FindingView = AuditFinding & { is_new: boolean; handled: HandledMark | null };

export function withStatus(runs: AuditRun[], handled: Record<string, HandledMark>) {
    const run = runs[0] || null;
    if (!run) return { run: null, findings: [] as FindingView[], cleared: [] as string[], history: [] as { at: string; total: number; critical: number }[] };
    // So với lượt gần nhất của NGÀY TRƯỚC — bấm soát lại vài lần trong ngày không làm mất chữ "mới".
    const previous = runs.find((r) => r.at.slice(0, 10) < run.at.slice(0, 10)) || runs[1];
    const before = new Set((previous?.result.findings || []).map((f) => f.id));
    const now = new Set(run.result.findings.map((f) => f.id));
    return {
        run,
        findings: run.result.findings.map((f): FindingView => ({
            ...f, is_new: !!previous && !before.has(f.id),
            // Đánh dấu theo CÂU LỖI: số đổi (thêm đơn, thêm kỳ) thì lỗi hiện lại để xem tiếp.
            handled: handled[f.id]?.title === f.title ? handled[f.id] : null,
        })),
        cleared: (previous?.result.findings || []).filter((f) => !now.has(f.id)).map((f) => f.title),
        history: runs.map((r) => ({ at: r.at, total: r.result.findings.length, critical: r.result.findings.filter((f) => f.severity === "critical").length })),
    };
}
