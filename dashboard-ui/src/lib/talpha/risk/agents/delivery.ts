// AGENT GIAO HÀNG — hàng đã đi mà tiền chưa chắc về: kiện giao hỏng chờ giao lại (còn cứu được), kiện đứng im, tỷ lệ
// giao của nước và của từng sản phẩm. Đèn đỏ lấy từ Sổ đơn hàng; tỷ lệ giao lấy cùng cửa sổ với màn Lãi lỗ.
import type { AgentContext, Finding, Sources } from "../types";
import type { RiskConfig } from "../config";
import { listSome, num, pct, vnd } from "../format";

const level = (n: number, warn: number, critical: number) => (n >= critical ? "critical" : n >= warn ? "warning" : null);

export function deliveryAgent(src: Sources, cfg: RiskConfig, ctx: AgentContext): Finding[] {
    const out: Finding[] = [];
    const c = cfg.delivery;
    const rates: Record<string, { r: number; giao: number; hoan: number; tam?: boolean }> = src.pnl7?.ok ? src.pnl7.body.delivery_rates || {} : {};

    for (const m of ctx.markets) {
        const ledger = src[`ledger_${m.code}`];
        if (ledger?.ok) {
            const rows: any[] = ledger.body.rows || [];
            const rate = m.code === "TW" ? num(ledger.body.ty_gia_vnd) : 0;
            const money = (rs: any[]) => rs.reduce((s, r) => s + (m.code === "TW" ? num(r.cod_twd) * rate : num(r.cod_vnd)), 0);
            const red = rows.filter((r) => r.light === "do");

            // Đài: kiện Exception của bảng NAZA không lên đèn đỏ (sổ Đài chấm đèn theo tiền) — đếm theo trạng thái.
            const failed = m.code === "TW"
                ? rows.filter((r) => r.status === "Exception" || r.status === "DeliveryFailure")
                : red.filter((r) => String(r.light_note || "").startsWith("Giao không thành công"));
            const failedLevel = level(failed.length, c.failed_warn, c.failed_critical);
            if (failedLevel) {
                const many = failed.filter((r) => num(r.fail_count) >= 3).length;
                out.push({
                    key: `delivery:failed:${m.code}`, agent: "delivery", severity: failedLevel, market: m.code,
                    title: `${m.display}: ${failed.length} kiện giao hỏng đang chờ cứu`,
                    detail: `${vnd(money(failed))} COD sẽ thành đơn hoàn nếu không ai gọi khách${many ? ` — ${many} kiện đã hỏng từ 3 lần` : ""}. Mỗi kiện hoàn mất cả phí đi lẫn phí về.`,
                    action: "Mở Sổ đơn hàng lọc đèn đỏ: nhắn / gọi khách theo câu soạn sẵn, hẹn hãng giao lại trước khi hãng tự hoàn.",
                    tab: "order-ledger", tab_query: `market=${m.code}`, money_vnd: money(failed),
                });
            }

            const stuck = red.filter((r) => String(r.light_note || "").startsWith("Đứng im"));
            const stuckLevel = level(stuck.length, c.stuck_warn, c.stuck_critical);
            if (stuckLevel) {
                out.push({
                    key: `delivery:stuck:${m.code}`, agent: "delivery", severity: stuckLevel, market: m.code,
                    title: `${m.display}: ${stuck.length} kiện đứng im nhiều ngày không cập nhật`,
                    detail: `${vnd(money(stuck))} COD. Kiện không nhúc nhích thường là thất lạc, kẹt hải quan hoặc đối tác chưa thật sự gửi: ${listSome(stuck.map((r) => String(r.order_no)), 5)}.`,
                    action: "Gửi danh sách mã vận đơn cho đối tác giao hàng hỏi từng kiện; quá 30 ngày thì đòi đền.",
                    tab: "order-ledger", tab_query: `market=${m.code}`, money_vnd: money(stuck),
                });
            }
        }

        const r = rates[m.code];
        if (r && num(r.giao) + num(r.hoan) >= c.rate_min_sample && r.r < c.rate_warn) {
            out.push({
                key: `delivery:rate:${m.code}`, agent: "delivery", severity: r.r < c.rate_critical ? "critical" : "warning", market: m.code,
                title: `${m.display}: tỷ lệ giao thành công chỉ ${pct(r.r)}`,
                detail: `${r.giao} kiện giao / ${r.hoan} kiện hoàn trên các kiện đã có kết quả${r.tam ? " (số tạm — mẫu còn mới)" : ""}. Ngưỡng ${pct(c.rate_warn)} / ${pct(c.rate_critical)}; dưới mức hoà vốn thì càng bán càng lỗ phí ship hai chiều.`,
                action: "Xem Giao hàng theo SP để biết sản phẩm / nguồn đơn nào hoàn nhiều; siết bước xác nhận đơn trước khi gửi.",
                tab: "product-delivery", tab_query: `market=${m.code}`,
            });
        }

        const d = src[`delivery_${m.code}`];
        if (d?.ok) {
            const bad = ((d.body.rows || []) as any[])
                .filter((p) => num(p.co_ket_qua) >= c.product_min_sample && p.ti_le_giao != null && num(p.ti_le_giao) < c.product_rate_warn && num(p.ads) >= c.product_min_ads_vnd)
                .sort((a, b) => num(a.ti_le_giao) - num(b.ti_le_giao));
            if (bad.length) {
                out.push({
                    key: `delivery:products:${m.code}`, agent: "delivery", severity: "warning", market: m.code,
                    title: `${m.display}: ${bad.length} sản phẩm giao được dưới ${pct(c.product_rate_warn)} mà vẫn đang chạy ads`,
                    detail: listSome(bad.map((p) => `${p.ten || p.sp}: giao ${pct(num(p.ti_le_giao))} (${p.giao}/${p.co_ket_qua} kiện), ads ${vnd(p.ads)}`), 4) + ` — ${d.body.from} → ${d.body.to}.`,
                    action: "Cân nhắc dừng ads sản phẩm này hoặc đổi cách chốt (cọc trước, xác nhận 2 lần).",
                    tab: "product-delivery", tab_query: `market=${m.code}`, money_vnd: bad.reduce((s, p) => s + num(p.ads), 0),
                });
            }
        }
    }
    return out;
}
