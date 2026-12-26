import { NextRequest, NextResponse } from "next/server";
import { DISPLAY, MARKETS_PUBLIC, RULES, UNASSIGNED } from "@/lib/talpha/rules";
import { personNumbersFromReports } from "@/lib/talpha/market-report-store";
import { getAccess } from "@/lib/talpha/access";
import { canMarket, seesAllMarkets } from "@/lib/talpha/access-rules";

export const dynamic = "force-dynamic";

// ═══════════════════════════════════════════════════════════════════
// Số TỪNG NGƯỜI cho tab "Marketing & Ads" — trong các nước người xem được thấy.
//
// 23/12/2026 — viết lại: route này từng TỰ gán đơn từ kho số (tag POS → ad_id, không tra UTM, không áp luật
// "người ngừng chạy → người cầm nước", đếm đơn theo ngày của view) nên lệch Tổng quan: tháng 12/2026 Chinh ra
// 27 đơn ở đây, 383 đơn ở Tổng quan; "(không gán)" 599 đơn so với 86. Nay chỉ CỘNG bản số theo nước × người của
// vòng báo cáo (market_monthly_reports — cùng bộ ô với bảng TỔNG TEAM): một bộ tính cho mọi tab.
//   • Người xem mọi nước: cộng mọi nước = đúng tab từng người của bảng TỔNG TEAM.
//   • Người xem theo team: chỉ cộng nước của team — tab người của bảng TỔNG TEAM gộp mọi nước nên không dùng được.
// `transfers`: số mang tên người đã ngừng chạy đã tính cho người cầm nước (đã nằm trong số của người nhận).
// ═══════════════════════════════════════════════════════════════════

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const marketDisplay = (key: string) => MARKETS_PUBLIC.markets.find((m) => m.key === key)?.display || key;

export async function GET(req: NextRequest) {
    const from = req.nextUrl.searchParams.get("from") || "";
    const to = req.nextUrl.searchParams.get("to") || "";
    if (!DATE_RE.test(from) || !DATE_RE.test(to)) {
        return NextResponse.json({ error: "from/to phải dạng YYYY-MM-DD" }, { status: 400 });
    }
    // Phân quyền theo team: chỉ cộng nước người xem được thấy. Không xác định được người xem → không nước nào.
    const a = await getAccess(req);
    const scoped = !a || !seesAllMarkets(a);

    try {
        const n = await personNumbersFromReports(from, to, (key) => !scoped || (!!a && canMarket(a, key)));
        // Người có tên trong danh bạ đứng theo doanh số; khoá lạ (người đã xoá khỏi danh bạ) vẫn hiện, không bỏ lặng lẽ.
        const marketers = Object.entries(n.people)
            .filter(([, t]) => t.ads > 0 || t.don > 0 || t.mess > 0)
            .map(([key, t]) => ({
                tab: key, display: DISPLAY[key] || key, known: key in RULES.marketers,
                ads: t.ads, ...(n.tiktok_split ? { ads_tiktok: t.ads_tiktok } : {}),
                mess: t.mess, don: t.don, doanh_so: t.doanh_so, ds_giao_tc: t.ds_giao_tc,
            }))
            .sort((x, y) => y.doanh_so - x.doanh_so || y.ads - x.ads);
        const u = n.unassigned;
        return NextResponse.json({
            from: n.from, to: n.to,
            scoped,
            markets: n.markets.map((key) => ({ key, display: marketDisplay(key) })),
            marketers,
            unassigned: u ? { marketer: UNASSIGNED, ads: u.ads, ...(n.tiktok_split ? { ads_tiktok: u.ads_tiktok } : {}), mess: u.mess, don: u.don, doanh_so: u.doanh_so, ds_giao_tc: u.ds_giao_tc } : null,
            transfers: n.transfers.map((t) => ({
                ...t, tu_display: DISPLAY[t.tu] || t.tu, sang_display: DISPLAY[t.sang] || t.sang, market_display: marketDisplay(t.market),
            })),
            written_at: n.written_at,
            missing_months: n.missing_months,
        });
    } catch (e: unknown) {
        console.error("marketer-perf:", e instanceof Error ? e.message : e);
        return NextResponse.json({ error: "Query lỗi" }, { status: 500 });
    }
}
