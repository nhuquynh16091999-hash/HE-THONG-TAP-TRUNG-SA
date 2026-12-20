/**
 * Link WhatsApp của khách + sổ đơn Singapore/UAE (Sỹ Anh yêu cầu 29/09/2026).
 *
 * Chỗ sai là hại thật:
 *   • dựng link cho số không chắc → sale nhắn nhầm người lạ;
 *   • quên mã nước → wa.me mở ra "số không có WhatsApp", sale tưởng khách không dùng;
 *   • sổ Sing/UAE tô đơn giao hỏng thành "đang chờ" → không ai gọi khách.
 * Dạng số dưới đây theo đúng dạng đo trên số thật 29/09/2026 (số giả, cùng độ dài, cùng đầu số).
 */
const assert = require("assert");
const W = require("../.test-build/whatsapp.js");
const L = require("../.test-build/market-ledger.js");
const R = require("../.test-build/rules.js");

let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log("  ✓", name); };

const AE = R.PHONE_RULES.AE;
// Đài, Singapore không bật WhatsApp (Sỹ Anh chốt 29/09/2026) nhưng luật chuẩn hoá số vẫn phải
// đúng nếu sau này bật lại — test bằng đúng luật đang khai trong talpha_rules.json.
const TW = { cc: "886", national_len: 9, trunk: "0" }, SG = { cc: "65", national_len: 8 };

console.log("── Luật WhatsApp khai ở talpha_rules.json ──");
t("CHỈ UAE (và UAE LDP — cùng nước, 27/11/2026) + Saudi (01/12/2026) + Nhật (19/12/2026) bật WhatsApp; Đài, Singapore không có luật → không có nút", () => {
    assert.deepStrictEqual(Object.keys(R.PHONE_RULES), ["AE", "JP", "AEL", "SA"]);
    // Saudi: số trên đơn shop thật (đo 01/12/2026) dạng 05xxxxxxxx — bỏ 0, thêm 966; 9 số / có sẵn mã nước cũng ra cùng link.
    assert.deepStrictEqual(R.PHONE_RULES.SA, { cc: "966", national_len: 9, trunk: "0" });
    for (const so of ["0551234567", "551234567", "+966551234567", "966 55 123 4567"]) {
        assert.strictEqual(W.waLink(so, R.PHONE_RULES.SA), "https://wa.me/966551234567", so);
    }
    assert.deepStrictEqual(R.PHONE_RULES.AEL, R.PHONE_RULES.AE);
    // Số thật trên đơn shop LDP (đo 27/11/2026): +9715…, 05…, 5… 9 số, 9715… → cùng một link.
    for (const so of ["+971561234567", "0561234567", "561234567", "971561234567"]) {
        assert.strictEqual(W.waLink(so, R.PHONE_RULES.AEL), "https://wa.me/971561234567", so);
    }
    assert.deepStrictEqual(AE, { cc: "971", national_len: 9, trunk: "0" });
    assert.strictEqual(W.waLink("970150630", R.PHONE_RULES.TW), null);
    assert.strictEqual(W.waLink("83123456", R.PHONE_RULES.SG), null);
});

console.log("── Đài Loan ──");
t("9 số thiếu mã nước (dạng phổ biến nhất) → +886", () => {
    assert.strictEqual(W.waNumber("970150630", TW), "886970150630");
    assert.strictEqual(W.waLink("970150630", TW), "https://wa.me/886970150630");
});
t("có số 0 đầu, có dấu cách/gạch → bỏ 0, thêm 886", () => {
    assert.strictEqual(W.waNumber("0912-345 678", TW), "886912345678");
});
t("đã có mã nước, kể cả ghi thừa số 0", () => {
    assert.strictEqual(W.waNumber("+886 912345678", TW), "886912345678");
    assert.strictEqual(W.waNumber("+886 0912345678", TW), "886912345678");
    assert.strictEqual(W.waNumber("00886912345678", TW), "886912345678");
});
t("hai số trong một ô → lấy số đầu", () => {
    assert.strictEqual(W.waNumber("0912345678 / 0987654321", TW), "886912345678");
    assert.strictEqual(W.waNumber("09123456780987654321", TW), "886912345678");   // dính liền, gặp thật
});
t("số nước khác ghi rõ + (Philippines) → giữ nguyên", () => {
    assert.strictEqual(W.waNumber("+63 917 123 4567", TW), "639171234567");
});
t("số cụt, số lạ, chữ → KHÔNG dựng link", () => {
    for (const x of ["140000", "90123456", "6912345678", "", null, "LINE: abc"]) {
        assert.strictEqual(W.waLink(x, TW), null, String(x));
    }
});

console.log("── Singapore ──");
t("8 số → +65; đã có 65 đầu (10 số) → giữ", () => {
    assert.strictEqual(W.waNumber("83123456", SG), "6583123456");
    assert.strictEqual(W.waNumber("6583123456", SG), "6583123456");
    assert.strictEqual(W.waNumber("+65 8312 3456", SG), "6583123456");
});
t("7 số hay 9 số → không dựng", () => {
    assert.strictEqual(W.waNumber("8312345", SG), null);
    assert.strictEqual(W.waNumber("831234567", SG), null);
});

console.log("── UAE ──");
t("9 số 5xxxxxxxx → +971; 05… bỏ 0; 971… giữ", () => {
    assert.strictEqual(W.waNumber("563086727", AE), "971563086727");
    assert.strictEqual(W.waNumber("0563086727", AE), "971563086727");
    assert.strictEqual(W.waNumber("971563086727", AE), "971563086727");
});
t("không có luật nước → không dựng", () => {
    assert.strictEqual(W.waLink("563086727", null), null);
});

console.log("── Nhật (19/12/2026) ──");
const JP = R.PHONE_RULES.JP;
t("di động 070/080/090 → +81; số bàn 10 chữ số, đầu lạ → KHÔNG dựng link", () => {
    for (const so of ["08012345678", "8012345678", "+818012345678", "81 80-1234-5678", "+81 080 1234 5678"]) {
        assert.strictEqual(W.waNumber(so, JP), "818012345678", so);
    }
    assert.strictEqual(W.waNumber("07012345678", JP), "817012345678");
    assert.strictEqual(W.waNumber("09012345678", JP), "819012345678");
    for (const so of ["0481234567", "0312345678", "05012345678", "09612345678", "907012345678", ""]) {
        assert.strictEqual(W.waNumber(so, JP), null, so);
    }
});
t("khách vắng nhà → câu Sỹ Anh đưa 20/12/2026: nhắc phiếu trong hộp thư, quét QR, kèm mã vận đơn", () => {
    const l = W.shipmentWaLink("08012345678", JP, { customer: "デラクルス マリア", status: "DeliveryFailure", sub_status: "DeliveryFailure_NoBody",
        raw_status: "Đang giao hàng", last_event: "Absence. Attempted delivery. · KANI", tracking: "255500000000", cod: 9999, currency: "JPY" });
    assert.ok(l.href.startsWith("https://api.whatsapp.com/send?phone=818012345678&text="), l.href);
    const x = decodeURIComponent(l.href);
    assert.ok(x.includes("text=Hello! 😊\n\nWe would like to inform you") && x.endsWith("Thank you very much! 🙏"), x);
    assert.ok(x.includes("scan the QR code on the notice") && x.includes("your tracking number (255500000000) to request a redelivery"), x);
    assert.ok(W.jpWaMessage({ status: "DeliveryFailure" }).text.includes("your tracking number to request"));
    assert.ok(!/delivery driver|undefined|null/.test(x), x);
    assert.match(l.kind, /khách vắng nhà/);
    assert.strictEqual(l.photo, true);
    assert.strictEqual(W.shipmentWaLink("08012345678", JP, { status: "InTransit" }).photo, false);
});
t("chưa gửi → xin địa chỉ đủ + giờ ở nhà; sai địa chỉ và hoàn vẫn ra câu chung", () => {
    const a = W.jpWaMessage({ customer: "Maria Santos", status: "InfoReceived", product: "Gold Cross", cod: 9999, currency: "JPY" });
    assert.ok(a.text.startsWith("Hi Maria,") && a.text.includes("room number") && a.text.includes("at home"), a.text);
    assert.ok(a.text.includes("- Item: Gold Cross"), a.text);
    assert.ok(!W.jpWaMessage({ status: "InfoReceived", product: "093 - SET 27", quantity: 2 }).text.includes("SET 27"));
    const b = W.jpWaMessage({ customer: "デラクルス マリア", status: "DeliveryFailure", sub_status: "DeliveryFailure_InvalidAddress" });
    assert.ok(b.text.startsWith("Hi デラクルス マリア,") && b.text.includes("couldn't find your address"), b.text);
    const c = W.jpWaMessage({ customer: "Maria Santos", status: "Exception", sub_status: "Exception_Returning" });
    assert.ok(c.text.includes("is being returned to us"), c.text);
});

console.log("── Tin xác nhận đơn soạn sẵn ──");
t("đủ hàng, tiền, địa chỉ; gọi khách bằng tên đầu", () => {
    const x = W.orderConfirmationMessage({ customer: "Raquel Dimaano Arellano", product: "Gold Bracelet 001", quantity: 2,
        cod: 119, currency: "AED", address: "Villa 3, 33A Street,  Al Mamourah" });
    assert.ok(x.startsWith("Hi Raquel, thank you for your order!"), x);
    assert.ok(x.includes("- Item: Gold Bracelet 001 x2"), x);
    assert.ok(x.includes("- Total: 119 AED (cash on delivery)"), x);
    assert.ok(x.includes("- Address: Villa 3, 33A Street, Al Mamourah"), x);
    assert.ok(x.includes("reply YES to confirm"), x);
});
t("thiếu ô nào bỏ dòng đó — không bao giờ in 'undefined'", () => {
    const x = W.orderConfirmationMessage({ customer: "", cod: 0 });
    assert.ok(x.startsWith("Hi there,"), x);
    assert.ok(!/undefined|null|Item|Total|Address/.test(x), x);
});
t("hàng đã ghi ×2 thì không thêm số lượng lần nữa", () => {
    const x = W.orderConfirmationMessage({ product: "Oralhoe Dental 002 ×2", quantity: 2 });
    assert.ok(x.includes("- Item: Oralhoe Dental 002 ×2\n"), x);
});
t("link kèm tin: mã hoá URL, mở đúng số", () => {
    const l = W.waLink("563086727", AE, "Hi Ann,\nTotal: 119 AED");
    assert.strictEqual(l, "https://api.whatsapp.com/send?phone=971563086727&text=Hi%20Ann%2C%0ATotal%3A%20119%20AED");
});

console.log("── Tin theo trạng thái giao (01/12/2026) ──");
// Chữ gốc WeShip lấy đúng như trên đơn UAE LDP ngày 01/12/2026 (ô Current Status + hoạt động mới nhất).
const fail = (raw, activity, sub, o = {}) => W.shipmentWaMessage({
    customer: "Jinson Dela Cruz", status: "DeliveryFailure", sub_status: sub, raw_status: raw,
    last_event: `lý do · “${activity}”`, fail_count: 1, tracking: "VS1082141", cod: 109, currency: "AED", ...o,
});
t("OUT OF DELIVERY AREA là ĐANG GIAO (02/12/2026, FFM UAE) → báo khách chờ thêm, KHÔNG xin địa chỉ khác", () => {
    // Luật thật trong talpha_rules.json: chữ này ra InTransit (không phải giao hỏng, không sub_status).
    const rule = require("../.test-build/weship.js").mapWeshipStatus("OUT OF DELIVERY AREA", require("../.test-build/tracking.js").trackMarket("AEL").status_rules);
    assert.strictEqual(rule.status, "InTransit");
    assert.ok(!rule.sub_status);
    const m = W.shipmentWaMessage({ customer: "Jinson Dela Cruz", status: "InTransit", raw_status: "OUT OF DELIVERY AREA",
        last_event: `${rule.vi} · “OUT OF DELIVERY AREA”`, tracking: "VS1082141", cod: 109, currency: "AED" });
    assert.strictEqual(m.kind, "Vùng ngoài tuyến — báo khách chờ thêm 1–3 ngày");
    assert.ok(m.text.startsWith("Hi Jinson, your order (parcel VS1082141) is on its way to you!"), m.text);
    assert.ok(m.text.includes("1–3 extra days") && m.text.includes("have 109 AED ready in cash"), m.text);
    assert.ok(!/address|location pin|couldn't deliver/.test(m.text), m.text);
});
t("số không gọi được → xin số khác cho tài xế", () => {
    const m = fail("NOT WORKING NO", "NOT WORKING NO", "DeliveryFailure_NoResponse");
    assert.match(m.kind, /số không gọi được/);
    assert.ok(m.text.includes("couldn't get through to the phone number") && m.text.includes("phone number the driver can call"), m.text);
});
t("Current Status 'REFUSED' + hoạt động 'Open Package Request' → câu đòi mở hàng (gửi ảnh), không câu từ chối chung", () => {
    const m = fail("REFUSED", "Open Package Request", "DeliveryFailure_Rejected", { fail_count: 2 });
    assert.strictEqual(m.kind, "Giao hỏng lần 2 · đòi mở hàng — gửi ảnh hàng");
    assert.ok(m.text.includes("open the parcel before paying") && m.text.includes("photos or a video"), m.text);
    assert.ok(m.text.includes("already tried 2 times — if it can't be delivered soon, the order will be returned."), m.text);
});
t("chưa chuẩn bị tiền → nói rõ số tiền mặt", () => {
    const m = fail("COD NOT READY", "COD NOT READY", "DeliveryFailure_Rescheduled");
    assert.match(m.kind, /chưa có tiền mặt/);
    assert.ok(m.text.includes("The total is 109 AED (cash on delivery)"), m.text);
});
t("không nghe máy · hẹn lại · từ chối không lý do → câu chung đã duyệt + nhắc tiền mặt (trừ từ chối)", () => {
    const nr = fail("NO RESPONSE", "NO RESPONSE", "DeliveryFailure_NoResponse");
    assert.ok(nr.text.includes("couldn't reach you by phone") && nr.text.includes("have 109 AED ready in cash"), nr.text);
    const rs = fail("Rescheduled", "Rescheduled", "DeliveryFailure_Rescheduled");
    assert.match(rs.kind, /hẹn giao lại/);
    assert.ok(rs.text.includes("has been rescheduled") && rs.text.includes("have 109 AED ready in cash"), rs.text);
    const rf = fail("REFUSED", "Cancel without reason", "DeliveryFailure_Rejected");
    assert.ok(rf.text.includes("was refused at delivery. Was there a problem with the order?"), rf.text);
    assert.ok(!rf.text.includes("already tried"), "hỏng lần 1 thì chưa doạ hoàn");
});
t("'RSD TO NOV 13', đổi địa điểm, đơn trùng, vắng mặt → đúng loại", () => {
    assert.match(fail("RSD TO NOV 13", "RSD TO NOV 13", "DeliveryFailure_Rescheduled").kind, /hẹn giao lại/);
    assert.match(fail("LOCATION CHANGED", "LOCATION CHANGED", "DeliveryFailure_InvalidAddress").kind, /đổi địa điểm/);
    assert.match(fail("REFUSED", "Duplicate Order", "DeliveryFailure_Rejected").kind, /đơn trùng/);
    assert.match(fail("PERSON NOT AVAILABLE", "PERSON NOT AVAILABLE", "DeliveryFailure_NoBody").kind, /vắng mặt/);
});
t("'Return to Hub' (giao hỏng không lý do) → câu chung 'sẽ giao lại'", () => {
    const m = fail("Return to Hub", "OUT FOR DELIVERY", null);
    assert.match(m.kind, /chưa giao được/);
    assert.ok(m.text.includes("will try again") && m.text.includes("The payment is 109 AED in cash."), m.text);
});
t("đang trung chuyển / hẹn ngày giao / đang đi giao → báo trước, nhắc mở máy + tiền mặt", () => {
    const base = { customer: "Ann", tracking: "VS9", cod: 109, currency: "AED" };
    const it = W.shipmentWaMessage({ ...base, status: "InTransit", raw_status: "Check-in process done at hub" });
    assert.ok(it.text.includes("is now with the courier") && it.text.includes("have 109 AED ready in cash"), it.text);
    // Mốc 20:30 UTC ngày 30/11 = 00:30 giờ UAE ngày 01/12 → giao 02/12 (tính theo giờ UAE, không theo UTC).
    const sc = W.shipmentWaMessage({ ...base, status: "InTransit", sub_status: "InTransit_Scheduled",
        raw_status: "DELIVERY SCHEDULED ON NEXT DAY", last_event_time: "2026-11-30T20:30:00Z" }, { tzOffset: "+04:00" });
    assert.ok(sc.text.includes("is scheduled for delivery on Wednesday, 2 December"), sc.text);
    const noTz = W.shipmentWaMessage({ ...base, status: "InTransit", sub_status: "InTransit_Scheduled", last_event_time: "2026-11-30T20:30:00Z" });
    assert.ok(noTz.text.includes("on the next working day"), noTz.text);
    const ofd = W.shipmentWaMessage({ ...base, status: "OutForDelivery" });
    assert.strictEqual(ofd.text, "Hi Ann, your order (parcel VS9) is out for delivery! Please keep your phone on and answer calls from the delivery driver and have 109 AED ready in cash. Thank you!");
});
t("chữ của cổng WeShip Saudi (14/12/2026): sai số điện thoại → xin số khác; ngoài vùng → báo chờ; hẹn mai → ngày theo giờ Saudi", () => {
    const base = { customer: "Ann", tracking: "KSA14600000000", cod: 149, currency: "SAR" };
    const wrong = W.shipmentWaMessage({ ...base, status: "DeliveryFailure", sub_status: "DeliveryFailure_NoResponse", raw_status: "Wrong Contact Number",
        last_event: "Số điện thoại không gọi được · “Wrong Contact Number”", fail_count: 1 });
    assert.match(wrong.kind, /số không gọi được/);
    assert.ok(wrong.text.includes("reply with a phone number the driver can call"), wrong.text);
    const area = W.shipmentWaMessage({ ...base, status: "InTransit", raw_status: "Out of Service Area", last_event: "Vùng ngoài tuyến · “Out of Service Area”" });
    assert.match(area.kind, /^Vùng ngoài tuyến/);
    // Mốc 21:30 UTC ngày 12/12 = 00:30 giờ Saudi ngày 13/12 → giao 14/12.
    const sc = W.shipmentWaMessage({ ...base, status: "InTransit", sub_status: "InTransit_Scheduled", raw_status: "Schedule for tomorrow",
        last_event_time: "2026-12-12T21:30:00Z" }, { tzOffset: "+03:00" });
    assert.ok(sc.text.includes("is scheduled for delivery on Monday, 14 December"), sc.text);
});
t("đã giao → cảm ơn; đang hoàn / đã hoàn → hỏi còn lấy không", () => {
    const base = { customer: "Ann", tracking: "VS9" };
    assert.match(W.shipmentWaMessage({ ...base, status: "Delivered" }).text, /has been delivered — thank you/);
    assert.match(W.shipmentWaMessage({ ...base, status: "Exception", sub_status: "Exception_Returning" }).text, /is being returned to us/);
    assert.match(W.shipmentWaMessage({ ...base, status: "Returned" }).text, /has been returned to us. If you'd still like it/);
});
t("không bao giờ in 'undefined' / 'null' — thiếu tên, mã, tiền", () => {
    for (const status of [null, "InfoReceived", "InTransit", "OutForDelivery", "DeliveryFailure", "Delivered", "Returned", "Cancelled", "Exception", "Lạ"]) {
        for (const sub of [null, "DeliveryFailure_Rejected", "DeliveryFailure_InvalidAddress", "DeliveryFailure_Rescheduled"]) {
            const m = W.shipmentWaMessage({ status, sub_status: sub });
            assert.ok(m.kind && m.text, `${status}/${sub}`);
            assert.ok(!/undefined|null|NaN|\(parcel \)/.test(m.text + m.kind), `${status}/${sub}: ${m.text}`);
        }
    }
});

console.log("── Sổ đơn Singapore / UAE ──");
const NOW = new Date("2026-09-29T08:00:00Z");
const ship = (o = {}) => ({
    tracking: "VS1", track17_code: "VS1", order_uid: null, order_id: "12", order_date: "2026-09-24",
    customer: "Maria", phone: "563086727", marketer: "Lộc", sale: null, cod_local: 119,
    status: "InTransit", sub_status: null, status_since: "2026-09-28T06:00:00Z",
    last_event_time: "2026-09-28T06:00:00Z", last_event: "Đã vào kho hãng", registered: true,
    source: "weship", city: "Dubai", note: "", ...o,
});
const buildLedger = (shipments, products = new Map()) =>
    L.buildMarketLedger(shipments, products, require("../.test-build/tracking.js").buildAlerts(shipments, NOW, { staleDays: 4 }),
        { rateVnd: 7000, phone: AE, carrier: "WeShip", currency: "AED" });

t("giao hỏng → đèn đỏ kèm lý do, link WhatsApp mở câu THEO LÝ DO (không phải tin xác nhận đơn)", () => {
    const [r] = buildLedger([ship({ status: "DeliveryFailure", sub_status: "DeliveryFailure_Rejected", last_event: "Khách từ chối nhận (lần 2) · “Cancel without reason”", fail_count: 2 })]);
    assert.strictEqual(r.light, "do");
    assert.match(r.light_note, /Giao không thành công/);
    assert.strictEqual(r.status_vi, "Giao hỏng, chờ giao lại");
    assert.ok(r.wa.startsWith("https://api.whatsapp.com/send?phone=971563086727&text=Hi%20Maria"), r.wa);
    const text = decodeURIComponent(r.wa);
    assert.ok(text.includes("was refused at delivery") && text.includes("parcel VS1"), text);
    assert.ok(text.includes("already tried 2 times"), text);
    assert.ok(!text.includes("reply YES to confirm"), text);
    assert.strictEqual(r.wa_kind, "Giao hỏng lần 2 · từ chối nhận — hỏi lý do, còn lấy không");
    assert.strictEqual(r.cod_vnd, 833000);
    assert.strictEqual(r.carrier, "WeShip");
});
t("chưa gửi hàng → vẫn là tin xác nhận đơn, kèm hàng của đơn", () => {
    const [r] = buildLedger([ship({ tracking: "DON-31", track17_code: null, status: "InfoReceived", order_id: "31" })],
        new Map([["31", { sku: "Gold Cross Necklace", quantity: 1 }]]));
    const text = decodeURIComponent(r.wa);
    assert.strictEqual(r.wa_kind, "Xác nhận đơn");
    assert.ok(text.includes("- Item: Gold Cross Necklace") && text.includes("- Total: 119 AED (cash on delivery)") && text.includes("reply YES"), text);
});
t("số sai → không link, không loại tin", () => {
    const [r] = buildLedger([ship({ phone: "12345" })]);
    assert.strictEqual(r.wa, null);
    assert.strictEqual(r.wa_kind, null);
});
t("đã giao → vàng (tiền còn ở bên giao hàng, chưa có sao kê), KHÔNG xanh", () => {
    const [r] = buildLedger([ship({ status: "Delivered" })]);
    assert.strictEqual(r.light, "vang");
    assert.strictEqual(r.status_vi, "Giao thành công");
    assert.match(r.light_note, /chờ sao kê/);
});
t("hoàn / đang hoàn → xám, không đòi", () => {
    const rs = buildLedger([ship({ tracking: "A", status: "Returned" }), ship({ tracking: "B", status: "Exception", sub_status: "Exception_Returning" })]);
    assert.deepStrictEqual(rs.map((r) => r.light), ["xam", "xam"]);
});
t("chưa có mã vận đơn quá hạn → đỏ 'Chưa gửi hàng'", () => {
    const [r] = buildLedger([ship({ tracking: "DON-30", track17_code: null, status: "InfoReceived", status_since: "2026-09-20T00:00:00Z", last_event_time: "2026-09-20T00:00:00Z" })]);
    assert.strictEqual(r.light, "do");
    assert.strictEqual(r.status_vi, "Chờ gửi hàng");
    assert.match(r.light_note, /Chưa gửi hàng/);
});
t("dòng đối tác mới lên, chưa trạng thái, chưa mã → 'Chờ gửi hàng', không nói 'đang đi'", () => {
    const [r] = buildLedger([ship({ tracking: "DON-S1072", track17_code: null, status: null, raw_status: null,
        status_since: "2026-09-28T00:00:00Z", last_event_time: "2026-09-28T00:00:00Z" })]);
    assert.strictEqual(r.status_vi, "Chờ gửi hàng");
    assert.strictEqual(r.light, "vang");
    assert.match(r.light_note, /Chưa gửi hàng/);
});
t("ghép hàng của đơn theo mã đơn; mới nhất lên đầu", () => {
    const rs = buildLedger([ship({ tracking: "A", order_id: "3", order_date: "2026-09-23" }), ship({ tracking: "B", order_id: "20", order_date: "2026-09-26" })],
        new Map([["20", { sku: "Oralhoe Dental 002 ×2", quantity: 2 }]]));
    assert.deepStrictEqual(rs.map((r) => r.order_no), ["20", "3"]);
    assert.strictEqual(rs[0].sku, "Oralhoe Dental 002 ×2");
    assert.strictEqual(rs[0].quantity, 2);
    assert.strictEqual(rs[1].sku, "");
});

console.log("── Đơn Mới trên POS (chưa xác nhận) — Sổ đơn hiện thêm từ 02/12/2026 ──");
// Đúng dạng đơn 5 của shop Saudi (02/12/2026): trạng thái "new", 0 SAR, chưa có hàng — có tên, SĐT, địa chỉ (số giả).
const draftRow = {
    order_id: 5, order_date: "2026-12-02", status_name: "new", status_category: "DON_THO", cod: 0,
    customer: "Ahmed Ali", phone: "0551234567", province: "Riyadh", district: "Al Olaya", address: "  King Fahd   Rd ", note: "",
};
t("posDraftShipment: nhãn Chưa xác nhận, khoá MOI- (không đè dòng DON- của bảng đối tác), không mã vận đơn", () => {
    const s = L.posDraftShipment(draftRow, "SAnh", { sku: "Cross Necklace", quantity: 1 });
    assert.strictEqual(s.status, "Draft");
    assert.strictEqual(s.tracking, "MOI-5");
    assert.strictEqual(s.track17_code, null);
    assert.strictEqual(s.order_id, "5");
    assert.strictEqual(s.order_date, "2026-12-02");
    assert.strictEqual(s.marketer, "SAnh");
    assert.strictEqual(s.city, "Al Olaya, Riyadh");
    assert.strictEqual(s.address, "King Fahd Rd");
    assert.strictEqual(s.raw_status, "new");
    assert.strictEqual(L.ledgerStatusLabel(s), "Chưa xác nhận");
    // Chưa có hàng (đơn 5 thật) → cột Hàng trống, không vỡ.
    const bare = L.posDraftShipment(draftRow);
    assert.strictEqual(bare.sku, null);
    assert.strictEqual(bare.quantity, null);
});
t("sổ: đơn Mới đèn vàng + câu 'xác nhận trên POS'; hàng lấy ở CHÍNH đơn (không lấy nhầm bảng đối tác trùng mã); WhatsApp soạn tin xác nhận đơn", () => {
    const s = L.posDraftShipment({ ...draftRow, cod: 149 }, null, { sku: "Cross Necklace ×2", quantity: 2 });
    const [r] = L.buildMarketLedger([s], new Map([["5", { sku: "Hàng NAZA của đơn 5 khác", quantity: 9 }]]), [],
        { rateVnd: 7025, phone: R.PHONE_RULES.SA, carrier: "D&T", currency: "SAR" });
    assert.strictEqual(r.light, "vang");
    assert.match(r.light_note, /chưa xác nhận/);
    assert.match(r.light_note, /POS/);
    assert.strictEqual(r.status_vi, "Chưa xác nhận");
    assert.strictEqual(r.sku, "Cross Necklace ×2");
    assert.strictEqual(r.quantity, 2);
    assert.strictEqual(r.tracking, "");
    assert.strictEqual(r.cod_vnd, 149 * 7025);
    assert.strictEqual(r.wa_kind, "Xác nhận đơn");
    assert.ok(r.wa.startsWith("https://api.whatsapp.com/send?phone=966551234567&text="), r.wa);
    assert.ok(decodeURIComponent(r.wa).includes("- Item: Cross Necklace ×2"), r.wa);
});
t("đơn Mới xếp cùng đơn đã chốt theo ngày lên đơn (mới trước), không đổi nhãn của đơn đã chốt", () => {
    const chot = ship({ tracking: "DON-6", track17_code: null, status: "InfoReceived", order_id: "6", order_date: "2026-12-02" });
    const cu = ship({ tracking: "DON-2", track17_code: null, status: "InfoReceived", order_id: "2", order_date: "2026-12-01" });
    const rs = L.buildMarketLedger([cu, chot, L.posDraftShipment(draftRow)], new Map(), [], { rateVnd: 7025, phone: null, currency: "SAR" });
    assert.deepStrictEqual(rs.map((r) => [r.order_no, r.status_vi]), [["6", "Chờ gửi hàng"], ["5", "Chưa xác nhận"], ["2", "Chờ gửi hàng"]]);
});
t("mergePosItems: gộp dòng hàng POS theo mã đơn, ×SL khi >1, cộng số lượng", () => {
    const m = L.mergePosItems([
        { order_id: "5", product_name: "Cross", variation_name: "Gold", quantity: 2 },
        { order_id: "5", product_name: "Ring", variation_name: null, quantity: 1 },
        { order_id: 6, product_name: null, variation_name: null, quantity: 0 },
    ]);
    assert.deepStrictEqual(m.get("5"), { sku: "Cross · Gold ×2, Ring", quantity: 3 });
    assert.deepStrictEqual(m.get("6"), { sku: "(không tên)", quantity: null });
});

console.log(`\n${pass} phép thử — tất cả đạt.`);
