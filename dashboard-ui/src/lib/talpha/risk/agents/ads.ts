// AGENT QUẢNG CÁO — tiền ads có đang đổi ra đơn giao được không. Thước chính: ads ÷ doanh thu giao thành công ƯỚC TÍNH
// (doanh số chốt 7 ngày × tỷ lệ giao của nước) — cùng thước "tỉ lệ ads GTC" của bảng Tính biên lợi nhuận.
import type { AgentContext, Finding, Sources } from "../types";
import type { RiskConfig } from "../config";
import { listSome, num, pct, slug, vnd } from "../format";

type Cell = { ads: number; don: number; doanh_so: number };
const cell = (r: any): Cell => ({ ads: num(r?.ads), don: num(r?.don), doanh_so: num(r?.doanh_so) });

export function adsAgent(src: Sources, cfg: RiskConfig, ctx: AgentContext): Finding[] {
    const out: Finding[] = [];
    const c = cfg.ads;
    const s7 = src.sheet7?.ok ? src.sheet7.body : null;
    const prev = src.sheetPrev7?.ok ? src.sheetPrev7.body : null;
    const rates: Record<string, { r: number; giao: number; hoan: number }> = src.pnl7?.ok ? src.pnl7.body.delivery_rates || {} : {};
    const marketName = (code: string) => ctx.markets.find((m) => m.code === code)?.display || code;

    if (s7) {
        for (const row of (s7.markets || []) as any[]) {
            const code = String(row.code || "");
            const v = cell(row);
            if (!code || v.ads < c.min_spend_vnd) continue;
            const name = marketName(code);
            if (v.don === 0) {
                out.push({
                    key: `ads:no-orders:${code}`, agent: "ads", severity: "critical", market: code,
                    title: `${name}: 7 ngày tiêu ${vnd(v.ads)} ads mà không có đơn nào`,
                    detail: "Không đơn chốt nào được ghi cho nước này trong 7 ngày trọn gần nhất.",
                    action: "Kiểm tra camp có đang chạy đúng page / landing không; không ra đơn thì tắt.",
                    tab: "ads-command", tab_query: `market=${code}`, money_vnd: v.ads,
                });
                continue;
            }
            const rate = rates[code]?.r;
            if (!(rate > 0) || v.doanh_so <= 0) continue;
            const ratio = v.ads / (v.doanh_so * rate);
            if (ratio < c.ads_on_delivered_warn) continue;
            out.push({
                key: `ads:ratio:${code}`, agent: "ads", severity: ratio >= c.ads_on_delivered_critical ? "critical" : "warning", market: code,
                title: `${name}: ads ăn ${pct(ratio)} doanh thu giao được`,
                detail: `7 ngày: ads ${vnd(v.ads)} · ${v.don} đơn · doanh số chốt ${vnd(v.doanh_so)} · tỷ lệ giao ${pct(rate)} → doanh thu giao được ước ${vnd(v.doanh_so * rate)}. Ngưỡng ${pct(c.ads_on_delivered_warn)} / ${pct(c.ads_on_delivered_critical)}.`,
                action: "Vào Ads Command Center tắt camp đắt đơn, giữ camp ra đơn rẻ; xem lại giá bán / combo ở Tính biên lợi nhuận.",
                tab: "ads-command", tab_query: `market=${code}`, money_vnd: v.ads,
            });
        }

        // Từng người chạy — không có tỷ lệ giao riêng nên so ads ÷ doanh số chốt với mức tương đương của cả team.
        const team = cell(s7.team);
        const teamRatio = team.doanh_so > 0 ? team.ads / team.doanh_so : null;
        for (const row of (s7.marketers || []) as any[]) {
            const v = cell(row);
            if (v.ads < c.min_spend_vnd) continue;
            const name = String(row.display || row.tab || "?");
            const ratio = v.doanh_so > 0 ? v.ads / v.doanh_so : Infinity;
            if (teamRatio == null || ratio < Math.max(teamRatio * 1.8, 0.25)) continue;
            out.push({
                key: `ads:marketer:${slug(name)}`, agent: "ads", severity: v.don === 0 || ratio >= Math.max(teamRatio * 3, 0.5) ? "critical" : "warning", market: null,
                title: v.don === 0 ? `${name}: tiêu ${vnd(v.ads)} ads 7 ngày, chưa có đơn` : `${name}: ads ÷ doanh số ${pct(ratio)}, gấp ${(ratio / teamRatio).toFixed(1).replace(".", ",")} lần cả team`,
                detail: `7 ngày: ads ${vnd(v.ads)} · ${v.don} đơn · doanh số ${vnd(v.doanh_so)}. Cả team: ${pct(teamRatio)}.`,
                action: "Rà camp của người này ở Marketing & Ads — camp nào kéo tỉ lệ lên thì dừng hoặc đổi nội dung.",
                tab: "marketing", money_vnd: v.ads,
            });
        }

        // Đơn không gán được người chạy → báo cáo từng người sai, lương thưởng sai theo.
        const un = cell(s7.unassigned);
        if (un.don >= c.unassigned_min_orders && team.don > 0 && un.don / team.don >= c.unassigned_ratio) {
            out.push({
                key: "ads:unassigned-orders", agent: "ads", severity: "warning", market: null,
                title: `${un.don} đơn 7 ngày qua không gán được người chạy`,
                detail: `${pct(un.don / team.don)} số đơn (${vnd(un.doanh_so)} doanh số) rơi vào “(không gán)” — tên camp / thẻ POS lệch quy ước nên báo cáo từng người và KPI đang thiếu.`,
                action: "Xem tab Marketing & Ads → dòng (không gán); sửa tên camp theo quy ước hoặc khai thêm người chạy.",
                tab: "marketing", money_vnd: un.doanh_so,
            });
        }

        if (prev) {
            const before = cell(prev.team);
            if (before.doanh_so >= c.revenue_drop_min_vnd && team.doanh_so < before.doanh_so * (1 - c.revenue_drop_warn)) {
                const drop = 1 - team.doanh_so / before.doanh_so;
                out.push({
                    key: "ads:revenue-drop", agent: "ads", severity: drop >= 0.5 ? "critical" : "warning", market: null,
                    title: `Doanh số 7 ngày tụt ${pct(drop)} so với 7 ngày trước`,
                    detail: `${vnd(before.doanh_so)} (${before.don} đơn) → ${vnd(team.doanh_so)} (${team.don} đơn). Ads ${vnd(before.ads)} → ${vnd(team.ads)}.`,
                    action: "Xem Tổng quan theo nước để biết nước nào tụt; ads giảm theo là chủ động cắt, ads giữ nguyên là camp hết hiệu quả.",
                    tab: "overview", money_vnd: before.doanh_so - team.doanh_so,
                });
            }
            for (const row of (s7.markets || []) as any[]) {
                const code = String(row.code || "");
                const now = cell(row);
                const was = cell((prev.markets || []).find((r: any) => r.code === code));
                if (was.doanh_so < c.revenue_drop_min_vnd || now.doanh_so >= was.doanh_so * (1 - c.revenue_drop_warn)) continue;
                const drop = 1 - now.doanh_so / was.doanh_so;
                out.push({
                    key: `ads:revenue-drop:${code}`, agent: "ads", severity: drop >= 0.6 ? "critical" : "warning", market: code,
                    title: `${marketName(code)}: doanh số 7 ngày tụt ${pct(drop)}`,
                    detail: `${vnd(was.doanh_so)} (${was.don} đơn) → ${vnd(now.doanh_so)} (${now.don} đơn). Ads ${vnd(was.ads)} → ${vnd(now.ads)}.`,
                    action: "Kiểm tra camp chủ lực của nước này còn chạy không, TKQC có bị khoá, page có bị hạn chế.",
                    tab: "overview", tab_query: `market=${code}`, money_vnd: was.doanh_so - now.doanh_so,
                });
            }
        }
    }

    // Chi tiêu ngày mới nhất vọt so với trung bình 7 ngày trước.
    const alerts = src.adsAlerts?.ok ? src.adsAlerts.body : null;
    if (alerts && num(alerts.avg7d) > 0 && num(alerts.totalSpend) >= c.spike_min_vnd && num(alerts.totalSpend) / num(alerts.avg7d) >= c.spike_ratio) {
        out.push({
            key: "ads:spend-spike", agent: "ads", severity: "warning", market: null,
            title: `Chi tiêu ads ngày ${String(alerts.day).slice(8, 10)}/${String(alerts.day).slice(5, 7)} gấp ${(num(alerts.totalSpend) / num(alerts.avg7d)).toFixed(1).replace(".", ",")} lần bình thường`,
            detail: `Đã tiêu ${vnd(alerts.totalSpend)}, trung bình 7 ngày trước ${vnd(alerts.avg7d)}/ngày.`,
            action: "Xem Ads Command Center: nếu không ai chủ động tăng ngân sách thì có camp bị đặt nhầm ngân sách.",
            tab: "ads-command", money_vnd: num(alerts.totalSpend) - num(alerts.avg7d),
        });
    }

    // Sản phẩm: tốn ads mà không ra đơn, hoặc ads ăn quá nửa doanh thu giao được (màn Giao hàng theo SP, 7 ngày).
    for (const m of ctx.markets) {
        const d = src[`delivery7_${m.code}`];
        if (!d?.ok) continue;
        const bad = ((d.body.rows || []) as any[])
            .filter((r) => num(r.ads) >= c.min_spend_vnd && (num(r.don) === 0 || (num(r.doanh_so) > 0 && num(r.ads) / num(r.doanh_so) >= c.ads_on_delivered_critical)))
            .sort((a, b) => num(b.ads) - num(a.ads));
        if (bad.length) {
            out.push({
                key: `ads:products:${m.code}`, agent: "ads", severity: bad.some((r) => num(r.don) === 0) ? "critical" : "warning", market: m.code,
                title: `${m.display}: ${bad.length} sản phẩm đang đốt ads`,
                detail: listSome(bad.map((r) => `${r.ten || r.sp}: ads ${vnd(r.ads)}, ${num(r.don)} đơn${num(r.doanh_so) > 0 ? `, ads ÷ doanh số ${pct(num(r.ads) / num(r.doanh_so))}` : ""}`), 4) + " (7 ngày).",
                action: "Tắt camp của sản phẩm không ra đơn; sản phẩm ads cao thì đổi nội dung / đối tượng hoặc dừng.",
                tab: "product-delivery", tab_query: `market=${m.code}`, money_vnd: bad.reduce((s, r) => s + num(r.ads), 0),
            });
        }
        const unlinked = ((d.body.ads?.chua_noi || []) as any[]).filter((x) => num(x.spend) > 0);
        const unlinkedSpend = unlinked.reduce((s, x) => s + num(x.spend), 0);
        if (unlinkedSpend >= c.unlinked_min_vnd) {
            out.push({
                key: `ads:unlinked-camps:${m.code}`, agent: "ads", severity: "info", market: m.code,
                title: `${m.display}: ${unlinked.length} camp chưa nối được sản phẩm`,
                detail: `${vnd(unlinkedSpend)} ads 7 ngày không tính vào sản phẩm nào: ${listSome(unlinked.map((x) => String(x.ten)), 3)}.`,
                action: "Đặt tên camp đúng quy ước (ô sản phẩm) hoặc khai tên gọi vào camp_product_aliases.",
                tab: "product-delivery", tab_query: `market=${m.code}`, money_vnd: unlinkedSpend,
            });
        }
    }
    return out;
}
