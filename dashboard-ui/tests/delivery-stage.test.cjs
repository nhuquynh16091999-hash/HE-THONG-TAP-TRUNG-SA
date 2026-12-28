/**
 * Chặng giao hàng theo hãng — hàng ô "Theo hãng vận chuyển" của Sổ đơn hàng (Sỹ Anh yêu cầu 30/11/2026).
 *
 * Chỗ sai là hại thật:
 *   • đơn giao hụt rơi vào "đang vận chuyển" → không ai gọi khách, đơn thành hoàn;
 *   • ô "Khách đã nhận" lệch ô tỉ lệ "Giao thành công" ngay bên trên → hai con số cãi nhau trên một màn;
 *   • chữ NAZA mới (chưa khai status_map) rơi hết vào "chưa có vận đơn" → tưởng kho chưa gửi hàng.
 * Chữ trạng thái dưới đây là chữ THẬT: WeShip đo 30/11/2026 (Dispatched, Submitted, REFUSED, Return to Hub…),
 * NAZA theo status_map đang khai trong talpha_rules.json.
 */
const assert = require("assert");
const D = require("../.test-build/delivery-stage.js");
const L = require("../.test-build/market-ledger.js");
const T = require("../.test-build/tracking.js");
const W = require("../.test-build/weship.js");

let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log("  ✓", name); };
const ship = (status, extra = {}) => ({ tracking: "K1", order_id: "1", status, track17_code: "VS108000N", ...extra });
/** Chặng của một dòng sổ nước ngoài Đài — đúng cách màn hình gọi: mã chuẩn + nhãn của sổ + có mã vận đơn. */
const stageOfShipment = (s) => D.deliveryStage(s.status, L.ledgerStatusLabel(s), !!s.track17_code);

console.log("── WeShip (UAE, UAE LDP): chữ hãng → mã chuẩn → chặng ──");
t("mười một kiểu chữ WeShip đo trên đơn thật 30/11 rơi đúng chặng", () => {
    const mk = T.trackMarket("AEL");
    assert.strictEqual(mk.provider, "weship");
    const stageOfRaw = (raw) => {
        const hit = mk.status_rules.find((r) => r.match.test(raw));
        assert.ok(hit, `chưa có luật cho chữ WeShip "${raw}"`);
        return stageOfShipment(ship(hit.status, { sub_status: hit.sub_status, source: "weship" }));
    };
    assert.strictEqual(stageOfRaw("Delivered"), "da_nhan");
    assert.strictEqual(stageOfRaw("RETURN TO ORIGIN"), "hoan");
    for (const raw of ["REFUSED", "Return to Hub", "Rescheduled", "COD NOT READY", "NOT WORKING NO", "LOCATION CHANGED"]) {
        assert.strictEqual(stageOfRaw(raw), "giao_hut", raw);
    }
    // OUT OF DELIVERY AREA là đang giao vùng ngoài tuyến, không phải giao hụt (02/12/2026 — FFM UAE; 4/4 đơn cũ giao được).
    assert.strictEqual(stageOfRaw("OUT OF DELIVERY AREA"), "dang_di");
    assert.strictEqual(stageOfRaw("Dispatched"), "dang_giao");
    assert.strictEqual(stageOfRaw("In Transit"), "dang_di");
    assert.strictEqual(stageOfRaw("DELIVERY SCHEDULED ON NEXT DAY"), "dang_di");
    assert.strictEqual(stageOfRaw("Submitted"), "da_len_don");
});
t("đơn POS chưa có mã AWB → chưa có vận đơn; có mã mà WeShip chưa thấy → đã lên đơn hãng", () => {
    assert.strictEqual(stageOfShipment(ship(null, { track17_code: null })), "chua_gui");
    assert.strictEqual(stageOfShipment(ship(null)), "da_len_don");
});
t("WeShip báo đang hoàn (Exception + Returning) tính là HOÀN — cùng luật deliveryOutcome", () => {
    const s = ship("Exception", { sub_status: "Exception_Returning" });
    assert.strictEqual(stageOfShipment(s), "hoan");
    assert.strictEqual(D.deliveryOutcome(s.status, L.ledgerStatusLabel(s)), "hoan");
});

console.log("── NAZA (Đài, Sing, Nhật): chữ bảng đối tác ──");
t("sổ Đài: mười lăm chữ NAZA đang khai rơi đúng chặng (không truyền 'có mã vận đơn')", () => {
    const R = require("../.test-build/rules.js");
    const map = R.RULES.tracking.partner_file.status_map;
    const want = {
        "Đã giao thành công": "da_nhan", "Đợi khách đến lấy hàng": "cho_lay", "Đang giao hàng": "dang_giao",
        "Đang trung chuyển": "dang_di", "Đã chuyển tiếp": "dang_di", "Xuất kho": "dang_di",
        "Đã lên đơn": "da_len_don", "Chưa lên đơn": "chua_gui",
        "Đang hoàn về kho": "hoan", "Đã hoàn về kho": "hoan",
        "Hủy đơn": "huy", "Huỷ đơn": "huy", "TIÊU HỦY": "hoan", "Tiêu huỷ": "hoan", "Đã tiêu huỷ": "hoan",
    };
    assert.deepStrictEqual(Object.keys(map).sort(), Object.keys(want).sort(), "status_map Đài đổi — soát lại bảng chặng");
    for (const [raw, stage] of Object.entries(want)) assert.strictEqual(D.deliveryStage(map[raw], raw), stage, raw);
});
t("Sing / Nhật: chữ NAZA đang khai rơi đúng chặng; 'Chưa lên đơn' chưa có mã → chưa có vận đơn", () => {
    for (const code of ["SG", "JP"]) {
        const mk = T.trackMarket(code);
        const stageOfRaw = (raw, tracking = "SGX12345678") =>
            stageOfShipment(T.partnerOrderShipment(mk, { order_no: "S1", tracking, status: raw, cod: 10 }, undefined, false));
        assert.strictEqual(stageOfRaw("Giao thành công"), "da_nhan", code);
        assert.strictEqual(stageOfRaw("Đã hoàn"), "hoan", code);
        assert.strictEqual(stageOfRaw("Đang hoàn"), "hoan", code);
        for (const raw of ["Giao không thành công", "Khách hẹn lúc khác giao", "Khách từ chối nhận hàng"]) assert.strictEqual(stageOfRaw(raw), "giao_hut", `${code} ${raw}`);
        assert.strictEqual(stageOfRaw("Đang giao hàng"), "dang_giao", code);
        assert.strictEqual(stageOfRaw("Xuất kho"), "dang_di", code);
        assert.strictEqual(stageOfRaw("Đã lên đơn"), "da_len_don", code);
        assert.strictEqual(stageOfRaw("Chưa lên đơn", ""), "chua_gui", code);
        assert.strictEqual(stageOfRaw("Hủy đơn"), "huy", code);
        // Chữ đo trên bảng NAZA thật 30/11/2026, trước đó chưa khai: Sing 32 dòng "Đã hoàn về kho" không có mã chuẩn.
        assert.strictEqual(stageOfRaw("Đã hoàn về kho"), "hoan", code);
        assert.strictEqual(stageOfRaw("TIÊU HỦY"), "hoan", code);
        assert.strictEqual(stageOfRaw("Người nhận vắng mặt"), "giao_hut", code);
        assert.strictEqual(stageOfRaw("Địa chỉ này không tồn tại"), "giao_hut", code);
        assert.strictEqual(stageOfRaw("Đơn hàng có vấn đề"), "su_co", code);
        assert.strictEqual(stageOfRaw("ĐƠN HÀNG CÓ VẤN ĐÈ"), "su_co", `${code} — bảng gõ sai dấu vẫn phải vào Sự cố`);
        assert.strictEqual(mk.status_map["Đã hoàn về kho"], "Returned", code);
        assert.strictEqual(mk.status_map["Người nhận vắng mặt"], "DeliveryFailure", code);
    }
});
t("chữ đối tác CHƯA khai status_map vẫn đoán được chặng theo chữ, không rơi vào 'chưa có vận đơn'", () => {
    assert.strictEqual(D.deliveryStage(null, "Giao hàng không thành công", true), "giao_hut");
    assert.strictEqual(D.deliveryStage(null, "Đang giao hàng lần 2", true), "dang_giao");
    assert.strictEqual(D.deliveryStage(null, "Đang trung chuyển quốc tế", true), "dang_di");
    assert.strictEqual(D.deliveryStage(null, "Giao hàng thành công", true), "da_nhan");
    assert.strictEqual(D.deliveryStage(null, "Hàng bị thất lạc", true), "su_co");
    assert.strictEqual(D.deliveryStage(null, "", false), "chua_gui");
});
t("17TRACK ngừng theo dõi (Expired) mà đối tác chưa ghi kết quả → sự cố, không tính là đã nhận hay hoàn", () => {
    assert.strictEqual(D.deliveryStage("Expired", "Đang trung chuyển"), "su_co");
    assert.strictEqual(D.deliveryOutcome("Expired", "Đang trung chuyển"), null);
});

console.log("── Đơn Mới trên POS (chưa xác nhận, 02/12/2026) ──");
t("Draft → ô 'Chưa xác nhận' (không lẫn Chờ gửi hàng), không phải giao / hoàn / huỷ; ô đứng sau Chờ gửi hàng, trước Huỷ", () => {
    assert.strictEqual(D.DRAFT_STATUS, "Draft");
    assert.strictEqual(D.deliveryStage("Draft", "Chưa xác nhận", false), "chua_xac_nhan");
    assert.strictEqual(D.deliveryStage("Draft", "Chưa xác nhận"), "chua_xac_nhan");
    assert.strictEqual(D.deliveryOutcome("Draft", "Chưa xác nhận"), null);
    const ids = D.DELIVERY_STAGES.map((x) => x.id);
    assert.strictEqual(ids.indexOf("chua_xac_nhan"), ids.indexOf("chua_gui") + 1);
    assert.strictEqual(ids.indexOf("huy"), ids.indexOf("chua_xac_nhan") + 1);
    assert.strictEqual(D.DELIVERY_STAGES.find((x) => x.id === "chua_xac_nhan").label, "Chưa xác nhận");
    const s = L.posDraftShipment({ order_id: 5, order_date: "2026-12-02", status_name: "new", cod: 0 });
    assert.strictEqual(stageOfShipment(s), "chua_xac_nhan");
});

console.log("── Đếm ──");
t("đủ mọi chặng theo thứ tự, cộng đúng tiền, tổng bằng số đơn; ô nhận / hoàn khớp deliveryOutcome", () => {
    const rows = [
        { status: "Delivered", text: "Giao thành công", has: true, money: 800000 },
        { status: "Delivered", text: "Giao thành công", has: true, money: 700000 },
        { status: "Returned", text: "Đã hoàn", has: true, money: 693000 },
        { status: "DeliveryFailure", text: "Giao hỏng, chờ giao lại", has: true, money: 500000 },
        { status: "OutForDelivery", text: "Đang giao", has: true, money: 400000 },
        { status: "InfoReceived", text: "Đã lên đơn", has: true, money: 300000 },
        { status: null, text: "Chờ gửi hàng", has: false, money: null },
        { status: "Cancelled", text: "Đã huỷ", has: true, money: 100000 },
        { status: "Draft", text: "Chưa xác nhận", has: false, money: 1046725 },
    ];
    const c = D.countDeliveryStages(rows, (r) => ({ status: r.status, text: r.text, hasTracking: r.has, money: r.money }));
    assert.deepStrictEqual(c.map((x) => x.id), D.DELIVERY_STAGES.map((x) => x.id));
    const by = Object.fromEntries(c.map((x) => [x.id, x]));
    assert.deepStrictEqual([by.da_nhan.n, by.da_nhan.money], [2, 1500000]);
    assert.deepStrictEqual([by.hoan.n, by.hoan.money], [1, 693000]);
    assert.deepStrictEqual([by.giao_hut.n, by.dang_giao.n, by.da_len_don.n, by.chua_gui.n, by.huy.n], [1, 1, 1, 1, 1]);
    assert.deepStrictEqual([by.su_co.n, by.cho_lay.n, by.dang_di.n], [0, 0, 0]);
    assert.strictEqual(by.chua_gui.money, 0);
    // Tiền đơn Mới nằm riêng ở ô của nó — không cộng vào Chờ gửi hàng hay ô nào khác.
    assert.deepStrictEqual([by.chua_xac_nhan.n, by.chua_xac_nhan.money], [1, 1046725]);
    assert.strictEqual(c.reduce((a, x) => a + x.n, 0), rows.length);
    const giao = rows.filter((r) => D.deliveryOutcome(r.status, r.text) === "giao").length;
    const hoan = rows.filter((r) => D.deliveryOutcome(r.status, r.text) === "hoan").length;
    assert.deepStrictEqual([by.da_nhan.n, by.hoan.n], [giao, hoan]);
});
t("tên bên giao hàng của bảng đối tác khai ở talpha_rules.json → tracking.partner_label (NAZA cho Đài, Sing, Nhật)", () => {
    for (const code of ["TW", "SG", "JP"]) assert.strictEqual(T.trackMarket(code).partner_label, "NAZA", code);
    assert.ok(W);   // weship.js biên dịch cùng lượt — luật chữ WeShip ở trên đọc qua tracking.js
});

// ── Chữ trạng thái Sổ đơn Đài (28/12/2026): chữ NAZA đứng lại từ lúc 17TRACK nhận đơn ──
const TW = require("../.test-build/tw-ledger-status.js");
const twStage = (st) => { const l = TW.twLedgerStatus(st, "73N1"); return [l.text, D.deliveryStage(st.status, l.text)]; };
t("Đài: nguồn 17TRACK thì chữ theo mã 17TRACK, không theo chữ NAZA cũ", () => {
    const s17 = (status, sub_status) => ({ source: "17track", status, sub_status, raw_status: "Đang trung chuyển" });
    assert.deepStrictEqual(twStage(s17("Delivered", "Delivered_Other")), ["Giao thành công", "da_nhan"]);
    assert.deepStrictEqual(twStage(s17("AvailableForPickup")), ["Đợi khách lấy", "cho_lay"]);
    assert.deepStrictEqual(twStage(s17("Exception", "Exception_Returned")), ["Đã hoàn về kho", "hoan"]);
    assert.deepStrictEqual(twStage(s17("Exception", "Exception_Returning")), ["Đang hoàn", "hoan"]);
    assert.deepStrictEqual(twStage(s17("Exception", "Exception_Other")), ["Sự cố, chờ xử lý", "su_co"]);
});
t("Đài: nguồn NAZA giữ chữ NAZA; 17TRACK nói ngược thì ghi rõ mà không đổi ô", () => {
    const naza = (x) => ({ source: "doi_tac", status: "Delivered", raw_status: "Đã giao thành công", ...x });
    assert.deepStrictEqual(TW.twLedgerStatus(naza({}), "x"), { text: "Đã giao thành công", note: "" });
    assert.deepStrictEqual(TW.twLedgerStatus(undefined, "x"), { text: "", note: "" });
    const m = naza({ t17_status: "Exception", t17_sub_status: "Exception_Returned" });
    assert.deepStrictEqual(twStage(m), ["Đã giao thành công · 17TRACK báo hàng trả về", "da_nhan"]);
    assert.match(TW.twLedgerStatus(m, "x").note, /HOÀN/);
    assert.deepStrictEqual(twStage({ source: "doi_tac", status: "Returned", raw_status: "Đã hoàn về kho", t17_status: "Delivered" }),
        ["Đã hoàn về kho · 17TRACK báo khách đã nhận", "hoan"]);
});

console.log(`\n${pass} test qua`);
