// AGENT LỢI NHUẬN — cuối cùng có lãi không: nước lỗ theo màn Kế toán → Lãi lỗ (tháng này), nhịp KPI doanh số tháng,
// mã hàng chưa khai giá vốn (lãi đang cao giả).
import type { AgentContext, Finding, Sources } from "../types";
import type { RiskConfig } from "../config";
import { listSome, num, pct, vnd } from "../format";

export function profitAgent(src: Sources, cfg: RiskConfig, ctx: AgentContext): Finding[] {
    const out: Finding[] = [];
    const c = cfg.profit;
    const income = src.income?.ok ? src.income.body : null;

    if (income) {
        for (const n of (income.nuoc || []) as any[]) {
            const expected = num(n.loi_nhuan?.du_kien);
            const floor = num(n.loi_nhuan?.toi_thieu);
            if (n.loi) continue;
            if (expected <= -c.loss_min_vnd) {
                out.push({
                    key: `profit:loss:${n.code}`, agent: "profit", severity: "critical", market: n.code,
                    title: `${n.ten}: tháng này dự kiến LỖ ${vnd(-expected)}`,
                    detail: `${n.don} đơn · doanh số ${vnd(n.doanh_so)} · ads ${vnd(n.ads)}. Kể cả khi kiện đang đi giao được theo tỷ lệ thường lệ (${pct(n.ty_le?.r)}), doanh thu vẫn không đủ bù giá vốn + phí 3PL + ads.`,
                    action: "Mở Lãi lỗ xem khoản nào ăn hết biên (ads, phí hoàn, giá vốn); chưa sửa được thì giảm ngân sách nước này.",
                    tab: "income-statement", money_vnd: -expected,
                });
            } else if (floor <= -c.loss_min_vnd && num(n.doanh_so) > 0 && expected < num(n.doanh_so) * 0.05) {
                out.push({
                    key: `profit:thin:${n.code}`, agent: "profit", severity: "warning", market: n.code,
                    title: `${n.ten}: lãi dự kiến tháng này chỉ ${vnd(expected)} trên ${vnd(n.doanh_so)} doanh số`,
                    detail: `Biên dự kiến ${pct(expected / num(n.doanh_so), 1)}; nếu kiện đang đi hoàn hết thì lỗ ${vnd(-floor)}. Tỷ lệ giao giảm vài điểm là chuyển sang lỗ.`,
                    action: "Theo dõi sát tỷ lệ giao và tỉ lệ ads của nước này; xem lại giá bán ở Tính biên lợi nhuận.",
                    tab: "income-statement", money_vnd: -floor,
                });
            }
        }
    }

    // Nhịp KPI doanh số tháng.
    const month = ctx.today.slice(0, 7);
    const target = num(src.targets?.ok ? src.targets.body.monthly_revenue_vnd?.[month] : 0);
    const monthRevenue = src.sheetMonth?.ok ? num(src.sheetMonth.body.team?.doanh_so) : null;
    const day = Number(ctx.today.slice(8, 10));
    if (target > 0 && monthRevenue != null && day >= c.kpi_min_day) {
        const daysInMonth = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
        const pace = monthRevenue / (target * (day / daysInMonth));
        if (pace < c.kpi_pace_warn) {
            const need = (target - monthRevenue) / Math.max(1, daysInMonth - day);
            out.push({
                key: "profit:kpi-pace", agent: "profit", severity: pace < c.kpi_pace_critical ? "critical" : "warning", market: null,
                title: `Doanh số tháng mới đạt ${pct(pace)} nhịp KPI`,
                detail: `Tới ${day}/${month.slice(5, 7)}: ${vnd(monthRevenue)} / KPI ${vnd(target)} (${pct(monthRevenue / target)}). Muốn kịp phải bán ${vnd(need)}/ngày trong ${daysInMonth - day} ngày còn lại.`,
                action: "Xem Tổng quan: nước / người nào đang hụt so với tuần trước để dồn ngân sách vào camp đang lãi.",
                tab: "overview", money_vnd: target * (day / daysInMonth) - monthRevenue,
            });
        }
    }

    // Mã hàng chưa khai giá vốn → mọi số lãi đang cao hơn thật.
    const pnl = src.pnl7?.ok ? src.pnl7.body : null;
    const missing: any[] = pnl?.missing_costs || [];
    const missingOrders = missing.reduce((s, x) => s + num(x.orders), 0);
    if (missingOrders >= c.missing_cost_orders) {
        out.push({
            key: "profit:missing-costs", agent: "profit", severity: "warning", market: null,
            title: `${missing.length} mã hàng chưa khai giá vốn — số lãi đang cao hơn thật`,
            detail: `${missingOrders} lượt đơn 7 ngày qua có mã chưa có giá nhập: ${listSome(missing.map((x) => `${x.ten || x.ma} (${x.orders} đơn)`), 5)}.`,
            action: "Gửi giá nhập một cái (tệ) của từng mã để khai vào bảng giá — P&L và Lãi lỗ tự đúng lại.",
            tab: "pnl",
        });
    }
    return out;
}
