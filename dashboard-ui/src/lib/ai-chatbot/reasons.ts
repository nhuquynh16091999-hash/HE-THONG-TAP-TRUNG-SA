// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — nhãn tiếng Việt của mã lý do (THUẦN; giao diện, Telegram, log cùng đọc). Mã lý do có thể kèm đuôi
// ":<chi tiết>" (vd "already_handled:pos_auto", "pos_rule:3") — nhãn tra theo phần trước dấu ":".
// ═══════════════════════════════════════════════════════════════════

export const REASON_LABELS: Record<string, string> = {
    answered: "AI đã trả lời",
    answered_partial: "AI trả lời một phần — phần còn lại chuyển Sale",
    answered_order_info: "Khách gửi thông tin đặt hàng — AI đã cảm ơn, Sale lên đơn",
    answered_order_later: "Khách hẹn mua sau — AI đã xin đủ thông tin, Sale liên hệ lại đúng ngày hẹn",
    off_topic: "Khách hỏi chuyện ngoài luồng — AI từ chối khéo (không chuyển Sale)",
    answered_images: "Khách xin xem ảnh — đã gửi ảnh sản phẩm của page",
    shadow_mode: "Chế độ thử (shadow) — chỉ ghi, không gửi",
    not_in_live_test_list: "Hội thoại ngoài danh sách thử — chỉ ghi, không gửi",
    already_handled: "Đã có người / luật tự động trả lời",
    handled_during_processing: "Có người / luật tự động trả lời trong lúc AI soạn",
    too_old: "Tin khách đã quá cũ",
    paused: "AI đang tạm dừng ở hội thoại này",
    sale_assigned_dashboard: "Hội thoại đã gán Sale trên dashboard",
    sale_assigned_pancake: "Hội thoại đã gán Sale trên Pancake",
    pause_tag: "Hội thoại mang tag tắt AI",
    sale_active: "Sale vừa nhắn trong hội thoại",
    pos_rule: "Luật POS xử lý tin này",
    greeting_only: "Chỉ chào hỏi — để POS / Sale",
    non_text: "Tin không có chữ (ảnh / tệp / giọng nói)",
    budget_exceeded: "Đã chạm trần chi phí AI",
    reply_limit: "AI đã trả lời khách này quá nhiều câu trong 1 giờ",
    reply_limit_day: "AI đã trả lời khách này quá nhiều câu trong 1 ngày",
    intent: "Khách cần Sale (đặt hàng / khiếu nại / gặp người)",
    suspicious_input: "Tin nghi tấn công prompt",
    no_knowledge: "Không có dữ liệu để trả lời",
    no_knowledge_partial: "Thiếu dữ liệu cho một phần câu hỏi",
    generation_invalid: "AI trả kết quả không hợp lệ",
    answer_rejected: "Câu trả lời bị chặn khi soát (thiếu căn cứ / lộ thông tin)",
    low_confidence: "Độ tin cậy thấp",
    ai_error: "Lỗi gọi AI",
    recheck_failed: "Không đọc lại được hội thoại trước khi gửi",
    no_page_token: "Page chưa có token page — không gửi được",
    send_failed: "Pancake từ chối gửi tin",
    send_unknown: "Không rõ tin đã gửi chưa (hết giờ chờ) — Sale kiểm tra",
    internal_error: "Lỗi hệ thống",
    ai_disabled: "AI đang tắt",
    ai_disabled_during_processing: "AI bị tắt trong lúc soạn",
    page_disabled: "Page chưa bật AI",
    conversation_info_unavailable: "Không đọc được tag / người phụ trách hội thoại — không gửi",
    send_in_progress: "Lượt này đang được gửi ở nơi khác",
    answered_recovered: "AI đã gửi (ghi bù nhật ký)",
    job_failed: "Xử lý hỏng sau nhiều lần thử — không gửi gì",
    other_bot_active: "Hội thoại đang có bot khác trả lời (vd bot AI Sale cũ) — AI né",
    // Cài đặt riêng từng page (29/11/2026, page-settings.ts).
    // AI lên đơn (29/11/2026 — order-flow.ts, order-step.ts).
    order_collecting: "AI đang hỏi thông tin đơn (sản phẩm, tên, SĐT, địa chỉ)",
    order_confirming: "AI đọc lại đơn — chờ khách xác nhận",
    order_created: "AI đã lên đơn POS — Sale kiểm tra rồi xác nhận",
    order_cancelled: "Khách huỷ đơn đang đặt",
    order_failed: "POS từ chối tạo đơn — Sale lên đơn tay",
    order_unknown: "Không rõ POS đã tạo đơn chưa — Sale kiểm tra POS (đừng tạo trùng)",
    order_too_long: "Hỏi thông tin đơn quá nhiều lượt chưa xong — Sale tiếp nhận",
    order_needs_sale: "Đơn cần Sale (hết hàng / chưa có giá / sản phẩm lạ)",
    order_manual: "Khách đã xác nhận thông tin đặt hàng — CHƯA lên đơn POS (chưa có thông tin sản phẩm ở cài đặt), Sale lên đơn tay",
    order_no_catalog: "AI chưa lên đơn được — page chưa cấu hình xong sản phẩm (chọn sản phẩm + tên gọi) hoặc chưa đồng bộ sản phẩm POS",
    order_create_in_progress: "Đơn đang được tạo ở lượt khác",
    order_side_question: "Khách hỏi thêm lúc đang đặt hàng mà AI chưa có dữ liệu — Sale trả lời giúp (AI vẫn đang lên đơn)",
    order_followup: "Khách nhắn đặt tiếp sau khi đã có đơn / Sale đã nhận — Sale xem (AI không mở đơn thứ hai)",
    outside_hours: "Ngoài giờ AI làm việc của page — Sale trực",
    forbidden_topic: "Khách hỏi chủ đề page không cho AI trả lời",
};

export function reasonLabel(reason: string | null | undefined): string {
    const r = String(reason || "");
    const key = r.split(":")[0];
    const base = REASON_LABELS[r] || REASON_LABELS[key] || r || "—";
    const tail = r.includes(":") ? r.slice(r.indexOf(":") + 1) : "";
    return tail && !REASON_LABELS[r] ? `${base} (${tail})` : base;
}

export const DECISION_LABELS: Record<string, string> = {
    answered: "Đã trả lời",
    shadow: "Thử (không gửi)",
    escalated: "Chuyển Sale",
    skipped: "Bỏ qua",
    error: "Lỗi",
};

/** Lý do chuyển Sale nên đưa câu hỏi vào AI Learning (thiếu kiến thức — trả lời chuẩn một lần là AI học được). */
export const LEARNABLE_REASONS = new Set([
    "no_knowledge", "no_knowledge_partial", "low_confidence", "generation_invalid", "answer_rejected", "answered_partial",
]);
