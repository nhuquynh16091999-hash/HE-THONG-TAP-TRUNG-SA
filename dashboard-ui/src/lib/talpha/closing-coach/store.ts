// Sổ của Agent chốt đơn — một dòng `closing_coach` trong app_documents: bản mới nhất, lịch sử số qua các lượt, ghi chú AI từng
// hội thoại (nhớ theo mã băm — hội thoại không đổi thì lượt sau không đọc lại), đề xuất giám đốc đã đánh dấu "đã áp dụng".
import { readStoreFresh, updateStore } from "@/lib/talpha/store";
import type { ConvView, Metrics } from "./analyze";
import type { ConvNote, Report } from "./report";

export type ConvLite = Pick<ConvView, "code" | "page_name" | "market" | "outcome" | "drop" | "order" | "last_at" | "customer_msgs">;
export type CoachRun = { at: string; by: string; ms: number; note: string; metrics: Metrics; lines: string[]; report: Report; convs: ConvLite[]; ai_read: number };
export type AppliedMark = { title: string; at: string; by: string };
export type HistoryPoint = { at: string; convs: number; closed: number; phone: number; orders: number };
export type CoachStore = { latest: CoachRun | null; history: HistoryPoint[]; notes: Record<string, ConvNote>; applied: Record<string, AppliedMark> };

const STORE = "closing_coach";
const KEEP_HISTORY = 90, KEEP_APPLIED = 40;
const empty = (): CoachStore => ({ latest: null, history: [], notes: {}, applied: {} });

export const readCoach = () => readStoreFresh<CoachStore>(STORE, empty());

export const saveRun = (run: CoachRun, notes: Record<string, ConvNote>) => updateStore<CoachStore>(STORE, empty(), (s) => {
    const point: HistoryPoint = { at: run.at, convs: run.metrics.convs, closed: run.metrics.closed, phone: run.metrics.funnel.de_sdt, orders: run.metrics.funnel.co_don };
    // Mỗi ngày giữ một điểm (lượt cuối ngày) để so trước / sau khi áp dụng đề xuất.
    const history = [point, ...s.history.filter((h) => h.at.slice(0, 10) !== run.at.slice(0, 10))].slice(0, KEEP_HISTORY);
    return { ...s, latest: run, history, notes };
});

/** Đánh dấu / bỏ dấu "đã áp dụng" một đề xuất của bản mới nhất. false = bản mới nhất không có đề xuất này. */
export async function markApplied(id: string, applied: boolean, by: string): Promise<boolean> {
    let found = false;
    await updateStore<CoachStore>(STORE, empty(), (s) => {
        const sug = s.latest?.report.de_xuat.find((x) => x.id === id);
        found = !!sug || (!applied && !!s.applied[id]);
        if (!found) return s;
        const next = { ...s.applied };
        if (applied && sug) next[id] = { title: sug.tieu_de, at: new Date().toISOString(), by };
        else delete next[id];
        const kept = Object.entries(next).sort((a, b) => b[1].at.localeCompare(a[1].at)).slice(0, KEEP_APPLIED);
        return { ...s, applied: Object.fromEntries(kept) };
    });
    return found;
}
