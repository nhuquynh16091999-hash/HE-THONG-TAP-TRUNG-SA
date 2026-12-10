// node daily_form.test.js   (không gọi mạng) — số dưới đây là số DỰNG.
// Cuối file: TIN THEO MỐC của nhóm thứ hai (Sỹ Anh 10/12/2026: "tạo 1 nhóm mới để làm nơi gửi báo cáo vào, tách riêng với nhóm cũ" ·
// "mỗi ngày 3 tin là 8h sáng, 13h30 chiều và 22h đêm") — một tin mới mỗi mốc, in luôn số từng thị trường (nút dưới tin: bot_digest.test.js).
// Các MÀN của tin ngày (Sỹ Anh 01/12/2026: "làm báo cáo ads tổng, vận đơn tổng và các nút về các thị trường riêng"): 📊 Ads tổng ·
// 📦 Vận đơn tổng · Tổng quan của một thị trường — mỗi màn một khuôn cố định, luôn vừa một tin Telegram.
process.env.TALPHA_MARKET_OVERRIDES_FILE = process.env.TALPHA_MARKET_OVERRIDES_FILE || "./_no_market_overrides.json";
const assert = require("assert");
const { buildAdsTotal, buildShipmentTotal, buildMarketOverview, buildSlotDigest, totalOf } = require("./daily_form");
const { buildShipmentBrief } = require("./shipment_card");
const { plainText, toHtml, splitMessage, MAX_ENTITIES, MAX_CHARS } = require("./tg_text");

let ok = 0;
const t = (name, fn) => { try { fn(); ok++; } catch (e) { console.error(`✗ ${name}`); throw e; } };

const TODAY = "2026-12-01", YDAY = "2026-11-30";
const N = { TW: { ma: "TW", ten: "Đài Loan", flag: "🇹🇼" }, SG: { ma: "SG", ten: "Singapore", flag: "🇸🇬" }, AE: { ma: "AE", ten: "UAE", flag: "🇦🇪" },
    JP: { ma: "JP", ten: "Nhật Bản", flag: "🇯🇵", sapChay: true }, VN: { ma: "VN", ten: "Việt Nam", flag: "🇻🇳" }, AEL: { ma: "AEL", ten: "UAE LDP", flag: "🇦🇪" } };
const team = (ads, doanh_so, don, mess) => ({ ads, doanh_so, don, mess });
const person = (mk, ads, doanh_so, don) => ({ mk, ads, doanh_so, don, mess: don * 9 });

// ── vận đơn mẫu ──
const vnIso = (d, time = "10:00") => new Date(Date.parse(`${d}T${time}:00+07:00`)).toISOString();
const ship = (o = {}) => ({ tracking: "18024614", track17_code: "73N18024614", order_id: "T1466", customer: "Ghen", phone: "0975475359",
    store_name: "全家新城康樂店", cod_local: 1499, status: "AvailableForPickup", status_since: vnIso("2026-11-25"), source: "17track", ...o });
const alert = (code, o = {}, s = {}) => ({ level: "gap", code, title: "", detail: "", days: 3, ...o, shipment: ship(s) });
const tracking = (code, o = {}) => ({ market: { code, label: N[code].ten, currency: code === "TW" ? "NT$" : "S$" }, has_api_key: true,
    last_sync: { at: "2026-12-01T03:05:00Z", ok: true, quota: { total: 600, used: 385, remain: 215 } }, last_import: "2026-11-30T23:01:00Z",
    counts: { AvailableForPickup: 49, OutForDelivery: 7, InTransit: 19 }, totals: { at_store_value: 49711 }, shipments: [], alerts: [], ...o });
const CALLS = [["K0", "Ana", "0912345359", 0], ["K1", "Mei Ling", "0933112864", 2], ["K2", "Joy Santos", "0966201775", 1], ["K3", "Rina", "0911873204", 1], ["K4", "Carla", "0988120046", 2]]
    .map(([tracking, customer, phone, left]) => alert("sap_bi_tra_ve", { days_left: left }, { tracking, customer, phone }));
const NOW = Date.parse("2026-12-01T06:30:00Z");
const twBrief = (extra = {}, opts = {}) => buildShipmentBrief(tracking("TW", {
    shipments: [ship({ tracking: "A", status: "Delivered", status_since: vnIso(TODAY), cod_local: 999 }), ship({ tracking: "B", status: "Delivered", status_since: vnIso(YDAY), cod_local: 1299 }),
        ship({ tracking: "C", status: "Delivered", status_since: vnIso(YDAY, "15:00") }), ...CALLS.map((a) => a.shipment)],
    alerts: [...CALLS, alert("toi_cua_hang", { level: "nhac", days: 1, days_left: 6 }, { tracking: "M1", status_since: vnIso(YDAY), customer: "Maria", phone: "0905123118" })], ...extra }),
    { today: TODAY, nowTs: NOW, ...opts });

const rowsOf = (over = {}) => [
    { n: N.TW, homNay: team(4670000, 15110000, 17, 168), homQua: team(7090000, 25840000, 31, 257), truoc: team(4300000, 12900000, 14, 150),
        nguoi: [person("Thương", 2210000, 9870000, 11), person("Lộc", 1640000, 4350000, 5), person("Thái", 820000, 890000, 1)], khongGan: { doanh_so: 640000, don: 1 },
        vanDon: twBrief(), dotTien: { so: 2, tien: 1210000 } },
    { n: N.SG, homNay: team(2100000, 8400000, 9, 80), homQua: team(2500000, 9000000, 10, 95), truoc: team(2000000, 9100000, 9, 70),
        nguoi: [person("Thái", 1500000, 6000000, 6), person("Thương", 600000, 2400000, 3)], vanDon: buildShipmentBrief(tracking("SG"), { today: TODAY, nowTs: NOW }), dotTien: { so: 0, tien: 0 } },
    { n: N.AE, homNay: null, homQua: team(1900000, 6000000, 5, 60), loi: "market-report HTTP 500", nguoi: [], vanDon: { loi: "tracking HTTP 502" }, dotTien: null },
    { n: N.JP, homNay: team(1200000, 0, 0, 84), homQua: team(1500000, 0, 0, 90), truoc: team(1000000, 0, 0, 80), nguoi: [person("Thắng", 1200000, 0, 0)], vanDon: null, dotTien: { so: 1, tien: 400000 } },
    { n: N.VN, homNay: team(0, 0, 0, 0), chuaCoSo: true, homQua: team(500000, 2000000, 4, 30), nguoi: [], vanDon: buildShipmentBrief(tracking("VN"), { today: TODAY, nowTs: NOW }), dotTien: { so: 0, tien: 0 } },
    { n: N.AEL, homNay: null, homQua: null, loi: "chưa lấy được số ads (timeout)" },
].map((r) => ({ ...r, ...(over[r.n.ma] || {}) }));
const BASE = { today: TODAY, yesterday: YDAY, nowTime: "13:30", syncTime: "13:21", soSanh: "13:30 hôm qua", ghiChu: [] };
const ads = (extra = {}) => buildAdsTotal({ ...BASE, rows: rowsOf(), ...extra });
const ships = (extra = {}) => buildShipmentTotal({ ...BASE, rows: rowsOf(), ...extra });
const market = (code, extra = {}) => buildMarketOverview({ ...BASE, row: rowsOf().find((r) => r.n.ma === code), ...extra });

t("phần vận đơn của một nước: bốn dòng gọn — số, việc gọi / nhắn, khách gấp nhất (SĐT chạm là chép), không dòng thừa", () => {
    const b = twBrief();
    assert.strictEqual(plainText(b.so), "📦 Lấy hôm nay 1 (999 NT$) · hôm qua 2 · nằm cửa hàng 49");
    assert.strictEqual(plainText(b.goi), "📞 gọi 5 khách sắp bị trả về · nhắn 1 mới tới");
    assert.strictEqual(plainText(b.ten), "👤 Ana 0912345359 ‼️ · Joy Santos 0966201775 · Rina 0911873204 · +2 khách", "ba khách GẤP NHẤT (hạn gần trước), khách hết hạn hôm nay có ‼️");
    assert.ok(toHtml(b.ten).includes("<code>0912345359</code>"));
    assert.deepStrictEqual([b.dem.goi, b.dem.moiToi, b.dem.viec, b.ds.goi, b.phu], [5, 1, 6, ["K0", "K2", "K3", "K1", "K4"], []]);
    // Giao tận nhà (Singapore…): chữ "giao", hàng đang đi thay cho hàng nằm cửa hàng; không có khách thì nói rõ.
    const sg = buildShipmentBrief(tracking("SG"), { today: TODAY, nowTs: NOW });
    assert.deepStrictEqual([plainText(sg.so), sg.goi, sg.ten], ["📦 Giao hôm nay 0 · hôm qua 0 · đang giao 7 · trên đường 19", "📞 Không có khách phải gọi, nhắn ✅", ""]);
    // Buổi chiều: chấm danh sách của tin đầu ngày. Người đã gõ /phutrach được nhắc tên thật; tên chữ ở config thì không in.
    const pm = twBrief({}, { sangNay: { goi: ["A", "K0", "K1"] }, phuTrach: { ten: "Thương", uid: "555" } });
    assert.ok(pm.phu.some((l) => plainText(l) === "📋 Sáng nay cần gọi 3: ✅ 1 đã lấy (cứu 999 NT$) · ⏳ 2 chưa"), JSON.stringify(pm.phu.map(plainText)));
    assert.ok(toHtml(pm.goi).includes('tg://user?id=555') && !plainText(twBrief({}, { phuTrach: { ten: "Thương" } }).goi).includes("Thương"));
});

t("📊 ADS TỔNG — CHỈ số tổng: hôm nay (▲▼ so cùng giờ hôm qua, camp đốt tiền) + hôm qua; KHÔNG lặp khối từng thị trường", () => {
    const c = plainText(ads());
    // Hôm nay có số: Đài + Singapore + Nhật (UAE lỗi, Việt Nam Sheet chưa có dòng, UAE LDP lỗi). Cùng giờ hôm qua: ads 7,3tr · DS 22tr · 23 đơn · 300 mess.
    // Tỷ lệ chốt và %ads chỉ tính trên nước có shop POS (Nhật chưa nối shop: 84 mess không vào mẫu số) — 26 đơn / 248 mess.
    assert.strictEqual(c, ["📊 ADS TỔNG 01/12 · 6 THỊ TRƯỜNG", "🕐 Cập nhật 13:30 · sync 13:21 ✓ · tự cập nhật mỗi giờ", "",
        "📈 HÔM NAY · đang chạy", "💰 Tiền ads: 7.970.000đ ▲9%", "🛍 Doanh số: 23.510.000đ ▲7%", "📈 % Ads: 28,8%", "🛒 Đơn: 26 ▲3  ·  💬 Mess: 332 ▲32  ·  🎯 Chốt: 10,5%",
        "🔥 3 camp tiêu 1,6tr chưa ra tin nhắn", "chưa gồm UAE, Việt Nam, UAE LDP (chưa có số hôm nay)", "▲▼ so với 13:30 hôm qua", "",
        "📅 HÔM QUA 30/11 · đã chốt", "💰 Tiền ads: 13.490.000đ", "🛍 Doanh số: 42.840.000đ", "📈 % Ads: 28,0%", "🛒 Đơn: 50  ·  💬 Mess: 532  ·  🎯 Chốt: 11,3%", "chưa gồm UAE LDP", "",
        "👇 Bấm tên thị trường để xem riêng: xếp hạng người, vận đơn, chi tiết camp, camp đốt tiền, hôm qua."].join("\n"));
    // "Đài Loan, Sing các thứ đã có trong các nút rồi" (Sỹ Anh 01/12/2026) — tên thị trường chỉ còn ở dòng "chưa gồm …".
    assert.ok(!/ĐÀI LOAN|SINGAPORE|NHẬT BẢN|🥇|📦|📞/.test(c), c);
    assert.deepStrictEqual(totalOf(rowsOf(), (r) => r.homQua).thieu, ["UAE LDP"]);
    // Một nước đang có số mà CHƯA có số cùng giờ hôm qua (nước mới) → tổng không in ▲▼ (so thiếu nước là ▲ giả), không dòng chú thích.
    const mixed = plainText(ads({ rows: rowsOf({ SG: { truoc: null } }) }));
    assert.ok(mixed.includes("💰 Tiền ads: 7.970.000đ\n🛍 Doanh số: 23.510.000đ\n") && !mixed.includes("▲") && !mixed.includes("so với"), mixed);
    // Không nước nào có số hôm nay: nói rõ, vẫn in hôm qua.
    const none = plainText(ads({ rows: rowsOf().map((r) => ({ ...r, homNay: null })) }));
    assert.ok(none.includes("📈 HÔM NAY · đang chạy\n⚠️ chưa có số hôm nay của thị trường nào") && none.includes("📅 HÔM QUA 30/11 · đã chốt\n💰 Tiền ads:"), none);
});

t("📦 VẬN ĐƠN TỔNG — CHỈ số tổng của các thị trường có theo dõi vận đơn: đơn xong, hàng đang đi / đang tồn, khách cần gọi, hôm qua", () => {
    const c = plainText(ships());
    // Lấy được: Đài (lấy 1, hôm qua 2, cửa hàng 49, gọi 6) + Singapore + Việt Nam (đang giao 7, trên đường 19 mỗi nước). UAE lỗi vận đơn, UAE LDP lỗi số; Nhật chưa theo dõi.
    assert.strictEqual(c, ["📦 VẬN ĐƠN TỔNG 01/12 · 5 THỊ TRƯỜNG", "🕐 Cập nhật 13:30 · tự cập nhật mỗi giờ", "",
        "📈 HÔM NAY", "✅ Giao / lấy xong: 1 đơn", "🚚 Đang giao: 21  ·  📦 Trên đường: 57  ·  🏪 Nằm cửa hàng: 49", "📞 Cần gọi, nhắn: 6 khách", "📅 Hôm qua 30/11: giao / lấy xong 2 đơn",
        "chưa gồm UAE, UAE LDP (chưa lấy được)", "",
        "👇 Bấm tên thị trường (số sau tên = khách cần gọi) → 📦 Vận đơn để lấy danh sách khách + câu nhắn soạn sẵn."].join("\n"));
    assert.ok(!/ĐÀI LOAN|SINGAPORE|👤|Tiền ads|▲/.test(c), "không khối từng thị trường, không tên khách, không số ads");
    const none = plainText(ships({ rows: rowsOf().map((r) => ({ ...r, vanDon: r.vanDon ? { loi: "tracking HTTP 502" } : r.vanDon })) }));
    assert.ok(none.includes("📈 HÔM NAY\n⚠️ chưa lấy được vận đơn của thị trường nào"), none);
});

t("màn TỔNG QUAN của một thị trường: ads + vận đơn rút gọn của riêng nước đó, ▲▼ ghi rõ mốc so", () => {
    const c = plainText(market("TW"));
    assert.strictEqual(c, ["📊 🇹🇼 ĐÀI LOAN · 01/12", "🕐 Cập nhật 13:30 · sync 13:21 ✓ · tự cập nhật mỗi giờ", "▲▼ so với 13:30 hôm qua", "",
        "📈 ADS", "Hôm nay: 15,1tr ▲17% · 17 đơn ▲3 · ads 4,7tr ▲9% · %ads 31%", "💬 168 mess ▲18 · 🎯 chốt 10,1%", "Hôm qua: 25,8tr · 31 đơn · ads 7,1tr · %ads 27%",
        "🥇 Thương 9,9tr · 11 đơn  🥈 Lộc 4,3tr · 5 đơn  🥉 Thái 890k · 1 đơn  📍 chưa gán 640k · 1 đơn", "🔥 2 camp tiêu 1,2tr chưa ra tin nhắn", "",
        "📦 VẬN ĐƠN", "📦 Lấy hôm nay 1 (999 NT$) · hôm qua 2 · nằm cửa hàng 49", "📞 gọi 5 khách sắp bị trả về · nhắn 1 mới tới",
        "👤 Ana 0912345359 ‼️ · Joy Santos 0966201775 · Rina 0911873204 · +2 khách"].join("\n"));
    const jp = plainText(market("JP"));
    assert.ok(jp.includes("📈 ADS\nHôm nay: ads 1,2tr ▲20% · 84 mess ▲4") && !jp.includes("📦"), "nước chưa theo dõi vận đơn: không có khối vận đơn");
    assert.ok(plainText(market("AE")).includes("📦 VẬN ĐƠN\n📦 chưa lấy được vận đơn (tracking HTTP 502)") && !plainText(market("AE")).includes("▲▼ so với"));
});

t("cảnh báo đầu tin: dòng trùng giữa các nước chỉ in một lần, đứng trước khối số", () => {
    const warn = "⚠️ SỐ CHƯA ĐỦ — sync đứng 3 giờ.";
    const c = plainText(ads({ ghiChu: [`${warn}\n\n`, warn, "", null, "ℹ️ TKQC không đọc được, đã bỏ qua: 123.\n⚠️ Shop TW đứng im 3 ngày."] }));
    assert.strictEqual(c.split(warn).length - 1, 1, c);
    assert.ok(c.indexOf(warn) < c.indexOf("📈 HÔM NAY") && c.includes("TKQC không đọc được") && c.includes("Shop TW đứng im"));
});

t("ngày đầu chưa có số cùng giờ hôm qua: không ▲▼, không dòng chú thích ▲▼", () => {
    const rows = rowsOf().map((r) => ({ ...r, truoc: null }));
    const c = plainText(ads({ rows })) + plainText(buildMarketOverview({ ...BASE, row: rows[0] }));
    assert.ok(!c.includes("▲") && !c.includes("▼") && !c.includes("so với"), c);
    assert.ok(c.includes("Hôm nay: 15,1tr · 17 đơn · ads 4,7tr · %ads 31%") && c.includes("🛒 Đơn: 26  ·  💬 Mess: 332  ·  🎯 Chốt: 10,5%"));
});

t("mỗi màn luôn vừa MỘT tin Telegram; màn Tổng quan của một thị trường quá dài thì bỏ dần tên khách → dòng phụ → xếp hạng, số chính còn nguyên", () => {
    for (const text of [ads(), ships(), market("TW")]) {
        assert.strictEqual(splitMessage(text).length, 1);
        assert.ok(plainText(text).length < MAX_CHARS && toHtml(text).length < 4000 && !/[-]/.test(toHtml(text)));
        assert.ok((toHtml(text).match(/<(b|i|code|blockquote|a)[ >]/g) || []).length <= MAX_ENTITIES);
    }
    assert.ok(plainText(ads()).length < 800 && plainText(ships()).length < 500, "màn tổng chỉ còn số tổng — ngắn, đọc một mắt");
    // Một thị trường dài bất thường: tên người, tên khách, dòng phụ đều quá cỡ — phải bỏ tới mức gọn nhất.
    const many = Array.from({ length: 4 }, (_, i) => person(`Người chạy quảng cáo có tên rất dài số ${i + 1} ${"x".repeat(1100)}`, 900000, 3000000 - i * 1000, 4));
    const heavy = { ...twBrief(), ten: `👤 ${"Khách hàng có tên rất dài của một ngày rất đông khách 0912345309 · ".repeat(20)}+9 khách`,
        phu: [`⚠️ 17TRACK chưa chạy từ 06:05 30/11 — ${"số có thể trễ ".repeat(40)}`, "🔎 Cần kiểm: 12 quá hạn · 7 đứng im · 3 chưa gửi · 2 lệch tiền · nên huỷ 4"] };
    const long = buildMarketOverview({ ...BASE, row: { ...rowsOf()[0], nguoi: many, vanDon: heavy } });
    const p = plainText(long);
    assert.ok(splitMessage(long).length === 1 && p.length <= MAX_CHARS && toHtml(long).length <= 4000, `${p.length} ký tự`);
    assert.ok(p.includes("Hôm nay: 15,1tr ▲17% · 17 đơn ▲3 · ads 4,7tr ▲9% · %ads 31%") && p.includes("📞 gọi 5 khách sắp bị trả về"), "số chính + dòng việc gọi còn nguyên");
    assert.ok(!p.includes("Khách hàng có tên rất dài") && !p.includes("17TRACK chưa chạy") && !p.includes("Người chạy quảng cáo"), "bỏ tên khách, dòng phụ, xếp hạng");
});

// ── TIN THEO MỐC (nhóm thứ hai) ──
const digest = (extra = {}) => buildSlotDigest({ ...BASE, moc: "13:30", ke: "22:00", rows: rowsOf(), ...extra });

t("📊 tin theo mốc: tổng hôm nay (▲▼ so cùng mốc hôm qua) + TỪNG thị trường · tổng hôm qua + từng thị trường · vận đơn tổng — khuôn cố định", () => {
    const c = plainText(digest());
    assert.strictEqual(c, ["📊 BÁO CÁO 13:30 · 01/12 · 6 THỊ TRƯỜNG", "🕐 Cập nhật 13:30 · sync 13:21 ✓ · tin kế tiếp 22:00", "",
        "📈 HÔM NAY · đang chạy", "💰 Tiền ads: 7.970.000đ ▲9%", "🛍 Doanh số: 23.510.000đ ▲7%", "📈 % Ads: 28,8%", "🛒 Đơn: 26 ▲3  ·  💬 Mess: 332 ▲32  ·  🎯 Chốt: 10,5%",
        "🔥 3 camp tiêu 1,6tr chưa ra tin nhắn", "",
        "🇹🇼 Đài Loan: 15,1tr ▲17% · 17 đơn ▲3 · ads 4,7tr ▲9% · %ads 31%", "🇸🇬 Singapore: 8,4tr ▼8% · 9 đơn = · ads 2,1tr ▲5% · %ads 25%",
        "🇦🇪 UAE: ⚠️ chưa lấy được số (market-report HTTP 500)", "🇯🇵 Nhật Bản: ads 1,2tr ▲20% · 84 mess ▲4", "🇻🇳 Việt Nam: Sheet chưa có số hôm nay",
        "🇦🇪 UAE LDP: ⚠️ chưa lấy được số ads (timeout)", "▲▼ so với 13:30 hôm qua", "",
        "📅 HÔM QUA 30/11 · đã chốt", "💰 Tiền ads: 13.490.000đ", "🛍 Doanh số: 42.840.000đ", "📈 % Ads: 28,0%", "🛒 Đơn: 50  ·  💬 Mess: 532  ·  🎯 Chốt: 11,3%", "",
        "🇹🇼 Đài Loan: 25,8tr · 31 đơn · ads 7,1tr · %ads 27%", "🇸🇬 Singapore: 9tr · 10 đơn · ads 2,5tr · %ads 28%", "🇦🇪 UAE: 6tr · 5 đơn · ads 1,9tr · %ads 32%",
        "🇯🇵 Nhật Bản: ads 1,5tr · 90 mess", "🇻🇳 Việt Nam: 2tr · 4 đơn · ads 500k · %ads 25%", "🇦🇪 UAE LDP: chưa lấy được số hôm qua", "",
        "📦 VẬN ĐƠN", "✅ Giao / lấy xong: 1 đơn", "🚚 Đang giao: 21  ·  📦 Trên đường: 57  ·  🏪 Nằm cửa hàng: 49", "📞 Cần gọi, nhắn: 6 khách", "Trong đó: 🇹🇼 Đài Loan 6",
        "📅 Hôm qua 30/11: giao / lấy xong 2 đơn", "chưa gồm UAE, UAE LDP (chưa lấy được)"].join("\n"));
    // Số tổng của tin này = số tổng của màn 📊 Ads tổng ở nhóm chung — hai nhóm không lệch số nhau.
    const top = plainText(ads());
    for (const line of ["💰 Tiền ads: 7.970.000đ ▲9%", "🛍 Doanh số: 23.510.000đ ▲7%", "🛒 Đơn: 50  ·  💬 Mess: 532  ·  🎯 Chốt: 11,3%"]) assert.ok(top.includes(line) && c.includes(line), line);
    // Bot không tự sửa tin này theo giờ: không có chữ "tự cập nhật mỗi giờ"; nút tự nói, không cần lời mời bấm.
    assert.ok(!/tự cập nhật|Bấm|👇/.test(c), c);
});

t("tin theo mốc: ngày đầu (chưa có số cùng mốc hôm qua) không ▲▼; gửi tay thì tiêu đề ghi giờ gửi; mốc cuối ngày báo mốc đầu ngày mai", () => {
    const first = plainText(digest({ soSanh: "", rows: rowsOf().map((r) => ({ ...r, truoc: null })) }));
    assert.ok(!/▲|▼|so với/.test(first) && first.includes("🇹🇼 Đài Loan: 15,1tr · 17 đơn · ads 4,7tr · %ads 31%"), first);
    // Chỉ MỘT nước có số cùng mốc hôm qua: tổng không ▲▼ (so thiếu nước là ▲ giả), dòng của nước đó vẫn so, có dòng chú thích.
    const mixed = plainText(digest({ rows: rowsOf({ SG: { truoc: null }, JP: { truoc: null } }) }));
    assert.ok(mixed.includes("💰 Tiền ads: 7.970.000đ\n") && mixed.includes("🇹🇼 Đài Loan: 15,1tr ▲17%") && mixed.includes("🇸🇬 Singapore: 8,4tr · 9 đơn ·") && mixed.includes("▲▼ so với 13:30 hôm qua"), mixed);
    const manual = plainText(digest({ moc: "", nowTime: "10:47", ke: "13:30", soSanh: "" }));
    assert.ok(manual.startsWith("📊 BÁO CÁO 10:47 · 01/12 · 6 THỊ TRƯỜNG\n🕐 Cập nhật 10:47 · sync 13:21 ✓ · tin kế tiếp 13:30\n"), manual.slice(0, 120));
    const last = plainText(digest({ moc: "22:00", nowTime: "22:01", ke: "08:00 ngày mai" }));
    assert.ok(last.startsWith("📊 BÁO CÁO 22:00 · 01/12 · 6 THỊ TRƯỜNG\n🕐 Cập nhật 22:01 · sync 13:21 ✓ · tin kế tiếp 08:00 ngày mai\n"), last.slice(0, 120));
});

t("tin theo mốc: cảnh báo số chưa đủ đứng đầu tin; chưa nước nào có số hôm nay / hỏng hết vận đơn thì nói rõ, phần còn lại vẫn in", () => {
    const warn = "⚠️ SỐ CHƯA ĐỦ — sync đứng 3 giờ.";
    const c = plainText(digest({ ghiChu: [`${warn}\n\n`, warn, ""] }));
    assert.ok(c.split(warn).length - 1 === 1 && c.indexOf(warn) < c.indexOf("📈 HÔM NAY"), c);
    const none = plainText(digest({ rows: rowsOf().map((r) => ({ ...r, homNay: null, vanDon: r.vanDon ? { loi: "tracking HTTP 502" } : r.vanDon })) }));
    assert.ok(none.includes("📈 HÔM NAY · đang chạy\n⚠️ chưa có số hôm nay của thị trường nào\n\n📅 HÔM QUA 30/11 · đã chốt\n💰 Tiền ads: 13.490.000đ"), none);
    assert.ok(none.includes("🇹🇼 Đài Loan: 25,8tr · 31 đơn") && none.includes("📦 VẬN ĐƠN\n⚠️ chưa lấy được vận đơn của thị trường nào"), none);
    // Không nước nào theo dõi vận đơn (và không nước nào hỏng số): không có khối vận đơn.
    const noShip = plainText(digest({ rows: rowsOf().filter((r) => r.homNay || r.homQua).map((r) => ({ ...r, vanDon: null })) }));
    assert.ok(!noShip.includes("📦 VẬN ĐƠN") && noShip.startsWith("📊 BÁO CÁO 13:30 · 01/12 · 5 THỊ TRƯỜNG"), noShip);
});

t("tin theo mốc luôn vừa MỘT tin Telegram: nhiều thị trường quá thì bỏ dòng từng thị trường của hôm qua → của hôm nay → vận đơn; số tổng còn nguyên", () => {
    const text = digest();
    assert.strictEqual(splitMessage(text).length, 1);
    assert.ok(plainText(text).length < 1500 && toHtml(text).length < 4000 && (toHtml(text).match(/<(b|i|code|blockquote|a)[ >]/g) || []).length <= MAX_ENTITIES);
    // 60 thị trường tên dài: hai khối "từng thị trường" không còn vừa một tin.
    const big = Array.from({ length: 60 }, (_, i) => ({ ...rowsOf()[i % 2], n: { ma: `X${i}`, ten: `Thị trường thử nghiệm có tên rất dài số ${i + 1}`, flag: "🏳️" } }));
    const long = digest({ rows: big });
    const p = plainText(long);
    assert.ok(splitMessage(long).length === 1 && p.length <= MAX_CHARS && toHtml(long).length <= 4000 && (toHtml(long).match(/<(b|i|code|blockquote|a)[ >]/g) || []).length <= MAX_ENTITIES, `${p.length} ký tự`);
    assert.ok(p.includes("📊 BÁO CÁO 13:30 · 01/12 · 60 THỊ TRƯỜNG") && p.includes("📈 HÔM NAY · đang chạy\n💰 Tiền ads: ") && p.includes("📅 HÔM QUA 30/11 · đã chốt\n💰 Tiền ads: "), p.slice(0, 300));
    assert.ok(!p.includes("Thị trường thử nghiệm có tên rất dài số 60:"), "dòng từng thị trường bị bỏ trước, số tổng giữ");
});

console.log(`daily_form.test.js: ${ok}/${ok} PASS`);
