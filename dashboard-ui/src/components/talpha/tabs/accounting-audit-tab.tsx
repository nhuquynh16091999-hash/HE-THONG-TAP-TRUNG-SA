"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Check, ChevronDown, RefreshCw } from "lucide-react";
import TabSkeleton, { ErrorState } from "@/components/ui/tab-skeleton";
import type { AuditGroup, AuditSeverity, DeliveredRow } from "@/lib/talpha/accounting-audit/audit";
import type { AuditRun, FindingView } from "@/lib/talpha/accounting-audit/status";
import { cn, formatNumber } from "../utils";
import { TAB_INFO } from "../nav-config";
import { VND } from "./ledger-shared";

/*
 * 📒 Sổ tay quản lí → Agent kế toán (Sỹ Anh yêu cầu 23/12/2026: "1 Agent độc lập đi phân tích, tìm lỗi và báo cho tao về phần kế
 * toán"). Màn chỉ ĐỌC lượt soát mới nhất (/api/talpha/accounting-audit); luật soát ở lib/talpha/accounting-audit/audit.ts.
 * Mỗi lỗi phải nói được: sai ở đâu, con số ra từ đâu, đơn / kỳ nào, làm gì, mở màn nào.
 */
interface Data {
    run: AuditRun | null; findings: FindingView[]; cleared: string[]; history: { at: string; total: number; critical: number }[];
    running: boolean; markets: { code: string; display: string }[];
}

const GROUPS: { id: AuditGroup; label: string }[] = [
    { id: "khop_man", label: "Các màn có khớp nhau không" }, { id: "sao_ke", label: "Sao kê đối tác" },
    { id: "tien_ve", label: "Tiền về tay" }, { id: "lai_lo", label: "Lãi lỗ có tin được không" },
];
const SEVERITY: Record<AuditSeverity, { label: string; badge: string }> = {
    critical: { label: "Nguy cấp", badge: "bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300" },
    warning: { label: "Cần xử lý", badge: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300" },
    info: { label: "Để biết", badge: "bg-muted text-muted-foreground" },
};
const clock = (iso: string) => new Date(iso).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", timeZone: "Asia/Ho_Chi_Minh" });
const card = "rounded-xl border border-border bg-card p-4 shadow-sm";

function FindingRow({ f, busy, onHandled }: { f: FindingView; busy: boolean; onHandled: () => void }) {
    const [open, setOpen] = useState(false);
    const info = TAB_INFO[f.tab];
    return (
        <li className="py-3">
            <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
                <div className="min-w-0 flex-1 basis-72">
                    <div className="flex flex-wrap items-center gap-1.5">
                        <span className={cn("rounded px-1.5 py-0.5 text-[11px] font-semibold", SEVERITY[f.severity].badge)}>{SEVERITY[f.severity].label}</span>
                        {f.is_new && <span className="rounded bg-orange-600 px-1.5 py-0.5 text-[11px] font-semibold text-white">Mới</span>}
                        <span className={cn("text-sm font-semibold text-foreground", f.handled && "text-muted-foreground line-through")}>{f.title}</span>
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">{f.detail}</p>
                    <p className="mt-1 text-sm text-foreground"><span className="font-semibold">Việc cần làm:</span> {f.action}</p>
                    <button onClick={() => setOpen(!open)} aria-expanded={open} className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground">
                        {f.evidence.length ? `Xem bằng chứng (${f.evidence.length} dòng) và cách tính` : "Xem cách tính"}
                        <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-180")} />
                    </button>
                    {open && (
                        <div className="mt-2 rounded-lg bg-muted/50 px-3 py-2 text-[13px] text-foreground">
                            <p><span className="font-semibold">Cách tính:</span> {f.how}</p>
                            {f.evidence.length > 0 && <ul className="mt-1.5 grid gap-x-6 gap-y-0.5 tabular-nums md:grid-cols-2">{f.evidence.map((x) => <li key={x} className="break-words">{x}</li>)}</ul>}
                        </div>
                    )}
                    {f.handled && <p className="mt-1 text-xs text-muted-foreground">Đã xử lý {clock(f.handled.at)}, {f.handled.by}</p>}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                    <button onClick={onHandled} disabled={busy} className="flex items-center gap-1 whitespace-nowrap rounded-lg border border-border px-2 py-1 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50">
                        <Check className="h-3 w-3" />{f.handled ? "Mở lại" : "Đã xử lý"}
                    </button>
                    {info && (
                        <Link href={`/talpha/${info.slug}${f.tab_query ? `?${f.tab_query}` : ""}`} className="flex items-center gap-1 whitespace-nowrap rounded-lg border border-border px-2 py-1 text-xs font-medium text-foreground hover:bg-muted">
                            {info.label} <ArrowUpRight className="h-3 w-3" />
                        </Link>
                    )}
                </div>
            </div>
        </li>
    );
}

function DeliveredTable({ rows }: { rows: DeliveredRow[] }) {
    const th = "px-3 py-2 text-right font-medium", td = "px-3 py-2 text-right tabular-nums";
    return (
        <section className={card}>
            <h3 className="text-sm font-semibold text-foreground">Đơn đã giao: đã trả bao nhiêu, còn chờ bao nhiêu</h3>
            <p className="mt-0.5 text-xs text-muted-foreground">Tính mọi ngày. Đã giao = đã trả + chờ trả, và phải bằng số ở Sổ đơn hàng.</p>
            <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[720px] text-sm">
                    <thead className="border-b border-border text-xs text-muted-foreground">
                        <tr><th className="px-3 py-2 text-left font-medium">Nước</th><th className={th}>Sổ đơn hàng</th><th className={th}>Đã giao</th><th className={th}>Đã trả</th><th className={th}>Chờ trả</th><th className={th}>Tiền chờ trả (ước)</th><th className={th}>Sao kê</th><th className={th}>Chưa đối ngân hàng</th></tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                        {rows.map((r) => (
                            <tr key={r.market}>
                                <td className="whitespace-nowrap px-3 py-2 font-medium text-foreground">{r.name}</td>
                                <td className={cn(td, r.ledger_delivered !== r.delivered && "font-semibold text-rose-600 dark:text-rose-400")}>{formatNumber(r.ledger_delivered)}</td>
                                <td className={td}>{formatNumber(r.delivered)}</td><td className={td}>{formatNumber(r.paid)}</td><td className={cn(td, "font-semibold")}>{formatNumber(r.waiting)}</td>
                                <td className={td}>{r.waiting_vnd != null ? VND(r.waiting_vnd) : "—"}</td>
                                <td className={cn(td, "whitespace-nowrap")}>{r.periods ? `${r.periods} kỳ, mới nhất ${r.last_period ? `${r.last_period.slice(8, 10)}/${r.last_period.slice(5, 7)}` : "?"}` : "chưa có"}</td>
                                <td className={td}>{r.bank_unchecked ? `${r.bank_unchecked} kỳ` : "—"}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </section>
    );
}

export default function AccountingAuditTab() {
    const [data, setData] = useState<Data | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [note, setNote] = useState<string | null>(null);
    const [working, setWorking] = useState(false);
    const [busyId, setBusyId] = useState<string | null>(null);
    const [market, setMarket] = useState<string | null>(null);
    const [showPassed, setShowPassed] = useState(false);

    const load = useCallback(async () => {
        try {
            const r = await fetch("/api/talpha/accounting-audit");
            const j = await r.json();
            if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
            setData(j as Data); setError(null);
        } catch (e) { setError(String((e as Error)?.message || e)); }
    }, []);
    useEffect(() => { load(); }, [load]);

    const post = async (body: object) => {
        setNote(null);
        try {
            const r = await fetch("/api/talpha/accounting-audit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
            const j = await r.json();
            if (!r.ok) setNote(j?.error || `Không làm được (HTTP ${r.status})`);
            else setData(j as Data);
        } catch (e) { setNote(`Không làm được: ${String((e as Error)?.message || e)}`); }
    };
    const run = async () => { setWorking(true); await post({ action: "run" }); setWorking(false); };
    const toggle = async (f: FindingView) => { setBusyId(f.id); await post({ action: "handled", id: f.id, handled: !f.handled }); setBusyId(null); };

    if (!data && error) return <ErrorState message={`Không đọc được Agent kế toán: ${error}`} onRetry={load} />;
    if (!data) return <TabSkeleton />;

    const r = data.run, busy = working || data.running;
    const open = data.findings.filter((f) => !f.handled);
    const marketsWithIssues = data.markets.filter((m) => data.findings.some((f) => f.market === m.code));
    const shown = data.findings.filter((f) => !market || f.market === market);
    // Nhóm có lỗi nguy cấp chưa xử lý đứng trước; trong nhóm, lỗi đã xử lý xuống cuối.
    const groups = GROUPS.map((g) => ({ g, items: shown.filter((f) => f.group === g.id).sort((a, b) => Number(!!a.handled) - Number(!!b.handled)) }))
        .filter((x) => x.items.length > 0)
        .map((x) => ({ ...x, critical: x.items.filter((f) => !f.handled && f.severity === "critical").length }))
        .sort((a, b) => Number(b.critical > 0) - Number(a.critical > 0));
    const countOf = (s: AuditSeverity) => open.filter((f) => f.severity === s).length;
    const chip = (active: boolean) => cn("shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium", active ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground");

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                    <h2 className="text-base font-semibold text-foreground">Agent kế toán</h2>
                    <p className="mt-0.5 text-sm text-muted-foreground">Mỗi sáng 08:05 tự soát sao kê, tiền COD, sổ đơn và lãi lỗ của mọi nước, rồi báo chỗ sai. Chỉ đọc số, không tự sửa sổ.</p>
                    {r && <p className="mt-0.5 text-xs text-muted-foreground">Soát lúc {clock(r.at)}, do {r.by || "?"} chạy</p>}
                </div>
                <button onClick={run} disabled={busy} className="flex shrink-0 items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm font-medium text-foreground shadow-sm hover:bg-muted disabled:opacity-60">
                    <RefreshCw className={cn("h-4 w-4", busy && "animate-spin")} />{busy ? "Đang soát (1–4 phút)…" : r ? "Soát lại ngay" : "Soát lần đầu"}
                </button>
            </div>
            {note && <div role="alert" className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">{note}</div>}
            {r?.note && <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">{r.note}</div>}
            {!r && <div className="rounded-xl border border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground">Chưa soát lượt nào. Bấm “Soát lần đầu”, mất 1–4 phút.</div>}

            {r && (
                <>
                    <section className={card}>
                        <p className="text-sm font-semibold text-foreground">Còn {open.length} việc: {countOf("critical")} nguy cấp, {countOf("warning")} cần xử lý, {countOf("info")} để biết</p>
                        {r.summary.source === "ai" && <p className="mt-2 text-sm leading-relaxed text-foreground">{r.summary.text}</p>}
                        {r.summary.first.length > 0 && (
                            <>
                                <p className="mt-3 text-sm font-semibold text-foreground">Làm trước</p>
                                <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm text-foreground">{r.summary.first.map((x) => <li key={x}>{x}</li>)}</ol>
                            </>
                        )}
                        <p className="mt-3 text-xs text-muted-foreground">{r.summary.source === "ai" ? "Đoạn này AI viết từ danh sách lỗi bên dưới. Lỗi do máy đối số mà ra, AI không tự thêm." : "Đoạn này máy tự ghép từ danh sách lỗi bên dưới."}</p>
                        {data.cleared.length > 0 && <p className="mt-2 text-sm text-emerald-700 dark:text-emerald-400">Đã hết so với lần trước: {data.cleared.join(" · ")}</p>}
                    </section>

                    <DeliveredTable rows={r.result.delivered} />

                    {marketsWithIssues.length > 1 && (
                        <div className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl border border-border bg-muted/40 p-1">
                            <button onClick={() => setMarket(null)} className={chip(!market)}>Tất cả ({data.findings.length})</button>
                            {marketsWithIssues.map((m) => <button key={m.code} onClick={() => setMarket(m.code)} className={chip(market === m.code)}>{m.display} ({data.findings.filter((f) => f.market === m.code).length})</button>)}
                        </div>
                    )}
                    {groups.map(({ g, items }) => (
                            <section key={g.id} className={card}>
                                <h3 className="text-sm font-semibold text-foreground">{g.label} <span className="font-normal text-muted-foreground">({items.length})</span></h3>
                                <ul className="mt-1 divide-y divide-border">{items.map((f) => <FindingRow key={f.id} f={f} busy={busyId === f.id} onHandled={() => toggle(f)} />)}</ul>
                            </section>
                    ))}

                    <section className={card}>
                        <button onClick={() => setShowPassed(!showPassed)} aria-expanded={showPassed} className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                            <Check className="h-4 w-4 text-emerald-600" />{r.result.passed.length} mục đã soát, không thấy lỗi
                            <ChevronDown className={cn("h-4 w-4 transition-transform", showPassed && "rotate-180")} />
                        </button>
                        {showPassed && <ul className="mt-2 grid gap-x-6 gap-y-1 text-sm text-muted-foreground md:grid-cols-2">{r.result.passed.map((p) => <li key={p.title}>{p.title}</li>)}</ul>}
                    </section>
                </>
            )}
        </div>
    );
}
