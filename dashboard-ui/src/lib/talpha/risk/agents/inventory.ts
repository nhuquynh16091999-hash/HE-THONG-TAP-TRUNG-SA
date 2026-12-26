// AGENT TỒN KHO — mã đang bán chạy mà sắp hết. Chỉ xét mã CÓ tồn trên POS (tổng > 0): kho Đài / Sing / Nhật / Việt Nam
// không nhập tồn vào POS (tồn 0 hoặc âm là bình thường) nên "hết hàng" ở đó không phải tin.
import type { AgentContext, Finding, Sources } from "../types";
import type { RiskConfig } from "../config";
import { listSome, num } from "../format";

export function inventoryAgent(src: Sources, cfg: RiskConfig, _ctx: AgentContext): Finding[] {
    const inv = src.inventory?.ok ? src.inventory.body : null;
    if (!inv) return [];
    const c = cfg.inventory;
    const low = ((inv.skuMatrix || []) as any[])
        .filter((s) => num(s.total) > 0 && num(s.perDay) >= c.min_per_day && s.days != null && num(s.days) <= c.days_warn)
        .sort((a, b) => num(a.days) - num(b.days));
    if (!low.length) return [];
    const critical = low.filter((s) => num(s.days) <= c.days_critical);
    return [{
        key: "inventory:low-stock", agent: "inventory", severity: critical.length ? "critical" : "warning", market: null,
        title: `${low.length} mã hàng đang bán sẽ hết trong ${c.days_warn} ngày${critical.length ? ` — ${critical.length} mã dưới ${c.days_critical} ngày` : ""}`,
        detail: listSome(low.map((s) => `${s.name || s.code} (${(s.shops || []).join("/")}): còn ${s.total}, bán ${String(s.perDay).replace(".", ",")}/ngày → ${s.days} ngày`), 5),
        action: "Đặt hàng bổ sung ngay; mã không kịp về thì giảm ngân sách camp của mã đó để khỏi nhận đơn không có hàng gửi.",
        tab: "products",
    }];
}
