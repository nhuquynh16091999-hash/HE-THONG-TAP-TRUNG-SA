// node bot_card.test.js   (không gọi mạng — Telegram, kho và nguồn số là bản giả)
// THẺ NGÀY: một tin mỗi nhóm mỗi ngày — gửi một lần, các mốc sau SỬA TẠI CHỖ, /baocao CHUYỂN thẻ xuống cuối nhóm,
// nút "Cập nhật mới nhất", nút MỤC đổi nội dung ngay trong tin (không gửi tin thứ hai), lật trang, thẻ bị xoá tay,
// sang ngày mới, số chưa đủ.
process.env.TALPHA_MARKET_OVERRIDES_FILE = process.env.TALPHA_MARKET_OVERRIDES_FILE || "./_no_market_overrides.json";
const assert = require("assert");
const { TelegramError } = require("./telegram");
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
const { vnDateStr, slotNumbersKey } = require("./bot_config");
const { dayBefore } = require("./commands");
const TODAY = vnDateStr(), YDAY = dayBefore(TODAY);

// ── Telegram giả (qua bot_session) ──
const tg = { calls: [], nextId: 100, editError: null, group: { id: "-1001111", name: "ADS + VẬN ĐƠN TAIWAN" } };
stub("./bot_session", {
    enqueue: (fn) => fn(),
    groupOf: (m) => (m === "TW" || m === "JP" ? tg.group : null),
    sendCard: async (text, group, { buttons }) => { const id = tg.nextId++; tg.calls.push({ op: "send", id, text, buttons }); return id; },
    editCard: async (group, id, text, { buttons }) => {
        if (tg.editError) throw tg.editError;
        const last = [...tg.calls].reverse().find((c) => (c.op === "send" || c.op === "edit") && c.id === id);
        const unchanged = !!last && last.text === text;
        tg.calls.push({ op: "edit", id, text, buttons, unchanged });
        return { unchanged };
    },
    deleteCard: async (group, id) => { tg.calls.push({ op: "delete", id }); return true; },
    clearCardButtons: async (group, id) => { tg.calls.push({ op: "clear", id }); return true; },
});

// ── nguồn số giả ──
const src = { ads: 1000000, chuaDu: false, failToday: false, failAll: false, shipFail: false, alerts: [], reportCalls: 0, fullYesterdayCalls: 0 };
const fakeReport = (date) => {
    const k = date === TODAY ? 1 : 2;
    const team = { ads: src.ads * k, mess: 40 * k, don: 4 * k, doanh_so: 4000000 * k, ty_le_chot: 10, phan_tram_ads: 25 };
    return { dateStr: date, team, rows: [{ mk: "Thương", ...team }], khongGan: null, camps: date === TODAY ? [{}, {}, {}] : [], chuaDu: src.chuaDu,
        canhBaoSo: src.chuaDu ? "⚠️ SỐ CHƯA ĐỦ — sync đứng 3 giờ.\n\n" : "", chuaCoSoHomNay: false,
        tinGop: `BẢN ĐỦ ${date === TODAY ? "HÔM NAY" : "HÔM QUA"} · ads ${team.ads}\n📋 CHI TIẾT CAMP · 3 camp\n\uE00B🟢 TW/THƯƠNG/PHI/057\n🔴 TW/LỘC/PHI/072\uE00C`,
        so: { ads: team.ads, don: team.don, mess: team.mess, doanh_so: team.doanh_so } };
};
stub("./bot_reports", {
    buildReport: async (m, date, isToday, label, stale, kind, slot, extra = {}) => {
        if (src.failAll || (src.failToday && isToday)) throw new Error("market-report HTTP 500");
        src.reportCalls++;
        if (!isToday && !extra.khongCamp) src.fullYesterdayCalls++;        // bản đủ của hôm qua (hỏi Meta + POS live): chỉ khi mở mục Hôm qua
        return fakeReport(date);
    },
    buildHourly: async () => ({ text: "⏰ THEO PAGE" }),
});
stub("./bot_sources", { fetchStale: async () => ({ okAge: 10, limit: 120, lastOkTs: Date.now() - 600000, loi: null }),
    getRealtime: async () => ({ campaigns: [{ campaign_name: "TW/LỘC/PHI/072 - DENTAL/DOC Tooth ARMOR TW/8-9", spend_vnd: 450000, messages: 0 }] }) });
const realShip = require("./shipment_alerts");
stub("./shipment_alerts", { ...realShip, fetchShipments: async () => {
    if (src.shipFail) throw new Error("tracking HTTP 502");
    return { market: { code: "TW", label: "Đài Loan", currency: "NT$" }, has_api_key: true, last_sync: { at: new Date().toISOString(), ok: true }, last_import: new Date().toISOString(),
        counts: { AvailableForPickup: 5 }, totals: { at_store_value: 5000 }, shipments: src.alerts.map((a) => a.shipment), alerts: src.alerts };
} });

const { sendDayCard, requestCardAction, cardNeedsHeal, cardOf } = require("./bot_card");
const requestCardRefresh = (m, id, who) => requestCardAction(m, id, who, "the:capnhat");
const press = async (m, id, data) => { const r = requestCardAction(m, id, "Thương", data); await r.done; return r.answer; };
const toHtml = require("./tg_text").toHtml;
const ops = () => tg.calls.map((c) => `${c.op}:${c.id}`);
const reset = () => { tg.calls.length = 0; };
const alert = (tracking, customer) => ({ level: "gap", code: "sap_bi_tra_ve", days: 3, days_left: 1,
    shipment: { tracking, order_id: `T${tracking}`, customer, phone: "0912345359", store_name: "觀月", cod_local: 999, status: "AvailableForPickup", status_since: new Date(Date.now() - 3 * 86400000).toISOString(), source: "17track" } });

(async () => {
    await t("hôm nay chưa có thẻ: mốc đầu tiên GỬI thẻ mới (gộp ads + vận đơn) và nhớ mã tin", async () => {
        src.alerts = [alert("K1", "Ana"), alert("K2", "Mei")];
        const r = await sendDayCard("TW", { mode: "auto" });
        assert.strictEqual(r.action, "moi");
        assert.deepStrictEqual(ops(), ["send:100"]);
        const c = plainText(tg.calls[0].text);
        assert.ok(c.includes("ADS HÔM NAY") && c.includes("HÔM QUA") && c.includes("📦 VẬN ĐƠN") && c.includes("GỌI 2 KHÁCH SẮP BỊ TRẢ VỀ"), c);
        // Nút: cập nhật + các MỤC của chính thẻ này (● = mục đang mở). Không nút nào gửi tin riêng.
        assert.deepStrictEqual(tg.calls[0].buttons.map((row) => row.map((b) => b.data)), [["the:capnhat"], ["the:xem:tong", "the:xem:camp", "the:xem:khach"], ["the:xem:homqua", "the:xem:dottien"]]);
        assert.deepStrictEqual(tg.calls[0].buttons[1].map((b) => b.text), ["● 📊 Tổng quan", "📋 Camp · 3", "📞 Khách · 2"], "nút ghi số camp / số khách cần gọi");
        assert.deepStrictEqual({ ngay: cardOf("TW").ngay, id: cardOf("TW").id, chat: cardOf("TW").chat }, { ngay: TODAY, id: 100, chat: "-1001111" });
        assert.deepStrictEqual(mem.state.vanDonSang.TW, { ngay: TODAY, goi: ["K1", "K2"], moiToi: [], nhacLai: [], sapGiao: [] }, "thẻ đầu ngày nhớ khách cần gọi để chiều tối chấm");
    });

    await t("mốc sau trong ngày: SỬA TẠI CHỖ đúng tin đó — không gửi tin mới", async () => {
        reset();
        src.ads = 2500000;
        const r = await sendDayCard("TW", { mode: "auto", slot: "13:00" });
        assert.strictEqual(r.action, "sua");
        assert.deepStrictEqual(ops(), ["edit:100"]);
        assert.ok(plainText(tg.calls[0].text).includes("💰 Tiền ads: 2.500.000đ"));
        assert.strictEqual(cardOf("TW").id, 100);
    });

    await t("mốc 13:00 chụp số tại mốc: thẻ giữ dòng mốc, nhớ số cho ngày mai so; hôm qua có số cùng mốc thì in ▲▼", async () => {
        assert.ok(plainText(tg.calls[0].text).includes("📍 13:00: ads 2,5tr · DS 4tr · 4 đơn · 40 mess"), "chưa có số 13:00 hôm qua → không ▲▼");
        assert.deepStrictEqual(mem.state.soMoc[slotNumbersKey("TW", "13:00")], { ngay: TODAY, so: { ads: 2500000, don: 4, mess: 40, doanh_so: 4000000 } });
        reset();
        mem.state.soMoc[slotNumbersKey("TW", "18:00")] = { ngay: YDAY, so: { ads: 2000000, don: 6, mess: 40, doanh_so: 5000000 } };
        await sendDayCard("TW", { mode: "auto", slot: "18:00" });
        const c = plainText(tg.calls[0].text);
        assert.ok(c.includes("📍 13:00: ads 2,5tr") && c.includes("📍 18:00: ads 2,5tr ▲25% · DS 4tr ▼20% · 4 đơn ▼2 · 40 mess ="), c);
        assert.ok(c.includes("▲▼ so với cùng mốc hôm qua"));
        // Mốc tối so với CẢ NGÀY hôm qua và không ghi đè "số cùng mốc".
        reset();
        await sendDayCard("TW", { mode: "auto", slot: "22:00" });
        assert.ok(plainText(tg.calls[0].text).includes("📍 22:00: ads 2,5tr ▼50%"), plainText(tg.calls[0].text));
        assert.strictEqual(mem.state.soMoc[slotNumbersKey("TW", "22:00")], undefined);
    });

    await t("nút 🔄 Cập nhật mới nhất: sửa tại chỗ; bấm dồn trong 20 giây thì không lấy số lại; số không đổi không phải lỗi", async () => {
        reset();
        src.ads = 2600000;
        const first = requestCardRefresh("TW", 100, "Thương");
        assert.ok(first.answer.startsWith("⏳ Đang lấy số mới nhất"));
        await first.done;
        assert.deepStrictEqual(ops(), ["edit:100"]);
        const again = requestCardRefresh("TW", 100, "Lộc");
        assert.ok(/^Vừa cập nhật lúc \d\d:\d\d:\d\d/.test(again.answer), again.answer);
        await again.done;
        assert.deepStrictEqual(ops(), ["edit:100"], "bấm dồn không gọi Telegram / dashboard thêm");
    });

    // ── Nút MỤC: chính tin đó đổi nội dung — "làm thành 1 tin đi, nó vẫn đang là 2 tin" (Sỹ Anh 30/11/2026) ──
    await t("bấm 📞 Khách: CHÍNH thẻ đó đổi sang danh sách khách + câu nhắn soạn sẵn — sửa tại chỗ, không gửi tin thứ hai", async () => {
        reset();
        const before = src.reportCalls;
        assert.strictEqual(await press("TW", 100, "the:xem:khach"), "", "đổi mục thì không cần chữ báo");
        assert.deepStrictEqual(ops(), ["edit:100"]);
        const c = plainText(tg.calls[0].text);
        assert.ok(c.startsWith("📞 🇹🇼 KHÁCH CẦN GỌI, NHẮN · ĐÀI LOAN · "), c.slice(0, 80));
        assert.ok(c.includes("GỌI 2 KHÁCH SẮP BỊ TRẢ VỀ") && c.includes("👤 Ana · 0912345359") && c.includes("💬 Hi Ana"), c);
        assert.ok(toHtml(tg.calls[0].text).includes("<code>Hi Ana"), "câu nhắn khách chạm là chép");
        assert.deepStrictEqual(tg.calls[0].buttons[1].map((b) => b.text), ["📊 Tổng quan", "📋 Camp · 3", "● 📞 Khách · 2"]);
        assert.deepStrictEqual([cardOf("TW").xem, cardOf("TW").trang, cardOf("TW").id], ["khach", 0, 100]);
        assert.strictEqual(src.reportCalls, before, "đổi mục dùng lại số vừa lấy — không hỏi dashboard / Meta lần nữa");
        // Mở mục 📞 lần đầu trong ngày = câu nhắn đã tới tay người gọi → ghi sổ nhắc đúng MỘT lần.
        assert.strictEqual(mem.state.vanDonDaGui.TW, TODAY);
        assert.deepStrictEqual(Object.keys(mem.state.vanDonNhac.TW).sort(), ["K1", "K2"]);
        const ledger = JSON.stringify(mem.state.vanDonNhac.TW);
        await press("TW", 100, "the:xem:tong"); await press("TW", 100, "the:xem:khach");
        assert.strictEqual(JSON.stringify(mem.state.vanDonNhac.TW), ledger, "mở lại mục trong ngày không ghi sổ thêm");
    });

    await t("bấm lại đúng mục đang mở: không sửa gì, chỉ nhắc bấm 🔄; mục không có ở nhóm thì từ chối", async () => {
        reset();
        assert.ok((await press("TW", 100, "the:xem:khach")).includes("Đang ở đúng chỗ này"));
        assert.ok((await press("TW", 100, "the:xem:page")).includes("không có mục đó"), "Đài không có mục ⏰ Page");
        assert.deepStrictEqual(ops(), []);
    });

    await t("bot tự cập nhật ở mốc giờ / bấm 🔄: GIỮ mục đang mở (đang gọi khách dở thì danh sách không biến mất)", async () => {
        reset();
        await sendDayCard("TW", { mode: "auto", slot: "13:00" });
        assert.ok(plainText(tg.calls[0].text).startsWith("📞 🇹🇼 KHÁCH CẦN GỌI"), "mốc 13:00 sửa đúng mục Khách");
        assert.strictEqual(cardOf("TW").xem, "khach");
        assert.ok(cardOf("TW").moc["13:00"], "số tại mốc vẫn được chụp dù thẻ đang ở mục khác");
        await press("TW", 100, "the:xem:tong");
        assert.ok(plainText(tg.calls[1].text).includes("📍 13:00:"), "về Tổng quan thấy dòng mốc 13:00");
    });

    await t("các mục còn lại: 📋 Camp mở sẵn chi tiết · 📅 Hôm qua (mới hỏi bản đủ hôm qua) · 🔥 Đốt tiền", async () => {
        reset();
        await press("TW", 100, "the:xem:camp");
        const camp = toHtml(tg.calls[0].text);
        assert.ok(camp.includes("BẢN ĐỦ HÔM NAY") && camp.includes("🔴 TW/LỘC/PHI/072") && !camp.includes("<blockquote"), "mục Camp không gập chi tiết");
        assert.strictEqual(src.fullYesterdayCalls, 0);
        await press("TW", 100, "the:xem:homqua");
        assert.ok(plainText(tg.calls[1].text).includes("BẢN ĐỦ HÔM QUA"));
        assert.strictEqual(src.fullYesterdayCalls, 1, "bản đủ của hôm qua chỉ hỏi khi có người mở mục");
        await press("TW", 100, "the:xem:dottien");
        assert.ok(plainText(tg.calls[2].text).startsWith("🔥 CAMP ĐỐT TIỀN KHÔNG RA TIN NHẮN · 1 camp"), plainText(tg.calls[2].text));
        assert.ok(ops().every((o) => o === "edit:100"), "mọi mục đều là sửa tại chỗ cùng một tin");
        await press("TW", 100, "the:xem:tong");
    });

    await t("mục dài hơn một tin (đông khách): chia TRANG, lật bằng nút ngay trong thẻ", async () => {
        const saved = src.alerts;
        src.alerts = Array.from({ length: 14 }, (_, i) => alert(`P${i}`, `Khách ${i}`));
        reset();
        await sendDayCard("TW", { mode: "refresh" });                       // lấy số mới (14 khách)
        await press("TW", 100, "the:xem:khach");
        const first = tg.calls[1];
        const nav = first.buttons[1].map((b) => [b.text, b.data]);
        assert.ok(/^Trang 1\/\d+$/.test(nav[1][0]) && nav[0][1] === "the:trang:0" && nav[2][1] === "the:trang:1", JSON.stringify(nav));
        assert.ok(plainText(first.text).includes("1. TP0") && plainText(first.text).length <= 3900);
        await press("TW", 100, "the:trang:1");
        const second = tg.calls[2];
        assert.ok(second.buttons[1][1].text.startsWith("Trang 2/") && plainText(second.text) !== plainText(first.text));
        assert.deepStrictEqual([cardOf("TW").xem, cardOf("TW").trang], ["khach", 1]);
        assert.ok(ops().every((o) => o === "edit:100"));
        // Ít khách lại: trang đang mở không còn → về trang cuối còn có, không lỗi.
        src.alerts = saved;
        await sendDayCard("TW", { mode: "refresh" });
        assert.strictEqual(cardOf("TW").trang, 0);
        await press("TW", 100, "the:xem:tong");
    });

    await t("gõ /baocao: thẻ CHUYỂN xuống cuối nhóm — gửi thẻ mới rồi xoá thẻ cũ, vẫn một thẻ mỗi ngày", async () => {
        reset();
        const r = await sendDayCard("TW", { mode: "move" });
        assert.strictEqual(r.action, "chuyen");
        assert.deepStrictEqual(ops(), ["send:101", "delete:100"]);
        assert.strictEqual(cardOf("TW").id, 101);
        assert.ok(plainText(tg.calls[0].text).includes("📍 13:00:") && plainText(tg.calls[0].text).includes("📍 22:00:"), "thẻ chuyển chỗ vẫn giữ các mốc đã chụp");
        assert.strictEqual(cardOf("TW").xem, "tong", "/baocao luôn về mục Tổng quan");
    });

    await t("bấm nút trên một tin cũ khi thẻ hôm nay ở chỗ khác: cập nhật thẻ hôm nay, báo người bấm nhìn xuống", async () => {
        reset();
        const realNow = Date.now;
        Date.now = () => realNow() + 60_000;                 // qua khoảng chống bấm dồn
        try {
            const r = requestCardRefresh("TW", 100, "Thái");
            assert.ok(r.answer.includes("thẻ hôm nay ở phía dưới"), r.answer);
            await r.done;
            assert.deepStrictEqual(ops(), ["edit:101"]);
        } finally { Date.now = realNow; }
    });

    await t("thẻ bị ai đó xoá tay: lần cập nhật kế tiếp gửi thẻ mới", async () => {
        reset();
        tg.editError = new TelegramError("Telegram từ chối editMessageText: Bad Request: message to edit not found", { code: 400, description: "Bad Request: message to edit not found" });
        const r = await sendDayCard("TW", { mode: "auto" });
        tg.editError = null;
        assert.strictEqual(r.action, "moi");
        assert.deepStrictEqual(ops(), ["send:102"], "không xoá gì — tin cũ đã mất");
        assert.strictEqual(cardOf("TW").id, 102);
    });

    await t("lỗi khác khi sửa (Telegram chập chờn): ném lỗi cho mốc thử lại, KHÔNG gửi thẻ thứ hai", async () => {
        reset();
        tg.editError = new TelegramError("Telegram không trả lời", { timeout: true });
        await assert.rejects(() => sendDayCard("TW", { mode: "auto" }), /không trả lời/);
        tg.editError = null;
        assert.deepStrictEqual(ops(), []);
        assert.strictEqual(cardOf("TW").id, 102);
    });

    await t("sang ngày mới: gửi thẻ mới, thẻ hôm qua ở lại nhưng bị gỡ nút; bấm nút trên thẻ ngày cũ thì gửi thẻ hôm nay", async () => {
        reset();
        mem.state.the.TW = { ...mem.state.the.TW, ngay: YDAY, id: 90 };
        const pressed = requestCardRefresh("TW", 90, "Thương");
        assert.ok(pressed.answer.includes("Thẻ này của ngày cũ"), pressed.answer);
        await pressed.done;
        assert.deepStrictEqual(ops(), ["send:103", "clear:90"]);
        assert.deepStrictEqual({ ngay: cardOf("TW").ngay, id: cardOf("TW").id }, { ngay: TODAY, id: 103 });
        assert.deepStrictEqual(cardOf("TW").moc, {}, "thẻ ngày mới không mang mốc của hôm qua");
    });

    await t("một nguồn hỏng: vẫn gửi thẻ với phần còn lại; hỏng cả hôm nay lẫn hôm qua thì KHÔNG gửi (mốc thử lại)", async () => {
        reset();
        src.failToday = true; src.shipFail = true;
        await sendDayCard("TW", { mode: "auto" });
        const c = plainText(tg.calls[0].text);
        assert.ok(c.includes("chưa lấy được số hôm nay (market-report HTTP 500)") && c.includes("HÔM QUA") && c.includes("chưa lấy được danh sách vận đơn (tracking HTTP 502)"), c);
        src.failToday = false; src.shipFail = false; src.failAll = true;
        reset();
        await assert.rejects(() => sendDayCard("TW", { mode: "auto" }), /chưa lấy được số ads/);
        assert.deepStrictEqual(ops(), []);
        src.failAll = false;
    });

    await t("số chưa đủ: thẻ mang cờ để vòng rà dựng lại; sync đủ thì cờ tự hết — không có tin đính chính riêng", async () => {
        reset();
        src.chuaDu = true;
        const r1 = await sendDayCard("TW", { mode: "auto", slot: "13:00" });
        assert.strictEqual(r1.chuaDu, true);
        assert.ok(cardNeedsHeal("TW") && plainText(tg.calls[0].text).includes("⚠️ SỐ CHƯA ĐỦ"));
        src.chuaDu = false;
        const r2 = await sendDayCard("TW", { mode: "auto" });
        assert.strictEqual(r2.chuaDu, false);
        assert.ok(!cardNeedsHeal("TW") && !plainText(tg.calls[1].text).includes("SỐ CHƯA ĐỦ"));
        assert.ok(ops().every((o) => o.startsWith("edit:")), "sửa tại chỗ, không gửi thêm tin nào");
    });

    await t("nước chưa chọn nhóm: báo lỗi rõ, không gọi gì", async () => {
        reset();
        await assert.rejects(() => sendDayCard("SG", { mode: "auto" }), /chưa có nhóm Telegram cho SG/);
        assert.deepStrictEqual(ops(), []);
    });

    console.log(`bot_card.test.js: ${ok}/${ok} PASS`);
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
