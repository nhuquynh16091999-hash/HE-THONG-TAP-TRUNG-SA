"use client";

// 🧠 AI Chatbot → Cài đặt theo page (29/11/2026 — thay tab "Kiến thức"). Chỉ page ĐÃ CHỌN mới hiện + mới được AI xét (hộp thư
// Pancake có nhiều page rác): cột trái = danh sách page (tìm, bật / tắt nhanh, thêm page), cột phải = MỘT page — đầu page: tên,
// trạng thái, số 7 ngày, công tắc AI, "⋯" (sao chép từ page khác, xoá khỏi danh sách); 3 tab: Sản phẩm & camp (món mặc định,
// chào hàng, camp → món) · Cài đặt (chế độ, câu chờ, Nâng cao, Kết nối) · Chạy thử. Gọn 21/12/2026 (user: "rườm rà, khó dùng"):
// bỏ tab Tổng quan, Kiến thức, Ảnh, Hướng dẫn — page chat theo sản phẩm chỉ đọc hồ sơ món. "Xoá" page = bỏ chọn (cài đặt, nhật ký
// giữ nguyên). Nguồn: /api/talpha/ai-chatbot/pages, /api/talpha/ai-camps, /tests, /sandbox. Phần con: ./pages/*.
import { useEffect, useMemo, useRef, useState } from "react";
import { Copy, MoreHorizontal, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Empty, ErrorBox, Loading, Notice, api, btnCls, useApi, useFlash } from "./shared";
import { AddPageDialog, PageList, StatusPill, Switch } from "./pages/page-list";
import { PageConnection, PageStatsLine } from "./pages/page-connection";
import { PageProducts } from "./pages/page-products";
import { PageSettingsForm } from "./pages/page-settings-form";
import { PageTest } from "./pages/page-test";
import { CopyDialog } from "./pages/copy-dialog";
import { PAGE_TABS, type PagesData, type PageItem, type PageTab } from "./pages/types";

const LS_KEY = "talpha.ai-pages.selected";
const readLs = () => { try { return window.localStorage.getItem(LS_KEY); } catch { return null; } };
const writeLs = (v: string) => { try { window.localStorage.setItem(LS_KEY, v); } catch { /* trình duyệt chặn lưu — bỏ qua */ } };

export default function AiKnowledgeTab() {
    const { data, error, reload } = useApi<PagesData>("/api/talpha/ai-chatbot/pages");
    const [chosenId, setChosenId] = useState<string | null>(null);
    const [tab, setTab] = useState<PageTab>("product");
    const [adding, setAdding] = useState(false);
    const [copying, setCopying] = useState(false);
    const flash = useFlash();
    const pages = useMemo(() => data?.pages || [], [data]);
    // Page đang mở: page vừa bấm → page lần trước (nhớ ở trình duyệt) → page đầu danh sách.
    const selectedId = useMemo(() => {
        if (chosenId && pages.some((p) => p.page_id === chosenId)) return chosenId;
        const last = readLs();
        return pages.find((p) => p.page_id === last)?.page_id || pages[0]?.page_id || null;
    }, [chosenId, pages]);

    const select = (id: string) => { setChosenId(id); writeLs(id); };
    const page = pages.find((p) => p.page_id === selectedId) || null;
    const canManage = !!data?.can_manage;

    const toggle = async (p: PageItem, on: boolean) => {
        try {
            await api("/api/talpha/ai-chatbot/pages", { json: { action: "set_mode", page_id: p.page_id, mode: on ? "on" : "off" } });
            flash.ok(on ? `Đã bật AI cho "${p.name}"` : `Đã tắt AI cho "${p.name}"`);
            reload();
        } catch (e) { flash.err(e); }
    };
    const remove = async (p: PageItem) => {
        if (!window.confirm(`Xoá "${p.name}" khỏi danh sách?\n\nAI ngừng trả lời page này. Kiến thức, ảnh, nhật ký của page GIỮ NGUYÊN — thêm lại page là có lại.`)) return;
        try {
            await api("/api/talpha/ai-chatbot/pages", { json: { action: "remove", page_id: p.page_id } });
            flash.ok(`Đã xoá "${p.name}" khỏi danh sách`);
            setChosenId(null);
            writeLs("");
            reload();
        } catch (e) { flash.err(e); }
    };

    if (error) return <ErrorBox>{error}</ErrorBox>;
    if (!data) return <Loading />;
    return (
        <div className="space-y-3">
            {flash.node}
            <div className="grid gap-3 lg:grid-cols-[300px_minmax(0,1fr)]">
                <PageList pages={pages} selectedId={selectedId} onSelect={select} onToggle={toggle} onAdd={() => setAdding(true)} canManage={canManage} />
                {page ? (
                    <div className="min-w-0 space-y-3">
                        <section className="rounded-xl border border-border bg-card p-3">
                            <div className="flex flex-wrap items-center gap-2">
                                <div className="min-w-0">
                                    <h2 className="truncate text-base font-semibold">{page.name}</h2>
                                    <p className="text-xs text-muted-foreground">{page.market || "chưa gán nước"} · {page.page_id}</p>
                                </div>
                                <StatusPill p={page} />
                                {canManage && (
                                    <div className="ml-auto flex items-center gap-2">
                                        <label className="flex items-center gap-2 text-sm">AI <Switch on={page.on} label={page.on ? "Tắt AI cho page này" : "Bật AI cho page này"} onChange={(v) => toggle(page, v)} /></label>
                                        <MoreMenu onCopy={() => setCopying(true)} onRemove={() => remove(page)} />
                                    </div>
                                )}
                            </div>
                            <div className="mt-1"><PageStatsLine page={page} /></div>
                            {page.on && !page.enabled && <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">AI đang bật nhưng page tạm nghỉ: {page.status_label}{page.health_detail ? ` — ${page.health_detail}` : ""}. Hết lỗi thì tự chạy lại.</p>}
                            <nav className="mt-3 flex flex-wrap gap-1 border-b border-border">
                                {PAGE_TABS.map(([k, l]) => (
                                    <button key={k} type="button" onClick={() => setTab(k)}
                                        className={cn("-mb-px border-b-2 px-3 py-1.5 text-sm", tab === k ? "border-orange-500 font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>{l}</button>
                                ))}
                            </nav>
                        </section>
                        {tab === "product" && <PageProducts key={page.page_id} page={page} canEdit={canManage} flash={flash} />}
                        {tab === "settings" && <>
                            <PageSettingsForm key={page.page_id} pageId={page.page_id} market={page.market} canEdit={canManage} flash={flash} />
                            <PageConnection page={page} canToken={!!data.can_token} marketCodes={data.market_codes || []} onChanged={reload} flash={flash} />
                        </>}
                        {tab === "test" && <PageTest key={page.page_id} page={page} flash={flash} />}
                    </div>
                ) : (
                    <div className="space-y-3">
                        <Notice>Chỉ page được <b>chọn</b> mới hiện ở đây và mới được AI trả lời — page chưa chọn AI bỏ qua. Mỗi page có món, cài đặt và chạy thử riêng.</Notice>
                        <Empty>{canManage ? <>Chưa chọn page nào — bấm <b>Thêm page</b> ở cột bên trái.</> : "Chưa có page nào được chọn."}</Empty>
                    </div>
                )}
            </div>
            {adding && <AddPageDialog onClose={() => setAdding(false)} onAdded={(id) => { setAdding(false); select(id); setTab("product"); flash.ok("Đã thêm page — AI đang TẮT: chọn món, chạy thử rồi bật"); reload(); }} />}
            {copying && page && <CopyDialog target={page} pages={pages} onClose={() => setCopying(false)} onDone={(m) => { setCopying(false); flash.ok(m); reload(); }} />}
        </div>
    );
}

/** Nút "⋯" đầu page: các thao tác ít dùng (sao chép từ page khác, xoá khỏi danh sách) — gọn đầu page (21/12/2026). */
function MoreMenu({ onCopy, onRemove }: { onCopy: () => void; onRemove: () => void }) {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!open) return;
        const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
        const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
        document.addEventListener("mousedown", close);
        document.addEventListener("keydown", esc);
        return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
    }, [open]);
    const item = "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted";
    return (
        <div ref={ref} className="relative">
            <button type="button" className={cn(btnCls, "px-2")} aria-label="Thao tác khác" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
                <MoreHorizontal className="h-4 w-4" />
            </button>
            {open && (
                <div className="absolute right-0 z-20 mt-1 w-56 rounded-lg border border-border bg-card p-1 shadow-lg">
                    <button type="button" className={item} onClick={() => { setOpen(false); onCopy(); }}><Copy className="h-4 w-4" /> Sao chép từ page khác</button>
                    <button type="button" className={cn(item, "text-rose-600")} onClick={() => { setOpen(false); onRemove(); }}><Trash2 className="h-4 w-4" /> Xoá khỏi danh sách</button>
                </div>
            )}
        </div>
    );
}
