// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — nhãn tiếng Việt của mã lý do (THUẦN; giao diện, Telegram, log cùng đọc). Mã lý do có thể kèm đuôi
// ":<chi tiết>" (vd "already_handled:pos_auto", "pos_rule:3") — nhãn tra theo phần trước dấu ":".
// ═══════════════════════════════════════════════════════════════════

export const REASON_LABELS: Record<string, string> = {
    answered: "Bot đã trả lời",
    answered_partial: "Trả lời được một phần, phần còn lại nhờ sale",
    answered_order_info: "Khách gửi thông tin đặt hàng, bot cảm ơn, sale lên đơn",
    answered_order_later: "Khách hẹn mua sau, bot đã xin đủ thông tin, sale liên hệ lại đúng ngày hẹn",
    answered_order_readback: "Khách gửi đủ thông tin, bot đã đọc lại đơn, chờ khách xác nhận",
    answered_order_confirmed: "Khách đã xác nhận đơn bot đọc lại, bot cảm ơn — sale lên đơn",
    off_topic: "Khách hỏi chuyện ngoài lề, bot từ chối khéo",
    answered_images: "Khách xin ảnh, bot đã gửi ảnh",
    shadow_mode: "Nghe thử, không gửi khách",
    not_in_live_test_list: "Hội thoại ngoài danh sách thử, không gửi",
    already_handled: "Đã có người trả lời khách",
    handled_during_processing: "Có người trả lời trước trong lúc bot soạn",
    too_old: "Tin khách đã cũ",
    paused: "Bot đang im ở hội thoại này",
    sale_assigned_dashboard: "Sale đang xử lý",
    sale_assigned_pancake: "Đã giao cho sale trên Pancake",
    pause_tag: "Hội thoại có thẻ tắt bot",
    sale_active: "Sale vừa nhắn khách",
    pos_rule: "Luật tự động xử lý tin này",
    greeting_only: "Khách chỉ chào",
    greeting: "Khách mới chào, bot chào lại",
    closing_only: "Khách kết thúc câu chuyện",
    // Chatbot Sỹ Anh (takeover.ts, followup.ts).
    opening: "Khách mới, bot đã chào hàng",
    followup: "Bot nhắc khách chưa chốt",
    followup_skipped: "Tới giờ nhắc nhưng bot thấy không nên nhắc",
    followup_failed: "Gửi tin nhắc lỗi",
    objection_limit: "Khách vẫn lưỡng lự sau khi bot thuyết phục",
    voice_note: "Khách gửi ghi âm, bot nhờ khách nhắn chữ",
    sale_requested: "Luật chat của shop yêu cầu sale xử lý",
    answered_sale_requested: "Bot đã trả lời, luật chat yêu cầu sale xử lý tiếp",
    non_text: "Khách gửi ảnh, tệp hoặc ghi âm",
    budget_exceeded: "Đã chạm mức chặn chi phí AI",
    reply_limit: "Bot đã nhắn khách này quá nhiều trong giờ",
    reply_limit_day: "Bot đã nhắn khách này quá nhiều trong ngày",
    intent: "Khách cần sale",
    "intent:human_support": "Khách muốn gặp người",
    "intent:complaint": "Khách khiếu nại",
    "intent:order": "Khách muốn đặt hàng",
    suspicious_input: "Tin khách có dấu hiệu phá bot",
    no_knowledge: "Bot chưa biết câu này",
    no_knowledge_partial: "Bot chỉ biết một phần câu hỏi",
    generation_invalid: "AI trả về câu hỏng",
    answer_rejected: "Câu bot soạn không qua khâu soát",
    low_confidence: "Bot không chắc câu trả lời",
    ai_error: "Không gọi được AI",
    recheck_failed: "Không đọc lại được hội thoại trước khi gửi",
    no_page_token: "Page chưa có token nên không gửi được",
    send_failed: "Pancake từ chối gửi tin",
    send_unknown: "Không rõ tin đã gửi chưa, sale kiểm tra giúp",
    internal_error: "Lỗi hệ thống",
    ai_disabled: "Bot đang tắt",
    ai_disabled_during_processing: "Bot bị tắt trong lúc soạn",
    page_disabled: "Page đang tắt bot",
    conversation_info_unavailable: "Không đọc được thẻ / người phụ trách, không dám gửi",
    send_in_progress: "Lượt này đang được gửi ở nơi khác",
    answered_recovered: "Bot đã gửi (ghi bù nhật ký)",
    job_failed: "Thử nhiều lần vẫn hỏng, chưa gửi gì",
    other_bot_active: "Có bot khác đang trả lời khách này",
    // Lên đơn (order-flow.ts, order-step.ts).
    order_collecting: "Bot đang hỏi thông tin đơn",
    order_confirming: "Bot đọc lại đơn, chờ khách xác nhận",
    order_created: "Bot đã lên đơn POS, sale kiểm tra rồi xác nhận",
    order_cancelled: "Khách huỷ đơn đang đặt",
    order_failed: "POS từ chối tạo đơn, sale lên đơn tay",
    order_unknown: "Không rõ POS đã tạo đơn chưa, kiểm tra POS trước khi tạo lại",
    order_too_long: "Hỏi thông tin đơn mãi chưa xong, sale hỏi tiếp giúp",
    order_needs_sale: "Đơn cần sale: hết hàng, chưa có giá hoặc sản phẩm lạ",
    order_manual: "Khách đã chốt, sale lên đơn tay giúp",
    order_no_catalog: "Page chưa chọn sản phẩm bán nên bot chưa lên đơn được",
    order_create_in_progress: "Đơn đang được tạo ở lượt khác",
    order_side_question: "Khách hỏi thêm lúc đặt hàng mà bot chưa biết",
    order_followup: "Khách nhắn tiếp sau khi đã có đơn",
    outside_hours: "Ngoài giờ bot làm việc",
    forbidden_topic: "Chủ đề page không cho bot trả lời",
};

/** Đuôi mã máy đặt → chữ đời thường. Mã lạ dạng máy (abc_def) thì ẩn, đuôi là chữ thật thì giữ. */
const TAILS: Record<string, string> = { human: "sale", botcake: "Botcake", pos_auto: "tin tự động", other_bot: "bot khác", escalated: "vừa chuyển sale", manual: "có người bấm tạm dừng" };

export function reasonLabel(reason: string | null | undefined): string {
    const r = String(reason || "");
    if (REASON_LABELS[r]) return REASON_LABELS[r];
    const base = REASON_LABELS[r.split(":")[0]] || r || "—";
    const tail = r.includes(":") ? r.slice(r.indexOf(":") + 1) : "";
    const text = TAILS[tail] || (/^[a-z0-9_:,]+$/.test(tail) ? "" : tail);
    return text ? `${base} (${text})` : base;
}

export const DECISION_LABELS: Record<string, string> = {
    answered: "Đã trả lời",
    shadow: "Nghe thử",
    escalated: "Chuyển sale",
    skipped: "Bỏ qua",
    error: "Lỗi",
};

/** Lý do chuyển Sale nên đưa câu hỏi vào AI Learning (thiếu kiến thức — trả lời chuẩn một lần là AI học được). */
export const LEARNABLE_REASONS = new Set([
    "no_knowledge", "no_knowledge_partial", "low_confidence", "generation_invalid", "answer_rejected", "answered_partial",
]);
