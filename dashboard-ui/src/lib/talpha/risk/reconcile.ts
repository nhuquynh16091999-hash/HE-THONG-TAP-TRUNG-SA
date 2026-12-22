// Sổ cảnh báo qua các lượt quét — phần THUẦN: một cảnh báo vừa tìm thấy thì ghi đè lên dòng cũ thế nào.
import type { Severity } from "./types";
import { SEVERITY_RANK } from "./types";

export type ExistingAlert = { key: string; status: string; severity: string; ack_at: string | null };
export type UpsertPlan = {
    /** Đợt mới: chưa từng có, hoặc đã đóng nay quay lại → tính lại "từ lúc nào", đếm lại số lượt. */
    reopen: boolean;
    /** Bỏ dấu "Đã nắm": đợt mới, hoặc rủi ro nặng lên một mức. */
    clear_ack: boolean;
};

export function planUpsert(existing: ExistingAlert | undefined, severity: Severity): UpsertPlan {
    if (!existing || existing.status !== "open") return { reopen: true, clear_ack: true };
    const before = SEVERITY_RANK[existing.severity as Severity] || 0;
    return { reopen: false, clear_ack: SEVERITY_RANK[severity] > before };
}

/** Khoá đang mở mà lượt này không còn thấy — chỉ đóng của agent đã soát ĐỦ nguồn (agent bị che mắt thì giữ nguyên). */
export function keysToResolve(
    open: { key: string; agent: string }[], foundKeys: Set<string>, completeAgentIds: string[],
): string[] {
    const complete = new Set(completeAgentIds);
    return open.filter((r) => !foundKeys.has(r.key) && complete.has(r.agent)).map((r) => r.key);
}
