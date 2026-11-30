// THẺ NGÀY — mỗi nhóm nước MỘT tin mỗi ngày, gộp ads + vận đơn (Sỹ Anh yêu cầu 30/11/2026: "tin vận đơn gộp vào báo
// cáo ads, các tin trong một ngày làm thành một tin, có nút cập nhật mới nhất là được"). Hàm thuần — bot_card.js lo lấy
// số, gửi và sửa tin.
//
// Trước đó mỗi nhóm nhận 6 tin một ngày (ads 08:30 · 13:00 · 18:00 · 22:00 + vận đơn 08:30 · 22:00; Nhật thêm 14 tin mỗi
// giờ). Nay: thẻ gửi lúc 08:30, tới các mốc giờ bot SỬA TẠI CHỖ (không báo chuông), ai cần số ngay thì bấm
// "🔄 Cập nhật mới nhất". Thẻ phải vừa MỘT tin Telegram (4096 ký tự, 100 thẻ định dạng) nên chỉ mang số chính:
//   • ADS HÔM NAY (đang chạy) + xếp hạng người;  • các MỐC đã qua trong ngày (13:00 · 18:00 · 22:00) kèm ▲▼ — số chụp tại
//     mốc, so với cùng mốc hôm qua (22:00 so cả ngày hôm qua), nên bấm cập nhật lúc nào ▲▼ cũng không thành báo động giả;
//   • HÔM QUA (đã chốt);  • VẬN ĐƠN tóm tắt (shipment_card.js).
// Đây là mục TỔNG QUAN của thẻ. Phần dài là các mục khác của CHÍNH tin đó (bấm nút thì tin đổi nội dung, không gửi tin mới —
// bot_card.js → renderView): 📋 Camp · 📞 Khách (kèm câu nhắn soạn sẵn) · 📅 Hôm qua · 🔥 Đốt tiền · ⏰ Page.
const { B, I, F, medal, plainText, toHtml, MAX_CHARS, MAX_ENTITIES } = require("./tg_text");
const { fmt, p1, ddmm, compactMoney, trendArrow } = require("./daily_report_common");
const { headlineFields } = require("./daily_report_market");

/** "ads 2,1tr ▲12% · DS 6,4tr ▼3% · 9 đơn ▲2 · 84 mess" — số chụp tại một mốc, ▲▼ so với `truoc` (không có thì không ▲▼). */
function snapshotLine(n, snap) {
    const s = snap.so || {}, t = snap.truoc || null;
    const arrow = (k, isMoney) => (t && t[k] != null ? trendArrow(Number(s[k] || 0), Number(t[k] || 0), isMoney) : "");
    const parts = [`ads ${compactMoney(s.ads)}${arrow("ads", true)}`];
    if (!n.sapChay) parts.push(`DS ${compactMoney(s.doanh_so)}${arrow("doanh_so", true)}`, `${fmt(s.don)} đơn${arrow("don")}`);
    parts.push(`${fmt(s.mess)} mess${arrow("mess")}`);
    return `📍 ${B(`${snap.moc}:`)} ${parts.join(" · ")}`;
}

/** Xếp hạng người trong nước: đủ dòng khi ít người, quá `max` thì dồn phần còn lại vào một dòng. */
function rankingLines(n, rows, max = 6) {
    const one = (r, i) => `${medal(i)} ${B(r.mk)} — ` + (n.sapChay
        ? `ads ${compactMoney(r.ads)} · ${fmt(r.mess)} mess`
        : `${compactMoney(r.doanh_so)} · ${fmt(r.don)} đơn · ads ${compactMoney(r.ads)} · %ads ${r.doanh_so > 0 ? Math.round(r.phan_tram_ads) + "%" : "—"}`);
    const lines = rows.slice(0, max).map(one);
    if (rows.length > max) lines.push(I(`… và ${rows.length - max} người nữa: ${rows.slice(max).map((r) => r.mk).join(", ")}`));
    return lines;
}

/** Khối HÔM QUA gọn: hai dòng số + một dòng ba người đứng đầu. */
function yesterdayLines(n, y) {
    const T = y.team;
    const lines = [B(`📅 HÔM QUA ${ddmm(y.dateStr)} · đã chốt`)];
    if (y.chuaDu) lines.push(I("⚠️ số hôm qua chưa đủ — chưa có vòng sync nào chạy sau 00:00, thẻ tự sửa khi sync xong"));
    if (n.sapChay) lines.push(`💰 ${fmt(Math.round(T.ads))}đ ads · 💬 ${fmt(T.mess)} mess${T.mess > 0 ? ` · ${compactMoney(T.ads / T.mess)}/mess` : ""}`);
    else {
        lines.push(`💰 ${fmt(Math.round(T.ads))}đ ads · 🛍 ${fmt(Math.round(T.doanh_so))}đ · 📈 ${T.doanh_so > 0 ? p1(T.phan_tram_ads) + "%" : "—"}`);
        lines.push(`🛒 ${fmt(T.don)} đơn · 💬 ${fmt(T.mess)} mess · 🎯 chốt ${p1(T.ty_le_chot)}%`);
    }
    const top = (y.rows || []).slice(0, 3).map((r, i) => `${medal(i)} ${r.mk} ${compactMoney(n.sapChay ? r.ads : r.doanh_so)}`);
    if (top.length) lines.push(top.join(" · "));
    return lines;
}

/**
 * @param o.n        nước {ma, ten, flag, sapChay}
 * @param o.today    "YYYY-MM-DD" · o.nowTime "13:05" · o.syncTime "12:21" | ""
 * @param o.homNay   kết quả buildMarketReport của hôm nay (intraday) | null · o.loiHomNay chữ lỗi khi null
 * @param o.homQua   kết quả buildMarketReport của hôm qua | null · o.loiHomQua
 * @param o.moc      [{ moc: "13:00", so, truoc, nhan }] — số chụp tại các mốc đã qua hôm nay
 * @param o.ghiChu   [chữ] cảnh báo đứng đầu thẻ (TKQC bị bỏ qua, shop đứng im, tin nhắn Pancake…)
 * @param o.vanDon   { lines } của buildShipmentCardSection | { loi } | null (nước chưa theo dõi vận đơn)
 * @param o.homQuaTruoc  true (buổi sáng, trước mốc giữa ngày đầu tiên): khối HÔM QUA đứng trên — sáng ra người ta đọc
 *                   kết quả hôm qua trước, số hôm nay mới chạy được vài tiếng
 * @returns chuỗi có cờ, luôn vừa MỘT tin Telegram
 */
function buildDayCard(o) {
    const n = o.n, t = o.homNay, y = o.homQua;
    const head = [B(`📊 ${n.flag} ${n.ten.toUpperCase()} · ${ddmm(o.today)}`),
        I(`🕐 Cập nhật ${o.nowTime}${o.syncTime ? ` · sync ${o.syncTime} ✓` : ""} · thẻ tự sửa tại các mốc giờ`)];
    if (t && t.canhBaoSo) head.push("", t.canhBaoSo.replace(/\n+$/, ""));
    for (const note of o.ghiChu || []) if (note) head.push(note);

    const todayBlock = ["", B("📈 ADS HÔM NAY · đang chạy")];
    if (!t) todayBlock.push(I(`⚠️ chưa lấy được số hôm nay (${o.loiHomNay || "dashboard không trả lời"}) — bấm Cập nhật để thử lại`));
    else if (t.chuaCoSoHomNay) {
        todayBlock.push(`💰 ${B("Sheet chưa có số hôm nay")} — vòng ghi Sheet chưa chạy được lần nào từ 00:00.`);
        const spend = (t.camps || []).reduce((s, c) => s + (c.spend_vnd || 0), 0);
        if (spend > 0) todayBlock.push(`Ads theo Meta (trực tiếp): ${B(fmt(Math.round(spend)) + "đ")}`);
    } else {
        todayBlock.push(...headlineFields(n, t.team, () => "", `${p1(t.team.ty_le_chot)}%`));
        if (n.sapChay) todayBlock.push(I(`🛒 ${n.ten} chưa nối shop POS — chưa có đơn, doanh số.`));
    }
    const ranking = t && !t.chuaCoSoHomNay ? rankingLines(n, t.rows || []) : [];
    const un = t && t.khongGan && (t.khongGan.doanh_so > 0 || t.khongGan.don > 0)
        ? [`📍 ${B("Chưa gán cho ai:")} ${compactMoney(t.khongGan.doanh_so)} · ${fmt(t.khongGan.don)} đơn`] : [];
    const snaps = (o.moc || []).map((s) => snapshotLine(n, s));
    const snapNote = (o.moc || []).some((s) => s.truoc) ? [I(`▲▼ so với ${[...new Set((o.moc || []).filter((s) => s.truoc).map((s) => s.nhan))].join(" · ")}`)] : [];

    const yBlock = y ? ["", ...yesterdayLines(n, y)] : o.loiHomQua ? ["", B("📅 HÔM QUA"), I(`⚠️ chưa lấy được số hôm qua (${o.loiHomQua})`)] : [];
    const ship = !o.vanDon ? [] : o.vanDon.lines ? ["", ...o.vanDon.lines] : ["", B("📦 VẬN ĐƠN"), I(`⚠️ chưa lấy được danh sách vận đơn (${o.vanDon.loi || "dashboard không trả lời"}) — bấm Cập nhật để thử lại`)];

    // Ghép; nếu (hiếm) vượt khung một tin thì bỏ dần phần ít quan trọng nhất: danh sách khách gấp trong khối vận đơn,
    // rồi xếp hạng còn 3 người. Số chính không bao giờ bị cắt.
    const assemble = (rank, shipLines) => {
        const todayPart = [...todayBlock, ...rank, ...un, ...snaps, ...snapNote];
        return [...head, ...(o.homQuaTruoc ? [...yBlock, ...todayPart] : [...todayPart, ...yBlock]), ...shipLines].join("\n");
    };
    const fits = (text) => plainText(text).length <= MAX_CHARS && toHtml(text).length <= 4000 && (toHtml(text).match(/<(b|i|code|blockquote|a)[ >]/g) || []).length <= MAX_ENTITIES;
    let text = assemble(ranking, ship);
    if (!fits(text)) text = assemble(ranking, ship.filter((l) => !/\uE00B/.test(l)));                    // bỏ khối danh sách khách gấp
    if (!fits(text)) text = assemble(ranking.slice(0, 3), ship.filter((l) => !/\uE00B/.test(l)));
    return text;
}

module.exports = { buildDayCard, snapshotLine, rankingLines, yesterdayLines };
