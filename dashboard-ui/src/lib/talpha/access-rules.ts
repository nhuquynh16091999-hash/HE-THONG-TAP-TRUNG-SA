// ═══════════════════════════════════════════════════════════════════
// TALPHA — PHÂN QUYỀN theo team / thị trường (Sỹ Anh chốt 05/10/2026).
//
// Ba thị trường là ba team riêng, không liên quan nhau: leader team nào chỉ thấy
// số của nước team đó. Luật khai ở config/talpha_rules.json → access (teams, roles);
// file này chỉ ĐỌC luật đó và trả lời ba câu: người này thấy nước nào, thấy tab nào,
// gọi API này được không. Cố ý THUẦN — không đụng next-auth, không đọc danh sách
// người dùng — để test được (tests/access.test.cjs) và để proxy.ts lẫn từng route
// dùng chung MỘT cách hiểu. Hai nơi tự hiểu luật là sớm muộn một nơi hở.
// ═══════════════════════════════════════════════════════════════════
import { RULES, PRIMARY_MARKET, CAMP_MARKETS, CAMP_MARKETS_FIRST_SEGMENT } from "./rules";
import { PERSONAL_TABS } from "./personal-tabs";
import { NAV_GROUPS } from "./nav-config";

/**
 * Danh mục tab — sinh từ nav-config.ts (22/12/2026). Trước đó tab phải khai ở BA chỗ (menu, ALL_TABS ở đây, access.roles
 * trong file luật); nay thêm tab là thêm MỘT dòng ở nav-config.ts, loại quyền của tab (`access`) cũng khai ở đó.
 */
const NAV_TABS = NAV_GROUPS.flatMap((g) => g.tabs);

/** Mọi tab của dashboard. */
export const ALL_TABS: readonly string[] = NAV_TABS.map((t) => t.id);

/** Tab của riêng người dùng (Chấm công, Quy chế) — ai đăng nhập cũng thấy. nav-config.ts → access: "personal". */
export { PERSONAL_TABS };

/**
 * Tab mà route phía sau CHƯA lọc theo nước — người chỉ được xem một phần số
 * thì không thấy tab, kẻo tab hiện nguyên số của team khác. Thêm tab mới mà route
 * chưa kịp lọc thì khai vào đây; lọc xong thì gỡ ra. (ad-spend, ads-command đã lọc
 * từ 05/10/2026 — nay rỗng.)
 */
export const TABS_NOT_MARKET_FILTERED = new Set<string>();

/** Tab KHOÁ — chỉ vai xem toàn bộ (giám đốc…) thấy: nav-config.ts → access: "director" (lý do từng tab ở `lockNote`).
 *  Gồm Thanh toán quảng cáo, Hỏi AI, Cài đặt chung AI, và (Sỹ Anh chốt 18/12/2026: "phần tính biên độ lợi nhuận, kế toán
 *  chỉ có giám đốc mới có quyền truy cập") cả mục Kế toán + Tính biên lợi nhuận. Tab nằm ở đây thì dù vai trò có ghi tab
 *  đó, vai không xem toàn bộ vẫn không thấy. Việc theo ĐƠN "đã nhắn NAZA đòi tiền" ở Sổ đơn hàng không đổi. */
export const DIRECTOR_ONLY_TABS = new Set(NAV_TABS.filter((t) => t.access === "director").map((t) => t.id));

/** Tab tích được cho từng vai ở /admin → Phân quyền: không khoá, không phải tab ai cũng thấy. */
export const GRANTABLE_TABS: readonly string[] = NAV_TABS.filter((t) => !t.access).map((t) => t.id);

type TeamCfg = { name: string; markets: string[]; leader?: string };
/**
 * Vai trò. `tabs` = tab thường được thấy. `full` = xem toàn bộ: mọi nước, mọi tab kể cả tab khoá (Kế toán…).
 * `admin` (22/12/2026) = vào được /admin (người dùng, phân quyền, khoá kết nối, thị trường, TKQC) — chỉ có nghĩa khi
 * `full`. Vai khai trong file luật mà không ghi `admin` thì coi là có (director, admin từ trước tới nay vẫn vậy).
 */
export type RoleCfg = { label: string; desc?: string; full?: boolean; admin?: boolean; tabs?: string[] };
type AccessCfg = { teams?: Record<string, TeamCfg | string>; roles?: Record<string, RoleCfg | string>; legacy_roles?: Record<string, string> };

const CFG: AccessCfg = (RULES as unknown as { access?: AccessCfg }).access || {};
const isConfigKey = (k: string) => !k.startsWith("_");

export const TEAMS: Record<string, TeamCfg> = Object.fromEntries(
    Object.entries(CFG.teams || {}).filter(([k, v]) => isConfigKey(k) && v && typeof v === "object"),
) as Record<string, TeamCfg>;

// ═══════════════════════════════════════════════════════════════════
// VAI TRÒ — sửa trên trang /admin → Phân quyền (22/12/2026).
//
//   • BASE_ROLES  = vai khai trong config/talpha_rules.json → access.roles: bản MẶC ĐỊNH (máy mới, nút "Khôi phục mặc định").
//   • Bản đã sửa trên trang lưu ở kho `access_roles` (bảng app_documents) — access-roles-store.ts đọc rồi gọi
//     setRoleOverrides(). Đã có bản này thì nó là danh sách vai ĐẦY ĐỦ (vai bị xoá trên trang là mất hẳn).
//   • PROTECTED_ROLES = vai xem toàn bộ của file luật (director): luôn lấy từ file, trang không sửa / xoá được —
//     để không ai lỡ tay tự khoá hết đường vào /admin.
//
// File này vẫn THUẦN (không đụng database): bản đang dùng giữ ở globalThis để proxy.ts và các route — có thể là hai
// bản nạp khác nhau của module này — cùng thấy một danh sách.
// ═══════════════════════════════════════════════════════════════════
export const BASE_ROLES: Record<string, RoleCfg> = Object.fromEntries(
    Object.entries(CFG.roles || {}).filter(([k, v]) => isConfigKey(k) && v && typeof v === "object"),
) as Record<string, RoleCfg>;

export const PROTECTED_ROLES: readonly string[] = Object.keys(BASE_ROLES).filter((k) => BASE_ROLES[k].full);

const ROLES_SLOT = Symbol.for("talpha.accessRoles");
type RolesHolder = { [ROLES_SLOT]?: Record<string, RoleCfg> | null };

/** Gộp bản sửa trên trang với vai được bảo vệ của file luật. `custom` null = chưa ai sửa → dùng nguyên file luật. */
export function mergeRoles(custom: Record<string, RoleCfg> | null | undefined): Record<string, RoleCfg> {
    if (!custom) return BASE_ROLES;
    const merged: Record<string, RoleCfg> = {};
    for (const k of PROTECTED_ROLES) merged[k] = BASE_ROLES[k];
    for (const [k, v] of Object.entries(custom)) if (!PROTECTED_ROLES.includes(k)) merged[k] = v;
    return merged;
}

/** Đặt bản vai trò đã sửa trên trang (null = quay về file luật). Chỉ access-roles-store.ts và phép thử gọi. */
export function setRoleOverrides(custom: Record<string, RoleCfg> | null): void {
    (globalThis as RolesHolder)[ROLES_SLOT] = custom ? mergeRoles(custom) : null;
}

/** Danh sách vai trò ĐANG DÙNG. */
export function getRoles(): Record<string, RoleCfg> {
    return (globalThis as RolesHolder)[ROLES_SLOT] || BASE_ROLES;
}

/**
 * Hai cấp từ 22/12/2026 (Sỹ Anh: "chỉ phân làm 2 cấp là Giám Đốc và Nhân Viên"): director + nhan_vien. Tài khoản còn ghi
 * vai của bản 5 cấp cũ (admin, leader, marketer, sale) được hiểu theo talpha_rules.json → access.legacy_roles — không
 * phải sửa bảng users. Mã đang có trong danh sách vai thì giữ nguyên (bảng đổi chỉ dùng cho mã không còn tồn tại).
 */
const LEGACY_ROLES: Record<string, string> = Object.fromEntries(
    Object.entries(CFG.legacy_roles || {}).filter(([k, v]) => isConfigKey(k) && typeof v === "string"));
export function resolveRole(role: string | null | undefined): string {
    const key = String(role || "");
    return getRoles()[key] ? key : (LEGACY_ROLES[key] || key);
}

const ROLE_KEY = /^[a-z][a-z0-9_]{1,29}$/;

/**
 * Soát danh sách vai trò gửi lên từ trang Phân quyền — trả bản SẠCH để lưu, hoặc lỗi đọc được.
 * Tab lạ / tab khoá / tab ai cũng thấy bị bỏ khỏi `tabs` (không báo lỗi: tab vừa bị gỡ khỏi menu thì bản cũ vẫn lưu được).
 * Vai được bảo vệ gửi kèm thì bỏ qua — luôn lấy từ file luật.
 */
export function normalizeRoles(input: unknown): { ok: true; roles: Record<string, RoleCfg> } | { ok: false; error: string } {
    if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, error: "Danh sách vai trò không hợp lệ" };
    const roles: Record<string, RoleCfg> = {};
    const labels = new Map<string, string>(PROTECTED_ROLES.map((k) => [BASE_ROLES[k].label.trim().toLowerCase(), k]));
    for (const [key, raw] of Object.entries(input as Record<string, unknown>)) {
        if (PROTECTED_ROLES.includes(key)) continue;
        if (!ROLE_KEY.test(key)) return { ok: false, error: `Mã vai trò "${key}" không hợp lệ (chữ thường không dấu, số, gạch dưới; 2–30 ký tự)` };
        const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
        const label = String(r.label || "").trim();
        if (!label) return { ok: false, error: `Vai trò "${key}" chưa có tên` };
        if (label.length > 40) return { ok: false, error: `Tên vai trò "${label}" dài quá 40 ký tự` };
        const dup = labels.get(label.toLowerCase());
        if (dup) return { ok: false, error: `Hai vai trò trùng tên "${label}"` };
        labels.set(label.toLowerCase(), key);
        const full = r.full === true;
        const tabs = full ? [] : GRANTABLE_TABS.filter((t) => Array.isArray(r.tabs) && (r.tabs as unknown[]).includes(t));
        roles[key] = {
            label, desc: String(r.desc || "").trim().slice(0, 200),
            ...(full ? { full: true, admin: r.admin === true } : { tabs }),
        };
    }
    return { ok: true, roles };
}

// ── Tên nước (khoá trong `markets`: Taiwan…) ↔ mã shop (TW…) ──
const MARKETS = Object.entries(RULES.markets as Record<string, { shop_label?: string; shop_id?: string } | string>)
    .filter(([k, v]) => isConfigKey(k) && v && typeof v === "object" && (v as { shop_label?: string }).shop_label) as
    [string, { shop_label: string; shop_id?: string }][];
export const MARKET_CODE: Record<string, string> = Object.fromEntries(MARKETS.map(([k, v]) => [k, v.shop_label.toUpperCase()]));
export const MARKET_KEY: Record<string, string> = Object.fromEntries(MARKETS.map(([k, v]) => [v.shop_label.toUpperCase(), k]));
export const ALL_MARKET_KEYS: string[] = MARKETS.map(([k]) => k);

export type UserLike = {
    id?: string | null; name?: string | null; email?: string | null;
    role?: string | null; teams?: string[] | null; status?: string | null;
};

export type Access = {
    /** user = người đăng nhập · internal = bot/việc nền trên máy chủ · public = DASHBOARD_PUBLIC bật. */
    kind: "user" | "internal" | "public";
    id: string | null;
    name: string;
    email: string | null;
    role: string;
    roleLabel: string;
    /** Xem hết mọi nước, mọi tab (kể cả tab khoá). */
    full: boolean;
    /** Vào được /admin và gọi được API quản trị (người dùng, phân quyền, khoá kết nối, thị trường, TKQC). */
    admin: boolean;
    /** Khoá nước được xem ("Taiwan"…). */
    markets: string[];
    /** Mã shop tương ứng ("TW"…). */
    codes: string[];
    tabs: string[];
    teams: { key: string; name: string; markets: string[] }[];
};

const listTeams = (keys: string[]) =>
    keys.map((key) => ({ key, name: TEAMS[key].name, markets: TEAMS[key].markets.filter((m) => MARKET_CODE[m]) }));

export function fullAccess(kind: Access["kind"], name: string, extra: Partial<Access> = {}): Access {
    return {
        kind, id: null, name, email: null, role: "director", roleLabel: BASE_ROLES.director?.label || "Giám đốc",
        full: true, admin: true,
        markets: [...ALL_MARKET_KEYS],
        codes: ALL_MARKET_KEYS.map((k) => MARKET_CODE[k]),
        tabs: [...ALL_TABS],
        teams: listTeams(Object.keys(TEAMS)),
        ...extra,
    };
}

/**
 * Tài khoản → quyền. Vai trò lạ, không có team, team đã xoá → KHÔNG thấy gì (mặc định
 * đóng): khai thiếu thì người đó báo "không thấy gì", chứ không lặng lẽ thấy hết.
 */
export function accessForUser(u: UserLike): Access {
    const role = resolveRole(u.role);
    const rc = getRoles()[role];
    const base = { kind: "user" as const, id: u.id ?? null, name: String(u.name || u.email || ""), email: u.email ?? null };
    if (rc?.full) return fullAccess("user", base.name, { ...base, role, roleLabel: rc.label, admin: rc.admin !== false });

    const ds = u.teams || [];
    const teamKeys = ds.includes("*") ? Object.keys(TEAMS) : ds.filter((k) => TEAMS[k]);
    const markets = [...new Set(teamKeys.flatMap((k) => TEAMS[k].markets))].filter((m) => MARKET_CODE[m]);
    const hasAllMarkets = ALL_MARKET_KEYS.length > 0 && ALL_MARKET_KEYS.every((m) => markets.includes(m));
    const dataTabs = markets.length === 0 ? [] : (rc?.tabs || []).filter((t) =>
        ALL_TABS.includes(t) && !DIRECTOR_ONLY_TABS.has(t) && !PERSONAL_TABS.includes(t)
        && (hasAllMarkets || !TABS_NOT_MARKET_FILTERED.has(t)));
    const tabs = [...dataTabs, ...PERSONAL_TABS];
    return {
        ...base, role, roleLabel: rc?.label || role,
        full: false, admin: false,
        markets,
        codes: markets.map((m) => MARKET_CODE[m]),
        tabs,
        teams: listTeams(teamKeys),
    };
}

/** `m` là khoá nước ("UAE") hoặc mã shop ("AE"), không phân biệt hoa thường với mã. */
export function canMarket(a: Access, m?: string | null): boolean {
    if (a.full) return true;
    const s = String(m || "");
    return a.markets.includes(s) || a.codes.includes(s.toUpperCase());
}

export function canTab(a: Access, tab: string): boolean {
    return a.full || a.tabs.includes(tab);
}

/**
 * Ghi vào kho việc đối soát (/api/talpha/cod-actions) — Sỹ Anh chốt 07/10/2026 khi tách mục
 * Kế toán. "Đã nhắn NAZA đòi tiền" là việc THEO ĐƠN, nằm ở Sổ đơn hàng: ai thấy Sổ đơn cũng ghi
 * được (sale đi đòi). Còn lại — tiền về ngân hàng, đã hỏi / bỏ qua một khoản lệch, huỷ việc đã
 * ghi — là việc KẾ TOÁN: chỉ người thấy Tiền COD về (từ 18/12/2026: chỉ giám đốc). Cửa proxy đã
 * kiểm nước; hàm này chỉ phân loại việc.
 */
export function canWriteCodAction(a: Access, kind: string, action?: string | null): boolean {
    if (kind === "done" && action === "da_doi") return canTab(a, "order-ledger") || canTab(a, "cod-recon");
    return canTab(a, "cod-recon");
}

/** Xem đủ mọi nước — route khỏi cần lọc gì (giám đốc, bot, hoặc người được giao cả ba team). */
export function seesAllMarkets(a: Access): boolean {
    return a.full || ALL_MARKET_KEYS.every((m) => a.markets.includes(m));
}

// ═══════════════════════════════════════════════════════════════════
// API nào ai gọi được. Khớp TIỀN TỐ DÀI NHẤT; đường không khai = chỉ người có quyền Quản trị
// (mặc định đóng — thêm route mới mà quên khai thì leader bị chặn, không bị hở).
//
//   tabs   — gọi được khi thấy ÍT NHẤT MỘT tab trong danh sách ("*" = ai đăng nhập cũng được)
//   full   — chỉ người xem toàn bộ (giám đốc, bot)
//   admin  — chỉ người có quyền Quản trị (22/12/2026): API của /admin — người dùng, phân quyền, khoá kết nối, thị
//            trường, TKQC. Vai "xem toàn bộ" mà không có quyền Quản trị bị chặn ở đây.
//   market — route chỉ phục vụ MỘT nước: "TW" cố định · "param" theo ?market= ·
//            "tracking" theo ?market= với luật của trackMarket (mã lạ = Đài Loan)
//   Route gộp nhiều nước (sheet-report, query…) tự lọc bên trong theo Access.
// ═══════════════════════════════════════════════════════════════════
export type ApiRule = { tabs?: string[] | "*"; full?: boolean; admin?: boolean; market?: "TW" | "param" | "tracking" };

export const API_RULES: Record<string, ApiRule> = {
    "/api/talpha/me": { tabs: "*" },
    "/api/talpha/markets": { tabs: "*" },
    "/api/talpha/report-config": { tabs: "*" },
    "/api/talpha/sync-health": { tabs: "*" },
    // Đèn "Cập nhật lúc…" + nút "Cập nhật ngay" trên thanh đầu — ai đăng nhập cũng xem, bấm được (15/11/2026).
    "/api/talpha/refresh": { tabs: "*" },

    "/api/talpha/sheet-report": { tabs: ["overview", "pnl", "marketing"] },
    "/api/talpha/pnl-costs": { tabs: ["overview", "pnl"] },
    // Lãi lỗ (Kế toán, 04/11/2026) — chỉ giám đốc từ 18/12/2026 (trước: mọi vai có tab), kể cả nhánh /opex.
    "/api/talpha/income-statement": { full: true },
    "/api/talpha/targets": { tabs: ["overview", "marketing"] },
    "/api/talpha/product-pnl": { tabs: ["product-pnl"] },
    "/api/talpha/product-costs": { tabs: ["product-pnl"] },
    "/api/talpha/inventory": { tabs: ["products", "overview"] },
    // Hồ sơ sản phẩm cho AI Chatbot (20/12/2026) — route tự cắt món theo shop của người xem; duyệt: chỉ giám đốc.
    "/api/talpha/product-profile": { tabs: ["products"] },
    // Combo sản phẩm chỉ có trên dashboard (21/12/2026) — route tự lọc theo shop người xem thấy.
    "/api/talpha/product-combos": { tabs: ["products"] },
    "/api/talpha/marketer-perf": { tabs: ["marketing"] },
    // Số tham chiếu tệp khách (config/customer_segments.json) — route tự cắt thị trường theo team.
    "/api/talpha/customer-segments": { tabs: ["customer-segments"] },
    // Kết quả soi nhóm bán khác (config/competitor_research.json) — route tự cắt bản soi theo thị trường của team.
    "/api/talpha/competitor-research": { tabs: ["competitor-research"] },
    // Hộp thư Pancake đã kéo vào database (17/11/2026) — route tự cắt page theo nước của người xem.
    "/api/talpha/messages": { tabs: ["messages"] },
    // Chấm công (20/11/2026) — ai đăng nhập cũng tự chấm / xem lịch của mình; xem người khác, chấm bù, huỷ: route tự
    // chặn chỉ giám đốc. Cấu hình nơi chấm (IP, vị trí): chỉ giám đốc.
    "/api/talpha/attendance": { tabs: ["attendance"] },
    "/api/talpha/attendance/settings": { admin: true },
    // Tính biên lợi nhuận (28/11/2026) — số mặc định từng nước (tiền, tỷ giá, phí 3PL). Chỉ giám đốc từ 18/12/2026.
    "/api/talpha/margin-calc": { full: true },
    // Cảnh báo rủi ro (22/12/2026) — sổ cảnh báo, "Đã nắm", "Quét ngay"; lịch mỗi giờ gọi bằng chìa nội bộ.
    "/api/talpha/risk-alerts": { full: true },
    // Bản cập nhật hệ thống (28/12/2026) — ghi chú phát hành từng lượt deploy, đọc sổ data/releases/.
    "/api/talpha/system-releases": { full: true },
    // Soát "người" trong số liệu (23/12/2026) — tên lạ trên camp / đơn, TKQC mất dấu, TikTok im: nguồn của agent Hệ thống.
    "/api/talpha/people-health": { full: true },
    // Quân sư (22/12/2026) — bản tham mưu AI lập mỗi sáng; lịch gọi bằng chìa nội bộ.
    "/api/talpha/advisor": { full: true },
    // Agent kế toán (23/12/2026) — soát chéo sao kê, sổ đơn, lãi lỗ mọi nước; lịch gọi bằng chìa nội bộ.
    "/api/talpha/accounting-audit": { full: true },
    // Agent chốt đơn (30/12/2026) — đọc lịch sử chat của Chatbot Sỹ Anh, đề xuất cách tăng tỷ lệ chốt; lịch gọi bằng chìa nội bộ.
    "/api/talpha/closing-coach": { full: true },
    // AI Chatbot (25/11/2026) — route tự cắt page / kiến thức / nhật ký theo nước của người xem. Mỗi route đúng tab của nó
    // (có tab Tổng quan không có nghĩa là sửa được Kiến thức). Tiền tố trần + cài đặt + worker: giám đốc.
    "/api/talpha/ai-chatbot": { full: true },
    "/api/talpha/ai-chatbot/stats": { tabs: ["ai-overview"] },
    "/api/talpha/ai-chatbot/logs": { tabs: ["ai-logs"] },
    "/api/talpha/ai-chatbot/reservations": { tabs: ["ai-reservations"] },
    "/api/talpha/ai-chatbot/nurture": { tabs: ["ai-nurture"] },
    "/api/talpha/ai-chatbot/knowledge": { tabs: ["ai-knowledge"] },
    // Tải kịch bản Pancake (file Trả lời nhanh) cho một page — nút nằm ở Chatbot Sỹ Anh → Tổng quan → Các page (28/12/2026).
    // Route tự soát quyền ghi kiến thức của page đó (giám đốc, hoặc leader nước của page).
    "/api/talpha/ai-chatbot/knowledge/import": { tabs: ["ai-knowledge", "chatbot-overview"] },
    // Link landing page của một page → kiến thức của page đó (29/12/2026) — ô nằm trong box page ở Tổng quan; route tự soát quyền ghi.
    "/api/talpha/ai-chatbot/knowledge/ldp": { tabs: ["ai-knowledge", "chatbot-overview"] },
    // Cài đặt theo page (29/11/2026): xem = có tab; chọn / xoá / bật tắt / token — route tự chặn, chỉ giám đốc.
    "/api/talpha/ai-chatbot/pages": { tabs: ["ai-knowledge", "chatbot-settings"] },
    "/api/talpha/ai-chatbot/images": { tabs: ["ai-knowledge", "chatbot-settings"] },
    "/api/talpha/ai-chatbot/tests": { tabs: ["ai-knowledge", "chatbot-settings"] },
    // Nút "Tải camp mới" + chọn món cho camp ở tab Sản phẩm & camp của page (25/12/2026).
    "/api/talpha/ai-camps": { tabs: ["ai-knowledge"] },
    // AI Learning của 🧠 AI Chatbot bỏ 21/12/2026 (Tuân); màn + route vẫn dùng cho 💁 Chatbot Sỹ Anh → Cài đặt chung → Dạy AI.
    "/api/talpha/ai-chatbot/learning": { tabs: ["chatbot-settings"] },
    "/api/talpha/ai-chatbot/sandbox": { tabs: ["ai-knowledge", "chatbot-settings"] },
    "/api/talpha/ai-chatbot/conversation": { tabs: ["ai-logs", "messages"] },
    "/api/talpha/ai-chatbot/settings": { full: true },
    "/api/talpha/ai-chatbot/worker": { full: true },
    // Chatbot Sỹ Anh (22/12/2026; gọn còn 2 tab 28/12/2026): Tổng quan (có quản lý page) + Cài đặt chung đọc chung một route
    // (sửa: route tự chặn, chỉ giám đốc; luật chat chung route chỉ trả cho giám đốc). Màn Hàng chờ sale đã bỏ — bộ máy vẫn
    // ghi bảng sale_queue, route còn đó cho giám đốc.
    "/api/talpha/ai-chatbot/sy-anh": { tabs: ["chatbot-overview", "chatbot-settings"] },
    "/api/talpha/ai-chatbot/queue": { full: true },
    "/api/query": { tabs: ["marketing", "ad-health", "customers", "market-intel"] },

    // Sổ đơn / vận đơn — mỗi lượt gọi là MỘT nước. cod-actions mở cho Sổ đơn
    // để ghi "đã nhắn NAZA"; việc kế toán trong đó route tự chặn thêm bằng canWriteCodAction().
    // Giao hàng theo SP (17/12/2026) — route tự bỏ tiền ads với người không có tab P&L theo SP.
    "/api/talpha/product-delivery": { tabs: ["product-delivery"], market: "param" },
    // Chân dung khách (21/12/2026) — mỗi lượt gọi một nước; route tự bỏ tiền ads với người không có tab P&L theo SP.
    "/api/talpha/customer-portrait": { tabs: ["customer-portrait"], market: "param" },
    "/api/talpha/order-ledger": { tabs: ["order-ledger", "cod-recon"], market: "TW" },
    "/api/talpha/order-ledger/market": { tabs: ["order-ledger"], market: "param" },
    // Hai cột nhập tay "Xử lý" + "Ghi chú xử lý" của Sổ đơn (01/12/2026) — mọi nước kể cả Đài đi qua ?market=;
    // ai thấy Sổ đơn của nước đó (sale · vận đơn, leader) thì đọc và ghi được.
    "/api/talpha/order-handling": { tabs: ["order-ledger"], market: "param" },
    // Tiền COD về (sao kê, tiền về ngân hàng, tỷ giá) — chỉ giám đốc từ 18/12/2026 (trước: leader nước đó).
    // Luật tiền tố /api/talpha/cod-recon phủ cả /market, /market/actions và /jt-vn (Việt Nam, 13/11/2026).
    "/api/talpha/cod-recon": { full: true },
    "/api/talpha/cod-actions": { tabs: ["order-ledger", "cod-recon"], market: "TW" },
    // Tab Theo dõi vận đơn đã bỏ (17/12/2026); hai route còn lại cho nút "Tra … ngay" / "Đọc bảng đối tác" của Sổ đơn, việc nền và bot.
    "/api/talpha/tracking": { tabs: ["order-ledger"], market: "tracking" },
    "/api/talpha/tracking/import": { tabs: ["order-ledger"], market: "TW" },

    // Chi tiêu Meta theo campaign — route tự lọc theo nước ở tên campaign.
    "/api/talpha/ad-spend": { tabs: ["ad-spend"] },
    "/api/talpha/realtime": { tabs: ["ads-command"] },
    // Tin nhắn Pancake + đơn theo page của MỘT nước (Nhật: Meta không báo mess, 09/10/2026).
    "/api/talpha/pancake-messages": { tabs: ["ads-command", "marketing"], market: "param" },

    // Chỉ bot gọi (cảnh báo spend cả công ty, chưa tách nước) — không tab nào dùng.
    "/api/talpha/ads-alerts": { full: true },
    // Số nước × người của một tháng (bảng market_monthly_reports) — bot Zalo đọc thay file cũ.
    "/api/talpha/market-report": { full: true },
    "/api/talpha/ads-recon": { full: true },
    "/api/talpha/ceo-ask": { full: true },
    "/api/talpha/export-report": { full: true },
    "/api/talpha/sync-inventory": { full: true },
    // API của /admin — chỉ người có quyền Quản trị.
    "/api/talpha/credentials": { admin: true },
    "/api/talpha/market-config": { admin: true },
    "/api/talpha/ad-accounts": { admin: true },
    // Phân quyền (22/12/2026): vai trò × tab, sửa trên trang — lib/talpha/access-roles-store.ts.
    "/api/talpha/access-roles": { admin: true },
    // Nhân sự (23/12/2026): danh bạ người chạy quảng cáo / sale (tên, vai, mã trên tên camp, tên tài khoản POS, ngày
    // vào / ngừng chạy), sửa trên trang — lib/talpha/staff-store.ts.
    "/api/talpha/staff": { admin: true },
    // Bot điều khiển từ trang (16/11/2026); nhánh /bot chỉ nhận chìa nội bộ — route tự chặn. Xem trạng thái (dải báo
    // trên dashboard): người xem toàn bộ; ra lệnh cho bot (POST): route tự chặn, chỉ người có quyền Quản trị.
    "/api/talpha/zalo": { full: true },
    "/api/users": { admin: true },
};

export function apiRule(pathname: string): ApiRule | null {
    let best: string | null = null;
    for (const k of Object.keys(API_RULES)) {
        if ((pathname === k || pathname.startsWith(k + "/")) && (!best || k.length > best.length)) best = k;
    }
    return best ? API_RULES[best] : null;
}

/**
 * Người này gọi được API này không. `trackCode` đổi ?market= ra mã nước theo đúng luật
 * route vận đơn (lib/talpha/tracking.ts → trackMarket) — truyền vào thay vì import để
 * file này không kéo theo cả thư viện vận đơn.
 */
export function checkApi(
    a: Access, pathname: string, search: URLSearchParams,
    trackCode: (m: string | null) => string = (m) => String(m || "TW").toUpperCase(),
): { ok: true } | { ok: false; error: string } {
    const rule = apiRule(pathname);
    if (!rule || rule.admin) return a.admin ? { ok: true } : { ok: false, error: "Chỉ tài khoản có quyền Quản trị dùng được mục này" };
    if (a.full) return { ok: true };
    if (rule.full) return { ok: false, error: "Chỉ giám đốc xem được mục này" };
    const tabs = rule.tabs || [];
    if (tabs !== "*" && !tabs.some((t) => a.tabs.includes(t))) {
        return { ok: false, error: "Tài khoản không có quyền xem mục này" };
    }
    if (rule.market) {
        const code = rule.market === "TW" ? "TW"
            : rule.market === "tracking" ? trackCode(search.get("market"))
            : String(search.get("market") || "").toUpperCase();
        if (!code || !canMarket(a, code)) {
            const label = MARKET_KEY[code] || code || "(không ghi nước)";
            return { ok: false, error: `Tài khoản không được xem thị trường ${label}` };
        }
    }
    return { ok: true };
}

// ═══════════════════════════════════════════════════════════════════
// /api/query — cổng SQL chung của 4 tab (Marketing, Sức khoẻ QC, Khách hàng, Market Intel).
// Câu SQL dựng ở trình duyệt nên KHÔNG tin được. Route chạy câu bằng vai CHỈ ĐỌC của Postgres
// (migration 0001): người xem mọi nước → talpha_readonly; người xem một phần nước → talpha_readonly_market,
// vai mà database chỉ cho đọc đúng 5 bảng/view ở dieuKien() bên dưới. Với người xem một phần, mỗi
// bảng trong câu còn bị thay bằng một câu con đã lọc theo nước; câu còn đường nào khác tới dữ liệu
// (tên bảng khác, bảng hệ thống, hàm chạy câu SQL nằm trong chuỗi…) thì từ chối — thà tab trống một
// ô còn hơn lộ số team khác.
// ═══════════════════════════════════════════════════════════════════

/** Chuỗi SQL của Postgres: nháy đơn nhân đôi, gạch ngược giữ nguyên (standard_conforming_strings). */
const sqlStr = (s: string) => `'${s.replace(/'/g, "''")}'`;
const sqlList = (xs: string[]) => (xs.length ? xs.map(sqlStr).join(", ") : "NULL");

/**
 * Nước (khoá "Taiwan"…) của một dòng chi tiêu theo tên campaign — CÙNG luật với
 * campaignMarket() ở rules.ts: ô (tách bằng "/") đầu tiên là mã nước thắng; không ô
 * nào là nước → primary_market.
 */
export function sqlCampaignMarketKey(col = "campaign_name"): string {
    const pairs = Object.entries(CAMP_MARKETS).filter(([, m]) => m);
    const mac = sqlStr(PRIMARY_MARKET || "");
    if (!pairs.length) return mac;
    return `COALESCE((
        SELECT CASE UPPER(TRIM(seg)) ${pairs.map(([t, m]) => `WHEN ${sqlStr(t.toUpperCase())} THEN ${sqlStr(m)}`).join(" ")} END
        FROM unnest(string_to_array(COALESCE(${col}, ''), '/')) WITH ORDINALITY AS o_(seg, seg_pos)
        WHERE UPPER(TRIM(seg)) IN (${pairs.map(([t]) => sqlStr(t.toUpperCase())).join(", ")})${CAMP_MARKETS_FIRST_SEGMENT.length
            // WITH ORDINALITY đếm từ 1: ô đầu là seg_pos = 1.
            ? `\n          AND (seg_pos = 1 OR UPPER(TRIM(seg)) NOT IN (${CAMP_MARKETS_FIRST_SEGMENT.map(sqlStr).join(", ")}))` : ""}
        ORDER BY seg_pos LIMIT 1
    ), ${mac})`;
}

/** Bảng → điều kiện lọc theo nước. Bảng không có ở đây = người xem một phần không được đụng
 *  (và vai talpha_readonly_market cũng không có quyền đọc — migration 0001 + sync/core/pg_view.py). */
const FILTERABLE_TABLES = ["vw_orders_std", "sale_order", "order_items", "vw_fb_ads_std", "vw_ad_windows"];
function marketFilterFor(table: string, a: Access): string | null {
    const codes = sqlList(a.codes);
    switch (table) {
        case "vw_orders_std": return `market IN (${codes})`;
        case "sale_order": return `UPPER(shop_label) IN (${codes})`;
        case "order_items":
            return `shop_id IN (SELECT DISTINCT shop_id FROM sale_order WHERE UPPER(shop_label) IN (${codes}))`;
        case "vw_fb_ads_std":
        case "vw_ad_windows":
            return `${sqlCampaignMarketKey("campaign_name")} IN (${sqlList(a.markets)})`;
        default: return null;
    }
}

/**
 * Che chuỗi '…' và chú thích -- bằng ký hiệu \u0000N\u0000 để việc thay bảng và soát câu chỉ chạy
 * trên phần CODE. Trả null khi câu có thứ máy tách không chắc bằng Postgres: dấu " (tên trong nháy
 * kép là TÊN BẢNG ở Postgres, không phải chuỗi), $ (chuỗi $$…$$), gạch ngược và E'…' (chuỗi có ký tự
 * thoát), U& (tên / chuỗi mã unicode), chú thích khối mở bằng "/" + "*" (lồng nhau được), nháy không đóng. Tách lệch
 * Postgres là kẽ hở: một đoạn code chạy thật mà máy tưởng là chuỗi thì không bị soát.
 */
function maskStringLiterals(sql: string): { code: string; chuoi: string[] } | null {
    if (/["$\\\u0000]|\/\*|\bU&|\b[eE]'/.test(sql)) return null;
    const literals: string[] = [];
    const code = sql.replace(/'(?:[^']|'')*'|--[^\n]*/g, (m) => {
        literals.push(m);
        return ` \u0000${literals.length - 1}\u0000 `;
    });
    if (/'/.test(code)) return null;     // nháy không đóng
    return { code, chuoi: literals };
}

/**
 * `bangKhac`: tên MỌI bảng / view khác trong database (route lấy danh sách lúc chạy) — câu nhắc tới
 * bất kỳ cái nào là từ chối, kể cả bảng không có số tiền: soát theo danh sách đóng chứ không đoán.
 */
export function scopeQuery(
    sql: string, a: Access, otherTables: string[] = [],
): { ok: true; sql: string } | { ok: false; error: string } {
    if (seesAllMarkets(a)) return { ok: true, sql };
    const reject = (reason: string) => ({ ok: false as const, error: `Câu truy vấn có ${reason} — không cho phép với tài khoản xem một phần nước` });
    if (/__T\d+__/.test(sql)) return reject("ký hiệu __T…__");
    const che = maskStringLiterals(sql);
    if (!che) return reject("dấu \", $, gạch ngược, chuỗi E'…' / U&, chú thích khối hoặc dấu nháy không đóng");
    // Soát TRƯỚC khi thay bảng: thay xong thì "db.public.sale_order" chỉ còn "db. (câu con)".
    const THREE_PART_NAME = /\b[A-Za-z_]\w*\s*\.\s*[A-Za-z_]\w*\s*\.\s*[A-Za-z_]\w*\b(?!\s*\()/;
    if (THREE_PART_NAME.test(che.code)) return reject("đường dẫn bảng 3 phần");

    const replacements: string[] = [];
    let error: string | null = null;
    // Tên bảng của dashboard, có hoặc không có tiền tố schema "public." — mọi chỗ nó xuất hiện trong code.
    const re = new RegExp(`(?:\\bpublic\\s*\\.\\s*)?\\b(${[...FILTERABLE_TABLES, "vw_attribution_quality", "fb_ads_data", "fb_adset_data"].join("|")})\\b`, "gi");
    const withPlaceholders = che.code.replace(re, (_m, table: string) => {
        const b = table.toLowerCase();
        const dk = marketFilterFor(b, a);
        if (!dk) { error = error || `Bảng ${b} gộp số mọi nước — tài khoản chỉ xem một phần nước không đọc được`; return " "; }
        replacements.push(`(SELECT * FROM ${b} WHERE ${dk})`);
        return ` __T${replacements.length - 1}__ `;
    });
    if (error) return { ok: false, error: error };
    if (!replacements.length) return { ok: false, error: "Câu truy vấn không đọc bảng nào của dashboard" };

    // Phần code còn lại không được có đường nào khác tới dữ liệu.
    const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&");
    const khac = otherTables.map((b) => b.toLowerCase()).filter((b) => b && !FILTERABLE_TABLES.includes(b));
    const forbidden: [RegExp, string][] = [
        [/\bpg_\w*/i, "bảng / hàm hệ thống pg_…"],
        [/\binformation_schema\b/i, "information_schema"],
        // Hàm chạy một câu SQL nằm trong chuỗi — chuỗi đã bị che nên câu bên trong không được thay bảng.
        [/\b(\w*_to_xml\w*|xmlschema\w*|ts_stat|ts_rewrite|set_config|dblink\w*|lo_\w+)\s*\(/i, "hàm chạy câu SQL / đổi cấu hình"],
        [/\bpublic\s*\./i, "schema public."],
        ...khac.map((b): [RegExp, string] => [new RegExp(`\\b${esc(b)}\\b`, "i"), `bảng ${b}`]),
    ];
    for (const [r, label] of forbidden) if (r.test(withPlaceholders)) return reject(label);

    const finalSql = withPlaceholders
        .replace(/ __T(\d+)__ /g, (_m, i: string) => ` ${replacements[Number(i)]} `)
        .replace(/ \u0000(\d+)\u0000 /g, (_m, i: string) => che.chuoi[Number(i)]);
    return { ok: true, sql: finalSql };
}
