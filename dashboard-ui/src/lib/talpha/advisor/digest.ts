// BẢN TÓM SỐ cho Quân sư — THUẦN: gom JSON của các route dashboard (đúng các nguồn bộ cảnh báo rủi ro đọc) + cảnh báo đang
// mở thành một bản gọn để AI đọc. Không tự tính lại số bán / số giao: chỉ chép số các màn đang hiện và chia tỉ lệ.
// Không có tên khách, SĐT, địa chỉ — chỉ số gộp theo nước / người chạy / sản phẩm.
//
// MỖI NHÓM SỐ PHẢI NÓI KỲ CỦA NÓ NGAY Ở TÊN KHOÁ (23/12/2026): bản AI thật đầu tiên viết doanh số 7 NGÀY của một mã hàng
// thành "mỗi ngày" (sai gấp 7 lần) vì khoá `san_pham` không ghi kỳ. Thêm số mới vào bản tóm thì đặt tên khoá có kỳ, ghi
// ngày cụ thể vào `ky` nếu là kỳ mới, và giải thích trong lời nhắc (`brief.ts`). Phần trăm AI hay nhắc thì tính sẵn ở đây.
import { sourceWindows } from "../risk/sources-plan";
import type { MarketRef, Sources } from "../risk/types";

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) > 0 || Number(v) < 0 ? Number(v) : 0);
const round = (v: number, d = 0) => Math.round(v * 10 ** d) / 10 ** d;
const ratio = (a: number, b: number): number | null => (b > 0 ? round(a / b, 3) : null);
/** Thay đổi so với kỳ trước: -0,29 = giảm 29%, 1,7 = tăng 170%; null khi kỳ trước không có số. */
const change = (now: number, was: number): number | null => (was > 0 ? round(now / was - 1, 3) : null);

export type DigestCell = { ads: number; don: number; doanh_so: number };
export type DigestMarket = {
    code: string; ten: string;
    bay_ngay: DigestCell; bay_ngay_truoc: DigestCell;
    /** Doanh số `bay_ngay` so với `bay_ngay_truoc` (xem `change`). */
    thay_doi_doanh_so: number | null;
    /** Tỷ lệ giao thành công thường lệ của nước (0–1), null khi chưa có. */
    ty_le_giao: number | null;
    /** ads ÷ doanh thu giao được ước tính (doanh số chốt × tỷ lệ giao). */
    ads_tren_doanh_thu_giao: number | null;
    thang: { don: number; doanh_so: number; ads: number; loi_nhuan_du_kien: number; loi_nhuan_toi_thieu: number } | null;
    /** Sản phẩm đang chạy — số của ĐÚNG kỳ `bay_ngay` (tổng 7 ngày, không phải mỗi ngày). */
    san_pham_7_ngay: { ten: string; ads: number; don: number; doanh_so: number; ads_tren_doanh_so: number | null }[];
};
export type DigestPeriod = { tu: string; den: string };
export type DigestAlert = { muc: string; nuoc: string | null; tieu_de: string; chi_tiet: string; viec_nen_lam: string; tien: number | null; man: string | null };
export type Digest = {
    ngay: string;
    /** Ngày cụ thể của từng kỳ — đúng các mốc bộ quét dùng để đọc số (`sourceWindows`). `thang` = cộng dồn tới hôm nay. */
    ky: { bay_ngay: DigestPeriod; bay_ngay_truoc: DigestPeriod; thang: DigestPeriod };
    thang: { ngay_thu: number; so_ngay: number; doanh_so: number; don: number; ads: number; kpi_doanh_so: number | null; loi_nhuan_du_kien: number | null };
    ca_team: { bay_ngay: DigestCell; bay_ngay_truoc: DigestCell; thay_doi_doanh_so: number | null };
    nuoc: DigestMarket[];
    /** Từng người chạy quảng cáo — số của kỳ `bay_ngay` (tổng 7 ngày). */
    nguoi_chay_7_ngay: (DigestCell & { ten: string; ads_tren_doanh_so: number | null })[];
    canh_bao: DigestAlert[];
    canh_bao_tong: { nguy_cap: number; can_xu_ly: number; theo_doi: number };
    nguon_thieu: string[];
};

export type OpenAlert = {
    severity: string; market: string | null; title: string; detail: string; action: string; money_vnd: number | null; tab: string | null;
};

const cell = (r: any): DigestCell => ({ ads: round(num(r?.ads)), don: num(r?.don), doanh_so: round(num(r?.doanh_so)) });
const SEVERITY_VN: Record<string, string> = { critical: "nguy cấp", warning: "cần xử lý", info: "theo dõi" };
const RANK: Record<string, number> = { critical: 3, warning: 2, info: 1 };

/** Các nguồn bản tóm cần — tập con của `risk/sources-plan.ts` (cùng khoá). */
export const DIGEST_SOURCES = ["sheet7", "sheetPrev7", "sheetMonth", "pnl7", "income", "targets"];
export const digestSourceKeys = (markets: MarketRef[]) => [...DIGEST_SOURCES, ...markets.map((m) => `delivery7_${m.code}`)];

export function buildDigest(src: Sources, alerts: OpenAlert[], today: string, markets: MarketRef[], maxAlerts = 30): Digest {
    const body = (k: string) => (src[k]?.ok ? src[k]!.body : null);
    const s7 = body("sheet7"), prev = body("sheetPrev7"), month = body("sheetMonth"), pnl = body("pnl7"), income = body("income"), targets = body("targets");
    const rates: Record<string, { r?: number }> = pnl?.delivery_rates || {};
    const ym = today.slice(0, 7);
    const daysInMonth = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).getUTCDate();
    const w = sourceWindows(today);

    const nuoc: DigestMarket[] = markets.map((m) => {
        const now = cell((s7?.markets || []).find((r: any) => r.code === m.code));
        const rate = num(rates[m.code]?.r) > 0 ? round(num(rates[m.code]?.r), 3) : null;
        const inc = ((income?.nuoc || []) as any[]).find((n) => n.code === m.code);
        const rows = ((body(`delivery7_${m.code}`)?.rows || []) as any[])
            .filter((r) => num(r.ads) > 0 || num(r.don) > 0)
            .sort((a, b) => num(b.doanh_so) + num(b.ads) - (num(a.doanh_so) + num(a.ads)))
            .slice(0, 6)
            .map((r) => ({ ten: String(r.ten || r.sp || "?").slice(0, 60), ...cell(r), ads_tren_doanh_so: ratio(num(r.ads), num(r.doanh_so)) }));
        const was = cell((prev?.markets || []).find((r: any) => r.code === m.code));
        return {
            code: m.code, ten: m.display, bay_ngay: now, bay_ngay_truoc: was,
            thay_doi_doanh_so: change(now.doanh_so, was.doanh_so),
            ty_le_giao: rate,
            ads_tren_doanh_thu_giao: rate ? ratio(now.ads, now.doanh_so * rate) : null,
            thang: inc ? {
                don: num(inc.don), doanh_so: round(num(inc.doanh_so)), ads: round(num(inc.ads)),
                loi_nhuan_du_kien: round(num(inc.loi_nhuan?.du_kien)), loi_nhuan_toi_thieu: round(num(inc.loi_nhuan?.toi_thieu)),
            } : null,
            san_pham_7_ngay: rows,
        };
    }).filter((m) => m.bay_ngay.ads > 0 || m.bay_ngay.don > 0 || m.bay_ngay_truoc.don > 0 || (m.thang?.don || 0) > 0);

    const nguoi_chay_7_ngay = ((s7?.marketers || []) as any[])
        .map((r) => ({ ten: String(r.display || r.tab || "?").slice(0, 40), ...cell(r), ads_tren_doanh_so: ratio(num(r.ads), num(r.doanh_so)) }))
        .filter((r) => r.ads > 0 || r.don > 0)
        .sort((a, b) => b.doanh_so - a.doanh_so)
        .slice(0, 15);

    const sorted = [...alerts].sort((a, b) => (RANK[b.severity] || 0) - (RANK[a.severity] || 0) || num(b.money_vnd) - num(a.money_vnd));
    const count = (s: string) => alerts.filter((a) => a.severity === s).length;
    const monthTeam = cell(month?.team);
    const kpi = num(targets?.monthly_revenue_vnd?.[ym]);
    const profit = income ? ((income.nuoc || []) as any[]).reduce((s, n) => s + num(n.loi_nhuan?.du_kien), 0) : null;
    const needed = digestSourceKeys(markets);
    const teamNow = cell(s7?.team), teamWas = cell(prev?.team);

    return {
        ngay: today,
        ky: {
            bay_ngay: { tu: w.d7, den: w.d1 }, bay_ngay_truoc: { tu: w.d14, den: w.d8 }, thang: { tu: w.monthStart, den: today },
        },
        thang: {
            ngay_thu: Number(today.slice(8, 10)), so_ngay: daysInMonth, doanh_so: monthTeam.doanh_so, don: monthTeam.don, ads: monthTeam.ads,
            kpi_doanh_so: kpi > 0 ? kpi : null, loi_nhuan_du_kien: profit == null ? null : round(profit),
        },
        ca_team: { bay_ngay: teamNow, bay_ngay_truoc: teamWas, thay_doi_doanh_so: change(teamNow.doanh_so, teamWas.doanh_so) },
        nuoc, nguoi_chay_7_ngay,
        canh_bao: sorted.slice(0, maxAlerts).map((a) => ({
            muc: SEVERITY_VN[a.severity] || a.severity, nuoc: a.market, tieu_de: a.title, chi_tiet: String(a.detail || "").slice(0, 260),
            viec_nen_lam: String(a.action || "").slice(0, 200), tien: a.money_vnd ? round(num(a.money_vnd)) : null, man: a.tab,
        })),
        canh_bao_tong: { nguy_cap: count("critical"), can_xu_ly: count("warning"), theo_doi: count("info") },
        nguon_thieu: needed.filter((k) => !src[k]?.ok),
    };
}
