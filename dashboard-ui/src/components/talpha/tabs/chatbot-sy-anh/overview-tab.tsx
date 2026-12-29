"use client";

// Chatbot Sỹ Anh → Tổng quan (22/12/2026; gộp quản lý page vào đây 28/12/2026 — Sỹ Anh: "page tích hợp vào tổng quan").
// Từ trên xuống: công tắc tổng → việc còn thiếu (thu một dòng) → một dòng tổng hôm nay → box từng page có số riêng (pages-section.tsx).
import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Bot, Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { ErrorBox, Loading, Notice, api, fmtNum, fmtTime, fmtUsd, useApi, useFlash } from "../ai-chatbot/shared";
import { Switch } from "../ai-chatbot/pages/page-list";
import { BOT_API, SETTINGS_API, type BotData, type Step } from "./types";
import { PagesSection } from "./pages-section";
import { Toast } from "./toast";

const linkCls = "inline-flex shrink-0 items-center gap-1 text-sm font-medium text-orange-600 hover:underline dark:text-orange-400";

function StepRow({ s, n }: { s: Step; n: number }) {
    const href = s.href || (s.tab ? `/talpha/${s.tab}` : null);
    return (
        <li className="flex items-start gap-3 py-2.5">
            <span className={cn("mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold",
                s.ok ? "bg-emerald-500 text-white" : "border border-border text-muted-foreground")} aria-hidden>
                {s.ok ? <Check className="h-3 w-3" /> : n}
            </span>
            <div className="min-w-0 flex-1">
                <p className={cn("text-sm", s.ok ? "text-muted-foreground" : "font-medium text-foreground")}>
                    {s.label}{s.optional && <span className="ml-1.5 text-xs font-normal text-muted-foreground">(không bắt buộc)</span>}
                    <span className="sr-only">{s.ok ? " đã xong" : " chưa xong"}</span>
                </p>
                <p className="text-xs text-muted-foreground">{s.detail}</p>
            </div>
            {/* "#..." = phần nằm ngay trong trang này (Các page) → thẻ a thường để trình duyệt tự cuộn tới. */}
            {!s.ok && href && (href.startsWith("#")
                ? <a href={href} className={linkCls}>Làm <ArrowRight className="h-3.5 w-3.5" /></a>
                : <Link href={href} className={linkCls}>Làm <ArrowRight className="h-3.5 w-3.5" /></Link>)}
        </li>
    );
}

/**
 * Các bước tới lúc chạy thật. Chỉ liệt kê bước CHƯA xong (giữ số thứ tự gốc), bước đã xong gom một dòng ở cuối — phần Các page
 * bên dưới không bị đẩy xa. Luôn thu lại một dòng, bấm để xem (29/12/2026 — Sỹ Anh: "lược bỏ các thứ không cần thiết").
 */
function Checklist({ steps }: { steps: Step[] }) {
    const required = steps.filter((s) => !s.optional);
    const done = required.filter((s) => s.ok).length;
    const missing = required.length - done;
    const [open, setOpen] = useState(false);
    const shown = open;
    const todo = steps.map((s, i) => ({ s, n: i + 1 })).filter((x) => !x.s.ok);
    const finished = steps.filter((s) => s.ok);
    const head = (<>
        <span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
            missing ? "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300" : "bg-emerald-500 text-white")} aria-hidden>
            {missing ? missing : <Check className="h-3.5 w-3.5" />}
        </span>
        <span className="min-w-0 flex-1 text-sm font-semibold">{missing ? `Còn ${missing} bước nữa là chạy thật` : "Đã đủ bước để chạy thật"}</span>
        <span className="text-xs tabular-nums text-muted-foreground">{done} trên {required.length} bước</span>
    </>);
    const headCls = "flex w-full items-center gap-3 p-3 text-left md:px-4";
    return (
        <section className="rounded-xl border border-border bg-card">
            <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={cn(headCls, "rounded-xl outline-none ring-orange-400 focus-visible:ring-2")}>
                {head}<ChevronDown className={cn("h-4 w-4 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden />
            </button>
            {shown && (
                <div className="border-t border-border/60 px-3 md:px-4">
                    {todo.length > 0 && <ol className="divide-y divide-border/60">{todo.map(({ s, n }) => <StepRow key={s.key} s={s} n={n} />)}</ol>}
                    {finished.length > 0 && (
                        <p className={cn("flex items-start gap-2 py-2.5 text-xs text-muted-foreground", todo.length > 0 && "border-t border-border/60")}>
                            <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" aria-hidden />
                            <span>Đã xong: {finished.map((s) => s.label).join(" · ")}</span>
                        </p>
                    )}
                </div>
            )}
        </section>
    );
}

export default function ChatbotOverviewTab() {
    const { data, error, reload } = useApi<BotData>(BOT_API);
    const flash = useFlash();
    if (error) return <ErrorBox>{error}</ErrorBox>;
    if (!data) return <Loading />;
    const { today: t, pages } = data;
    const count = (l: string) => pages.filter((p) => p.level === l).length;
    const live = count("live"), shadow = count("shadow"), off = count("off");
    const toggle = async (on: boolean) => {
        const text = on
            ? `Bật chatbot?\n\n${live ? `${live} page đang để Gửi thật sẽ trả lời khách ngay.` : "Chưa page nào để Gửi thật, bot chỉ soạn thử, khách không nhận gì."}`
            : "Tắt chatbot ở MỌI page? Khách nhắn tới sẽ chỉ còn sale trả lời.";
        if (!window.confirm(text)) return;
        try { await api(SETTINGS_API, { method: "PUT", json: { settings: { enabled: on } } }); flash.ok(on ? "Đã bật chatbot" : "Đã tắt chatbot"); await reload(); }
        catch (e) { flash.err(e); }
    };
    const limit = data.daily_cost_limit;
    const nearLimit = !!limit && t.cost_usd >= limit * 0.8;
    const handled = t.openings + t.replies + t.followups;
    const waitingSale = pages.reduce((n, p) => n + p.today.waiting_sale, 0);
    const state = !data.enabled ? "off" : live ? "live" : "shadow";
    return (
        // flex + gap (không dùng space-y): lớp phủ "Thêm page" của phần Các page không bị lề đẩy lệch.
        <div className="flex flex-col gap-5">
            <Toast>{flash.node}</Toast>

            {/* Gửi thật = dải nền xanh, biểu tượng đặc; nghe thử = thẻ trắng viền xanh, biểu tượng nhạt; tắt = xám. */}
            <section className={cn("flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border p-4",
                state === "live" ? "border-emerald-300/70 bg-emerald-50/70 dark:border-emerald-500/30 dark:bg-emerald-500/10"
                    : state === "shadow" ? "border-sky-300 bg-card dark:border-sky-500/40" : "border-border bg-card")}>
                <span aria-hidden className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-full",
                    state === "live" ? "bg-emerald-500 text-white" : state === "shadow" ? "bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-200" : "bg-slate-200 text-slate-500 dark:bg-slate-700 dark:text-slate-300")}>
                    <Bot className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1 basis-56">
                    <h2 className="text-base font-semibold">{state === "live" ? "Chatbot đang trả lời khách" : state === "shadow" ? "Chatbot đang nghe thử" : "Chatbot đang tắt"}</h2>
                    <p className="text-sm text-muted-foreground">{live} page gửi thật · {shadow} page nghe thử · {off} page tắt</p>
                </div>
                {data.can_manage && (
                    <label className="flex items-center gap-2 text-sm font-medium">
                        {data.enabled ? "Đang bật" : "Đang tắt"}
                        <Switch on={data.enabled} label={data.enabled ? "Tắt chatbot ở mọi page" : "Bật chatbot"} onChange={toggle} />
                    </label>
                )}
            </section>

            {data.enabled && !data.worker.started && <Notice tone="warn">Máy chủ chưa chạy bộ xử lý tin nên bot chưa trả lời. Khởi động lại dashboard, vẫn vậy thì xem log máy chủ.</Notice>}
            {data.worker.last_error && <Notice tone="warn">Lỗi gần nhất lúc {fmtTime(data.worker.last_tick_at)}: {data.worker.last_error}</Notice>}

            <Checklist steps={data.steps} />

            {/* Số từng page nằm trong box của page đó (pages-section.tsx); ở đây chỉ còn một dòng tổng. */}
            <p className={cn("text-xs", nearLimit ? "font-medium text-amber-700 dark:text-amber-400" : "text-muted-foreground")}>
                Hôm nay cả {pages.length} page: {fmtNum(handled)} tin đã xử lý · {fmtNum(waitingSale)} hội thoại chờ sale · {fmtNum(t.orders)} đơn đã lên ·
                tiền AI {fmtUsd(t.cost_usd)}{limit ? ` trên mức chặn ${fmtUsd(limit)}` : ""}.
                {t.errors > 0 && <> {fmtNum(t.errors)} lượt lỗi, xem ở <Link className="underline" href="/talpha/ai-logs">Nhật ký AI</Link>.</>}
            </p>

            <PagesSection data={data} reload={reload} flash={flash} />
        </div>
    );
}
