// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — Telegram Notifier. Bot API sendMessage (parse_mode HTML, chữ đã escape). Lỗi Telegram không làm hỏng
// lượt xử lý (router bắt lỗi); chống báo trùng nằm ở bảng ai_bot_notifications (reserveNotification). `fetch` tiêm vào.
// ═══════════════════════════════════════════════════════════════════
import type { EscalationPayload } from "./types";
import { escapeHtml, truncate } from "./text";
import type { FetchLike } from "./providers";

const API = "https://api.telegram.org";

/** Tên khoá Bot Token trong api_credentials — nhập ở Quản trị → Khoá kết nối → AI Chatbot (28/11/2026). Đặt ở file thuần này
 *  (không ở runtime.ts) để lib/talpha/credentials.ts import được mà không vòng lặp module. */
export const TELEGRAM_TOKEN_VAR = "AI_TELEGRAM_BOT_TOKEN";

/** Nhãn sau tiêu đề: "sandbox" = tin từ tab Chạy thử (khách giả, người dùng tích "Gửi Telegram") — Sale khỏi vào tìm hội thoại. */
const MODE_LABELS: Record<string, string> = {
    shadow: " <i>(chế độ thử)</i>",
    sandbox: " <i>(CHẠY THỬ trên dashboard — khách giả, không cần trả lời)</i>",
};

export function formatEscalation(p: EscalationPayload): string {
    const lines = [
        `🆘 <b>AI cần Sale hỗ trợ</b>${MODE_LABELS[p.mode] || ""}`,
        `📄 Page: <b>${escapeHtml(p.pageName || p.pageId)}</b>${p.market ? ` · ${escapeHtml(p.market)}` : ""}`,
        `👤 Khách: ${escapeHtml(p.customerName || "(không tên)")} · hội thoại <code>${escapeHtml(p.conversationId)}</code>`,
        `❓ Khách hỏi: ${escapeHtml(truncate(p.question, 700))}`,
        `⚠️ Lý do: ${escapeHtml(p.reasonLabel)}`,
    ];
    if (p.context.length) lines.push(`🧾 Ngữ cảnh gần nhất:\n${escapeHtml(truncate(p.context.join("\n"), 900))}`);
    const links = [
        p.pancakeUrl ? `<a href="${escapeHtml(p.pancakeUrl)}">Mở trên Pancake</a>` : "",
        p.dashboardUrl ? `<a href="${escapeHtml(p.dashboardUrl)}">Mở trên dashboard</a>` : "",
    ].filter(Boolean);
    if (links.length) lines.push(`🔗 ${links.join(" · ")}`);
    return truncate(lines.join("\n"), 4000);
}

export type TelegramResult = { ok: boolean; error?: string; retryAfter?: number };

/**
 * Gửi tin. Lỗi MẠNG (chưa kết nối được tới Telegram — "fetch failed") → thử lại tối đa 2 lần (sau 1,5 rồi 4 giây): 29/11/2026 tin báo
 * Sale của một lượt chuyển Sale thật mất vì một lần lỗi mạng thoáng qua. Hết giờ chờ (có thể Telegram đã nhận) thì KHÔNG thử lại.
 */
export async function sendTelegram(fetchFn: FetchLike, token: string, chatId: string, text: string, timeoutMs = 15_000,
    retryDelaysMs: number[] = [1500, 4000]): Promise<TelegramResult> {
    let r = await sendOnce(fetchFn, token, chatId, text, timeoutMs);
    for (const ms of retryDelaysMs) {
        if (r.ok || !r.network) break;
        await new Promise((ok) => setTimeout(ok, ms));
        r = await sendOnce(fetchFn, token, chatId, text, timeoutMs);
    }
    const { network: _network, ...out } = r;
    return out;
}

async function sendOnce(fetchFn: FetchLike, token: string, chatId: string, text: string, timeoutMs: number): Promise<TelegramResult & { network?: boolean }> {
    if (!token || !chatId) return { ok: false, error: "Chưa cấu hình Bot Token / Chat ID" };
    try {
        const res = await fetchFn(`${API}/bot${token}/sendMessage`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ chat_id: chatId, text, parse_mode: "HTML", disable_web_page_preview: true }),
            signal: AbortSignal.timeout(timeoutMs),
        } as RequestInit);
        const j = await res.json().catch(() => null);
        if (res.ok && j?.ok) return { ok: true };
        return {
            ok: false,
            error: `Telegram từ chối: ${j?.description || `HTTP ${res.status}`}`,
            retryAfter: j?.parameters?.retry_after ? Number(j.parameters.retry_after) : undefined,
        };
    } catch (e) {
        // Không lộ token: thông báo lỗi của fetch có thể chứa URL.
        const msg = (e instanceof Error ? e.message : String(e)).replace(token, "***");
        if (/timeout|abort/i.test(msg)) return { ok: false, error: "Telegram không trả lời" };
        return { ok: false, error: `Lỗi mạng Telegram: ${msg}`, network: true };
    }
}

/** Thử khoá: getMe → tên bot. */
export async function telegramGetMe(fetchFn: FetchLike, token: string, timeoutMs = 15_000): Promise<{ ok: boolean; detail: string }> {
    if (!token) return { ok: false, detail: "Chưa có Bot Token" };
    try {
        const res = await fetchFn(`${API}/bot${token}/getMe`, { signal: AbortSignal.timeout(timeoutMs) } as RequestInit);
        const j = await res.json().catch(() => null);
        if (res.ok && j?.ok) return { ok: true, detail: `Bot @${j.result?.username || "?"}` };
        return { ok: false, detail: `Telegram từ chối: ${j?.description || `HTTP ${res.status}`}` };
    } catch (e) {
        return { ok: false, detail: "Không gọi được Telegram" };
    }
}
