"use client";

// Chatbot Sỹ Anh → Tổng quan (22/12/2026): công tắc tổng, các bước còn thiếu trước khi chạy thật, số hôm nay.
import Link from "next/link";
import { ArrowRight, Check, Circle } from "lucide-react";
import { cn } from "@/lib/utils";
import { Card, ErrorBox, Loading, Notice, Pill, Stat, api, fmtNum, fmtTime, fmtUsd, useApi, useFlash } from "../ai-chatbot/shared";
import { Switch } from "../ai-chatbot/pages/page-list";
import { BOT_API, SETTINGS_API, since, type BotData, type Step } from "./types";
import { Toast } from "./toast";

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
            {!s.ok && href && <Link href={href} className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-orange-600 hover:underline dark:text-orange-400">Làm <ArrowRight className="h-3.5 w-3.5" /></Link>}
        </li>
    );
}

export default function ChatbotOverviewTab() {
    const { data, error, reload } = useApi<BotData>(BOT_API);
    const flash = useFlash();
    if (error) return <ErrorBox>{error}</ErrorBox>;
    if (!data) return <Loading />;
    const { today: t, queue: q, pages } = data;
    const count = (l: string) => pages.filter((p) => p.level === l).length;
    const live = count("live"), shadow = count("shadow");
    const toggle = async (on: boolean) => {
        const text = on
            ? `Bật chatbot?\n\n${live ? `${live} page đang để Gửi thật sẽ trả lời khách ngay.` : "Chưa page nào để Gửi thật, bot chỉ soạn thử, khách không nhận gì."}`
            : "Tắt chatbot ở MỌI page? Khách nhắn tới sẽ chỉ còn sale trả lời.";
        if (!window.confirm(text)) return;
        try { await api(SETTINGS_API, { method: "PUT", json: { settings: { enabled: on } } }); flash.ok(on ? "Đã bật chatbot" : "Đã tắt chatbot"); reload(); }
        catch (e) { flash.err(e); }
    };
    const missing = data.steps.filter((s) => !s.ok && !s.optional).length;
    const limit = data.daily_cost_limit;
    const nearLimit = !!limit && t.cost_usd >= limit * 0.8;
    const shadowOnly = t.openings + t.replies + t.followups - t.sent;
    return (
        <div className="space-y-4">
            <Toast>{flash.node}</Toast>
            <section className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-border bg-card p-4">
                <span className={cn("h-3 w-3 shrink-0 rounded-full", data.enabled ? "bg-emerald-500" : "bg-slate-300 dark:bg-slate-600")} aria-hidden />
                <div className="min-w-0 flex-1">
                    <h2 className="text-base font-semibold">{data.enabled ? (live ? "Chatbot đang trả lời khách" : "Chatbot đang nghe thử") : "Chatbot đang tắt"}</h2>
                    <p className="text-sm text-muted-foreground">{live} page gửi thật, {shadow} page nghe thử, {count("off")} page tắt</p>
                </div>
                {data.can_manage && <label className="flex items-center gap-2 text-sm">Bật tất cả <Switch on={data.enabled} label={data.enabled ? "Tắt chatbot" : "Bật chatbot"} onChange={toggle} /></label>}
            </section>

            {data.enabled && !data.worker.started && <Notice tone="warn">Máy chủ chưa chạy bộ xử lý tin nên bot chưa trả lời. Khởi động lại dashboard, vẫn vậy thì xem log máy chủ.</Notice>}
            {data.worker.last_error && <Notice tone="warn">Lỗi gần nhất lúc {fmtTime(data.worker.last_tick_at)}: {data.worker.last_error}</Notice>}

            <Card title={missing ? `Còn ${missing} bước nữa là chạy thật` : "Đã đủ bước để chạy thật"}>
                <ol className="divide-y divide-border/60">{data.steps.map((s, i) => <StepRow key={s.key} s={s} n={i + 1} />)}</ol>
            </Card>

            <div>
                <h3 className="mb-2 text-sm font-semibold">Hôm nay</h3>
                <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
                    <Stat label="Khách mới đã chào" value={fmtNum(t.openings)} />
                    <Stat label="Câu đã trả lời" value={fmtNum(t.replies)} />
                    <Stat label="Tin nhắc đã soạn" value={fmtNum(t.followups)} />
                    <Stat label="Bình luận đã trả lời" value={fmtNum(t.comments)} />
                    <Stat label="Đơn AI đã lên" value={fmtNum(t.orders)} tone={t.orders ? "green" : undefined} />
                    <Link href="/talpha/chatbot-queue" className="rounded-xl outline-none ring-orange-400 focus-visible:ring-2">
                        <Stat label="Đang chờ sale" value={fmtNum(q.open + q.claimed)} tone={q.open ? "amber" : undefined}
                            hint={q.open ? `Lâu nhất ${since(q.oldest_open_at)}` : "Không ai phải chờ"} />
                    </Link>
                </div>
                <p className={cn("mt-2 text-xs", nearLimit ? "font-medium text-amber-700 dark:text-amber-400" : "text-muted-foreground")}>
                    Tiền AI hôm nay {fmtUsd(t.cost_usd)}{limit ? `, mức chặn ${fmtUsd(limit)} một ngày. Chạm mức này thì bot chuyển hết cho sale` : ""}.
                    {shadowOnly > 0 && ` ${fmtNum(shadowOnly)} tin trong số trên chỉ là nghe thử, khách không nhận.`}
                    {t.errors > 0 && ` ${fmtNum(t.errors)} lượt lỗi, xem ở Nhật ký.`}
                </p>
            </div>

            {pages.length > 0 && (
                <Card title="Các page" actions={<Link href="/talpha/chatbot-pages" className="text-sm font-medium text-orange-600 hover:underline dark:text-orange-400">Sửa</Link>}>
                    <ul className="divide-y divide-border/60">
                        {[...pages].sort((a, b) => ["live", "shadow", "off"].indexOf(a.level) - ["live", "shadow", "off"].indexOf(b.level) || a.name.localeCompare(b.name)).map((p) => (
                            <li key={p.page_id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                                <Circle className={cn("h-2.5 w-2.5 shrink-0", p.enabled && data.enabled ? "fill-emerald-500 text-emerald-500" : p.level === "off" ? "fill-slate-300 text-slate-300 dark:fill-slate-600 dark:text-slate-600" : "fill-amber-500 text-amber-500")} aria-hidden />
                                <span className="min-w-0 flex-1 truncate">{p.name} <span className="text-xs text-muted-foreground">{p.market || "chưa gán nước"}</span></span>
                                {p.old_bot_turns > 0 && <Pill tone="amber">Còn tin tự động cũ</Pill>}
                                {p.level !== "off" && !p.enabled && <Pill tone="red">{p.status_label}</Pill>}
                                <Pill tone={p.level === "live" ? "green" : p.level === "shadow" ? "blue" : "slate"}>{p.level === "live" ? "Gửi thật" : p.level === "shadow" ? "Nghe thử" : "Tắt"}</Pill>
                            </li>
                        ))}
                    </ul>
                </Card>
            )}
        </div>
    );
}
