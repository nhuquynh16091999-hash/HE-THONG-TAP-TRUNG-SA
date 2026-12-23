// ═══════════════════════════════════════════════════════════════════
// TALPHA — loader rule chung phía TypeScript (server-side only).
// Nguồn data DUY NHẤT: config/talpha_rules.json ở gốc repo (xem config-path.ts).
// Sửa rule = sửa JSON, KHÔNG sửa file này.
// Golden-test 29/07: các hàm này ≡ format_all.py trên 502 campaign + 18 tên POS thật.
// ═══════════════════════════════════════════════════════════════════
import fs from "fs";
import { RULES_JSON, MARKET_OVERRIDES_TEST_FILE, STAFF_DIRECTORY_TEST_FILE } from "./config-path";
import { getStartupData } from "./startup-data";
import { applyMarketOverrides, resolveSameAs, type OverridesFile } from "./market-config";
import { applyStaffDirectory, normPosName, type StaffDoc } from "./staff-directory";
import type { PhoneRule } from "./whatsapp";
import type { MarketInfo, MarketStatus, ProductCost, Rules } from "./rules-types";

/** Thị trường nhập ở /admin → Thị trường: bảng market_overrides (15/11/2026 — trước đó file
 *  data/thi_truong.json). Chưa ai nhập = null. Kho lỗi thì KÊU và dùng bản gốc — không làm sập cả
 *  dashboard. TALPHA_MARKET_OVERRIDES_FILE (chỉ test) trỏ vào một FILE phủ thay cho bảng. */
function loadStartupOverrides(): OverridesFile | null {
    const overrideFile = MARKET_OVERRIDES_TEST_FILE();
    if (overrideFile) {
        if (!fs.existsSync(overrideFile)) return null;
        try { return JSON.parse(fs.readFileSync(overrideFile, "utf-8")); }
        catch (e) { console.error(`rules: ${overrideFile} hỏng định dạng — bỏ qua thị trường nhập trên trang:`, e); return null; }
    }
    if (!process.env.DATABASE_URL) return null;
    // Bảng market_overrides được nạp SẴN (bất đồng bộ) ở instrumentation.ts → primeStartupData(), trước
    // khi server nhận request. Chưa nạp mà đã tới đây là có module đọc luật bị nạp quá sớm — KÊU to, vì
    // chạy tiếp bằng luật gốc là số của nước sửa trên /admin → Thị trường sai mà không ai biết.
    const startup = getStartupData();
    if (!startup) {
        if (process.env.NEXT_PHASE !== "phase-production-build") {
            console.error("rules: nạp TRƯỚC primeStartupData() — chạy bằng luật gốc, THIẾU thị trường nhập trên trang");
        }
        return null;
    }
    return startup.marketOverrides as OverridesFile | null;
}

/** Phần phủ đã nạp lúc khởi động — market-store.ts so với kho để biết luật đang chạy đã cũ chưa. */
export const STARTUP_OVERRIDES: OverridesFile | null = loadStartupOverrides();

/** Danh bạ nhân sự nhập ở /admin → Nhân sự (kho `staff_directory`, 23/12/2026) — nạp cùng lượt với thị trường.
 *  TALPHA_STAFF_DIRECTORY_FILE (chỉ test) trỏ vào một FILE danh bạ; đang test bằng file phủ thị trường mà không
 *  đặt biến này = không có danh bạ. */
function loadStartupStaff(): StaffDoc | null {
    const staffFile = STAFF_DIRECTORY_TEST_FILE();
    if (staffFile) {
        if (!fs.existsSync(staffFile)) return null;
        try { return JSON.parse(fs.readFileSync(staffFile, "utf-8")); }
        catch (e) { console.error(`rules: ${staffFile} hỏng định dạng — bỏ qua danh bạ nhân sự nhập trên trang:`, e); return null; }
    }
    if (MARKET_OVERRIDES_TEST_FILE() || !process.env.DATABASE_URL) return null;
    return (getStartupData()?.staffDirectory as StaffDoc | null | undefined) ?? null;   // chưa nạp: loadStartupOverrides đã kêu
}

/** Danh bạ đã nạp lúc khởi động — staff-store.ts so với kho để biết luật đang chạy đã cũ chưa. */
export const STARTUP_STAFF: StaffDoc | null = loadStartupStaff();

/** Luật gốc (talpha_rules.json) ĐÃ phủ thị trường nhập trên trang, rồi danh bạ nhân sự nhập trên trang — mọi thứ
 *  bên dưới sinh từ đây. Đọc một lần lúc khởi động: lưu thị trường / nhân sự trên trang xong thì dashboard tự
 *  khởi động lại. Khối "mượn" (same_as — UAE LDP mượn phí ship, vận đơn, giá vốn của UAE) được nối ngay ở đây
 *  nên mọi nơi đọc RULES thấy khối đầy đủ, không phải tự lần theo. */
export const RULES: Rules = resolveSameAs(applyStaffDirectory(
    applyMarketOverrides(JSON.parse(fs.readFileSync(RULES_JSON(), "utf-8")), STARTUP_OVERRIDES), STARTUP_STAFF));

// ── Tỷ giá & thị trường ──
// Nước sắp chạy có tỷ giá null → 0 ở đây: doanh thu của nó
// ra 0 chứ KHÔNG bị nhân với một tỷ giá đoán. Nước đang bán thiếu tỷ giá thì test chặn.
const isPositive = (v: unknown): v is number => typeof v === "number" && v > 0;
const MARKET_ENTRIES = Object.entries(RULES.markets).filter(([, v]) => v && typeof v === "object") as [string, MarketInfo][];
export const EXCHANGE_RATES: Record<string, number> = Object.fromEntries(
    MARKET_ENTRIES.map(([m, v]) => [m, isPositive(v.rate_vnd) ? v.rate_vnd : 0]));
/** Khoá nước ("Japan") mà Meta KHÔNG báo số tin nhắn — luật bảo vệ thông tin liên lạc của Nhật
 *  (09/10/2026). Số mess của camp nước đó lấy ở Pancake (lib/talpha/pancake-api.ts) hoặc bản số
 *  vòng ghi Sheet (lib/talpha/market-monthly-report.ts), không lấy Meta (luôn 0). */
export const MESS_PANCAKE: string[] = MARKET_ENTRIES.filter(([, v]) => v.mess_source === "pancake").map(([k]) => k);
export const SHOP2MKT: Record<string, string> = Object.fromEntries(
    MARKET_ENTRIES.map(([m, v]) => [v.shop_label, m]));
/**
 * Nước đã tắt (khoá "Taiwan"…): KHÔNG gọi POS sống (Kho, Ads Command Center), không hiện ở Sổ đơn,
 * vận đơn, trang khoá. Vẫn giữ trong EXCHANGE_RATES / MONEY_DIV / SHOP2MKT — báo cáo những ngày
 * nước đó còn chạy phải ra đúng số, và Tiền COD về còn thu nốt tiền đơn cũ.
 */
export const DISABLED_MARKETS: ReadonlySet<string> = new Set(
    MARKET_ENTRIES.filter(([, v]) => v.status === "disabled").map(([k]) => k));
/** Nước ĐANG BÁN — chỉ những nước này được gọi POS sống. Nước sắp chạy có thể đã khai shop (thêm ở
 *  /admin → Thị trường) nhưng chưa bán, thường chưa có key: gọi là chờ timeout mỗi lần mở tab Kho. */
export const ACTIVE_MARKETS: ReadonlySet<string> = new Set(
    MARKET_ENTRIES.filter(([, v]) => (v.status || "active") === "active").map(([k]) => k));

/** Shop POS của mọi nước có shop_id (kể cả nước đã tắt — nơi gọi tự lọc MARKET_DA_TAT).
 *  CÙNG luật với pos_shops_from_markets bên Python: key nằm ở biến TALPHA_POSCAKE_<mã shop>_KEY.
 *  Trước 04/11/2026 danh sách này đọc ở talpha.yaml → poscake.shops, trùng từng dòng với markets —
 *  nước thêm trên trang không có trong yaml, nên nay chỉ còn một nguồn là markets. */
export type ShopPos = { name: string; label: string; shop_id: string; api_url: string; bien_key: string };
export const POS_API_URL = "https://pos.pages.fm/api/v1";
export const SHOP_POS: ShopPos[] = MARKET_ENTRIES
    .filter(([, v]) => v.shop_label && String(v.shop_id || "").trim())
    .map(([name, v]) => ({
        name,
        label: v.shop_label,
        shop_id: String(v.shop_id).trim(),
        api_url: POS_API_URL,
        bien_key: `TALPHA_POSCAKE_${v.shop_label}_KEY`,
    }));

// ── X13: số chia đưa tiền thô của POS về ĐƠN VỊ TIỀN THẬT của shop ──
// 6 shop GCC nhập giá kiểu minor units (cod=9900 ⇒ 99,00 SAR) → 100; shop Đài nhập
// NGUYÊN TWD (cod=950 ⇒ 950 TWD, verify bằng POS API 20/08) → 1. Trước 20/08 mọi chỗ
// gõ thẳng `/100` ⇒ tiền Đài tụt đúng 100 lần trên cả Sheet lẫn dashboard mà không có
// cảnh báo nào. Dùng posMoneyDivisor(), ĐỪNG gõ 100.
// Nước sắp chạy chưa đo số chia (null) → 1: chưa có đơn nào để chia.
export const MONEY_DIV: Record<string, number> = Object.fromEntries(
    MARKET_ENTRIES.flatMap(([m, v]) => {
        const d = isPositive(v.pos_money_divisor) ? v.pos_money_divisor : 1;
        return [[m, d] as [string, number], [v.shop_label, d] as [string, number]];
    }));

/** Số chia tiền POS theo shop_label HOẶC tên market; shop lạ → 100 (mặc định minor units). */
export function posMoneyDivisor(marketOrShopLabel?: string | null): number {
    return MONEY_DIV[marketOrShopLabel || ""] || 100;
}
export const CAMP_MARKETS: Record<string, string> = Object.fromEntries(
    RULES.camp_market_tokens.map((t) => [t, RULES.market_aliases[t]]));
/** Mã nước CHỈ nhận ở ô ĐẦU tên camp (11/11/2026, mở Việt Nam): "VN" còn là tệp khách người Việt
 *  ở Đài — camp kiểu cũ "THUONG/VN/…" không được tính về Việt Nam. ≡ is_market_token bên talpha_rules.py. */
export const CAMP_MARKETS_FIRST_SEGMENT: string[] = ((RULES as unknown as { camp_market_tokens_first_segment?: string[] })
    .camp_market_tokens_first_segment || []).map((t) => String(t).toUpperCase());
const FIRST_SEGMENT_ONLY = new Set(CAMP_MARKETS_FIRST_SEGMENT);
/** Ô thứ i của tên camp có phải mã nước không. */
export function isMarketToken(s: string | null | undefined, i: number): boolean {
    const u = String(s || "").trim().toUpperCase();
    return u in CAMP_MARKETS && (i === 0 || !FIRST_SEGMENT_ONLY.has(u));
}
/** Vị trí ô nước trong tên camp đã tách theo "/" (-1 = không có). */
export const marketTokenIndex = (p: string[]) => p.findIndex((s, i) => isMarketToken(s, i));
export const MARKET_CANON: Record<string, string> = Object.fromEntries(
    Object.entries(RULES.market_aliases).filter(([k]) => !k.startsWith("_")));
export const DISPLAY: Record<string, string> = Object.fromEntries(
    Object.entries(RULES.marketers).map(([k, v]) => [k, v.display]));

/** Nước dành cho campaign KHÔNG ghi nước (tên cũ) — Sỹ Anh chốt 15/09/2026: tính về Đài. */
export const PRIMARY_MARKET: string | null = (RULES as unknown as { primary_market?: string }).primary_market || null;

export type MarketSource = "o_dau" | "o_khac" | "mac_dinh";
/**
 * Tên campaign → nước + nguồn. Cùng luật với campaign_market() bên talpha_rules.py:
 * 'o_dau' ô đầu là nước (đúng chuẩn) · 'o_khac' nước ở ô khác (tên kiểu cũ) ·
 * 'mac_dinh' không ghi nước → PRIMARY_MARKET, và phải được liệt kê ra để sửa tên.
 */
export function campaignMarket(cn?: string | null): { market: string | null; source: MarketSource } {
    const p = String(cn || "").split("/").map((x) => x.trim());
    for (let i = 0; i < p.length; i++) {
        const m = isMarketToken(p[i], i) ? CAMP_MARKETS[p[i].toUpperCase()] : null;
        if (m) return { market: m, source: i === 0 ? "o_dau" : "o_khac" };
    }
    return { market: PRIMARY_MARKET, source: "mac_dinh" };
}

/** Thông tin ba nước cho giao diện (client không đọc được file config). */
export type MarketPublic = {
    key: string; code: string; display: string; currency: string; symbol: string;
    rate_vnd: number; status: MarketStatus; tokens: string[];
};
export const MARKETS_PUBLIC: { primary: string | null; markets: MarketPublic[] } = {
    primary: PRIMARY_MARKET,
    markets: MARKET_ENTRIES.map(([key, v]) => ({
        key,
        code: v.shop_label,
        display: v.display || key,
        currency: v.currency,
        symbol: v.currency_symbol || v.currency,
        rate_vnd: isPositive(v.rate_vnd) ? v.rate_vnd : 0,
        status: v.status || "active",
        tokens: RULES.camp_market_tokens.filter((t) => RULES.market_aliases[t] === key),
    })),
};

// ── Luật số điện thoại từng nước → nút WhatsApp (lib/talpha/whatsapp.ts) ──
// Khoá = mã nước của shop (TW, SG, AE). CHỈ nước bật phone.whatsapp = true (Sỹ Anh chốt
// 29/09/2026: chỉ UAE; Saudi từ 01/12, Nhật từ 19/12/2026). Nước không có khoá ở đây thì không dựng link, nút không hiện.
export const PHONE_RULES: Record<string, PhoneRule> = Object.fromEntries(
    MARKET_ENTRIES
        .filter(([, v]) => v.phone?.whatsapp === true && /^\d{1,4}$/.test(String(v.phone.cc)) && Number(v.phone.national_len) > 0)
        .map(([, v]) => [v.shop_label, {
            cc: String(v.phone!.cc), national_len: Number(v.phone!.national_len),
            ...(v.phone!.trunk ? { trunk: String(v.phone!.trunk) } : {}),
            ...(v.phone!.mobile ? { mobile: String(v.phone!.mobile) } : {}),
            ...(v.phone!.wa_style === "jp" ? { wa_style: "jp" as const } : {}),
        }]),
);

// ── KPI doanh số theo tháng ──
// Khoá "YYYY-MM" → VND. Nguồn: khối `targets` trong talpha_rules.json (chép từ
// KH_Q3Q4_2026_Team_Ads.xlsx, CEO chốt). Tháng không khai = không có KPI, phía
// dashboard phải ẩn thanh tiến độ chứ KHÔNG được suy ra từ tháng khác.
// Đo trên doanh số bán được (đơn đã chốt) — cùng cột doanh số của file TỔNG TEAM.
export const MONTHLY_REVENUE_TARGETS: Record<string, number> = Object.fromEntries(
    Object.entries(RULES.targets?.monthly_revenue_vnd ?? {})
        .filter((e): e is [string, number] => /^\d{4}-\d{2}$/.test(e[0]) && typeof e[1] === "number" && e[1] > 0));

// ── Mốc gốc của báo cáo số ──
// "YYYY-MM-DD" — ngày trước mốc chưa đủ dữ liệu, các tab báo cáo không tính (xem
// _report_start_note). null = không chặn.
export const REPORT_START_DATE: string | null =
    /^\d{4}-\d{2}-\d{2}$/.test(RULES.report_start_date || "") ? RULES.report_start_date! : null;

// ID file "TỔNG TEAM THÁNG n" theo tháng "YYYY-MM" — bot Zalo và tab Tổng quan đọc số từ đây.
export const GRAND_SHEET_BY_MONTH: Record<string, string> = Object.fromEntries(
    Object.entries(RULES.report_sheets?.grand_by_month ?? {}).filter(([k]) => !k.startsWith("_")));

// ── Gán marketer: 3 hàm chuẩn (≡ Python talpha_rules) ──
const CAMP_TOKENS = Object.fromEntries(
    Object.entries(RULES.camp_marketer_tokens).filter(([k]) => !k.startsWith("_")));

/** Segment campaign NGAY SAU thị trường → key marketer (exact-token). Chuẩn Unicode NFC trước khi tra (23/12/2026):
 *  mã trong luật và danh bạ /admin → Nhân sự đều là NFC. ≡ norm_nv (talpha_rules.py). */
export function normCampMarketer(s?: string | null): string | null {
    if (!s) return null;
    const u = s.normalize("NFC").trim().toUpperCase().replace(/\./g, "").replace(/ /g, "");
    return CAMP_TOKENS[u] || null;
}

// Tên TÀI KHOẢN POS đã khai (khớp NGUYÊN tên) → khoá người — khai ở /admin → Nhân sự (pos_account_names,
// 23/12/2026), tra TRƯỚC luật chữ: 'Huong Huong' là Hường chứ không dính chữ 'THUONG', 'Tô Lâm' của một bạn sale
// không rơi vào luật 'LÂM' của Lộc.
const POS_ACCOUNTS = new Map<string, string>(
    Object.entries(RULES.pos_account_names || {}).filter(([k]) => !k.startsWith("_")));

/** Tên marketer tag trong POS ($.name) → key marketer; null = không tính cho ai ở bậc tag (ngoài team, hoặc tài
 *  khoản đã khai của người CHỈ làm sale). ≡ norm_pos_nv (talpha_rules.py). */
export function normPosMarketer(name?: string | null): string | null {
    if (!name) return null;
    const account = POS_ACCOUNTS.get(normPosName(String(name)));
    if (account !== undefined) return Object.prototype.hasOwnProperty.call(RULES.marketers, account) ? account : null;
    const u = String(name).toUpperCase();
    for (const r of RULES.pos_marketer_rules) if (u.includes(r.contains)) return r.key;
    return null;
}

// ═══ AI ĐƯỢC TÍNH SỐ — ≡ credited_marketer bên talpha_rules.py và creditedMarketer bên ops/zalo-alerts/rules.js ═══
// Người đã ngừng chạy (marketers.*.inactive_from — Thương từ 01/10/2026): từ ngày đó số mang tên họ tính cho
// người CẦM nước (markets.*.owner). Chạy lấn nước của team khác → người cầm nước, CHỈ với số tới hết
// cross_market_credit.until (19/12/2026: từ tháng 12 ai chạy nước nào số giữ tên người đó).
type TeamMembers = { markets?: string[]; members?: string[] };
const CROSS_MARKET_CREDIT_UNTIL: string = RULES.cross_market_credit?.until || "";
const PERSON_MARKETS: Record<string, Set<string>> = {};
for (const [teamKey, t] of Object.entries(
    (RULES as unknown as { access?: { teams?: Record<string, TeamMembers | string> } }).access?.teams || {})) {
    if (teamKey.startsWith("_") || !t || typeof t !== "object") continue;
    for (const member of t.members || []) {
        const own = (PERSON_MARKETS[member] = PERSON_MARKETS[member] || new Set<string>());
        for (const m of t.markets || []) own.add(m);
    }
}
export const MARKET_OWNER: Record<string, string> = Object.fromEntries(
    MARKET_ENTRIES.filter(([, v]) => v.owner).map(([m, v]) => [m, v.owner as string]));
/** {key người: ngày ngừng chạy "YYYY-MM-DD"} — người có marketers.*.inactive_from. */
export const INACTIVE_SINCE: Record<string, string> = Object.fromEntries(
    Object.entries(RULES.marketers).filter(([, v]) => v && v.inactive_from).map(([k, v]) => [k, v.inactive_from as string]));

/** Người được tính số của (người chạy, nước, ngày "YYYY-MM-DD"). Không truyền ngày = số hiện tại. */
export function creditedMarketer(key: string, marketKey: string | null | undefined, date?: string | null): string {
    const day = date ? String(date).slice(0, 10) : null;
    const market = marketKey || "";
    const since = INACTIVE_SINCE[key];
    if (since && (!day || day >= since)) return MARKET_OWNER[market] || key;
    if (!day || day > CROSS_MARKET_CREDIT_UNTIL) return key;
    const own = PERSON_MARKETS[key];
    if (!own || own.has(market)) return key;
    return MARKET_OWNER[market] || key;
}

// ═══ SALE ═══
// Nguồn chính là người bán gán trên POS (assigning_seller → sale_order.seller_name), Sỹ Anh
// chốt 30/10/2026. Thứ tự, khai trong talpha_rules.json → sale_assignment:
//   (1) bảng gán tay `manual`, khoá là order_uid ('TW-<id>') — để sửa đơn POS gán sai
//   (2) người bán trên POS → khớp tên/biệt danh trong `sales`; không khớp ai thì giữ nguyên
//       tên POS (hiện đúng người, chỉ là chưa khai vào `sales`)
//   (3) page_id của đơn → `by_page`
//   (4) từ khoá trong ô tags của đơn → `by_tag`
// Trượt hết ⇒ SALE_UNASSIGNED. KHÔNG bỏ đơn lặng lẽ, giống rule marketer.
type SaleAssignment = {
    by_tag?: Record<string, string>;
    by_page?: Record<string, string>;
    manual?: Record<string, string>;
    unassigned_label?: string;
};
const SA: SaleAssignment =
    (RULES as unknown as { sale_assignment?: SaleAssignment }).sale_assignment || {};

export const SALES: Record<string, { display: string; full: string; aliases?: string[] }> =
    (RULES as unknown as { sales?: Record<string, { display: string; full: string; aliases?: string[] }> }).sales || {};
export const SALE_DISPLAY: Record<string, string> = Object.fromEntries(
    Object.entries(SALES).map(([k, v]) => [k, v.display || k]));
export const SALE_UNASSIGNED = SA.unassigned_label || "(chưa gán sale)";

const stripAccents = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toUpperCase().trim();

/** Tên người bán trên POS → key trong `sales`; không khớp ai thì trả nguyên tên POS. */
export function saleFromSeller(seller?: string | null): string | null {
    const sellerName = String(seller || "").trim();
    if (!sellerName) return null;
    const u = stripAccents(sellerName);
    for (const [key, v] of Object.entries(SALES)) {
        if (key.startsWith("_")) continue;
        const aliases = [key, v.display, v.full, ...(v.aliases || [])].filter((x) => x && stripAccents(x).length >= 3);
        if (aliases.some((x) => u === stripAccents(x) || u.includes(stripAccents(x)))) return key;
    }
    return sellerName;
}

/** Đơn → key sale (hoặc nguyên tên người bán POS). Trả null khi không gán được (caller dùng SALE_UNASSIGNED). */
export function resolveSale(o: { order_uid?: string | null; seller_name?: string | null; page_id?: string | null; tags?: string | null }): string | null {
    const manual = SA.manual || {};
    if (o.order_uid && manual[o.order_uid]) return manual[o.order_uid];

    const fromPos = saleFromSeller(o.seller_name);
    if (fromPos) return fromPos;

    const byPage = SA.by_page || {};
    if (o.page_id && byPage[String(o.page_id)]) return byPage[String(o.page_id)];

    const byTag = SA.by_tag || {};
    if (o.tags) {
        const u = String(o.tags).toUpperCase();
        for (const [tok, key] of Object.entries(byTag)) {
            if (u.includes(tok.toUpperCase())) return key;
        }
    }
    return null;
}

function hasWordToken(u: string, tok: string): boolean {
    return new RegExp(`(^|[^A-Z])${tok}([^A-Z]|$)`).test(u);
}

/** Quét CẢ TÊN campaign → key marketer (cho cảnh báo/bot — không cần parse segment). */
export function scanCampaignMarketer(name?: string | null): string | null {
    const u = String(name || "").toUpperCase();
    for (const r of RULES.camp_scan_rules) {
        for (const s of r.substrings || []) if (u.includes(s)) return r.key;
        for (const t of r.word_tokens || []) if (hasWordToken(u, t)) return r.key;
        if (r.regex && new RegExp(r.regex).test(u)) return r.key;
    }
    return null;
}

// ── Status GTC ──
export const GTC_CATEGORY = RULES.status.gtc_category;
const GTC_NAMES = new Set(RULES.status.gtc_status_names);
export function isDelivered(statusName?: string | null, statusCategory?: string | null): boolean {
    if (statusCategory) return String(statusCategory).toUpperCase() === GTC_CATEGORY;
    return GTC_NAMES.has(String(statusName || "").toLowerCase());
}

// ── Test campaign ──
const TEST_RE = new RegExp(RULES.test_campaign.pattern);
const NO_TEST = new Set(RULES.test_campaign.exempt_markets);
export function isTestCampaign(cn?: string | null, mkt?: string | null): boolean {
    if (mkt && NO_TEST.has(mkt)) return false;
    return TEST_RE.test(cn || "");
}

export const POS_TIMEZONE = RULES.pos_timezone;
export const PAGE_ID_RE = new RegExp(RULES.page_id_pattern);

// ── Giá vốn theo SKU (E2) — VND/unit, key = product_catalog.sku ──
// POS không trả giá vốn (last_imported_price/avg_price = 0 mọi item) → JSON là nguồn duy nhất.
// Giá vốn khai bằng TỆ từ 08/09/2026 (hàng mua ở Trung Quốc, trả bằng tệ). VND = tệ × cost_rate_rmb_vnd.
// CỐ Ý bỏ qua cost_price_vnd cũ nếu còn sót: đó là giá của hệ thống GCC, cao gấp mấy lần giá thật.
export const COST_RATE_RMB_VND: number = Number((RULES as unknown as { cost_rate_rmb_vnd?: number }).cost_rate_rmb_vnd ?? 3860);
export const PRODUCT_COSTS: Record<string, ProductCost> = Object.fromEntries(
    Object.entries(RULES.products || {})
        .filter(([k, v]) => !k.startsWith("_") && typeof (v as ProductCost).cost_price_rmb === "number" && (v as ProductCost).cost_price_rmb! > 0)
        .map(([k, v]) => {
            const p = v as ProductCost;
            return [k, { ...p, cost_price_vnd: Math.round(p.cost_price_rmb! * COST_RATE_RMB_VND) }];
        })) as Record<string, ProductCost>;

/** Giá vốn 1 unit theo SKU (VND); null = SKU chưa khai giá vốn — KHÔNG coi là 0. */
export function costPriceVnd(sku?: string | null): number | null {
    const e = PRODUCT_COSTS[String(sku || "").trim()];
    return e ? e.cost_price_vnd : null;
}

// ═══════════════════════════════════════════════════════════════════
// GÁN MARKETER — RULE CEO 3 BẬC (Sỹ Anh chốt 23/12/2026, thay luật "tag POS thắng")
//   1. Mã quảng cáo của đơn → chủ campaign (camp CÙNG NƯỚC với shop của đơn)
//   2. Đơn không có mã / mã không ra người → tag marketer trong POS
//   3. "(không gán)"
// Tag POS là tên người THAO TÁC đơn (thường là sale chốt đơn); mã quảng cáo / UTM là dấu vết của chính
// lượt bấm quảng cáo. Tháng 12/2026 shop Saudi có 39 đơn / 44,3tr đến từ camp 'SAUDI LDP/S.ANH/…' mà mang
// tag 'Tô Lâm' (tài khoản của Lộc) → tiền ads đứng tên Sỹ Anh, doanh số đứng tên Lộc.
//
// SỐ theo người của mọi tab lấy từ vòng báo cáo (ops/talpha_reports/report_data.py → _add_orders, đọc qua
// market-monthly-report.ts) — các hàm dưới đây chỉ dựng NHÃN người trên TỪNG ĐƠN (Sổ đơn, vận đơn, đối
// soát COD) và phải cùng thứ tự với vòng báo cáo. Nhãn là người CHẠY camp; bước "người đã ngừng chạy → người
// cầm nước" (credited_marketer) chỉ áp khi cộng số.
// ═══════════════════════════════════════════════════════════════════
export const UNASSIGNED = "(không gán)";
export type AttrSource = "pos_tag" | "ad_id" | "unassigned";

// ═══════════════════════════════════════════════════════════════════
// TỆP KHÁCH — cộng đồng ở Đài Loan mà quảng cáo nhắm tới
//
// Ô thứ hai của tên campaign ghi PHI / INDO / VN / TW. Đây KHÔNG phải nước giao
// hàng: hàng vẫn giao ở Đài, thu TWD, qua 7-Eleven. Đó là các cộng đồng lao động
// nước ngoài đang sống tại Đài.
//
// Đọc nhầm ô này thành thị trường là tưởng công ty bán ở bốn nước khác nhau, rồi
// quy đổi tiền theo bốn tỷ giá — sai từ gốc.
// ═══════════════════════════════════════════════════════════════════
type AudienceCfg = Record<string, { display: string; tokens: string[] }>;

const AUD: AudienceCfg =
    (RULES as unknown as { audiences?: AudienceCfg }).audiences || {};

export const AUDIENCE_DISPLAY: Record<string, string> = Object.fromEntries(
    Object.entries(AUD).map(([k, v]) => [k, v.display]));

/** Chuỗi đã chuẩn hoá → key tệp khách. */
const AUDIENCE_TOKENS: Record<string, string> = Object.fromEntries(
    Object.entries(AUD).flatMap(([key, v]) =>
        (v.tokens || []).map((tok) => [tok.toUpperCase().replace(/[\s.]/g, ""), key])));

export function normAudience(s?: string | null): string | null {
    if (!s) return null;
    return AUDIENCE_TOKENS[String(s).trim().toUpperCase().replace(/[\s.]/g, "")] || null;
}

/**
 * campaign_name → key tệp khách.
 *
 * Ô thứ hai theo chuẩn; nếu tên không theo chuẩn thì dò khắp các ô. Không tìm
 * thấy thì trả null — KHÔNG mặc định về tệp nào, vì đoán bừa là số của một tệp
 * chui sang tệp khác mà báo cáo vẫn ra bình thường.
 */
export function parseAudience(cn?: string | null): string | null {
    const p = String(cn || "").split("/").map((x) => x.trim());

    // Ô thị trường và ô marketer bị LOẠI khỏi vòng tìm tệp khách.
    //
    // Vì sao bắt buộc: mã "TW" vừa là thị trường Đài Loan vừa là tệp "người Đài".
    // Với tên kiểu "TW/LOC/PHI/..." mà quét từ trái sang thì ô đầu khớp ngay TW,
    // và MỌI campaign đều bị gán tệp "người Đài" — kể cả những cái ghi rõ PHI hay
    // INDO. Không lỗi, không cảnh báo, chỉ có toàn bộ bảng tệp khách sai.
    const marketIdx = marketTokenIndex(p);
    const marketerIdx = p.findIndex((s) => normCampMarketer(s) !== null);

    for (let i = 0; i < p.length; i++) {
        if (i === marketIdx || i === marketerIdx) continue;
        const a = normAudience(p[i]);
        if (a) return a;
    }
    return null;
}

// ── MÃ SẢN PHẨM trong tên campaign: parseProductCode / isProductTesting là hàm thuần, nằm ở
//    rules-product-code.ts (không phụ thuộc RULES). ──
export { parseProductCode, isProductTesting } from "./rules-product-code";

/** Mã SKU đã khai giá vốn trong talpha_rules.json → products. */
export const PRODUCT_CODES: ReadonlySet<string> = new Set(
    Object.keys((RULES as unknown as { products?: Record<string, unknown> }).products || {})
        .filter((k) => !k.startsWith("_")));

export function productName(code?: string | null): string | null {
    if (!code) return null;
    const p = (RULES as unknown as { products?: Record<string, { name?: string }> }).products || {};
    return p[code]?.name || null;
}

/** Mã có trong tên campaign nhưng CHƯA khai giá vốn — lãi gộp của nó sẽ ảo cao. */
export function isUnknownProduct(code?: string | null): boolean {
    return !!code && !PRODUCT_CODES.has(code);
}

/** campaign_name → [thị trường, key marketer]; quy ước '… / <Thị trường> / <Marketer> / …'. */
export function parseCampaign(cn?: string | null): [string | null, string | null] {
    const p = String(cn || "").split("/").map((x) => x.trim());
    const mi = marketTokenIndex(p);
    // Không thấy mã nước nào thì tính về PRIMARY_MARKET (tên cũ, Sỹ Anh chốt 15/09/2026).
    // Có Singapore, UAE rồi thì campaign mới BẮT BUỘC ghi nước ở ô đầu — campaignMarket()
    // trả nguồn 'mac_dinh' để nơi hiển thị liệt kê những tên cần sửa.
    const market = campaignMarket(cn).market;

    // Ba cách tìm marketer, thử lần lượt. Đội đặt tên campaign theo hai quy ước
    // khác nhau qua các thời kỳ, và chỉ nhận một quy ước là mất hết số của quy
    // ước kia — đo trên dữ liệu thật: 40,1/45,6 triệu (88% chi tiêu) rơi vào ô
    // "không nhận ra chủ" chỉ vì luật cũ chỉ biết quy ước cũ.

    // 1. Quy ước CŨ: "… / Thị trường / Marketer / …" — marketer đứng SAU thị trường.
    if (mi >= 0 && mi + 1 < p.length) {
        const after = normCampMarketer(p[mi + 1]);
        if (after) return [market, after];
    }

    // 2. Quy ước MỚI (đang dùng): "Marketer / Thị trường / SP / Trang / Ngày"
    //    — marketer đứng ĐẦU.
    if (p.length) {
        const first = normCampMarketer(p[0]);
        if (first) return [market, first];
    }

    // 3. Không theo quy ước nào: quét cả tên. Thà bắt được người ở vị trí lạ còn
    //    hơn ném cả campaign vào ô "không nhận ra chủ".
    return [market, scanCampaignMarketer(cn)];
}

/** [{ad_id, campaign_name}] → {ad_id: key marketer} — bảng tra chủ camp theo mã quảng cáo (BẬC 1). */
export function buildAdidOwner(rows: { ad_id?: string | number | null; campaign_name?: string | null }[]): Record<string, string> {
    const out: Record<string, string> = {};
    for (const r of rows) {
        if (r.ad_id === null || r.ad_id === undefined || r.ad_id === "") continue;
        const [, nv] = parseCampaign(r.campaign_name);
        if (nv) out[String(r.ad_id)] = nv;
    }
    return out;
}

/**
 * [{ad_id, campaign_name}] → {ad_id: key thị trường của camp} — đi cùng buildAdidOwner. Mã quảng cáo chỉ được
 * tin khi camp CÙNG NƯỚC với shop của đơn (17/09/2026: đơn Đài #381 mang quảng cáo của camp Singapore của Lộc →
 * Lộc ngày 15/09 ra 3 đơn, POS 2). Vòng báo cáo so đúng như vậy (`ad_same_market`).
 */
export function buildAdidMarket(rows: { ad_id?: string | number | null; campaign_name?: string | null }[]): Record<string, string> {
    const out: Record<string, string> = {};
    for (const r of rows) {
        if (r.ad_id === null || r.ad_id === undefined || r.ad_id === "") continue;
        const market = campaignMarket(r.campaign_name).market;
        if (market) out[String(r.ad_id)] = market;
    }
    return out;
}

/** Nước của đơn (key thị trường, vd "Saudi") + bảng tra nước của từng mã quảng cáo (buildAdidMarket). */
export type AdMarketCheck = { market: string | null | undefined; adidMarket: Record<string, string> };

/** Chủ camp của MỘT mã quảng cáo — null khi không có mã, mã không ra người, hoặc camp khác nước với đơn. */
function adOwnerOf(
    id: string | number | null | undefined,
    adidOwner: Record<string, string>,
    check?: AdMarketCheck,
): string | null {
    if (id === null || id === undefined || id === "") return null;
    const k = String(id);
    const owner = adidOwner[k];
    if (!owner) return null;
    if (check?.market && check.adidMarket[k] && check.adidMarket[k] !== check.market) return null;
    return owner;
}

/**
 * Tên người phụ trách hiện ở Sổ đơn / Theo dõi vận đơn của nước đọc đơn THẲNG từ POS (UAE, UAE LDP,
 * Việt Nam, Saudi). Cùng rule 3 bậc với vòng báo cáo (23/12/2026): chủ quảng cáo tra theo mã (quảng cáo hoặc
 * nhóm quảng cáo) → ô marketer trong TÊN CAMP ghi ở UTM (đơn LANDING PAGE, 27/11/2026: mã không tra ra chủ vì
 * TKQC token không đọc được — chỉ khi tên đó đúng chuẩn, ô đầu là nước) → tag POS. Shop landing UAE: 35/46 đơn
 * không có tag POS, trước đây cột này ghi "unknown". null = không bậc nào ra người (nơi gọi tự xử lý).
 * `check` (nước của đơn): có thì mã / tên camp nước KHÁC không được tính.
 */
export function posOrderMarketerDisplay(
    posMarketer: string | null | undefined,
    adIds: (string | number | null | undefined)[],
    utmCampaign: string | null | undefined,
    adidOwner: Record<string, string>,
    check?: AdMarketCheck,
): string | null {
    const show = (key: string) => DISPLAY[key] || key;
    for (const id of adIds) {
        const owner = adOwnerOf(id, adidOwner, check);
        if (owner) return show(owner);
    }
    const name = String(utmCampaign || "");
    if (name.includes("/")) {
        const cm = campaignMarket(name);
        if (cm.source === "o_dau" && (!check?.market || cm.market === check.market)) {
            const [, nv] = parseCampaign(name);
            if (nv) return show(nv);
        }
    }
    const tagged = normPosMarketer(posMarketer);
    return tagged ? show(tagged) : null;
}

/**
 * Gán 1 đơn về marketer theo rule CEO 3 bậc: chủ camp của mã quảng cáo → tag POS → "(không gán)".
 * `check` (nước của đơn + bảng nước của mã): có thì mã quảng cáo của camp nước KHÁC coi như không có.
 */
export function attributeOrder(
    posMarketer?: string | null,
    adId?: string | number | null,
    adidOwner?: Record<string, string>,
    check?: AdMarketCheck,
): { key: string; source: AttrSource } {
    // Mã quảng cáo là dấu vết của chính lượt bấm → chủ camp thắng tag POS (tag = người thao tác đơn).
    const owner = adidOwner ? adOwnerOf(adId, adidOwner, check) : null;
    if (owner) return { key: owner, source: "ad_id" };
    const tagged = normPosMarketer(posMarketer);
    if (tagged) return { key: tagged, source: "pos_tag" };
    return { key: UNASSIGNED, source: "unassigned" };
}
