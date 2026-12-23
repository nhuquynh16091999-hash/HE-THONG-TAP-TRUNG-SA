// Danh sách route mà một lượt quét gọi — THUẦN (chỉ ghép đường dẫn) để test và để chạy thử ngoài máy chủ.
import type { MarketRef } from "./types";

const shift = (today: string, days: number) => new Date(Date.parse(`${today}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** Các mốc ngày của một lượt đọc số. Bản tóm của Quân sư ghi lại ĐÚNG các mốc này cho AI (`advisor/digest.ts → ky`). */
export function sourceWindows(today: string) {
    return {
        d1: shift(today, -1), d7: shift(today, -7), d8: shift(today, -8), d14: shift(today, -14), d45: shift(today, -45),
        monthStart: `${today.slice(0, 8)}01`,
    };
}

/** Khoá nguồn → đường dẫn sau /api/talpha/. `today` = ngày giờ VN. */
export function sourcePaths(today: string, markets: MarketRef[]): Record<string, string> {
    const { d1, d7, d8, d14, d45, monthStart } = sourceWindows(today);
    const paths: Record<string, string> = {
        sync: "sync-health",
        refresh: "refresh",
        adsAlerts: "ads-alerts",
        adAccounts: "ad-accounts",
        // Tên lạ trên camp / đơn 7 ngày qua, TKQC đang tiêu thì mất dấu (từ 1 giờ — ngưỡng thật ở risk_alerts), TikTok im.
        people: "people-health?days=7&silent_hours=1",
        inventory: "inventory",
        targets: "targets",
        // 7 ngày TRỌN gần nhất (hôm nay còn dở — ads tiêu trước, đơn về sau) so với 7 ngày trước đó.
        sheet7: `sheet-report?from=${d7}&to=${d1}`,
        sheetPrev7: `sheet-report?from=${d14}&to=${d8}`,
        sheetMonth: `sheet-report?from=${monthStart}&to=${today}`,
        pnl7: `pnl-costs?from=${d7}&to=${d1}&delivery_rate=1`,
        income: `income-statement?from=${monthStart}&to=${today}`,
        ledger_TW: `order-ledger?from=${d45}&to=${today}`,
    };
    for (const m of markets) {
        paths[`delivery_${m.code}`] = `product-delivery?from=${d45}&to=${today}&market=${m.code}`;
        paths[`delivery7_${m.code}`] = `product-delivery?from=${d7}&to=${d1}&market=${m.code}`;
        if (m.code !== "TW") {
            paths[`cod_${m.code}`] = `cod-recon/market?market=${m.code}`;
            paths[`ledger_${m.code}`] = `order-ledger/market?market=${m.code}&from=${d45}&to=${today}`;
        }
    }
    return paths;
}
