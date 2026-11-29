"use client";

// Cài đặt theo page — cột trái: page ĐÃ CHỌN (tìm, công tắc bật / tắt nhanh) + hộp "Thêm page" (tìm page chưa chọn trong hộp
// thư Pancake, "Tải lại từ Pancake" khi page mới nối chưa có).
import { useEffect, useMemo, useState } from "react";
import { Plus, RefreshCw, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { ActionButton, ErrorBox, Loading, Pill, api, btnCls, fmtTime, inputCls } from "../shared";
import { STATUS_TONE, type Candidate, type PageItem } from "./types";

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();

export function Switch({ on, onChange, disabled, label }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
    return (
        <button type="button" role="switch" aria-checked={on} aria-label={label} title={label} disabled={disabled}
            onClick={(e) => { e.stopPropagation(); onChange(!on); }}
            className={cn("relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50",
                on ? "bg-emerald-500" : "bg-slate-300 dark:bg-slate-600")}>
            <span className={cn("inline-block h-4 w-4 rounded-full bg-white shadow transition-transform", on ? "translate-x-4" : "translate-x-0.5")} />
        </button>
    );
}

export function PageList({ pages, selectedId, onSelect, onToggle, onAdd, canManage }: {
    pages: PageItem[]; selectedId: string | null; onSelect: (id: string) => void; onToggle: (p: PageItem, on: boolean) => void;
    onAdd: () => void; canManage: boolean;
}) {
    const [filter, setFilter] = useState("");
    const rows = useMemo(() => {
        const f = fold(filter.trim());
        return pages.filter((p) => !f || fold(`${p.name} ${p.market || ""} ${p.page_id}`).includes(f))
            .sort((a, b) => Number(b.on) - Number(a.on) || a.name.localeCompare(b.name));
    }, [pages, filter]);
    const running = pages.filter((p) => p.enabled).length;
    return (
        <section className="rounded-xl border border-border bg-card p-3">
            <div className="mb-2 flex items-center gap-2">
                <h3 className="text-sm font-semibold">Page ({running} đang chạy / {pages.length})</h3>
                {canManage && <button type="button" className={cn(btnCls, "ml-auto px-2 py-1 text-xs")} onClick={onAdd}><Plus className="h-3.5 w-3.5" /> Thêm page</button>}
            </div>
            <div className="relative mb-2">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-muted-foreground" />
                <input className={cn(inputCls, "pl-8")} placeholder="Tìm page (không dấu được)" value={filter} onChange={(e) => setFilter(e.target.value)} />
            </div>
            <ul className="max-h-[70vh] space-y-1 overflow-y-auto">
                {rows.map((p) => (
                    <li key={p.page_id}>
                        <div role="button" tabIndex={0} onClick={() => onSelect(p.page_id)} onKeyDown={(e) => { if (e.key === "Enter") onSelect(p.page_id); }}
                            className={cn("flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-muted",
                                selectedId === p.page_id && "bg-orange-50 ring-1 ring-orange-300 dark:bg-orange-500/10 dark:ring-orange-500/40")}>
                            <span className={cn("h-2 w-2 shrink-0 rounded-full", p.enabled ? "bg-emerald-500" : p.on ? "bg-amber-500" : "bg-slate-300 dark:bg-slate-600")}
                                title={p.status_label} />
                            <span className="min-w-0 flex-1">
                                <span className="block truncate">{p.name}</span>
                                <span className="block truncate text-[11px] text-muted-foreground">{p.market || "chưa gán nước"}{p.on && !p.enabled ? ` · ${p.status_label}` : ""}</span>
                            </span>
                            {canManage && <Switch on={p.on} label={p.on ? "Tắt AI cho page này" : "Bật AI cho page này"} onChange={(v) => onToggle(p, v)} />}
                        </div>
                    </li>
                ))}
                {!rows.length && (
                    <li className="px-2 py-6 text-center text-xs text-muted-foreground">
                        {pages.length ? "Không có page nào khớp." : canManage ? <>Chưa chọn page nào — bấm <b>Thêm page</b>.</> : "Chưa có page nào được chọn."}
                    </li>
                )}
            </ul>
        </section>
    );
}

/** Hộp thêm page: tìm page CHƯA chọn (page có tin gần nhất đứng trước), bấm Chọn. */
export function AddPageDialog({ onClose, onAdded }: { onClose: () => void; onAdded: (id: string) => void }) {
    const [q, setQ] = useState("");
    const [debounced, setDebounced] = useState("");
    const [rows, setRows] = useState<Candidate[] | null>(null);
    const [err, setErr] = useState("");
    const [msg, setMsg] = useState("");
    const [busy, setBusy] = useState<string | null>(null);
    const [nonce, setNonce] = useState(0);
    useEffect(() => { const t = setTimeout(() => setDebounced(q.trim()), 300); return () => clearTimeout(t); }, [q]);
    useEffect(() => {
        let cancelled = false;
        api<{ pages: Candidate[] }>(`/api/talpha/ai-chatbot/pages?candidates=1${debounced ? `&q=${encodeURIComponent(debounced)}` : ""}`)
            .then((r) => { if (!cancelled) { setRows(r.pages); setErr(""); } })
            .catch((e) => { if (!cancelled) setErr(e instanceof Error ? e.message : String(e)); });
        return () => { cancelled = true; };
    }, [debounced, nonce]);
    const choose = async (c: Candidate) => {
        setBusy(c.page_id);
        try { await api("/api/talpha/ai-chatbot/pages", { json: { action: "select", page_id: c.page_id } }); onAdded(c.page_id); }
        catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
        finally { setBusy(null); }
    };
    const reload = async () => {
        setMsg(""); setErr("");
        try {
            const r = await api<{ seen: number; added: { name: string }[]; found: number; saved: number; errors: string[]; inbox_sync_queued: boolean }>(
                "/api/talpha/ai-chatbot/pages", { json: { action: "reload" } });
            setMsg(`Pancake đang nối ${r.seen} page · ${r.added.length ? `thêm mới ${r.added.length}: ${r.added.map((a) => a.name).join(", ")}` : "không có page mới"}`
                + ` · token page đọc được ${r.found}, lưu mới ${r.saved}${r.errors.length ? ` · lỗi: ${r.errors.join("; ")}` : ""}`);
            setNonce((n) => n + 1);
        } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    };
    return (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/30 p-4" onClick={onClose}>
            <div className="w-full max-w-xl rounded-xl bg-background p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
                <div className="mb-3 flex items-center gap-2"><h3 className="text-base font-semibold">Thêm page</h3>
                    <button type="button" className={cn(btnCls, "ml-auto")} onClick={onClose} aria-label="Đóng"><X className="h-4 w-4" /></button></div>
                <p className="mb-2 text-xs text-muted-foreground">Chỉ page được chọn mới hiện ở đây và mới được AI xét. Page mới chọn để <b>TẮT</b> — nhập kiến thức, chạy thử rồi mới bật.</p>
                <div className="mb-2 flex gap-2">
                    <input autoFocus className={inputCls} placeholder="Tìm tên page / mã page" value={q} onChange={(e) => setQ(e.target.value)} />
                    <ActionButton onClick={reload} title="Page vừa nối Pancake chưa có trong danh sách → hỏi Pancake ngay"><RefreshCw className="h-3.5 w-3.5" /> Tải lại từ Pancake</ActionButton>
                </div>
                {msg && <p className="mb-2 text-xs text-emerald-700 dark:text-emerald-400">{msg}</p>}
                {err && <div className="mb-2"><ErrorBox>{err}</ErrorBox></div>}
                {!rows ? <Loading /> : (
                    <ul className="max-h-[55vh] divide-y divide-border/60 overflow-y-auto">
                        {rows.map((c) => (
                            <li key={c.page_id} className="flex items-center gap-2 py-2 text-sm">
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate">{c.name}</span>
                                    <span className="block text-[11px] text-muted-foreground">{c.page_id} · {c.market || "chưa gán nước"}
                                        {c.last_message_at ? ` · tin cuối ${fmtTime(c.last_message_at)}` : " · chưa có tin"}{c.last_error_code ? ` · lỗi ${c.last_error_code}` : ""}</span>
                                </span>
                                {c.has_kb && <Pill tone="blue">có kiến thức</Pill>}
                                <button type="button" className={btnCls} disabled={busy !== null} onClick={() => choose(c)}>{busy === c.page_id ? "Đang chọn…" : "Chọn"}</button>
                            </li>
                        ))}
                        {!rows.length && <li className="py-6 text-center text-xs text-muted-foreground">Không có page nào khớp — page mới nối Pancake thì bấm <b>Tải lại từ Pancake</b>.</li>}
                    </ul>
                )}
            </div>
        </div>
    );
}

export function StatusPill({ p }: { p: PageItem }) {
    return <Pill tone={STATUS_TONE[p.status] || "slate"}>{p.status_label}</Pill>;
}
