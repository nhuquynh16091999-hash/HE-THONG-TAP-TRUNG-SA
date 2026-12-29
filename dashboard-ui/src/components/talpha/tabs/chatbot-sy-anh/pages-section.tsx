"use client";

// Chatbot Sỹ Anh → Tổng quan → phần "Các page" (gộp từ tab Page 28/12/2026 — Sỹ Anh: "page tích hợp vào tổng quan").
// Mỗi page một dòng gọn: tên, nước, kịch bản, việc đang bật, và nút Tắt / Nghe thử / Gửi thật đổi ngay trên dòng.
// Bấm vào dòng để mở phần chỉnh: tải kịch bản Pancake, sản phẩm chính (tuỳ chọn), chào khách mới, nhắc khách, bình luận, luật riêng.
// Đổi là lưu ngay. Kịch bản = file "Trả lời nhanh" xuất từ Pancake (POST /api/talpha/ai-chatbot/knowledge/import) — 28/12/2026
// Sỹ Anh: "mỗi page tao sẽ có thao tác tải kịch bản pancake lên để mày lấy thông tin chat sale".
// Cài đặt sâu (giọng, giờ làm, thẻ, ảnh, lên đơn) vẫn ở AI Chatbot → Cài đặt theo page.
import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ChevronRight, Plus, Search, Upload } from "lucide-react";
import { cn } from "@/lib/utils";
import SearchableSelect, { fold } from "@/components/ui/searchable-select";
import { ActionButton, Empty, Notice, Pill, api, btnCls, btnPrimary, inputCls } from "../ai-chatbot/shared";
import { AddPageDialog, Switch } from "../ai-chatbot/pages/page-list";
import { BOT_API, LEVEL_LABELS, PAGES_ANCHOR, settingsHref, type BotData, type BotPage, type BotProduct, type Flash, type Level } from "./types";

type Patch = { level?: Level; takeover?: Partial<Pick<BotPage, "opening" | "followup" | "comments" | "product_key">>; house_rules?: string };
type Save = (ids: string[], patch: Patch, done: string) => Promise<void>;

const IMPORT_API = "/api/talpha/ai-chatbot/knowledge/import";
const fmtWhen = (iso: string) => new Date(iso).toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

const LEVELS = ["live", "shadow", "off"] as const;

/**
 * Màu nền của bộ giao diện gộp xanh lam vào xanh lá (tailwind.config.ts) nên "Nghe thử" và "Gửi thật" không phân biệt bằng màu
 * được — phân biệt bằng độ đậm: Tắt = xám nhạt, Nghe thử = nền nhạt có viền, Gửi thật = nền đặc chữ trắng.
 */
const LEVEL_ON: Record<Level, string> = {
    off: "bg-slate-200 font-medium text-slate-700 dark:bg-slate-600 dark:text-slate-100",
    shadow: "bg-sky-100 font-medium text-sky-800 ring-1 ring-inset ring-sky-400 dark:bg-sky-500/20 dark:text-sky-200 dark:ring-sky-500/50",
    live: "bg-emerald-600 font-semibold text-white",
};

function LevelSwitch({ value, onChange, disabled }: { value: Level; onChange: (l: Level) => void; disabled: boolean }) {
    return (
        <div role="radiogroup" aria-label="Chế độ của page" className="inline-flex shrink-0 rounded-lg border border-border bg-background p-0.5">
            {(["off", "shadow", "live"] as const).map((l) => (
                <button key={l} type="button" role="radio" aria-checked={value === l} disabled={disabled} onClick={() => value !== l && onChange(l)}
                    className={cn("rounded-md px-3 py-1 text-sm transition-colors disabled:cursor-not-allowed",
                        value !== l ? "text-muted-foreground hover:text-foreground" : LEVEL_ON[l])}>
                    {LEVEL_LABELS[l]}
                </button>
            ))}
        </div>
    );
}

const STATUS_HINT: Record<BotProduct["status"], string> = { approved: "đã duyệt", draft: "chưa duyệt", seed: "chưa duyệt", empty: "chưa có hồ sơ" };

/** Dòng dưới ô sản phẩm: AI dùng được chưa, còn thiếu gì, bấm vào đâu để làm. */
function ProductNote({ p, product }: { p: BotPage; product: BotProduct | null }) {
    if (!p.product_key) return <p className="text-xs text-muted-foreground">Không chọn cũng được: bot chat theo kịch bản đã tải. Khách mới nhận câu Chào hàng của kịch bản kèm ảnh, hỏi gì bot đáp theo kịch bản.</p>;
    if (!product) return <p className="text-xs text-rose-600 dark:text-rose-400">Sản phẩm này không còn trong kho, chọn lại.</p>;
    const link = <Link className="font-medium underline" href={`/talpha/products?sp=${encodeURIComponent(product.key)}`}>Mở hồ sơ</Link>;
    if (product.status !== "approved") return <p className="text-xs text-amber-700 dark:text-amber-400">Hồ sơ {STATUS_HINT[product.status]} nên bot chưa được đọc. {link}</p>;
    if (!p.product_ready) return <p className="text-xs text-amber-700 dark:text-amber-400">Đã duyệt nhưng chưa có trong kho của nước {p.market || "này"} trên POS, hoặc đang chờ đồng bộ. {link}</p>;
    return <p className="text-xs text-emerald-700 dark:text-emerald-400">Bot dùng được{product.images ? `, có ${product.images} ảnh gửi kèm` : ", chưa có ảnh để gửi kèm"}. {link}</p>;
}

function Toggle({ on, label, hint, onChange, disabled }: { on: boolean; label: string; hint: string; onChange: (v: boolean) => void; disabled: boolean }) {
    return (
        <div className="flex items-start gap-2.5 rounded-lg border border-border/70 p-2.5">
            <Switch on={on} label={label} disabled={disabled} onChange={onChange} />
            <div className="min-w-0"><p className="text-sm font-medium">{label}</p><p className="text-xs text-muted-foreground">{hint}</p></div>
        </div>
    );
}

/** Một dòng chữ nói page đang làm gì — đọc lướt cả danh sách không cần mở từng page. */
function summaryOf(p: BotPage, product: BotProduct | null): string {
    const jobs = [p.opening && "chào khách mới", p.followup && "nhắc khách", p.comments && "trả lời bình luận"].filter(Boolean);
    return [p.market || "Chưa gán nước", p.script.count ? `Kịch bản ${p.script.count} câu` : "Chưa tải kịch bản", product?.name,
        jobs.length ? `Bật: ${jobs.join(", ")}` : "Chưa bật việc nào"].filter(Boolean).join(" · ");
}

/** Tải file Trả lời nhanh của Pancake làm kịch bản cho một page. Tải lại = cập nhật theo file mới (câu không còn trong file thì tắt). */
function ScriptBox({ p, canEdit, flash, reload }: { p: BotPage; canEdit: boolean; flash: Flash; reload: () => Promise<void> }) {
    const input = useRef<HTMLInputElement>(null);
    const [busy, setBusy] = useState(false);
    const send = async (file: File, force: boolean): Promise<void> => {
        const body = new FormData();
        body.append("file", file);
        body.append("page_id", p.page_id);
        if (force) body.append("force", "1");
        const r = await fetch(IMPORT_API, { method: "POST", body });
        const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
        // 409 = tên file trùng tên một page khác (dễ tải nhầm) — hỏi lại rồi mới ghi.
        if (r.status === 409 && !force) {
            if (window.confirm(`${j.error}\n\nVẫn tải file này vào "${p.name}"?`)) await send(file, true);
            return;
        }
        if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
        const parts = [j.inserted && `${j.inserted} câu mới`, j.updated && `${j.updated} câu sửa`, j.unchanged && `${j.unchanged} câu giữ nguyên`,
            j.disabled && `tắt ${j.disabled} câu không còn trong file`, j.skipped?.length && `bỏ qua ${j.skipped.length} câu không dùng được`].filter(Boolean);
        flash.ok(`Đã tải kịch bản cho ${p.name}: ${parts.join(", ") || "không có gì đổi"}`);
        await reload();
    };
    const pick = async (file: File | undefined) => {
        if (!file) return;
        setBusy(true);
        try { await send(file, false); } catch (e) { flash.err(e); } finally { setBusy(false); if (input.current) input.current.value = ""; }
    };
    const s = p.script;
    return (
        <div className="min-w-0 space-y-1">
            <p className="text-sm font-medium">Kịch bản Pancake</p>
            <div className="flex flex-wrap items-center gap-2">
                <input ref={input} type="file" accept=".xlsx" className="hidden" aria-label={`File kịch bản Pancake của ${p.name}`} onChange={(e) => void pick(e.target.files?.[0])} />
                <button type="button" className={btnCls} disabled={!canEdit || busy} onClick={() => input.current?.click()}>
                    <Upload className="mr-1.5 inline h-4 w-4" aria-hidden />{busy ? "Đang tải lên" : s.count || s.uploaded_at ? "Tải lại kịch bản" : "Tải kịch bản lên"}
                </button>
                {s.count > 0 && <span className="text-sm text-emerald-700 dark:text-emerald-400">Bot đang dùng {s.count} câu</span>}
            </div>
            {s.uploaded_at
                ? <p className="truncate text-xs text-muted-foreground">Tải lần cuối {fmtWhen(s.uploaded_at)}{s.file ? `, file ${s.file}` : ""}</p>
                : <p className="text-xs text-muted-foreground">Chưa tải. Trên Pancake vào Cài đặt page, Trả lời nhanh, bấm Xuất rồi tải file .xlsx đó lên đây. Bot lấy chữ trong file để trả lời khách.</p>}
        </div>
    );
}

function PageCard({ p, products, data, save, canEdit, startOpen, flash, reload }: {
    p: BotPage; products: BotProduct[]; data: BotData; save: Save; canEdit: boolean; startOpen: boolean; flash: Flash; reload: () => Promise<void>;
}) {
    const [open, setOpen] = useState(startOpen);
    const [rulesOpen, setRulesOpen] = useState(false);
    const [rules, setRules] = useState(p.house_rules || "");
    const [busy, setBusy] = useState(false);
    const product = products.find((x) => x.key === p.product_key) || null;
    // Sản phẩm bán ở nước của page đứng trước; trong đó món đã duyệt trước.
    const options = useMemo(() => {
        const rank = (x: BotProduct) => (p.market && x.shops.includes(p.market) ? 0 : 2) + (x.status === "approved" ? 0 : 1);
        return [{ value: "", label: "Chưa chọn", hint: "" }, ...[...products].sort((a, b) => rank(a) - rank(b)).map((x) => ({ value: x.key, label: x.name, hint: `${x.shops.join(", ")} · ${STATUS_HINT[x.status]}` }))];
    }, [products, p.market]);
    const run = async (patch: Patch, done: string) => { setBusy(true); try { await save([p.page_id], patch, done); } finally { setBusy(false); } };
    const setLevel = (l: Level) => {
        if (l === "live") {
            const warn = [
                p.old_bot_turns ? "Page này vẫn còn tin tự động cũ (Botcake / Pancake). Tắt bên đó trước, không thì bot sẽ nhường những khách đó." : "Nhớ tắt kịch bản Botcake của page này trước, không thì khách nhận hai tin.",
                !p.script.count && !p.product_ready ? "Page chưa có kịch bản và chưa có sản phẩm chính dùng được, bot sẽ chuyển gần hết câu hỏi cho sale." : "",
                p.product_key && !p.product_ready ? "Sản phẩm chính đã chọn chưa sẵn sàng, bot chưa đọc được hồ sơ của nó." : "",
                !data.enabled ? "Chatbot đang tắt toàn bộ, bật công tắc ở đầu trang thì page này mới chạy." : "",
            ].filter(Boolean).map((x) => `• ${x}`).join("\n");
            if (!window.confirm(`Gửi thật cho khách của "${p.name}"?\n\n${warn}`)) return;
        }
        void run({ level: l }, l === "off" ? `Đã tắt bot ở ${p.name}` : l === "live" ? `${p.name} đã chuyển sang Gửi thật` : `${p.name} đang nghe thử, khách chưa nhận gì`);
    };
    const flip = (k: "opening" | "followup" | "comments", on: string, off: string) => (v: boolean) => void run({ takeover: { [k]: v } }, `${v ? on : off} ở ${p.name}`);
    const locked = !canEdit || busy;
    const hours = data.followup_hours.map((h) => String(h).replace(".", ",")).join(", ");
    const resting = p.level !== "off" && !p.enabled;
    const running = p.level !== "off" && p.enabled && data.enabled;
    const panelId = `page-${p.page_id}`;
    return (
        <li className={cn("rounded-xl border bg-card transition-colors", open ? "border-orange-300/70 dark:border-orange-500/30" : "border-border")}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3 md:px-4">
                <button type="button" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(!open)}
                    className="group flex min-w-0 flex-1 basis-64 items-center gap-2.5 rounded-lg text-left outline-none ring-orange-400 focus-visible:ring-2">
                    <ChevronRight className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:text-foreground", open && "rotate-90")} aria-hidden />
                    {/* Chấm trạng thái: xám = tắt, cam = bật nhưng chưa chạy, vòng rỗng = nghe thử, chấm đặc = gửi thật. */}
                    <span aria-hidden className={cn("h-2.5 w-2.5 shrink-0 rounded-full",
                        p.level === "off" ? "bg-slate-300 dark:bg-slate-600" : !running ? "bg-amber-500" : p.level === "live" ? "bg-emerald-500" : "border-2 border-sky-500")} />
                    <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-foreground">{p.name}</span>
                        <span className="block truncate text-xs text-muted-foreground">{summaryOf(p, product)}</span>
                    </span>
                </button>
                {resting && <Pill tone="red">{p.status === "no_token" ? "Chưa có token" : p.status_label}</Pill>}
                {p.old_bot_turns > 0 && <Pill tone="amber">Còn tin tự động cũ</Pill>}
                {p.level !== "off" && !!p.product_key && !p.product_ready && <Pill tone="amber">Sản phẩm chưa dùng được</Pill>}
                {/* Chỉ nhắc ở page chạy lối Chatbot Sỹ Anh (bật một trong ba việc) — page chat theo món của camp không cần kịch bản. */}
                {p.level !== "off" && (p.opening || p.followup || p.comments) && !p.script.count && !p.product_ready && <Pill tone="amber">Chưa có kịch bản</Pill>}
                <LevelSwitch value={p.level} onChange={setLevel} disabled={locked} />
            </div>

            {open && (
                <div id={panelId} className="space-y-3 border-t border-border/60 p-3 md:p-4">
                    {resting && <p className="text-xs text-rose-600 dark:text-rose-400">{p.status === "no_token"
                        ? "Chưa lấy được token của page này. Kiểm tra tài khoản Pancake đã nối còn quyền ở page không, rồi bấm lại Nghe thử."
                        : `Page đang nghỉ: ${p.status_label}${p.health_detail ? `. ${p.health_detail}` : ""}`}</p>}
                    {p.old_bot_turns > 0 && <p className="text-xs text-amber-700 dark:text-amber-400">24 giờ qua có {p.old_bot_turns} lượt khách do tin tự động cũ trả lời, bot phải nhường. Tắt kịch bản của page này bên Botcake và Pancake.</p>}
                    {p.live_test > 0 && <p className="text-xs text-sky-700 dark:text-sky-400">Đang thử hẹp: chỉ gửi cho {p.live_test} hội thoại trong danh sách thử. Bỏ danh sách ở Cài đặt sâu để gửi mọi khách.</p>}
                    {p.waiting_followups > 0 && <p className="text-xs text-muted-foreground">{p.waiting_followups} khách đang chờ tới giờ nhắc.</p>}

                    <div className="grid gap-4 lg:grid-cols-2">
                        <ScriptBox p={p} canEdit={canEdit} flash={flash} reload={reload} />
                        <div className="min-w-0 space-y-1">
                            <p className="text-sm font-medium">Sản phẩm chính <span className="font-normal text-muted-foreground">(không bắt buộc)</span></p>
                            <SearchableSelect ariaLabel={`Sản phẩm chính của ${p.name}`} placeholder="Chưa chọn" value={p.product_key} options={options} disabled={locked}
                                onChange={(v) => v !== p.product_key && void run({ takeover: { product_key: v } }, v ? `Đã đặt sản phẩm chính cho ${p.name}` : `Đã bỏ sản phẩm chính của ${p.name}`)} />
                            <ProductNote p={p} product={product} />
                        </div>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-3">
                        <Toggle on={p.opening} disabled={locked} label="Chào khách mới" hint={p.product_ready ? "Giới thiệu, báo giá, gửi ảnh ngay tin đầu" : "Gửi câu Chào hàng của kịch bản kèm ảnh ngay tin đầu"} onChange={flip("opening", "Đã bật chào khách mới", "Đã tắt chào khách mới")} />
                        <Toggle on={p.followup} disabled={locked} label="Nhắc khách" hint={`Khách im thì nhắc sau ${hours} giờ`} onChange={flip("followup", "Đã bật nhắc khách", "Đã tắt nhắc khách")} />
                        <Toggle on={p.comments} disabled={locked} label="Trả lời bình luận" hint="Trả lời dưới bài và nhắn riêng một tin" onChange={flip("comments", "Đã bật trả lời bình luận", "Đã tắt trả lời bình luận")} />
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-sm">
                        {p.house_rules !== null && <button type="button" aria-expanded={rulesOpen} onClick={() => setRulesOpen(!rulesOpen)} className={btnCls}>{rulesOpen ? "Đóng luật riêng" : p.house_rules ? "Sửa luật riêng" : "Thêm luật riêng"}</button>}
                        <Link href={settingsHref("chay-thu", p.page_id)} className={btnCls}>Chạy thử page này</Link>
                        <Link href="/talpha/ai-knowledge" className="ml-auto text-muted-foreground hover:text-foreground hover:underline">Cài đặt sâu</Link>
                    </div>
                    {rulesOpen && (
                        <div className="space-y-2">
                            <textarea className={cn(inputCls, "min-h-28")} maxLength={4000} value={rules} disabled={!canEdit} onChange={(e) => setRules(e.target.value)}
                                aria-label={`Luật riêng của ${p.name}`} placeholder="Chỉ ghi điều khác với luật chung, ví dụ: page này được nói là vàng thật, mua 2 tặng 1 tới hết tháng." />
                            <button type="button" className={btnPrimary} disabled={locked || rules === (p.house_rules || "")} onClick={() => void run({ house_rules: rules }, `Đã lưu luật riêng của ${p.name}`)}>Lưu luật riêng</button>
                        </div>
                    )}
                </div>
            )}
        </li>
    );
}

export function PagesSection({ data, reload, flash }: { data: BotData; reload: () => Promise<void>; flash: Flash }) {
    const [q, setQ] = useState("");
    const [market, setMarket] = useState("");
    const [level, setLevel] = useState<Level | "">("");
    const [adding, setAdding] = useState(false);
    const [added, setAdded] = useState<string | null>(null);
    const pages = data.pages;
    const markets = useMemo(() => [...new Set(pages.map((p) => p.market).filter((x): x is string => !!x))].sort(), [pages]);
    const shown = useMemo(() => pages.filter((p) => (!level || p.level === level) && (!market || p.market === market)
        && (!q.trim() || fold(p.name).includes(fold(q.trim())))), [pages, level, market, q]);
    const save: Save = async (ids, patch, done) => {
        try { await api(BOT_API, { json: { action: "save", page_ids: ids, ...patch } }); flash.ok(done); } catch (e) { flash.err(e); }
        await reload();
    };
    const can = data.can_manage;
    const bulk = (ask: string, patch: Patch, done: string) => async () => {
        if (!window.confirm(ask)) return;
        await save(shown.map((p) => p.page_id), patch, done);
    };
    const n = shown.length;
    const filtered = !!level || !!market || !!q.trim();
    const chip = (active: boolean) => cn("rounded-full border px-3 py-1 text-sm transition-colors",
        active ? "border-orange-400 bg-orange-50 font-medium text-orange-700 dark:bg-orange-500/10 dark:text-orange-300" : "border-border text-muted-foreground hover:bg-muted hover:text-foreground");
    return (<>
        <section id={PAGES_ANCHOR} aria-labelledby="cac-page-title" className="scroll-mt-4 space-y-3">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <h3 id="cac-page-title" className="text-base font-semibold">Các page</h3>
                {pages.length > 0 && (
                    <div role="group" aria-label="Lọc theo chế độ" className="flex flex-wrap gap-1.5">
                        <button type="button" aria-pressed={!level} className={chip(!level)} onClick={() => setLevel("")}>Tất cả {pages.length}</button>
                        {LEVELS.map((l) => (
                            <button key={l} type="button" aria-pressed={level === l} className={chip(level === l)} onClick={() => setLevel(level === l ? "" : l)}>
                                {LEVEL_LABELS[l]} {pages.filter((p) => p.level === l).length}
                            </button>
                        ))}
                    </div>
                )}
                <div className="flex w-full flex-wrap items-center gap-2 xl:ml-auto xl:w-auto">
                    {pages.length > 0 && (
                        <div className="relative min-w-40 flex-1 xl:w-56 xl:flex-none">
                            <Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-muted-foreground" />
                            <input className={cn(inputCls, "pl-8")} placeholder="Tìm page" aria-label="Tìm page" value={q} onChange={(e) => setQ(e.target.value)} />
                        </div>
                    )}
                    {markets.length > 1 && (
                        <SearchableSelect className="w-36" ariaLabel="Lọc theo nước" placeholder="Mọi nước" value={market} onChange={setMarket}
                            options={[{ value: "", label: "Mọi nước" }, ...markets.map((m) => ({ value: m, label: m }))]} />
                    )}
                    {can && <button type="button" className={btnPrimary} onClick={() => setAdding(true)}><Plus className="h-4 w-4" /> Thêm page</button>}
                </div>
            </div>

            {!data.enabled && pages.some((p) => p.level !== "off") && <Notice tone="warn">Chatbot đang tắt toàn bộ. Page để Nghe thử hay Gửi thật cũng chưa chạy cho tới khi bạn bật công tắc ở đầu trang.</Notice>}

            {pages.length > 0 && (
                <p className="text-xs text-muted-foreground">
                    <Pill tone="blue">Nghe thử</Pill> bot soạn câu trả lời và ghi vào <Link className="underline" href="/talpha/ai-logs">Nhật ký AI</Link>, khách không nhận gì.{" "}
                    <Pill tone="green">Gửi thật</Pill> khách nhận tin của bot. Bấm vào tên page để chỉnh.
                </p>
            )}

            {can && n > 1 && (
                <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="text-muted-foreground">Làm cho cả {n} page đang hiện:</span>
                    <ActionButton onClick={bulk(`Bật chào khách mới và nhắc khách ở ${n} page?\n\nChế độ của từng page giữ nguyên.`, { takeover: { opening: true, followup: true } }, `Đã bật chào và nhắc khách ở ${n} page`)}>Bật chào và nhắc khách</ActionButton>
                    <ActionButton onClick={bulk(`Chuyển ${n} page sang Nghe thử?\n\nPage đang Gửi thật sẽ ngừng gửi khách.`, { level: "shadow" }, `${n} page đang nghe thử`)}>Nghe thử hết</ActionButton>
                    <ActionButton onClick={bulk(`Tắt bot ở ${n} page?`, { level: "off" }, `Đã tắt bot ở ${n} page`)}>Tắt hết</ActionButton>
                </div>
            )}

            {n ? <ul className="space-y-2">{shown.map((p) => <PageCard key={p.page_id} p={p} products={data.products} data={data} save={save} canEdit={can} startOpen={pages.length === 1 || p.page_id === added} flash={flash} reload={reload} />)}</ul>
                : <Empty>{pages.length
                    ? <>Không có page nào khớp.{filtered && <button type="button" className={btnCls} onClick={() => { setQ(""); setMarket(""); setLevel(""); }}>Bỏ lọc</button>}</>
                    : <>Chưa có page nào.{can && <button type="button" className={btnCls} onClick={() => setAdding(true)}>Thêm page đầu tiên</button>}</>}</Empty>}
        </section>
        {/* Ngoài khối space-y: lề của nó đẩy lớp phủ lệch xuống 12px */}
        {adding && <AddPageDialog onClose={() => setAdding(false)} onAdded={(id) => {
            setAdding(false); setAdded(id); setLevel(""); setMarket(""); setQ("");
            flash.ok("Đã thêm page, đang tắt. Tải kịch bản Pancake cho page rồi để Nghe thử trước"); void reload();
        }} />}
    </>);
}
