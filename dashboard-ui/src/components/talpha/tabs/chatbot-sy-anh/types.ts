// Kiểu dữ liệu nhóm mục "Chatbot Sỹ Anh" — khớp GET /api/talpha/ai-chatbot/sy-anh.

export type Level = "off" | "shadow" | "live";
export const LEVEL_LABELS: Record<Level, string> = { off: "Tắt", shadow: "Nghe thử", live: "Gửi thật" };

export type BotPage = {
    page_id: string; name: string; market: string | null; level: Level; enabled: boolean; status: string; status_label: string; health_detail: string | null;
    has_page_token: boolean; page_token_masked?: string | null; opening: boolean; followup: boolean; comments: boolean; product_key: string; product_ready: boolean;
    /** Ô khoá DeepSeek page đang dùng: 1 (mặc định) hay 2 — nhập ở Quản trị → Khoá kết nối → AI Chatbot. */
    deepseek_key_slot: 1 | 2;
    house_rules: string | null; live_test: number; old_bot_turns: number; waiting_followups: number;
    /** Số hôm nay của riêng page: lượt bot đã xử lý (cả nghe thử), đã gửi khách, hội thoại đang chờ sale, đơn bot đã lên, bình luận đã trả lời. */
    today: { handled: number; sent: number; waiting_sale: number; orders: number; comments: number; cost_usd: number; errors: number };
    /** Kịch bản Pancake (file Trả lời nhanh) đã tải cho page: số câu bot đang dùng, lần tải gần nhất. */
    script: { count: number; uploaded_at: string | null; file: string | null };
    /** Từng kịch bản của page (key "" = kịch bản chung) và camp đang chạy về page kèm kịch bản máy nhận ra (null = chưa gắn). */
    scripts: { key: string; name: string; count: number; uploaded_at: string | null; file: string | null; camp_names: string[] }[];
    camps: { text: string; campaign: string; script_key: string | null; manual: boolean }[];
    /**
     * Landing page của page đã đọc thành kiến thức: số ý lấy được, lần đọc gần nhất, của sản phẩm nào (page nhiều kịch bản).
     * `product_key` có giá trị = trang này là MỘT sản phẩm riêng (page có từ hai landing page không gắn kịch bản).
     * `script_notes` = số câu kịch bản bot tự soạn từ trang (chào hàng kèm ảnh, giá, mẫu xin thông tin, xác nhận đơn); 0 = chưa soạn.
     */
    ldps: { url: string; title: string; notes: number; fetched_at: string | null; by_ai: boolean; script_name: string | null; product_key?: string | null; script_notes?: number }[];
};

export type BotProduct = { key: string; name: string; shops: string[]; status: "draft" | "approved" | "seed" | "empty"; ready: string[]; images: number };

/** Một bước trước khi chạy thật. `href` bắt đầu bằng "#" = cuộn tới một phần ngay trong Tổng quan. */
export type Step = { key: string; ok: boolean; optional?: boolean; label: string; detail: string; tab?: string; href?: string };

export type BotData = {
    enabled: boolean; can_manage: boolean; steps: Step[]; pages: BotPage[]; products: BotProduct[]; house_rules: string | null;
    today: { openings: number; replies: number; followups: number; comments: number; to_sale: number; orders: number; cost_usd: number; sent: number; errors: number };
    queue: { open: number; claimed: number; oldest_open_at: string | null };
    followup_hours: number[]; quiet: { start: string; end: string }; daily_cost_limit: number | null;
    worker: { started: boolean; last_tick_at?: string | null; last_error?: string | null };
    /** Khoá DeepSeek ô 2 đã nhập chưa (ở Quản trị → Khoá kết nối). Trống thì page chọn ô 2 vẫn chạy bằng ô 1 (runtime.ts). */
    has_deepseek_key_2: boolean;
};

export type Flash = { ok: (text: string) => void; err: (e: unknown) => void };

export const BOT_API = "/api/talpha/ai-chatbot/sy-anh";
export const SETTINGS_API = "/api/talpha/ai-chatbot/settings";

/** Các phần trong tab Cài đặt chung — giá trị của tham số ?muc= trên địa chỉ trang. */
export type SettingsSection = "luat" | "chay-thu" | "day-ai";
export const settingsHref = (muc: SettingsSection, pageId?: string) =>
    `/talpha/chatbot-settings?muc=${muc}${pageId ? `&page_id=${encodeURIComponent(pageId)}` : ""}`;
/** Phần "Các page" trong Tổng quan. */
export const PAGES_ANCHOR = "cac-page";
export const PAGES_HREF = `/talpha/chatbot-overview#${PAGES_ANCHOR}`;
