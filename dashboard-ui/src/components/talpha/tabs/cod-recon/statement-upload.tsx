"use client";

import { useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, X } from "lucide-react";
import { addUploadResult, orderStatementFiles, sortUploadResults, summarizeUpload, type UploadResult } from "@/lib/talpha/statement-batch";
import { formatNumber, cn } from "../../utils";
import { COLUMN_LABELS, dmy } from "./format";

type UploadResponse = {
    error?: string;
    statement?: { ngay?: string | null; so_dong?: number; row_count?: number; kieu?: string; cot?: Record<string, string> };
    thay?: string[];
    canh_bao?: string[];
};

/**
 * Tải một hay nhiều file sao kê — dùng chung màn Đài và các nước (23/12/2026). Gửi LẦN LƯỢT, file nào hỏng
 * thì ghi lại rồi đi tiếp; nạp lại số đúng một lần ở cuối.
 */
export function useStatementUpload(api: string, onDone: () => Promise<void> | void) {
    const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
    const [results, setResults] = useState<UploadResult[]>([]);
    const running = useRef(false);

    const uploadFiles = async (picked: File[]) => {
        if (running.current || !picked.length) return;
        running.current = true;
        const files = orderStatementFiles(picked);
        let list: UploadResult[] = [];
        setResults([]); setProgress({ done: 0, total: files.length });
        try {
            for (const [i, f] of files.entries()) {
                list = addUploadResult(list, await uploadOne(api, f));
                setProgress({ done: i + 1, total: files.length });
            }
            setResults(list);
            if (list.some((r) => r.ok)) await onDone();
        } finally {
            running.current = false;
            setProgress(null);
        }
    };

    const busyText = !progress || progress.total === 1 ? "Đang đọc và soát…"
        : `Đang đọc file ${Math.min(progress.done + 1, progress.total)}/${progress.total}…`;
    return { uploading: !!progress, busyText, results, clearResults: () => setResults([]), uploadFiles };
}

async function uploadOne(api: string, f: File): Promise<UploadResult> {
    const failed = (error: string): UploadResult => ({ name: f.name, ok: false, period: null, rows: 0, replaced: [], notes: [], error });
    try {
        const fd = new FormData(); fd.append("file", f);
        const res = await fetch(api, { method: "POST", body: fd });
        const j: UploadResponse = await res.json().catch(() => ({}));
        if (!res.ok || !j.statement) return failed(j.error || `Tải lên thất bại (lỗi ${res.status})`);
        const s = j.statement;
        const columns = s.kieu === "bang" && s.cot
            ? Object.entries(s.cot).filter(([k]) => COLUMN_LABELS[k]).map(([k, v]) => `${COLUMN_LABELS[k]} = “${v}”`).join(", ") : "";
        return {
            name: f.name, ok: true, period: s.ngay ?? null, rows: s.so_dong ?? s.row_count ?? 0, replaced: j.thay || [],
            notes: [...(columns ? [`Cột đã đọc: ${columns}.`] : []), ...(j.canh_bao || [])],
        };
    } catch {
        return failed("Mất kết nối khi tải file này — thử lại.");
    }
}

/** Kết quả lượt tải: mỗi file một dòng, xếp theo tuần. */
export function UploadResults({ results, onClose }: { results: UploadResult[]; onClose: () => void }) {
    if (!results.length) return null;
    const { saved, superseded, failed } = summarizeUpload(results);
    return (
        <div className={cn("rounded-xl border px-3.5 py-2.5 text-[13px]", failed
            ? "border-amber-200 bg-amber-50/70 dark:border-amber-500/30 dark:bg-amber-500/10"
            : "border-emerald-200 bg-emerald-50/70 dark:border-emerald-500/30 dark:bg-emerald-500/10")}>
            <div className="flex items-center gap-2">
                <span className="flex-1 font-semibold text-foreground">
                    Đã lưu {saved} kỳ sao kê
                    {superseded ? ` · ${superseded} file trùng kỳ, chỉ giữ bản mới hơn` : ""}
                    {failed ? <span className="text-rose-600 dark:text-rose-400"> · {failed} file không lưu được</span> : ""}
                </span>
                <button onClick={onClose} aria-label="Đóng kết quả tải" className="grid h-7 w-7 flex-none place-items-center rounded-lg text-muted-foreground hover:bg-muted">
                    <X className="h-4 w-4" />
                </button>
            </div>
            <ul className="mt-1 max-h-72 divide-y divide-border/60 overflow-y-auto">
                {sortUploadResults(results).map((r, i) => (
                    <li key={`${r.name}-${i}`} className={cn("flex items-start gap-2 py-1.5", r.supersededBy && "opacity-60")}>
                        {r.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 flex-none text-emerald-600 dark:text-emerald-400" />
                            : <AlertTriangle className="mt-0.5 h-4 w-4 flex-none text-rose-600 dark:text-rose-400" />}
                        <div className="min-w-0 flex-1">
                            <div className="break-words">
                                <b className="tabular-nums">{r.ok ? (r.period ? `Kỳ ${dmy(r.period)}` : "Kỳ không rõ ngày") : "Không lưu"}</b>
                                <span className="text-muted-foreground"> · {r.name}{r.ok ? ` · ${formatNumber(r.rows)} dòng COD` : ""}</span>
                            </div>
                            {r.error && <div className="text-rose-700 dark:text-rose-300">{r.error}</div>}
                            {r.supersededBy && <div className="text-muted-foreground">Trùng kỳ — đã dùng “{r.supersededBy}”.</div>}
                            {!r.supersededBy && r.replaced.length > 0 && (
                                <div className="text-muted-foreground">Đã thay bản cũ cùng kỳ: {r.replaced.map((x) => `“${x}”`).join(", ")}.</div>
                            )}
                            {!r.supersededBy && r.notes.map((n) => <div key={n} className="text-amber-700 dark:text-amber-300">{n}</div>)}
                        </div>
                    </li>
                ))}
            </ul>
        </div>
    );
}
