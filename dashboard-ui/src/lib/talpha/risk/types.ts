// ═══════════════════════════════════════════════════════════════════
// CẢNH BÁO RỦI RO (Sỹ Anh yêu cầu 22/12/2026: "hệ thống Agent tự động cảnh báo tất cả các rủi ro gặp phải trong quá trình
// kinh doanh, tích hợp vào phần thông báo") — mục 🔔 Thông báo → Cảnh báo rủi ro.
//
// Mỗi AGENT soát MỘT mảng việc (hệ thống, quảng cáo, đơn hàng, giao hàng, tiền COD, tồn kho, lợi nhuận). Agent là HÀM
// THUẦN: nhận đúng JSON mà các màn hình đang hiện (engine gọi chính route của dashboard — sources.ts) + ngưỡng
// (talpha_rules.json → risk_alerts) và trả danh sách cảnh báo. Không agent nào tự tính lại số bán / số giao: màn hình
// hiện bao nhiêu thì cảnh báo nói bấy nhiêu, bấm vào là mở đúng màn đó.
//
// Một cảnh báo = một RỦI RO GỘP (vd "UAE LDP: 162 đơn giao hỏng chờ cứu"), không phải một đơn — khoá `key` đứng yên
// qua các lượt quét để sổ biết rủi ro nào còn, cái nào đã hết (reconcile.ts).
// ═══════════════════════════════════════════════════════════════════

export type Severity = "critical" | "warning" | "info";
export type AgentId = "system" | "ads" | "orders" | "delivery" | "cod" | "inventory" | "profit";

export type Finding = {
    /** Khoá đứng yên của rủi ro: "<agent>:<loại>[:<nước | tên>]". */
    key: string;
    agent: AgentId;
    severity: Severity;
    /** Mã nước (TW, SG…) — null = cả công ty. */
    market: string | null;
    title: string;
    /** Số liệu làm căn cứ, một đoạn ngắn. */
    detail: string;
    /** Việc nên làm ngay. */
    action: string;
    /** Tab mở ra để xử lý (id ở nav-config.ts) + tham số kèm (vd "market=SG"). "admin:<slug>" = một mục của trang
     *  Quản trị (vd "admin:staff" → /admin/staff, 23/12/2026). */
    tab?: string;
    tab_query?: string;
    /** Tiền đang nằm trong rủi ro (VND) — để xếp thứ tự và cộng tổng. */
    money_vnd?: number | null;
};

/** JSON của một route đã gọi: `ok` = HTTP 200 và không có `error`. */
export type Source = { ok: boolean; status: number; path: string; body: any; error?: string | null };
export type Sources = Record<string, Source | undefined>;

export type MarketRef = { code: string; display: string };
export type AgentContext = {
    /** Ngày hôm nay giờ VN "YYYY-MM-DD" và giờ hiện tại (ms) — truyền vào để test được. */
    today: string;
    now: number;
    markets: MarketRef[];
};

export const AGENT_LABEL: Record<AgentId, string> = {
    system: "Hệ thống & dữ liệu",
    ads: "Quảng cáo",
    orders: "Đơn hàng",
    delivery: "Giao hàng",
    cod: "Tiền COD",
    inventory: "Tồn kho",
    profit: "Lợi nhuận",
};
export const AGENT_ORDER: AgentId[] = ["system", "ads", "orders", "delivery", "cod", "inventory", "profit"];
/** Nguồn ghi thẳng vào sổ, KHÔNG chạy trong lượt quét (engine không tự đóng dòng của chúng — reconcile.ts → keysToResolve).
 *  guardian = bộ canh gác máy chủ (ops/guardian/board.py, 5 phút/lượt): lỗi hệ thống, việc đã tự sửa, tiến độ agent sửa lỗi.
 *  accounting = Agent kế toán (lib/talpha/accounting-audit/, mỗi sáng 08:05): một dòng tổng, chi tiết ở màn của nó. */
export const EXTERNAL_AGENTS: { id: string; label: string }[] = [{ id: "guardian", label: "Cập nhật hệ thống" }, { id: "accounting", label: "Agent kế toán" }];
export const SEVERITY_RANK: Record<Severity, number> = { critical: 3, warning: 2, info: 1 };
export const SEVERITY_LABEL: Record<Severity, string> = { critical: "Nguy cấp", warning: "Cần xử lý", info: "Theo dõi" };
