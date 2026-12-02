/**
 * Vận đơn Việt Nam (11/11/2026): trạng thái J&T nằm trong đơn POS (partner.extend_update).
 * Chữ mẫu lấy từ đơn thật shop VIỆT NAM 1329125435.
 */
const assert = require("assert");
const J = require("../.test-build/pos-jt.js");
const T = require("../.test-build/tracking.js");

let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log("  ✓", name); };
const VN = T.trackMarket("VN");
const order = (events, o = {}) => ({
    order_id: 7, order_date: "2026-11-05", status_name: "shipped", cod: 99000,
    customer: "Nguyễn Văn A", phone: "0912345678", province: "Nghệ An", district: "Yên Thành",
    time_send_partner: "2026-11-05T09:00:00",
    partner: JSON.stringify({ extend_code: "802861888430", extend_update: events }), ...o,
});
const ev = (status, at, note = null) => ({ status, update_at: at, note, tracking_id: "802861888430" });

console.log("── Vận đơn Việt Nam (J&T qua POS) ──");
t("VN khai provider pos, nguồn pos", () => {
    assert.strictEqual(VN.code, "VN");
    assert.strictEqual(VN.provider, "pos");
    assert.strictEqual(VN.source, "pos");
    assert.ok(VN.status_rules.length >= 8);
});
t("sự kiện MỚI NHẤT quyết định trạng thái, không theo thứ tự trong mảng", () => {
    const s = J.posJtShipment(order([
        ev("Giao kiện thành công | Ký nhận", "2026-11-08T10:00:00+07:00"),
        ev("Đang giao hàng", "2026-11-08T07:00:00+07:00"),
        ev("Chờ vận chuyển lấy hàng", "2026-11-05T16:00:00+07:00"),
    ]), VN.status_rules);
    assert.strictEqual(s.status, "Delivered");
    assert.strictEqual(s.track17_code, "802861888430");
    assert.strictEqual(s.source, "pos");
    assert.strictEqual(s.cod_local, 99000);
});
t("giao hỏng: lý do từ ghi chú, đếm số lần hỏng", () => {
    const evs = [
        ev("Đang giao hàng", "2026-11-07T07:00:00+07:00"),
        ev("Giao hàng không thành công", "2026-11-07T15:00:00+07:00", "Không liên lạc được Khách hàng/khóa máy"),
        ev("Đang giao hàng", "2026-11-08T07:00:00+07:00"),
        ev("Giao hàng không thành công", "2026-11-08T15:00:00+07:00", "Người mua hẹn lại ngày nhận"),
    ];
    const s = J.posJtShipment(order(evs), VN.status_rules);
    assert.strictEqual(s.status, "DeliveryFailure");
    assert.strictEqual(s.sub_status, "DeliveryFailure_Rescheduled");
    assert.strictEqual(s.fail_count, 2);
    const s2 = J.posJtShipment(order(evs.slice(0, 2)), VN.status_rules);
    assert.strictEqual(s2.sub_status, "DeliveryFailure_NoResponse");
    const s3 = J.posJtShipment(order([ev("Giao hàng không thành công", "2026-11-07T15:00:00+07:00", "Từ chối-Không đặt hàng")]), VN.status_rules);
    assert.strictEqual(s3.sub_status, "DeliveryFailure_Rejected");
});
t("chuyển hoàn: đang hoàn ≠ đã hoàn", () => {
    assert.strictEqual(J.posJtShipment(order([ev("Chuyển hoàn", "2026-11-09T10:00:00+07:00")]), VN.status_rules).status, "Exception");
    assert.strictEqual(J.posJtShipment(order([ev("Chuyển hoàn thành công | Ký nhận", "2026-11-10T10:00:00+07:00")]), VN.status_rules).status, "Returned");
});
t("trung chuyển = đang đi; status_since lùi về sự kiện đầu cùng trạng thái", () => {
    const s = J.posJtShipment(order([
        ev("Đã lấy hàng thành công", "2026-11-05T18:00:00+07:00"),
        ev("Kiện hàng đến kho trung chuyển", "2026-11-06T02:00:00+07:00"),
        ev("Xuất kho trung chuyển", "2026-11-06T09:00:00+07:00"),
    ]), VN.status_rules);
    assert.strictEqual(s.status, "InTransit");
    assert.strictEqual(s.status_since, "2026-11-05T11:00:00.000Z");
});
t("chưa có mã J&T → không bịa trạng thái", () => {
    const s = J.posJtShipment(order([], { partner: null, status_name: "pending" }), VN.status_rules);
    assert.strictEqual(s.status, null);
    assert.strictEqual(s.tracking, "DON-7");
    assert.ok(s.last_event.includes("Chưa có mã vận đơn"));
});
t("ô partner trong kho số là Python repr (nháy đơn, None, True) — vẫn đọc được", () => {
    const repr = "{'cod': 0, 'paid_at': None, 'system_created': True, 'extend_code': '802860297622', "
        + "'extend_update': [{'key': 'a', 'location': \"Kiện tới kho 【Long An】 nhà O'Neil\", 'note': None, "
        + "'status': 'Giao kiện thành công | Ký nhận', 'tracking_id': '802860297622', 'update_at': '2026-11-11T19:16:05+07:00'}, "
        + "{'key': 'b', 'location': None, 'note': 'Người mua hẹn lại ngày nhận', 'status': 'Giao hàng không thành công', "
        + "'update_at': '2026-11-10T15:00:00+07:00'}], 'weight': '3.0', 'x': 1.5e3}";
    const r = J.parsePartnerJt(repr);
    assert.strictEqual(r.awb, "802860297622");
    assert.deepStrictEqual(r.events.map((e) => e.status), ["Giao hàng không thành công", "Giao kiện thành công | Ký nhận"]);
    assert.strictEqual(r.events[0].note, "Người mua hẹn lại ngày nhận");
    const s = J.posJtShipment(order([], { partner: repr }), VN.status_rules);
    assert.strictEqual(s.status, "Delivered");
    assert.strictEqual(s.fail_count, 1);
    assert.strictEqual(J.parsePythonRepr("{'a': "), null);
});
// ── Ả Rập Saudi (02/12/2026): Sỹ Anh mở Sổ đơn hàng không thấy Saudi. Shop do kho D&T vận hành, chưa đơn nào
//    được gửi đi nên chưa biết hãng giao → đọc đơn POS như Việt Nam + lấy trạng thái đơn POS khi không có nhật ký hãng.
console.log("── Sổ đơn Saudi (đơn POS, chưa nối hãng) ──");
const SA = T.trackMarket("SA");
const saOpt = { carrier: SA.carrier_name, posFallback: SA.pos_status_fallback };
const saOrder = (status_name, partner, o = {}) => ({
    order_id: 2, order_date: "2026-12-01", status_name, status_category: "DANG_GIAO", cod: 149,
    customer: "Maria Santos", phone: "0551234567", province: "Riyadh", district: "", partner, ...o,
});
t("Saudi khai provider pos + lấy trạng thái đơn POS; Việt Nam giữ nguyên (J&T, không lấy trạng thái POS)", () => {
    assert.deepStrictEqual([SA.code, SA.provider, SA.source, SA.pos_market, SA.store], ["SA", "pos", "pos", "SA", "tracking_sa"]);
    assert.deepStrictEqual([SA.carrier_name, SA.pos_status_fallback, SA.stale_days, SA.status_rules.length], ["D&T", true, 4, 0]);
    assert.deepStrictEqual([VN.carrier_name, VN.pos_status_fallback], ["J&T", false]);
    assert.deepStrictEqual(T.posSourceLabel(VN), { nhan: "Đơn POS + trạng thái J&T đi kèm đơn", hang: "J&T (theo đơn POS)" });
    assert.deepStrictEqual(T.posSourceLabel(SA), { nhan: "Đơn POS + trạng thái đơn trên POS (chưa nối hãng giao của D&T)", hang: "D&T (theo đơn POS)" });
});
t("đơn Saudi đang đóng hàng (đơn thật 01/12/2026, chưa có mã vận đơn) → chưa gửi hàng, ghi rõ trạng thái POS", () => {
    const s = J.posJtShipment(saOrder("packing", null), SA.status_rules, "Sỹ Anh", saOpt);
    assert.strictEqual(s.status, null);
    assert.strictEqual(s.tracking, "DON-2");
    assert.strictEqual(s.track17_code, null);
    assert.strictEqual(s.registered, false);
    assert.strictEqual(s.last_event, "Chưa có mã vận đơn — POS: packing");
    assert.deepStrictEqual([s.ship_method, s.marketer, s.cod_local, s.order_date, s.city], ["D&T", "Sỹ Anh", 149, "2026-12-01", "Riyadh"]);
});
t("không có nhật ký hãng → theo trạng thái đơn POS: shipped đang đi, delivered đã giao, returning đang hoàn, returned đã hoàn", () => {
    const p = "{'extend_code': 'SA1234567', 'extend_update': [], 'partner_status': None}";      // hình dữ liệu shop D&T (đo trên đơn UAE LDP)
    const sent = { time_send_partner: "2026-12-02T08:00:00" };
    const shipped = J.posJtShipment(saOrder("shipped", p, sent), SA.status_rules, null, saOpt);
    assert.deepStrictEqual([shipped.status, shipped.sub_status, shipped.tracking, shipped.registered], ["InTransit", null, "SA1234567", true]);
    assert.strictEqual(shipped.last_event, "Theo đơn POS: Đã gửi hàng — chưa có cập nhật của hãng");
    assert.strictEqual(shipped.status_since, "2026-12-02T08:00:00.000Z");
    assert.strictEqual(shipped.raw_status, null);                                                  // không bị liệt kê là "trạng thái lạ"
    assert.strictEqual(J.posJtShipment(saOrder("delivered", p, sent), [], null, saOpt).status, "Delivered");
    assert.strictEqual(J.posJtShipment(saOrder("received_money", p, sent), [], null, saOpt).status, "Delivered");
    const returning = J.posJtShipment(saOrder("returning", p, sent), [], null, saOpt);
    assert.deepStrictEqual([returning.status, returning.sub_status], ["Exception", "Exception_Returning"]);
    assert.strictEqual(J.posJtShipment(saOrder("returned", p, sent), [], null, saOpt).status, "Returned");
    // Có mã nhưng POS chưa ghi đã gửi (pending) → vẫn là "đã tạo vận đơn", tên hãng theo cấu hình.
    const pending = J.posJtShipment(saOrder("pending", p), [], null, saOpt);
    assert.deepStrictEqual([pending.status, pending.last_event], ["InfoReceived", "Có mã D&T, chưa có cập nhật"]);
});
t("POS có ghi nhật ký hãng thì nhật ký thắng trạng thái đơn; chữ chưa khai luật để nguyên văn cho màn liệt kê", () => {
    const p = JSON.stringify({ extend_code: "SA1234567", extend_update: [{ status: "Out for delivery", update_at: "2026-12-03T06:00:00", note: null }] });
    const s = J.posJtShipment(saOrder("delivered", p), SA.status_rules, null, saOpt);
    assert.strictEqual(s.status, "InfoReceived");                 // KHÔNG nhảy sang Delivered theo POS khi hãng đã có tiếng nói
    assert.strictEqual(s.raw_status, "Out for delivery");
    assert.strictEqual(s.last_event, "Out for delivery");
});
t("Việt Nam không đổi: không bật lấy trạng thái POS → đơn shipped chưa có nhật ký vẫn là 'Có mã J&T, chưa có cập nhật'", () => {
    const s = J.posJtShipment(order([]), VN.status_rules);
    assert.deepStrictEqual([s.status, s.last_event, s.ship_method], ["InfoReceived", "Có mã J&T, chưa có cập nhật", "J&T"]);
    const s2 = J.posJtShipment(order([], { status_name: "delivered" }), VN.status_rules, null, { carrier: VN.carrier_name, posFallback: VN.pos_status_fallback });
    assert.strictEqual(s2.status, "InfoReceived");
});


console.log(`\n${pass} phép thử vận đơn Việt Nam qua.`);
