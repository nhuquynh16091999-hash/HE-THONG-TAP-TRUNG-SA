"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { KeyRound, X } from "lucide-react";

/*
 * Băng cảnh báo bot báo cáo trên đầu dashboard (12/11/2026 bản Zalo: 03/11 Zalo đá phiên của nick bot, bot câm 9 ngày
 * không ai biết; 30/11/2026 bot chuyển sang Telegram — bot hỏng thì chính nó không nhắn vào nhóm được để báo).
 * Chỉ giám đốc thấy (shell chỉ gắn khi me.full; /api/talpha/zalo cũng chỉ giám đốc).
 *
 * Đọc GET /api/talpha/zalo — bảng zalo_bot_status do bot ghi mỗi 30 giây (ops/zalo-alerts/bot_control.js):
 *   - chưa có dòng nào (máy chưa từng chạy bot) → không hiện gì;
 *   - quá 90 giây không thấy nhịp tim → "Bot báo cáo không chạy";
 *   - bot chạy mà logged_in = false (chưa nhập Bot Token, token bị thu hồi) → băng đỏ, nút sang
 *     /admin → Khoá kết nối → Telegram để nhập token.
 * Bot chạy bình thường thì không hiện gì.
 */
type Overview = {
    online: boolean;
    status: { logged_in: boolean; account_name: string | null; last_error: string | null; heartbeat_at: string | null } | null;
};

const vnTime = (s?: string | null) => (s ? new Date(s).toLocaleString("vi-VN", {
    hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", timeZone: "Asia/Ho_Chi_Minh",
}) : "?");
const SETUP_HREF = "/admin/credentials?tab=telegram";

export default function TelegramBotBanner() {
    const [data, setData] = useState<Overview | null>(null);
    const [justRecovered, setJustRecovered] = useState(false);
    const wasDown = useRef(false);

    const load = useCallback(async () => {
        try {
            const r = await fetch("/api/talpha/zalo", { cache: "no-store" });
            if (!r.ok) return;
            const d = (await r.json()) as Overview;
            const down = !!d.status && (!d.online || !d.status.logged_in);
            if (wasDown.current && !down && d.status) setJustRecovered(true);
            wasDown.current = down;
            setData(d);
        } catch { /* mạng chập chờn — lần sau */ }
    }, []);

    useEffect(() => {
        const first = setTimeout(load, 0);
        const id = setInterval(load, 60_000);
        return () => { clearTimeout(first); clearInterval(id); };
    }, [load]);

    const status = data?.status;
    if (!data || !status) return null;

    if (justRecovered && data.online && status.logged_in) {
        return (
            <div className="flex items-start justify-between gap-3 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
                <span>✅ Bot Telegram đã kết nối lại{status.account_name ? ` (${status.account_name})` : ""}. Nhóm báo cáo nhận tin lại từ mốc kế tiếp.</span>
                <button onClick={() => setJustRecovered(false)} className="shrink-0 rounded p-1 hover:bg-emerald-100 dark:hover:bg-emerald-900" aria-label="Đóng"><X className="h-4 w-4" /></button>
            </div>
        );
    }

    if (!data.online) {
        return (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                ⚠️ <b>Bot báo cáo Telegram không chạy</b> — lần cuối báo về lúc {vnTime(status.heartbeat_at)}. Nhóm báo cáo ads + vận đơn không nhận tin.
                Kiểm tra máy chủ: pm2 <code>talpha-zalo-alerts</code> (Docker: <code>docker compose --profile zalo up -d zalo</code>).
            </div>
        );
    }

    if (status.logged_in) return null;

    return (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200">
            <div className="min-w-0">
                <b>🔴 Bot báo cáo chưa kết nối được Telegram</b> — nhóm báo cáo ads + vận đơn đang không nhận tin.
                {status.last_error && <span className="block text-xs opacity-80">{status.last_error}</span>}
                <span className="block text-xs opacity-70">Bot báo cáo dùng chung bot Telegram báo Sale của AI Chatbot: kiểm Bot Token, thêm bot vào nhóm nhận báo cáo rồi chọn nhóm.</span>
            </div>
            <Link href={SETUP_HREF} className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-red-600 px-3 py-2 font-medium text-white hover:bg-red-700">
                <KeyRound className="h-4 w-4" /> Mở cài đặt bot Telegram
            </Link>
        </div>
    );
}
