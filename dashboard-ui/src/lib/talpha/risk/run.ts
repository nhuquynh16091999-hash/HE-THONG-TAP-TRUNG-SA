// Chạy mọi agent trên một bộ nguồn đã nạp — THUẦN (không gọi mạng, không đụng kho) để test được và để chạy thử
// trên JSON chép từ máy chủ. Một agent hỏng không kéo agent khác: lỗi thành một dòng cảnh báo của agent Hệ thống.
import type { AgentContext, AgentId, Finding, Sources } from "./types";
import { AGENT_LABEL, SEVERITY_RANK } from "./types";
import type { RiskConfig } from "./config";
import { AGENTS } from "./agents";
import { listSome } from "./format";

export type AgentRun = {
    id: AgentId;
    found: number;
    /** Nguồn agent này đọc mà lượt này không nạp được — cảnh báo đang mở của agent được GIỮ NGUYÊN, không tự đóng. */
    failed_sources: string[];
    error: string | null;
};
export type RunResult = { findings: Finding[]; agents: AgentRun[] };

const reads = (prefixes: string[], key: string) => prefixes.some((p) => (p.endsWith("_") ? key.startsWith(p) : key === p));

export function runAgents(sources: Sources, cfg: RiskConfig, ctx: AgentContext): RunResult {
    const findings: Finding[] = [];
    const agents: AgentRun[] = [];
    const failedKeys = Object.entries(sources).filter(([, s]) => !s || !s.ok).map(([k]) => k);

    for (const agent of AGENTS) {
        const failed = failedKeys.filter((k) => reads(agent.reads, k));
        let found: Finding[] = [];
        let error: string | null = null;
        try {
            found = agent.run(sources, cfg, ctx);
        } catch (e) {
            error = String((e as Error)?.message || e).slice(0, 300);
        }
        findings.push(...found);
        agents.push({ id: agent.id, found: found.length, failed_sources: failed, error });
        if (error) {
            findings.push({
                key: `system:agent-error:${agent.id}`, agent: "system", severity: "warning", market: null,
                title: `Agent ${AGENT_LABEL[agent.id]} gặp lỗi khi soát`,
                detail: `Lượt quét này agent dừng giữa chừng (${error}) — rủi ro mảng ${AGENT_LABEL[agent.id]} có thể đang không được báo.`,
                action: "Báo kỹ thuật kèm dòng lỗi này.",
            });
        }
    }

    if (failedKeys.length) {
        const blind = agents.filter((a) => a.failed_sources.length).map((a) => AGENT_LABEL[a.id]);
        findings.push({
            key: "system:sources-unreadable", agent: "system", severity: failedKeys.length >= 5 ? "critical" : "warning", market: null,
            title: `${failedKeys.length} màn số liệu không đọc được ở lượt quét này`,
            detail: `${listSome(failedKeys.map((k) => `${sources[k]?.path || k} (${sources[k]?.error || `HTTP ${sources[k]?.status ?? "?"}`})`), 4)}. Agent bị che mắt một phần: ${blind.join(", ") || "—"}.`,
            action: "Mở màn tương ứng xem có báo lỗi không; thường là kho số / POS / Google Sheet tạm không trả lời.",
        });
    }

    // Trùng khoá (không nên có) → giữ dòng nặng hơn.
    const byKey = new Map<string, Finding>();
    for (const f of findings) {
        const old = byKey.get(f.key);
        if (!old || SEVERITY_RANK[f.severity] > SEVERITY_RANK[old.severity]) byKey.set(f.key, f);
    }
    return { findings: sortFindings([...byKey.values()]), agents };
}

/** Nặng trước; cùng mức thì tiền đang rủi ro nhiều trước. */
export function sortFindings<T extends { severity: Finding["severity"]; money_vnd?: number | null }>(list: T[]): T[] {
    return [...list].sort((a, b) =>
        SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || (Number(b.money_vnd) || 0) - (Number(a.money_vnd) || 0));
}

/** Agent nào soát ĐỦ nguồn ở lượt này — chỉ cảnh báo của các agent đó mới được tự đóng khi không còn thấy. */
export function completeAgents(agents: AgentRun[]): AgentId[] {
    return agents.filter((a) => !a.error && a.failed_sources.length === 0).map((a) => a.id);
}
