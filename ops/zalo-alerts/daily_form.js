// TIN NGÀY — các MÀN của MỘT tin (hàm thuần; bot_card.js lo lấy số, gửi, sửa tin và nút bấm).
// Sỹ Anh 01/12/2026, lần lượt: "gộp lại thành 1 nhóm chung cho tất cả các thị trường, thêm nút chọn thị trường" · "làm 1 form cố
// định luôn, bao gồm tất cả thông tin luôn, mỗi ngày nó gửi 1 lần và nó chỉ cập nhật theo giờ" · rồi chốt: "làm báo cáo ads
// tổng, vận đơn tổng và các nút về các thị trường riêng (trong thị trường riêng lại có các nút nhỏ như vận đơn, chi tiết camp…)".
//
// Mỗi nhóm mỗi ngày vẫn đúng MỘT tin, gửi 08:30, bot tự sửa mỗi giờ; bấm nút thì CHÍNH tin đó đổi sang màn khác:
//   📊 ADS TỔNG        (buildAdsTotal)       CHỈ số tổng các thị trường: hôm nay + hôm qua — màn tin mở ra mỗi sáng
//   📦 VẬN ĐƠN TỔNG    (buildShipmentTotal)  CHỈ số tổng: đơn xong, hàng đang đi / đang tồn, khách cần gọi
//   🇹🇼 một thị trường  (buildMarketOverview) màn Tổng quan của thị trường đó: ads + vận đơn rút gọn + camp đốt tiền; các nút
//                      nhỏ bên trong (📦 Vận đơn · 📋 Camp · 🔥 Đốt tiền · 📅 Hôm qua · ⏰ Theo page) dùng khuôn tin rời sẵn có.
// Mỗi màn có khuôn CỐ ĐỊNH (cùng thứ tự dòng mỗi ngày) và luôn vừa MỘT tin Telegram (4096 ký tự, 100 thẻ định dạng): màn Tổng
// quan quá khung thì bỏ dần phần ít quan trọng nhất — tên khách gấp, dòng phụ vận đơn, xếp hạng người. Số chính không bao giờ bị cắt.
const { B, I, F, medal, plainText, toHtml, MAX_CHARS, MAX_ENTITIES } = require("./tg_text");
const { fmt, p1, ddmm, compactMoney, trendArrow } = require("./daily_report_common");

const pctAds = (ads, revenue) => (revenue > 0 ? `${Math.round((ads / revenue) * 100)}%` : "—");
/** ▲▼ của một số so với cùng giờ hôm qua ("" khi không có số để so). */
const arrow = (now, before, key, isMoney) => (before && before[key] != null ? trendArrow(Number((now && now[key]) || 0), Number(before[key] || 0), isMoney) : "");

/** Cộng số các nước CÓ số. %ads và tỷ lệ chốt chỉ tính trên nước có shop POS — tiền ads / tin nhắn của nước chưa có đơn không kéo lệch. */
function totalOf(rows, pick) {
    const T = { n: 0, ads: 0, adsPos: 0, doanh_so: 0, don: 0, mess: 0, messPos: 0, thieu: [] };
    for (const r of rows) {
        const x = pick(r);
        if (!x) { T.thieu.push(r.n.ten); continue; }
        T.n++;
        T.ads += Number(x.ads || 0); T.mess += Number(x.mess || 0);
        if (!r.n.sapChay) { T.adsPos += Number(x.ads || 0); T.doanh_so += Number(x.doanh_so || 0); T.don += Number(x.don || 0); T.messPos += Number(x.mess || 0); }
    }
    return T;
}
const today = (r) => (r.chuaCoSo ? null : r.homNay);
/** Số MỘT ngày của một thị trường, trên một dòng. P: số cùng giờ hôm qua (in ▲▼) | null. Nước sắp chạy (chưa có shop POS): chỉ ads + mess. */
const dayNumbers = (n, X, P = null) => (n.sapChay
    ? `ads ${compactMoney(X.ads)}${arrow(X, P, "ads", true)} · ${fmt(X.mess)} mess${arrow(X, P, "mess")}`
    : `${compactMoney(X.doanh_so)}${arrow(X, P, "doanh_so", true)} · ${fmt(X.don)} đơn${arrow(X, P, "don")} · ads ${compactMoney(X.ads)}${arrow(X, P, "ads", true)} · %ads ${pctAds(X.ads, X.doanh_so)}`);

/** Các dòng ADS của một thị trường. level ≥ 3 thì bỏ xếp hạng người. */
function adsLines(r, level = 0) {
    const n = r.n, T = today(r), Y = r.homQua, P = r.truoc || null, lines = [];
    if (!r.homNay && !Y) return [I(`⚠️ chưa lấy được số (${r.loi || "dashboard không trả lời"})`)];
    if (r.chuaCoSo) lines.push(`Hôm nay: ${I("Sheet chưa có số hôm nay")}`);
    else if (!T) lines.push(`Hôm nay: ${I(`⚠️ chưa lấy được (${r.loi || "lỗi"})`)}`);
    else {
        lines.push(`Hôm nay: ${dayNumbers(n, T, P)}`);
        if (!n.sapChay) lines.push(`💬 ${fmt(T.mess)} mess${arrow(T, P, "mess")} · 🎯 chốt ${T.mess > 0 && T.don <= T.mess ? `${p1((T.don / T.mess) * 100)}%` : "—"}`);
    }
    if (Y) lines.push(`Hôm qua: ${dayNumbers(n, Y)}`);
    // Xếp hạng người hôm nay: bốn người đầu, còn lại gộp số người.
    const people = T ? (r.nguoi || []) : [];
    if (level < 3 && people.length) {
        const top = people.slice(0, 4).map((p, i) => `${medal(i)} ${p.mk} ${n.sapChay ? `ads ${compactMoney(p.ads)}` : `${compactMoney(p.doanh_so)} · ${fmt(p.don)} đơn`}`);
        const un = r.khongGan && (r.khongGan.doanh_so > 0 || r.khongGan.don > 0) ? `  📍 chưa gán ${compactMoney(r.khongGan.doanh_so)} · ${fmt(r.khongGan.don)} đơn` : "";
        lines.push(top.join("  ") + (people.length > 4 ? `  +${people.length - 4} người` : "") + un);
    }
    if (r.dotTien && r.dotTien.so > 0) lines.push(`🔥 ${fmt(r.dotTien.so)} camp tiêu ${compactMoney(r.dotTien.tien)} chưa ra tin nhắn`);
    return lines;
}

/** Các dòng VẬN ĐƠN của một thị trường (r.vanDon = buildShipmentBrief | { loi } | null). level ≥ 1 bỏ tên khách gấp, ≥ 2 bỏ dòng phụ. */
function shipLines(r, level = 0) {
    const v = r.vanDon;
    if (!v) return [];
    if (v.loi) return [I(`📦 chưa lấy được vận đơn (${v.loi})`)];
    return [v.so, v.goi, ...(level < 1 && v.ten ? [v.ten] : []), ...(level < 2 ? v.phu || [] : [])];
}

/** Cảnh báo đứng đầu tin (o.ghiChu) — dòng trùng nhau chỉ in một lần; có thì cách tiêu đề một dòng trống. */
const noteLines = (o) => {
    const notes = [...new Set((o.ghiChu || []).flatMap((x) => String(x || "").split("\n")).map((x) => x.trim()).filter(Boolean))];
    return notes.length ? ["", ...notes] : [];
};
// o.ghiGio: chữ cuối dòng giờ — tin ngày "tự cập nhật mỗi giờ"; màn mở từ tin theo mốc (không tự cập nhật) ghi "số lấy lúc bấm nút".
const headLines = (title, o, withSync = true) => [B(title), I(`🕐 Cập nhật ${o.nowTime}${withSync && o.syncTime ? ` · sync ${o.syncTime} ✓` : ""} · ${o.ghiGio || "tự cập nhật mỗi giờ"}`), ...noteLines(o)];
const fits = (text) => plainText(text).length <= MAX_CHARS && toHtml(text).length <= 4000 && (toHtml(text).match(/<(b|i|code|blockquote|a)[ >]/g) || []).length <= MAX_ENTITIES;
/** Dựng ở mức đủ nhất còn vừa một tin (0 = đủ → 3 = gọn nhất). */
function fitted(assemble) {
    let text = assemble(0);
    for (let level = 1; level <= 3 && !fits(text); level++) text = assemble(level);
    return text;
}
const compareNote = (o, rows) => (o.soSanh && rows.some((r) => r.truoc && today(r)) ? [I(`▲▼ so với ${o.soSanh}`)] : []);

/**
 * Tham số chung của ba màn:
 * @param o.today "YYYY-MM-DD" · o.yesterday · o.nowTime "13:30" · o.syncTime "13:21" | ""
 * @param o.soSanh nhãn của ▲▼ ("13:30 hôm qua") — trống khi không có số để so
 * @param o.ghiChu [chữ] cảnh báo đứng đầu tin — dòng trùng nhau chỉ in một lần
 * @param o.rows   mỗi thị trường một dòng, đúng thứ tự config (màn một thị trường: o.row):
 *   { n: {ma, ten, flag, sapChay}, homNay: team | null, chuaCoSo, homQua: team | null, loi, truoc: số cùng giờ hôm qua | null,
 *     nguoi: [{mk, ads, don, doanh_so}] (đã xếp hạng), khongGan: {doanh_so, don} | null,
 *     vanDon: kết quả buildShipmentBrief | { loi } | null (nước chưa theo dõi), dotTien: { so, tien } | null }
 * @returns chuỗi có cờ, luôn vừa MỘT tin Telegram
 */

// Hai màn tầng TỔNG chỉ in số TỔNG — không lặp lại khối từng thị trường (Sỹ Anh 01/12/2026, xem bản đầu có sáu khối bên dưới: "ở
// cái mục tổng này mày chỉ lấy báo cáo tổng thôi, Đài Loan, Sing các thứ đã có trong các nút rồi, không cần hiện lên đây nữa").
// Muốn số của một thị trường thì bấm nút thị trường đó (màn Tổng quan — buildMarketOverview).

/** Khối số ADS của một tổng: tiền ads · doanh số · %ads · đơn · mess · tỷ lệ chốt. P = tổng cùng giờ hôm qua (▲▼) | null. */
function totalAdsLines(T, P) {
    return [F("💰", "Tiền ads", `${fmt(Math.round(T.ads))}đ${arrow(T, P, "ads", true)}`),
        F("🛍", "Doanh số", `${fmt(Math.round(T.doanh_so))}đ${arrow(T, P, "doanh_so", true)}`),
        F("📈", "% Ads", T.doanh_so > 0 ? `${p1((T.adsPos / T.doanh_so) * 100)}%` : "—"),
        `${F("🛒", "Đơn", `${fmt(T.don)}${arrow(T, P, "don")}`)}  ·  ${F("💬", "Mess", `${fmt(T.mess)}${arrow(T, P, "mess")}`)}  ·  ${F("🎯", "Chốt", T.messPos > 0 && T.don <= T.messPos ? `${p1((T.don / T.messPos) * 100)}%` : "—")}`];
}

/** 📊 ADS TỔNG — CHỈ số tổng của các thị trường: hôm nay (▲▼ so cùng giờ hôm qua, camp đốt tiền) + hôm qua. */
function buildAdsTotal(o) {
    const rows = o.rows || [];
    const head = headLines(`📊 ADS TỔNG ${ddmm(o.today)} · ${rows.length} THỊ TRƯỜNG`, o);
    const T = totalOf(rows, today), Y = totalOf(rows, (r) => r.homQua);
    // ▲▼ của tổng: chỉ so khi MỌI nước đang có số đều có số cùng giờ hôm qua — thiếu một nước là ▲▼ giả.
    const withNumbers = rows.filter((r) => today(r));
    const P = withNumbers.length && withNumbers.every((r) => r.truoc) ? totalOf(withNumbers, (r) => r.truoc) : null;
    const lines = [...head, "", B("📈 HÔM NAY · đang chạy")];
    if (!T.n) lines.push(I("⚠️ chưa có số hôm nay của thị trường nào — bot thử lại ở lượt cập nhật kế tiếp"));
    else {
        lines.push(...totalAdsLines(T, P));
        const burning = rows.reduce((x, r) => ({ so: x.so + ((r.dotTien && r.dotTien.so) || 0), tien: x.tien + ((r.dotTien && r.dotTien.tien) || 0) }), { so: 0, tien: 0 });
        if (burning.so > 0) lines.push(`🔥 ${fmt(burning.so)} camp tiêu ${compactMoney(burning.tien)} chưa ra tin nhắn`);
        if (T.thieu.length) lines.push(I(`chưa gồm ${T.thieu.join(", ")} (chưa có số hôm nay)`));
        if (P) lines.push(I(`▲▼ so với ${o.soSanh}`));
    }
    if (Y.n) {
        lines.push("", B(`📅 HÔM QUA ${ddmm(o.yesterday)} · đã chốt`), ...totalAdsLines(Y, null));
        if (Y.thieu.length) lines.push(I(`chưa gồm ${Y.thieu.join(", ")}`));
    }
    lines.push("", I("👇 Bấm tên thị trường để xem riêng: xếp hạng người, vận đơn, chi tiết camp, camp đốt tiền, hôm qua."));
    return fitted(() => lines.join("\n"));
}

/** Thị trường có phần vận đơn trong tin (đang theo dõi vận đơn, hoặc hỏng cả số nên chưa biết) → { got: lấy được, missing: [tên] chưa lấy được }. */
function shipmentRows(rows) {
    const tracked = rows.filter((r) => r.vanDon || (!r.homNay && !r.homQua));
    return { tracked, got: tracked.filter((r) => r.vanDon && r.vanDon.tk), missing: tracked.filter((r) => !(r.vanDon && r.vanDon.tk)).map((r) => r.n.ten) };
}
/** Số VẬN ĐƠN cộng của các thị trường đã lấy được (got). perMarket: thêm dòng khách cần gọi của TỪNG thị trường (tin theo mốc: báo cáo đọc một lần là đủ, không phải bấm từng nút). */
function shipmentSumLines(got, o, { perMarket = false } = {}) {
    const sum = (pick) => got.reduce((s, r) => s + Number(pick(r.vanDon) || 0), 0);
    const calls = sum((v) => v.dem.viec), returned = sum((v) => v.tk.hoanHomNay), atStore = sum((v) => v.tk.cuaHang);
    const lines = [F("✅", "Giao / lấy xong", `${fmt(sum((v) => v.tk.xongHomNay))} đơn`)];
    if (returned) lines.push(F("↩️", "Hoàn", `${fmt(returned)} đơn`));
    lines.push(`${F("🚚", "Đang giao", fmt(sum((v) => v.tk.dangGiao)))}  ·  ${F("📦", "Trên đường", fmt(sum((v) => v.tk.trenDuong)))}${atStore ? `  ·  ${F("🏪", "Nằm cửa hàng", fmt(atStore))}` : ""}`);
    lines.push(calls > 0 ? `📞 ${B(`Cần gọi, nhắn: ${fmt(calls)} khách`)}` : "📞 Không có khách phải gọi, nhắn ✅");
    if (perMarket && calls > 0) lines.push(I(`Trong đó: ${got.filter((r) => r.vanDon.dem.viec > 0).map((r) => `${r.n.flag} ${r.n.ten} ${fmt(r.vanDon.dem.viec)}`).join(" · ")}`));
    lines.push(`📅 ${B(`Hôm qua ${ddmm(o.yesterday)}:`)} giao / lấy xong ${fmt(sum((v) => v.tk.xongHomQua))} đơn`);
    return lines;
}

/** 📦 VẬN ĐƠN TỔNG — CHỈ số tổng của các thị trường có theo dõi vận đơn: đơn xong, khách cần gọi, hàng đang đi / đang tồn. */
function buildShipmentTotal(o) {
    const { tracked: rows, got, missing } = shipmentRows(o.rows || []);
    const head = headLines(`📦 VẬN ĐƠN TỔNG ${ddmm(o.today)} · ${rows.length} THỊ TRƯỜNG`, o, false);
    const lines = [...head, "", B("📈 HÔM NAY")];
    if (!got.length) lines.push(I("⚠️ chưa lấy được vận đơn của thị trường nào — bot thử lại ở lượt cập nhật kế tiếp"));
    else {
        lines.push(...shipmentSumLines(got, o));
        if (missing.length) lines.push(I(`chưa gồm ${missing.join(", ")} (chưa lấy được)`));
    }
    lines.push("", I("👇 Bấm tên thị trường (số sau tên = khách cần gọi) → 📦 Vận đơn để lấy danh sách khách + câu nhắn soạn sẵn."));
    return fitted(() => lines.join("\n"));
}

/** Màn TỔNG QUAN của MỘT thị trường: ads (▲▼, hôm qua, xếp hạng, camp đốt tiền) + vận đơn rút gọn. @param o.row dòng của thị trường đó */
function buildMarketOverview(o) {
    const r = o.row, n = r.n;
    const head = [...headLines(`📊 ${n.flag} ${n.ten.toUpperCase()} · ${ddmm(o.today)}`, o), ...compareNote(o, [r])];
    return fitted((level) => {
        const ship = shipLines(r, level);
        return [...head, "", B("📈 ADS"), ...adsLines(r, level), ...(ship.length ? ["", B("📦 VẬN ĐƠN"), ...ship] : [])].join("\n");
    });
}

// ─── TIN THEO MỐC — nhóm thứ hai ───
// Sỹ Anh 10/12/2026: "tạo 1 nhóm mới để làm nơi gửi báo cáo vào, tách riêng với nhóm cũ" · "tự động gửi mỗi ngày 3 tin là 8h sáng,
// 13h30 chiều và 22h đêm". Mỗi mốc MỘT tin MỚI, bot không tự sửa theo giờ — tin này in luôn số TỪNG thị trường (ở tin ngày của
// nhóm chung số từng thị trường nằm sau nút, màn tổng không lặp lại). Nút dưới tin (bot_digest.js) mở màn chi tiết của từng thị trường. Khuôn cố định, ba mốc cùng một khuôn:
//   tổng HÔM NAY (▲▼ so với chính mốc này hôm qua) + mỗi thị trường một dòng · tổng HÔM QUA + mỗi thị trường một dòng · VẬN ĐƠN tổng.
// Quá khung một tin (thêm nhiều thị trường) thì bỏ dần: dòng từng thị trường của hôm qua → của hôm nay → khối vận đơn; số tổng không bao giờ bị cắt.
/** Một dòng của một thị trường: cờ + tên + số một ngày (X); chưa có số thì ghi lý do. */
const marketLine = (r, X, P, why) => `${r.n.flag} ${B(`${r.n.ten}:`)} ${X ? dayNumbers(r.n, X, P) : I(why)}`;
// Hỏng cả hôm nay lẫn hôm qua: r.loi đã là câu đủ ("chưa lấy được số ads (…)") — không bọc thêm lần nữa.
const noNumberToday = (r) => (r.chuaCoSo ? "Sheet chưa có số hôm nay" : !r.homNay && !r.homQua ? `⚠️ ${r.loi || "chưa lấy được số"}` : `⚠️ chưa lấy được số (${r.loi || "dashboard không trả lời"})`);

/**
 * @param o như ba màn trên, thêm: o.moc "13:30" mốc của tin ("" = gửi tay, tiêu đề ghi giờ gửi) · o.ke "22:00" mốc kế tiếp ("" = không in)
 * @returns chuỗi có cờ, luôn vừa MỘT tin Telegram
 */
function buildSlotDigest(o) {
    const rows = o.rows || [];
    const head = [B(`📊 BÁO CÁO ${o.moc || o.nowTime} · ${ddmm(o.today)} · ${rows.length} THỊ TRƯỜNG`),
        I(`🕐 Cập nhật ${o.nowTime}${o.syncTime ? ` · sync ${o.syncTime} ✓` : ""}${o.ke ? ` · tin kế tiếp ${o.ke}` : ""}`), ...noteLines(o)];
    const T = totalOf(rows, today), Y = totalOf(rows, (r) => r.homQua);
    const withNumbers = rows.filter((r) => today(r));
    // ▲▼ của tổng: như màn Ads tổng — chỉ so khi MỌI nước đang có số đều có số cùng mốc hôm qua. Dòng từng thị trường so riêng nước đó.
    const P = withNumbers.length && withNumbers.every((r) => r.truoc) ? totalOf(withNumbers, (r) => r.truoc) : null;
    const compared = !!o.soSanh && withNumbers.some((r) => r.truoc);
    const ship = shipmentRows(rows);
    return fitted((level) => {
        const lines = [...head, "", B("📈 HÔM NAY · đang chạy")];
        if (!T.n) lines.push(I("⚠️ chưa có số hôm nay của thị trường nào"));
        else {
            lines.push(...totalAdsLines(T, P));
            const burning = rows.reduce((x, r) => ({ so: x.so + ((r.dotTien && r.dotTien.so) || 0), tien: x.tien + ((r.dotTien && r.dotTien.tien) || 0) }), { so: 0, tien: 0 });
            if (burning.so > 0) lines.push(`🔥 ${fmt(burning.so)} camp tiêu ${compactMoney(burning.tien)} chưa ra tin nhắn`);
            if (level < 2) lines.push("", ...rows.map((r) => marketLine(r, today(r), r.truoc || null, noNumberToday(r))));
            else if (T.thieu.length) lines.push(I(`chưa gồm ${T.thieu.join(", ")} (chưa có số hôm nay)`));
            if (compared) lines.push(I(`▲▼ so với ${o.soSanh}`));
        }
        if (Y.n) {
            lines.push("", B(`📅 HÔM QUA ${ddmm(o.yesterday)} · đã chốt`), ...totalAdsLines(Y, null));
            if (level < 1) lines.push("", ...rows.map((r) => marketLine(r, r.homQua, null, "chưa lấy được số hôm qua")));
            else if (Y.thieu.length) lines.push(I(`chưa gồm ${Y.thieu.join(", ")}`));
        }
        if (level < 3 && ship.tracked.length) {
            lines.push("", B("📦 VẬN ĐƠN"));
            if (!ship.got.length) lines.push(I("⚠️ chưa lấy được vận đơn của thị trường nào"));
            else {
                lines.push(...shipmentSumLines(ship.got, o, { perMarket: true }));
                if (ship.missing.length) lines.push(I(`chưa gồm ${ship.missing.join(", ")} (chưa lấy được)`));
            }
        }
        return lines.join("\n");
    });
}

module.exports = { buildAdsTotal, buildShipmentTotal, buildMarketOverview, buildSlotDigest, adsLines, shipLines, totalOf };
