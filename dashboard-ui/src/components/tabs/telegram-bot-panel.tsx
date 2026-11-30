"use client";

// Bot Telegram báo cáo ads + vận đơn (30/11/2026 — thay bot Zalo nick phụ) — phần dưới của tab "Telegram (bot)" ở Khoá
// kết nối: trạng thái bot, chọn nhóm nhận tin từng nước, gửi tin thử. Bot Token nhập ở ô khoá ngay phía trên (bảng
// api_credentials). Trang chỉ GHI YÊU CẦU (/api/talpha/zalo — đường dẫn giữ tên cũ); bot trên máy chủ
// (ops/zalo-alerts/bot_control.js) làm rồi ghi lại trạng thái — vài giây sau trang thấy.
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Loader2, MessageCircle, PlugZap, RefreshCw, Send, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import SearchableSelect from "@/components/ui/searchable-select";

type BotGroup = { id: string; name: string; members?: number | null };
type BotRequest = {
    id: number; action: string; payload: Record<string, string>; requested_by: string | null;
    requested_at: string; status: "pending" | "running" | "ok" | "failed"; result: string | null;
};
type Overview = {
    online: boolean;
    status: {
        logged_in: boolean; account_name: string | null; markets: string[]; groups: BotGroup[];
        market_groups: Record<string, { id: string; name: string }>;
        pairing: { stage: "qr" | "scanned" | "done" | "failed"; message?: string | null } | null;
        last_error: string | null; heartbeat_at: string | null;
    } | null;
    requests: BotRequest[];
};
type MarketInfo = { code: string; display: string; flag?: string };

const ACTION_LABEL: Record<string, string> = {
    pair: "Kết nối lại bot", refresh_groups: "Tải danh sách nhóm", set_group: "Chọn nhóm", send_test: "Gửi tin thử", unpair: "Bỏ ghép (bản Zalo)",
};
const timeVN = (iso: string | null | undefined) =>
    iso ? new Date(iso).toLocaleTimeString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "—";
/** Tên Telegram của bot bắt đầu bằng "@"; tên không có "@" là nick Zalo của bản cũ còn lại trong trạng thái. */
const isTelegramBot = (name: string | null | undefined) => !!name && name.startsWith("@");

/** tokenVersion: đổi khi Bot Token ở ô khoá phía trên vừa lưu / bỏ — bot tự kết nối lại trong vài giây, bảng hỏi nhanh hơn. */
export default function TelegramBotPanel({ hasToken, tokenVersion = "" }: { hasToken: boolean; tokenVersion?: string }) {
    const [data, setData] = useState<Overview | null>(null);
    const [markets, setMarkets] = useState<MarketInfo[]>([]);
    const [error, setError] = useState("");          // lỗi của việc vừa bấm — giữ tới lần bấm kế tiếp
    const [loadError, setLoadError] = useState("");  // lỗi tải trạng thái — tự hết khi lượt tải sau thành công
    const [sending, setSending] = useState<string | null>(null);
    const fastUntil = useRef(0);

    const load = useCallback(async () => {
        try {
            const r = await fetch("/api/talpha/zalo", { cache: "no-store" });
            const j = await r.json();
            if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
            setData(j);
            setLoadError("");
        } catch (e) {
            setLoadError(e instanceof Error ? e.message : String(e));
        }
    }, []);

    useEffect(() => {
        load();
        fetch("/api/talpha/markets", { cache: "no-store" }).then((r) => r.json())
            .then((j) => setMarkets(j.markets || [])).catch(() => {});
    }, [load]);
    // Token vừa đổi: bot nhận ra ở lượt nhặt kế tiếp (≤ 3 giây) rồi kết nối lại — hỏi dồn 20 giây để thấy ngay.
    useEffect(() => { fastUntil.current = Date.now() + 20_000; }, [tokenVersion]);

    // Còn yêu cầu đang chờ / token vừa đổi → hỏi mỗi 2 giây; không thì 10 giây.
    const busy = !!data && data.requests.some((x) => x.status === "pending" || x.status === "running");
    useEffect(() => {
        let timer: ReturnType<typeof setTimeout>;
        const wait = () => (busy || Date.now() < fastUntil.current ? 2000 : 10_000);
        const tick = () => { load(); timer = setTimeout(tick, wait()); };
        timer = setTimeout(tick, wait());
        return () => clearTimeout(timer);
    }, [busy, load]);

    const request = async (action: string, payload: Record<string, string> = {}) => {
        const key = `${action}:${payload.market || ""}`;
        setSending(key);
        setError("");
        try {
            const r = await fetch("/api/talpha/zalo", {
                method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, payload }),
            });
            const j = await r.json();
            if (j.requests) setData(j);
            if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
        } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
        } finally {
            setSending(null);
        }
    };

    if (!data) {
        return loadError
            ? <p className="text-sm text-red-500">Chưa tải được trạng thái bot: {loadError}</p>
            : <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />;
    }
    const s = data.status;
    const connected = !!s?.logged_in && isTelegramBot(s.account_name);
    const codes = s?.markets?.length ? s.markets : markets.map((m) => m.code);
    const marketName = (code: string) => {
        const m = markets.find((x) => x.code === code);
        return m ? `${m.flag ? m.flag + " " : ""}${m.display}` : code;
    };
    const isSending = (action: string, market = "") => sending === `${action}:${market}`;
    const groups = connected ? s?.groups || [] : [];
    const chosenCount = connected ? codes.filter((c) => s?.market_groups?.[c]).length : 0;

    return (
        <div className="space-y-4">
            {/* Ba bước dựng — chỉ hiện khi chưa xong */}
            {(!hasToken || !connected || chosenCount === 0) && (
                <ol className="space-y-1.5 rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-4 text-sm text-foreground/80">
                    <li className={cn(hasToken && "text-emerald-600 dark:text-emerald-400")}>
                        <b>1.</b> Bot báo cáo dùng chung <b>bot Telegram báo Sale</b> của AI Chatbot — Bot Token ở ô khoá phía trên (cũng là ô ở tab AI Chatbot).
                        {hasToken ? " Đã có token ✓" : <> Chưa có bot thì trên Telegram nhắn <code className="rounded bg-muted px-1">@BotFather</code> → <code className="rounded bg-muted px-1">/newbot</code> → chép Bot Token dán vào ô đó.</>}
                    </li>
                    <li className={cn(groups.length > 0 && "text-emerald-600 dark:text-emerald-400")}>
                        <b>2.</b> Thêm bot đó vào nhóm Telegram của từng nước (bot đã ở sẵn trong nhóm thì gõ <code className="rounded bg-muted px-1">/start</code> trong nhóm) —
                        khoảng 30 giây sau nhóm tự hiện ở dưới. Nhóm Sale của AI Chatbot có sẵn trong danh sách. {groups.length > 0 && "✓"}
                    </li>
                    <li><b>3.</b> Chọn nhóm cho từng nước ở dưới → bấm “Gửi thử”. Từ mốc giờ kế tiếp nhóm đó nhận thẻ ngày (ads + vận đơn).</li>
                </ol>
            )}

            {/* Trạng thái */}
            <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-white/[0.08] bg-white/[0.02] p-4">
                <div className="space-y-1">
                    <p className="flex items-center gap-2 font-semibold text-foreground">
                        <span className={cn("h-2 w-2 rounded-full", data.online ? "bg-emerald-500" : "bg-rose-500")} />
                        {data.online ? "Bot báo cáo đang chạy" : "Bot báo cáo chưa chạy trên máy chủ"}
                        <span className="text-xs font-normal text-slate-500">· nhịp tim {timeVN(s?.heartbeat_at)}</span>
                    </p>
                    {!data.online && (
                        <p className="text-xs text-slate-400">
                            Bật bot trên máy chủ: pm2 <code className="rounded bg-muted px-1">pm2 restart talpha-zalo-alerts</code>
                            {" "}(Docker: <code className="rounded bg-muted px-1">docker compose --profile zalo up -d zalo</code>) — tên tiến trình giữ như cũ.
                        </p>
                    )}
                    <p className="text-sm text-foreground/80">
                        {connected ? <>Đã kết nối bot Telegram <b className="text-foreground">{s?.account_name}</b></>
                            : hasToken ? "Có Bot Token nhưng bot chưa kết nối được Telegram" : "Chưa nhập Bot Token"}
                    </p>
                    {s?.last_error && <p className="text-xs text-amber-600 dark:text-amber-500">Lỗi gần nhất: {s.last_error}</p>}
                </div>
                <button type="button" onClick={() => request("pair")} disabled={!data.online || !hasToken || !!sending || busy}
                    title="Đọc lại Bot Token đang lưu, kết nối lại và soát các nhóm bot đang ở"
                    className="flex items-center gap-1.5 rounded-lg bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-600 disabled:opacity-50">
                    {isSending("pair") ? <Loader2 className="h-3 w-3 animate-spin" /> : <PlugZap className="h-3 w-3" />} Kết nối lại
                </button>
            </div>

            {(error || loadError) && (
                <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-500 dark:text-red-400">
                    <AlertCircle className="h-4 w-4 shrink-0" /> {error || `Chưa tải được trạng thái bot: ${loadError}`}
                </div>
            )}

            {/* Nhóm nhận tin từng nước */}
            {connected && (
                <div className="space-y-3 rounded-xl border border-white/[0.08] bg-white/[0.02] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                            <p className="flex items-center gap-2 font-semibold text-foreground">
                                <MessageCircle className="h-4 w-4 text-indigo-400" /> Nhóm nhận tin từng nước
                            </p>
                            <p className="mt-0.5 max-w-2xl text-xs text-slate-500">
                                Bot phải ở sẵn trong nhóm. Nhóm chọn ở đây mỗi ngày nhận MỘT thẻ gộp ads + vận đơn lúc 8:30; tới 13:00, 18:00, 22:00
                                bot sửa thẻ đó tại chỗ (không bắn tin mới), và nghe nút bấm / lệnh gõ — muốn thử thì chọn một nhóm thử trước.
                                “Gửi thử” chỉ gửi một tin thử.
                                Không thấy nhóm trong danh sách: gõ <code className="rounded bg-muted px-1">/start</code> trong nhóm đó, chờ ~30 giây (hoặc bấm tải lại).
                            </p>
                        </div>
                        <button type="button" onClick={() => request("refresh_groups")} disabled={!data.online || !!sending}
                            className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-slate-400 hover:bg-white/[0.06] hover:text-foreground disabled:opacity-50">
                            {isSending("refresh_groups") ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
                            Tải lại danh sách nhóm ({groups.length})
                        </button>
                    </div>
                    <div className="space-y-2">
                        {codes.map((code) => {
                            const current = s?.market_groups?.[code];
                            const options = [
                                { value: "", label: "— chưa có nhóm (không gửi gì) —" },
                                ...(current && !groups.some((g) => g.id === current.id) ? [{ value: current.id, label: current.name, hint: "bot không còn ở nhóm này" }] : []),
                                ...groups.map((g) => ({ value: g.id, label: g.name, hint: g.members ? `${g.members} người` : undefined })),
                            ];
                            return (
                                <div key={code} className="flex flex-wrap items-center gap-2">
                                    <span className="w-32 shrink-0 text-sm text-foreground/80">{marketName(code)}</span>
                                    <SearchableSelect ariaLabel={`Nhóm Telegram nhận tin ${marketName(code)}`} placeholder="— chưa có nhóm (không gửi gì) —"
                                        searchPlaceholder="Gõ tên nhóm…" className="min-w-0 flex-1" disabled={!data.online || !!sending}
                                        value={current?.id || ""} options={options}
                                        onChange={(v) => { if (v !== (current?.id || "")) request("set_group", { market: code, group_id: v }); }} />
                                    <button type="button" onClick={() => request("send_test", { market: code })}
                                        disabled={!data.online || !current || !!sending}
                                        className="flex items-center gap-1.5 rounded-lg bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-foreground hover:bg-white/[0.1] disabled:opacity-40">
                                        {isSending("send_test", code) ? <Loader2 className="h-3 w-3 animate-spin" /> : <Send className="h-3 w-3" />} Gửi thử
                                    </button>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* Yêu cầu gần đây */}
            {data.requests.length > 0 && (
                <div className="space-y-1">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Việc gần đây</p>
                    {data.requests.map((x) => (
                        <div key={x.id} className="flex items-start gap-2 text-xs text-slate-400">
                            {x.status === "ok" ? <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                                : x.status === "failed" ? <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-500" />
                                : <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-indigo-400" />}
                            <span>
                                <span className="text-foreground/80">{ACTION_LABEL[x.action] || x.action}{x.payload?.market ? ` ${x.payload.market}` : ""}</span>
                                {" · "}{timeVN(x.requested_at)}{x.requested_by ? ` · ${x.requested_by}` : ""}
                                {x.status === "pending" ? " · chờ bot nhặt" : x.status === "running" ? " · bot đang làm" : ""}
                                {x.result ? <span className={x.status === "failed" ? "text-rose-400" : ""}> — {x.result}</span> : null}
                            </span>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
