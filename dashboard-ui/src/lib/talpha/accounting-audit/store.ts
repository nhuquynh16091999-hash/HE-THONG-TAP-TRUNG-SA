// Sổ của Agent kế toán — một dòng `accounting_audit` trong app_documents: các lượt soát gần nhất + lỗi đã đánh dấu xử lý.
import { readStoreFresh, updateStore } from "@/lib/talpha/store";
import { withStatus, type AuditRun, type HandledMark } from "./status";

type AuditStore = { runs: AuditRun[]; handled: Record<string, HandledMark> };

const STORE = "accounting_audit";
const KEEP_RUNS = 30;
const empty = (): AuditStore => ({ runs: [], handled: {} });

export const saveRun = (run: AuditRun) => updateStore<AuditStore>(STORE, empty(), (s) => {
    // Lỗi không còn thấy nữa thì bỏ luôn dấu "đã xử lý": sau này nó quay lại là một lỗi mới.
    const alive = new Set(run.result.findings.map((f) => f.id));
    return { runs: [run, ...s.runs].slice(0, KEEP_RUNS), handled: Object.fromEntries(Object.entries(s.handled).filter(([id]) => alive.has(id))) };
});

/** Đánh dấu / bỏ dấu một lỗi của lượt mới nhất. false = lượt mới nhất không có lỗi này. */
export async function markHandled(id: string, handled: boolean, by: string): Promise<boolean> {
    let found = false;
    await updateStore<AuditStore>(STORE, empty(), (s) => {
        const f = s.runs[0]?.result.findings.find((x) => x.id === id);
        found = !!f;
        if (!f) return s;
        const next = { ...s.handled };
        if (handled) next[id] = { at: new Date().toISOString(), by, title: f.title };
        else delete next[id];
        return { ...s, handled: next };
    });
    return found;
}

export async function readAudit() {
    const s = await readStoreFresh<AuditStore>(STORE, empty());
    return withStatus(s.runs, s.handled);
}
