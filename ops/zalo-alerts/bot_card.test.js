// node bot_card.test.js   (không gọi mạng — Telegram, kho và nguồn số là bản giả)
// TIN NGÀY: một tin cho cả nhóm chung, gửi một lần, lượt mỗi giờ SỬA TẠI CHỖ; bấm nút thì CHÍNH tin đó đổi MÀN (Sỹ Anh 01/12/2026:
// "làm báo cáo ads tổng, vận đơn tổng và các nút về các thị trường riêng (trong thị trường riêng lại có các nút nhỏ như vận đơn,
// chi tiết camp…)"): 📊 Ads tổng · 📦 Vận đơn tổng · từng thị trường → 📊 Tổng quan · 📦 Vận đơn · 📋 Camp · 🔥 Đốt tiền · 📅 Hôm qua ·
// ⏰ Theo page. Kèm: lật trang, ▲▼ so cùng giờ hôm qua, /baocao chuyển tin, tin bị xoá tay, sang ngày mới, nước hỏng số, số chưa đủ.
process.env.TALPHA_MARKET_OVERRIDES_FILE = process.env.TALPHA_MARKET_OVERRIDES_FILE || "./_no_market_overrides.json";
const assert = require("assert");
const { TelegramError } = require("./telegram");
const { plainText, toHtml } = require("./tg_text");

let ok = 0;
const t = async (name, fn) => {
    try { await fn(); ok++; }
    catch (e) { console.error(`✗ ${name}`); throw e; }
};
const stub = (rel, exports) => { const id = require.resolve(rel); require.cache[id] = { id, filename: id, loaded: true, exports }; };
const clone = (v) => JSON.parse(JSON.stringify(v));

// ── kho giả ──
const mem = { state: {} };
stub("./bot_store", { getStore: () => ({ loadState: () => clone(mem.state), markState: (mut) => { mut(mem.state); return clone(mem.state); } }) });
const { vnDateStr, slotNumbersKey } = require("./bot_config");
const { dayBefore } = require("./commands");
const TODAY = vnDateStr(), YDAY = dayBefore(TODAY);

// ── Telegram giả (qua bot_session) ──
const tg = { calls: [], nextId: 100, editError: null, group: { id: "-1001111", name: "ADS + VẬN ĐƠN TAIWAN" }, shared: { id: "-1002222", name: "BÁO CÁO CHUNG" } };
const SHARED = ["AE", "JP", "VN"];        // ba nước nhận tin chung một nhóm; Đài có nhóm riêng; Singapore chưa có nhóm
const boardOf = (m) => (m === "TW" ? { key: tg.group.id, group: tg.group, markets: ["TW"] } : SHARED.includes(m) ? { key: tg.shared.id, group: tg.shared, markets: SHARED } : null);
stub("./bot_session", {
    enqueue: (fn) => fn(), boardOf,
    sendCard: async (text, group, opts = {}) => { const id = tg.nextId++; tg.calls.push({ op: "send", id, chat: group.id, text, buttons: opts.buttons }); return id; },
    editCard: async (group, id, text, opts = {}) => {
        if (tg.editError) throw tg.editError;
        const last = [...tg.calls].reverse().find((c) => (c.op === "send" || c.op === "edit") && c.id === id);
        const unchanged = !!last && last.text === text && JSON.stringify(last.buttons) === JSON.stringify(opts.buttons);
        tg.calls.push({ op: "edit", id, chat: group.id, text, buttons: opts.buttons, unchanged });
        return { unchanged };
    },
    deleteCard: async (group, id) => { tg.calls.push({ op: "delete", id }); return true; },
    clearCardButtons: async (group, id) => { tg.calls.push({ op: "clear", id }); return true; },
});

// ── nguồn số giả ──
const src = { ads: 1000000, chuaDu: false, failAll: false, failMarket: "", shipFail: false, campsFail: false, alerts: [], reportCalls: 0, liveCampCalls: 0 };
const FACTOR = { JP: 2, VN: 3 };          // số của Nhật gấp đôi, Việt Nam gấp ba — để soát khối từng nước và khối tổng
const fakeReport = (date, m) => {
    const k = (date === TODAY ? 1 : 2) * (FACTOR[m] || 1);
    const team = { ads: src.ads * k, mess: 40 * k, don: 4 * k, doanh_so: 4000000 * k, ty_le_chot: 10, phan_tram_ads: 25 };
    return { dateStr: date, team, rows: [{ mk: "Thương", ...team }], khongGan: null, camps: date === TODAY ? [{}, {}, {}] : [], chuaDu: src.chuaDu,
        canhBaoSo: src.chuaDu ? "⚠️ SỐ CHƯA ĐỦ — sync đứng 3 giờ.\n\n" : "", chuaCoSoHomNay: false,
        tinGop: `BẢN ĐỦ ${m} ${date === TODAY ? "HÔM NAY" : "HÔM QUA"}\n📋 CHI TIẾT CAMP · 3 camp\n🟢 ${m}/THƯƠNG/PHI/057\n🔴 ${m}/LỘC/PHI/072`,
        so: { ads: team.ads, don: team.don, mess: team.mess, doanh_so: team.doanh_so } };
};
stub("./bot_reports", {
    buildReport: async (m, date, isToday, label, stale, kind, slot, extra = {}) => {
        if (src.failAll || src.failMarket === m) throw new Error("market-report HTTP 500");
        src.reportCalls++;
        if (!isToday && !extra.khongCamp) src.liveCampCalls++;            // bản đủ của hôm qua (hỏi Meta + POS live): chỉ khi mở màn Hôm qua
        return fakeReport(date, m);
    },
    buildHourly: async (m) => ({ text: `⏰ THEO PAGE ${m}` }),
});
stub("./bot_sources", { fetchStale: async () => ({ okAge: 10, limit: 120, lastOkTs: Date.now() - 600000, loi: null }),
    getRealtime: async () => {
        if (src.campsFail) throw new Error("realtime HTTP 500");
        return { campaigns: [{ campaign_name: "JP/THƯƠNG/PHI/072 - Lucky Charm JP/8-9", spend_vnd: 450000, messages: 0 }, { campaign_name: "JP/THƯƠNG/PHI/011 - Lucky Silver JP/8-10", spend_vnd: 900000, messages: 12 }] };
    } });
const realShip = require("./shipment_alerts");
stub("./shipment_alerts", { ...realShip, fetchShipments: async (cfg, today, f, m) => {
    if (src.shipFail) throw new Error("tracking HTTP 502");
    return { market: { code: m, label: m, currency: "NT$" }, has_api_key: true, last_sync: { at: new Date().toISOString(), ok: true }, last_import: new Date().toISOString(),
        counts: { AvailableForPickup: 5, OutForDelivery: 2, InTransit: 3 }, totals: { at_store_value: 5000 }, shipments: src.alerts.map((a) => a.shipment), alerts: m === "VN" ? [] : src.alerts };
} });

const { sendDayCard, sendBoardCard, requestCardAction, cardNeedsHeal, hasCardToday, cardOf } = require("./bot_card");
const sharedBoard = boardOf("JP");
const ops = () => tg.calls.map((c) => `${c.op}:${c.id}`);
const reset = () => { tg.calls.length = 0; };
const body = (i = 0) => plainText(tg.calls[i].text);
const datas = (i = 0) => tg.calls[i].buttons.map((row) => row.map((b) => b.data));
const texts = (i = 0) => tg.calls[i].buttons.map((row) => row.map((b) => b.text));
const press = async (data, id = cardId, m = "JP") => { const r = requestCardAction(m, id, "Thương", data); await r.done; return r.answer; };
const alert = (tracking, customer) => ({ level: "gap", code: "giao_hong", days: 3,
    shipment: { tracking, order_id: `T${tracking}`, customer, phone: "0912345359", cod_local: 999, status: "DeliveryFailure", fail_count: 1, status_since: new Date(Date.now() - 3 * 86400000).toISOString(), source: "17track" } });
const sharedCard = () => mem.state.the[tg.shared.id];
const TOP_ROWS = [["the:tong:ads", "the:tong:vandon"], ["the:nuoc:AE", "the:nuoc:JP", "the:nuoc:VN"]];
let cardId;

(async () => {
    await t("hôm nay chưa có tin: gửi ĐÚNG MỘT tin cho cả nhóm chung, mở ở màn 📊 ADS TỔNG — nút Vận đơn tổng + mỗi thị trường một nút", async () => {
        src.alerts = [alert("K1", "Ana"), alert("K2", "Mei")];
        assert.strictEqual(hasCardToday(sharedBoard), false);
        const r = await sendBoardCard(sharedBoard, { mode: "auto", slot: "08:30" });
        cardId = r.id;
        assert.deepStrictEqual([r.action, r.nuoc, r.view, ops(), tg.calls[0].chat], ["moi", "tat", "ads", [`send:${cardId}`], tg.shared.id], "một tin, không phải mỗi nước một tin");
        const c = body();
        assert.ok(c.startsWith("📊 ADS TỔNG ") && c.includes("· 3 THỊ TRƯỜNG\n"), c.slice(0, 80));
        // Tổng = UAE 1 + Nhật 2 + Việt Nam 3 phần: ads 6tr, doanh số 24tr, 24 đơn, 240 mess; hôm qua gấp đôi.
        assert.ok(c.includes("📈 HÔM NAY · đang chạy\n💰 Tiền ads: 6.000.000đ\n🛍 Doanh số: 24.000.000đ\n📈 % Ads: 25,0%\n🛒 Đơn: 24  ·  💬 Mess: 240  ·  🎯 Chốt: 10,0%\n🔥 1 camp tiêu 450k chưa ra tin nhắn\n\n"
            + "📅 HÔM QUA ") && c.includes(" · đã chốt\n💰 Tiền ads: 12.000.000đ\n🛍 Doanh số: 48.000.000đ\n📈 % Ads: 25,0%\n🛒 Đơn: 48  ·  💬 Mess: 480  ·  🎯 Chốt: 10,0%\n\n👇"), c);
        // "ở cái mục tổng này mày chỉ lấy báo cáo tổng thôi, Đài Loan, Sing các thứ đã có trong các nút rồi" (Sỹ Anh 01/12/2026).
        assert.ok(!/NHẬT BẢN|VIỆT NAM|UAE\n|🥇|📦|📞|▲|▼/.test(c), "màn tổng không lặp khối từng thị trường, không lẫn vận đơn; chưa có số cùng giờ hôm qua → không ▲▼");
        assert.deepStrictEqual([datas(), texts()], [TOP_ROWS, [["● 📊 Ads tổng", "📦 Vận đơn tổng"], ["🇦🇪 UAE", "🇯🇵 Nhật Bản", "🇻🇳 Việt Nam"]]]);
        assert.deepStrictEqual({ ngay: sharedCard().ngay, id: sharedCard().id, nuoc: sharedCard().nuoc, xem: sharedCard().xem }, { ngay: TODAY, id: cardId, nuoc: "tat", xem: "ads" });
        assert.deepStrictEqual([cardOf("AE").id, cardOf("VN").id, hasCardToday(sharedBoard)], [cardId, cardId, true], "ba nước chung một tin");
        assert.deepStrictEqual(SHARED.map((m) => mem.state.vanDonSang[m].goi), [["K1", "K2"], ["K1", "K2"], []], "tin đầu ngày nhớ khách cần gọi của TỪNG nước");
        assert.strictEqual(src.liveCampCalls, 0, "số hôm qua lấy từ bảng đã chốt, không hỏi lại Meta + POS live");
    });

    await t("bấm 📦 Vận đơn tổng: CHÍNH tin đó đổi màn — tổng đơn xong / khách cần gọi + mỗi thị trường một khối; không gửi tin thứ hai", async () => {
        reset();
        const before = src.reportCalls;
        assert.strictEqual(await press("the:tong:vandon"), "", "số vừa lấy còn mới → đổi ngay, không cần chữ báo");
        assert.deepStrictEqual([ops(), src.reportCalls], [[`edit:${cardId}`], before], "sửa tại chỗ, dùng lại số vừa lấy");
        const c = body();
        assert.ok(c.startsWith("📦 VẬN ĐƠN TỔNG ") && c.includes("· 3 THỊ TRƯỜNG\n"), c.slice(0, 80));
        assert.ok(c.includes("📈 HÔM NAY\n✅ Giao / lấy xong: 0 đơn\n🚚 Đang giao: 6  ·  📦 Trên đường: 9\n📞 Cần gọi, nhắn: 4 khách\n📅 Hôm qua ") && c.includes(": giao / lấy xong 0 đơn\n\n👇"), c);
        assert.ok(!/UAE\n|NHẬT BẢN|VIỆT NAM|👤|Tiền ads/.test(c), "màn tổng không lặp khối từng thị trường");
        assert.deepStrictEqual([datas(), texts(), sharedCard().xem], [TOP_ROWS, [["📊 Ads tổng", "● 📦 Vận đơn tổng"], ["🇦🇪 UAE · 2", "🇯🇵 Nhật Bản · 2", "🇻🇳 Việt Nam"]], "vandon"],
            "số khách cần gọi của từng thị trường nằm ngay trên nút của nó");
        assert.ok((await press("the:tong:vandon")).includes("Đang ở đúng màn này"));
        assert.deepStrictEqual(ops(), [`edit:${cardId}`]);
        await press("the:tong:ads");
        assert.deepStrictEqual(texts(1)[1], ["🇦🇪 UAE", "🇯🇵 Nhật Bản", "🇻🇳 Việt Nam"], "về Ads tổng: nút thị trường không kèm số");
    });

    await t("bấm một thị trường: tin đổi sang màn Tổng quan của thị trường đó (ads + vận đơn rút gọn), kèm các nút nhỏ và nút ⬅️ Tổng", async () => {
        reset();
        await press("the:nuoc:JP");
        const c = body();
        assert.ok(c.startsWith("📊 🇯🇵 NHẬT BẢN · "), c.slice(0, 60));
        assert.ok(toHtml(tg.calls[0].text).includes("<code>0912345359</code>"), "SĐT khách chạm là chép");
        assert.ok(c.includes("📈 ADS\nHôm nay: 8tr · 8 đơn · ads 2tr · %ads 25%\n💬 80 mess · 🎯 chốt 10,0%\nHôm qua: 16tr · 16 đơn · ads 4tr · %ads 25%\n🥇 Thương 8tr · 8 đơn\n🔥 1 camp tiêu 450k chưa ra tin nhắn\n\n"
            + "📦 VẬN ĐƠN\n📦 Giao hôm nay 0 · hôm qua 0 · đang giao 2 · trên đường 3\n📞 gọi 2 khách giao hỏng / hẹn lại\n👤 Ana 0912345359 · Mei 0912345359"), c);
        assert.deepStrictEqual(datas(), [["the:tong:ads", "the:xem:tong:JP", "the:xem:vandon:JP"], ["the:xem:camp:JP", "the:xem:dottien:JP", "the:xem:homqua:JP"], ["the:xem:page:JP"]]);
        assert.deepStrictEqual(texts(), [["⬅️ Tổng", "● 📊 Tổng quan", "📦 Vận đơn · 2"], ["📋 Camp · 3", "🔥 Đốt tiền · 1", "📅 Hôm qua"], ["⏰ Theo page"]], "nút ghi số khách cần gọi / số camp / số camp đốt tiền");
        assert.deepStrictEqual([sharedCard().nuoc, sharedCard().xem, ops()], ["JP", "tong", [`edit:${cardId}`]]);
        assert.ok((await press("the:nuoc:TW")).includes("không có thị trường đó"), "Đài không nhận tin ở nhóm này");
    });

    await t("nút nhỏ trong thị trường: 📦 Vận đơn (danh sách khách + câu nhắn soạn sẵn) · 📋 Camp · 🔥 Đốt tiền · 📅 Hôm qua · ⏰ Theo page — đều là sửa tại chỗ", async () => {
        reset();
        await press("the:xem:vandon:JP");
        const ship = body(0);
        assert.ok(ship.startsWith("📦 🇯🇵 VẬN ĐƠN NHẬT BẢN · ") && ship.includes("👤 Ana · 0912345359") && ship.includes("💬 "), ship.slice(0, 400));
        assert.deepStrictEqual(texts(0)[0], ["⬅️ Tổng", "📊 Tổng quan", "● 📦 Vận đơn · 2"]);
        // Mở màn 📦 lần đầu trong ngày = câu nhắn đã tới tay người gọi → ghi sổ nhắc đúng nước đó, đúng MỘT lần.
        assert.deepStrictEqual([mem.state.vanDonDaGui.JP, mem.state.vanDonDaGui.AE, Object.keys(mem.state.vanDonNhac.JP).sort()], [TODAY, undefined, ["K1", "K2"]]);
        await press("the:xem:camp:JP");
        assert.ok(body(1).includes("BẢN ĐỦ JP HÔM NAY") && body(1).includes("🔴 JP/LỘC/PHI/072") && !toHtml(tg.calls[1].text).includes("<blockquote"), "màn Camp mở sẵn chi tiết");
        await press("the:xem:dottien:JP");
        assert.ok(body(2).startsWith("🔥 CAMP ĐỐT TIỀN KHÔNG RA TIN NHẮN · 1 camp"), body(2).slice(0, 80));
        assert.strictEqual(src.liveCampCalls, 0);
        await press("the:xem:homqua:JP");
        assert.ok(body(3).includes("BẢN ĐỦ JP HÔM QUA"));
        assert.strictEqual(src.liveCampCalls, 1, "bản đủ của hôm qua chỉ hỏi khi có người mở màn");
        await press("the:xem:page:JP");
        assert.strictEqual(body(4), "⏰ THEO PAGE JP");
        assert.ok(ops().every((o) => o === `edit:${cardId}`), "mọi màn đều là sửa tại chỗ cùng một tin");
        assert.ok((await press("the:xem:page:AE")).includes("không có mục đó"), "UAE không có ⏰ Theo page (chỉ Nhật)");
        // Nút của thị trường mang sẵn mã nước: người bấm ở thẻ UAE ra đúng UAE dù người khác vừa đổi tin sang Nhật.
        await press("the:xem:camp:AE");
        assert.ok(body(5).includes("BẢN ĐỦ AE HÔM NAY"));
        assert.deepStrictEqual([sharedCard().nuoc, sharedCard().xem], ["AE", "camp"]);
    });

    await t("⬅️ Tổng đưa tin về màn Ads tổng; nút lạ của bản cũ chỉ được trả lời", async () => {
        reset();
        await press("the:tong:ads");
        assert.ok(body().startsWith("📊 ADS TỔNG ") && JSON.stringify(datas()) === JSON.stringify(TOP_ROWS));
        assert.deepStrictEqual([sharedCard().nuoc, sharedCard().xem], ["tat", "ads"]);
        assert.ok((await press("the:capnhat")).includes("bản cũ"));
        assert.deepStrictEqual(ops(), [`edit:${cardId}`]);
    });

    await t("lượt mỗi giờ: SỬA TẠI CHỖ, GIỮ màn đang mở, chụp số của MỌI nước để mai cùng giờ so", async () => {
        await press("the:xem:vandon:AE");
        reset();
        src.ads = 1500000;
        const r = await sendBoardCard(sharedBoard, { mode: "auto", slot: "09:30" });
        assert.deepStrictEqual([r.nuoc, r.view, ops()], ["AE", "vandon", [`edit:${cardId}`]], "đang xem danh sách khách UAE thì lượt cập nhật không kéo về màn khác");
        assert.deepStrictEqual(SHARED.map((m) => mem.state.soMoc[slotNumbersKey(m, "09:30")]), [1, 2, 3].map((k) => ({ ngay: TODAY, so: { ads: 1500000 * k, don: 4 * k, mess: 40 * k, doanh_so: 4000000 * k } })));
        assert.ok(mem.state.soMoc[slotNumbersKey("JP", "08:30")], "lượt gửi 08:30 cũng chụp số");
        assert.deepStrictEqual(sharedCard().soSanh, { moc: "09:30", truoc: {} });
    });

    await t("có số cùng giờ hôm qua: ▲▼ ở Tổng quan từng thị trường; ở Ads tổng chỉ khi MỌI nước đều so được — ghi rõ so với mốc nào", async () => {
        await press("the:tong:ads");
        reset();
        mem.state.soMoc[slotNumbersKey("AE", "10:30")] = { ngay: YDAY, so: { ads: 1200000, don: 6, mess: 40, doanh_so: 5000000 } };
        mem.state.soMoc[slotNumbersKey("JP", "10:30")] = { ngay: YDAY, so: { ads: 3000000, don: 8, mess: 60, doanh_so: 8000000 } };
        mem.state.soMoc[slotNumbersKey("VN", "10:30")] = { ngay: dayBefore(YDAY), so: { ads: 1, don: 1, mess: 1, doanh_so: 1 } };      // số của hôm kia: không dùng
        await sendBoardCard(sharedBoard, { mode: "auto", slot: "10:30" });
        assert.ok(body().includes("💰 Tiền ads: 9.000.000đ\n") && !body().includes("▲") && !body().includes("so với"), "Việt Nam chưa có số 10:30 hôm qua → tổng không ▲▼ (so thiếu nước là ▲ giả)");
        await press("the:nuoc:AE");
        assert.ok(body(1).includes("▲▼ so với 10:30 hôm qua") && body(1).includes("Hôm nay: 4tr ▼20% · 4 đơn ▼2 · ads 1,5tr ▲25% · %ads 38%\n💬 40 mess = · 🎯 chốt 10,0%"), body(1));
        await press("the:nuoc:VN");
        assert.ok(body(2).includes("Hôm nay: 12tr · 12 đơn · ads 4,5tr · %ads 38%\n") && !body(2).includes("so với"), "Việt Nam chưa có số cũ → màn của nó không ▲▼");
        assert.deepStrictEqual([Object.keys(sharedCard().soSanh.truoc), mem.state.soMoc[slotNumbersKey("AE", "10:30")].ngay], [["AE", "JP"], TODAY]);
        // Cả ba nước đều có số cùng giờ hôm qua → Ads tổng in ▲▼: hôm qua 6tr ads · 20tr · 20 đơn · 200 mess; nay 9tr · 24tr · 24 đơn · 240 mess.
        for (const [m, k] of [["AE", 1], ["JP", 2], ["VN", 2]]) mem.state.soMoc[slotNumbersKey(m, "11:30")] = { ngay: YDAY, so: { ads: 1200000 * k, don: 4 * k, mess: 40 * k, doanh_so: 4000000 * k } };
        await press("the:tong:ads");
        reset();
        await sendBoardCard(sharedBoard, { mode: "auto", slot: "11:30" });
        assert.ok(body().includes("💰 Tiền ads: 9.000.000đ ▲50%\n🛍 Doanh số: 24.000.000đ ▲20%\n📈 % Ads: 37,5%\n🛒 Đơn: 24 ▲4  ·  💬 Mess: 240 ▲40  ·  🎯 Chốt: 10,0%\n🔥 1 camp tiêu 450k chưa ra tin nhắn\n▲▼ so với 11:30 hôm qua"), body());
        await press("the:nuoc:JP");
    });

    await t("màn dài hơn một tin (đông khách): chia TRANG, lật bằng nút ngay trong tin", async () => {
        const saved = src.alerts;
        src.alerts = Array.from({ length: 14 }, (_, i) => alert(`P${i}`, `Khách ${i}`));
        const realNow = Date.now;
        Date.now = () => realNow() + 120_000;                 // qua tuổi số giữ sẵn → lấy số mới (14 khách)
        try {
            reset();
            assert.ok((await press("the:xem:vandon:JP")).startsWith("⏳ Đang lấy số"), "số giữ sẵn đã cũ → báo đang lấy số");
            assert.deepStrictEqual(datas()[0], ["the:trang:0:JP:vandon", "the:trang:0:JP:vandon", "the:trang:1:JP:vandon"]);
            assert.ok(/^Trang 1\/\d+$/.test(texts()[0][1]) && body().length <= 3900);
            await press("the:trang:1:JP:vandon");
            assert.ok(texts(1)[0][1].startsWith("Trang 2/") && body(1) !== body(0));
            assert.deepStrictEqual([sharedCard().nuoc, sharedCard().xem, sharedCard().trang], ["JP", "vandon", 1]);
            assert.ok(ops().every((o) => o === `edit:${cardId}`));
            // Ít khách lại: trang đang mở không còn → về trang cuối còn có, không lỗi.
            src.alerts = saved;
            await sendBoardCard(sharedBoard, { mode: "auto" });
            assert.strictEqual(sharedCard().trang, 0);
        } finally { Date.now = realNow; src.alerts = saved; }
    });

    await t("gõ /baocao: tin CHUYỂN xuống cuối nhóm — gửi tin mới rồi xoá tin cũ, vẫn một tin mỗi ngày, về màn Ads tổng", async () => {
        reset();
        const r = await sendDayCard("VN", { mode: "move" });
        assert.deepStrictEqual([r.action, r.nuoc, r.view, ops()], ["chuyen", "tat", "ads", [`send:${r.id}`, `delete:${cardId}`]]);
        assert.ok(body().startsWith("📊 ADS TỔNG") && body().includes("▲▼ so với 11:30 hôm qua"), "vẫn so với mốc đang so");
        cardId = r.id;
        // Bấm nút trên một tin cũ khi tin hôm nay ở chỗ khác: đổi màn tin hôm nay, báo người bấm nhìn xuống.
        reset();
        assert.ok((await press("the:tong:vandon", 100)).includes("tin hôm nay ở phía dưới"));
        assert.deepStrictEqual(ops(), [`edit:${cardId}`]);
        await press("the:tong:ads");
    });

    await t("tin bị ai đó xoá tay: lượt cập nhật kế tiếp gửi tin mới; lỗi khác khi sửa thì ném lỗi, KHÔNG gửi tin thứ hai", async () => {
        reset();
        tg.editError = new TelegramError("Telegram không trả lời", { timeout: true });
        await assert.rejects(() => sendBoardCard(sharedBoard, { mode: "auto", slot: "12:00" }), /không trả lời/);
        assert.deepStrictEqual([ops(), sharedCard().id], [[], cardId]);
        assert.strictEqual(mem.state.soMoc[slotNumbersKey("AE", "12:00")], undefined, "lượt hỏng không ghi gì — mốc thử lại vòng sau");
        tg.editError = new TelegramError("Telegram từ chối editMessageText: Bad Request: message to edit not found", { code: 400, description: "Bad Request: message to edit not found" });
        const r = await sendBoardCard(sharedBoard, { mode: "auto", slot: "12:00" });
        tg.editError = null;
        assert.deepStrictEqual([r.action, ops()], ["moi", [`send:${r.id}`]], "không xoá gì — tin cũ đã mất");
        cardId = r.id;
    });

    await t("một nước hỏng số: màn tổng vẫn đi, ghi rõ nước thiếu; vận đơn / camp Meta hỏng thì thiếu đúng phần đó; hỏng hết thì KHÔNG gửi", async () => {
        reset();
        src.failMarket = "VN"; src.shipFail = true; src.campsFail = true;
        await sendBoardCard(sharedBoard, { mode: "auto", slot: "12:30" });
        const c = body();
        assert.ok(c.includes("💰 Tiền ads: 4.500.000đ") && c.includes("chưa gồm Việt Nam (chưa có số hôm nay)") && !c.includes("🔥"), c);
        assert.deepStrictEqual([mem.state.soMoc[slotNumbersKey("VN", "12:30")], !!mem.state.soMoc[slotNumbersKey("AE", "12:30")]], [undefined, true], "nước hỏng số không chụp");
        const realNow = Date.now;
        Date.now = () => realNow() + 120_000;                 // qua tuổi số giữ sẵn: màn Vận đơn tổng lấy số mới (đang hỏng)
        try {
            await press("the:tong:vandon");
            assert.ok(body(1).includes("📈 HÔM NAY\n⚠️ chưa lấy được vận đơn của thị trường nào"), body(1));
            await press("the:nuoc:AE");
            assert.ok(body(2).includes("📦 VẬN ĐƠN\n📦 chưa lấy được vận đơn (tracking HTTP 502)") && body(2).includes("Hôm nay: 4tr"), "vào thị trường: số ads vẫn đủ, phần vận đơn ghi rõ lỗi");
            assert.ok((await press("the:nuoc:VN")).startsWith("⏳"), "Việt Nam hỏng số: tin giữ màn cũ (lỗi ghi log), không gửi gì");
            assert.strictEqual(tg.calls.length, 3);
            await press("the:tong:ads");
        } finally { Date.now = realNow; }
        src.failMarket = ""; src.shipFail = false; src.campsFail = false; src.failAll = true;
        reset();
        await assert.rejects(() => sendBoardCard(sharedBoard, { mode: "auto", slot: "13:30" }), /chưa lấy được số ads/);
        assert.deepStrictEqual(ops(), []);
        src.failAll = false;
    });

    await t("số chưa đủ: tin mang cảnh báo + cờ để vòng rà dựng lại, KHÔNG nhớ số thiếu; sync đủ thì cờ tự hết — không có tin đính chính riêng", async () => {
        reset();
        src.chuaDu = true;
        const r1 = await sendBoardCard(sharedBoard, { mode: "auto", slot: "14:30" });
        assert.ok(r1.chuaDu && cardNeedsHeal(sharedBoard) && cardNeedsHeal("JP"));
        assert.strictEqual(body().split("⚠️ SỐ CHƯA ĐỦ").length - 1, 1, "ba nước cùng một cảnh báo → in một lần");
        assert.strictEqual(mem.state.soMoc[slotNumbersKey("AE", "14:30")], undefined, "mai so với số thiếu là ▲ giả");
        src.chuaDu = false;
        const r2 = await sendBoardCard(sharedBoard, { mode: "auto" });
        assert.ok(!r2.chuaDu && !cardNeedsHeal(sharedBoard) && !body(1).includes("SỐ CHƯA ĐỦ"));
        assert.strictEqual(sharedCard().soSanh.moc, "14:30", "lượt dựng lại không có mốc: giữ mốc đang so");
        assert.ok(ops().every((o) => o === `edit:${cardId}`), "sửa tại chỗ, không gửi thêm tin nào");
    });

    await t("sang ngày mới: gửi tin mới ở màn Ads tổng, tin hôm qua ở lại nhưng bị gỡ nút; bấm nút trên tin ngày cũ thì gửi tin hôm nay", async () => {
        reset();
        mem.state.the[tg.shared.id] = { ...sharedCard(), ngay: YDAY, id: 90, nuoc: "JP", xem: "camp" };
        assert.strictEqual(hasCardToday(sharedBoard), false);
        const pressed = requestCardAction("AE", 90, "Thương", "the:xem:camp:JP");
        assert.ok(pressed.answer.includes("Tin này của ngày cũ"), pressed.answer);
        await pressed.done;
        assert.deepStrictEqual([ops().length, ops()[1]], [2, "clear:90"]);
        assert.ok(body().startsWith("📊 ADS TỔNG"), "tin ngày mới không theo màn của hôm qua");
        assert.deepStrictEqual({ ngay: sharedCard().ngay, nuoc: sharedCard().nuoc, xem: sharedCard().xem }, { ngay: TODAY, nuoc: "tat", xem: "ads" });
    });

    await t("nhóm chỉ một thị trường (Đài): tin mở thẳng màn Tổng quan của nước đó, không có tầng tổng / nút ⬅️ Tổng; nước chưa có nhóm thì báo lỗi rõ", async () => {
        reset();
        const r = await sendDayCard("TW", { mode: "auto", slot: "08:30" });
        assert.deepStrictEqual([r.action, r.nuoc, r.view, tg.calls[0].chat], ["moi", "TW", "tong", tg.group.id]);
        assert.ok(body().startsWith("📊 🇹🇼 ĐÀI LOAN · ") && body().includes("📈 ADS\n") && body().includes("📦 VẬN ĐƠN\n"), body());
        assert.deepStrictEqual(datas(), [["the:xem:tong:TW", "the:xem:vandon:TW", "the:xem:camp:TW"], ["the:xem:dottien:TW", "the:xem:homqua:TW"]]);
        assert.ok((await press("the:tong:ads", r.id, "TW")).includes("không có thị trường đó"));
        await press("the:xem:camp:TW", r.id, "TW");
        assert.ok(body(1).includes("BẢN ĐỦ TW HÔM NAY"));
        reset();
        await assert.rejects(() => sendDayCard("SG", { mode: "auto" }), /chưa có nhóm Telegram cho SG/);
        assert.deepStrictEqual(ops(), []);
    });

    console.log(`bot_card.test.js: ${ok}/${ok} PASS`);
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
