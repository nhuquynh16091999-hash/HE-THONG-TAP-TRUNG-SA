// AGENT HỆ THỐNG & DỮ LIỆU — số trên màn hình có còn đáng tin không. Mọi agent khác đọc số từ kho: kho cũ / thiếu thì
// các cảnh báo kia sai theo (token Meta chết 02/09/2026: spend về 0, số đẹp giả 46 tiếng không ai nghi).
import type { AgentContext, Finding, Sources } from "../types";
import type { RiskConfig } from "../config";
import { hoursSince, listSome, num, vnd } from "../format";

/** Trạng thái TKQC của Meta khác 1 (đang chạy). */
const ACCOUNT_STATUS: Record<number, string> = {
    2: "bị vô hiệu hoá", 3: "đang nợ tiền (unsettled)", 7: "đang bị xét duyệt rủi ro", 8: "chờ quyết toán",
    9: "đang trong hạn ân hạn", 100: "sắp đóng", 101: "đã đóng",
};

export function systemAgent(src: Sources, cfg: RiskConfig, ctx: AgentContext): Finding[] {
    const out: Finding[] = [];
    const c = cfg.system;
    const sync = src.sync?.ok ? src.sync.body : null;
    const refresh = src.refresh?.ok ? src.refresh.body : null;

    if (sync) {
        const lastOk = sync.last_ok_age_minutes == null ? null : num(sync.last_ok_age_minutes);
        if (sync.status === "fail" || (lastOk != null && lastOk > c.sync_stale_minutes) || (sync.status !== "no-data" && lastOk == null)) {
            const hours = lastOk == null ? null : Math.round(lastOk / 6) / 10;
            out.push({
                key: "system:sync-stale", agent: "system", severity: "critical", market: null,
                title: hours == null ? "Vòng kéo số đang hỏng, chưa có lượt nào tốt" : `Số liệu đứng ${String(hours).replace(".", ",")} giờ — vòng kéo số / dựng báo cáo đang hỏng`,
                detail: `Lượt gần nhất: ${sync.status === "fail" ? "LỖI" : "không rõ"} (kéo số mã ${sync.sync_rc ?? "?"}, dựng báo cáo mã ${sync.format_rc ?? "?"}). Mọi màn báo cáo và bot Telegram đang hiện số cũ.`,
                action: "Bấm “Cập nhật ngay” trên thanh đầu; vẫn lỗi thì xem token Meta / key POS ở Quản trị → Khoá kết nối.",
                tab: "overview",
            });
        }
        const lost: string[] = sync.fetch_errors?.mat_quyen || [];
        const unreadable: string[] = (sync.fetch_errors?.tkqc || []).filter((n: string) => !lost.includes(n));
        if (lost.length || unreadable.length) {
            out.push({
                key: "system:ad-accounts-unreadable", agent: "system", severity: "critical", market: null,
                title: `${lost.length + unreadable.length} tài khoản quảng cáo không đọc được chi tiêu`,
                detail: [lost.length ? `Mất quyền đọc: ${listSome(lost)}` : "", unreadable.length ? `Không đọc được: ${listSome(unreadable)}` : ""].filter(Boolean).join(". ")
                    + ". Tiền ads các TK này KHÔNG vào báo cáo → chi phí thấp giả, lãi đẹp giả.",
                action: "Cấp lại quyền ads_read cho token Meta (Quản trị → Khoá kết nối → Meta) rồi bấm “Cập nhật ngay”.",
                tab: "ad-spend",
            });
        }
        const shops: string[] = sync.fetch_errors?.shops || [];
        if (shops.length) {
            out.push({
                key: "system:pos-shops-unreadable", agent: "system", severity: "critical", market: null,
                title: `Không kéo được đơn của ${shops.length} shop POS`,
                detail: `${listSome(shops)} — đơn mới của các shop này chưa vào kho số, doanh số đang thiếu.`,
                action: "Kiểm tra key POS của shop ở Quản trị → Khoá kết nối → POS.",
                tab: "order-ledger",
            });
        }
        const failing: any[] = (sync.accounts?.failing || []).filter((f: any) => f.status === "empty" || f.status === "drop");
        if (failing.length) {
            out.push({
                key: "system:rows-dropped", agent: "system", severity: "warning", market: null,
                title: `${failing.length} nguồn số tụt dòng bất thường`,
                detail: listSome(failing.map((f) => `${f.name} (${f.prev_rows ?? "?"} → ${f.rows ?? 0} dòng)`), 5),
                action: "So số của TKQC / shop đó trên Meta và POS với dashboard; lệch thì bấm “Cập nhật ngay”.",
                tab: "ad-spend",
            });
        }
        const age = sync.accounts?.age_minutes;
        const staleLimit = num(sync.health_check_stale_minutes) || 180;
        if (age != null && num(age) > staleLimit) {
            out.push({
                key: "system:health-check-stale", agent: "system", severity: "warning", market: null,
                title: "Bộ soát từng TKQC / shop đã ngừng ghi",
                detail: `Lượt soát gần nhất cách đây ${Math.round(num(age) / 60)} giờ (ngưỡng ${Math.round(staleLimit / 60)} giờ) — TKQC mất quyền hay shop hỏng key lúc này sẽ không ai báo.`,
                action: "Xem log vòng báo cáo trên máy chủ (journalctl -u talpha-report).",
            });
        }
        for (const s of (sync.stalled_shops || []) as any[]) {
            const m = ctx.markets.find((x) => x.code === s.shop);
            out.push({
                key: `system:stalled-shop:${s.shop}`, agent: "system", severity: "critical", market: s.shop,
                title: `${m?.display || s.shop}: ads vẫn tiêu mà ${s.days == null ? "chưa từng" : `${s.days} ngày`} không có đơn mới`,
                detail: `Ads ${vnd(s.ads_vnd)} mấy ngày qua, đơn cuối ${s.last_order_date || "chưa có"}. Hoặc shop POS hỏng kết nối, hoặc quảng cáo đang đốt tiền không ra đơn.`,
                action: "Mở POS xem có đơn mới không; có thì sửa key POS, không có thì tắt / sửa camp ngay.",
                tab: "ads-command", money_vnd: num(s.ads_vnd),
            });
        }
    }

    if (refresh) {
        const tiktokHours = hoursSince(refresh.tiktok_luc, ctx.now);
        if (refresh.tiktok_luc && tiktokHours != null && tiktokHours > c.tiktok_stale_hours) {
            out.push({
                key: "system:tiktok-stale", agent: "system", severity: "warning", market: null,
                title: `Tiền ads TikTok chưa cập nhật ${Math.round(tiktokHours)} giờ`,
                detail: "Ads TikTok đọc từ màn hình Chrome 5 lần/ngày. Lượt đọc đang đứng → tiền ads TikTok trong báo cáo thấp hơn thật.",
                action: "Mở máy đang chạy lịch đọc TikTok Ads, đăng nhập lại TikTok Ads Manager nếu bị thoát.",
                tab: "ad-spend",
            });
        }
    }

    // Sổ vận đơn từng nước: bảng đối tác / tra hãng không nạp được thì đèn đỏ ở Sổ đơn cũng đứng.
    for (const m of ctx.markets) {
        const ledger = src[`ledger_${m.code}`];
        if (!ledger?.ok) continue;
        const b = ledger.body;
        const updated: string | null = m.code === "TW" ? b.nhap_bang_don?.luc : b.nguon?.cap_nhat;
        const hours = hoursSince(updated, ctx.now);
        if (updated && hours != null && hours > c.tracking_stale_hours) {
            out.push({
                key: `system:tracking-stale:${m.code}`, agent: "system", severity: hours > 24 ? "critical" : "warning", market: m.code,
                title: `${m.display}: trạng thái vận đơn chưa cập nhật ${Math.round(hours)} giờ`,
                detail: `Nguồn “${m.code === "TW" ? b.hang || "bảng đối tác" : b.nguon?.nhan || "vận đơn"}” nạp lần cuối ${Math.round(hours)} giờ trước (bình thường mỗi giờ). Kiện giao hỏng / đứng im mới phát sinh chưa hiện.`,
                action: "Mở Sổ đơn hàng bấm “Đọc bảng đối tác” / “Tra ngay”; lỗi thì xem quyền chia sẻ Google Sheet của đối tác.",
                tab: "order-ledger", tab_query: `market=${m.code}`,
            });
        }
        const warn = m.code === "TW" ? null : b.canh_bao || b.canh_bao_don_moi;
        if (warn) {
            out.push({
                key: `system:ledger-warning:${m.code}`, agent: "system", severity: "warning", market: m.code,
                title: `${m.display}: sổ đơn đang đọc thiếu nguồn`,
                detail: String(typeof warn === "string" ? warn : JSON.stringify(warn)).slice(0, 300),
                action: "Mở Sổ đơn hàng của nước này xem dòng cảnh báo ở đầu sổ.",
                tab: "order-ledger", tab_query: `market=${m.code}`,
            });
        }
    }

    // TKQC bị khoá / nợ mà vừa mới còn tiêu.
    const accounts: any[] = src.adAccounts?.ok ? src.adAccounts.body.accounts || [] : [];
    const blocked = accounts.filter((a) => num(a.account_status) !== 1 && num(a.spend_7d) >= c.account_min_spend_7d_vnd);
    if (blocked.length) {
        const unsettled = blocked.some((a) => num(a.account_status) === 3);
        out.push({
            key: "system:ad-accounts-blocked", agent: "system", severity: "critical", market: null,
            title: `${blocked.length} tài khoản quảng cáo đang chạy thì bị khoá${unsettled ? " / nợ tiền" : ""}`,
            detail: listSome(blocked.map((a) => `${a.name} — ${ACCOUNT_STATUS[num(a.account_status)] || `trạng thái ${a.account_status}`}, 7 ngày qua tiêu ${vnd(a.spend_7d)}`), 4),
            action: unsettled ? "Thanh toán khoản nợ trong Meta Billing, kiểm tra thẻ; camp trong TK này đang dừng." : "Kháng nghị TK trên Meta Business; chuyển camp đang tốt sang TK khác.",
            tab: "ad-spend", money_vnd: blocked.reduce((s, a) => s + num(a.spend_7d), 0),
        });
    }
    return out;
}
