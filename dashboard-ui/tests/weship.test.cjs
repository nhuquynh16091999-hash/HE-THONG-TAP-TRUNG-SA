/**
 * Vận đơn UAE — trang tra đơn WeShip (Sỹ Anh chốt 28/09/2026).
 *
 * Chỗ sai là mất tiền thật:
 *   • đọc "DELIVERY SCHEDULED" thành "Delivered" → đơn chưa giao tính là tiền đã về;
 *   • trang đổi cấu trúc mà báo "không thấy đơn" → cả sổ im lặng đứng yên;
 *   • đơn chưa có mã AWB lặng lẽ biến mất → không ai hỏi D&T vì sao chưa gửi.
 * Trang mẫu dưới là HTML thật (rút gọn) của AWB VS1068057 ngày 28/09/2026.
 */
const assert = require("assert");
const W = require("../.test-build/weship.js");
const T = require("../.test-build/tracking.js");

let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log("  ✓", name); };

const AE = T.trackMarket("AE");
const TZ = "+04:00";

const eventRow = (date, time, place, event) => `
    <tr>
    <td align="left" class="text-center">
   ${date}  <div class="second-line">${time}</div>
    </td>
    <td align="left" class="text-left">${place}&nbsp;</td>
    <td align="left" class="text-left">${event}</td>
    </tr>`;
const trackingPage = (status, events, ref = "AF101090498O8") => `<html><body>
<div class="tracking-number">Tracking Number: VS1068057</div>
 <div class="panel-title">(Ref : ${ref})</div>  <table>
<thead><tr><th>From</th><th>To</th><th>Current Status</th><th>Current Activity</th></tr></thead>
<tbody>
    <tr>
        <td><div class="from-location">Dubai</div><div class="from-country">ANTALO</div></td>
        <td><div class="from-location">Ajman</div><div class="from-country">United Arab Emirates</div></td>
        <td><strong>${status}</strong></td>
        <td>${status} On: <br> 25/09/2026        9:41 AM</td>
      </tr>
 </tbody>
</table>
<table width="100%" border="0" align="center" class="status-table">
<tr>
    <th align="center" class="date"><strong>Date</strong></th>
    <th align="left"><strong>Location</strong></th>
    <th align="left"><strong>Activity</strong></th>
</tr>${events.join("")}
  </table>
<table><tr><td><div class="shipment-details">Domestic Parcel</div></td>
  <td align="left"><div class="shipment-details">0.5 Kgs</div></td>
  <td align="left"><div class="shipment-details">4</div></td></tr></table>
</body></html>`;

const DELIVERED = trackingPage("Delivered", [
    eventRow("25 Sep 2026", "05:40 PM", "Receiver Destination", "Delivered"),
    eventRow("25 Sep 2026", "09:41 AM", "MAIN OFFICE", "OUT FOR DELIVERY"),
    eventRow("24 Sep 2026", "01:27 PM", "123456789", "Check-in process done at hub"),
    eventRow("24 Sep 2026", "11:51 AM", "Customer Location", "Shipment at Collection Point"),
]);

console.log("── Giờ trên trang (giờ UAE +04:00) ──");
t("dạng bảng History: '25 Sep 2026 05:40 PM' → 13:40 UTC", () => {
    assert.strictEqual(W.weshipTime("25 Sep 2026 05:40 PM", TZ), "2026-09-25T13:40:00.000Z");
});
t("dạng ô tóm tắt: '25/09/2026 9:41 AM' → 05:41 UTC", () => {
    assert.strictEqual(W.weshipTime("25/09/2026 9:41 AM", TZ), "2026-09-25T05:41:00.000Z");
});
t("12 AM là nửa đêm, 12 PM là trưa", () => {
    assert.strictEqual(W.weshipTime("01 Oct 2026 12:05 AM", TZ), "2026-09-30T20:05:00.000Z");
    assert.strictEqual(W.weshipTime("01 Oct 2026 12:05 PM", TZ), "2026-10-01T08:05:00.000Z");
});
t("chữ lạ → null, không bịa mốc", () => {
    assert.strictEqual(W.weshipTime("hôm qua", TZ), null);
    assert.strictEqual(W.weshipTime("", TZ), null);
});

console.log("── Đọc trang ──");
t("trang có kết quả: mã tham chiếu, điểm đến, trạng thái, lịch sử mới nhất trước", () => {
    const p = W.parseWeshipPage(DELIVERED, "VS1068057", TZ);
    assert.strictEqual(p.found, true);
    assert.strictEqual(p.ref, "AF101090498O8");
    assert.strictEqual(p.to_city, "Ajman");
    assert.strictEqual(p.status_text, "Delivered");
    assert.strictEqual(p.events.length, 4);
    assert.deepStrictEqual(p.events[0], { at: "2026-09-25T13:40:00.000Z", location: "Receiver Destination", activity: "Delivered" });
    assert.strictEqual(p.weight, "0.5 Kgs");
    assert.strictEqual(p.pieces, "4");
});
t("trang báo 'Awb not found' → found=false", () => {
    const p = W.parseWeshipPage('<div class="alert">Awb not found</div>', "VS0", TZ);
    assert.strictEqual(p.found, false);
});
t("trang lạ (đổi cấu trúc) → NÉM lỗi, không báo 'không thấy đơn'", () => {
    assert.throws(() => W.parseWeshipPage("<html>Maintenance</html>", "VS0", TZ), /đổi cấu trúc/);
});

console.log("── Chữ trạng thái WeShip → trạng thái chuẩn (talpha_rules.json) ──");
const st = (x) => { const r = W.mapWeshipStatus(x, AE.status_rules); return r ? [r.status, r.sub_status] : null; };
t("UAE khai provider weship, nguồn POS", () => {
    assert.strictEqual(AE.provider, "weship");
    assert.strictEqual(AE.source, "pos");
    assert.strictEqual(AE.pos_market, "AE");
    assert.ok(AE.status_rules.length >= 8);
});
t("DELIVERY SCHEDULED ON NEXT DAY KHÔNG phải đã giao", () => {
    assert.deepStrictEqual(st("DELIVERY SCHEDULED ON NEXT DAY"), ["InTransit", "InTransit_Scheduled"]);
    assert.deepStrictEqual(st("Delivered"), ["Delivered", null]);
});
t("Rescheduled là hẹn lại (không nhầm với 'scheduled')", () => {
    assert.deepStrictEqual(st("Rescheduled"), ["DeliveryFailure", "DeliveryFailure_Rescheduled"]);
});
t("REFUSED / CUSTOMER CANCELLED / package cancelled → khách từ chối, còn cứu được", () => {
    for (const x of ["REFUSED", "CUSTOMER CANCELLED", "package cancelled"]) {
        assert.deepStrictEqual(st(x), ["DeliveryFailure", "DeliveryFailure_Rejected"], x);
    }
});
t("NO RESPONSE → không nghe máy", () => {
    assert.deepStrictEqual(st("NO RESPONSE"), ["DeliveryFailure", "DeliveryFailure_NoResponse"]);
});
t("các chặng thường", () => {
    assert.deepStrictEqual(st("Dispatched"), ["OutForDelivery", null]);
    assert.deepStrictEqual(st("OUT FOR DELIVERY"), ["OutForDelivery", null]);
    assert.deepStrictEqual(st("Check-in process done at hub"), ["InTransit", null]);
    assert.deepStrictEqual(st("Submitted"), ["InfoReceived", null]);
    assert.deepStrictEqual(st("Shipment at Collection Point"), ["InfoReceived", null]);
});
t("hoàn về người gửi là kết thúc, đang hoàn (chữ chưa gặp — luật đoán) là sự cố", () => {
    assert.deepStrictEqual(st("Returned to Shipper"), ["Returned", null]);
    assert.deepStrictEqual(st("Return in progress"), ["Exception", "Exception_Returning"]);
});
t("chữ chưa khai → null (hiện nguyên văn để khai thêm)", () => {
    assert.strictEqual(st("Held at customs"), null);
});

// Soát 28/11/2026 trên đơn thật (313 mã shop UAE + 77 mã shop UAE LDP) — chữ dưới đây là chữ gốc của hãng.
console.log("── Chữ hãng dùng thật, soát 28/11/2026 ──");
const C = require("../.test-build/cod-market.js");
t("hoàn thật: RETURN TO ORIGIN (ô tóm tắt) và dòng History của nó → Đã hoàn về", () => {
    assert.deepStrictEqual(st("RETURN TO ORIGIN"), ["Returned", null]);
    // Có chữ CANCELLED nhưng luật hoàn đứng trên luật từ chối.
    assert.deepStrictEqual(st("SHIPMENT RETURN TO ORIGIN due to ORDER CANCELLED"), ["Returned", null]);
});
t("'Return to Hub' là giao chưa xong, hàng về lại kho hãng — KHÔNG phải đang hoàn, tiền COD vẫn chờ về", () => {
    // VS1078666: 'Return to Hub' ngày 15/11, hãng đem đi giao lại 24/11 và 28/11.
    assert.deepStrictEqual(st("Return to Hub"), ["DeliveryFailure", null]);
    assert.deepStrictEqual(C.classifyByShipment(...st("Return to Hub")), { nhom: "chua_giao" });
    // Chữ hoàn chưa gặp vẫn rơi về luật chung.
    assert.deepStrictEqual(st("Return in progress"), ["Exception", "Exception_Returning"]);
    assert.deepStrictEqual(st("Check-in process done at hub"), ["InTransit", null]);
});
t("ô tóm tắt 'Return to Hub' + lần giao cuối NO RESPONSE: giao hỏng từ lần gọi đầu, câu kèm chữ gốc", () => {
    const p = W.parseWeshipPage(trackingPage("Return to Hub", [
        eventRow("27 Nov 2026", "09:17 AM", "MAIN OFFICE", "NO RESPONSE"),
        eventRow("26 Nov 2026", "05:30 PM", "MAIN OFFICE", "NO RESPONSE"),
        eventRow("26 Nov 2026", "09:44 AM", "MAIN OFFICE", "Shipment out for delivery"),
    ], "AF101122738O1"), "VS1090001", TZ);
    const k = W.weshipTrack(p, AE.status_rules);
    assert.strictEqual(k.status, "DeliveryFailure");
    assert.strictEqual(k.raw_status, "Return to Hub");
    assert.strictEqual(k.status_time, "2026-11-26T13:30:00.000Z");
    assert.strictEqual(k.fail_count, 2);
    assert.match(k.last_event, /hàng về lại kho hãng.*NO RESPONSE/);
});
t("chữ mới ở ô tóm tắt — trước đó không khớp luật nào, đơn rơi khỏi cảnh báo", () => {
    assert.deepStrictEqual(st("COD NOT READY"), ["DeliveryFailure", "DeliveryFailure_Rescheduled"]);
    assert.deepStrictEqual(st("LOCATION CHANGED"), ["DeliveryFailure", "DeliveryFailure_InvalidAddress"]);
    // OUT OF DELIVERY AREA là ĐANG GIAO, không phải giao hỏng (02/12/2026 — phép thử riêng bên dưới).
    assert.deepStrictEqual(st("OUT OF DELIVERY AREA"), ["InTransit", null]);
    assert.deepStrictEqual(st("NOT WORKING NO"), ["DeliveryFailure", "DeliveryFailure_NoResponse"]);
    // "OUT OF DELIVERY AREA" có chữ DELIVERY nhưng không phải đang đi giao.
    assert.deepStrictEqual(st("Out for Delivery"), ["OutForDelivery", null]);
});
t("chữ mới trong History — đếm đủ số lần giao hỏng", () => {
    assert.deepStrictEqual(st("UNCONTACTABLE"), ["DeliveryFailure", "DeliveryFailure_NoResponse"]);
    assert.deepStrictEqual(st("PERSON NOT AVAILABLE"), ["DeliveryFailure", "DeliveryFailure_NoBody"]);
    assert.deepStrictEqual(st("Open Package Request"), ["DeliveryFailure", "DeliveryFailure_Rejected"]);
    assert.deepStrictEqual(st("Duplicate Order"), ["DeliveryFailure", "DeliveryFailure_Rejected"]);
    assert.deepStrictEqual(st("Cancel without reason"), ["DeliveryFailure", "DeliveryFailure_Rejected"]);
    assert.deepStrictEqual(st("BAD ADDRESS"), ["DeliveryFailure", "DeliveryFailure_InvalidAddress"]);
    assert.deepStrictEqual(st("RSD TO NOV 13"), ["DeliveryFailure", "DeliveryFailure_Rescheduled"]);
    assert.deepStrictEqual(st("rescheduled on nov 24"), ["DeliveryFailure", "DeliveryFailure_Rescheduled"]);
    assert.deepStrictEqual(st("FORWARDED TO AGENT"), ["InTransit", null]);
    assert.deepStrictEqual(st("In Transit"), ["InTransit", null]);
    assert.deepStrictEqual(st("Arrived at facility"), ["InTransit", null]);
    const p = W.parseWeshipPage(trackingPage("COD NOT READY", [
        eventRow("28 Nov 2026", "11:07 AM", "MAIN OFFICE", "COD NOT READY"),
        eventRow("26 Nov 2026", "10:42 AM", "MAIN OFFICE", "UNCONTACTABLE"),
        eventRow("25 Nov 2026", "10:30 AM", "MAIN OFFICE", "PERSON NOT AVAILABLE"),
        eventRow("24 Nov 2026", "09:40 AM", "MAIN OFFICE", "OUT FOR DELIVERY"),
    ]), "VS1090002", TZ);
    const k = W.weshipTrack(p, AE.status_rules);
    assert.strictEqual(k.fail_count, 3);
    assert.strictEqual(k.status_time, "2026-11-25T06:30:00.000Z");
    assert.match(k.last_event, /Khách chưa chuẩn bị tiền COD \(lần 3\)/);
});
t("'Delivered, Received By <tên>' là đã giao, không phải 'đã vào kho hãng' (chữ received)", () => {
    assert.deepStrictEqual(st("Delivered, Received By Somebody"), ["Delivered", null]);
    assert.deepStrictEqual(st("DELIVERY SCHEDULED"), ["InTransit", "InTransit_Scheduled"]);
});
t("UAE LDP (shop 101122738) dùng đúng bộ luật này — sổ riêng tracking_ael", () => {
    const AEL = T.trackMarket("AEL");
    assert.deepStrictEqual([AEL.provider, AEL.source, AEL.pos_market, AEL.store], ["weship", "pos", "AEL", "tracking_ael"]);
    for (const x of ["Return to Hub", "COD NOT READY", "LOCATION CHANGED", "OUT OF DELIVERY AREA", "NOT WORKING NO", "RETURN TO ORIGIN"]) {
        const a = W.mapWeshipStatus(x, AEL.status_rules);
        assert.deepStrictEqual([a.status, a.sub_status], st(x), x);
    }
});

console.log("── OUT OF DELIVERY AREA = đang giao (02/12/2026) ──");
// Lịch sử THẬT đã lưu trong kho máy chủ (tracking_ael · tracking_ae → statuses.*.events), mới trước.
const ev = (at, activity, location = "MAIN OFFICE") => ({ at, location, activity });
const DON_40 = [   // VS1081312 — sổ cũ ghi "Địa chỉ ngoài vùng giao (lần 3)", nút WhatsApp xin khách địa chỉ khác
    ev("2026-12-01T06:48:00.000Z", "OUT OF DELIVERY AREA"),
    ev("2026-11-30T07:04:00.000Z", "Rescheduled"),
    ev("2026-11-28T06:55:00.000Z", "OUT OF DELIVERY AREA"),
    ev("2026-11-27T09:21:00.000Z", "Check-in process done at hub", "123456789"),
    ev("2026-11-27T07:43:00.000Z", "Shipment at Collection Point", "Customer Location"),
];
t("đơn 40: đang giao vùng ngoài tuyến, chỉ 1 lần hỏng thật (Rescheduled) — không phải 'lần 3'", () => {
    const k = W.weshipTrack({ found: true, awb: "VS1081312", ref: null, status_text: "OUT OF DELIVERY AREA", to_city: null, events: DON_40, weight: null, pieces: null }, AE.status_rules);
    assert.deepStrictEqual([k.status, k.sub_status, k.fail_count], ["InTransit", null, 1]);
    assert.match(k.last_event, /^Vùng ngoài tuyến — hãng xếp chuyến giao sau .*“OUT OF DELIVERY AREA”$/);
});
t("4 đơn UAE cũ mang chữ này đều giao được 1–3 ngày sau — ví dụ VS1078667: không đếm là giao hỏng", () => {
    const k = W.weshipTrack({ found: true, awb: "VS1078667", ref: null, status_text: "Delivered", to_city: null, weight: null, pieces: null, events: [
        ev("2026-11-14T13:14:00.000Z", "Delivered", "Receiver Destination"),
        ev("2026-11-14T06:14:00.000Z", "OUT FOR DELIVERY"),
        ev("2026-11-13T06:58:00.000Z", "DELIVERY SCHEDULED"),
        ev("2026-11-12T06:48:00.000Z", "OUT OF DELIVERY AREA"),
        ev("2026-11-11T08:52:00.000Z", "Check-in process done at hub", "123456789"),
    ] }, AE.status_rules);
    assert.deepStrictEqual([k.status, k.fail_count], ["Delivered", 0]);
});
t("bản lưu theo luật cũ được tính lại bằng luật mới lúc nạp — không chờ lượt tra WeShip", () => {
    const saved = { source: "weship", status: "DeliveryFailure", sub_status: "DeliveryFailure_InvalidAddress", status_since: "2026-11-28T06:55:00.000Z",
        last_event_time: "2026-12-01T06:48:00.000Z", last_event: "Địa chỉ ngoài vùng giao (lần 3) · “OUT OF DELIVERY AREA”",
        raw_status: "OUT OF DELIVERY AREA", fail_count: 3, events: DON_40, ref: "AF101122738O40" };
    const r = W.remapWeshipSaved(saved, AE.status_rules);
    assert.deepStrictEqual([r.status, r.sub_status, r.fail_count], ["InTransit", null, 1]);
    assert.strictEqual(r.status_since, "2026-12-01T06:48:00.000Z");   // trạng thái đổi → mốc vào trạng thái mới
    assert.strictEqual(r.ref, "AF101122738O40");                        // ô khác giữ nguyên
    assert.match(r.last_event, /Vùng ngoài tuyến/);
    // Không có lịch sử / lịch sử đã cắt 15 dòng / không phải WeShip → giữ nguyên bản lưu.
    assert.strictEqual(W.remapWeshipSaved({ ...saved, events: undefined }, AE.status_rules).status, "DeliveryFailure");
    assert.strictEqual(W.remapWeshipSaved({ ...saved, events: Array(15).fill(DON_40[0]) }, AE.status_rules).status, "DeliveryFailure");
    assert.strictEqual(W.remapWeshipSaved({ ...saved, source: "pos" }, AE.status_rules).status, "DeliveryFailure");
    // Đơn đã kết thúc giữ nguyên bản lưu, kể cả số lần hỏng (đo 02/12/2026: tính lại làm 25 đơn đã giao / hoàn đổi
    // số lần hỏng vì lịch sử tháng 9 lưu bằng luật cũ — không ai cần xử lý các đơn đó nữa).
    const done = { ...saved, status: "Delivered", sub_status: null, fail_count: 0 };
    assert.strictEqual(W.remapWeshipSaved(done, AE.status_rules), done);
    // Trạng thái không đổi → giữ mốc cũ.
    const same = W.remapWeshipSaved({ ...saved, status: "InTransit", status_since: "2026-11-30T00:00:00.000Z" }, AE.status_rules);
    assert.strictEqual(same.status_since, "2026-11-30T00:00:00.000Z");
});

console.log("── Ô 'In Transit' + lần giao hỏng mới nhất = giao hụt (04/12/2026) ──");
// Trang THẬT VS1082115 (đơn UAE 642) ngày 04/12/2026: ô Current Status "In Transit On 04/12 1:05 PM".
const DON_642 = [
    ev("2026-12-04T07:16:00.000Z", "NO RESPONSE", "Dubai"),
    ev("2026-12-01T13:30:00.000Z", "NO RESPONSE"),
    ev("2026-12-01T05:18:00.000Z", "Shipment out for delivery", "At Office"),
    ev("2026-11-30T10:28:00.000Z", "Check-in process done at hub", "123456789"),
    ev("2026-11-30T08:26:00.000Z", "Shipment at Collection Point", "Customer Location"),
];
const page642 = (status_text, events = DON_642) => ({ found: true, awb: "VS1082115", ref: null, status_text, to_city: null, events, weight: null, pieces: null });
t("đơn 642: ô 'In Transit' nhưng lần mới nhất khách không nghe máy → giao hụt lần 2, không phải 'Đã vào kho hãng'", () => {
    const k = W.weshipTrack(page642("In Transit"), AE.status_rules);
    assert.deepStrictEqual([k.status, k.sub_status, k.fail_count], ["DeliveryFailure", "DeliveryFailure_NoResponse", 2]);
    assert.strictEqual(k.last_event, "Khách không nghe máy (lần 2) · “NO RESPONSE”");
    assert.strictEqual(k.status_time, "2026-12-01T13:30:00.000Z");   // giao hụt TỪ lần gọi đầu
    assert.strictEqual(k.raw_status, "In Transit");                  // chữ gốc của ô giữ nguyên
});
t("ô 'Submitted' (hãng đã nhận đơn) + lần mới nhất giao hỏng → cũng là giao hụt", () => {
    assert.strictEqual(W.weshipTrack(page642("Submitted"), AE.status_rules).status, "DeliveryFailure");
});
t("ô đang trên đường + lần mới nhất KHÔNG phải giao hỏng → giữ ô như cũ", () => {
    const k = W.weshipTrack(page642("In Transit", DON_642.slice(2)), AE.status_rules);
    assert.deepStrictEqual([k.status, k.fail_count], ["InTransit", 0]);
});
t("ngược lại không đổi: ô 'Return to Hub' + lần mới nhất 'Out for Delivery' vẫn là giao hụt (11 đơn đã lưu như vậy)", () => {
    const k = W.weshipTrack(page642("Return to Hub", [ev("2026-12-03T05:20:00.000Z", "Out for Delivery"), ...DON_642]), AE.status_rules);
    assert.strictEqual(k.status, "DeliveryFailure");
    // Ô nói rõ trạng thái (Delivered, OUT FOR DELIVERY…) thắng như cũ.
    assert.strictEqual(W.weshipTrack(page642("OUT FOR DELIVERY"), AE.status_rules).status, "OutForDelivery");
    assert.strictEqual(W.weshipTrack(page642("Delivered"), AE.status_rules).status, "Delivered");
});
t("bản đã lưu của 4 đơn được tính lại ngay lúc nạp — không chờ lượt tra WeShip", () => {
    const saved = { source: "weship", status: "InTransit", sub_status: null, status_since: "2026-12-04T09:05:00.000Z",
        last_event_time: "2026-12-04T07:16:00.000Z", last_event: "Đã vào kho hãng · “NO RESPONSE”",
        raw_status: "In Transit", fail_count: 2, events: DON_642 };
    const r = W.remapWeshipSaved(saved, AE.status_rules);
    assert.deepStrictEqual([r.status, r.sub_status, r.fail_count], ["DeliveryFailure", "DeliveryFailure_NoResponse", 2]);
    assert.strictEqual(r.status_since, "2026-12-01T13:30:00.000Z");
    assert.match(r.last_event, /^Khách không nghe máy \(lần 2\)/);
});

console.log("── Trạng thái một đơn ──");
t("đã giao: mốc giao lấy ở History, KHÔNG lấy ô 'Delivered On' (ghi sai giờ)", () => {
    const k = W.weshipTrack(W.parseWeshipPage(DELIVERED, "VS1068057", TZ), AE.status_rules);
    assert.strictEqual(k.status, "Delivered");
    assert.strictEqual(k.status_time, "2026-09-25T13:40:00.000Z");
    assert.strictEqual(k.fail_count, 0);
});
t("hẹn lại hai lần: giao hỏng TỪ lần đầu, đếm 2 lần, câu có 'lần 2'", () => {
    const p = W.parseWeshipPage(trackingPage("Rescheduled", [
        eventRow("28 Sep 2026", "10:54 AM", "MAIN OFFICE", "Rescheduled"),
        eventRow("26 Sep 2026", "11:02 AM", "MAIN OFFICE", "Rescheduled"),
        eventRow("25 Sep 2026", "09:41 AM", "MAIN OFFICE", "OUT FOR DELIVERY"),
    ]), "VS1068056", TZ);
    const k = W.weshipTrack(p, AE.status_rules);
    assert.strictEqual(k.status, "DeliveryFailure");
    assert.strictEqual(k.sub_status, "DeliveryFailure_Rescheduled");
    assert.strictEqual(k.status_time, "2026-09-26T07:02:00.000Z");
    assert.strictEqual(k.last_event_time, "2026-09-28T06:54:00.000Z");
    assert.strictEqual(k.fail_count, 2);
    assert.match(k.last_event, /Hẹn giao lại \(lần 2\)/);
});
t("ô tóm tắt REFUSED + hoạt động 'package cancelled' cùng là từ chối", () => {
    const p = W.parseWeshipPage(trackingPage("REFUSED", [
        eventRow("28 Sep 2026", "10:45 AM", "MAIN OFFICE", "package cancelled"),
        eventRow("26 Sep 2026", "10:55 AM", "MAIN OFFICE", "package cancelled"),
    ]), "VS1068045", TZ);
    const k = W.weshipTrack(p, AE.status_rules);
    assert.strictEqual(k.sub_status, "DeliveryFailure_Rejected");
    assert.strictEqual(k.raw_status, "REFUSED");
    assert.strictEqual(k.fail_count, 2);
});
t("chữ lạ: không trạng thái, giữ chữ gốc", () => {
    const p = W.parseWeshipPage(trackingPage("Held at customs", [eventRow("28 Sep 2026", "10:00 AM", "X", "Held at customs")]), "VS1", TZ);
    const k = W.weshipTrack(p, AE.status_rules);
    assert.strictEqual(k.status, null);
    assert.strictEqual(k.raw_status, "Held at customs");
});

console.log("── Mã AWB trong đơn POS ──");
t("đọc extend_code trong chuỗi dict Python của POS", () => {
    const p = "{'updated_at': '2026-09-25T07:48:11', 'cod': 0, 'extend_code': 'VS1068347', 'partner_name': 'UAE EXP'}";
    assert.strictEqual(W.awbFromPartner(p), "VS1068347");
    assert.strictEqual(W.awbFromPartner('{"extend_code": "vs1068347"}'), "VS1068347");
});
t("không có mã → null", () => {
    assert.strictEqual(W.awbFromPartner(null), null);
    assert.strictEqual(W.awbFromPartner("{'extend_code': None}"), null);
});

console.log("── Đơn POS → vận đơn ──");
const NOW = new Date("2026-10-05T08:00:00Z");
const order = (o = {}) => ({ order_id: "15", order_date: "2026-09-26", status_name: "pending", status_category: "DANG_GIAO",
    cod: 159, partner: "{'extend_code': 'VS1069070'}", customer: "Maria", phone: "0501234567",
    province: "Abu Dhabi", district: "Al Ain", note: "delivery - 3/10", time_send_partner: "2026-09-28T08:00:37", ...o });
t("có mã, chưa tra: 'đã tạo vận đơn' tính từ lúc POS gửi hãng (giờ UTC)", () => {
    const s = W.posWeshipShipment(order(), undefined);
    assert.strictEqual(s.tracking, "VS1069070");
    assert.strictEqual(s.track17_code, "VS1069070");
    assert.strictEqual(s.status, "InfoReceived");
    assert.strictEqual(s.status_since, "2026-09-28T08:00:37.000Z");
    assert.strictEqual(s.registered, false);
    assert.strictEqual(s.city, "Al Ain, Abu Dhabi");
    assert.strictEqual(s.cod_local, 159);
});
t("đã tra: trạng thái WeShip thắng trạng thái POS", () => {
    const s = W.posWeshipShipment(order({ status_name: "shipped" }), {
        status: "DeliveryFailure", sub_status: "DeliveryFailure_Rejected", status_since: "2026-09-26T06:55:00.000Z",
        last_event_time: "2026-09-28T06:45:00.000Z", last_event: "Khách từ chối nhận (lần 2)", source: "weship",
        raw_status: "REFUSED", fail_count: 2,
    });
    assert.strictEqual(s.status, "DeliveryFailure");
    assert.strictEqual(s.source, "weship");
    assert.strictEqual(s.registered, true);
    assert.strictEqual(s.fail_count, 2);
});
t("chưa có mã AWB quá 4 ngày → cảnh báo 'Chưa gửi hàng' (hỏi D&T)", () => {
    const s = W.posWeshipShipment(order({ partner: null, time_send_partner: "" }), undefined);
    assert.strictEqual(s.tracking, "DON-15");
    assert.strictEqual(s.track17_code, null);
    const a = T.buildAlerts([s], NOW, { staleDays: AE.stale_days });
    assert.strictEqual(a.length, 1);
    assert.strictEqual(a[0].code, "dung_im");
    assert.match(a[0].title, /Chưa gửi hàng 9 ngày/);
});
t("giao hỏng → cảnh báo giao_hong kèm lý do", () => {
    const s = W.posWeshipShipment(order(), {
        status: "DeliveryFailure", sub_status: "DeliveryFailure_NoResponse", status_since: "2026-10-04T06:00:00.000Z",
        last_event_time: "2026-10-04T06:00:00.000Z", last_event: "Khách không nghe máy · “NO RESPONSE”", source: "weship",
    });
    const a = T.buildAlerts([s], NOW, { staleDays: AE.stale_days });
    assert.strictEqual(a[0].code, "giao_hong");
    assert.match(a[0].detail, /không nghe máy/);
});

// ═════════════════════════════════════════════════════════════════════════
// Ả RẬP SAUDI — cổng WeShip thứ hai (weship.dispatchex.com), Sỹ Anh gửi link 14/12/2026:
// "chỗ bên saudi … tao muốn lấy theo bên vận chuyển giống như UAE đang làm luôn".
// Bốn chuỗi sự kiện dưới là dữ liệu THẬT ngày 14/12/2026 (giây + chữ trạng thái, đúng thứ tự hãng trả, giữ cả dấu
// cách thừa của hãng); tên nhân viên hãng đã thay bằng chữ giả.
// ═════════════════════════════════════════════════════════════════════════
console.log("── Saudi: cổng DispatchEx ──");
const SA = T.trackMarket("SA");
const H4 = 4 * 3600;
const iso = (sec) => new Date(sec * 1000).toISOString();
const dx = (rows) => ({
    result: true,
    ShipmentTrackingInfo: rows.map(([sec, name], i) => ({
        ShipmentTracking_ID: 9000 + i, Shipment_ID: 788000, CreatedBy: 1, CreatedOn: `/Date(${sec * 1000})/`, TrackingStatusID: 0,
        Active: true, CreatedBy_Name: "TEN-NHAN-VIEN-HANG", TrackingStatus_Name: name, TrackingStatus_Comments: "-",
    })),
});
const SA_18 = [[1796704170, "Order Placed "], [1796704170, "To be Picked Up"], [1796704342, "Intransit to destination warehouse"], [1796725818, " In OPS"],
    [1796789307, "Out for delivery 1"], [1797129284, "Refused at Location"], [1797129294, " In OPS"]];
const SA_2 = [[1796443964, "Order Placed "], [1796443964, "To be Picked Up"], [1796444323, "Out for delivery 1"], [1796458723, "Assigned to Courier"],
    [1796520802, "Shipment Transferred"], [1796885521, "No Response"], [1797062300, "Out For Delivery"], [1797062578, "No Response"], [1797131632, "No Response"]];
const SA_102 = [[1796875870, "Order Placed "], [1796875870, "To be Picked Up"], [1796876022, "Intransit to destination warehouse"], [1796897979, " In OPS"],
    [1797062427, "Out of Service Area"], [1797064269, "Out for delivery 1"], [1797078670, "Assigned to Courier"], [1797078670, "Out of Service Area"],
    [1797127388, "Shipment Transferred"], [1797128730, "In Transit"]];
const SA_92 = [[1796875890, "Order Placed "], [1796875890, "To be Picked Up"], [1796876248, "Out for delivery 1"], [1796890648, "Assigned to Courier"],
    [1797046788, "Shipment Transferred"], [1797061708, "Out For Delivery"], [1797061929, "No Response"], [1797062050, "No Response"],
    [1797130540, "Out For Delivery"], [1797130603, "Delivered"], [1797130603, "Delivered"]];
// Ba chuỗi lấy ở lượt tra đầu cả shop (158 mã): đơn 52 có dòng "In OPS" hãng ghi bằng GIỜ THẬT (số giây lớn hơn dòng
// "Out for delivery 2" đứng SAU nó), đơn 35 là đơn hoàn đầu tiên, đơn 153 mang chữ "Wrong Item".
const SA_52 = [[1796790213, "Order Placed "], [1796790213, "To be Picked Up"], [1796790342, "Intransit to destination warehouse"], [1796811060, " In OPS"],
    [1797045090, "Out for delivery 1"], [1797145773, " In OPS"], [1797132003, "Out for delivery 2"], [1797177943, "Future Delivery"]];
const SA_35 = [[1796704163, "Order Placed "], [1796704163, "To be Picked Up"], [1796704342, "Intransit to destination warehouse"], [1796725818, " In OPS"],
    [1796786004, "Out for delivery 1"], [1796825925, "No Response"], [1796825959, "Refused at Location"], [1796887208, " In OPS"], [1797042330, "No Response"],
    [1797133434, "No Response"], [1797143775, " In OPS"], [1797143869, "Sent To Return Dept"], [1797143958, "Received in Return Dept"], [1797144297, "Return to Origin"]];
const SA_153 = [[1797042601, "Order Placed "], [1797042601, "To be Picked Up"], [1797042846, "Intransit to destination warehouse"], [1797071018, " In OPS"],
    [1797131981, "Out for delivery 1"], [1797177439, "Wrong Item"]];
/** Lúc tra giả định: 14/12/2026 06:00 UTC — sau mọi sự kiện trong các mẫu. */
const SA_NOW = Date.parse("2026-12-14T06:00:00Z");
const saOpt = (o = {}) => ({ shiftMinutes: SA.weship.time_shift_minutes, realTime: SA.weship.real_time_match, now: SA_NOW, ...o });
const saPage = (rows, o) => W.parseDispatchex(dx(rows), "KSA14600000000", saOpt(o));
const saTrack = (rows) => W.weshipTrack(saPage(rows), SA.status_rules);

t("Saudi khai tra WeShip như UAE, cổng dispatchex, giờ Saudi +03:00, bù 240 phút; UAE giữ cổng cũ, không bù giờ", () => {
    assert.deepStrictEqual([SA.code, SA.provider, SA.source, SA.pos_market, SA.store, SA.stale_days], ["SA", "weship", "pos", "SA", "tracking_sa", 4]);
    assert.deepStrictEqual(SA.weship, {
        portal: "dispatchex", url: "https://weship.dispatchex.com/Home/GetShipmentTrackingInfo",
        tz_offset: "+03:00", concurrency: 3, timeout_ms: 20000, time_shift_minutes: 240, real_time_match: /assigned\s*to\s*courier/i,
    });
    assert.deepStrictEqual([AE.weship.portal, AE.weship.url, AE.weship.tz_offset, AE.weship.time_shift_minutes, AE.weship.real_time_match],
        ["weshipme", "https://portal.weshipme.com/tracking", "+04:00", 0, null]);
    const AEL = T.trackMarket("AEL");
    assert.deepStrictEqual([AEL.weship.portal, AEL.weship.time_shift_minutes], ["weshipme", 0]);
});
t("đọc JSON: sự kiện mới nhất trước, chữ đã cắt dấu cách thừa, KHÔNG giữ tên nhân viên hãng", () => {
    const p = saPage(SA_102);
    assert.strictEqual(p.found, true);
    assert.deepStrictEqual([p.awb, p.ref, p.status_text, p.to_city, p.weight, p.pieces], ["KSA14600000000", null, null, null, null, null]);
    assert.deepStrictEqual(p.events.map((e) => e.activity), ["In Transit", "Shipment Transferred", "Out of Service Area", "Assigned to Courier",
        "Out for delivery 1", "Out of Service Area", "In OPS", "Intransit to destination warehouse", "To be Picked Up", "Order Placed"]);
    assert.ok(!JSON.stringify(p).includes("TEN-NHAN-VIEN-HANG"));
});
t("giờ cổng trả sớm 4 tiếng → cộng bù; 'Assigned to Courier' và dòng tự sinh cùng giây sau nó hãng ghi giờ thật → không cộng", () => {
    const at = Object.fromEntries(saPage(SA_102).events.map((e, i) => [`${e.activity}#${i}`, e.at]));
    assert.strictEqual(at["Order Placed#9"], "2026-12-10T08:11:10.000Z");                 // cổng ghi 04:11 UTC — POS nhận mã lúc ~08:19 UTC
    assert.strictEqual(at["Out for delivery 1#4"], "2026-12-12T12:31:09.000Z");          // cộng 4 tiếng
    assert.strictEqual(at["Assigned to Courier#3"], "2026-12-12T12:31:10.000Z");         // KHÔNG cộng: cùng lúc với dòng trên
    assert.strictEqual(at["Out of Service Area#2"], "2026-12-12T12:31:10.000Z");         // cùng giây với "Assigned to Courier" → cùng loạt
    assert.strictEqual(at["Shipment Transferred#1"], "2026-12-13T06:03:08.000Z");        // trở lại cộng 4 tiếng
});
t("đơn 52: dòng 'In OPS' hãng ghi GIỜ THẬT (cộng bù thì vượt dòng 'Out for delivery 2' kế nó) → không cộng; 'In OPS' kiểu ghi sớm vẫn cộng", () => {
    const asc = [...saPage(SA_52).events].reverse();
    assert.deepStrictEqual(asc.slice(3).map((e) => [e.activity, e.at]), [
        ["In OPS", "2026-12-09T14:11:00.000Z"],                     // kiểu ghi sớm: 10:11 + 4 tiếng
        ["Out for delivery 1", "2026-12-12T07:11:30.000Z"],
        ["In OPS", "2026-12-13T07:09:33.000Z"],                     // giờ thật: cộng 4 tiếng thành 11:09 > 07:20 của dòng sau
        ["Out for delivery 2", "2026-12-13T07:20:03.000Z"],
        ["Future Delivery", "2026-12-13T20:05:43.000Z"],
    ]);
});
t("giờ sau khi bù không đi lùi trong cả 7 chuỗi thật, và không sự kiện nào nằm sau lúc tra", () => {
    for (const rows of [SA_18, SA_2, SA_102, SA_92, SA_52, SA_35, SA_153]) {
        const asc = [...saPage(rows).events].reverse().map((e) => Date.parse(e.at));
        assert.ok(asc.every((x, i) => i === 0 || x >= asc[i - 1] - 120_000), "giờ đi lùi");
        assert.ok(asc.every((x) => x <= SA_NOW), "giờ tương lai");
    }
    // Sự kiện mới nhất kiểu giờ thật, tra chỉ 1 tiếng sau đó: cộng 4 tiếng sẽ thành giờ tương lai → giữ giờ hãng ghi.
    const justNow = saPage(SA_52.slice(0, 6), { now: Date.parse("2026-12-13T08:00:00Z") });
    assert.deepStrictEqual([justNow.events[0].activity, justNow.events[0].at], ["In OPS", "2026-12-13T07:09:33.000Z"]);
});
t("không khai bù giờ (time_shift_minutes 0) → giữ nguyên giờ cổng trả", () => {
    const p = W.parseDispatchex(dx(SA_102), "KSA1", { shiftMinutes: 0, realTime: SA.weship.real_time_match, now: SA_NOW });
    assert.strictEqual(p.events[p.events.length - 1].at, "2026-12-10T04:11:10.000Z");
    assert.strictEqual(p.events.find((e) => e.activity === "Assigned to Courier").at, iso(1797078670));
    assert.deepStrictEqual(W.parseDispatchex(dx(SA_102), "KSA1").events.map((e) => e.at), p.events.map((e) => e.at));   // không truyền gì = không bù
});
t("hãng trả lộn thứ tự vẫn xếp theo số thứ tự sự kiện của hãng", () => {
    const shuffled = dx(SA_18); shuffled.ShipmentTrackingInfo.reverse();
    assert.deepStrictEqual(W.parseDispatchex(shuffled, "KSA14600000000", saOpt()), saPage(SA_18));
});
t("hai dòng liền nhau cùng chữ cách dưới 10 phút = bấm hai lần → gộp; hai lần giao hỏng cách 19 tiếng thì giữ", () => {
    const p92 = saPage(SA_92);
    assert.strictEqual(p92.events.filter((e) => e.activity === "Delivered").length, 1);
    assert.strictEqual(p92.events.filter((e) => e.activity === "No Response").length, 1);       // 121 giây
    assert.strictEqual(saPage(SA_2).events.filter((e) => e.activity === "No Response").length, 3);
});
t("mã không có → found=false; trả dạng lạ → NÉM lỗi (không báo 'không thấy đơn' khi cổng đổi cấu trúc)", () => {
    assert.strictEqual(W.parseDispatchex({ result: false, ShipmentTrackingInfo: "Shipment tracking is not found" }, "KSA0", saOpt()).found, false);
    assert.strictEqual(W.parseDispatchex({ result: true, ShipmentTrackingInfo: null }, "KSA0", saOpt()).found, false);
    assert.strictEqual(W.parseDispatchex({ result: true, ShipmentTrackingInfo: [] }, "KSA0", saOpt()).found, false);
    assert.throws(() => W.parseDispatchex({ result: false, ShipmentTrackingInfo: "Too many requests" }, "KSA0", saOpt()), /báo lỗi: Too many requests/);
    assert.throws(() => W.parseDispatchex("<html>Access denied</html>", "KSA0", saOpt()), /không đúng dạng/);
    assert.throws(() => W.parseDispatchex({ ok: true }, "KSA0", saOpt()), /không đúng dạng/);
    assert.throws(() => W.parseDispatchex({ result: true, ShipmentTrackingInfo: "x" }, "KSA0", saOpt()), /không phải danh sách/);
    assert.throws(() => W.parseDispatchex({ result: true, ShipmentTrackingInfo: [{ Status: "Delivered" }] }, "KSA0", saOpt()), /không đọc được chữ trạng thái/);
});

console.log("── Saudi: chữ trạng thái của hãng → trạng thái chuẩn ──");
t("đủ 23 chữ đã gặp thật trên cả shop ngày 14/12/2026 đều có luật", () => {
    const expected = {
        "Order Placed": ["InfoReceived", null], "To be Picked Up": ["InfoReceived", null],
        "Intransit to destination warehouse": ["InTransit", null], "In OPS": ["InTransit", null], "In Transit": ["InTransit", null],
        "Out for delivery 1": ["InTransit", null], "Assigned to Courier": ["InTransit", null], "Shipment Transferred": ["InTransit", null],
        "Out of Service Area": ["InTransit", null], "Schedule for tomorrow": ["InTransit", "InTransit_Scheduled"],
        "Out For Delivery": ["OutForDelivery", null], "Delivered": ["Delivered", null],
        "No Response": ["DeliveryFailure", "DeliveryFailure_NoResponse"], "Wrong Contact Number": ["DeliveryFailure", "DeliveryFailure_NoResponse"],
        "Refused at Location": ["DeliveryFailure", "DeliveryFailure_Rejected"], "Cancelled": ["DeliveryFailure", "DeliveryFailure_Rejected"],
        // 7 chữ gặp thêm ở lượt tra đầu cả shop (158 mã).
        "Out for delivery 2": ["InTransit", null], "Mobile Not Answered": ["DeliveryFailure", "DeliveryFailure_NoResponse"],
        "Future Delivery": ["DeliveryFailure", "DeliveryFailure_Rescheduled"], "Wrong Item": ["DeliveryFailure", "DeliveryFailure_Rejected"],
        "Sent To Return Dept": ["Exception", "Exception_Returning"], "Received in Return Dept": ["Exception", "Exception_Returning"],
        "Return to Origin": ["Returned", null],
    };
    assert.strictEqual(Object.keys(expected).length, 23);
    for (const [text, [status, sub]] of Object.entries(expected)) {
        const r = W.mapWeshipStatus(text, SA.status_rules);
        assert.ok(r, `chưa có luật cho “${text}”`);
        assert.deepStrictEqual([r.status, r.sub_status], [status, sub], text);
    }
    assert.strictEqual(W.mapWeshipStatus("Wrong Contact Number", SA.status_rules).vi, "Số điện thoại không gọi được");
    assert.strictEqual(W.mapWeshipStatus("Customs Hold", SA.status_rules), null);                // chữ lạ → để màn hình liệt kê, không đoán
});
t("'Out for delivery 1' KHÔNG phải đang đi giao (tài xế đi giao thật sau đó ~50 tiếng) — chỉ 'Out For Delivery' mới là đang đi giao", () => {
    assert.strictEqual(W.mapWeshipStatus("Out for delivery 1", SA.status_rules).status, "InTransit");
    assert.strictEqual(W.mapWeshipStatus("Out For Delivery", SA.status_rules).status, "OutForDelivery");
    const justAssigned = saTrack(SA_2.slice(0, 4));
    assert.deepStrictEqual([justAssigned.status, justAssigned.last_event], ["InTransit", "Đã gán tài xế — chờ đi giao · “Assigned to Courier”"]);
});
t("'Delivered' khớp nguyên chữ — 'Not Delivered' / 'Undelivered' là giao hỏng, không phải đã giao", () => {
    assert.strictEqual(W.mapWeshipStatus("Not Delivered", SA.status_rules).status, "DeliveryFailure");
    assert.strictEqual(W.mapWeshipStatus("Undelivered", SA.status_rules).status, "DeliveryFailure");
    assert.strictEqual(W.mapWeshipStatus("Rescheduled", SA.status_rules).sub_status, "DeliveryFailure_Rescheduled");   // không rơi vào luật "schedul"
    assert.strictEqual(W.mapWeshipStatus("Return to Shipper", SA.status_rules).status, "Returned");
});

console.log("── Saudi: trạng thái một đơn ──");
t("đơn 92: giao hụt một lần rồi giao được → Đã giao, mốc là lúc giao, đếm ĐÚNG 1 lần hỏng (không đếm dòng bấm trùng)", () => {
    const k = saTrack(SA_92);
    assert.deepStrictEqual([k.status, k.sub_status, k.fail_count, k.raw_status], ["Delivered", null, 1, "Delivered"]);
    assert.deepStrictEqual([k.status_time, k.last_event_time, k.last_event], ["2026-12-13T06:56:43.000Z", "2026-12-13T06:56:43.000Z", "Đã giao · “Delivered”"]);
});
t("đơn 2: khách không nghe máy 3 lần (10/12, 12/12, 13/12) → giao hỏng lần 3", () => {
    const k = saTrack(SA_2);
    assert.deepStrictEqual([k.status, k.sub_status, k.fail_count], ["DeliveryFailure", "DeliveryFailure_NoResponse", 3]);
    assert.strictEqual(k.last_event, "Khách không nghe máy (lần 3) · “No Response”");
    assert.deepStrictEqual([k.status_time, k.last_event_time], ["2026-12-12T12:02:58.000Z", "2026-12-13T07:13:52.000Z"]);
});
t("đơn 18: khách từ chối rồi hàng về kho ('In OPS') → VẪN là giao hỏng với lý do từ chối, mốc là lúc từ chối", () => {
    const k = saTrack(SA_18);
    assert.deepStrictEqual([k.status, k.sub_status, k.fail_count, k.raw_status], ["DeliveryFailure", "DeliveryFailure_Rejected", 1, "In OPS"]);
    assert.strictEqual(k.last_event, "Khách từ chối nhận — Hàng đang ở kho hãng · “In OPS”");
    assert.deepStrictEqual([k.status_time, k.last_event_time], ["2026-12-13T06:34:44.000Z", "2026-12-13T06:34:54.000Z"]);
    // Tính lại từ sự kiện đã lưu (sửa luật có tác dụng ngay) ra đúng như lúc tra.
    const saved = { status: "InTransit", source: "weship", status_since: k.status_time, events: saPage(SA_18).events };
    const again = W.remapWeshipSaved(saved, SA.status_rules);
    assert.deepStrictEqual([again.status, again.sub_status, again.last_event, again.fail_count], [k.status, k.sub_status, k.last_event, 1]);
});
t("'In OPS' trên đường đi giao lần đầu (trước đó không phải giao hỏng) → chỉ là đang trung chuyển", () => {
    const k = saTrack(SA_18.slice(0, 4));
    assert.deepStrictEqual([k.status, k.sub_status, k.fail_count, k.last_event], ["InTransit", null, 0, "Hàng đang ở kho hãng · “In OPS”"]);
    // Đi giao lại sau khi về kho → theo sự kiện mới nhất, vẫn nhớ 1 lần hỏng.
    const retry = saTrack([...SA_18, [1797200000, "Out For Delivery"]]);
    assert.deepStrictEqual([retry.status, retry.fail_count], ["OutForDelivery", 1]);
});
t("đơn 102: 'Out of Service Area' rồi hãng chuyển đơn vị khác giao → đang trung chuyển, KHÔNG phải giao hỏng", () => {
    const k = saTrack(SA_102);
    assert.deepStrictEqual([k.status, k.sub_status, k.fail_count, k.last_event], ["InTransit", null, 0, "Đang trung chuyển · “In Transit”"]);
    const area = saTrack(SA_102.slice(0, 8));
    assert.deepStrictEqual([area.status, area.fail_count], ["InTransit", 0]);
    assert.match(area.last_event, /^Vùng ngoài tuyến — hãng chuyển đơn vị khác giao/);
});
t("đơn 52: khách hẹn nhận ngày khác ('Future Delivery') → giao hỏng / hẹn giao lại, để sale gọi chốt ngày", () => {
    const k = saTrack(SA_52);
    assert.deepStrictEqual([k.status, k.sub_status, k.fail_count, k.raw_status], ["DeliveryFailure", "DeliveryFailure_Rescheduled", 1, "Future Delivery"]);
    assert.deepStrictEqual([k.last_event, k.status_time], ["Khách hẹn giao ngày khác · “Future Delivery”", "2026-12-13T20:05:43.000Z"]);
});
t("đơn 153: khách báo sai hàng ('Wrong Item') → giao hỏng / từ chối", () => {
    const k = saTrack(SA_153);
    assert.deepStrictEqual([k.status, k.sub_status, k.fail_count, k.last_event], ["DeliveryFailure", "DeliveryFailure_Rejected", 1, "Khách báo sai hàng — không nhận · “Wrong Item”"]);
});
t("đơn 35 (đơn Saudi đầu tiên hoàn): 4 lần giao hỏng rồi về phòng hoàn → 'Return to Origin' = đã hoàn về; dừng ở phòng hoàn = đang hoàn", () => {
    const k = saTrack(SA_35);
    assert.deepStrictEqual([k.status, k.sub_status, k.fail_count, k.last_event], ["Returned", null, 4, "Đã hoàn về · “Return to Origin”"]);
    const returning = saTrack(SA_35.slice(0, 13));
    assert.deepStrictEqual([returning.status, returning.sub_status, returning.last_event], ["Exception", "Exception_Returning", "Đang hoàn · “Received in Return Dept”"]);
});
t("đơn Saudi lên Sổ đơn: mã KSA trong đơn POS + trạng thái đã tra → giao hỏng có cảnh báo gọi khách", () => {
    const row = {
        order_id: 18, order_date: "2026-12-08", status_name: "delivered", status_category: "DA_GIAO", cod: 149,
        customer: "Khách Thử", phone: "0551234567", province: "Riyadh", district: "", time_send_partner: "2026-12-08T08:20:00",
        partner: "{'extend_code': 'KSA14600000000', 'extend_update': [], 'partner_status': None}",
    };
    assert.strictEqual(W.awbFromPartner(row.partner), "KSA14600000000");
    const k = saTrack(SA_18);
    const saved = { status: k.status, sub_status: k.sub_status, status_since: k.status_time, last_event_time: k.last_event_time, last_event: k.last_event,
        source: "weship", raw_status: k.raw_status, fail_count: k.fail_count, events: saPage(SA_18).events };
    const s = W.posWeshipShipment(row, W.remapWeshipSaved(saved, SA.status_rules), "Sỹ Anh");
    // POS ghi "delivered" nhưng hãng ghi từ chối → Sổ đơn theo HÃNG.
    assert.deepStrictEqual([s.tracking, s.status, s.sub_status, s.source, s.fail_count, s.cod_local], ["KSA14600000000", "DeliveryFailure", "DeliveryFailure_Rejected", "weship", 1, 149]);
    const a = T.buildAlerts([s], new Date("2026-12-14T03:00:00Z"), { staleDays: SA.stale_days });
    assert.strictEqual(a[0].code, "giao_hong");
});

(async () => {
    console.log("── Tra nhiều mã cùng lúc ──");
    let inFlight = 0, max = 0;
    const results = await W.mapPool([1, 2, 3, 4, 5, 6, 7], 3, async (x) => {
        inFlight++; max = Math.max(max, inFlight);
        await new Promise((r) => setTimeout(r, 5 * (8 - x)));
        inFlight--;
        return x * 10;
    });
    assert.deepStrictEqual(results, [10, 20, 30, 40, 50, 60, 70]);
    assert.ok(max <= 3, `chạy ${max} việc cùng lúc`);
    pass++; console.log("  ✓ giữ thứ tự kết quả, không quá 3 việc cùng lúc");

    const calls = [];
    const f = async (url, init) => { calls.push([url, init.body]); return { ok: true, text: async () => DELIVERED }; };
    const p = await W.fetchWeship("VS1068057", { url: "https://portal.weshipme.com/tracking", tz_offset: TZ, timeout_ms: 5000 }, f);
    assert.strictEqual(p.status_text, "Delivered");
    assert.deepStrictEqual(calls, [["https://portal.weshipme.com/tracking", "trackno=VS1068057"]]);
    pass++; console.log("  ✓ gửi form trackno=<AWB> tới trang tra đơn");

    await assert.rejects(W.fetchWeship("VS1", { url: "u", tz_offset: TZ, timeout_ms: 5000 },
        async () => ({ ok: false, status: 503, text: async () => "" })), /HTTP 503/);
    pass++; console.log("  ✓ trang lỗi HTTP → ném lỗi (lượt tra báo hỏng, không im lặng)");

    // Saudi: cổng DispatchEx nhận JSON {trackingNo, barcode: null}, trả JSON.
    const saCalls = [];
    const saFetch = async (url, init) => { saCalls.push([url, init.method, init.headers["Content-Type"], init.body]); return { ok: true, text: async () => JSON.stringify(dx(SA_92)) }; };
    const saResult = await W.fetchWeship("KSA14600000000", SA.weship, saFetch, new Date(SA_NOW));
    assert.deepStrictEqual(saCalls, [["https://weship.dispatchex.com/Home/GetShipmentTrackingInfo", "POST", "application/json; charset=utf-8", '{"trackingNo":"KSA14600000000","barcode":null}']]);
    assert.deepStrictEqual([saResult.found, saResult.events[0].activity, saResult.events[0].at], [true, "Delivered", "2026-12-13T06:56:43.000Z"]);
    pass++; console.log("  ✓ Saudi: gửi JSON {trackingNo, barcode:null} tới cổng DispatchEx, đọc lại đúng sự kiện + giờ đã bù");

    await assert.rejects(W.fetchWeship("KSA1", SA.weship, async () => ({ ok: true, text: async () => "<html>Just a moment…</html>" })), /không trả JSON/);
    await assert.rejects(W.fetchWeship("KSA1", SA.weship, async () => ({ ok: false, status: 500, text: async () => "" })), /DispatchEx\) HTTP 500/);
    const saMissing = await W.fetchWeship("KSA0", SA.weship, async () => ({ ok: true, text: async () => '{"result":false,"ShipmentTrackingInfo":"Shipment tracking is not found"}' }));
    assert.strictEqual(saMissing.found, false);
    pass++; console.log("  ✓ Saudi: cổng trả không phải JSON / lỗi HTTP → ném lỗi; mã không có → found=false");

    console.log(`\n${pass} phép thử — tất cả đạt.`);
})().catch((e) => { console.error(e); process.exit(1); });
