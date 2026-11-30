// node daily_card.test.js   (không gọi mạng) — số dưới đây là số DỰNG.
// THẺ NGÀY (30/11/2026): một tin gộp ads + vận đơn, luôn vừa một tin Telegram.
const assert = require("assert");
const { buildDayCard } = require("./daily_card");
const { buildShipmentCardSection } = require("./shipment_card");
const { buildMarketReport } = require("./daily_report");
const { MARKETS } = require("./rules");
const { plainText, toHtml, splitMessage } = require("./tg_text");

let ok = 0;
const t = async (name, fn) => {
    try { await fn(); ok++; }
    catch (e) { console.error(`✗ ${name}`); throw e; }
};

const TODAY = "2026-11-30", YDAY = "2026-11-29";
const REPORT = { thang: "2026-11", ghi_luc: "2026-11-30T11:21:00Z", khong_gan: "(không gán)", nuoc: { Taiwan: {
    [YDAY]: { Thuong: { ads: 3450000, mess: 131, don: 17, doanh_so: 15380000 }, Loc: { ads: 2380000, mess: 82, don: 9, doanh_so: 7920000 }, "(không gán)": { ads: 0, mess: 0, don: 2, doanh_so: 1640000 } },
    [TODAY]: { Thuong: { ads: 2210000, mess: 86, don: 11, doanh_so: 9870000 }, Loc: { ads: 1640000, mess: 55, don: 5, doanh_so: 4350000 } } },
    Japan: { [TODAY]: { Thang: { ads: 300000, mess: 12, don: 0, doanh_so: 0 } } } } };
const CAMPS = [{ campaign_name: "TW/THƯƠNG/PHI/057 - SET12/Golden Fortune Energy Necklace TW/4-10", spend_vnd: 1400000, messages: 55, orders: 8, revenue_vnd: 7200000 }];
const report = (date, intraday, extra = {}) => buildMarketReport({ recWasteSpend: 300000 }, date, { nuoc: "TW", docBan: () => REPORT,
    layRealtime: async () => ({ campaigns: CAMPS }), fetch: async () => { throw new Error("không gọi mạng"); }, intraday, ...extra });

const vnIso = (d, time = "10:00") => new Date(Date.parse(`${d}T${time}:00+07:00`)).toISOString();
const ship = (o = {}) => ({ tracking: "18024614", track17_code: "73N18024614", order_id: "T1466", customer: "Ghen", phone: "0975475359",
    store_name: "全家新城康樂店", cod_local: 1499, status: "AvailableForPickup", status_since: vnIso("2026-11-24"), source: "17track", ...o });
const alert = (code, o = {}, s = {}) => ({ level: "gap", code, title: "", detail: "", days: 3, ...o, shipment: ship(s) });
const TW = (o = {}) => ({ market: { code: "TW", label: "Đài Loan", currency: "NT$" }, has_api_key: true,
    last_sync: { at: "2026-11-29T23:05:00Z", ok: true, quota: { total: 600, used: 385, remain: 215 } }, last_import: "2026-11-29T23:01:00Z",
    counts: { AvailableForPickup: 49 }, totals: { at_store_value: 49711 }, shipments: [], alerts: [], ...o });
const NOW = Date.parse("2026-11-30T01:30:00Z");
const fitsOneMessage = (text) => splitMessage(text).length === 1;

(async () => {
    const n = MARKETS.TW;
    const [today, yday] = [await report(TODAY, true), await report(YDAY, false, { khongCamp: true })];

    await t("báo cáo trả số có cấu trúc cho thẻ; khongCamp không hỏi Meta + POS live cho hôm qua", async () => {
        assert.strictEqual(today.team.don, 16);
        assert.deepStrictEqual(today.rows.map((r) => r.mk), ["Thương", "Lộc"]);
        assert.strictEqual(today.camps.length, 1);
        let asked = false;
        const y = await report(YDAY, false, { khongCamp: true, layRealtime: async () => { asked = true; return { campaigns: [] }; } });
        assert.strictEqual(asked, false);
        assert.strictEqual(y.loiCamp, "", "không hỏi thì cũng không phải lỗi");
        assert.strictEqual(y.khongGan.don, 2);
    });

    await t("thẻ: ads hôm nay (một dòng một ý) + xếp hạng + hôm qua gọn + vận đơn — MỘT tin", () => {
        const sec = buildShipmentCardSection(TW(), { today: TODAY, nowTs: NOW });
        const text = buildDayCard({ n, today: TODAY, nowTime: "14:10", syncTime: "13:21", homNay: today, homQua: yday, moc: [], ghiChu: [], vanDon: sec });
        const c = plainText(text);
        assert.strictEqual(c.split("\n")[0], "📊 🇹🇼 ĐÀI LOAN · 30/11");
        assert.strictEqual(c.split("\n")[1], "🕐 Cập nhật 14:10 · sync 13:21 ✓ · thẻ tự sửa tại các mốc giờ");
        assert.ok(c.includes("📈 ADS HÔM NAY · đang chạy\n💰 Tiền ads: 3.850.000đ\n🛍 Doanh số: 14.220.000đ\n📈 % Ads: 27,1%\n🛒 Đơn: 16  ·  💬 Mess: 141  ·  🎯 Chốt: 11,3%"), c);
        assert.ok(c.includes("🥇 Thương — 9,9tr · 11 đơn · ads 2,2tr · %ads 22%\n🥈 Lộc — 4,3tr · 5 đơn"), c);
        // Số đầu khối = MỌI đơn đã chốt của shop POS (Sỹ Anh chốt 29/11/2026): 26 đơn của người trong team + 2 đơn chưa gán (1,64tr).
        assert.ok(c.includes("📅 HÔM QUA 29/11 · đã chốt\n💰 5.830.000đ ads · 🛍 24.940.000đ · 📈 23,4%\n🛒 28 đơn · 💬 213 mess · 🎯 chốt 13,1%\n🥇 Thương 15,4tr · 🥈 Lộc 7,9tr"), c);
        assert.ok(c.indexOf("ADS HÔM NAY") < c.indexOf("HÔM QUA") && c.indexOf("HÔM QUA") < c.indexOf("📦 VẬN ĐƠN"), "thứ tự khối ban ngày");
        assert.ok(!c.includes("CHI TIẾT CAMP") && !c.includes("TW/THƯƠNG/PHI"), "chi tiết camp không nằm trong thẻ — lấy bằng nút");
        assert.ok(fitsOneMessage(text));
    });

    await t("buổi sáng: khối HÔM QUA đứng trước số hôm nay", () => {
        const c = plainText(buildDayCard({ n, today: TODAY, nowTime: "08:30", homNay: today, homQua: yday, homQuaTruoc: true }));
        assert.ok(c.indexOf("HÔM QUA 29/11") < c.indexOf("ADS HÔM NAY"), c);
    });

    await t("các mốc đã qua: số CHỤP tại mốc + ▲▼ so cùng mốc hôm qua; mốc chưa có số hôm qua thì không ▲▼", () => {
        const c = plainText(buildDayCard({ n, today: TODAY, nowTime: "18:02", homNay: today, homQua: yday, moc: [
            { moc: "13:00", so: { ads: 2900000, don: 9, mess: 101, doanh_so: 8100000 }, truoc: { ads: 2600000, don: 11, mess: 96, doanh_so: 9300000 }, nhan: "cùng mốc hôm qua" },
            { moc: "18:00", so: today.so, truoc: null, nhan: "cùng mốc hôm qua" }] }));
        assert.ok(c.includes("📍 13:00: ads 2,9tr ▲12% · DS 8,1tr ▼13% · 9 đơn ▼2 · 101 mess ▲5"), c);
        assert.ok(c.includes("📍 18:00: ads 3,9tr · DS 14,2tr · 16 đơn · 141 mess"), c);
        assert.ok(c.includes("▲▼ so với cùng mốc hôm qua"));
        // Số hôm nay đang chạy KHÔNG mang ▲▼ (bấm cập nhật lúc 15:30 mà so với cả ngày hôm qua là báo động giả).
        assert.ok(c.includes("💰 Tiền ads: 3.850.000đ\n"), c);
    });

    await t("một phần hỏng không chặn thẻ: thiếu số hôm nay / hôm qua / vận đơn thì ghi rõ, phần còn lại vẫn đủ", () => {
        const c = plainText(buildDayCard({ n, today: TODAY, nowTime: "09:00", homNay: null, loiHomNay: "market-report HTTP 500", homQua: yday, vanDon: { loi: "tracking HTTP 502" } }));
        assert.ok(c.includes("chưa lấy được số hôm nay (market-report HTTP 500) — bấm Cập nhật để thử lại"), c);
        assert.ok(c.includes("📅 HÔM QUA 29/11 · đã chốt\n💰 5.830.000đ ads"));
        assert.ok(c.includes("chưa lấy được danh sách vận đơn (tracking HTTP 502)"));
        const noYday = plainText(buildDayCard({ n, today: TODAY, nowTime: "09:00", homNay: today, homQua: null, loiHomQua: "Sheet chưa có dòng ngày 2026-11-29" }));
        assert.ok(noYday.includes("chưa lấy được số hôm qua (Sheet chưa có dòng ngày 2026-11-29)") && noYday.includes("💰 Tiền ads: 3.850.000đ"));
        assert.ok(!plainText(buildDayCard({ n, today: TODAY, nowTime: "09:00", homNay: today, homQua: yday, vanDon: null })).includes("VẬN ĐƠN"), "nước chưa theo dõi vận đơn: không có khối vận đơn");
    });

    await t("số chưa đủ: cảnh báo đứng đầu thẻ; hôm qua chưa có vòng sync sau 00:00 thì khối hôm qua ghi rõ", async () => {
        const stale = { okAge: 400, limit: 120, lastOkTs: Date.parse("2026-11-29T16:00:00Z"), loi: null };
        const tStale = await report(TODAY, true, { stale });
        const yStale = await report(YDAY, false, { khongCamp: true, stale });
        assert.ok(tStale.chuaDu && yStale.chuaDu);
        const c = plainText(buildDayCard({ n, today: TODAY, nowTime: "08:30", homNay: tStale, homQua: yStale }));
        assert.ok(c.split("\n").slice(0, 5).join("\n").includes("⚠️ SỐ CHƯA ĐỦ — sync đứng"), c);
        assert.ok(c.includes("⚠️ số hôm qua chưa đủ — chưa có vòng sync nào chạy sau 00:00, thẻ tự sửa khi sync xong"));
    });

    await t("nước chưa nối shop POS: chỉ tiền ads + tin nhắn", async () => {
        const saved = MARKETS.JP.sapChay;
        MARKETS.JP.sapChay = true;
        try {
            const jp = await buildMarketReport({}, TODAY, { nuoc: "JP", docBan: () => REPORT, layRealtime: async () => ({ campaigns: [] }), fetch: async () => { throw new Error("x"); }, intraday: true });
            const c = plainText(buildDayCard({ n: MARKETS.JP, today: TODAY, nowTime: "10:00", homNay: jp, homQua: null }));
            assert.ok(c.includes("💰 Tiền ads: 300.000đ\n💬 Mess: 12 · 25k/mess") && c.includes("chưa nối shop POS") && !c.includes("% Ads"), c);
        } finally { MARKETS.JP.sapChay = saved; }
    });

    // ── Phần vận đơn của thẻ ──
    const ALERTS = [
        alert("sap_bi_tra_ve", { days_left: 0 }, { order_id: "T1577", tracking: "K0", customer: "Ana", phone: "0912345359", cod_local: 1399 }),
        alert("sap_bi_tra_ve", { days_left: 2 }, { order_id: "T1602", tracking: "K2", customer: "Mei Ling", phone: "0933112864" }),
        alert("toi_cua_hang", { level: "nhac", days: 1, days_left: 6 }, { order_id: "T1701", tracking: "M1", status_since: vnIso(YDAY) }),
    ];
    const SHIPPED = [ship({ tracking: "A", status: "Delivered", status_since: vnIso(YDAY), cod_local: 999 }), ship({ tracking: "D", status: "AvailableForPickup", status_since: vnIso(YDAY) }),
        ship({ tracking: "E", status: "Exception", sub_status: "Exception_Returning", status_since: vnIso(YDAY), cod_local: 799 })];

    await t("vận đơn Đài: số hôm qua · hôm nay, tồn cửa hàng, việc phải làm + khách gấp nhất; KHÔNG kèm câu nhắn soạn sẵn", () => {
        const r = buildShipmentCardSection(TW({ shipments: SHIPPED, alerts: ALERTS }), { today: TODAY, nowTs: NOW, phuTrach: { ten: "Thương", uid: "5551234567" } });
        const c = plainText(r.lines.join("\n"));
        assert.ok(c.startsWith("📦 VẬN ĐƠN · 17TRACK 06:05 ✓\nHôm qua 29/11: ✅ lấy 1 đơn · 999 NT$ · 🏪 mới tới 1 · ↩️ hoàn 1 · 799 NT$\nHôm nay: ✅ lấy 0 đơn · 🏪 mới tới 0\n🏪 Đang nằm cửa hàng: 49 đơn · 49.711 NT$"), c);
        assert.ok(c.includes("☎️ @Thương · GỌI 2 KHÁCH SẮP BỊ TRẢ VỀ · nhắn 1 khách mới tới"), c);
        assert.ok(c.includes("1. T1577 · Ana · 0912345359 · 1.399 NT$ · HẾT HẠN HÔM NAY\n2. T1602 · Mei Ling · 0933112864 · 1.499 NT$ · còn 2 ngày"), c);
        assert.ok(c.includes("Danh sách đủ + câu nhắn soạn sẵn: bấm 📞 Khách dưới thẻ.") && !c.includes("💬") && !c.includes("Hi Ana"), "câu nhắn khách chỉ có trong danh sách lấy bằng nút");
        const html = toHtml(r.lines.join("\n"));
        assert.ok(html.includes('<a href="tg://user?id=5551234567">@Thương</a>') && html.includes("<code>0912345359</code>") && html.includes("<blockquote expandable>1. T1577"));
        assert.deepStrictEqual(r.dem, { goi: 2, moiToi: 1, nhacLai: 0, sapGiao: 0, nenHuy: 0, viec: 3 });
        assert.deepStrictEqual(r.ds, { goi: ["K0", "K2"], moiToi: ["M1"], nhacLai: [], sapGiao: [] }, "bot lưu để chiều tối chấm");
    });

    await t("không có việc: nói rõ; nước giao tận nhà: đang đi giao / trên đường thay cho tồn cửa hàng", () => {
        assert.ok(plainText(buildShipmentCardSection(TW(), { today: TODAY, nowTs: NOW }).lines.join("\n")).includes("☎️ Không có khách nào phải gọi, nhắn hôm nay ✅"));
        const sg = buildShipmentCardSection({ ...TW(), market: { code: "SG", label: "Singapore", currency: "SGD" }, counts: { InTransit: 30, InfoReceived: 7, OutForDelivery: 1 },
            shipments: [ship({ tracking: "S1", status: "Delivered", status_since: vnIso(TODAY), cod_local: 69 })] }, { today: TODAY, nowTs: NOW });
        const c = plainText(sg.lines.join("\n"));
        assert.ok(c.includes("Hôm nay: ✅ giao 1 đơn · 69 SGD") && c.includes("🚚 Đang đi giao: 1 đơn · 📦 Trên đường: 37 đơn") && !c.includes("cửa hàng"), c);
    });

    await t("chiều tối: chấm danh sách của thẻ đầu ngày — đã lấy (cứu bao nhiêu), còn chờ, bị trả về", () => {
        const now = [ship({ tracking: "K0", order_id: "T1577", status: "Delivered", status_since: vnIso(TODAY, "14:00"), cod_local: 1399 }), ship({ tracking: "K2", order_id: "T1602" }),
            ship({ tracking: "K3", status: "Exception", sub_status: "Exception_Returning", status_since: vnIso(TODAY) })];
        const c = plainText(buildShipmentCardSection(TW({ shipments: now, alerts: [ALERTS[1]] }), { today: TODAY, nowTs: NOW, sangNay: { goi: ["K0", "K2", "K3"], moiToi: [] } }).lines.join("\n"));
        assert.ok(c.includes("📋 Sáng nay cần gọi 3: ✅ 1 đã lấy (cứu 1.399 NT$) · ⏳ 1 chưa · ❌ 1 bị trả về"), c);
        // Sáng sớm chưa ai lấy, chưa ai bị trả: không in dòng chấm (lặp lại đúng danh sách vừa in ở trên).
        const early = plainText(buildShipmentCardSection(TW({ shipments: [ship({ tracking: "K2" })], alerts: [ALERTS[1]] }), { today: TODAY, nowTs: NOW, sangNay: { goi: ["K2"] } }).lines.join("\n"));
        assert.ok(!early.includes("Sáng nay cần gọi"));
    });

    await t("ngày đông khách + đông người: thẻ VẪN một tin — khách gấp chỉ in vài người, còn lại trỏ sang nút", () => {
        const many = Array.from({ length: 40 }, (_, i) => alert("sap_bi_tra_ve", { days_left: 1 }, { order_id: `X${i}`, tracking: `K${i}`, customer: `Khách số ${i} tên rất dài`, phone: `09${String(i).padStart(8, "0")}` }));
        const sec = buildShipmentCardSection(TW({ alerts: many }), { today: TODAY, nowTs: NOW });
        assert.ok(plainText(sec.lines.join("\n")).includes("… còn 34 khách nữa"));
        assert.strictEqual(sec.ds.goi.length, 40, "danh sách lưu để chấm vẫn đủ 40");
        const crowd = { ...today, rows: Array.from({ length: 30 }, (_, i) => ({ mk: `Marketer ${i}`, ads: 1e6, mess: 10, don: 2, doanh_so: 3e6, phan_tram_ads: 33 })) };
        const text = buildDayCard({ n, today: TODAY, nowTime: "22:00", homNay: crowd, homQua: yday, vanDon: sec,
            moc: ["13:00", "18:00", "22:00"].map((moc) => ({ moc, so: today.so, truoc: yday.so, nhan: "cùng mốc hôm qua" })) });
        assert.ok(fitsOneMessage(text), `thẻ dài ${plainText(text).length} ký tự`);
        assert.ok(plainText(text).includes("… và 24 người nữa"));
    });

    console.log(`daily_card.test.js: ${ok}/${ok} PASS`);
})().catch((e) => { console.error(e); process.exit(1); });
