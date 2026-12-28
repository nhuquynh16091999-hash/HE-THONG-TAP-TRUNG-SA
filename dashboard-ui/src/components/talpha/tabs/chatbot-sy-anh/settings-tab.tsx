"use client";

// Chatbot Sỹ Anh → Cài đặt chung (28/12/2026 — Sỹ Anh: "các mục còn lại vào mục mới là cài đặt chung"): ba phần trong MỘT tab,
// chọn bằng ba ô ở đầu trang — Luật chat chung (chỉ giám đốc: route không trả luật cho người khác nên ô này ẩn), Chạy thử, Dạy AI.
// Phần đang mở nằm ở tham số ?muc= trên địa chỉ trang; link cũ /talpha/chatbot-rules | chatbot-test | chatbot-learning mở đúng phần.
// Phần đã mở một lần thì giữ nguyên khi sang phần khác (chỉ ẩn đi) — luật đang gõ dở và đoạn chat thử không mất.
import { useState } from "react";
import { usePathname } from "next/navigation";
import { GraduationCap, MessagesSquare, ScrollText, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { useUrlParam } from "../../url-state";
import AiLearningTab from "../ai-chatbot/ai-learning-tab";
import { ErrorBox, Loading, fmtNum, useApi } from "../ai-chatbot/shared";
import { BOT_API, type BotData, type SettingsSection } from "./types";
import { RulesSection } from "./rules-section";
import { TestSection } from "./test-section";

const LEGACY_SLUG: Record<string, SettingsSection> = { "chatbot-rules": "luat", "chatbot-test": "chay-thu", "chatbot-learning": "day-ai" };
const LEARNING_COUNT_API = "/api/talpha/ai-chatbot/learning?page=1&size=1&status=pending";

type Item = { id: SettingsSection; label: string; hint: string; icon: LucideIcon };

export default function ChatbotSettingsTab() {
    const { data, error, reload } = useApi<BotData>(BOT_API);
    // Chỉ để ghi số câu chờ dạy lên ô "Dạy AI" — lỗi thì ô vẫn hiện, không có số.
    const learning = useApi<{ counts?: Record<string, number> }>(LEARNING_COUNT_API);
    const [param, setParam] = useUrlParam("muc");
    const slug = usePathname().split("/")[2] || "";
    const [opened, setOpened] = useState<SettingsSection[]>([]);
    if (error) return <ErrorBox>{error}</ErrorBox>;
    if (!data) return <Loading />;

    const rules = data.house_rules;
    const pending = learning.data?.counts?.pending;
    const items: Item[] = [
        ...(rules !== null ? [{ id: "luat" as const, label: "Luật chat chung", icon: ScrollText,
            hint: rules.trim() ? `${fmtNum(rules.trim().length)} ký tự, bot theo ở mọi page có bật` : "Chưa có luật nào" }] : []),
        { id: "chay-thu", label: "Chạy thử", icon: MessagesSquare, hint: "Chat như khách để nghe bot trả lời" },
        { id: "day-ai", label: "Dạy AI", icon: GraduationCap,
            hint: pending === undefined ? "Câu bot chưa trả lời được" : pending ? `${fmtNum(pending)} câu bot chưa trả lời được` : "Không còn câu nào chờ dạy" },
    ];
    const active = (items.find((x) => x.id === (param || LEGACY_SLUG[slug])) ?? items[0]).id;
    const go = (id: SettingsSection) => {
        if (id === active) return;
        setOpened((o) => [...new Set([...o, active, id])]);
        setParam(id);
        if (id === "day-ai") void learning.reload();
    };
    const mounted = (id: SettingsSection) => id === active || opened.includes(id);
    const panel = (id: SettingsSection) => ({ id: `muc-${id}`, role: "tabpanel", "aria-labelledby": `nut-${id}`, className: cn(id !== active && "hidden") });

    return (
        <div className="space-y-4">
            <div role="tablist" aria-label="Các phần của Cài đặt chung" className="grid gap-2" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
                {items.map(({ id, label, hint, icon: Icon }) => {
                    const on = id === active;
                    return (
                        <button key={id} id={`nut-${id}`} type="button" role="tab" aria-selected={on} aria-controls={`muc-${id}`} onClick={() => go(id)}
                            className={cn("flex flex-col items-center gap-1.5 rounded-xl border p-2.5 text-center outline-none ring-orange-400 transition-colors focus-visible:ring-2 sm:flex-row sm:gap-3 sm:p-3 sm:text-left",
                                on ? "border-orange-300 bg-orange-50/70 shadow-sm dark:border-orange-500/30 dark:bg-orange-500/10" : "border-border bg-card hover:bg-muted/50")}>
                            <span aria-hidden className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
                                on ? "bg-orange-500 text-white" : "bg-muted text-muted-foreground")}>
                                <Icon className="h-[18px] w-[18px]" />
                            </span>
                            <span className="min-w-0">
                                <span className={cn("block text-[13px] font-semibold leading-tight sm:text-sm", on ? "text-orange-700 dark:text-orange-300" : "text-foreground")}>
                                    {label}
                                    {id === "day-ai" && !!pending && <span className="ml-1.5 inline-flex rounded-full bg-amber-100 px-1.5 py-0.5 align-middle text-[11px] font-semibold leading-none text-amber-800 dark:bg-amber-500/15 dark:text-amber-300 sm:hidden">{fmtNum(pending)}</span>}
                                </span>
                                <span className="hidden truncate text-xs text-muted-foreground sm:block">{hint}</span>
                            </span>
                        </button>
                    );
                })}
            </div>

            {rules !== null && mounted("luat") && <div {...panel("luat")}><RulesSection data={data} reload={reload} onTest={() => go("chay-thu")} /></div>}
            {mounted("chay-thu") && <div {...panel("chay-thu")}><TestSection data={data} /></div>}
            {mounted("day-ai") && <div {...panel("day-ai")}><AiLearningTab /></div>}
        </div>
    );
}
