// AGENT ĐƠN HÀNG — đơn kẹt TRƯỚC khi lên đường: đơn Mới trên POS chưa ai xác nhận, đơn đã xác nhận mà nhiều ngày chưa
// có mã vận đơn. Đọc đúng Sổ đơn hàng từng nước (đèn và chữ của sổ).
import type { AgentContext, Finding, Sources } from "../types";
import type { RiskConfig } from "../config";
import { dayDiff, listSome, num, vnd } from "../format";

const level = (n: number, warn: number, critical: number) => (n >= critical ? "critical" : n >= warn ? "warning" : null);

export function ordersAgent(src: Sources, cfg: RiskConfig, ctx: AgentContext): Finding[] {
    const out: Finding[] = [];
    const c = cfg.orders;
    for (const m of ctx.markets) {
        const ledger = src[`ledger_${m.code}`];
        if (!ledger?.ok || m.code === "TW") continue;   // Đài: sổ đọc bảng NAZA, không có đơn Mới của POS
        const rows: any[] = ledger.body.rows || [];

        const drafts = rows.filter((r) => r.status === "Draft" && (dayDiff(String(r.order_date || ""), ctx.today) ?? 0) >= c.unconfirmed_days);
        const draftLevel = level(drafts.length, c.unconfirmed_warn, c.unconfirmed_critical);
        if (draftLevel) {
            const oldest = Math.max(...drafts.map((r) => dayDiff(String(r.order_date || ""), ctx.today) ?? 0));
            out.push({
                key: `orders:unconfirmed:${m.code}`, agent: "orders", severity: draftLevel, market: m.code,
                title: `${m.display}: ${drafts.length} đơn Mới trên POS chưa ai xác nhận`,
                detail: `Đơn lâu nhất nằm ${oldest} ngày. Đơn COD để qua ngày là khách nguội, tỷ lệ nhận giảm: ${listSome(drafts.map((r) => String(r.order_no)), 5)}.`,
                action: "Sale gọi / nhắn khách rồi xác nhận hoặc huỷ đơn trên POS ngay hôm nay.",
                tab: "order-ledger", tab_query: `market=${m.code}`,
            });
        }

        const unshipped = rows.filter((r) => r.light === "do" && String(r.light_note || "").startsWith("Chưa gửi hàng"));
        const unshippedLevel = level(unshipped.length, c.unshipped_warn, c.unshipped_critical);
        if (unshippedLevel) {
            const money = unshipped.reduce((s, r) => s + num(r.cod_vnd), 0);
            out.push({
                key: `orders:unshipped:${m.code}`, agent: "orders", severity: unshippedLevel, market: m.code,
                title: `${m.display}: ${unshipped.length} đơn đã xác nhận mà nhiều ngày chưa gửi hàng`,
                detail: `${vnd(money)} COD chưa có mã vận đơn: ${listSome(unshipped.map((r) => String(r.order_no)), 5)}. Thường do kho hết hàng hoặc đối tác chưa nhận đơn.`,
                action: "Hỏi kho / đối tác giao hàng lý do từng đơn; hết hàng thì báo khách và dừng ads sản phẩm đó.",
                tab: "order-ledger", tab_query: `market=${m.code}`, money_vnd: money,
            });
        }
    }
    return out;
}
