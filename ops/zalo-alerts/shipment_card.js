// Phần VẬN ĐƠN của THẺ NGÀY (30/11/2026 — Sỹ Anh: gộp vận đơn vào báo cáo ads, mỗi ngày một tin). Hàm thuần.
//
// Mục Tổng quan của thẻ chỉ mang phần TÓM TẮT: số hôm qua / hôm nay, đang tồn, bao nhiêu khách phải gọi · nhắn · nhắc lại,
// vài khách gấp nhất (tên · SĐT chạm-là-chép · hạn), và buổi chiều tối thì chấm "sáng nay cần gọi ai, đã lấy chưa". Danh
// sách đầy đủ kèm câu nhắn soạn sẵn dài hơn khung 4096 ký tự của một tin Telegram — nằm ở mục "📞 Khách" của CHÍNH thẻ đó
// (bot_card.js → renderView, khuôn shipment_alerts.js → buildShipmentMorning). Cùng nguồn, cùng luật chia mục (classifyAlerts).
const { B, I, C, X, F } = require("./tg_text");
const { fmt, ddmm, addDays, formatVnTime, sourceName, allRegistrationsRejected, sourceStatusLines, failReason, orderLabel, dayEvents, codTotal } = require("./shipment_common");
const { classifyAlerts } = require("./shipment_classify");
const { deadlineText, ownerMention } = require("./shipment_blocks");
const { gradeMorningList } = require("./shipment_alerts");

/**
 * @param d     JSON của GET /api/talpha/tracking?market=…
 * @param opts  { today, nowTs, soNhac, phuTrach, quotaWarn, sangNay: {goi, moiToi, nhacLai, sapGiao} | null, maxList }
 * @returns     { lines, dem: {goi, moiToi, nhacLai, sapGiao, nenHuy, viec}, ds: {goi, moiToi, nhacLai, sapGiao} }
 *              ds = khoá vận đơn từng mục — bot lưu lúc dựng thẻ ĐẦU ngày để chiều tối chấm.
 */
function buildShipmentCardSection(d, opts = {}) {
    const today = opts.today, nowTs = opts.nowTs ?? Date.now();
    const marketInfo = d.market || {};
    const currency = marketInfo.currency || "NT$";
    const homeDelivery = !!marketInfo.code && marketInfo.code !== "TW";
    const c = classifyAlerts(d, today, homeDelivery, opts.soNhac, marketInfo.code);
    const counts = d.counts || {}, ls = d.last_sync;
    const money = (xs) => `${fmt(Math.round(codTotal(xs)))} ${currency}`;
    const done = homeDelivery ? "giao" : "lấy";

    const source = !d.has_api_key || allRegistrationsRejected(d) ? "theo bảng đối tác, trễ ~2 ngày"
        : ls && ls.ok ? `${sourceName(d)} ${formatVnTime(ls.at).slice(0, 5)} ✓` : "";
    const lines = [`${B("📦 VẬN ĐƠN")}${source ? ` ${I(`· ${source}`)}` : ""}`];
    const sourceWarning = sourceStatusLines(d, nowTs, opts);
    if (sourceWarning) lines.push(sourceWarning);

    // Số hôm qua và hôm nay — mỗi ngày một dòng.
    const dayLine = (label, ev) => {
        const parts = [`✅ ${done} ${fmt(ev.daLay.length)} đơn${ev.daLay.length ? ` · ${money(ev.daLay)}` : ""}`];
        if (!homeDelivery) parts.push(`🏪 mới tới ${fmt(ev.moiToi.length)}`);
        if (ev.hoan.length) parts.push(`↩️ hoàn ${fmt(ev.hoan.length)} · ${money(ev.hoan)}`);
        return `${B(`${label}:`)} ${parts.join(" · ")}`;
    };
    lines.push(dayLine(`Hôm qua ${ddmm(addDays(today, -1))}`, dayEvents(d.shipments, addDays(today, -1))));
    lines.push(dayLine("Hôm nay", dayEvents(d.shipments, today)));
    lines.push(homeDelivery
        ? `${F("🚚", "Đang đi giao", `${fmt(counts.OutForDelivery || 0)} đơn`)} · ${F("📦", "Trên đường", `${fmt((counts.InTransit || 0) + (counts.InfoReceived || 0))} đơn`)}`
        : F("🏪", "Đang nằm cửa hàng", `${fmt(counts.AvailableForPickup || 0)} đơn · ${fmt(Math.round((d.totals || {}).at_store_value || 0))} ${currency}`));

    // Việc hôm nay: bao nhiêu khách, vài khách gấp nhất — danh sách đủ + câu nhắn soạn sẵn ở nút 📞.
    const dem = { goi: c.goi.length, moiToi: homeDelivery ? 0 : c.moiToi.length, nhacLai: c.nhacLai.length, sapGiao: c.sapGiao.length, nenHuy: c.nenHuy.length };
    dem.viec = dem.goi + dem.moiToi + dem.nhacLai + dem.sapGiao;
    lines.push("");
    if (!dem.viec) lines.push(`☎️ ${B("Không có khách nào phải gọi, nhắn hôm nay")} ✅`);
    else {
        const tasks = [];
        if (dem.goi) tasks.push(B(`GỌI ${fmt(dem.goi)} KHÁCH ${homeDelivery ? "GIAO HỎNG / HẸN LẠI" : "SẮP BỊ TRẢ VỀ"}`));
        if (dem.moiToi) tasks.push(`nhắn ${B(fmt(dem.moiToi))} khách mới tới`);
        if (dem.nhacLai) tasks.push(`nhắc lại ${B(fmt(dem.nhacLai))}`);
        if (dem.sapGiao) tasks.push(`báo trước ${B(fmt(dem.sapGiao))} khách sắp nhận`);
        lines.push(`☎️ ${ownerMention(opts)}${tasks.join(" · ")}`);
        const maxList = Number(opts.maxList) || 6;
        const urgent = c.goi.slice(0, maxList).map((a, i) => {
            const s = a.shipment || {};
            const why = a.code === "giao_hong" ? failReason(s) + (Number(s.fail_count) > 1 ? ` lần ${s.fail_count}` : "") : deadlineText(a);
            return [`${i + 1}. ${orderLabel(s)}`, s.customer, C(s.phone), s.cod_local ? `${fmt(Math.round(s.cod_local))} ${currency}` : "", why].filter(Boolean).join(" · ");
        });
        if (dem.goi > maxList) urgent.push(`… còn ${fmt(dem.goi - maxList)} khách nữa`);
        if (urgent.length) lines.push(X(urgent.join("\n")));
        lines.push(I("Danh sách đủ + câu nhắn soạn sẵn: bấm 📞 Khách dưới thẻ."));
    }
    if (dem.nenHuy) lines.push(`🗑️ ${B(`Nên huỷ ${fmt(dem.nenHuy)} đơn`)} · ${money(c.nenHuy.map((a) => a.shipment))} — khách từ chối nhiều lần`);
    const ask = [c.qua.length && `${fmt(c.qua.length)} đơn quá hạn`, c.dungIm.length && `${fmt(c.dungIm.length)} đơn đứng im`,
        c.chuaGui.length && `${fmt(c.chuaGui.length)} đơn chưa gửi`, c.lech.length && `${fmt(c.lech.length)} đơn lệch tiền`].filter(Boolean);
    if (ask.length) lines.push(`🔎 ${B("Hỏi đối tác / kiểm:")} ${ask.join(" · ")}`);

    // Chấm danh sách của thẻ đầu ngày: sáng nay cần gọi ai, giờ đã lấy / giao chưa.
    const morning = opts.sangNay;
    if (morning && (morning.goi || []).length) {
        const g = gradeMorningList(new Map((d.shipments || []).map((s) => [s.tracking, s])), morning.goi);
        if (g.lay.length || g.tra.length) {
            lines.push(`📋 ${B(`Sáng nay cần gọi ${fmt(morning.goi.length)}:`)} ✅ ${fmt(g.lay.length)} đã ${done}${g.lay.length ? ` (cứu ${money(g.lay)})` : ""}`
                + ` · ⏳ ${fmt(g.cho.length)} chưa${g.tra.length ? ` · ❌ ${fmt(g.tra.length)} bị trả về` : ""}`);
        }
    }
    const keys = (xs) => xs.map((a) => (a.shipment || {}).tracking).filter(Boolean);
    return { lines, dem, ds: { goi: keys(c.goi), moiToi: keys(c.moiToi), nhacLai: keys(c.nhacLai), sapGiao: c.sapGiao.map((x) => (x.shipment || {}).tracking).filter(Boolean) } };
}

module.exports = { buildShipmentCardSection };
