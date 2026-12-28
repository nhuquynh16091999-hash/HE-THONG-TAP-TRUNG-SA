/**
 * ĐỀ XUẤT CHỜ DUYỆT của agent (28/12/2026 — Sỹ Anh: agent tự vá lỗi + tự build tính năng, "cả 2 đều phải tao duyệt mới
 * đẩy lên"). Sổ do ops/agent/proposals.py ghi (data/agent/proposals.json); file này chỉ làm sạch + xếp để vẽ. Hàm thuần.
 * Lời duyệt là câu Sỹ Anh nói trong Claude — màn hình chỉ soạn sẵn câu đó, không có nút nào tự đẩy code.
 */
export type ProposalKind = "ban-va" | "tinh-nang" | "giao-dien" | "he-thong";
export type ProposalStatus = "cho-duyet" | "da-len" | "tu-choi" | "rut";

export interface Proposal {
    id: string;
    kind: ProposalKind;
    status: ProposalStatus;
    title: string;
    why: string;
    what: string;
    tests: string;
    risk: string;
    source: string;
    commit: string;
    note: string;
    at: number;
    closed_at: number | null;
}

export const PROPOSAL_KIND_LABEL: Record<ProposalKind, string> = {
    "ban-va": "Bản vá lỗi", "tinh-nang": "Tính năng mới", "giao-dien": "Giao diện", "he-thong": "Hệ thống & độ mượt",
};
export const PROPOSAL_STATUS_LABEL: Record<ProposalStatus, string> = {
    "cho-duyet": "Chờ duyệt", "da-len": "Đã lên máy chủ", "tu-choi": "Không duyệt", rut: "Agent rút lại",
};

const KINDS = Object.keys(PROPOSAL_KIND_LABEL);
const STATUSES = Object.keys(PROPOSAL_STATUS_LABEL);
const str = (v: unknown) => (typeof v === "string" ? v : "");

/** Sổ thô → { waiting: chờ duyệt, cũ nhất trước (cái chờ lâu nhất lên đầu) · recent: đã đóng, mới nhất trước }. Dòng hỏng bị bỏ. */
export function buildProposals(raw: unknown, recentLimit = 8): { waiting: Proposal[]; recent: Proposal[] } {
    const rows: Proposal[] = [];
    for (const r of Array.isArray(raw) ? raw : []) {
        if (!r || typeof r !== "object") continue;
        const o = r as Record<string, unknown>;
        const id = str(o.id), title = str(o.title);
        if (!id || !title || !KINDS.includes(str(o.kind)) || !STATUSES.includes(str(o.status))) continue;
        rows.push({
            id, title, kind: o.kind as ProposalKind, status: o.status as ProposalStatus,
            why: str(o.why), what: str(o.what), tests: str(o.tests), risk: str(o.risk), source: str(o.source),
            commit: str(o.commit), note: str(o.note), at: Number(o.at) || 0, closed_at: Number(o.closed_at) || null,
        });
    }
    return {
        waiting: rows.filter((p) => p.status === "cho-duyet").sort((a, b) => a.at - b.at),
        recent: rows.filter((p) => p.status !== "cho-duyet").sort((a, b) => (b.closed_at || 0) - (a.closed_at || 0)).slice(0, recentLimit),
    };
}

/** Câu Sỹ Anh dán vào Claude để duyệt / từ chối — agent chỉ nhận lời duyệt ở đó. */
export const approveLine = (p: Pick<Proposal, "id">) => `duyệt ${p.id}`;
export const rejectLine = (p: Pick<Proposal, "id">) => `không duyệt ${p.id}`;

/** "chờ 3 ngày" / "chờ 5 giờ" — đề xuất nằm lâu thì màn nói rõ. */
export function waitingFor(at: number, nowSec: number): string {
    const h = Math.max(0, Math.floor((nowSec - at) / 3600));
    return h >= 48 ? `chờ ${Math.floor(h / 24)} ngày` : h >= 1 ? `chờ ${h} giờ` : "vừa đề xuất";
}
