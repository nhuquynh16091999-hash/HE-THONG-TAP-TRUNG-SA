"use client";

// Cài đặt theo page → Kiến thức: mục RIÊNG của page theo loại (sản phẩm, dịch vụ, chính sách, hướng dẫn sử dụng, FAQ…) + tải
// trả lời nhanh Pancake + học từ tin nhắn của page + mục page DÙNG CHUNG (theo nước + chung). Tất cả chỉ là dữ liệu cho AI đọc:
// AI chỉ trả lời bằng mục đang bật, không có dữ liệu thì chuyển Sale.
import { useEffect, useMemo, useRef, useState } from "react";
import { Bot, History, Pencil, Plus, RefreshCw, Search, Trash2, Upload, X } from "lucide-react";
import { cn } from "@/lib/utils";
import SearchableSelect from "@/components/ui/searchable-select";
import { ActionButton, Card, Empty, ErrorBox, Loading, Pager, Pill, api, btnCls, btnPrimary, fmtTime, inputCls, useApi } from "../shared";
import { KIND_CHOICES, KIND_LABELS, refSource, sourceLabel, type KbRow, type PageItem } from "./types";

type ListData = { rows: KbRow[]; total: number; page: number; size: number; sync_running: boolean; chat_sync_running: boolean; can_write_global: boolean };

function KbTable({ rows, onToggle, onEdit, onDelete, onHistory, showScope }: {
    rows: KbRow[]; onToggle: (r: KbRow) => void; onEdit: (r: KbRow) => void; onDelete: (r: KbRow) => void; onHistory: (id: number) => void; showScope?: boolean;
}) {
    return (
        <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                    <tr><th className="py-1.5 pr-2">Tiêu đề / nội dung</th><th className="pr-2">Loại · nguồn</th>{showScope && <th className="pr-2">Phạm vi</th>}<th className="pr-2">Cập nhật</th><th className="pr-2">AI dùng</th><th /></tr>
                </thead>
                <tbody>
                    {rows.map((r) => (
                        <tr key={r.id} className={cn("border-t border-border/50 align-top", !r.enabled && "opacity-60")}>
                            <td className="max-w-[380px] py-1.5 pr-2">
                                <div className="font-medium">{r.title}</div>
                                <div className="line-clamp-2 text-xs text-muted-foreground">{r.content}</div>
                                {r.variants && r.variants.length > 0 && (
                                    <div className="mt-0.5 text-[11px] text-muted-foreground">
                                        {r.variants.slice(0, 4).map((v) => `${v.name}${v.price !== null ? ` ${v.price} ${r.currency || ""}` : ""}${v.stock !== null ? ` (${v.stock > 0 ? "còn" : "hết"})` : ""}`).join(" · ")}
                                        {r.variants.length > 4 ? ` · +${r.variants.length - 4}` : ""}
                                    </div>
                                )}
                            </td>
                            <td className="pr-2 text-xs">{KIND_LABELS[r.kind] || r.kind}<div className="text-muted-foreground">{sourceLabel(r)}</div></td>
                            {showScope && <td className="pr-2 text-xs">{r.scope === "global" ? "Chung" : r.scope === "market" ? `Nước ${r.market}` : "Page này"}</td>}
                            <td className="whitespace-nowrap pr-2 text-xs text-muted-foreground">{fmtTime(r.updated_at)}{r.synced_at ? <div>{refSource(r.source_ref) === "pancake_chat" ? "học" : refSource(r.source_ref) === "pancake_qr" ? "tải file" : "POS"}: {fmtTime(r.synced_at)}</div> : null}</td>
                            <td className="pr-2">
                                <button type="button" onClick={() => onToggle(r)} title="Bật / tắt">
                                    {r.enabled ? <Pill tone="green">Đang bật</Pill> : <Pill tone={r.disabled_reason?.startsWith("chờ duyệt") ? "amber" : "slate"}>{r.disabled_reason?.startsWith("chờ duyệt") ? "Chờ duyệt — bấm để bật" : `Tắt${r.disabled_reason === "not_in_pos" ? " · hết trên POS" : ""}`}</Pill>}
                                </button>
                                {r.valid_until && <div className="mt-0.5 text-[11px] text-muted-foreground">hạn {fmtTime(r.valid_until)}</div>}
                            </td>
                            <td className="whitespace-nowrap text-right">
                                <button type="button" className="p-1 text-muted-foreground hover:text-foreground" title="Lịch sử" onClick={() => onHistory(r.id)}><History className="h-4 w-4" /></button>
                                {r.source !== "pos_sync" && <>
                                    <button type="button" className="p-1 text-muted-foreground hover:text-foreground" title="Sửa" onClick={() => onEdit(r)}><Pencil className="h-4 w-4" /></button>
                                    <button type="button" className="p-1 text-muted-foreground hover:text-rose-500" title="Xoá" onClick={() => onDelete(r)}><Trash2 className="h-4 w-4" /></button>
                                </>}
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

export function PageKnowledge({ page, canManage, flash, onChanged }: {
    page: PageItem; canManage: boolean; flash: { ok: (t: string) => void; err: (e: unknown) => void }; onChanged: () => void;
}) {
    const [kind, setKind] = useState("");
    const [q, setQ] = useState(""), [qInput, setQInput] = useState("");
    const [p, setP] = useState(1);
    const [editing, setEditing] = useState<KbRow | "new" | null>(null);
    const [historyId, setHistoryId] = useState<number | null>(null);
    const [showShared, setShowShared] = useState(false);
    const [sp, setSp] = useState(1);
    const ownUrl = useMemo(() => `/api/talpha/ai-chatbot/knowledge?${new URLSearchParams({
        page_id: page.page_id, page: String(p), size: "25", ...(kind ? { kind } : {}), ...(q ? { q } : {}),
    })}`, [page.page_id, p, kind, q]);
    const own = useApi<ListData>(ownUrl);
    const sharedUrl = showShared ? `/api/talpha/ai-chatbot/knowledge?${new URLSearchParams({
        inherit_page: page.page_id, page: String(sp), size: "25", ...(kind ? { kind } : {}), ...(q ? { q } : {}),
    })}` : null;
    const shared = useApi<ListData>(sharedUrl);
    const reload = () => { own.reload(); if (showShared) shared.reload(); onChanged(); };

    const toggle = async (r: KbRow) => {
        try { await api("/api/talpha/ai-chatbot/knowledge", { json: { action: "toggle", id: r.id, enabled: !r.enabled } }); reload(); }
        catch (e) { flash.err(e); }
    };
    const remove = async (r: KbRow) => {
        if (!window.confirm(`Xoá mục "${r.title}"? (xoá mềm — lịch sử vẫn giữ)`)) return;
        try { await api(`/api/talpha/ai-chatbot/knowledge?id=${r.id}`, { method: "DELETE" }); flash.ok("Đã xoá"); reload(); }
        catch (e) { flash.err(e); }
    };
    const counts = page.kb_by_kind || {};
    return (
        <div className="space-y-3">
            <QuickReplies page={page} onDone={reload} canManage={canManage} flash={flash} />
            <Card title={`Kiến thức riêng của page (${own.data?.total ?? "…"})`} actions={
                <button type="button" className={btnPrimary} onClick={() => setEditing("new")}><Plus className="h-4 w-4" /> Thêm kiến thức</button>
            }>
                <div className="mb-2 flex flex-wrap items-center gap-1.5">
                    {[["", "Tất cả"], ...KIND_CHOICES.map((k) => [k, KIND_LABELS[k]])].map(([k, l]) => (
                        <button key={k} type="button" onClick={() => { setKind(k); setP(1); setSp(1); }}
                            className={cn("rounded-full border px-2.5 py-0.5 text-xs", kind === k ? "border-orange-400 bg-orange-50 text-orange-700 dark:bg-orange-500/10 dark:text-orange-300" : "border-border hover:bg-muted")}>
                            {l}{k && counts[k] ? ` · ${counts[k]}` : ""}
                        </button>
                    ))}
                    <form className="ml-auto flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); setQ(qInput.trim()); setP(1); setSp(1); }}>
                        <input className={cn(inputCls, "w-48")} placeholder="Tìm (không dấu được)" value={qInput} onChange={(e) => setQInput(e.target.value)} />
                        <button type="submit" className={btnCls} aria-label="Tìm"><Search className="h-4 w-4" /></button>
                    </form>
                </div>
                {own.error ? <ErrorBox>{own.error}</ErrorBox> : !own.data ? <Loading /> : own.data.rows.length ? (
                    <>
                        <KbTable rows={own.data.rows} onToggle={toggle} onEdit={(r) => setEditing(r)} onDelete={remove} onHistory={setHistoryId} />
                        <Pager page={own.data.page} size={own.data.size} total={own.data.total} onPage={setP} />
                    </>
                ) : <Empty>Chưa có mục {kind ? `"${KIND_LABELS[kind]}" ` : ""}nào của page này. Bấm <b>Thêm kiến thức</b> hoặc tải file trả lời nhanh ở trên.</Empty>}
            </Card>

            <Card title="Kiến thức dùng chung page này cũng dùng" actions={
                <button type="button" className={btnCls} onClick={() => setShowShared((v) => !v)}>{showShared ? "Ẩn" : "Xem"}</button>
            }>
                <p className="text-xs text-muted-foreground">Sản phẩm POS + chính sách theo nước {page.market || "(page chưa gán nước — chỉ có mục chung)"} và mục chung mọi page.
                    Sửa một mục ở đây là sửa cho MỌI page dùng nó.</p>
                {showShared && (shared.error ? <ErrorBox>{shared.error}</ErrorBox> : !shared.data ? <Loading /> : shared.data.rows.length ? (
                    <div className="mt-2">
                        {shared.data.can_write_global && <SyncPos onDone={reload} flash={flash} running={shared.data.sync_running} />}
                        <KbTable rows={shared.data.rows} showScope onToggle={toggle} onEdit={(r) => setEditing(r)} onDelete={remove} onHistory={setHistoryId} />
                        <Pager page={shared.data.page} size={shared.data.size} total={shared.data.total} onPage={setSp} />
                    </div>
                ) : <p className="mt-2 text-xs text-muted-foreground">Không có mục dùng chung nào khớp.</p>)}
            </Card>

            {editing && <KbForm entry={editing === "new" ? null : editing} page={page} canWriteGlobal={!!own.data?.can_write_global}
                onClose={() => setEditing(null)} onSaved={() => { setEditing(null); flash.ok("Đã lưu"); reload(); }} />}
            {historyId !== null && <KbHistory id={historyId} onClose={() => setHistoryId(null)} />}
        </div>
    );
}

function SyncPos({ onDone, flash, running }: { onDone: () => void; flash: { ok: (t: string) => void; err: (e: unknown) => void }; running: boolean }) {
    const sync = async () => {
        try {
            const r = await api<{ results: { market: string; fetched: number; inserted: number; updated: number; disabled: number; error: string | null }[] }>(
                "/api/talpha/ai-chatbot/knowledge", { json: { action: "sync" } });
            flash.ok(`Đồng bộ POS xong: ${r.results.map((x) => `${x.market} ${x.fetched} SP (+${x.inserted} ~${x.updated} -${x.disabled})${x.error ? ` ⚠ ${x.error}` : ""}`).join(" · ") || "không shop nào"}`);
            onDone();
        } catch (e) { flash.err(e); }
    };
    return <div className="mb-2 flex justify-end"><ActionButton onClick={sync} disabled={running}><RefreshCw className="h-3.5 w-3.5" /> Đồng bộ sản phẩm POS ngay</ActionButton></div>;
}

/** Trả lời nhanh Pancake của page này + học từ tin nhắn của page này. */
function QuickReplies({ page, onDone, canManage, flash }: { page: PageItem; onDone: () => void; canManage: boolean; flash: { ok: (t: string) => void; err: (e: unknown) => void } }) {
    const inputRef = useRef<HTMLInputElement>(null);
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
    const upload = async (file: File | undefined) => {
        if (!file) return;
        if (!/\.xlsx$/i.test(file.name)) { setMsg({ ok: false, text: "Chỉ nhận file .xlsx xuất từ Pancake (Trả lời nhanh → Xuất)" }); return; }
        setBusy(true); setMsg(null);
        try {
            const fd = new FormData();
            fd.append("file", file);
            fd.append("page_id", page.page_id);
            const r = await api<{ total: number; inserted: number; updated: number; unchanged: number; disabled: number; skipped: { shortcut: string }[] }>(
                "/api/talpha/ai-chatbot/knowledge/import", { method: "POST", body: fd });
            setMsg({ ok: true, text: `Đọc ${r.total} câu → thêm ${r.inserted}, cập nhật ${r.updated}, giữ nguyên ${r.unchanged}`
                + `${r.disabled ? `, tắt ${r.disabled} câu không còn trong file` : ""}${r.skipped.length ? ` · bỏ ${r.skipped.length} mẫu điền thông tin` : ""} · AI đang viết từ khoá tìm kiếm (~nửa phút)` });
            onDone();
        } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) }); }
        finally { setBusy(false); }
    };
    const learn = async () => {
        try {
            await api("/api/talpha/ai-chatbot/knowledge", { json: { action: "sync_chat", page_ids: [page.page_id] } });
            flash.ok("Đang học từ tin nhắn Pancake của page (một lượt AI, vài chục giây) — xong thì mục mới hiện trong danh sách");
            setTimeout(onDone, 30_000);
        } catch (e) { flash.err(e); }
    };
    const has = (page.qr_active || 0) + (page.qr_disabled || 0) > 0;
    return (
        <Card title={<span className="flex items-center gap-2"><Upload className="h-4 w-4 text-orange-500" /> Trả lời nhanh Pancake</span>} actions={<>
            <button type="button" className={has ? btnCls : btnPrimary} disabled={busy} onClick={() => { if (inputRef.current) { inputRef.current.value = ""; inputRef.current.click(); } }}>
                {busy ? "Đang tải…" : has ? "Tải lại file" : "Tải file"}</button>
            {canManage && <ActionButton onClick={learn} title="Rút sản phẩm, giá, chính sách từ tin mẫu sale / bot đã gửi trong Pancake của page này"><Bot className="h-3.5 w-3.5" /> Học từ tin nhắn</ActionButton>}
        </>}>
            <input ref={inputRef} type="file" accept=".xlsx" className="hidden" onChange={(e) => upload(e.target.files?.[0])} aria-label="File trả lời nhanh" />
            <p className="text-xs text-muted-foreground">Trên Pancake: <b>Cài đặt page → Trả lời nhanh → Xuất file Excel</b>, rồi tải lên đây. Mỗi câu trả lời sẵn thành một mục kiến thức của page (giữ nguyên chữ);
                tải lại file mới thì cập nhật theo file, câu không còn trong file tự tắt.</p>
            <p className="mt-1 text-xs">
                {has ? <><Pill tone={page.qr_active ? "green" : "slate"}>{page.qr_active} câu đang dùng</Pill>{page.qr_disabled ? <span className="ml-1 text-muted-foreground">· {page.qr_disabled} câu đã tắt</span> : null}
                    <span className="ml-1 text-muted-foreground">· tải {page.qr_last_upload_at ? fmtTime(page.qr_last_upload_at) : "—"}{page.qr_last_by ? ` · ${page.qr_last_by}` : ""}
                        {page.qr_active ? ` · từ khoá AI ${(page.qr_kw_done || 0) >= (page.qr_active || 0) ? "xong" : `${page.qr_kw_done || 0}/${page.qr_active}`}` : ""}</span></> : <span className="text-muted-foreground">Chưa tải file nào.</span>}
                {page.chat_kb ? <span className="ml-2 text-muted-foreground">· tự học từ tin nhắn: {page.chat_kb} mục</span> : null}
            </p>
            {msg && <p className={cn("mt-1 text-xs", msg.ok ? "text-emerald-600" : "text-rose-600")}>{msg.text}</p>}
        </Card>
    );
}

/** Thêm / sửa mục kiến thức. Mặc định cho RIÊNG page này; được thì chọn áp dụng cho cả nước / mọi page. */
function KbForm({ entry, page, canWriteGlobal, onClose, onSaved }: { entry: KbRow | null; page: PageItem; canWriteGlobal: boolean; onClose: () => void; onSaved: () => void }) {
    const [f, setF] = useState(() => ({
        scope: entry?.scope || "page", kind: entry?.kind || "faq", title: entry?.title || "", content: "",
        keywords: (entry?.keywords || []).join(", "), valid_until: entry?.valid_until ? entry.valid_until.slice(0, 10) : "", enabled: entry ? entry.enabled : true,
    }));
    const [loaded, setLoaded] = useState(!entry);
    const [err, setErr] = useState("");
    const set = (k: string, v: unknown) => setF((x) => ({ ...x, [k]: v }));
    useEffect(() => {
        if (!entry) return;
        let cancelled = false;
        api<{ entry: { content: string } }>(`/api/talpha/ai-chatbot/knowledge?id=${entry.id}`)
            .then((d) => { if (!cancelled) { setF((x) => ({ ...x, content: d.entry.content })); setLoaded(true); } })
            .catch((e) => { if (!cancelled) setErr(String(e?.message || e)); });
        return () => { cancelled = true; };
    }, [entry]);
    const save = async () => {
        setErr("");
        try {
            const body = {
                ...f, id: entry?.id,
                market: f.scope === "market" ? (entry?.scope === "market" ? entry.market : page.market) : null,
                page_id: f.scope === "page" ? (entry?.scope === "page" ? entry.page_id : page.page_id) : null,
                valid_until: f.valid_until || null,
            };
            await api("/api/talpha/ai-chatbot/knowledge", { method: entry ? "PUT" : "POST", json: body });
            onSaved();
        } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    };
    const hints: Record<string, string> = {
        product: "Tên sản phẩm + công dụng, thành phần, kích thước, chất liệu… (giá / tồn kho chính thức lấy từ POS)",
        service: "VD: Khắc tên miễn phí, gói quà, tư vấn size",
        policy: "VD: Đổi trả trong 7 ngày, giao hàng 3–5 ngày, thanh toán khi nhận hàng (COD)",
        guide: "VD: Cách dùng kem / cách đeo / bảo quản trang sức",
        faq: "Câu khách hay hỏi + câu trả lời",
    };
    return (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/30 p-4" onClick={onClose}>
            <div className="w-full max-w-2xl rounded-xl bg-background p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
                <div className="mb-3 flex items-center"><h3 className="text-base font-semibold">{entry ? "Sửa kiến thức" : `Thêm kiến thức — ${page.name}`}</h3>
                    <button type="button" className={cn(btnCls, "ml-auto")} onClick={onClose} aria-label="Đóng"><X className="h-4 w-4" /></button></div>
                {!loaded ? <Loading /> : (
                    <div className="grid gap-3 md:grid-cols-2">
                        <div className="text-sm">Loại
                            <SearchableSelect ariaLabel="Loại kiến thức" placeholder="Chọn loại" value={f.kind} onChange={(v) => set("kind", v)}
                                options={[...KIND_CHOICES.map((k) => ({ value: k as string, label: KIND_LABELS[k] })),
                                    ...(entry && !(KIND_CHOICES as readonly string[]).includes(entry.kind) ? [{ value: entry.kind, label: KIND_LABELS[entry.kind] || entry.kind }] : [])]} /></div>
                        <div className="text-sm">Áp dụng cho
                            <SearchableSelect ariaLabel="Áp dụng cho" placeholder="Chọn phạm vi" value={f.scope} onChange={(v) => set("scope", v)}
                                options={[{ value: "page", label: "Riêng page này" },
                                    ...((page.market || entry?.scope === "market") ? [{ value: "market", label: `Mọi page nước ${entry?.scope === "market" ? entry.market : page.market}` }] : []),
                                    ...((canWriteGlobal || entry?.scope === "global") ? [{ value: "global", label: "Mọi page" }] : [])]} /></div>
                        <label className="text-sm md:col-span-2">Tiêu đề / câu hỏi
                            <input className={inputCls} value={f.title} maxLength={300} onChange={(e) => set("title", e.target.value)} placeholder="VD: Chính sách đổi trả" /></label>
                        <label className="text-sm md:col-span-2">Nội dung (AI chỉ nói những gì viết ở đây)
                            <textarea className={cn(inputCls, "min-h-[160px]")} value={f.content} maxLength={8000} onChange={(e) => set("content", e.target.value)} placeholder={hints[f.kind] || ""} /></label>
                        <label className="text-sm">Từ khoá (phẩy ngăn cách)
                            <input className={inputCls} value={f.keywords} onChange={(e) => set("keywords", e.target.value)} placeholder="doi tra, hoan tien, return" /></label>
                        <label className="text-sm">Hết hiệu lực (tuỳ chọn — vd khuyến mãi)
                            <input type="date" className={inputCls} value={f.valid_until} onChange={(e) => set("valid_until", e.target.value)} /></label>
                        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.enabled} onChange={(e) => set("enabled", e.target.checked)} /> Bật cho AI dùng</label>
                    </div>
                )}
                {err && <div className="mt-3"><ErrorBox>{err}</ErrorBox></div>}
                <div className="mt-4 flex justify-end gap-2"><button type="button" className={btnCls} onClick={onClose}>Huỷ</button>
                    <ActionButton primary onClick={save} disabled={!loaded}>Lưu</ActionButton></div>
            </div>
        </div>
    );
}

function KbHistory({ id, onClose }: { id: number; onClose: () => void }) {
    const { data, error } = useApi<any>(`/api/talpha/ai-chatbot/knowledge?id=${id}`);
    return (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/30" onClick={onClose}>
            <aside className="h-full w-full max-w-xl overflow-y-auto bg-background p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
                <div className="mb-3 flex items-center"><h3 className="text-base font-semibold">Nguồn + lịch sử cập nhật</h3>
                    <button type="button" className={cn(btnCls, "ml-auto")} onClick={onClose} aria-label="Đóng"><X className="h-4 w-4" /></button></div>
                {error && <ErrorBox>{error}</ErrorBox>}
                {!data && !error && <Loading />}
                {data && (
                    <div className="space-y-3 text-sm">
                        <div><div className="font-medium">{data.entry.title}</div>
                            <div className="text-xs text-muted-foreground">#{data.entry.id} · {sourceLabel({ source: data.entry.source, source_ref: data.entry.sourceRef })} · tạo {fmtTime(data.entry.createdAt)} bởi {data.entry.createdBy || "—"}</div></div>
                        <p className="whitespace-pre-wrap rounded-lg bg-muted/50 p-2 text-xs">{data.entry.content}</p>
                        <ol className="space-y-2">
                            {data.revisions.map((r: any) => (
                                <li key={r.id} className="rounded-lg border border-border p-2 text-xs">
                                    <div className="flex gap-2"><b>{r.action}</b><span className="text-muted-foreground">{fmtTime(r.at)} · {r.actor || "—"}</span></div>
                                    {r.after?.content && r.before?.content && r.after.content !== r.before.content && (
                                        <div className="mt-1 grid gap-1 md:grid-cols-2"><p className="whitespace-pre-wrap text-rose-600 line-through dark:text-rose-400">{r.before.content.slice(0, 400)}</p>
                                            <p className="whitespace-pre-wrap text-emerald-700 dark:text-emerald-400">{r.after.content.slice(0, 400)}</p></div>
                                    )}
                                </li>
                            ))}
                            {!data.revisions.length && <li className="text-xs text-muted-foreground">Chưa có lịch sử.</li>}
                        </ol>
                    </div>
                )}
            </aside>
        </div>
    );
}
