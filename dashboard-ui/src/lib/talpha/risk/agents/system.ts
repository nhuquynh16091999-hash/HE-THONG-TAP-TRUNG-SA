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
    // Soát "người" trong số liệu (23/12/2026 — /api/talpha/people-health): tên lạ, TKQC mất dấu, TikTok.
    const people = src.people?.ok ? src.people.body : null;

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
        // 7 ngày qua TikTok không tiêu đồng nào (đã ngừng chạy TikTok) thì không có gì để chờ — không kêu.
        const tiktokSpend7d = people?.tiktok ? num(people.tiktok.spend_7d_vnd) : null;
        if (refresh.tiktok_luc && tiktokHours != null && tiktokHours > c.tiktok_stale_hours && tiktokSpend7d !== 0) {
            out.push({
                key: "system:tiktok-stale", agent: "system", severity: tiktokHours > 2 * c.tiktok_stale_hours ? "critical" : "warning", market: null,
                title: `Tiền ads TikTok chưa có số mới ${Math.round(tiktokHours)} giờ`,
                detail: `Ads TikTok đọc từ màn hình Chrome 5 lần/ngày (8h55 → 22h55). Lượt đọc đang đứng → tiền ads TikTok trong báo cáo thấp hơn thật${tiktokSpend7d ? `; 7 ngày qua TikTok tiêu ${vnd(tiktokSpend7d)}` : ""}.`,
                action: "Mở máy đang chạy lịch đọc TikTok Ads, đăng nhập lại TikTok Ads Manager nếu bị thoát. Đang tạm dừng mọi camp TikTok thì bấm “Đã nắm”.",
                tab: "ad-spend", money_vnd: tiktokSpend7d ? Math.round((tiktokSpend7d / 7) * (tiktokHours / 24)) : null,
            });
        }
    }

    if (people) {
        // TKQC đang tiêu tiền thì không token nào còn THẤY: vòng kéo số không có gì để đọc nên không báo lỗi, đơn từ camp
        // của TK đó vẫn về → tiền ads thiếu, lãi đẹp giả (15/12/2026: UAE - 05 / 06 mất dấu 8 ngày không ai biết).
        const silent: any[] = (people.silent_ad_accounts || [])
            // still_spending = còn tiêu tới sát lúc mất dấu. TK đã tự ngừng tiêu vài ngày rồi mới bị gỡ thì báo cáo không thiếu gì.
            .filter((a: any) => num(a.hours_unseen) >= c.silent_account_hours && num(a.spend_before_vnd) >= c.silent_account_min_spend_vnd && a.still_spending !== false);
        if (silent.length) {
            const missing = silent.reduce((s, a) => s + num(a.missing_estimate_vnd), 0);
            const since = (h: number) => (h >= 48 ? `${Math.round(h / 24)} ngày` : `${Math.round(h)} giờ`);
            out.push({
                key: "system:ad-accounts-silent", agent: "system", severity: "critical", market: null,
                title: `${silent.length} tài khoản quảng cáo đang tiêu tiền thì mất dấu — tiền ads trong báo cáo đang thiếu`,
                detail: `${listSome(silent.map((a) => `${a.name} — ${since(num(a.hours_unseen))} nay không token Meta nào thấy, 7 ngày trước đó tiêu ${vnd(a.spend_before_vnd)}`), 4)}. `
                    + `Ước tính ${vnd(missing)} tiền ads chưa vào báo cáo (theo mức tiêu trước khi mất dấu). Vòng kéo số không báo lỗi vì token không còn thấy TK để đọc; đơn từ camp của các TK này vẫn về nên lãi đang đẹp giả.`,
                action: "Vào Meta Business cấp lại các TK này cho người dùng hệ thống của token (hoặc dán token mới ở Quản trị → Khoá kết nối → Meta), rồi bấm “Cập nhật ngay”. TK đã bỏ hẳn thì đổi loại ở Quản trị → TKQC.",
                tab: "ad-spend", money_vnd: Math.round(missing),
            });
        }

        const days = num(people.days) || 7;
        // Mã người chạy lạ trên tên camp: vòng báo cáo bỏ CẢ camp (13/12/2026: 4,27 triệu của ba người mới không vào TỔNG TEAM).
        const runners: any[] = (people.unknown_runners || []).filter((u: any) => num(u.spend_vnd) > 0);
        const runnerSpend = runners.reduce((s, u) => s + num(u.spend_vnd), 0);
        const codes = runners.filter((u) => u.token);
        const misnamed = runners.find((u) => !u.token);   // camp không có mã nước / không có ô người chạy: gom một dòng
        if (runnerSpend >= c.unknown_runner_min_spend_vnd) {
            out.push({
                key: "system:unknown-camp-runners", agent: "system", severity: runnerSpend >= c.unknown_runner_critical_vnd ? "critical" : "warning", market: null,
                title: `${vnd(runnerSpend)} tiền ads ${days} ngày qua không tính cho ai — ${[
                    codes.length ? `${codes.length} mã người chạy lạ trên tên camp` : "",
                    misnamed ? `${num(misnamed.campaigns)} camp đặt tên sai quy ước` : "",
                ].filter(Boolean).join(", ")}`,
                detail: `${listSome(runners.map((u) => `${u.token ? u.label : "Tên camp không theo quy ước"}: ${vnd(u.spend_vnd)} · ${num(u.campaigns)} camp, vd “${u.example}”`), 4)}. `
                    + "Máy không nhận ra người chạy thì bỏ cả camp: số tiền này không có trong báo cáo theo người, TỔNG TEAM và tin Telegram.",
                action: "Vào Quản trị → Nhân sự, mục “Tên máy chưa nhận ra”: gán từng mã cho đúng người hoặc thêm người mới. Tên camp thiếu ô người chạy thì sửa tên camp theo quy ước Nước / Người chạy / …",
                tab: "admin:staff", money_vnd: Math.round(runnerSpend),
            });
        }
        // Tên gắn trên đơn POS chưa có trong danh bạ: đơn không có mã quảng cáo mang tên này rơi "(không gán)".
        const tags: any[] = people.unknown_pos_tags || [];
        const tagOrders = tags.reduce((s, u) => s + num(u.orders), 0);
        if (tagOrders >= c.unknown_tag_min_orders) {
            out.push({
                key: "system:unknown-pos-tags", agent: "system", severity: "warning", market: null,
                title: `${tagOrders} đơn ${days} ngày qua gắn tên người chạy chưa có trong danh bạ (${tags.length} tên)`,
                detail: `${listSome(tags.map((u) => `${u.name}: ${num(u.orders)} đơn`), 5)}. Đơn có mã quảng cáo vẫn về chủ camp; đơn không có mã mà gắn các tên này thì nằm ở “(không gán)”.`,
                action: "Vào Quản trị → Nhân sự, gán từng tên tài khoản POS cho đúng người (người chỉ làm Sale thì tích vai Sale).",
                tab: "admin:staff",
            });
        }
        // Tài khoản đang lên đơn chưa khai: chưa đổi số nào, nhưng chưa biết đơn của sale nào.
        const sellers: any[] = people.unknown_sellers || [];
        const sellerOrders = sellers.reduce((s, u) => s + num(u.orders), 0);
        if (sellerOrders >= c.unknown_seller_min_orders) {
            out.push({
                key: "system:unknown-sellers", agent: "system", severity: "info", market: null,
                title: `${sellers.length} tài khoản POS đang lên đơn chưa có trong danh bạ (${sellerOrders} đơn ${days} ngày qua)`,
                detail: `${listSome(sellers.map((u) => `${u.name}: ${num(u.orders)} đơn`), 5)}. Chưa làm sai số nào — nhưng chưa biết tài khoản nào là của ai thì chưa tính được việc của từng sale.`,
                action: "Vào Quản trị → Nhân sự, gán từng tài khoản cho đúng người (tích vai Sale).",
                tab: "admin:staff",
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
