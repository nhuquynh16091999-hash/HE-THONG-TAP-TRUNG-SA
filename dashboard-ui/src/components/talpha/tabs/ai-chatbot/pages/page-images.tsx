"use client";

// Cài đặt theo page → Ảnh: ảnh sản phẩm + ảnh phản hồi của khách. Gắn ảnh với mục kiến thức (sản phẩm, FAQ…) thì AI được gửi
// kèm khi trả lời bằng đúng mục đó; ảnh phản hồi không gắn = ảnh chung của page (luật gửi ở tab Cài đặt → Gửi ảnh).
import { useEffect, useRef, useState } from "react";
import { ImagePlus, Link2, Trash2, Unlink, X } from "lucide-react";
import { cn } from "@/lib/utils";
import SearchableSelect from "@/components/ui/searchable-select";
import { Card, Empty, ErrorBox, Loading, Notice, Pill, api, btnCls, inputCls, useApi } from "../shared";
import { KIND_LABELS, type KbRow, type PageItem } from "./types";

type Img = {
    id: number; entry_id: number | null; kind: "product" | "feedback"; title: string; mime: string; size: number; enabled: boolean;
    created_at: string | null; created_by: string | null; entry_title: string | null; entry_kind: string | null; entry_scope: string | null;
};
type Entry = { id: number; title: string; kind: string; scope: string };

const KIND_IMG: Record<string, string> = { product: "Ảnh sản phẩm", feedback: "Ảnh phản hồi của khách" };

/** Tìm mục kiến thức page dùng được (riêng + theo nước + chung) để gắn ảnh. */
function EntryPicker({ pageId, value, onChange }: { pageId: string; value: Entry | null; onChange: (e: Entry | null) => void }) {
    const [q, setQ] = useState("");
    const [rows, setRows] = useState<Entry[]>([]);
    const [open, setOpen] = useState(false);
    useEffect(() => {
        if (!open) return;
        let cancelled = false;
        const t = setTimeout(async () => {
            const qs = (extra: Record<string, string>) => new URLSearchParams({ size: "15", enabled: "1", ...(q.trim() ? { q: q.trim() } : {}), ...extra });
            try {
                const [own, shared] = await Promise.all([
                    api<{ rows: KbRow[] }>(`/api/talpha/ai-chatbot/knowledge?${qs({ page_id: pageId })}`),
                    api<{ rows: KbRow[] }>(`/api/talpha/ai-chatbot/knowledge?${qs({ inherit_page: pageId })}`),
                ]);
                if (!cancelled) setRows([...own.rows, ...shared.rows].map((r) => ({ id: r.id, title: r.title, kind: r.kind, scope: r.scope })));
            } catch { if (!cancelled) setRows([]); }
        }, 250);
        return () => { cancelled = true; clearTimeout(t); };
    }, [q, open, pageId]);
    if (value) {
        return (
            <span className="inline-flex max-w-full items-center gap-1 rounded-lg bg-muted px-2 py-1 text-xs">
                <Link2 className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{KIND_LABELS[value.kind] || value.kind}: {value.title}</span>
                <button type="button" onClick={() => onChange(null)} aria-label="Bỏ gắn" className="shrink-0 text-muted-foreground hover:text-foreground"><X className="h-3.5 w-3.5" /></button>
            </span>
        );
    }
    return (
        <div className="relative">
            <input className={inputCls} placeholder="Gắn với mục kiến thức (gõ tên sản phẩm…)" value={q} onFocus={() => setOpen(true)}
                onBlur={() => setTimeout(() => setOpen(false), 200)} onChange={(e) => setQ(e.target.value)} />
            {open && rows.length > 0 && (
                <ul className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-border bg-background shadow-lg">
                    {rows.map((r) => (
                        <li key={r.id}><button type="button" className="w-full px-3 py-1.5 text-left text-xs hover:bg-muted" onMouseDown={() => { onChange(r); setQ(""); setOpen(false); }}>
                            <b>{KIND_LABELS[r.kind] || r.kind}</b> · {r.title}<span className="text-muted-foreground"> · {r.scope === "page" ? "riêng page" : r.scope === "market" ? "theo nước" : "chung"}</span>
                        </button></li>
                    ))}
                </ul>
            )}
        </div>
    );
}

export function PageImages({ page, flash }: { page: PageItem; flash: { ok: (t: string) => void; err: (e: unknown) => void } }) {
    const { data, error, reload } = useApi<{ images: Img[] }>(`/api/talpha/ai-chatbot/images?page_id=${encodeURIComponent(page.page_id)}`);
    const [kind, setKind] = useState<"product" | "feedback">("product");
    const [title, setTitle] = useState("");
    const [entry, setEntry] = useState<Entry | null>(null);
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
    const [linking, setLinking] = useState<number | null>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    const upload = async (files: FileList | null) => {
        if (!files?.length) return;
        setBusy(true); setMsg(null);
        let okN = 0;
        const errs: string[] = [];
        for (const file of Array.from(files).slice(0, 20)) {
            const fd = new FormData();
            fd.append("file", file); fd.append("page_id", page.page_id); fd.append("kind", kind);
            fd.append("title", files.length === 1 && title.trim() ? title.trim() : file.name.replace(/\.[^.]+$/, ""));
            if (entry) fd.append("entry_id", String(entry.id));
            try { await api("/api/talpha/ai-chatbot/images", { method: "POST", body: fd }); okN++; }
            catch (e) { errs.push(`${file.name}: ${e instanceof Error ? e.message : String(e)}`); }
        }
        setMsg({ ok: !errs.length, text: `Đã tải ${okN} ảnh${errs.length ? ` · lỗi: ${errs.join("; ")}` : ""}` });
        setBusy(false); setTitle(""); reload();
    };
    const patch = async (id: number, body: Record<string, unknown>) => {
        try { await api("/api/talpha/ai-chatbot/images", { method: "PUT", json: { id, ...body } }); reload(); }
        catch (e) { flash.err(e); }
    };
    const remove = async (im: Img) => {
        if (!window.confirm(`Xoá ảnh "${im.title || `#${im.id}`}"? AI sẽ không gửi ảnh này nữa.`)) return;
        try { await api(`/api/talpha/ai-chatbot/images?id=${im.id}`, { method: "DELETE" }); flash.ok("Đã xoá ảnh"); reload(); }
        catch (e) { flash.err(e); }
    };
    const images = data?.images || [];
    return (
        <div className="space-y-3">
            <Card title={<span className="flex items-center gap-2"><ImagePlus className="h-4 w-4 text-orange-500" /> Tải ảnh lên</span>}>
                <div className="grid gap-2 md:grid-cols-[180px_1fr_1fr_auto]">
                    <SearchableSelect ariaLabel="Loại ảnh" placeholder="Loại ảnh" value={kind} onChange={(v) => setKind(v as "product" | "feedback")}
                        options={[{ value: "product", label: "Ảnh sản phẩm" }, { value: "feedback", label: "Ảnh phản hồi của khách" }]} />
                    <input className={inputCls} placeholder="Tên ảnh (1 ảnh) — để trống lấy tên file" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
                    <EntryPicker pageId={page.page_id} value={entry} onChange={setEntry} />
                    <button type="button" className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-orange-500 px-3 py-1.5 text-sm font-medium text-white hover:bg-orange-600 disabled:opacity-50"
                        disabled={busy} onClick={() => inputRef.current?.click()}>{busy ? "Đang tải…" : "Chọn ảnh"}</button>
                </div>
                <input ref={inputRef} type="file" multiple accept="image/jpeg,image/png,image/webp,image/gif" className="hidden"
                    onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} aria-label="Chọn ảnh" />
                <p className="mt-2 text-xs text-muted-foreground">JPG / PNG / WEBP / GIF, tối đa 3 MB mỗi ảnh, chọn nhiều ảnh một lần được. <b>Ảnh sản phẩm chưa gắn mục</b> = ảnh chung
                    của page: AI gửi khi <b>khách xin xem ảnh</b> (“gửi ảnh”, “pic po”, “写真”…). Ảnh <b>gắn mục kiến thức</b> (sản phẩm đó) thì AI còn tự gửi kèm khi câu trả lời
                    nói đúng sản phẩm. Ảnh phản hồi không gắn = ảnh chung của page.</p>
                <p className="mt-1 text-xs text-muted-foreground">Ảnh trong <b>tin chào hàng</b> page vẫn gửi cho khách (lặp lại ở nhiều hội thoại) được máy <b>tự tải về đây</b> mỗi lượt “Học từ tin nhắn”
                    (tab Kiến thức) — ảnh nào không phải ảnh sản phẩm thì đổi loại hoặc xoá; ảnh đã xoá không bị thêm lại.</p>
                {kind === "feedback" && <div className="mt-2"><Notice tone="warn">Ảnh phản hồi thường có tên / ảnh đại diện / SĐT của khách khác — <b>che hết trước khi tải lên</b>.</Notice></div>}
                {msg && <p className={cn("mt-2 text-xs", msg.ok ? "text-emerald-600" : "text-rose-600")}>{msg.text}</p>}
            </Card>

            {error ? <ErrorBox>{error}</ErrorBox> : !data ? <Loading /> : images.length ? (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                    {images.map((im) => (
                        <div key={im.id} className={cn("overflow-hidden rounded-xl border border-border bg-card", !im.enabled && "opacity-60")}>
                            {/* eslint-disable-next-line @next/next/no-img-element -- ảnh riêng tư qua API có đăng nhập, không qua next/image */}
                            <img src={`/api/talpha/ai-chatbot/images?id=${im.id}&raw=1`} alt={im.title || `Ảnh #${im.id}`} loading="lazy" className="aspect-square w-full bg-muted object-cover" />
                            <div className="space-y-1 p-2 text-xs">
                                <div className="truncate font-medium" title={im.title}>{im.title || `Ảnh #${im.id}`}</div>
                                <div className="flex flex-wrap items-center gap-1">
                                    <Pill tone={im.kind === "feedback" ? "blue" : "green"}>{im.kind === "feedback" ? "Phản hồi" : "Sản phẩm"}</Pill>
                                    {!im.enabled && <Pill>Tắt</Pill>}
                                    <span className="text-muted-foreground">{Math.round(im.size / 1024)} KB</span>
                                </div>
                                {linking === im.id ? (
                                    <EntryPicker pageId={page.page_id} value={null} onChange={(e) => { setLinking(null); if (e) void patch(im.id, { entry_id: e.id }); }} />
                                ) : im.entry_id ? (
                                    <div className="flex items-center gap-1 text-muted-foreground"><Link2 className="h-3.5 w-3.5 shrink-0" />
                                        <span className="truncate" title={im.entry_title || ""}>{im.entry_title || `mục #${im.entry_id}`}</span>
                                        <button type="button" title="Bỏ gắn" onClick={() => patch(im.id, { entry_id: null })} className="shrink-0 hover:text-foreground"><Unlink className="h-3.5 w-3.5" /></button></div>
                                ) : (
                                    <button type="button" className="text-left text-muted-foreground" onClick={() => setLinking(im.id)}>
                                        {im.kind === "product" ? "Ảnh chung — gửi khi khách xin xem ảnh · bấm để gắn sản phẩm" : "Ảnh chung của page · bấm để gắn mục"}</button>
                                )}
                                <div className="flex flex-wrap gap-1 pt-1">
                                    <button type="button" className={cn(btnCls, "px-2 py-0.5 text-xs")} onClick={() => patch(im.id, { enabled: !im.enabled })}>{im.enabled ? "Tắt" : "Bật"}</button>
                                    <button type="button" className={cn(btnCls, "px-2 py-0.5 text-xs")} onClick={() => patch(im.id, { kind: im.kind === "product" ? "feedback" : "product" })}>
                                        → {im.kind === "product" ? "Phản hồi" : "Sản phẩm"}</button>
                                    <button type="button" className={cn(btnCls, "ml-auto px-2 py-0.5 text-xs text-rose-600")} onClick={() => remove(im)} aria-label="Xoá"><Trash2 className="h-3.5 w-3.5" /></button>
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
            ) : <Empty>Chưa có ảnh nào. Tải <b>{KIND_IMG.product}</b> để AI gửi khi khách xin xem ảnh — hoặc bấm “Học từ tin nhắn” ở tab Kiến thức để máy lấy ảnh trong tin chào hàng của page.</Empty>}
            <p className="text-xs text-muted-foreground">Luật gửi (bật / tắt gửi ảnh, số ảnh mỗi lượt, khi nào gửi ảnh phản hồi) ở tab <b>Cài đặt → Gửi ảnh</b>. Ảnh gửi thành một tin riêng sau câu trả lời.</p>
        </div>
    );
}
