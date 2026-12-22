// AGENT TIỀN COD — hàng đã giao, tiền có về tay không. Đọc màn Kế toán → Tiền COD về (nước khác) và Sổ đơn Đài.
import type { AgentContext, Finding, Sources } from "../types";
import type { RiskConfig } from "../config";
import { num, vnd } from "../format";

export function codAgent(src: Sources, cfg: RiskConfig, ctx: AgentContext): Finding[] {
    const out: Finding[] = [];
    const c = cfg.cod;
    for (const m of ctx.markets) {
        const isTw = m.code === "TW";
        const s = isTw ? src.ledger_TW : src[`cod_${m.code}`];
        if (!s?.ok) continue;
        const b = s.body;
        const cash = isTw ? b.tien_ve : b.so?.tien_ve;
        const overview = isTw ? b.tong_quan : b.so?.tong_quan;
        const tasks: any[] = (isTw ? b.viec : b.so?.viec) || [];
        const age = cash?.tuoi;
        const statements = isTw ? (b.periods || []).length : num(b.sao_ke);
        const q = `market=${m.code}`;

        const overdue = age?.da_giao?.qua_han;
        if (statements > 0 && overdue && num(overdue.so_don) > 0 && num(overdue.vnd_uoc) >= c.overdue_warn_vnd) {
            out.push({
                key: `cod:overdue:${m.code}`, agent: "cod", severity: num(overdue.vnd_uoc) >= c.overdue_critical_vnd ? "critical" : "warning", market: m.code,
                title: `${m.display}: ${overdue.so_don} đơn đã giao quá hạn chưa được trả tiền`,
                detail: `Khoảng ${vnd(overdue.vnd_uoc)} đã qua từ 2 kỳ sao kê mà chưa thấy trên sao kê nào; đơn lâu nhất ${age.da_giao.lau_nhat_ngay ?? "?"} ngày.`,
                action: "Gửi danh sách đơn cho đối tác đòi tiền (khung “Đòi tiền” ở Sổ đơn hàng), đánh dấu đã đòi.",
                tab: "order-ledger", tab_query: q, money_vnd: num(overdue.vnd_uoc),
            });
        }

        // Nước chưa từng có sao kê: tiền mọi đơn đã giao vẫn nằm ở hãng, không có gì để đối chiếu.
        if (statements === 0 && age?.da_giao) {
            const held = num(age.da_giao.dung_nhip?.vnd_uoc) + num(age.da_giao.qua_1_ky?.vnd_uoc) + num(age.da_giao.qua_han?.vnd_uoc);
            const orders = num(age.da_giao.dung_nhip?.so_don) + num(age.da_giao.qua_1_ky?.so_don) + num(age.da_giao.qua_han?.so_don);
            const oldest = num(age.da_giao.lau_nhat_ngay);
            if (orders > 0 && oldest >= c.no_statement_days) {
                out.push({
                    key: `cod:no-statement:${m.code}`, agent: "cod", severity: held >= c.no_statement_critical_vnd ? "critical" : "warning", market: m.code,
                    title: `${m.display}: ${vnd(held)} tiền đã giao chưa có sao kê nào để đối chiếu`,
                    detail: `${orders} đơn khách đã nhận, đơn lâu nhất ${oldest} ngày — dashboard chưa được nạp file sao kê / chuyển tiền nào của nước này nên không biết đối tác đã trả đủ chưa.`,
                    action: "Xin đối tác file đối soát COD các kỳ đã chuyển rồi tải lên Kế toán → Tiền COD về.",
                    tab: "cod-recon", tab_query: q, money_vnd: held,
                });
            }
        }

        if (num(overview?.ky_lech) > 0) {
            out.push({
                key: `cod:bank-mismatch:${m.code}`, agent: "cod", severity: "critical", market: m.code,
                title: `${m.display}: ${overview.ky_lech} kỳ tiền về ngân hàng LỆCH sao kê`,
                detail: `Tổng lệch ${vnd(overview.tien_lech_vnd)} giữa số đối tác ghi trên sao kê và số thật vào tài khoản.`,
                action: "Mở Tiền COD về xem kỳ lệch, gửi đối tác ảnh sao kê ngân hàng để đòi phần thiếu.",
                tab: "cod-recon", tab_query: q, money_vnd: Math.abs(num(overview.tien_lech_vnd)),
            });
        }
        if (num(overview?.ky_cho_nhap) >= c.bank_unchecked_periods) {
            out.push({
                key: `cod:bank-unchecked:${m.code}`, agent: "cod", severity: "warning", market: m.code,
                title: `${m.display}: ${overview.ky_cho_nhap} kỳ sao kê chưa đối chiếu ngân hàng`,
                detail: `${vnd(overview.tien_cho_nhap_vnd)} đối tác báo đã chuyển nhưng chưa ai gõ số thật nhận ở ngân hàng — thiếu tiền lúc này không ai biết.`,
                action: "Mở app ngân hàng, gõ số thật nhận của từng kỳ vào Tiền COD về.",
                tab: "cod-recon", tab_query: q, money_vnd: num(overview.tien_cho_nhap_vnd),
            });
        }

        const missing = tasks.find((t) => t.id === "thieu-sao-ke");
        if (missing && num(missing.so) >= 14) {
            out.push({
                key: `cod:statement-late:${m.code}`, agent: "cod", severity: num(missing.so) >= 28 ? "critical" : "warning", market: m.code,
                title: `${m.display}: ${missing.so} ngày chưa có sao kê kỳ mới`,
                detail: String(missing.chi_tiet || "").slice(0, 260),
                action: "Xin đối tác file sao kê kỳ mới rồi tải lên Tiền COD về.",
                tab: "cod-recon", tab_query: q,
            });
        }

        // Việc soát lệch của màn Tiền COD về: trả khác số trên đơn, phí cao hơn bảng giá, trả hai lần, dòng lạ.
        const checks = tasks.filter((t) => ["lech-tien", "phi-sai", "tra-hai-lan", "thua"].includes(String(t.id)));
        if (checks.length) {
            out.push({
                key: `cod:statement-issues:${m.code}`, agent: "cod", severity: "warning", market: m.code,
                title: `${m.display}: sao kê có ${checks.length} loại sai lệch cần hỏi đối tác`,
                detail: checks.map((t) => `${t.tieu_de} (${t.so} ${t.don_vi})`).join(" · "),
                action: "Mở Tiền COD về → “Việc hôm nay”, hỏi đối tác từng khoản rồi đánh dấu đã hỏi.",
                tab: "cod-recon", tab_query: q,
            });
        }

        const longTransit = age?.chua_giao?.tren_30;
        if (longTransit && num(longTransit.so_don) >= c.long_transit_min_orders) {
            out.push({
                key: `cod:long-transit:${m.code}`, agent: "cod", severity: "warning", market: m.code,
                title: `${m.display}: ${longTransit.so_don} kiện nằm đường trên 30 ngày`,
                detail: `Khoảng ${vnd(longTransit.vnd_uoc)} COD chưa giao xong sau hơn 30 ngày — gần như sẽ hoàn hoặc đã thất lạc.`,
                action: "Chốt với đối tác từng kiện: hoàn về, tiêu huỷ hay đền; đừng để treo trong sổ.",
                tab: "cod-recon", tab_query: q, money_vnd: num(longTransit.vnd_uoc),
            });
        }
    }
    return out;
}
