"use client";

// Chatbot Sỹ Anh → Page (22/12/2026): mỗi page một thẻ — tắt / nghe thử / gửi thật, sản phẩm chính, chào khách mới, nhắc khách, bình luận,
// luật riêng. Đổi là lưu ngay. Cài đặt sâu (giọng, giờ làm, thẻ, ảnh, lên đơn) vẫn ở AI Chatbot → Cài đặt theo page.
import { useMemo, useState } from "react";
import Link from "next/link";
import { Plus, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import SearchableSelect, { fold } from "@/components/ui/searchable-select";
import { ActionButton, Empty, ErrorBox, Loading, Notice, Pill, api, btnCls, btnPrimary, inputCls, useApi, useFlash } from "../ai-chatbot/shared";
import { AddPageDialog, Switch } from "../ai-chatbot/pages/page-list";
import { BOT_API, LEVEL_LABELS, type BotData, type BotPage, type BotProduct, type Level } from "./types";
import { Toast } from "./toast";

type Patch = { level?: Level; takeover?: Partial<Pick<BotPage, "opening" | "followup" | "comments" | "product_key">>; house_rules?: string };
type Save = (ids: string[], patch: Patch, done: string) => Promise<void>;

function LevelSwitch({ value, onChange, disabled }: { value: Level; onChange: (l: Level) => void; disabled: boolean }) {
    return (
        <div role="radiogroup" aria-label="Chế độ của page" className="inline-flex rounded-lg border border-border p-0.5">
            {(["off", "shadow", "live"] as const).map((l) => (
                <button key={l} type="button" role="radio" aria-checked={value === l} disabled={disabled} onClick={() => value !== l && onChange(l)}
                    className={cn("rounded-md px-3 py-1 text-sm transition-colors disabled:cursor-not-allowed",
                        value !== l ? "text-muted-foreground hover:text-foreground"
                            : l === "live" ? "bg-emerald-600 font-medium text-white" : l === "shadow" ? "bg-sky-600 font-medium text-white" : "bg-slate-500 font-medium text-white")}>
                    {LEVEL_LABELS[l]}
                </button>
            ))}
        </div>
    );
}

const STATUS_HINT: Record<BotProduct["status"], string> = { approved: "đã duyệt", draft: "chưa duyệt", seed: "chưa duyệt", empty: "chưa có hồ sơ" };

/** Dòng dưới ô sản phẩm: AI dùng được chưa, còn thiếu gì, bấm vào đâu để làm. */
function ProductNote({ p, product }: { p: BotPage; product: BotProduct | null }) {
    if (!p.product_key) return <p className="text-xs text-muted-foreground">Chưa chọn thì bot chỉ chào chung, không tự báo sản phẩm và giá.</p>;
    if (!product) return <p className="text-xs text-rose-600 dark:text-rose-400">Sản phẩm này không còn trong kho, chọn lại.</p>;
    const link = <Link className="font-medium underline" href={`/talpha/products?sp=${encodeURIComponent(product.key)}`}>Mở hồ sơ</Link>;
    if (product.status !== "approved") return <p className="text-xs text-amber-700 dark:text-amber-400">Hồ sơ {STATUS_HINT[product.status]} nên bot chưa được đọc. {link}</p>;
    if (!p.product_ready) return <p className="text-xs text-amber-700 dark:text-amber-400">Đã duyệt nhưng chưa có trong kho của nước {p.market || "này"} trên POS, hoặc đang chờ đồng bộ. {link}</p>;
    return <p className="text-xs text-emerald-700 dark:text-emerald-400">Bot dùng được{product.images ? `, có ${product.images} ảnh gửi kèm` : ", chưa có ảnh để gửi kèm"}. {link}</p>;
}

function Toggle({ on, label, hint, onChange, disabled }: { on: boolean; label: string; hint: string; onChange: (v: boolean) => void; disabled: boolean }) {
    return (
        <div className="flex items-start gap-2.5">
            <Switch on={on} label={label} disabled={disabled} onChange={onChange} />
            <div className="min-w-0"><p className="text-sm">{label}</p><p className="text-xs text-muted-foreground">{hint}</p></div>
        </div>
    );
}

function PageCard({ p, products, data, save, canEdit }: { p: BotPage; products: BotProduct[]; data: BotData; save: Save; canEdit: boolean }) {
    const [open, setOpen] = useState(false);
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
                p.opening && !p.product_ready ? "Sản phẩm chính chưa sẵn sàng nên bot chưa báo giá được khi chào khách." : "",
                !data.enabled ? "Chatbot đang tắt toàn bộ, bật ở Tổng quan thì page này mới chạy." : "",
            ].filter(Boolean).map((x) => `• ${x}`).join("\n");
            if (!window.confirm(`Gửi thật cho khách của "${p.name}"?\n\n${warn}`)) return;
        }
        void run({ level: l }, l === "off" ? `Đã tắt bot ở ${p.name}` : l === "live" ? `${p.name} đã chuyển sang Gửi thật` : `${p.name} đang nghe thử, khách chưa nhận gì`);
    };
    const flip = (k: "opening" | "followup" | "comments", on: string, off: string) => (v: boolean) => void run({ takeover: { [k]: v } }, `${v ? on : off} ở ${p.name}`);
    const locked = !canEdit || busy;
    const hours = data.followup_hours.map((h) => String(h).replace(".", ",")).join(", ");
    return (
        <li className="rounded-xl border border-border bg-card p-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <div className="min-w-0 flex-1">
                    <h3 className="truncate text-sm font-semibold">{p.name}</h3>
                    <p className="text-xs text-muted-foreground">{p.market || "Chưa gán nước, gán ở Cài đặt sâu"}{p.waiting_followups ? ` · ${p.waiting_followups} khách đang chờ nhắc` : ""}</p>
                </div>
                <LevelSwitch value={p.level} onChange={setLevel} disabled={locked} />
            </div>
            {p.level !== "off" && !p.enabled && <p className="mt-2 text-xs text-rose-600 dark:text-rose-400">{p.status === "no_token"
                ? "Chưa lấy được token của page này. Kiểm tra tài khoản Pancake đã nối còn quyền ở page không, rồi bấm lại Nghe thử."
                : `Page đang nghỉ: ${p.status_label}${p.health_detail ? `. ${p.health_detail}` : ""}`}</p>}
            {p.old_bot_turns > 0 && <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">24 giờ qua có {p.old_bot_turns} lượt khách do tin tự động cũ trả lời, bot phải nhường. Tắt kịch bản của page này bên Botcake và Pancake.</p>}
            {p.live_test > 0 && <p className="mt-2 text-xs text-sky-700 dark:text-sky-400">Đang thử hẹp: chỉ gửi cho {p.live_test} hội thoại trong danh sách thử. Bỏ danh sách ở Cài đặt sâu để gửi mọi khách.</p>}

            <div className="mt-3 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
                <div className="min-w-0 space-y-1">
                    <p className="text-sm">Sản phẩm chính</p>
                    <SearchableSelect ariaLabel={`Sản phẩm chính của ${p.name}`} placeholder="Chưa chọn" value={p.product_key} options={options} disabled={locked}
                        onChange={(v) => v !== p.product_key && void run({ takeover: { product_key: v } }, v ? `Đã đặt sản phẩm chính cho ${p.name}` : `Đã bỏ sản phẩm chính của ${p.name}`)} />
                    <ProductNote p={p} product={product} />
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                    <Toggle on={p.opening} disabled={locked} label="Chào khách mới" hint="Giới thiệu, báo giá, gửi ảnh ngay tin đầu" onChange={flip("opening", "Đã bật chào khách mới", "Đã tắt chào khách mới")} />
                    <Toggle on={p.followup} disabled={locked} label="Nhắc khách" hint={`Khách im thì nhắc sau ${hours} giờ`} onChange={flip("followup", "Đã bật nhắc khách", "Đã tắt nhắc khách")} />
                    <Toggle on={p.comments} disabled={locked} label="Trả lời bình luận" hint="Trả lời dưới bài và nhắn riêng một tin" onChange={flip("comments", "Đã bật trả lời bình luận", "Đã tắt trả lời bình luận")} />
                </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border/60 pt-3 text-sm">
                {p.house_rules !== null && <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="font-medium text-orange-600 hover:underline dark:text-orange-400">{open ? "Đóng luật riêng" : p.house_rules ? "Sửa luật riêng" : "Thêm luật riêng"}</button>}
                <Link href={`/talpha/chatbot-test?page_id=${encodeURIComponent(p.page_id)}`} className="text-muted-foreground hover:text-foreground hover:underline">Chạy thử</Link>
                <Link href="/talpha/ai-knowledge" className="text-muted-foreground hover:text-foreground hover:underline">Cài đặt sâu</Link>
            </div>
            {open && (
                <div className="mt-2 space-y-2">
                    <textarea className={cn(inputCls, "min-h-28")} maxLength={4000} value={rules} disabled={!canEdit} onChange={(e) => setRules(e.target.value)}
                        aria-label={`Luật riêng của ${p.name}`} placeholder="Chỉ ghi điều khác với luật chung, ví dụ: page này được nói là vàng thật, mua 2 tặng 1 tới hết tháng." />
                    <button type="button" className={btnPrimary} disabled={locked || rules === (p.house_rules || "")} onClick={() => void run({ house_rules: rules }, `Đã lưu luật riêng của ${p.name}`)}>Lưu luật riêng</button>
                </div>
            )}
        </li>
    );
}

export default function ChatbotPagesTab() {
    const { data, error, reload } = useApi<BotData>(BOT_API);
    const [q, setQ] = useState("");
    const [market, setMarket] = useState("");
    const [adding, setAdding] = useState(false);
    const flash = useFlash();
    const pages = useMemo(() => data?.pages || [], [data]);
    const markets = useMemo(() => [...new Set(pages.map((p) => p.market).filter((x): x is string => !!x))].sort(), [pages]);
    const shown = useMemo(() => pages.filter((p) => (!market || p.market === market) && (!q.trim() || fold(p.name).includes(fold(q.trim())))), [pages, market, q]);
    const save: Save = async (ids, patch, done) => {
        try { await api(BOT_API, { json: { action: "save", page_ids: ids, ...patch } }); flash.ok(done); } catch (e) { flash.err(e); }
        await reload();
    };
    if (error) return <ErrorBox>{error}</ErrorBox>;
    if (!data) return <Loading />;
    const can = data.can_manage;
    const bulk = (ask: string, patch: Patch, done: string) => async () => {
        if (!window.confirm(ask)) return;
        await save(shown.map((p) => p.page_id), patch, done);
    };
    const n = shown.length;
    return (<>
        <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-48 flex-1 sm:max-w-xs">
                    <Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-muted-foreground" />
                    <input className={cn(inputCls, "pl-8")} placeholder="Tìm page" aria-label="Tìm page" value={q} onChange={(e) => setQ(e.target.value)} />
                </div>
                {markets.length > 1 && (
                    <SearchableSelect className="w-40" ariaLabel="Lọc theo nước" placeholder="Mọi nước" value={market} onChange={setMarket}
                        options={[{ value: "", label: "Mọi nước" }, ...markets.map((m) => ({ value: m, label: m }))]} />
                )}
                {can && <button type="button" className={cn(btnPrimary, "sm:ml-auto")} onClick={() => setAdding(true)}><Plus className="h-4 w-4" /> Thêm page</button>}
            </div>
            {!data.enabled && pages.length > 0 && <Notice tone="warn">Chatbot đang tắt toàn bộ. Page để Gửi thật cũng chưa chạy cho tới khi bạn bật ở <Link className="font-medium underline" href="/talpha/chatbot-overview">Tổng quan</Link>.</Notice>}
            <Toast>{flash.node}</Toast>
            {can && n > 1 && (
                <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="text-muted-foreground">Làm cho cả {n} page đang hiện:</span>
                    <ActionButton onClick={bulk(`Bật chào khách mới và nhắc khách ở ${n} page?\n\nChế độ của từng page giữ nguyên.`, { takeover: { opening: true, followup: true } }, `Đã bật chào và nhắc khách ở ${n} page`)}>Bật chào và nhắc khách</ActionButton>
                    <ActionButton onClick={bulk(`Chuyển ${n} page sang Nghe thử?\n\nPage đang Gửi thật sẽ ngừng gửi khách.`, { level: "shadow" }, `${n} page đang nghe thử`)}>Nghe thử hết</ActionButton>
                    <ActionButton onClick={bulk(`Tắt bot ở ${n} page?`, { level: "off" }, `Đã tắt bot ở ${n} page`)}>Tắt hết</ActionButton>
                </div>
            )}
            {pages.length > 0 && <p className="text-xs text-muted-foreground"><Pill tone="blue">Nghe thử</Pill> bot soạn câu trả lời và ghi nhật ký, khách không nhận gì. <Pill tone="green">Gửi thật</Pill> khách nhận tin của bot.</p>}
            {n ? <ul className="space-y-3">{shown.map((p) => <PageCard key={p.page_id} p={p} products={data.products} data={data} save={save} canEdit={can} />)}</ul>
                : <Empty>{pages.length ? "Không có page nào khớp." : <>Chưa có page nào.{can && <button type="button" className={btnCls} onClick={() => setAdding(true)}>Thêm page đầu tiên</button>}</>}</Empty>}
        </div>
        {/* Ngoài khối space-y: lề của nó đẩy lớp phủ lệch xuống 12px */}
        {adding && <AddPageDialog onClose={() => setAdding(false)} onAdded={() => { setAdding(false); flash.ok("Đã thêm page, đang tắt. Chọn sản phẩm chính rồi để Nghe thử trước"); void reload(); }} />}
    </>);
}
