// Kiểu dữ liệu nhóm mục "Chatbot Sỹ Anh" — khớp GET /api/talpha/ai-chatbot/sy-anh và /queue.

export type Level = "off" | "shadow" | "live";
export const LEVEL_LABELS: Record<Level, string> = { off: "Tắt", shadow: "Nghe thử", live: "Gửi thật" };

export type BotPage = {
    page_id: string; name: string; market: string | null; level: Level; enabled: boolean; status: string; status_label: string; health_detail: string | null;
    has_page_token: boolean; opening: boolean; followup: boolean; comments: boolean; product_key: string; product_ready: boolean;
    house_rules: string | null; live_test: number; old_bot_turns: number; waiting_followups: number;
};

export type BotProduct = { key: string; name: string; shops: string[]; status: "draft" | "approved" | "seed" | "empty"; ready: string[]; images: number };

export type Step = { key: string; ok: boolean; optional?: boolean; label: string; detail: string; tab?: string; href?: string };

export type BotData = {
    enabled: boolean; can_manage: boolean; steps: Step[]; pages: BotPage[]; products: BotProduct[]; house_rules: string | null;
    today: { openings: number; replies: number; followups: number; comments: number; to_sale: number; orders: number; cost_usd: number; sent: number; errors: number };
    queue: { open: number; claimed: number; oldest_open_at: string | null };
    followup_hours: number[]; quiet: { start: string; end: string }; daily_cost_limit: number | null;
    worker: { started: boolean; last_tick_at?: string | null; last_error?: string | null };
};

export type QueueItem = {
    id: number; page_id: string; page_name: string; conversation_id: string; market: string | null; customer_name: string | null;
    status: "open" | "claimed" | "done"; reason: string; customer_text: string; draft: string | null; note: string | null; mode: string | null;
    hits: number; claimed_by: string | null; claimed_at: string | null; closed_by: string | null; closed_at: string | null; created_at: string; updated_at: string;
    pancake_url: string | null;
};

export const BOT_API = "/api/talpha/ai-chatbot/sy-anh";
export const QUEUE_API = "/api/talpha/ai-chatbot/queue";
export const SETTINGS_API = "/api/talpha/ai-chatbot/settings";

/** "3 phút", "2 giờ", "1 ngày" kể từ `iso`. */
export function since(iso: string | null | undefined, now = Date.now()): string {
    if (!iso) return "—";
    const m = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
    if (m < 1) return "vừa xong";
    if (m < 60) return `${m} phút`;
    return m < 1440 ? `${Math.floor(m / 60)} giờ` : `${Math.floor(m / 1440)} ngày`;
}
