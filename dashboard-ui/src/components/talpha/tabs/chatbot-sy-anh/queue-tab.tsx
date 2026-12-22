"use client";

// Chatbot Sỹ Anh → Hàng chờ sale (22/12/2026): khách bot chuyển người. Tự làm mới 20 giây.
//   Tôi xử lý = bot im hẳn ở hội thoại đó · Xong = trả hội thoại cho bot. Sale nhắn thẳng trong Pancake thì việc tự đóng.
import { useEffect, useState } from "react";
import { Copy, ExternalLink } from "lucide-react";
import { cn } from "@/lib/utils";
import { ActionButton, Empty, ErrorBox, Loading, Pill, api, btnCls, fmtTime, reasonLabel, useApi, useFlash } from "../ai-chatbot/shared";
import { QUEUE_API, since, type QueueItem } from "./types";
import { Toast } from "./toast";

type Data = { items: QueueItem[]; counts: { open: number; claimed: number; oldest_open_at: string | null }; me: string };

function Item({ it, me, now, act, flash }: { it: QueueItem; me: string; now: number; act: (action: string, id: number, done: string) => Promise<void>; flash: ReturnType<typeof useFlash> }) {
    const waited = Math.round((now - new Date(it.created_at).getTime()) / 60_000);
    const mine = it.status === "claimed" && it.claimed_by === me;
    // Câu bị khâu soát loại (số bịa, lộ chữ nội bộ…): cho sale xem để biết khách hỏi gì, không cho chép gửi.
    const rejected = it.reason.startsWith("answer_rejected");
    const copy = async (text: string) => {
        try { await navigator.clipboard.writeText(text); flash.ok("Đã chép"); } catch { flash.err(new Error("Trình duyệt không cho chép, bôi đen rồi chép tay")); }
    };
    return (
        <li className="rounded-xl border border-border bg-card p-4">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <h3 className="text-sm font-semibold">{it.customer_name || "Khách chưa có tên"}</h3>
                <span className="text-xs text-muted-foreground">{it.page_name}{it.market ? ` · ${it.market}` : ""}</span>
                {it.hits > 1 && <Pill>Nhắn {it.hits} lần</Pill>}
                {it.mode === "shadow" && <Pill tone="blue">Nghe thử</Pill>}
                <span className={cn("ml-auto text-xs tabular-nums", it.status === "open" && waited >= 15 ? "font-semibold text-rose-600 dark:text-rose-400" : "text-muted-foreground")}>
                    {it.status === "done" ? `Xong ${fmtTime(it.closed_at)}${it.closed_by ? `, ${it.closed_by}` : ""}` : it.status === "claimed" ? `${mine ? "Bạn" : it.claimed_by} đang xử lý` : `Chờ ${since(it.created_at, now)}`}
                </span>
            </div>
            <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">{reasonLabel(it.reason)}</p>
            <p className="mt-2 whitespace-pre-wrap break-words text-sm">{it.customer_text || "(khách gửi ảnh hoặc tệp)"}</p>
            {it.note && <div className="mt-2 rounded-lg bg-muted/50 p-2.5 text-sm"><p className="mb-0.5 text-xs font-medium text-muted-foreground">Thông tin khách đã đưa</p><p className="whitespace-pre-wrap break-words">{it.note}</p></div>}
            {it.draft && (
                <div className="mt-2 rounded-lg bg-muted/50 p-2.5 text-sm">
                    <div className="mb-0.5 flex items-center gap-2">
                        <p className={cn("text-xs font-medium", rejected ? "text-rose-600 dark:text-rose-400" : "text-muted-foreground")}>{rejected ? "Câu bot soạn có chỗ sai, đừng gửi nguyên văn" : "Bot soạn dở, chưa gửi"}</p>
                        {!rejected && <button type="button" onClick={() => copy(it.draft!)} className="ml-auto inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"><Copy className="h-3 w-3" /> Chép</button>}
                    </div>
                    <p className="whitespace-pre-wrap break-words">{it.draft}</p>
                </div>
            )}
            {(it.status !== "done" || it.pancake_url) && (
                <div className="mt-3 flex flex-wrap gap-2">
                    {it.status === "open" && <ActionButton primary onClick={() => act("claim", it.id, "Bạn đã nhận khách này. Bot im cho tới khi bạn bấm Xong")}>Tôi xử lý</ActionButton>}
                    {it.status !== "done" && <ActionButton primary={mine} onClick={() => act("close", it.id, "Đã xong. Khách nhắn tiếp thì bot trả lời")}>Xong</ActionButton>}
                    {it.status === "claimed" && <ActionButton onClick={() => act("release", it.id, "Đã trả lại hàng chờ")}>Trả lại hàng chờ</ActionButton>}
                    {it.pancake_url && <a className={btnCls} href={it.pancake_url} target="_blank" rel="noreferrer"><ExternalLink className="h-3.5 w-3.5" /> Mở Pancake</a>}
                </div>
            )}
        </li>
    );
}

export default function ChatbotQueueTab() {
    const [status, setStatus] = useState<"active" | "done">("active");
    const { data, error, reload, setData } = useApi<Data>(`${QUEUE_API}?status=${status}`);
    const flash = useFlash();
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const t = setInterval(() => { if (!document.hidden) { setNow(Date.now()); void reload(); } }, 20_000);
        return () => clearInterval(t);
    }, [reload]);
    const act = async (action: string, id: number, done: string) => {
        try { await api(QUEUE_API, { json: { action, id } }); flash.ok(done); } catch (e) { flash.err(e); }
        await reload();
    };
    const pick = (s: "active" | "done") => { if (s !== status) { setData(null); setStatus(s); } };
    return (
        <div className="mx-auto max-w-3xl space-y-3">
            <div className="flex flex-wrap items-center gap-2">
                {([["active", `Đang chờ${data ? ` (${data.counts.open + data.counts.claimed})` : ""}`], ["done", "Đã xong"]] as const).map(([k, l]) => (
                    <button key={k} type="button" aria-pressed={status === k} onClick={() => pick(k)}
                        className={cn("rounded-full px-3 py-1.5 text-sm", status === k ? "bg-orange-500 font-medium text-white" : "border border-border text-muted-foreground hover:text-foreground")}>{l}</button>
                ))}
                <p className="text-xs text-muted-foreground sm:ml-auto">Nhắn khách thẳng trong Pancake thì việc ở đây tự đóng.</p>
            </div>
            <Toast>{flash.node}</Toast>
            {error && <ErrorBox>{error}</ErrorBox>}
            {!data ? !error && <Loading /> : data.items.length
                ? <ul className="space-y-3">{data.items.map((it) => <Item key={it.id} it={it} me={data.me} now={now} act={act} flash={flash} />)}</ul>
                : <Empty>{status === "active" ? "Không có khách nào chờ sale." : "Chưa có việc nào xong."}</Empty>}
        </div>
    );
}
