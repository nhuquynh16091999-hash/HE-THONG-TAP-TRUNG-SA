"use client";

// Chatbot Sỹ Anh → Tổng quan → phần "Các page" (gộp từ tab Page 28/12/2026 — Sỹ Anh: "page tích hợp vào tổng quan").
// Mỗi page một BOX riêng (29/12/2026 — Sỹ Anh: "làm cho tao các Box riêng từng page"): tên, nước, nút Tắt / Nghe thử / Gửi thật và số
// hôm nay của page đó (tin đã xử lý, chờ sale, đơn đã lên, bình luận). Bấm "Cài đặt page" để mở phần chỉnh: kịch bản (Pancake + LDP + sản phẩm chính), AI learning, chào khách mới, nhắc khách, bình luận, luật riêng.
// Đổi là lưu ngay. Kịch bản = file "Trả lời nhanh" xuất từ Pancake (POST /api/talpha/ai-chatbot/knowledge/import) — 28/12/2026
// Sỹ Anh: "mỗi page tao sẽ có thao tác tải kịch bản pancake lên để mày lấy thông tin chat sale".
// Token page nhập ngay trong Cài đặt page (29/12/2026 — Sỹ Anh: bỏ link "Cài đặt sâu", "làm cho tao cái chỗ nhập token page").
import { useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronRight, Plus, Search, Trash2, Upload } from "lucide-react";
import { cn } from "@/lib/utils";
import SearchableSelect, { fold } from "@/components/ui/searchable-select";
import { Empty, Notice, Pill, api, btnCls, btnPrimary, fmtNum, fmtUsd, inputCls } from "../ai-chatbot/shared";
import { AddPageDialog, Switch } from "../ai-chatbot/pages/page-list";
import { BOT_API, PAGES_ANCHOR, settingsHref, type BotData, type BotPage, type BotProduct, type Flash, type Level } from "./types";

type Patch = { level?: Level; takeover?: Partial<Pick<BotPage, "opening" | "followup" | "comments" | "product_key">>; house_rules?: string; deepseek_key_slot?: 1 | 2 };
type Save = (ids: string[], patch: Patch, done: string) => Promise<void>;

const IMPORT_API = "/api/talpha/ai-chatbot/knowledge/import";
const LDP_API = "/api/talpha/ai-chatbot/knowledge/ldp";
const PAGES_API = "/api/talpha/ai-chatbot/pages";
const fmtWhen = (iso: string) => new Date(iso).toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** Thẻ của một mục trong phần Cài đặt page. */
const cardCls = "min-w-0 space-y-2 rounded-lg border border-border/70 bg-background p-2.5";

/** Từ số page này trở lên mới hiện ô tìm và lọc theo nước. */
const MANY = 6;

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
        <div className="flex items-start gap-2 rounded-lg border border-border/70 bg-background px-2.5 py-2">
            <Switch on={on} label={label} disabled={disabled} onChange={onChange} />
            <div className="min-w-0"><p className="text-sm font-medium">{label}</p><p className="text-xs text-muted-foreground">{hint}</p></div>
        </div>
    );
}

/** Một dòng chữ nói page đang làm gì — đọc lướt cả danh sách không cần mở từng page. */
function summaryOf(p: BotPage, product: BotProduct | null): string {
    const jobs = [p.opening && "chào khách mới", p.followup && "nhắc khách", p.comments && "trả lời bình luận"].filter(Boolean);
    return [p.market || "Chưa gán nước", product?.name,
        jobs.length ? `Bật: ${jobs.join(", ")}` : "Chưa bật việc nào"].filter(Boolean).join(" · ");
}

/**
 * Một ô số trong box của page, tô màu theo mức (29/12/2026 — Sỹ Anh: "chốt cao thì xanh…"): xanh = tốt, vàng = tạm / cần để ý,
 * đỏ = kém / chưa có gì, xám = page đang OFF hoặc việc đó không bật nên chưa có gì để chấm.
 */
type Grade = "good" | "mid" | "bad" | "idle";
const GRADE_BOX: Record<Grade, string> = {
    good: "border-emerald-200 bg-emerald-50 dark:border-emerald-500/30 dark:bg-emerald-500/10",
    mid: "border-amber-200 bg-amber-50 dark:border-amber-500/30 dark:bg-amber-500/10",
    bad: "border-rose-200 bg-rose-50 dark:border-rose-500/30 dark:bg-rose-500/10",
    idle: "border-transparent bg-muted/50",
};
const GRADE_TEXT: Record<Grade, string> = {
    good: "text-emerald-700 dark:text-emerald-400", mid: "text-amber-700 dark:text-amber-400", bad: "text-rose-700 dark:text-rose-400", idle: "text-muted-foreground",
};
function Num({ label, value, hint, grade, text }: { label: string; value: number; hint?: ReactNode; grade: Grade; text?: string }) {
    return (
        <div className={cn("flex min-w-0 flex-wrap items-baseline gap-x-1.5 rounded-md border px-2.5 py-1.5", GRADE_BOX[grade])}>
            <dt className="w-full truncate text-[11px] leading-tight text-muted-foreground">{label}</dt>
            <dd className={cn("text-base font-semibold leading-tight tabular-nums", GRADE_TEXT[grade])}>{text ?? fmtNum(value)}</dd>
            {hint && <dd className="min-w-0 flex-1 truncate text-[11px] text-muted-foreground">{hint}</dd>}
        </div>
    );
}

/** Mức đơn bot đã lên trong ngày của một page: từ ngần này đơn trở lên là xanh; có đơn nhưng chưa tới là vàng; chưa có đơn là đỏ. */
const ORDERS_GOOD = 3;
/** Hội thoại chờ sale: từ ngần này trở lên là đỏ (sale đang bị dồn việc). */
const WAITING_BAD = 5;

/** Tải file Trả lời nhanh của Pancake làm kịch bản cho một page. Tải lại = cập nhật theo file mới (câu không còn trong file thì tắt). */
/**
 * Kịch bản Pancake của page. Một page bán nhiều sản phẩm (29/12/2026): mỗi sản phẩm một file kịch bản, ghi tên sản phẩm lúc tải.
 * Khách bấm quảng cáo nào thì bot dùng kịch bản của món đó (ô sản phẩm trong tên camp trùng tên kịch bản); camp nào máy chưa nhận ra
 * thì chọn tay ở danh sách bên dưới. Kịch bản không ghi tên = kịch bản chung, dùng cho mọi món.
 */
function ScriptBox({ p, canEdit, flash, reload }: { p: BotPage; canEdit: boolean; flash: Flash; reload: () => Promise<void> }) {
    const input = useRef<HTMLInputElement>(null);
    const target = useRef<string>("");
    const [busy, setBusy] = useState(false);
    const [adding, setAdding] = useState(false);
    const [name, setName] = useState("");
    const send = async (file: File, product: string, force: boolean): Promise<void> => {
        const body = new FormData();
        body.append("file", file);
        body.append("page_id", p.page_id);
        if (product) body.append("product", product);
        if (force) body.append("force", "1");
        const r = await fetch(IMPORT_API, { method: "POST", body });
        const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
        // 409 = tên file trùng tên một page khác (dễ tải nhầm) — hỏi lại rồi mới ghi.
        if (r.status === 409 && !force) {
            if (window.confirm(`${j.error}\n\nVẫn tải file này vào "${p.name}"?`)) await send(file, product, true);
            return;
        }
        if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
        const parts = [j.inserted && `${j.inserted} câu mới`, j.updated && `${j.updated} câu sửa`, j.unchanged && `${j.unchanged} câu giữ nguyên`,
            j.disabled && `tắt ${j.disabled} câu không còn trong file`, j.skipped?.length && `bỏ qua ${j.skipped.length} câu không dùng được`].filter(Boolean);
        flash.ok(`Đã tải kịch bản${product ? ` "${product}"` : ""} cho ${p.name}: ${parts.join(", ") || "không có gì đổi"}`);
        setAdding(false); setName("");
        await reload();
    };
    const pick = async (file: File | undefined) => {
        if (!file) return;
        setBusy(true);
        try { await send(file, target.current, false); } catch (e) { flash.err(e); } finally { setBusy(false); if (input.current) input.current.value = ""; }
    };
    const choose = (product: string) => { target.current = product; input.current?.click(); };
    const act = async (json: Record<string, unknown>, done: string) => {
        setBusy(true);
        try { await api(BOT_API, { json: { page_id: p.page_id, ...json } }); flash.ok(done); await reload(); } catch (e) { flash.err(e); } finally { setBusy(false); }
    };
    const scripts = p.scripts || [];
    const named = scripts.filter((x) => x.key);
    const locked = !canEdit || busy;
    const nameGeneral = () => {
        const v = window.prompt(`Kịch bản đang có của "${p.name}" là của sản phẩm nào? Gõ đúng tên sản phẩm như trong tên camp quảng cáo (ví dụ: Vòng trái tim).`)?.trim();
        if (v) void act({ action: "script_name", name: v }, `Đã gắn kịch bản đang có cho sản phẩm "${v}"`);
    };
    const unmatched = (p.camps || []).filter((c) => !c.script_key).length;
    // Sản phẩm để gắn camp: kịch bản theo sản phẩm + landing page là sản phẩm riêng (page có từ hai landing page không gắn kịch bản).
    const targets = [...named.map((x) => ({ key: x.key, name: x.name })),
        ...(p.ldps || []).filter((x) => x.product_key).map((x) => ({ key: x.product_key!, name: `Landing page: ${x.title || x.url.replace(/^https?:\/\//, "")}` }))];
    return (
        <div className="min-w-0 space-y-2">
            <p className="text-xs font-semibold">Pancake <span className="font-normal text-muted-foreground">(nguồn chính, file Trả lời nhanh)</span></p>
            <input ref={input} type="file" accept=".xlsx" className="hidden" aria-label={`File kịch bản Pancake của ${p.name}`} onChange={(e) => void pick(e.target.files?.[0])} />
            {!scripts.length && <p className="text-xs text-muted-foreground">{(p.ldps || []).some((x) => x.script_notes)
                ? "Chưa tải, và không bắt buộc: bot đã tự soạn kịch bản từ landing page. Tải file Trả lời nhanh của Pancake lên thì bot dùng file đó thay cho bản tự soạn."
                : "Chưa tải. Trên Pancake: Cài đặt page, Trả lời nhanh, Xuất. Tải file .xlsx đó lên đây, bot lấy chữ trong file để trả lời khách."}</p>}
            {scripts.length > 0 && (
                <ul className="divide-y divide-border/60 rounded-lg border border-border/60">
                    {scripts.map((x) => (
                        <li key={x.key || "chung"} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                            <div className="min-w-0 flex-1">
                                <p className="truncate text-sm">{x.key ? x.name : named.length ? "Kịch bản chung (dùng cho mọi sản phẩm)" : "Kịch bản của page"}</p>
                                <p className="truncate text-xs text-muted-foreground">{x.count} câu{x.uploaded_at ? `, tải ${fmtWhen(x.uploaded_at)}` : ""}{x.file ? `, ${x.file}` : ""}</p>
                            </div>
                            <button type="button" className={btnCls} disabled={locked} onClick={() => choose(x.key ? x.name : "")}>Tải lại</button>
                            {!x.key && <button type="button" className={btnCls} disabled={locked} onClick={nameGeneral}>Gắn tên sản phẩm</button>}
                            {x.key && <button type="button" className={btnCls} disabled={locked} onClick={() => {
                                if (window.confirm(`Gỡ kịch bản "${x.name}" khỏi ${p.name}? Bot thôi dùng ${x.count} câu của kịch bản này. Tải lại file là dùng lại được.`)) void act({ action: "script_remove", script_key: x.key }, `Đã gỡ kịch bản "${x.name}"`);
                            }}>Gỡ</button>}
                        </li>
                    ))}
                </ul>
            )}
            {adding ? (
                <div className="flex flex-wrap items-center gap-2">
                    <input className={cn(inputCls, "max-w-xs")} autoFocus placeholder="Tên sản phẩm, ví dụ: Vòng trái tim" aria-label="Tên sản phẩm của kịch bản" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
                    <button type="button" className={btnPrimary} disabled={locked || !name.trim()} onClick={() => choose(name.trim())}>
                        <Upload className="mr-1.5 inline h-4 w-4" aria-hidden />{busy ? "Đang tải lên" : "Chọn file"}
                    </button>
                    <button type="button" className={btnCls} disabled={busy} onClick={() => { setAdding(false); setName(""); }}>Thôi</button>
                </div>
            ) : (
                <div className="flex flex-wrap items-center gap-2">
                    {!scripts.length && <button type="button" className={btnPrimary} disabled={locked} onClick={() => choose("")}>
                        <Upload className="mr-1.5 inline h-4 w-4" aria-hidden />{busy ? "Đang tải lên" : "Tải kịch bản lên"}
                    </button>}
                    <button type="button" className={btnCls} disabled={locked} onClick={() => setAdding(true)}>
                        <Plus className="mr-1.5 inline h-4 w-4" aria-hidden />Thêm theo sản phẩm
                    </button>
                </div>
            )}
            {scripts.length > 0 && <p className="text-xs text-muted-foreground">{named.length > 1
                ? "Page có nhiều kịch bản: khách bấm quảng cáo của sản phẩm nào, bot dùng kịch bản của sản phẩm đó. Chưa rõ sản phẩm thì bot hỏi lại khách."
                : "Page bán nhiều sản phẩm: thêm mỗi sản phẩm một kịch bản, tên giống ô sản phẩm trong tên camp."}</p>}
            {targets.length > 0 && (p.camps || []).length > 0 && (
                <div className="space-y-1">
                    <p className="text-sm font-medium">Quảng cáo đang chạy về page{unmatched > 0 && <span className="ml-2 font-normal text-amber-700 dark:text-amber-400">{unmatched} camp chưa gắn sản phẩm</span>}</p>
                    <ul className="divide-y divide-border/60 rounded-lg border border-border/60">
                        {p.camps.map((c) => (
                            <li key={c.text} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                                <p className="min-w-0 flex-1 truncate text-sm" title={c.campaign}>{c.text}</p>
                                <select className={cn(inputCls, "w-auto max-w-[14rem]")} aria-label={`Sản phẩm cho camp ${c.text}`} disabled={locked} value={c.script_key || ""}
                                    onChange={(e) => void act({ action: "script_camp", script_key: e.target.value, camp_text: c.text },
                                        e.target.value ? `Camp "${c.text}" dùng "${targets.find((x) => x.key === e.target.value)?.name}"` : `Đã bỏ gắn camp "${c.text}"`)}>
                                    <option value="">{c.script_key && !c.manual ? "Bỏ gắn" : "Chưa gắn, bot hỏi lại khách"}</option>
                                    {targets.map((x) => <option key={x.key} value={x.key}>{x.name}{c.script_key === x.key && !c.manual ? " (máy tự nhận)" : ""}</option>)}
                                </select>
                            </li>
                        ))}
                    </ul>
                </div>
            )}
        </div>
    );
}

/**
 * Landing page của page (29/12/2026 — Sỹ Anh: "gửi mày 1 số link LDP để mày lấy thêm thông tin sale… dùng cho các page chạy LDP").
 * Dán link → máy chủ đọc trang, AI rút ý bán hàng (giá, combo, quà, giao hàng, đổi trả…) thành kiến thức của RIÊNG page này.
 * Kịch bản Pancake vẫn là nguồn chính; LDP bổ sung điều kịch bản không có. Sửa trang rồi thì bấm Đọc lại.
 */
function LdpBox({ p, canEdit, flash, reload }: { p: BotPage; canEdit: boolean; flash: Flash; reload: () => Promise<void> }) {
    const [url, setUrl] = useState("");
    const [product, setProduct] = useState("");
    const [busy, setBusy] = useState<string | null>(null);
    const ldps = p.ldps || [];
    const named = (p.scripts || []).filter((x) => x.key);
    const locked = !canEdit || !!busy;
    const read = async (link: string, prod: string) => {
        setBusy(link);
        try {
            const r = await api<{ notes: number; by_ai: boolean; disabled: number; script?: number; script_why?: string }>(LDP_API, { json: { page_id: p.page_id, url: link, product: prod } });
            flash.ok(`Đã đọc landing page cho ${p.name}: lấy được ${r.notes} ý${r.by_ai ? "" : " (AI chưa đọc được nên chỉ cắt đoạn chữ)"}${r.disabled ? `, bỏ ${r.disabled} ý không còn trên trang` : ""}`
                + (r.script ? `. Bot đã tự soạn kịch bản ${r.script} câu: chào hàng kèm ảnh, giá, mẫu xin thông tin` : r.script_why ? `. Chưa soạn được kịch bản: ${r.script_why}` : ""));
            setUrl(""); setProduct("");
            await reload();
        } catch (e) { flash.err(e); } finally { setBusy(null); }
    };
    const remove = async (link: string) => {
        if (!window.confirm(`Gỡ landing page này khỏi ${p.name}?\n\n${link}\n\nBot thôi dùng thông tin lấy từ trang này. Dán lại link là dùng lại được.`)) return;
        setBusy(link);
        try { await api(LDP_API, { json: { action: "remove", page_id: p.page_id, url: link } }); flash.ok("Đã gỡ landing page"); await reload(); }
        catch (e) { flash.err(e); } finally { setBusy(null); }
    };
    return (
        <div className="min-w-0 space-y-2 lg:border-l lg:border-border/60 lg:pl-4">
            <p className="text-xs font-semibold">Landing page <span className="font-normal text-muted-foreground">(dán link, không bắt buộc)</span></p>
            {ldps.length > 0 && (
                <ul className="divide-y divide-border/60 rounded-lg border border-border/60">
                    {ldps.map((x) => (
                        <li key={x.url} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                            <div className="min-w-0 flex-1 basis-64">
                                <a href={x.url} target="_blank" rel="noreferrer" className="block truncate text-sm hover:underline" title={x.url}>{x.title || x.url}</a>
                                <p className="truncate text-xs text-muted-foreground">
                                    {x.notes} ý{x.script_name ? `, của sản phẩm ${x.script_name}` : x.script_notes ? `, bot đã soạn kịch bản ${x.script_notes} câu` : ", chưa có kịch bản, bấm Đọc lại"}{x.fetched_at ? `, đọc ${fmtWhen(x.fetched_at)}` : ""}{x.by_ai ? "" : ", chưa qua AI"} · {x.url.replace(/^https?:\/\//, "")}
                                </p>
                            </div>
                            <button type="button" className={btnCls} disabled={locked} onClick={() => void read(x.url, x.script_name || "")}>{busy === x.url ? "Đang đọc" : "Đọc lại"}</button>
                            <button type="button" className={btnCls} disabled={locked} onClick={() => void remove(x.url)}>Gỡ</button>
                        </li>
                    ))}
                </ul>
            )}
            <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (url.trim()) void read(url.trim(), product); }}>
                <input className={cn(inputCls, "min-w-56 flex-1")} type="url" inputMode="url" placeholder="Dán link landing page" aria-label={`Link landing page của ${p.name}`}
                    value={url} maxLength={600} disabled={locked} onChange={(e) => setUrl(e.target.value)} />
                {named.length > 0 && (
                    <select className={cn(inputCls, "w-auto max-w-[12rem]")} aria-label="Landing page này của sản phẩm nào" disabled={locked} value={product} onChange={(e) => setProduct(e.target.value)}>
                        <option value="">Dùng cho mọi sản phẩm</option>
                        {named.map((x) => <option key={x.key} value={x.name}>{x.name}</option>)}
                    </select>
                )}
                <button type="submit" className={btnCls} disabled={locked || !url.trim()}>{busy && busy === url.trim() ? "Đang đọc trang, chờ khoảng nửa phút" : "Đọc trang này"}</button>
            </form>
            <p className="text-xs text-muted-foreground">Bot đọc chữ trên trang, không đọc chữ trong ảnh. Lệch với Pancake thì theo Pancake.</p>
            {ldps.some((x) => x.product_key) && <p className="text-xs text-muted-foreground">Mỗi landing page ở trên là một sản phẩm riêng. Bot tự soạn kịch bản từ trang: câu chào hàng kèm ảnh, giá, mẫu xin thông tin và xác nhận đơn, không cần tải file Pancake. Khách bấm quảng cáo của sản phẩm nào, bot chat theo trang đó; chưa rõ thì bot hỏi lại khách.</p>}
        </div>
    );
}

/**
 * Token của page trên Pancake (page_access_token): có token thì bot mới gửi tin, gắn thẻ, trả lời bình luận được. Máy tự đọc từ tài khoản
 * Pancake đã nối; page nào máy không đọc được thì dán tay ở đây. Máy chủ thử token với Pancake rồi mới lưu (pages → save_token), lưu mã hoá.
 */
function TokenBox({ p, canEdit, flash, reload }: { p: BotPage; canEdit: boolean; flash: Flash; reload: () => Promise<void> }) {
    const [token, setToken] = useState("");
    const [busy, setBusy] = useState(false);
    const save = async () => {
        setBusy(true);
        try {
            await api(PAGES_API, { json: { action: "save_token", page_id: p.page_id, token: token.trim() } });
            flash.ok(`Pancake đã nhận token, đã lưu cho ${p.name}`);
            setToken("");
            await reload();
        } catch (e) { flash.err(e); } finally { setBusy(false); }
    };
    return (
        <div className={cardCls}>
            <p className="text-sm font-semibold">Token page <span className={cn("text-xs font-normal", p.has_page_token ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400")}>
                {p.has_page_token ? `đã có${p.page_token_masked ? ` ${p.page_token_masked}` : ""}` : "chưa có, bot chưa gửi được tin"}</span></p>
            {canEdit && (
                <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (token.trim().length >= 10) void save(); }}>
                    <input className={cn(inputCls, "min-w-56 flex-1")} type="password" autoComplete="off" spellCheck={false} maxLength={1000} value={token} disabled={busy}
                        onChange={(e) => setToken(e.target.value)} aria-label={`Token page của ${p.name}`} placeholder={p.has_page_token ? "Dán token mới để thay" : "Dán page_access_token của page"} />
                    <button type="submit" className={btnPrimary} disabled={busy || token.trim().length < 10}>{busy ? "Đang thử" : "Thử và lưu"}</button>
                </form>
            )}
            <p className="text-xs text-muted-foreground">Lấy ở Pancake, phần cài đặt của page. Máy thử token với Pancake trước, sai thì không lưu. Tạo token mới bên Pancake thì token cũ hết dùng được.</p>
        </div>
    );
}

function PageCard({ p, products, data, save, canEdit, startOpen, flash, reload, remove }: {
    p: BotPage; products: BotProduct[]; data: BotData; save: Save; canEdit: boolean; startOpen: boolean; flash: Flash; reload: () => Promise<void>;
    remove: (p: BotPage) => Promise<void>;
}) {
    const [asking, setAsking] = useState(false);
    const [open, setOpen] = useState(startOpen);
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
            if (!window.confirm(`Bật AI ở "${p.name}"? Bot sẽ gửi tin thật cho khách.\n\n${warn}`)) return;
        }
        void run({ level: l }, l === "off" ? `Đã tắt AI ở ${p.name}` : l === "live" ? `AI ON ở ${p.name}, bot đang gửi khách` : `AI learning ở ${p.name}: bot soạn thử, khách chưa nhận gì`);
    };
    const flip = (k: "opening" | "followup" | "comments", on: string, off: string) => (v: boolean) => void run({ takeover: { [k]: v } }, `${v ? on : off} ở ${p.name}`);
    const locked = !canEdit || busy;
    const hours = data.followup_hours.map((h) => String(h).replace(".", ",")).join(", ");
    const resting = p.level !== "off" && !p.enabled;
    const running = p.level !== "off" && p.enabled && data.enabled;
    const panelId = `page-${p.page_id}`;
    const t = p.today;
    const nScripts = (p.scripts || []).length;
    const nLdp = (p.ldps || []).length;
    const scriptState = [p.script.count ? `Pancake ${nScripts > 1 ? `${nScripts} kịch bản, ` : ""}${p.script.count} câu` : "Pancake chưa tải",
        nLdp ? `LDP ${nLdp} trang${(p.ldps || []).some((x) => x.script_notes) ? ", bot đã soạn kịch bản" : ""}` : "LDP chưa có"].join(" · ");
    // Việc còn thiếu của RIÊNG page này (29/12/2026 — thay bảng "Còn N bước" chung ở đầu trang): đọc là biết bấm gì tiếp.
    // 29/12/2026 (Sỹ Anh: "cần 1 trong 2 để mày có thêm thông tin sản phẩm là được… không cần báo đỏ"): có kịch bản Pancake HOẶC LDP
    // (hoặc sản phẩm dùng được) là bot đã có thông tin để chat → không nhắc tải kịch bản, không gắn nhãn "Chưa có kịch bản".
    const hasSource = !!p.script.count || nLdp > 0 || p.product_ready;
    const todo = [
        !hasSource && "tải kịch bản Pancake hoặc thêm link LDP",
        p.old_bot_turns > 0 && "tắt kịch bản cũ bên Botcake và Pancake",
        p.level === "off" ? "mở Cài đặt page, bật AI learning để xem bot soạn câu" : p.level === "shadow" ? "thấy bot soạn ổn thì bật AI ON" : "",
        p.level !== "off" && !data.enabled && "bật công tắc Chatbot ở đầu trang",
    ].filter(Boolean) as string[];
    // Màu của cả box (29/12/2026 — Sỹ Anh): xanh = AI đang chạy gửi khách và không thiếu gì; đỏ = chưa có gì (chưa kịch bản, chưa LDP,
    // chưa sản phẩm dùng được); vàng = có rồi nhưng còn thiếu (chưa bật AI ON, đang học, còn bot cũ, page đang nghỉ…).
    const health: Grade = !hasSource ? "bad" : p.level === "live" && running && !p.old_bot_turns ? "good" : "mid";
    const healthLabel = health === "good" ? "AI đang chạy" : health === "bad" ? "Chưa có gì" : p.level === "off" ? "Chưa bật AI" : p.level === "shadow" ? "Đang học" : "Còn thiếu";
    // Màu từng ô số. Page OFF (hoặc đang nghỉ) thì để xám: chưa chạy nên chưa có gì để chấm.
    const idle = !running;
    const g = {
        handled: idle ? "idle" : !t.handled ? "bad" : t.sent < t.handled ? "mid" : "good",
        waiting: idle && !t.waiting_sale ? "idle" : !t.waiting_sale ? "good" : t.waiting_sale >= WAITING_BAD ? "bad" : "mid",
        orders: idle && !t.orders ? "idle" : t.orders >= ORDERS_GOOD ? "good" : t.orders ? "mid" : "bad",
        comments: idle || !p.comments ? "idle" : t.comments ? "good" : "mid",
        cost: t.errors ? "bad" : idle || !t.cost_usd ? "idle" : "good",
    } satisfies Record<string, Grade>;
    return (
        <li className={cn("overflow-hidden rounded-lg border bg-card transition-colors",
            health === "good" ? "border-emerald-400 dark:border-emerald-500/60" : health === "bad" ? "border-rose-400 dark:border-rose-500/60" : "border-amber-400 dark:border-amber-500/60")}>
            {/* Bố cục gọn (29/12/2026 — Sỹ Anh: "giao diện đang quá to… gộp kịch bản Pancake, LDP làm 1, luật riêng và AI learning vào trong cài đặt"):
                một dòng tên page + công tắc AI ON, một dòng số, một dòng chân (Cài đặt page · Kịch bản · Xoá). AI ON = Gửi thật; AI learning = Nghe thử, bật ở Cài đặt page. */}
            <div className={cn("flex flex-wrap items-center gap-x-2.5 gap-y-1.5 px-3 py-2",
                health === "good" ? "bg-emerald-50 dark:bg-emerald-500/10" : health === "bad" ? "bg-rose-50 dark:bg-rose-500/10" : "bg-amber-50 dark:bg-amber-500/10")}>
                <div className="flex min-w-0 flex-1 basis-56 items-center gap-2">
                    {/* Chấm trạng thái: xám = tắt, cam = bật nhưng chưa chạy, vòng rỗng = nghe thử, chấm đặc = gửi thật. */}
                    <span aria-hidden className={cn("h-2 w-2 shrink-0 rounded-full",
                        p.level === "off" ? "bg-slate-300 dark:bg-slate-600" : !running ? "bg-amber-500" : p.level === "live" ? "bg-emerald-500" : "border-2 border-sky-500")} />
                    <div className="min-w-0 flex-1">
                        <h4 className="truncate text-sm font-semibold leading-tight text-foreground">{p.name}</h4>
                        <p className="truncate text-xs text-muted-foreground">{summaryOf(p, product)}</p>
                    </div>
                </div>
                <Pill tone={health === "good" ? "green" : health === "bad" ? "red" : "amber"}>{healthLabel}</Pill>
                {resting && <Pill tone="red">{p.status === "no_token" ? "Chưa có token" : p.status_label}</Pill>}
                {p.old_bot_turns > 0 && <Pill tone="amber">Còn tin tự động cũ</Pill>}
                {p.level !== "off" && !!p.product_key && !p.product_ready && <Pill tone="amber">Sản phẩm chưa dùng được</Pill>}
                {/* Chỉ nhắc ở page chạy lối Chatbot Sỹ Anh (bật một trong ba việc) — page chat theo món của camp không cần kịch bản. */}
                {p.level !== "off" && (p.opening || p.followup || p.comments) && !hasSource && <Pill tone="amber">Chưa có kịch bản</Pill>}
                <div className="flex shrink-0 items-center gap-2 rounded-md border border-border/70 bg-background px-2 py-1">
                    <span className={cn("text-xs font-semibold", p.level === "live" ? "text-emerald-700 dark:text-emerald-400" : p.level === "shadow" ? "text-sky-700 dark:text-sky-300" : "text-muted-foreground")}>
                        {p.level === "live" ? "AI ON" : p.level === "shadow" ? "AI learning" : "AI OFF"}
                    </span>
                    <Switch on={p.level === "live"} disabled={locked} label={p.level === "live" ? `Tắt AI ở ${p.name}` : `Bật AI gửi thật ở ${p.name}`} onChange={(v) => setLevel(v ? "live" : "off")} />
                </div>
            </div>
            {todo.length > 0 && <p className="px-3 pt-2 text-xs text-amber-700 dark:text-amber-400">Việc cần làm: {todo.join(" · ")}.</p>}
            <dl className="grid grid-cols-2 gap-1.5 px-3 py-2 sm:grid-cols-3 lg:grid-cols-5">
                <Num label="Tin đã xử lý" value={t.handled} grade={g.handled} hint={!t.handled ? undefined : t.sent === t.handled ? "đã gửi khách" : t.sent ? `${fmtNum(t.sent)} đã gửi khách, còn lại nghe thử` : "nghe thử, khách chưa nhận"} />
                <Num label="Đang chờ sale" value={t.waiting_sale} grade={g.waiting} hint={t.waiting_sale ? "chưa đọc trên Pancake" : undefined} />
                <Num label="Đơn đã lên" value={t.orders} grade={g.orders} hint={running && !t.orders ? "hôm nay chưa chốt" : undefined} />
                <Num label="Bình luận đã trả lời" value={t.comments} grade={g.comments} hint={!p.comments ? "đang tắt" : undefined} />
                <Num label="Tiền AI" value={t.cost_usd} grade={g.cost} text={fmtUsd(t.cost_usd)}
                    hint={t.errors ? <>{fmtNum(t.errors)} lượt lỗi, xem <Link className="underline" href="/talpha/ai-logs">Nhật ký AI</Link></> : undefined} />
            </dl>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border/60 px-3 py-1.5 text-xs">
                <button type="button" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(!open)}
                    className="flex items-center gap-1 rounded font-medium text-muted-foreground outline-none ring-orange-400 hover:text-foreground focus-visible:ring-2">
                    <ChevronRight className={cn("h-3.5 w-3.5 shrink-0 transition-transform", open && "rotate-90")} aria-hidden />
                    {open ? "Đóng cài đặt" : "Cài đặt page"}
                </button>
                {/* Kịch bản Pancake + LDP gộp một chỗ: đọc là biết page đã có nguồn thông tin chưa, bấm vào là mở Cài đặt page để tải / sửa. */}
                <button type="button" onClick={() => setOpen(true)} title="Mở Cài đặt page để tải hoặc sửa kịch bản"
                    className={cn("min-w-0 truncate rounded outline-none ring-orange-400 hover:underline focus-visible:ring-2",
                        p.script.count || nLdp ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400")}>
                    Kịch bản: {scriptState}
                </button>
                {!!p.house_rules && <span className="text-muted-foreground">Có luật riêng</span>}
                {/* Xoá page = bỏ page khỏi chatbot (AI tắt, page ẩn khỏi danh sách); kịch bản, LDP, nhật ký giữ nguyên, thêm lại là có lại. Phải bấm xác nhận lần hai. */}
                {canEdit && (asking ? (
                    <span className="ml-auto flex items-center gap-2" role="alertdialog" aria-label={`Xác nhận xoá page ${p.name}`}>
                        <span className="font-medium text-rose-700 dark:text-rose-300">Xoá page này khỏi chatbot?</span>
                        <button type="button" autoFocus disabled={busy} className="rounded bg-rose-600 px-2 py-0.5 font-semibold text-white outline-none ring-rose-400 hover:bg-rose-700 focus-visible:ring-2 disabled:opacity-60"
                            onClick={async () => { setBusy(true); try { await remove(p); } finally { setBusy(false); setAsking(false); } }}>{busy ? "Đang xoá" : "Xoá"}</button>
                        <button type="button" disabled={busy} className="rounded border border-border bg-background px-2 py-0.5 outline-none ring-orange-400 hover:bg-muted focus-visible:ring-2" onClick={() => setAsking(false)}>Thôi</button>
                    </span>
                ) : (
                    <button type="button" disabled={busy} onClick={() => setAsking(true)}
                        className="ml-auto flex items-center gap-1 rounded text-muted-foreground outline-none ring-rose-400 hover:text-rose-600 focus-visible:ring-2 dark:hover:text-rose-400">
                        <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden />Xoá page
                    </button>
                ))}
            </div>

            {open && (
                <div id={panelId} className="space-y-2.5 border-t border-border/60 bg-muted/30 p-3">
                    {resting && <p className="text-xs text-rose-600 dark:text-rose-400">{p.status === "no_token"
                        ? "Chưa lấy được token của page này. Kiểm tra tài khoản Pancake đã nối còn quyền ở page không, rồi bật lại AI learning."
                        : `Page đang nghỉ: ${p.status_label}${p.health_detail ? `. ${p.health_detail}` : ""}`}</p>}
                    {p.old_bot_turns > 0 && <p className="text-xs text-amber-700 dark:text-amber-400">24 giờ qua có {p.old_bot_turns} lượt khách do tin tự động cũ trả lời, bot phải nhường. Tắt kịch bản của page này bên Botcake và Pancake.</p>}
                    {p.live_test > 0 && <p className="text-xs text-sky-700 dark:text-sky-400">Đang thử hẹp: chỉ gửi cho {p.live_test} hội thoại trong danh sách thử. Bỏ danh sách thử ở AI Chatbot, Cài đặt theo page để gửi mọi khách.</p>}
                    {p.waiting_followups > 0 && <p className="text-xs text-muted-foreground">{p.waiting_followups} khách đang chờ tới giờ nhắc.</p>}

                    {/* 1. Kịch bản (Pancake + LDP + sản phẩm chính trong MỘT thẻ) — 2. Bot làm việc gì (có AI learning) — 3. Luật riêng. */}
                    <div className={cardCls}>
                        <p className="text-sm font-semibold">Kịch bản <span className="text-xs font-normal text-muted-foreground">bot lấy thông tin ở đây để trả lời khách</span></p>
                        <div className="grid items-start gap-x-4 gap-y-3 lg:grid-cols-2">
                            <ScriptBox p={p} canEdit={canEdit} flash={flash} reload={reload} />
                            <LdpBox p={p} canEdit={canEdit} flash={flash} reload={reload} />
                        </div>
                        <div className="grid items-center gap-x-3 gap-y-1 border-t border-border/60 pt-2 md:grid-cols-[auto_minmax(0,16rem)_1fr]">
                            <p className="text-xs font-semibold">Sản phẩm chính <span className="font-normal text-muted-foreground">(không bắt buộc)</span></p>
                            <SearchableSelect ariaLabel={`Sản phẩm chính của ${p.name}`} placeholder="Chưa chọn" value={p.product_key} options={options} disabled={locked}
                                onChange={(v) => v !== p.product_key && void run({ takeover: { product_key: v } }, v ? `Đã đặt sản phẩm chính cho ${p.name}` : `Đã bỏ sản phẩm chính của ${p.name}`)} />
                            <ProductNote p={p} product={product} />
                        </div>
                    </div>

                    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                        <Toggle on={p.level === "shadow"} disabled={locked} label="AI learning" hint="Bot soạn thử, khách chưa nhận gì. Bật AI ON thì hết học" onChange={(v) => setLevel(v ? "shadow" : "off")} />
                        <Toggle on={p.opening} disabled={locked} label="Chào khách mới" hint={p.product_ready ? "Giới thiệu, báo giá, gửi ảnh ngay tin đầu" : "Gửi câu Chào hàng của kịch bản kèm ảnh"} onChange={flip("opening", "Đã bật chào khách mới", "Đã tắt chào khách mới")} />
                        <Toggle on={p.followup} disabled={locked} label="Nhắc khách" hint={`Khách im thì nhắc sau ${hours} giờ`} onChange={flip("followup", "Đã bật nhắc khách", "Đã tắt nhắc khách")} />
                        <Toggle on={p.comments} disabled={locked} label="Trả lời bình luận" hint="Trả lời dưới bài và nhắn riêng một tin" onChange={flip("comments", "Đã bật trả lời bình luận", "Đã tắt trả lời bình luận")} />
                    </div>

                    {/* Ô khoá DeepSeek (30/12/2026 — Sỹ Anh: "thêm nút chọn khoá 1,2"): mỗi page chọn dùng ô 1 hay 2 ở Quản trị → Khoá kết nối → AI Chatbot.
                        Tách số dư / hạn mức: hai nhóm page dùng hai khoá khác nhau, hết một bên không dừng bên kia. Ô 2 trống thì page chọn 2 vẫn chạy bằng ô 1. */}
                    <div className={cardCls}>
                        <p className="text-sm font-semibold">Khoá DeepSeek <span className="text-xs font-normal text-muted-foreground">
                            Chọn ô 1 hay ô 2 — nhập ở Quản trị → Khoá kết nối → AI Chatbot. Mỗi page dùng ô riêng để tách số dư</span></p>
                        <div className="flex flex-wrap items-center gap-2">
                            {[1, 2].map((slot) => (
                                <button key={slot} type="button" disabled={locked || p.deepseek_key_slot === slot}
                                    onClick={() => void run({ deepseek_key_slot: slot as 1 | 2 }, `Đã chuyển ${p.name} sang khoá DeepSeek ${slot}`)}
                                    className={cn("rounded-md border px-3 py-1 text-sm font-medium outline-none ring-orange-400 focus-visible:ring-2 disabled:cursor-default",
                                        p.deepseek_key_slot === slot
                                            ? "border-emerald-400 bg-emerald-50 text-emerald-700 dark:border-emerald-500/60 dark:bg-emerald-500/10 dark:text-emerald-300"
                                            : "border-border bg-background hover:bg-muted disabled:opacity-60")}>
                                    Khoá {slot}{p.deepseek_key_slot === slot ? " (đang dùng)" : ""}
                                </button>
                            ))}
                            {p.deepseek_key_slot === 2 && !data.has_deepseek_key_2 && (
                                <span className="text-xs text-amber-700 dark:text-amber-400">Ô 2 chưa có khoá — tạm chạy bằng ô 1. Dán khoá ở Quản trị → Khoá kết nối → AI Chatbot.</span>
                            )}
                        </div>
                    </div>

                    <div className="grid items-start gap-2 lg:grid-cols-2">
                    <TokenBox p={p} canEdit={canEdit} flash={flash} reload={reload} />
                    <div className={cardCls}>
                        <p className="text-sm font-semibold">Luật riêng <span className="text-xs font-normal text-muted-foreground">
                            {p.house_rules === null ? "chỉ giám đốc xem được" : p.house_rules ? `đang có ${fmtNum(p.house_rules.length)} ký tự` : "chưa có, bot theo luật chung"}</span></p>
                        {p.house_rules !== null && (
                            <div className="flex flex-wrap items-end gap-2">
                                <textarea className={cn(inputCls, "min-h-16 min-w-56 flex-1")} rows={2} maxLength={4000} value={rules} disabled={!canEdit} onChange={(e) => setRules(e.target.value)}
                                    aria-label={`Luật riêng của ${p.name}`} placeholder="Chỉ ghi điều khác với luật chung, ví dụ: page này được nói là vàng thật, mua 2 tặng 1 tới hết tháng." />
                                <button type="button" className={btnPrimary} disabled={locked || rules === (p.house_rules || "")} onClick={() => void run({ house_rules: rules }, `Đã lưu luật riêng của ${p.name}`)}>Lưu</button>
                            </div>
                        )}
                    </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                        <Link href={settingsHref("chay-thu", p.page_id)} className={btnCls}>Chạy thử page này</Link>
                    </div>
                </div>
            )}
        </li>
    );
}

/** `master`: công tắc bật / tắt chatbot ở mọi page, đặt trên dòng tiêu đề (thay dải trạng thái lớn ở đầu trang). */
export function PagesSection({ data, reload, flash, master }: { data: BotData; reload: () => Promise<void>; flash: Flash; master?: ReactNode }) {
    const [q, setQ] = useState("");
    const [market, setMarket] = useState("");
    const [adding, setAdding] = useState(false);
    const [added, setAdded] = useState<string | null>(null);
    const pages = data.pages;
    const markets = useMemo(() => [...new Set(pages.map((p) => p.market).filter((x): x is string => !!x))].sort(), [pages]);
    const shown = useMemo(() => pages.filter((p) => (!market || p.market === market)
        && (!q.trim() || fold(p.name).includes(fold(q.trim())))), [pages, market, q]);
    const save: Save = async (ids, patch, done) => {
        try { await api(BOT_API, { json: { action: "save", page_ids: ids, ...patch } }); flash.ok(done); } catch (e) { flash.err(e); }
        await reload();
    };
    // Xoá page = bỏ chọn (ai-chatbot/pages action "remove"): AI tắt, page ẩn khỏi danh sách; dữ liệu của page giữ nguyên.
    const remove = async (p: BotPage) => {
        try { await api(PAGES_API, { json: { action: "remove", page_id: p.page_id } }); flash.ok(`Đã xoá ${p.name} khỏi chatbot. Kịch bản và nhật ký còn giữ, bấm Thêm page là có lại`); }
        catch (e) { flash.err(e); }
        await reload();
    };
    const can = data.can_manage;
    const n = shown.length;
    const filtered = !!market || !!q.trim();
    return (<>
        <section id={PAGES_ANCHOR} aria-labelledby="cac-page-title" className="scroll-mt-4 space-y-3">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <h3 id="cac-page-title" className="text-base font-semibold">Các page</h3>
                <span className="text-xs text-muted-foreground">Số trong mỗi box là của hôm nay</span>
                <div className="ml-auto flex flex-wrap items-center gap-3">
                    {master}
                    {/* Ít page thì nhìn một lượt là hết, không cần ô tìm / lọc. */}
                    {pages.length > MANY && (
                        <div className="relative min-w-40 flex-1 xl:w-56 xl:flex-none">
                            <Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-muted-foreground" />
                            <input className={cn(inputCls, "pl-8")} placeholder="Tìm page" aria-label="Tìm page" value={q} onChange={(e) => setQ(e.target.value)} />
                        </div>
                    )}
                    {pages.length > MANY && markets.length > 1 && (
                        <SearchableSelect className="w-36" ariaLabel="Lọc theo nước" placeholder="Mọi nước" value={market} onChange={setMarket}
                            options={[{ value: "", label: "Mọi nước" }, ...markets.map((m) => ({ value: m, label: m }))]} />
                    )}
                    {can && <button type="button" className={btnPrimary} onClick={() => setAdding(true)}><Plus className="h-4 w-4" /> Thêm page</button>}
                </div>
            </div>

            {!data.enabled && pages.some((p) => p.level !== "off") && <Notice tone="warn">Chatbot đang tắt toàn bộ. Page bật AI ON hay AI learning cũng chưa chạy cho tới khi bạn bật công tắc Chatbot ở trên.</Notice>}

            {n ? <ul className="space-y-3">{shown.map((p) => <PageCard key={p.page_id} p={p} products={data.products} data={data} save={save} canEdit={can} startOpen={pages.length === 1 || p.page_id === added} flash={flash} reload={reload} remove={remove} />)}</ul>
                : <Empty>{pages.length
                    ? <>Không có page nào khớp.{filtered && <button type="button" className={btnCls} onClick={() => { setQ(""); setMarket(""); }}>Bỏ lọc</button>}</>
                    : <>Chưa có page nào.{can && <button type="button" className={btnCls} onClick={() => setAdding(true)}>Thêm page đầu tiên</button>}</>}</Empty>}
        </section>
        {/* Ngoài khối space-y: lề của nó đẩy lớp phủ lệch xuống 12px */}
        {adding && <AddPageDialog onClose={() => setAdding(false)} onAdded={(id) => {
            setAdding(false); setAdded(id); setMarket(""); setQ("");
            flash.ok("Đã thêm page, AI đang OFF. Tải kịch bản Pancake cho page rồi bật AI learning trước"); void reload();
        }} />}
    </>);
}
