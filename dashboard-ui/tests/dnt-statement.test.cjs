/**
 * Sao kê D&T UAE (28/12/2026). Dựng theo mẫu file thật (đổi mã, không tên khách). Chỗ sai là mất tiền thật:
 * đọc cột "COD" thay "COD NHẬN VỀ" là đơn hoàn thành đã trả; không soát xuyên kỳ là bỏ lọt phí thu hai lần.
 */
const assert = require("assert");
const D = require("../.test-build/dnt-statement.js");
const S = require("../.test-build/cod-statement-market.js");
const L = require("../.test-build/cod-market-ledger.js");

let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log("  ✓", name); };

const HEAD = ["", "NGÀY ĐẨY ĐƠN", "POS", "MÃ VẬN ĐƠN", "NGƯỜI NHẬN", "SĐT", "ĐỊA CHỈ", "COD", "SẢN PHẨM", "SỐ LƯỢNG", "SALE", "MÃ ĐƠN HÀNG",
    "TRẠNG THÁI CUỐI", "MÃ KHÁCH HÀNG", "KHU VỰC", "PHÍ VC", "PHÍ THU COD", "PHÍ HOÀN", "PHÍ TLS", "PHÍ FF", "PHỤ PHÍ KHÁC", "COD NHẬN VỀ", "NGÀY NHẬN COD", "ĐỐI SOÁT"];
const row = (n, cod, status, f = {}) => {
    const r = HEAD.map(() => "");
    r[3] = `VS100000${n}`; r[7] = String(cod); r[11] = `AF101090498O${n}`; r[12] = status;
    r[15] = String(f.vc ?? ""); r[16] = String(f.tc ?? ""); r[17] = "0"; r[19] = String(f.ff ?? ""); r[20] = String(f.pk ?? ""); r[21] = String(f.nhan ?? "");
    return r;
};
const file = (rows, sum, claw = []) => [
    { name: "DATA DƠN HÀNG", rows: [HEAD, ...rows] },
    { name: "SUMMARY", rows: [["BẢNG TỔNG HỢP THANH TOÁN", ""], ["TỔNG COD THU VỀ", String(sum.cod)], ["TỔNG PHÍ VẬN CHUYỂN", String(sum.vc)], ["TỔNG PHÍ HOÀN", "0"],
        ["TỔNG PHÍ THU COD", String(sum.tc)], ["TỔNG PHÍ TELESALE", "0"], ["TỔNG PHÍ FF", String(sum.ff)], ["PHỤ PHÍ KHÁC", String(sum.pk)], ["COD THANH TOÁN", String(sum.net)],
        ...(claw.length ? [["thu hồi COD đơn khách complain", String(-claw.reduce((a, c) => a + c[1], 0)), "", "", "", claw[0][0], String(claw[0][1]), "ANTALO"]] : []),
        ["Tỉ giá", String(sum.rate)], ["TỔNG TT VNĐ", String(sum.vnd)]] },
];
// Kỳ 1: gửi 4 đơn (đơn 4 quên thu FF). Kỳ 2: trả đơn 1, 4; thu FF lần hai cho đơn hoàn 2; phụ phí lần hai đơn 3; thu hồi đơn 9.
const K1 = file([row(1, 100, "COMPLETED", { ff: 3 }), row(2, 99, "", { ff: 3 }), row(3, 159, "", { ff: 3, pk: 1 }), row(4, 149, "")],
    { cod: 0, vc: 0, tc: 0, ff: 9, pk: 1, net: -10, rate: 6900, vnd: -69000 });
const K2 = file([row(1, 100, "COMPLETED", { vc: 17, tc: 3, nhan: 100 }), row(4, 149, "COMPLETED", { nhan: 149 }), row(2, 99, "RETURNED", { ff: 3 }), row(3, 159, "", { pk: 1 })],
    { cod: 249, vc: 17, tc: 3, ff: 3, pk: 1, net: 225, rate: 7000, vnd: 882000 }, [["VS1000009", 99]]);
const p1 = D.parseDntStatement(K1), p2 = D.parseDntStatement(K2);

t("nhận mẫu D&T, đọc mã shop; bảng thường thì trả null", () => {
    assert.deepStrictEqual(p1.shop_ids, ["101090498"]);
    assert.strictEqual(p1.lines[0].order_id, "1");
    assert.strictEqual(D.parseDntStatement([{ name: "x", rows: [["Tracking", "COD"], ["VS1000001", "100"]] }]), null);
});
t("chỉ đơn có COD NHẬN VỀ là đã trả — đơn hoàn có cột COD không lọt vào", () => {
    assert.strictEqual(D.dntPaidRows(p1, "2026-12-16").length, 0);
    assert.deepStrictEqual(D.dntPaidRows(p2, "2026-12-23").map((r) => [r.tracking, r.amount]), [["VS1000001", 100], ["VS1000004", 149]]);
});
t("SUMMARY khớp chi tiết; sửa một số là báo đúng khoản", () => {
    assert.deepStrictEqual(D.dntSummaryGaps(p1), []); assert.deepStrictEqual(D.dntSummaryGaps(p2), []);
    const bad = { ...p2, summary: { ...p2.summary, ship: 34 } };
    assert.match(D.dntSummaryGaps(bad)[0], /Phí vận chuyển/);
});
const kho = [["a", "2026-12-16", p1], ["b", "2026-12-23", p2]].map(([id, ngay, part]) => ({
    id, ngay, filename: `${ngay}.xlsx`, uploaded_at: `${ngay}T00:00:00Z`, kieu: "dnt", rows: D.dntPaidRows(part, ngay), dnt: part, canh_bao: [] }));
t("soát xuyên kỳ, kho lưu ngược thứ tự vẫn đúng: FF hai lần, phụ phí hai lần, thu COD sai, thu thiếu", () => {
    const a = D.auditDntPeriods([...kho].reverse().map((s) => ({ id: s.id, ngay: s.ngay, part: s.dnt })), D.dntScheduleFor("AE"));
    assert.deepStrictEqual(a.get("a").issues, []);
    assert.deepStrictEqual(a.get("a").extra, { so_don: 1, tien: 1 });
    assert.deepStrictEqual(Object.fromEntries(a.get("b").issues.map((i) => [i.order_id, i.chenh])), { 1: 1, 2: 3, 3: 1, 4: -(17 + 2.98 + 3) });
    assert.deepStrictEqual(a.get("b").extra, { so_don: 0, tien: 0 });
});
t("UAE LDP mượn bảng giá AE; Đài dùng NAZA thì không có bảng D&T", () => {
    assert.strictEqual(D.dntScheduleFor("AEL").delivered_ship_fee, 17);
    assert.strictEqual(D.dntScheduleFor("TW"), null);
});
t("sổ: phải nhận đọc từ file, luồng tiền tự khớp, đủ việc cần hỏi; cùng ngày thì thay kỳ", () => {
    const don = [1, 2, 3, 4].map((n) => ({ order_id: String(n), tracking: `VS100000${n}`, order_date: "2026-12-10", trang_thai: "", ly_do: null, khach: "",
        nhom: n === 2 ? "khong_tinh" : n === 3 ? "chua_giao" : "da_giao", cod_local: [100, 99, 159, 149][n - 1] }));
    const k = S.matchMarketStatements(don, kho, 7000);
    assert.strictEqual(k.da_tra.so_don, 2); assert.strictEqual(k.lech.length + k.khong_co_don.length, 0);
    const so = L.buildCodMarketLedger({ code: "AE", currency: "AED", symbol: "AED", rateVnd: 7000, don, kho, k, actions: { done: {}, bank: {} }, asOf: "2026-12-24" });
    assert.strictEqual(so.ky[0].phai_nhan_vnd, 882000); assert.strictEqual(so.ky[0].luong.chenh_vnd, 0); assert.strictEqual(so.ky[1].trang_thai, "am");
    assert.strictEqual(so.tien_ve.cach_uoc, "dnt");
    // Đơn 3 đã thu FF: còn mất 17 + 2% × 159 → (159 − 20,18) × 7.000.
    assert.strictEqual(so.tien_ve.con_lai_chua_giao.vnd_uoc, Math.round((159 - 17 - 3.18) * 7000));
    for (const id of ["phi-sai", "phu-phi", "thu-hoi"]) assert.ok(so.viec.some((v) => v.id === id), id);
    assert.ok(!JSON.stringify([so.viec, so.checks]).includes("NAZA"));
    assert.strictEqual(S.replaceSamePeriod(kho, { ...kho[0], id: "c", filename: "ban sua 16.xlsx" }).list.length, 2);
});
console.log(`\n${pass} phép thử đạt`);
