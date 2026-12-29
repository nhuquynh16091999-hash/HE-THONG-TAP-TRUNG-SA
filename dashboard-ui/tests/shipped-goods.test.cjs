/**
 * Giá vốn theo hàng kho thực gửi (Sỹ Anh chốt 28/12/2026). Sai ở đây là sai lãi: đếm đôi số cái đơn ghép,
 * tính hai lần một kiện khi bảng kho lặp dòng, hay ghép nhầm kiện của lần mua khác.
 */
const assert = require("assert");
const G = require("../.test-build/shipped-goods.js");

let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log("  ✓", name); };
const opt = { digits: 8, maxGapDays: 7 };
const parcel = (order_no, phone, order_date, sku = "097 - SET 30", quantity = 1, status = "") =>
    G.toParcel({ order_no, phone, order_date, sku, quantity, status });
const items = (sku, q) => Object.fromEntries(G.shippedItems(sku, q).map((x) => [x.ma, x.qty]));

console.log("── Đọc SKU + số lượng của kho ──");
t("một mã: số lượng là số cái; trống thì 1", () => {
    assert.deepStrictEqual(items("097 - SET 30", 2), { "097": 2 });
    assert.deepStrictEqual(items("011-ATTL birth month set", ""), { "011": 1 });
});
t("đơn ghép: số lượng là TỔNG cả đơn, không nhân cho từng mã", () => {
    assert.deepStrictEqual(items("042 - BLACK + 043 - COFFEE", 2), { "042": 1, "043": 1 });
    assert.deepStrictEqual(items("042 - BLACK + 043 - COFFEE", 4), { "042": 2, "043": 2 });
    assert.deepStrictEqual(items("042 - BLACK*2 + 043 - COFFEE*2", "4"), { "042": 2, "043": 2 });
    assert.deepStrictEqual(items("042 - BLACK*1 + 044 - BROWN*1 + 043 - COFFEE*2;", 4), { "042": 1, "044": 1, "043": 2 });
    assert.deepStrictEqual(items("043 - COFFEE + 042 - BLACK + 044 - BROWN + 043 - COFFEE", 4), { "043": 2, "042": 1, "044": 1 });
});
t("ghi riêng từng mã '2+2' / '2-2' là mỗi mã 2 cái, không phải 22", () => {
    assert.deepStrictEqual(items("040 - VONGVANG1 + 046 - SET4", "2+2"), { "040": 2, "046": 2 });
    assert.deepStrictEqual(items("046 - SET4 + 040 - VONGVANG1", "2-2"), { "046": 2, "040": 2 });
    assert.deepStrictEqual(items("046 - SET4 + 040 - VONGVANG1", "1+3"), { "046": 1, "040": 3 });
    assert.strictEqual(G.totalQuantity("2+2"), 4);
    assert.strictEqual(G.totalQuantity(""), 1);
});
t("số lượng nhỏ hơn số món ghi trong SKU → tin SKU", () => assert.deepStrictEqual(items("046 - SET4 + 040 - VONGVANG1", 1), { "046": 1, "040": 1 }));
t("số trong tên không phải số cái (SET 10*3 = 3 cái, SET 30 = 1 cái)", () => {
    assert.deepStrictEqual(items("046 - SET4*3 + 053 - SET 10*3", 6), { "046": 3, "053": 3 });
    assert.deepStrictEqual(items("097 - SET 30", 1), { "097": 1 });
});
t("có món không đọc ra mã → null, không tính thiếu", () => {
    assert.strictEqual(G.shippedItems("042 - BLACK + quà tặng", 2), null);
    assert.strictEqual(G.shippedItems("", 2), null);
});

console.log("── Ghép đơn POS với kiện ──");
t("cùng 8 số cuối điện thoại, khác cách ghi mã nước", () => {
    const m = G.matchShipped([{ key: "JP-1", phone: "+81 90-1234-5678", day: "2026-12-07" }], [parcel("J1", "09012345678", "2026-12-08")], opt);
    assert.strictEqual(m.get("JP-1").order_no, "J1");
});
t("khách mua hai lần: mỗi đơn một kiện, gần ngày nhất", () => {
    const m = G.matchShipped(
        [{ key: "JP-1", phone: "0901234567", day: "2026-12-07" }, { key: "JP-2", phone: "0901234567", day: "2026-12-11" }],
        [parcel("J2", "0901234567", "2026-12-11"), parcel("J1", "0901234567", "2026-12-08")], opt);
    assert.deepStrictEqual([m.get("JP-1").order_no, m.get("JP-2").order_no], ["J1", "J2"]);
});
t("bảng kho lặp dòng → chỉ tính một kiện; hai đơn một kiện → đơn sau không có kiện", () => {
    const o = (key) => ({ key, phone: "0901234567", day: "2026-12-21" });
    assert.strictEqual(G.matchShipped([o("JP-1")], [parcel("J9", "0901234567", "2026-12-21"), parcel("J9", "0901234567", "2026-12-21")], opt).size, 1);
    const m = G.matchShipped([o("JP-2"), o("JP-1")], [parcel("J9", "0901234567", "2026-12-21")], opt);
    assert.deepStrictEqual([...m.keys()], ["JP-1"]);
});
t("quá hạn ngày hoặc không có số điện thoại → không ghép", () => {
    assert.strictEqual(G.matchShipped([{ key: "A", phone: "0901234567", day: "2026-12-01" }], [parcel("J1", "0901234567", "2026-12-09")], opt).size, 0);
    assert.strictEqual(G.matchShipped([{ key: "A", phone: "", day: "2026-12-01" }], [parcel("J1", "", "2026-12-01")], opt).size, 0);
});
t("kiện huỷ, thiếu ngày, SKU lạ → bỏ", () => {
    for (const st of ["Hủy đơn", "Huỷ đơn", "Cancelled"]) assert.strictEqual(parcel("J1", "0901234567", "2026-12-01", "097", 1, st), null);
    assert.strictEqual(parcel("J1", "0901234567", ""), null);
    assert.strictEqual(parcel("J1", "0901234567", "2026-12-01", "chưa rõ"), null);
    assert.ok(parcel("J1", "0901234567", "2026-12-01", "097", 1, "TIÊU HỦY"), "tiêu huỷ là mất hàng thật, vẫn tính tiền hàng");
});

console.log("── Tiền hàng một kiện ──");
const gia = (ma) => ({ "042": 100, "043": 200 })[ma] ?? null;
t("cộng theo mã × số cái", () => assert.deepStrictEqual(G.parcelCost(parcel("J1", "0901234567", "2026-12-01", "042 + 043*2", 3), gia), { units: 3, cost: 500, missing: [] }));
t("mã chưa khai giá → báo thiếu", () => assert.deepStrictEqual(G.parcelCost(parcel("J1", "0901234567", "2026-12-01", "042 + 999", 2), gia).missing, [{ ma: "999", qty: 1 }]));
t("kiện giao lại dùng hàng của kiện hoàn → 0đ", () => assert.strictEqual(G.parcelCost(parcel("T1467 (7564042426-z)", "0901234567", "2026-12-01", "042", 1), gia).cost, 0));

console.log(`\n${pass} phép thử qua.`);
