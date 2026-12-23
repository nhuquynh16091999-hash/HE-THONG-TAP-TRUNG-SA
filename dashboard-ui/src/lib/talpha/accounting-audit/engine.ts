// MỘT LƯỢT SOÁT KẾ TOÁN: đọc JSON các màn Kế toán + Sổ đơn (2 route một lúc như bộ cảnh báo) → soát (audit.ts) → AI viết tóm
// tắt, hỏng thì bản dựng bằng luật → ghi sổ → một dòng ở 🔔 Thông báo.
import { RULES } from "@/lib/talpha/rules";
import { todayVn } from "@/lib/talpha/order-ledger";
import { parseJsonLoose } from "@/lib/talpha/advisor/brief";
import { askAdvisorModel } from "@/lib/talpha/advisor/llm";
import { activeMarkets, fetchPaths } from "@/lib/talpha/risk/engine";
import { publishExternal } from "@/lib/talpha/risk/store";
import { auditAccounting, auditSourcePaths } from "./audit";
import { resolveAuditConfig } from "./config";
import { AUDIT_SYSTEM_PROMPT, acceptAiSummary, auditUserPrompt, ruleSummary } from "./summary";
import type { AuditRun } from "./status";
import { saveRun } from "./store";

let inFlight: Promise<AuditRun> | null = null;
export const isAuditing = () => !!inFlight;

/** Đang có lượt chạy thì trả chung kết quả lượt đó. */
export function runAudit(by: string): Promise<AuditRun> {
    if (inFlight) return inFlight;
    inFlight = audit(by).finally(() => { inFlight = null; });
    return inFlight;
}

async function audit(by: string): Promise<AuditRun> {
    const t0 = Date.now(), today = todayVn(), markets = activeMarkets();
    const sources = await fetchPaths(auditSourcePaths(today, markets));
    if (!Object.values(sources).some((s) => s?.ok)) throw new Error("Không đọc được màn nào để soát");
    const result = auditAccounting(sources, resolveAuditConfig((RULES as unknown as { accounting_audit?: unknown }).accounting_audit), { today, markets });
    const notes: string[] = [];
    if (result.missing_sources.length) notes.push(`Không đọc được ${result.missing_sources.length} màn nên phần đó chưa soát: ${result.missing_sources.join(", ")}.`);

    let summary = ruleSummary(result);
    if (result.findings.length) {
        const ai = await askAdvisorModel(AUDIT_SYSTEM_PROMPT, auditUserPrompt(result));
        const accepted = ai.ok ? acceptAiSummary(parseJsonLoose(ai.text), result) : null;
        if (accepted) summary = accepted;
        else notes.push(ai.ok ? "Bản AI tóm tắt có số không khớp danh sách lỗi nên đã bỏ." : `AI không tóm tắt được: ${ai.error}`);
    }
    const run: AuditRun = { at: new Date().toISOString(), by, ms: Date.now() - t0, summary, note: notes.join(" "), result };
    await saveRun(run);

    const critical = result.findings.filter((f) => f.severity === "critical");
    await publishExternal("accounting", critical.length ? {
        key: "accounting:summary", severity: "warning", title: `Agent kế toán: ${critical.length} lỗi nguy cấp cần xem`,
        detail: critical.slice(0, 4).map((f) => f.title).join(" · ") + (critical.length > 4 ? ` … (+${critical.length - 4})` : ""),
        action: "Mở Sổ tay quản lí → Agent kế toán xem từng lỗi.", tab: "accounting-audit",
    } : null).catch((e) => console.error("accounting-audit: không ghi được thông báo:", e));
    return run;
}
