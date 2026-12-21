// Kiểu dữ liệu + nhãn dùng chung của tab 🧠 AI Chatbot → Cài đặt theo page (29/11/2026).

export type PageItem = {
    page_id: string; name: string; market: string | null; platform: string | null;
    /** Nước chọn tay ở Tổng quan (migration 0015) — false: nước tự gán theo tên camp quảng cáo / đuôi tên page. */
    market_manual?: boolean;
    on: boolean; enabled: boolean; status: string; status_label: string; health_detail: string | null;
    has_page_token: boolean; page_token_masked: string | null; last_poll_at: string | null;
    selected_at: string | null; selected_by: string | null;
    kb_by_kind?: Record<string, number>; kb_total?: number;
    qr_active?: number; qr_disabled?: number; qr_kw_done?: number; qr_last_upload_at?: string | null; qr_last_file?: string | null; qr_last_by?: string | null;
    chat_kb?: number;
    runs7?: { received: number; answered: number; shadow: number; escalated: number; skipped: number; error: number };
    last_run_at?: string | null;
};

export type PagesData = { pages: PageItem[]; can_manage: boolean; can_token: boolean; market_codes?: { code: string; name: string }[] };

export type Candidate = { page_id: string; name: string; market: string | null; platform: string | null; last_error_code: string | null; last_message_at: string | null; has_kb: boolean };

/** Loại kiến thức. "pos_rule" chỉ để hiện mục cũ — không còn chọn khi thêm (luật POS đã bỏ 29/11/2026). */
export const KIND_LABELS: Record<string, string> = {
    product: "Sản phẩm", service: "Dịch vụ", policy: "Chính sách", guide: "Hướng dẫn sử dụng", faq: "FAQ",
    page_info: "Thông tin page", document: "Tài liệu", pos_rule: "Luật POS (văn bản cũ)",
};
export const KIND_CHOICES = ["product", "service", "policy", "guide", "faq", "page_info", "document"] as const;

export const STATUS_TONE: Record<string, "green" | "blue" | "amber" | "red" | "slate"> = {
    running: "green", running_read_only: "blue", off: "slate", not_selected: "slate", no_plan: "red",
    no_permission: "red", no_token: "amber", other_bot: "amber", error: "red",
};

export type KbRow = {
    id: number; scope: string; market: string | null; page_id: string | null; kind: string; source: string; source_ref: string | null; is_official: boolean;
    title: string; content: string; keywords: string[]; enabled: boolean; disabled_reason: string | null; synced_at: string | null;
    valid_until: string | null; updated_at: string; updated_by: string | null; variants: { name: string; price: number | null; stock: number | null }[] | null; currency: string | null;
};

/** Nguồn của mục: trả lời nhanh / tự học lưu source "admin" + source_ref "pancake_qr:…" / "pancake_chat:…". */
export const SOURCE_LABELS: Record<string, string> = {
    pos_sync: "POS (chính thức)", pancake_qr: "Trả lời nhanh Pancake", pancake_chat: "Tự học từ tin nhắn", admin: "Nhập tay", learning: "FAQ đã duyệt",
};
export const refSource = (ref: string | null | undefined) => (ref || "").startsWith("pancake_qr:") ? "pancake_qr" : (ref || "").startsWith("pancake_chat:") ? "pancake_chat" : null;
export const sourceLabel = (r: { source: string; source_ref?: string | null }) => SOURCE_LABELS[refSource(r.source_ref) || r.source] || r.source;

/** Tab của một page. Gọn 21/12/2026 (user: "rườm rà"): bỏ Tổng quan (số 7 ngày lên đầu page, Kết nối xuống cuối Cài đặt), Kiến thức,
 *  Ảnh, Hướng dẫn — page chat theo sản phẩm chỉ đọc hồ sơ món + ảnh trong hồ sơ. */
export const PAGE_TABS = [["product", "Sản phẩm & camp"], ["settings", "Cài đặt"], ["test", "Chạy thử"]] as const;
export type PageTab = (typeof PAGE_TABS)[number][0];
