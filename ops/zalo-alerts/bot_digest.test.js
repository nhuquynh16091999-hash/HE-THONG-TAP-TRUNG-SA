// node bot_digest.test.js   (không gọi mạng — Telegram, kho và nguồn số là bản giả; bot_card.js + daily_form.js là bản thật)
// TIN THEO MỐC của NHÓM THỨ HAI (Sỹ Anh 10/12/2026: "tạo 1 nhóm mới để làm nơi gửi báo cáo vào, tách riêng với nhóm cũ" · "tự động
// gửi mỗi ngày 3 tin là 8h sáng, 13h30 chiều và 22h đêm"): mỗi mốc MỘT tin MỚI, số từng thị trường in ngay trong tin,
// ▲▼ so với chính mốc đó hôm qua, không đụng tin ngày của nhóm chung. Dưới tin có NÚT như tin ngày ("ở chỗ này làm thêm các nút
// như giao diện cũ"): bấm thì CHÍNH tin đó đổi màn, "⬅️ Tổng" về đúng bản báo cáo của mốc, chỉ tin mới nhất có nút.
process.env.TALPHA_MARKET_OVERRIDES_FILE = process.env.TALPHA_MARKET_OVERRIDES_FILE || "./_no_market_overrides.json";
const assert = require("assert");
const { plainText } = require("./tg_text");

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
const { vnDateStr, vnHHMM, MARKET_CODES, slotNumbersKey, ddmm } = require("./bot_config");
const { dayBefore } = require("./commands");
const { MARKETS } = require("./rules");
const TODAY = vnDateStr(), YDAY = dayBefore(TODAY);

// ── Telegram giả (qua bot_session) ──
const tg = { calls: [], nextId: 500, board: null, editError: null };
stub("./bot_session", {
    enqueue: (fn) => Promise.resolve().then(fn), boardOf: () => tg.board,
    sendCard: async (text, group, opts = {}) => { const id = tg.nextId++; tg.calls.push({ op: "send", id, chat: group.id, text, buttons: opts.buttons }); return id; },
    editCard: async (group, id, text, opts = {}) => { if (tg.editError) throw tg.editError; tg.calls.push({ op: "edit", id, chat: group.id, text, buttons: opts.buttons }); return { unchanged: false }; },
    deleteCard: async () => { throw new Error("tin theo mốc không bao giờ xoá tin"); },
    clearCardButtons: async (group, id) => { tg.calls.push({ op: "clear", id, chat: group.id }); return true; },
});

// ── nguồn số giả ──
const src = { ads: 1000000, chuaDu: false, failAll: false, failMarket: "", reportCalls: 0 };
const fakeReport = (date, m) => {
    const k = (date === TODAY ? 1 : 2) * (m === "JP" ? 2 : 1);
    const team = { ads: src.ads * k, mess: 40 * k, don: 4 * k, doanh_so: 4000000 * k, ty_le_chot: 10, phan_tram_ads: 25 };
    return { dateStr: date, team, rows: [{ mk: "Thương", ...team }], khongGan: null, camps: [], chuaDu: src.chuaDu,
        canhBaoSo: src.chuaDu ? "⚠️ SỐ CHƯA ĐỦ — sync đứng 3 giờ.\n\n" : "", chuaCoSoHomNay: false,
        // Singapore: danh sách camp dài hơn một khung Telegram → màn 📋 Camp phải lật trang.
        tinGop: m === "SG" ? Array.from({ length: 200 }, (_, i) => `camp SG ${i + 1} ${date} — một dòng đủ dài để danh sách vượt một khung tin`).join("\n") : `📋 CAMP ${m} ${date} · ads ${team.ads}`,
        so: { ads: team.ads, don: team.don, mess: team.mess, doanh_so: team.doanh_so } };
};
stub("./bot_reports", {
    buildReport: async (m, date) => {
        if (src.failAll || src.failMarket === m) throw new Error("market-report HTTP 500");
        src.reportCalls++;
        return fakeReport(date, m);
    },
    buildHourly: async (m) => ({ text: `⏰ THEO PAGE ${m}` }),
});
stub("./bot_sources", { fetchStale: async () => ({ okAge: 10, limit: 120, lastOkTs: Date.now() - 600000, loi: null }), getRealtime: async () => ({ campaigns: [] }) });
const realShip = require("./shipment_alerts");
stub("./shipment_alerts", { ...realShip, fetchShipments: async (cfg, today, f, m) => ({ market: { code: m, label: m, currency: "NT$" }, has_api_key: true,
    last_sync: { at: new Date().toISOString(), ok: true }, last_import: new Date().toISOString(),
    counts: { AvailableForPickup: 5, OutForDelivery: 2, InTransit: 3 }, totals: { at_store_value: 5000 }, shipments: [], alerts: [] }) });

const { loadMany } = require("./bot_card");
const { sendSlotDigest, requestDigestAction, snapKey } = require("./bot_digest");
const { ALL_MARKETS, cardViews, CARD_VIEWS } = require("./bot_config");
const GROUP = { id: "-1005555", name: "BÁO CÁO 3 TIN" };
const reset = () => { tg.calls.length = 0; };
const body = (i = 0) => plainText(tg.calls[i].text);
const ops = () => tg.calls.map((c) => c.op);
const card = () => (mem.state.theMoc || {})[GROUP.id];
const labels = (buttons) => (buttons || []).map((row) => row.map((b) => b.text));
const datas = (buttons) => (buttons || []).flat().map((b) => b.data);
/** Bấm một nút dưới tin `id`; đợi bot sửa tin xong. Trả câu báo hiện cho người bấm. */
const press = async (id, data) => { const { answer, done } = requestDigestAction(GROUP, id, "Sỹ Anh", data); await done; return answer; };
/** Tin ngày vừa lấy số mới (lượt sửa mỗi giờ). */
const freshNumbers = () => loadMany(MARKET_CODES, { fresh: true, today: TODAY });
// Số vừa lấy được giữ 90 giây (bot_card.js → DATA_TTL_MS) — các phép thử chạy liền nhau nên đẩy đồng hồ 2 phút để số đang giữ hết hạn.
const realNow = Date.now;
let skew = 0;
Date.now = () => realNow() + skew;
const expireNumbers = () => { skew += 120000; };
const jp = MARKETS.JP;

(async () => {
    await t("mốc 13:30 ngày đầu: gửi ĐÚNG MỘT tin MỚI vào nhóm tin theo mốc; tổng + từng thị trường + vận đơn; chưa có gì để so nên không ▲▼; dưới tin mỗi thị trường một nút", async () => {
        const r = await sendSlotDigest(GROUP, { slot: "13:30" });
        assert.deepStrictEqual(tg.calls.map((c) => [c.op, c.chat]), [["send", GROUP.id]]);
        // Nút: mỗi thị trường một nút (ba nút một hàng), KHÔNG có hàng [Ads tổng] [Vận đơn tổng] — báo cáo in sẵn cả hai.
        assert.deepStrictEqual(datas(tg.calls[0].buttons), MARKET_CODES.map((m) => `the:nuoc:${m}`));
        assert.deepStrictEqual(labels(tg.calls[0].buttons)[0], MARKET_CODES.slice(0, 3).map((m) => `${MARKETS[m].flag} ${MARKETS[m].ten}`));
        assert.ok(tg.calls[0].buttons.every((row) => row.length <= 3));
        // Bot nhớ tin MỚI NHẤT + đúng chữ bản báo cáo đã gửi (để "⬅️ Tổng" trả về), đang ở màn báo cáo.
        assert.deepStrictEqual([r.id, card().id, card().ngay, card().moc, card().nuoc, card().goc === tg.calls[0].text], [500, 500, TODAY, "13:30", ALL_MARKETS, true]);
        const c = body();
        assert.ok(c.startsWith(`📊 BÁO CÁO 13:30 · ${ddmm(TODAY)} · ${MARKET_CODES.length} THỊ TRƯỜNG\n🕐 Cập nhật ${vnHHMM().slice(0, 2)}`), c.slice(0, 100));
        assert.ok(c.includes(" · tin kế tiếp 22:00\n"), c.slice(0, 160));
        assert.ok(c.includes("📈 HÔM NAY · đang chạy\n💰 Tiền ads: ") && c.includes(`📅 HÔM QUA ${ddmm(YDAY)} · đã chốt\n💰 Tiền ads: `) && c.includes("📦 VẬN ĐƠN\n✅ Giao / lấy xong: "), c);
        assert.ok(c.includes(`${jp.flag} ${jp.ten}: 8tr · 8 đơn · ads 2tr · %ads 25%`) && c.includes(`${jp.flag} ${jp.ten}: 16tr · 16 đơn · ads 4tr · %ads 25%`), "số riêng của Nhật: hôm nay + hôm qua");
        for (const m of MARKET_CODES) assert.strictEqual(c.split(`${MARKETS[m].flag} ${MARKETS[m].ten}: `).length - 1, 2, `${m}: một dòng hôm nay + một dòng hôm qua`);
        assert.ok(!/▲|▼|so với|tự cập nhật|Bấm/.test(c), c);
        assert.ok(r.ghiChu.includes('tin theo mốc 13:30 → "BÁO CÁO 3 TIN"') && r.chuaDu === false, r.ghiChu);
        // Chụp số của mốc này bằng khoá RIÊNG — không đụng số chụp mỗi giờ của tin ngày, không sinh trạng thái tin ngày.
        assert.deepStrictEqual(mem.state.soMoc[snapKey("JP", "13:30")], { ngay: TODAY, so: { ads: 2000000, don: 8, mess: 80, doanh_so: 8000000 } });
        assert.deepStrictEqual(Object.keys(mem.state.soMoc).sort(), MARKET_CODES.map((m) => snapKey(m, "13:30")).sort());
        assert.ok(!mem.state.soMoc[slotNumbersKey("JP", "13:30")] && !mem.state.the, "tin ngày của nhóm chung không bị đụng");
    });

    await t("mốc trùng giờ sửa tin ngày (13:30): dùng lại số tin ngày vừa lấy — không hỏi dashboard lần hai", async () => {
        await freshNumbers();
        const before = src.reportCalls;
        reset();
        await sendSlotDigest(GROUP, { slot: "13:30" });
        assert.strictEqual(src.reportCalls, before);
        // Vẫn là một tin MỚI; tin trước (đang ở màn báo cáo) chỉ bị gỡ nút — chữ không đổi.
        assert.deepStrictEqual(tg.calls.map((c) => [c.op, c.id]), [["send", 501], ["clear", 500]]);
        assert.strictEqual(card().id, 501);
    });

    await t("hôm sau cùng mốc: ▲▼ so với số đã chụp ở CHÍNH MỐC ĐÓ hôm qua, ghi rõ mốc so; chụp lại số hôm nay", async () => {
        for (const k of Object.keys(mem.state.soMoc)) mem.state.soMoc[k].ngay = YDAY;        // coi số vừa chụp là của hôm qua
        src.ads = 1500000;
        await freshNumbers();
        reset();
        await sendSlotDigest(GROUP, { slot: "13:30" });
        const c = body();
        assert.ok(c.includes(`${jp.flag} ${jp.ten}: 8tr`) && c.includes("ads 3tr ▲50%") && c.includes("▲▼ so với 13:30 hôm qua"), c);
        assert.ok(/💰 Tiền ads: [\d.]+đ ▲50%\n/.test(c), "tổng cũng so khi mọi nước có số cùng mốc hôm qua");
        assert.deepStrictEqual(mem.state.soMoc[snapKey("JP", "13:30")], { ngay: TODAY, so: { ads: 3000000, don: 8, mess: 80, doanh_so: 8000000 } });
        // Mốc khác (22:00) chưa từng chụp: không ▲▼ — không mượn số của mốc 13:30.
        reset();
        await sendSlotDigest(GROUP, { slot: "22:00" });
        assert.ok(body().startsWith("📊 BÁO CÁO 22:00 · ") && body().includes(" · tin kế tiếp 08:00 ngày mai\n") && !/▲|▼|so với/.test(body()), body().slice(0, 200));
    });

    await t("gửi tay (nút Gửi thử trên trang, dòng lệnh): tiêu đề ghi giờ gửi, không ▲▼, KHÔNG chụp số; chạy tay kèm mốc thì có ▲▼ nhưng không đè số của mốc thật", async () => {
        const snapshot = clone(mem.state.soMoc);
        reset();
        const r = await sendSlotDigest(GROUP);
        assert.ok(body().startsWith(`📊 BÁO CÁO ${vnHHMM().slice(0, 2)}`) && !/▲|▼|so với/.test(body()) && r.ghiChu.includes("(gửi tay)"), body().slice(0, 120));
        for (const k of Object.keys(mem.state.soMoc)) mem.state.soMoc[k].ngay = YDAY;
        const yesterday = clone(mem.state.soMoc);
        src.ads = 3000000;
        await freshNumbers();
        reset();
        await sendSlotDigest(GROUP, { slot: "13:30", record: false });
        assert.ok(body().includes("ads 6tr ▲100%") && body().includes("▲▼ so với 13:30 hôm qua"), body());
        assert.deepStrictEqual(mem.state.soMoc, yesterday, "record: false → số của mốc thật còn nguyên");
        mem.state.soMoc = snapshot;
    });

    await t("một nước hỏng số: tin vẫn đi, dòng nước đó ghi rõ; hỏng số MỌI nước: ném lỗi, không gửi, không chụp — mốc thử lại vòng sau", async () => {
        src.failMarket = "JP";
        expireNumbers();
        reset();
        await sendSlotDigest(GROUP, { slot: "08:00" });
        assert.ok(body().includes(`${jp.flag} ${jp.ten}: ⚠️ chưa lấy được số ads (market-report HTTP 500)`) && body().includes("📈 HÔM NAY · đang chạy\n💰 Tiền ads: "), body());
        assert.ok(!mem.state.soMoc[snapKey("JP", "08:00")] && mem.state.soMoc[snapKey("TW", "08:00")], "nước hỏng số không được chụp");
        src.failMarket = ""; src.failAll = true;
        expireNumbers();
        reset();
        const before = clone(mem.state);
        await assert.rejects(() => sendSlotDigest(GROUP, { slot: "22:00" }), /market-report HTTP 500/);
        assert.deepStrictEqual([tg.calls.length, mem.state], [0, before]);
        src.failAll = false;
    });

    await t("sync đang đứng (số chưa đủ): tin vẫn gửi ĐÚNG GIỜ kèm dòng cảnh báo đầu tin, nhưng KHÔNG chụp số (mai so với số thiếu là ▲ giả)", async () => {
        src.chuaDu = true;
        expireNumbers();
        reset();
        delete mem.state.soMoc[snapKey("TW", "22:00")];
        const r = await sendSlotDigest(GROUP, { slot: "22:00" });
        const c = body();
        assert.ok(r.chuaDu && r.ghiChu.includes("số chưa đủ"), r.ghiChu);
        assert.ok(c.split("⚠️ SỐ CHƯA ĐỦ — sync đứng 3 giờ.").length - 1 === 1 && c.indexOf("⚠️ SỐ CHƯA ĐỦ") < c.indexOf("📈 HÔM NAY"), c.slice(0, 300));
        assert.ok(!mem.state.soMoc[snapKey("TW", "22:00")]);
        src.chuaDu = false;
    });

    // ── NÚT BẤM (Sỹ Anh 10/12/2026, xem bản in thử: "ở chỗ này làm thêm các nút như giao diện cũ") ──
    let report = null;       // tin báo cáo đang mang nút trong các phép thử dưới
    const sendReport = async (slot) => { expireNumbers(); reset(); await sendSlotDigest(GROUP, { slot }); report = { id: tg.calls[0].id, text: tg.calls[0].text, buttons: tg.calls[0].buttons }; reset(); };

    await t("bấm một thị trường: CHÍNH tin đó đổi sang 📊 Tổng quan của thị trường — nút nhỏ y như tin ngày + ⬅️ Tổng; không tin nào được gửi thêm", async () => {
        src.ads = 1000000;
        await sendReport("13:30");
        const answer = await press(report.id, "the:nuoc:JP");
        assert.strictEqual(answer, "", "số vừa lấy lúc gửi báo cáo → đổi màn ngay, không cần báo chờ");
        assert.deepStrictEqual(tg.calls.map((c) => [c.op, c.id]), [["edit", report.id]]);
        assert.ok(body().startsWith(`📊 ${jp.flag} ${jp.ten.toUpperCase()} · ${ddmm(TODAY)}\n🕐 Cập nhật `) && body().includes("\nHôm nay: 8tr · 8 đơn · ads 2tr") && !body().includes("BÁO CÁO 13:30"), body().slice(0, 200));
        // Tin này không tự cập nhật theo giờ — dòng giờ nói đúng: số lấy lúc bấm.
        assert.ok(body().split("\n")[1].endsWith(" · số lấy lúc bấm nút") && !body().includes("tự cập nhật"), body().split("\n")[1]);
        assert.deepStrictEqual(datas(tg.calls[0].buttons), ["the:tong:ads", ...cardViews("JP").map((v) => `the:xem:${v}:JP`)]);
        assert.deepStrictEqual(labels(tg.calls[0].buttons).flat().slice(0, 2), ["⬅️ Tổng", `● ${CARD_VIEWS.tong}`]);
        assert.deepStrictEqual([card().id, card().nuoc, card().xem, card().trang, card().goc === report.text], [report.id, "JP", "tong", 0, true]);
    });

    await t("nút nhỏ đổi tiếp màn (📋 Camp · 📅 Hôm qua · 📦 Vận đơn · ⏰ Theo page); màn dài hơn một tin thì lật trang", async () => {
        reset();
        await press(report.id, "the:xem:camp:JP");
        assert.ok(body().includes(`📋 CAMP JP ${TODAY}`) && labels(tg.calls[0].buttons).flat().includes(`● ${CARD_VIEWS.camp}`), body());
        reset();
        await press(report.id, "the:xem:homqua:JP");
        assert.ok(body().includes(`📋 CAMP JP ${YDAY}`), body());
        reset();
        await press(report.id, "the:xem:page:JP");
        assert.strictEqual(body(), "⏰ THEO PAGE JP");
        reset();
        await press(report.id, "the:xem:vandon:TW");
        assert.ok(body().includes("VẬN ĐƠN") && card().nuoc === "TW" && card().xem === "vandon", body().slice(0, 120));
        assert.strictEqual(mem.state.vanDonDaGui.TW, TODAY, "mở màn vận đơn = câu nhắn soạn sẵn đã tới tay người gọi — sổ nhắc khách ghi như tin ngày");
        // Singapore: danh sách camp dài → hàng lật trang; bấm "Sau ▶" ra trang 2 của CHÍNH tin đó.
        reset();
        await press(report.id, "the:xem:camp:SG");
        const first = tg.calls[0];
        assert.ok(/^Trang 1\/\d+$/.test(labels(first.buttons)[0][1]) && plainText(first.text).startsWith("camp SG 1 "), JSON.stringify(labels(first.buttons)[0]));
        reset();
        await press(report.id, "the:trang:1:SG:camp");
        assert.ok(/^Trang 2\/\d+$/.test(labels(tg.calls[0].buttons)[0][1]) && !plainText(tg.calls[0].text).startsWith("camp SG 1 ") && card().trang === 1);
        assert.deepStrictEqual([...new Set(tg.calls.map((c) => `${c.op}:${c.id}`))], [`edit:${report.id}`], "mọi lần bấm chỉ SỬA tin đó");
    });

    await t("⬅️ Tổng: tin trở về ĐÚNG bản báo cáo đã gửi lúc mốc — chữ đã lưu, không lấy số lại (báo cáo 13:30 mãi là số 13:30)", async () => {
        src.ads = 9000000;                      // số đã đổi từ lúc gửi báo cáo
        expireNumbers();
        const before = src.reportCalls;
        reset();
        assert.strictEqual(await press(report.id, "the:tong:ads"), "");
        assert.deepStrictEqual(tg.calls.map((c) => [c.op, c.id, c.text === report.text]), [["edit", report.id, true]]);
        assert.deepStrictEqual(tg.calls[0].buttons, report.buttons);
        assert.deepStrictEqual([src.reportCalls, card().nuoc, card().trang], [before, ALL_MARKETS, 0]);
        reset();
        assert.strictEqual(await press(report.id, "the:tong:ads"), "Đang ở màn báo cáo.");
        assert.strictEqual(tg.calls.length, 0);
        src.ads = 1000000;
    });

    await t("tin không tự cập nhật theo giờ: bấm lại đúng màn đang mở sau 90 giây = lấy số mới; số vừa lấy thì chỉ báo", async () => {
        reset();
        assert.strictEqual(await press(report.id, "the:nuoc:JP"), "⏳ Đang lấy số — tin đổi sau vài giây.", "số giữ đã quá 90 giây");
        const before = src.reportCalls;
        reset();
        assert.strictEqual(await press(report.id, "the:xem:tong:JP"), "Đang ở đúng màn này — số vừa lấy xong.");
        assert.deepStrictEqual([tg.calls.length, src.reportCalls], [0, before]);
        expireNumbers();
        assert.strictEqual(await press(report.id, "the:xem:tong:JP"), "⏳ Đang lấy số — tin đổi sau vài giây.");
        assert.ok(tg.calls.length === 1 && tg.calls[0].op === "edit" && src.reportCalls > before);
    });

    await t("▲▼ ở màn của một thị trường: mượn mốc so của tin ngày đang chạy ở nhóm chung (số chụp mỗi giờ) — không so với số của mốc báo cáo", async () => {
        const half = { ads: 1000000, don: 4, mess: 40, doanh_so: 4000000 };
        tg.board = { key: "-100999", group: { id: "-100999", name: "NHÓM CHUNG" }, markets: MARKET_CODES };
        mem.state.the = { "-100999": { ngay: TODAY, id: 9, nuoc: ALL_MARKETS, xem: "ads", soSanh: { moc: "14:30", truoc: { JP: half } } } };
        reset();
        await press(report.id, "the:xem:camp:JP");
        reset();
        await press(report.id, "the:xem:tong:JP");
        assert.ok(body().includes("▲100%") && body().includes("14:30 hôm qua"), body());
        // Tin ngày của hôm qua (chưa có tin hôm nay): không mượn — không ▲▼.
        mem.state.the["-100999"].ngay = YDAY;
        reset();
        await press(report.id, "the:xem:camp:JP");
        reset();
        await press(report.id, "the:xem:tong:JP");
        assert.ok(!/▲|▼|so với/.test(body()), body());
        const dayCard = clone(mem.state.the);
        tg.board = null; delete mem.state.the;
        assert.ok(dayCard["-100999"].id === 9 && dayCard["-100999"].nuoc === ALL_MARKETS, "tin ngày của nhóm chung không bị đụng");
    });

    await t("tin mốc sau tới: tin trước đang mở màn một thị trường được trả về bản báo cáo + hết nút; nút còn sót trên tin cũ chỉ nhắc + gỡ", async () => {
        const old = report;                      // đang mở màn Tổng quan Nhật
        assert.strictEqual(card().nuoc, "JP");
        expireNumbers(); reset();
        await sendSlotDigest(GROUP, { slot: "22:00" });
        assert.deepStrictEqual(tg.calls.map((c) => [c.op, c.id]), [["send", old.id + 1], ["edit", old.id]]);
        assert.deepStrictEqual([tg.calls[1].text === old.text, tg.calls[1].buttons], [true, undefined], "tin trước: đúng chữ báo cáo của nó, không nút");
        assert.deepStrictEqual([Object.keys(mem.state.theMoc), card().id, card().moc, card().nuoc], [[GROUP.id], old.id + 1, "22:00", ALL_MARKETS]);
        const now = clone(card());
        reset();
        assert.strictEqual(await press(old.id, "the:nuoc:TW"), "Tin này đã cũ — bấm nút dưới tin báo cáo mới nhất ⬇️");
        assert.deepStrictEqual([tg.calls.map((c) => [c.op, c.id]), card()], [[["clear", old.id]], now]);
        report = { id: old.id + 1 };
    });

    await t("nút lạ / thị trường không có / màn không có: chỉ báo cho người bấm; lấy số hỏng: tin giữ nguyên màn đang mở", async () => {
        reset();
        assert.strictEqual(await press(report.id, "the:xoa:het"), "Nút này của bản cũ — dùng các nút dưới tin báo cáo mới nhất.");
        assert.strictEqual(await press(report.id, "the:nuoc:XX"), "Thị trường này không còn trong báo cáo.");
        const noPage = MARKET_CODES.find((m) => !cardViews(m).includes("page"));
        assert.strictEqual(await press(report.id, `the:xem:page:${noPage}`), "Thị trường này không có mục đó.");
        assert.strictEqual(tg.calls.length, 0);
        src.failMarket = "JP";
        expireNumbers();
        const before = clone(card());
        await press(report.id, "the:nuoc:JP");
        assert.deepStrictEqual([tg.calls.length, card()], [0, before]);
        src.failMarket = "";
        // Telegram từ chối sửa (mạng): trạng thái không ghi màn mới — lần bấm sau thử lại.
        tg.editError = new Error("ETIMEDOUT");
        expireNumbers();
        await press(report.id, "the:nuoc:JP");
        assert.deepStrictEqual(card(), before);
        tg.editError = null;
    });

    console.log(`bot_digest.test.js: ${ok}/${ok} PASS`);
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
