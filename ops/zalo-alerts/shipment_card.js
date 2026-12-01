// Phần VẬN ĐƠN rút gọn của một nước trong TIN NGÀY (daily_form.js: màn "📦 Vận đơn tổng" và màn Tổng quan của từng nước). Hàm thuần.
//
// Màn tổng chứa cả sáu thị trường trong MỘT tin Telegram (4096 ký tự) nên mỗi nước chỉ được vài dòng vận đơn: số lấy / giao
// hôm nay · hôm qua, hàng đang tồn, bao nhiêu khách phải gọi · nhắn kèm vài khách gấp nhất (tên + SĐT chạm-là-chép), việc cần
// kiểm, và buổi chiều tối thì chấm "sáng nay cần gọi ai, đã lấy chưa". Danh sách đủ + câu nhắn soạn sẵn dài hơn một tin —
// nằm ở nút "📦 Vận đơn" của từng thị trường và lệnh /vandon <nước> (shipment_alerts.js → buildShipmentMorning). Cùng nguồn,
// cùng luật chia mục (classifyAlerts).
const { B, C } = require("./tg_text");
const { fmt, addDays, sourceStatusLines, dayEvents, codTotal } = require("./shipment_common");
const { classifyAlerts } = require("./shipment_classify");
const { ownerMention } = require("./shipment_blocks");
const { gradeMorningList } = require("./shipment_alerts");

/**
 * @param d     JSON của GET /api/talpha/tracking?market=…
 * @param opts  { today, nowTs, soNhac, phuTrach, quotaWarn, sangNay: {goi, …} | null, maxTen (số khách gấp in tên, mặc định 3) }
 * @returns     { so: dòng số, goi: dòng việc gọi / nhắn, ten: dòng khách gấp nhất | "", phu: [dòng phụ],
 *                dem: {goi, moiToi, nhacLai, sapGiao, nenHuy, viec}, ds: {goi, moiToi, nhacLai, sapGiao},
 *                tk: {xongHomNay, xongHomQua, hoanHomNay, dangGiao, trenDuong, cuaHang} — số đơn để cộng màn "Vận đơn tổng" (tiền
 *                    mỗi nước một loại nên không cộng) }
 *              ds = khoá vận đơn từng mục — bot lưu lúc dựng tin ĐẦU ngày để chiều tối chấm.
 */
function buildShipmentBrief(d, opts = {}) {
    const today = opts.today, nowTs = opts.nowTs ?? Date.now();
    const marketInfo = d.market || {};
    const currency = marketInfo.currency || "NT$";
    const homeDelivery = !!marketInfo.code && marketInfo.code !== "TW";
    const c = classifyAlerts(d, today, homeDelivery, opts.soNhac, marketInfo.code);
    const counts = d.counts || {};
    const money = (xs) => `${fmt(Math.round(codTotal(xs)))} ${currency}`;
    const done = homeDelivery ? "giao" : "lấy";

    // Dòng số: hôm nay · hôm qua · hàng đang tồn / đang đi.
    const tEv = dayEvents(d.shipments, today), yEv = dayEvents(d.shipments, addDays(today, -1));
    const parts = [`${homeDelivery ? "Giao" : "Lấy"} hôm nay ${fmt(tEv.daLay.length)}${tEv.daLay.length ? ` (${money(tEv.daLay)})` : ""}`, `hôm qua ${fmt(yEv.daLay.length)}`];
    parts.push(homeDelivery
        ? `đang giao ${fmt(counts.OutForDelivery || 0)} · trên đường ${fmt((counts.InTransit || 0) + (counts.InfoReceived || 0))}`
        : `nằm cửa hàng ${fmt(counts.AvailableForPickup || 0)}`);
    if (tEv.hoan.length) parts.push(`hoàn ${fmt(tEv.hoan.length)}`);

    // Việc hôm nay: bao nhiêu khách, vài khách gấp nhất.
    const dem = { goi: c.goi.length, moiToi: homeDelivery ? 0 : c.moiToi.length, nhacLai: c.nhacLai.length, sapGiao: c.sapGiao.length, nenHuy: c.nenHuy.length };
    dem.viec = dem.goi + dem.moiToi + dem.nhacLai + dem.sapGiao;
    let call = "📞 Không có khách phải gọi, nhắn ✅", names = "";
    if (dem.viec) {
        const tasks = [];
        if (dem.goi) tasks.push(`${B(`gọi ${fmt(dem.goi)} khách`)} ${homeDelivery ? "giao hỏng / hẹn lại" : "sắp bị trả về"}`);
        if (dem.moiToi) tasks.push(`nhắn ${fmt(dem.moiToi)} mới tới`);
        if (dem.nhacLai) tasks.push(`nhắc lại ${fmt(dem.nhacLai)}`);
        if (dem.sapGiao) tasks.push(`báo trước ${fmt(dem.sapGiao)} sắp nhận`);
        // Chỉ nhắc tên người đã gõ /phutrach (có mã người dùng → điện thoại người đó báo); tên chữ ở config thì không in sáu lần.
        const who = opts.phuTrach && opts.phuTrach.uid ? ownerMention(opts) : "";
        call = `📞 ${who}${tasks.join(" · ")}`;
        const max = Number(opts.maxTen) || 3;
        const urgent = c.goi.slice(0, max).map((a) => {
            const s = a.shipment || {};
            return [s.customer, C(s.phone)].filter(Boolean).join(" ") + (a.days_left != null && a.days_left <= 0 ? " ‼️" : "");
        }).filter(Boolean);
        if (urgent.length) names = `👤 ${urgent.join(" · ")}${dem.goi > max ? ` · +${fmt(dem.goi - max)} khách` : ""}`;
    }

    // Dòng phụ: nguồn trạng thái có vấn đề, việc cần kiểm, chấm danh sách buổi sáng.
    const extra = [];
    const sourceWarning = sourceStatusLines(d, nowTs, opts);
    if (sourceWarning) extra.push(sourceWarning);
    const ask = [c.qua.length && `${fmt(c.qua.length)} quá hạn`, c.dungIm.length && `${fmt(c.dungIm.length)} đứng im`, c.chuaGui.length && `${fmt(c.chuaGui.length)} chưa gửi`,
        c.lech.length && `${fmt(c.lech.length)} lệch tiền`, dem.nenHuy && `nên huỷ ${fmt(dem.nenHuy)}`].filter(Boolean);
    if (ask.length) extra.push(`🔎 Cần kiểm: ${ask.join(" · ")}`);
    const morning = opts.sangNay;
    if (morning && (morning.goi || []).length) {
        const g = gradeMorningList(new Map((d.shipments || []).map((s) => [s.tracking, s])), morning.goi);
        if (g.lay.length || g.tra.length) {
            extra.push(`📋 Sáng nay cần gọi ${fmt(morning.goi.length)}: ✅ ${fmt(g.lay.length)} đã ${done}${g.lay.length ? ` (cứu ${money(g.lay)})` : ""} · ⏳ ${fmt(g.cho.length)} chưa${g.tra.length ? ` · ❌ ${fmt(g.tra.length)} bị trả về` : ""}`);
        }
    }
    const keys = (xs) => xs.map((a) => (a.shipment || {}).tracking).filter(Boolean);
    return { so: `📦 ${parts.join(" · ")}`, goi: call, ten: names, phu: extra, dem, tk: { xongHomNay: tEv.daLay.length, xongHomQua: yEv.daLay.length, hoanHomNay: tEv.hoan.length, dangGiao: Number(counts.OutForDelivery || 0),
        trenDuong: Number(counts.InTransit || 0) + Number(counts.InfoReceived || 0), cuaHang: homeDelivery ? 0 : Number(counts.AvailableForPickup || 0) }, ds: { goi: keys(c.goi), moiToi: keys(c.moiToi), nhacLai: keys(c.nhacLai), sapGiao: keys(c.sapGiao) } };
}

module.exports = { buildShipmentBrief };
