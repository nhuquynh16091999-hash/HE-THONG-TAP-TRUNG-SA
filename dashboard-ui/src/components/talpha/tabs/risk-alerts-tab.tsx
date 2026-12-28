"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Check, RefreshCw, RotateCcw } from "lucide-react";
import TabSkeleton, { ErrorState } from "@/components/ui/tab-skeleton";
import { cn } from "../utils";
import { TAB_INFO } from "../nav-config";
import { ADMIN_SECTIONS } from "@/components/admin/admin-sections";

/*
 * 🔔 Thông báo → Cảnh báo rủi ro (Sỹ Anh yêu cầu 22/12/2026): 7 agent quét mỗi giờ mọi mảng kinh doanh (hệ thống, quảng
 * cáo, đơn hàng, giao hàng, tiền COD, tồn kho, lợi nhuận) và ghi rủi ro vào sổ. Màn này chỉ ĐỌC sổ (/api/talpha/risk-alerts)
 * — agent + ngưỡng ở lib/talpha/risk/, ngưỡng sửa ở talpha_rules.json → risk_alerts. Mỗi cảnh báo có nút mở đúng màn
 * để xử lý; "Đã nắm" đẩy nó xuống dưới (rủi ro nặng lên thì tự nổi lại); rủi ro hết thì tự đóng ở lượt quét sau.
 *
 * Tách 2 tab 23/12/2026 (Sỹ Anh: "phân thành 2 tab là cập nhật hệ thống và cảnh báo") — cùng một sổ, cùng component này:
 *   • scope "system" = màn "Sự cố & tự sửa" của tab Cập nhật hệ thống (28/12/2026: tab đó mở đầu bằng ghi chú bản cập nhật —
 *     system-updates-tab.tsx): chỉ dòng của bộ canh gác máy chủ (agent "guardian", ops/guardian/board.py).
 *   • scope "alerts" = tab Cảnh báo: dòng của 7 agent quét mỗi giờ.
 */

/** Agent thuộc tab Cập nhật hệ thống; mọi agent khác thuộc tab Cảnh báo. */
const SYSTEM_AGENTS = new Set(["guardian"]);
export type RiskScope = "system" | "alerts";

type Severity = "critical" | "warning" | "info";
interface Alert {
    key: string; agent: string; severity: Severity; market: string | null;
    title: string; detail: string; action: string; tab: string | null; tab_query: string | null; money_vnd: number | null;
    status: "open" | "resolved"; first_seen_at: string; last_seen_at: string; resolved_at: string | null; seen_count: number;
    ack_at: string | null; ack_by_name: string | null; ack_note: string;
}
interface AgentRun { id: string; found: number; failed_sources: string[]; error: string | null }
interface Data {
    alerts: Alert[];
    counts: { critical: number; warning: number; info: number; unacked: number };
    last_run: { started_at: string; finished_at: string | null; ok: boolean | null; triggered_by: string; summary: { agents?: AgentRun[]; ms?: number; error?: string } | null } | null;
    scanning: boolean;
    agents: { id: string; label: string }[];
    markets: { code: string; display: string }[];
}

const SEVERITY: Record<Severity, { label: string; rank: number; dot: string; chip: string; border: string }> = {
    critical: { label: "Nguy cấp", rank: 3, dot: "bg-rose-600", chip: "bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300", border: "border-l-rose-600" },
    warning: { label: "Cần xử lý", rank: 2, dot: "bg-amber-500", chip: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300", border: "border-l-amber-500" },
    info: { label: "Theo dõi", rank: 1, dot: "bg-sky-500", chip: "bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300", border: "border-l-sky-500" },
};
const SEVERITIES: Severity[] = ["critical", "warning", "info"];

function moneyShort(n: number | null): string | null {
    if (!n || n <= 0) return null;
    const fmt = (x: number, d: number) => x.toLocaleString("vi-VN", { maximumFractionDigits: d });
    if (n >= 1e9) return `${fmt(n / 1e9, 2)} tỷ`;
    if (n >= 1e6) return `${fmt(n / 1e6, 1)} triệu`;
    return `${fmt(n / 1e3, 0)} nghìn`;
}

/** "3 giờ trước" · "2 ngày trước". */
function ago(iso: string | null, now: number): string {
    const t = Date.parse(iso || "");
    if (Number.isNaN(t)) return "";
    const minutes = Math.max(0, Math.round((now - t) / 60000));
    if (minutes < 1) return "vừa xong";
    if (minutes < 60) return `${minutes} phút trước`;
    if (minutes < 60 * 36) return `${Math.round(minutes / 60)} giờ trước`;
    return `${Math.round(minutes / 1440)} ngày trước`;
}
const clock = (iso: string | null) => {
    const t = Date.parse(iso || "");
    return Number.isNaN(t) ? "" : new Date(t).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", timeZone: "Asia/Ho_Chi_Minh" });
};

type View = "open" | "acked" | "resolved";

export default function RiskAlertsTab({ scope }: { scope: RiskScope }) {
    const isSystem = scope === "system";
    const [data, setData] = useState<Data | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [scanning, setScanning] = useState(false);
    const [scanNote, setScanNote] = useState<string | null>(null);
    const [view, setView] = useState<View>("open");
    const [severity, setSeverity] = useState<Severity | null>(null);
    const [agent, setAgent] = useState<string | null>(null);
    const [market, setMarket] = useState<string | null>(null);
    const [busyKey, setBusyKey] = useState<string | null>(null);
    const [now, setNow] = useState(() => Date.now());

    const load = useCallback(async () => {
        try {
            const r = await fetch("/api/talpha/risk-alerts");
            const d = await r.json();
            if (!r.ok) throw new Error(d?.error || `HTTP ${r.status}`);
            setData(d as Data);
            setError(null);
            setNow(Date.now());
            window.dispatchEvent(new Event("risk-alerts-changed"));
        } catch (e) {
            setError(String((e as Error)?.message || e));
        }
    }, []);

    useEffect(() => { load(); }, [load]);
    // Lịch quét mỗi giờ — màn để mở thì 5 phút đọc lại sổ một lần.
    useEffect(() => {
        const timer = setInterval(load, 5 * 60 * 1000);
        return () => clearInterval(timer);
    }, [load]);

    const scan = async () => {
        setScanning(true);
        setScanNote(null);
        try {
            const r = await fetch("/api/talpha/risk-alerts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "scan" }) });
            const d = await r.json();
            if (d?.skipped) setScanNote(d.skipped);
            else if (!r.ok) setScanNote(d?.error || `Quét lỗi (HTTP ${r.status})`);
            else setScanNote(`Quét xong sau ${Math.round((d.ms || 0) / 1000)} giây: ${d.opened} cảnh báo mới, ${d.resolved} cảnh báo đã hết.`);
        } catch (e) {
            setScanNote(`Quét lỗi: ${String((e as Error)?.message || e)}`);
        } finally {
            setScanning(false);
            load();
        }
    };

    const ack = async (a: Alert, on: boolean) => {
        let note = "";
        if (on) {
            const typed = window.prompt(`Ghi chú cho “${a.title}” (ai xử lý, hẹn khi nào — để trống cũng được):`, "");
            if (typed === null) return;
            note = typed;
        }
        setBusyKey(a.key);
        try {
            const r = await fetch("/api/talpha/risk-alerts", {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: on ? "ack" : "unack", key: a.key, note }),
            });
            const d = await r.json();
            if (!r.ok) setScanNote(d?.error || `Không ghi được (HTTP ${r.status})`);
        } catch (e) {
            setScanNote(`Không ghi được: ${String((e as Error)?.message || e)}`);
        } finally {
            setBusyKey(null);
            load();
        }
    };

    const groups = useMemo(() => {
        const all = (data?.alerts || []).filter((a) => SYSTEM_AGENTS.has(a.agent) === isSystem);
        return {
            open: all.filter((a) => a.status === "open" && !a.ack_at),
            acked: all.filter((a) => a.status === "open" && !!a.ack_at),
            resolved: all.filter((a) => a.status === "resolved"),
        };
    }, [data, isSystem]);

    const shown = useMemo(() => {
        const list = groups[view].filter((a) =>
            (!severity || a.severity === severity) && (!agent || a.agent === agent) && (!market || (market === "ALL" ? !a.market : a.market === market)));
        if (view === "resolved") return [...list].sort((a, b) => Date.parse(b.resolved_at || "") - Date.parse(a.resolved_at || ""));
        return [...list].sort((a, b) => SEVERITY[b.severity].rank - SEVERITY[a.severity].rank || (b.money_vnd || 0) - (a.money_vnd || 0));
    }, [groups, view, severity, agent, market]);

    if (error && !data) return <ErrorState message={error} onRetry={load} />;
    if (!data) return <TabSkeleton />;

    const agentLabel = (id: string) => data.agents.find((x) => x.id === id)?.label || id;
    // "guardian" ghi thẳng vào sổ (ops/guardian/board.py), không nằm trong lượt quét mỗi giờ.
    const scanAgents = data.agents.filter((x) => !SYSTEM_AGENTS.has(x.id));
    const marketLabel = (code: string | null) => (code ? data.markets.find((m) => m.code === code)?.display || code : "Cả công ty");
    const base = groups[view];
    const countBy = <K extends string>(pick: (a: Alert) => K) => base.reduce<Record<string, number>>((m, a) => { const k = pick(a); m[k] = (m[k] || 0) + 1; return m; }, {});
    const byAgent = countBy((a) => a.agent);
    const byMarket = countBy((a) => a.market || "ALL");
    const moneyAtRisk = groups.open.concat(groups.acked).reduce((s, a) => s + (a.money_vnd || 0), 0);
    const run = data.last_run;
    const blind = (run?.summary?.agents || []).filter((x) => x.error || x.failed_sources.length > 0);
    const isScanning = scanning || data.scanning;

    const pill = (active: boolean) => cn(
        "shrink-0 whitespace-nowrap rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors",
        active ? "border-orange-300 bg-orange-50 text-orange-700 dark:border-orange-500/30 dark:bg-orange-500/10 dark:text-orange-300"
            : "border-border bg-card text-muted-foreground hover:text-foreground",
    );

    return (
        <div className="space-y-4">
            {/* ── Đầu màn: lượt quét gần nhất + nút quét ── */}
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                    <h2 className="text-base font-semibold text-foreground">{isSystem ? "Sự cố & tự sửa" : "Cảnh báo"}</h2>
                    {isSystem ? (
                        <p className="mt-0.5 text-sm text-muted-foreground">
                            Bộ canh gác máy chủ soát 5 phút một lần: việc nền, vòng kéo số, dashboard, bot. Lỗi nào tự sửa được thì sửa rồi ghi lại ở đây; lỗi còn lại ghi kèm tiến độ xử lý.
                        </p>
                    ) : (
                        <>
                            <p className="mt-0.5 text-sm text-muted-foreground">
                                {scanAgents.length} agent tự quét mỗi giờ: {scanAgents.map((x) => x.label).join(" · ")}.
                            </p>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                                {run
                                    ? <>Quét gần nhất {clock(run.finished_at || run.started_at)} ({ago(run.finished_at || run.started_at, now)}){run.ok === false && <span className="font-semibold text-rose-600 dark:text-rose-400"> — lượt đó HỎNG{run.summary?.error ? `: ${run.summary.error}` : ""}</span>}.</>
                                    : "Chưa có lượt quét nào — bấm “Quét ngay”."}
                            </p>
                        </>
                    )}
                </div>
                {!isSystem && (
                    <button
                        onClick={scan} disabled={isScanning}
                        className="flex shrink-0 items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm font-medium text-foreground shadow-sm transition-colors hover:bg-muted disabled:opacity-60"
                    >
                        <RefreshCw className={cn("h-4 w-4", isScanning && "animate-spin")} />
                        {isScanning ? "Đang quét (1–2 phút)…" : "Quét ngay"}
                    </button>
                )}
            </div>

            {scanNote && <div className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm text-foreground">{scanNote}</div>}
            {error && <div className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">Không đọc lại được sổ: {error}</div>}
            {!isSystem && blind.length > 0 && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
                    Lượt quét gần nhất có agent không đọc đủ số: {blind.map((x) => `${agentLabel(x.id)}${x.error ? " (lỗi)" : ` (${x.failed_sources.length} màn)`}`).join(" · ")} — cảnh báo cũ của các agent này được giữ nguyên, chưa tự đóng.
                </div>
            )}

            {/* ── Ô đếm theo mức — bấm để lọc ── */}
            <div className={cn("grid gap-3", isSystem ? "grid-cols-3" : "grid-cols-2 md:grid-cols-4")}>
                {SEVERITIES.map((s) => {
                    const n = groups.open.filter((a) => a.severity === s).length;
                    const active = view === "open" && severity === s;
                    return (
                        <button
                            key={s}
                            onClick={() => { setView("open"); setSeverity(active ? null : s); }}
                            className={cn("rounded-xl border bg-card p-3 text-left shadow-sm transition-colors hover:bg-muted/40", active ? "border-orange-300 dark:border-orange-500/40" : "border-border")}
                        >
                            <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                                <span className={cn("h-2 w-2 rounded-full", SEVERITY[s].dot)} /> {SEVERITY[s].label}
                            </div>
                            <div className="mt-1 text-2xl font-semibold tabular-nums text-foreground">{n}</div>
                            <div className="text-[11px] text-muted-foreground">chưa ai nhận</div>
                        </button>
                    );
                })}
                {!isSystem && <div className="rounded-xl border border-border bg-card p-3 shadow-sm">
                    <div className="text-xs font-medium text-muted-foreground">Tiền đang nằm trong rủi ro</div>
                    <div className="mt-1 text-2xl font-semibold tabular-nums text-foreground">{moneyShort(moneyAtRisk) || "0"}</div>
                    <div className="text-[11px] text-muted-foreground">cộng các cảnh báo đang mở — có khoản tính trùng</div>
                </div>}
            </div>

            {/* ── Chọn nhóm: chưa nhận · đã nắm · đã hết ── */}
            <div className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl border border-border bg-muted/40 p-1">
                {([["open", "Chưa ai nhận", groups.open.length], ["acked", "Đã nắm", groups.acked.length], ["resolved", "Đã hết (7 ngày)", groups.resolved.length]] as [View, string, number][]).map(([id, label, n]) => (
                    <button
                        key={id} onClick={() => { setView(id); setSeverity(null); }}
                        className={cn("shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition-all", view === id ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
                    >
                        {label} <span className="tabular-nums text-muted-foreground">{n}</span>
                    </button>
                ))}
            </div>

            {/* ── Lọc theo agent, theo nước ── */}
            {!isSystem && <div className="space-y-2">
                <div className="flex gap-1.5 overflow-x-auto pb-0.5">
                    <button className={pill(!agent)} onClick={() => setAgent(null)}>Mọi agent</button>
                    {data.agents.filter((x) => byAgent[x.id]).map((x) => (
                        <button key={x.id} className={pill(agent === x.id)} onClick={() => setAgent(agent === x.id ? null : x.id)}>{x.label} {byAgent[x.id]}</button>
                    ))}
                </div>
                <div className="flex gap-1.5 overflow-x-auto pb-0.5">
                    <button className={pill(!market)} onClick={() => setMarket(null)}>Mọi nước</button>
                    {byMarket.ALL ? <button className={pill(market === "ALL")} onClick={() => setMarket(market === "ALL" ? null : "ALL")}>Cả công ty {byMarket.ALL}</button> : null}
                    {data.markets.filter((m) => byMarket[m.code]).map((m) => (
                        <button key={m.code} className={pill(market === m.code)} onClick={() => setMarket(market === m.code ? null : m.code)}>{m.display} {byMarket[m.code]}</button>
                    ))}
                </div>
            </div>}

            {/* ── Danh sách ── */}
            {shown.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
                    {view === "open" ? (base.length ? "Không có dòng nào khớp bộ lọc." : isSystem ? "Hệ thống đang chạy bình thường, không có sự cố nào đang mở. 🎉" : "Không có cảnh báo nào chưa nhận. 🎉")
                        : view === "acked" ? "Chưa có dòng nào được đánh dấu “Đã nắm”." : isSystem ? "7 ngày qua chưa có sự cố nào đã xong." : "7 ngày qua chưa có cảnh báo nào tự hết."}
                </div>
            ) : (
                <ul className="space-y-2.5">
                    {shown.map((a) => {
                        const sev = SEVERITY[a.severity] || SEVERITY.info;
                        // Nơi xử lý: một tab của dashboard, hoặc "admin:<slug>" = một mục của trang Quản trị.
                        const adminSection = a.tab?.startsWith("admin:") ? ADMIN_SECTIONS.find((s) => s.slug === a.tab!.slice(6)) : null;
                        const tabTarget = a.tab && !adminSection ? TAB_INFO[a.tab] : null;
                        const target = adminSection
                            ? { href: `/admin/${adminSection.slug}`, label: `Quản trị → ${adminSection.label}` }
                            : tabTarget ? { href: `/talpha/${tabTarget.slug}${a.tab_query ? `?${a.tab_query}` : ""}`, label: tabTarget.label } : null;
                        const money = moneyShort(a.money_vnd);
                        return (
                            <li key={a.key} className={cn("rounded-xl border border-l-4 border-border bg-card p-3.5 shadow-sm md:p-4", sev.border, a.status === "resolved" && "opacity-70")}>
                                <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium">
                                    <span className={cn("rounded-md px-1.5 py-0.5", sev.chip)}>{sev.label}</span>
                                    {!isSystem && <span className="rounded-md bg-muted px-1.5 py-0.5 text-muted-foreground">{agentLabel(a.agent)}</span>}
                                    {!isSystem && <span className="rounded-md bg-muted px-1.5 py-0.5 text-muted-foreground">{marketLabel(a.market)}</span>}
                                    {money && <span className="rounded-md bg-muted px-1.5 py-0.5 tabular-nums text-foreground">≈ {money}</span>}
                                    <span className="ml-auto font-normal text-muted-foreground" title={`Thấy lần đầu ${clock(a.first_seen_at)} · ${a.seen_count} lượt quét liên tiếp`}>
                                        {a.status === "resolved" ? `hết ${ago(a.resolved_at, now)}` : `từ ${ago(a.first_seen_at, now)}`}
                                    </span>
                                </div>
                                <h3 className="mt-2 text-[15px] font-semibold leading-snug text-foreground">{a.title}</h3>
                                {a.detail && <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{a.detail}</p>}
                                {a.action && (
                                    <p className="mt-2 rounded-lg bg-muted/50 px-2.5 py-1.5 text-sm leading-relaxed text-foreground">
                                        <span className="font-semibold">Việc cần làm:</span> {a.action}
                                    </p>
                                )}
                                {a.ack_at && (
                                    <p className="mt-2 text-xs text-muted-foreground">
                                        ✓ {a.ack_by_name || "Đã có người"} nắm {ago(a.ack_at, now)}{a.ack_note ? ` — “${a.ack_note}”` : ""}
                                    </p>
                                )}
                                {a.status === "open" && (
                                    <div className="mt-3 flex flex-wrap items-center gap-2">
                                        {target && (
                                            <Link
                                                href={target.href}
                                                className="flex items-center gap-1 rounded-lg bg-foreground px-2.5 py-1.5 text-xs font-medium text-background transition-opacity hover:opacity-85"
                                            >
                                                Mở {target.label} <ArrowUpRight className="h-3.5 w-3.5" />
                                            </Link>
                                        )}
                                        {a.ack_at ? (
                                            <button onClick={() => ack(a, false)} disabled={busyKey === a.key} className="flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50">
                                                <RotateCcw className="h-3.5 w-3.5" /> Bỏ dấu đã nắm
                                            </button>
                                        ) : (
                                            <button onClick={() => ack(a, true)} disabled={busyKey === a.key} className="flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-50">
                                                <Check className="h-3.5 w-3.5" /> Đã nắm
                                            </button>
                                        )}
                                    </div>
                                )}
                            </li>
                        );
                    })}
                </ul>
            )}

            <p className="text-xs text-muted-foreground">
                {isSystem
                    ? "Sự cố hết thì bộ canh gác tự chuyển dòng sang “Đã hết”; “Đã nắm” chỉ đẩy nó xuống."
                    : <>Rủi ro hết thì cảnh báo tự chuyển sang “Đã hết” ở lượt quét sau; “Đã nắm” chỉ đẩy nó xuống — nặng lên một mức là tự nổi lại.
                        Ngưỡng của từng agent sửa ở <code className="rounded bg-muted px-1">talpha_rules.json → risk_alerts</code>.</>}
            </p>
        </div>
    );
}
