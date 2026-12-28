"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, Database, Gauge, Loader2, Palette, Sparkles, Wrench } from "lucide-react";
import TabSkeleton, { ErrorState } from "@/components/ui/tab-skeleton";
import { cn } from "../utils";
import RiskAlertsTab from "./risk-alerts-tab";
import { countLine, type Kind, type ReleaseNote } from "@/lib/talpha/releases/notes";

/*
 * 🔔 Thông báo → Cập nhật hệ thống, kiểu "bản cập nhật phần mềm" của Android / iOS (Sỹ Anh 28/12/2026: "thay đổi kiểu như các
 * bản vá cập nhật hệ thống giống với android, ios. nội dung là giao diện, tính năng, các bản vá thay thế bản bị sai, hệ thống
 * sao cho chạy mượt"). Hai màn:
 *   • Bản cập nhật — mỗi lượt deploy thành công một bản có số bản + ghi chú xếp theo loại (/api/talpha/system-releases;
 *     sổ do ops/releases/record.py ghi lúc deploy, xếp loại ở lib/talpha/releases/notes.ts). Lượt cài chết dở cũng hiện.
 *   • Sự cố & tự sửa — sổ của bộ canh gác máy chủ (màn cũ của tab này, RiskAlertsTab scope "system").
 */

interface Data {
    exists: boolean;
    current: ReleaseNote | null;
    releases: ReleaseNote[];
    pending: { state: "none" | "installing" | "stuck"; started_at: number | null };
}
interface Health { open: number; critical: number; fixed7d: number }

const KIND_STYLE: Record<Kind, { icon: typeof Sparkles; tone: string }> = {
    "tinh-nang": { icon: Sparkles, tone: "bg-orange-100 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300" },
    "giao-dien": { icon: Palette, tone: "bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300" },
    "ban-va": { icon: Wrench, tone: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300" },
    "he-thong": { icon: Gauge, tone: "bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300" },
    "so-lieu": { icon: Database, tone: "bg-muted text-muted-foreground" },
};

const when = (sec: number | null) => (sec
    ? new Date(sec * 1000).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Asia/Ho_Chi_Minh" })
    : "");

function ReleaseCard({ note, isCurrent, open, onToggle }: { note: ReleaseNote; isCurrent: boolean; open: boolean; onToggle: () => void }) {
    const failed = note.status === "failed";
    return (
        <li className={cn("rounded-xl border bg-card shadow-sm", failed ? "border-rose-300 dark:border-rose-500/40" : "border-border")}>
            <button onClick={onToggle} aria-expanded={open} className="flex w-full items-start gap-3 p-3.5 text-left md:p-4">
                <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[15px] font-semibold text-foreground">{failed ? "Bản cài hỏng" : `Bản ${note.version}`}</span>
                        {isCurrent && <span className="rounded-md bg-emerald-100 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">Đang chạy</span>}
                        {failed && <span className="rounded-md bg-rose-100 px-1.5 py-0.5 text-[11px] font-medium text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">Chưa lên dashboard</span>}
                    </div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                        {failed ? `Bắt đầu cài ${when(note.started_at)} rồi chết dở` : when(note.finished_at)} · {countLine(note)}
                    </div>
                </div>
                <ChevronDown className={cn("mt-1 h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
            </button>
            {open && (
                <div className="space-y-3 border-t border-border px-3.5 pb-4 pt-3 md:px-4">
                    {failed && (
                        <p className="rounded-lg bg-rose-50 px-2.5 py-1.5 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">
                            Lượt cài này không xong nên các thay đổi dưới đây chưa có trên dashboard lúc đó. Chúng nằm trong bản cài được kế tiếp.
                        </p>
                    )}
                    {note.groups.map((g) => {
                        const Icon = KIND_STYLE[g.kind].icon;
                        return (
                            <div key={g.kind}>
                                <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                                    <span className={cn("flex h-6 w-6 items-center justify-center rounded-md", KIND_STYLE[g.kind].tone)}><Icon className="h-3.5 w-3.5" /></span>
                                    {g.label}
                                </div>
                                <ul className="mt-1.5 space-y-1.5 pl-8">
                                    {g.items.map((i) => (
                                        <li key={i.h} className="text-sm leading-relaxed text-foreground">
                                            {i.area && <span className="font-medium">{i.area}: </span>}
                                            <span className={cn(i.fixed_in && "text-muted-foreground line-through")}>{i.text}</span>
                                            {i.replaces !== undefined && (
                                                <span className="ml-1.5 whitespace-nowrap rounded-md bg-emerald-100 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                                                    {i.replaces ? `Thay cho thay đổi ở bản ${i.replaces}` : "Thay cho một thay đổi bị sai"}
                                                </span>
                                            )}
                                            {i.fixed_in && (
                                                <span className="ml-1.5 whitespace-nowrap rounded-md bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
                                                    Bị sai, đã vá ở bản {i.fixed_in}
                                                </span>
                                            )}
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        );
                    })}
                    <p className="text-[11px] text-muted-foreground">
                        Mã bản: {note.to}{note.backfilled ? " · dựng lại từ nhật ký máy chủ, giờ ghi là giờ kéo code" : ""}
                    </p>
                </div>
            )}
        </li>
    );
}

export default function SystemUpdatesTab() {
    const [view, setView] = useState<"releases" | "incidents">("releases");
    const [data, setData] = useState<Data | null>(null);
    const [health, setHealth] = useState<Health | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [openKey, setOpenKey] = useState<string | null>(null);
    const [shown, setShown] = useState(8);

    const load = useCallback(async () => {
        try {
            const r = await fetch("/api/talpha/system-releases");
            const d = await r.json();
            if (!r.ok) throw new Error(d?.error || `HTTP ${r.status}`);
            setData(d as Data);
            setError(null);
            setOpenKey((k) => k ?? (d.releases?.[0]?.to || null));
        } catch (e) {
            setError(String((e as Error)?.message || e));
        }
        // Sức khoẻ: đếm dòng của bộ canh gác trong sổ cảnh báo. Không đọc được thì bỏ qua, ghi chú phát hành vẫn hiện.
        try {
            const r = await fetch("/api/talpha/risk-alerts");
            const d = await r.json();
            if (!r.ok) return;
            const rows = ((d.alerts || []) as { agent: string; status: string; severity: string }[]).filter((a) => a.agent === "guardian");
            const open = rows.filter((a) => a.status === "open");
            setHealth({ open: open.length, critical: open.filter((a) => a.severity === "critical").length, fixed7d: rows.length - open.length });
        } catch { /* bỏ qua */ }
    }, []);

    useEffect(() => { load(); }, [load]);
    useEffect(() => {
        const timer = setInterval(load, 5 * 60 * 1000);
        return () => clearInterval(timer);
    }, [load]);

    const tabs: [typeof view, string][] = [["releases", "Bản cập nhật"], ["incidents", `Sự cố & tự sửa${health?.open ? ` ${health.open}` : ""}`]];
    const switcher = (
        <div className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl border border-border bg-muted/40 p-1">
            {tabs.map(([id, label]) => (
                <button
                    key={id} onClick={() => setView(id)}
                    className={cn("shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition-all", view === id ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
                >
                    {label}
                </button>
            ))}
        </div>
    );

    if (view === "incidents") return <div className="space-y-4">{switcher}<RiskAlertsTab scope="system" /></div>;
    if (error && !data) return <div className="space-y-4">{switcher}<ErrorState message={error} onRetry={load} /></div>;
    if (!data) return <TabSkeleton />;

    const cur = data.current;
    // Chưa đọc được sổ sự cố (kho số lỗi) thì KHÔNG được ghi "chạy ổn".
    const healthy = !!health && health.open === 0;
    return (
        <div className="space-y-4">
            {switcher}

            {/* ── Bản đang chạy + sức khoẻ ── */}
            <div className="rounded-2xl border border-border bg-card p-4 shadow-sm md:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                        <div className="text-xs font-medium text-muted-foreground">ANTALO đang chạy</div>
                        <div className="mt-0.5 text-2xl font-semibold tabular-nums text-foreground">{cur ? `Bản ${cur.version}` : "Chưa có sổ bản cập nhật"}</div>
                        <div className="mt-0.5 text-sm text-muted-foreground">
                            {cur ? `Cài lúc ${when(cur.finished_at)} · ${cur.total} thay đổi` : "Sổ bắt đầu ghi từ lượt deploy kế tiếp; các bản cũ được dựng lại từ nhật ký máy chủ."}
                        </div>
                    </div>
                    <button
                        onClick={() => setView("incidents")}
                        className={cn("flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-sm font-medium transition-colors hover:bg-muted/40",
                            healthy ? "border-emerald-300 text-emerald-700 dark:border-emerald-500/30 dark:text-emerald-300" : "border-amber-300 text-amber-800 dark:border-amber-500/30 dark:text-amber-300")}
                    >
                        {healthy ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
                        <span>
                            {healthy ? "Hệ thống chạy ổn" : !health ? "Chưa đọc được sổ sự cố" : `${health.open} sự cố đang mở${health.critical ? `, ${health.critical} nguy cấp` : ""}`}
                            {health && <span className="block text-[11px] font-normal text-muted-foreground">7 ngày qua đã xử lý xong {health.fixed7d} sự cố</span>}
                        </span>
                    </button>
                </div>
                {data.pending.state === "installing" && (
                    <p className="mt-3 flex items-center gap-2 rounded-lg bg-sky-50 px-2.5 py-1.5 text-sm text-sky-700 dark:bg-sky-500/10 dark:text-sky-300">
                        <Loader2 className="h-4 w-4 animate-spin" /> Đang cài bản mới, bắt đầu {when(data.pending.started_at)}. Thường mất 5–10 phút; dashboard vẫn chạy bản cũ tới khi xong.
                    </p>
                )}
                {data.pending.state === "stuck" && (
                    <p className="mt-3 flex items-start gap-2 rounded-lg bg-rose-50 px-2.5 py-1.5 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> Lượt cài bắt đầu {when(data.pending.started_at)} chưa xong. Dashboard đang chạy bản cũ, cần deploy lại.
                    </p>
                )}
            </div>

            {error && <div className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">Không đọc lại được sổ: {error}</div>}

            {/* ── Các bản, mới nhất trước ── */}
            {data.releases.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
                    Chưa có bản cập nhật nào trong sổ.
                </div>
            ) : (
                <ul className="space-y-2.5">
                    {data.releases.slice(0, shown).map((n) => (
                        <ReleaseCard
                            key={`${n.to}-${n.status}-${n.started_at}`} note={n} isCurrent={!!cur && n === cur}
                            open={openKey === n.to} onToggle={() => setOpenKey(openKey === n.to ? "" : n.to)}
                        />
                    ))}
                </ul>
            )}
            {data.releases.length > shown && (
                <button onClick={() => setShown(shown + 10)} className="rounded-lg border border-border bg-card px-3 py-1.5 text-sm font-medium text-foreground shadow-sm hover:bg-muted">
                    Xem các bản cũ hơn ({data.releases.length - shown})
                </button>
            )}
            <p className="text-xs text-muted-foreground">
                Mỗi lần đưa code lên máy chủ là một bản. Số bản = năm.tháng.ngày, lần thứ hai trong ngày thêm “.2”. Loại của từng thay đổi do máy xếp theo câu mô tả.
            </p>
        </div>
    );
}
