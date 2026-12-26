// ═══════════════════════════════════════════════════════════════════
// Bản số theo NƯỚC × NGÀY × NGƯỜI — phần ĐỌC KHO (bảng market_monthly_reports, 15/11/2026).
// Phần thuần (cacThang, gomMess, kiểu BanNuoc) ở ./market-monthly-report.ts.
// ═══════════════════════════════════════════════════════════════════
import { query } from "@/lib/db";
import { monthsInRange, sumByPerson, sumMessByPerson, type MarketMonthlyReport, type PersonSums } from "./market-monthly-report";
import { MESS_PANCAKE, REPORT_START_DATE } from "./rules";

/** Bản số của một tháng "YYYY-MM", hoặc null nếu vòng ghi Sheet chưa ghi tháng đó. */
export async function readMonthlyReport(month: string): Promise<MarketMonthlyReport | null> {
    try {
        const rows = await query<{ content: MarketMonthlyReport }>("SELECT content FROM market_monthly_reports WHERE month = @thang", { thang: month });
        return rows[0]?.content ?? null;
    } catch (e) {
        console.error("ban-nuoc: không đọc được market_monthly_reports:", e);
        return null;
    }
}

/**
 * Mess Pancake (nước MESS_PANCAKE mà người xem được thấy — `choXem(khoá nước)`) theo người trong
 * khoảng [tu, den]. `thieu_thang`: tháng không có bản (vòng ghi Sheet chưa chạy) — số tháng đó
 * không có trong tổng, màn hình phải nói ra.
 */
export async function pancakeMessFromReports(from: string, to: string, canView: (key: string) => boolean = () => true): Promise<{
    tong: number; theoNguoi: Record<string, number>; nuoc: string[]; ghi_luc: string | null; thieu_thang: string[];
}> {
    const keys = MESS_PANCAKE.filter(canView);
    const bans: MarketMonthlyReport[] = [];
    const missingMonths: string[] = [];
    let writtenAt: string | null = null;
    if (keys.length) {
        for (const t of monthsInRange(from, to)) {
            const b = await readMonthlyReport(t);
            if (!b) { missingMonths.push(t); continue; }
            bans.push(b);
            if (b.ghi_luc && (!writtenAt || b.ghi_luc < writtenAt)) writtenAt = b.ghi_luc;
        }
    }
    return { ...sumMessByPerson(bans, from, to, keys), nuoc: keys, ghi_luc: writtenAt, thieu_thang: missingMonths };
}

/** Số từng người + bản nào đã đọc: `markets` nước đã cộng · `written_at` giờ ghi CŨ NHẤT trong các tháng · `missing_months`. */
export type PersonNumbers = PersonSums & { from: string; to: string; markets: string[]; written_at: string | null; missing_months: string[] };

/**
 * Số TỪNG NGƯỜI trong khoảng [from, to] trên các nước người xem được thấy (`canView(khoá nước)`) — nguồn CHUNG của
 * bảng theo người ở Chi phí quảng cáo và Marketing & Ads (23/12/2026). Cùng bộ ô với bảng TỔNG TEAM mà Tổng quan đọc,
 * nên không tab nào còn tự gán người. Không tính trước REPORT_START_DATE (như sheet-report).
 * `missing_months`: tháng vòng báo cáo chưa ghi — số tháng đó KHÔNG có trong tổng, màn hình phải nói ra.
 */
export async function personNumbersFromReports(fromIn: string, to: string, canView: (key: string) => boolean = () => true): Promise<PersonNumbers> {
    const from = REPORT_START_DATE && fromIn < REPORT_START_DATE ? REPORT_START_DATE : fromIn;
    const reports: MarketMonthlyReport[] = [];
    const missingMonths: string[] = [];
    let writtenAt: string | null = null;
    if (from <= to) {
        for (const t of monthsInRange(from, to)) {
            const b = await readMonthlyReport(t);
            if (!b) { missingMonths.push(t); continue; }
            reports.push(b);
            if (b.ghi_luc && (!writtenAt || b.ghi_luc < writtenAt)) writtenAt = b.ghi_luc;
        }
    }
    const markets = [...new Set(reports.flatMap((b) => Object.keys(b.nuoc || {})))].filter(canView).sort();
    return { ...sumByPerson(reports, from, to, markets), from, to, markets, written_at: writtenAt, missing_months: missingMonths };
}
