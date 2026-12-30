// Ngưỡng của Agent chốt đơn — khai ở config/talpha_rules.json → closing_coach; khoá nào thiếu thì dùng số dưới đây.
export const COACH_DEFAULTS = {
    /** Đọc hội thoại bot đã chat trong ngần này ngày gần nhất. */
    days: 120,
    /** Tối đa ngần này hội thoại một lượt (lấy hội thoại mới nhất). */
    max_conversations: 600,
    /** Khách nhắn mà quá ngần này phút page mới trả lời = một lần để khách chờ lâu. */
    slow_reply_minutes: 10,
    /** Hội thoại còn tin trong ngần này giờ gần nhất = đang chat, chưa tính là rớt. */
    open_hours: 24,
    /** Mỗi lượt gọi AI đọc tối đa ngần này ký tự hội thoại. */
    batch_chars: 26_000,
    /** Số đề xuất tối đa trong một bản. */
    max_suggestions: 8,
};
export type CoachConfig = typeof COACH_DEFAULTS;

/** Phủ số khai trong luật lên mặc định — chỉ nhận số hữu hạn > 0. */
export function resolveCoachConfig(raw: unknown): CoachConfig {
    const out: Record<string, number> = { ...COACH_DEFAULTS };
    for (const [k, v] of Object.entries((raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>)) {
        if (k in out && typeof v === "number" && Number.isFinite(v) && v > 0) out[k] = v;
    }
    return out as CoachConfig;
}
