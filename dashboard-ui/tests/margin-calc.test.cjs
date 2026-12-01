// node tests/margin-calc.test.cjs (chạy qua npm test — tsc dựng .test-build trước)
// Tính biên lợi nhuận (28/11/2026): công thức một combo COD + số mặc định từng nước đọc từ talpha_rules.json.
// 29/11/2026 (Sỹ Anh): đơn hoàn = đóng hàng + phí ship đơn hoàn, KHÔNG mất phí ship của đơn giao thành công (+ VAT).
const assert = require("assert");
const M = require("../.test-build/margin-calc.js");
const { RULES } = require("../.test-build/rules.js");
const D = require("../.test-build/dnt-fees.js");

let ok = 0;
const t = (name, fn) => { try { fn(); ok++; console.log("  ✓", name); } catch (e) { console.error("  ✗", name); throw e; } };
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} ≠ ${b}`);

// Bảng "ƯỚC TÍNH CHI PHÍ" Saudi của D&T (Sỹ Anh gửi 28/11/2026): 99 SAR, tỷ giá 7025.
const SHEET = { packing: 5, ship: 18, ship_vat_pct: 0.1, cod_flat: 0, cod_pct: 0.02, return_ship: 6 };
const TABLE = { ...SHEET, cod_flat: 3, cod_pct: 0 };      // bảng phí ghi thu hộ 3 SAR/đơn
const base = (o = {}) => ({ price: 99, rate_vnd: 7025, goods_vnd: 0, fees: SHEET, delivery_rate: 0.65, ads_vnd: 0, ...o });

console.log("── Công thức ──");
t("đơn thành công khớp bảng ước tính của D&T: 5 + 18 + VAT 1,8 + thu hộ 2% = 26,78 SAR = 188.129,5đ", () => {
    const r = M.computeMargin(base());
    near(r.price_vnd, 695475);
    near(r.success.ship_vat, 1.8);
    near(r.success.cod_fee, 1.98);
    near(r.success.total, 26.78);
    near(r.success.total * 7025, 188129.5, 1e-3);
});
t("đơn hoàn KHÔNG mất ship chiều đi: đóng hàng 5 + ship hoàn 6 = 11 SAR = 77.275đ — khớp bảng ước tính D&T, chi phí / COD 21,47%", () => {
    const r = M.computeMargin(base());
    assert.deepStrictEqual(Object.keys(r.returned), ["packing", "return_ship", "total"]);
    near(r.returned.packing, 5);
    near(r.returned.return_ship, 6);
    near(r.returned.total, 11);
    near(r.returned.total * 7025, 77275);
    near(r.ffm_return_vnd, 0.35 * 11 * 7025, 1e-3);
    assert.strictEqual((r.ffm_per_cod * 100).toFixed(2), "21.47");     // (26,78 × 65% + 11 × 35%) ÷ 99
    // phí ship + VAT của đơn giao thành công không dính vào đơn hoàn: đổi hai ô đó, đơn hoàn đứng yên
    near(M.computeMargin(base({ fees: { ...SHEET, ship: 50, ship_vat_pct: 0.5 } })).returned.total, 11);
    // nước đơn hoàn miễn phí ship (UAE): chỉ còn mất phí đóng hàng
    near(M.computeMargin(base({ fees: { ...SHEET, return_ship: 0 } })).returned.total, 5);
});
t("thu hộ 3 SAR cố định (bảng phí): đơn thành công 27,8 SAR, đơn hoàn vẫn 11 SAR, chi phí / COD 22,14%", () => {
    const r = M.computeMargin(base({ fees: TABLE }));
    near(r.success.cod_fee, 3);
    near(r.success.total, 27.8);
    near(r.returned.total, 11);                             // phí thu hộ COD không tính cho đơn hoàn
    assert.strictEqual((r.ffm_per_cod * 100).toFixed(2), "22.14");
});
t("biên lợi nhuận = (doanh thu − tiền hàng − FFM − quảng cáo) ÷ doanh thu thực thu, bình quân một đơn gửi đi", () => {
    const r = M.computeMargin(base({ fees: TABLE, goods_vnd: 38400 }));
    near(r.revenue_vnd, 0.65 * 695475);                    // 452.058,75
    near(r.goods_vnd, 0.65 * 38400);                       // hàng hoàn về kho — chỉ đơn giao được mất tiền hàng
    near(r.ffm_success_vnd, 0.65 * 27.8 * 7025, 1e-3);
    near(r.ffm_return_vnd, 0.35 * 11 * 7025, 1e-3);
    near(r.ffm_vnd, 21.92 * 7025, 1e-3);                   // 153.988
    near(r.profit_vnd, 452058.75 - 24960 - 153988, 1e-3);  // 273.110,75
    near(r.margin, 273110.75 / 452058.75, 1e-9);
    assert.strictEqual(r.margin, r.margin_before_ads);
    near(r.max_ads_vnd, r.profit_vnd);
    near(r.max_ads_per_price, 273110.75 / 695475, 1e-9);
});
t("quảng cáo trừ thẳng vào lợi nhuận một đơn gửi đi; biên trước quảng cáo giữ nguyên", () => {
    const no = M.computeMargin(base({ fees: TABLE, goods_vnd: 38400 }));
    const ads = M.computeMargin(base({ fees: TABLE, goods_vnd: 38400, ads_vnd: 150000 }));
    near(ads.profit_vnd, no.profit_vnd - 150000, 1e-6);
    near(ads.margin_before_ads, no.margin, 1e-12);
    assert.ok(ads.margin < no.margin);
    near(ads.max_ads_vnd, no.profit_vnd, 1e-6);
});
t("tỉ lệ ads GTC = quảng cáo ÷ doanh thu giao thành công (30/11/2026): 150.000đ, giao 40% → 53,92%; so với giá bán 21,57%", () => {
    const r = M.computeMargin(base({ fees: TABLE, delivery_rate: 0.4, ads_vnd: 150000 }));
    near(r.revenue_vnd, 278190);                            // 40% × 695.475
    near(r.ads_per_revenue, 150000 / 278190, 1e-12);
    assert.strictEqual((r.ads_per_revenue * 100).toFixed(2), "53.92");
    assert.strictEqual((r.ads_per_price * 100).toFixed(2), "21.57");
    // trần tỉ lệ ads GTC = biên trước quảng cáo; biên sau quảng cáo = trần − tỉ lệ ads GTC
    near(r.max_ads_per_revenue, r.margin_before_ads, 1e-12);
    near(r.margin, r.margin_before_ads - r.ads_per_revenue, 1e-12);
    // không quảng cáo → 0%; không có doanh thu → null (không ra NaN / Infinity)
    assert.strictEqual(M.computeMargin(base()).ads_per_revenue, 0);
    const noRev = M.computeMargin(base({ delivery_rate: 0, ads_vnd: 150000 }));
    assert.strictEqual(noRev.ads_per_revenue, null);
    assert.strictEqual(noRev.max_ads_per_revenue, null);
    assert.strictEqual(M.computeMargin(base({ price: 0, ads_vnd: 150000 })).ads_per_price, null);
});
t("nhập quảng cáo bằng tỉ lệ ads GTC: tiền quảng cáo một đơn gửi đi = tỉ lệ × doanh thu thực thu, bỏ qua ads_vnd", () => {
    const r = M.computeMargin(base({ fees: TABLE, goods_vnd: 38400, delivery_rate: 0.4, ads_gtc_ratio: 0.3, ads_vnd: 999999 }));
    near(r.ads_vnd, 0.3 * 278190);                          // 83.457đ
    near(r.ads_per_revenue, 0.3, 1e-12);
    near(r.ads_per_price, 0.3 * 0.4, 1e-12);                // 12% giá bán
    near(r.margin, r.margin_before_ads - 0.3, 1e-12);
    near(r.profit_vnd, r.profit_before_ads_vnd - 83457, 1e-6);
    // gõ đúng tiền đó vào ô tiền quảng cáo thì ra cùng lợi nhuận
    const same = M.computeMargin(base({ fees: TABLE, goods_vnd: 38400, delivery_rate: 0.4, ads_vnd: 83457 }));
    near(same.profit_vnd, r.profit_vnd, 1e-6);
    near(same.ads_per_revenue, 0.3, 1e-12);
    // tỉ lệ 0 / âm / rác → coi như không nhập, quay về ads_vnd
    for (const bad of [0, -0.3, NaN, undefined]) near(M.computeMargin(base({ ads_gtc_ratio: bad, ads_vnd: 1000 })).ads_vnd, 1000);
});
t("tỷ lệ giao hoà vốn khi quảng cáo theo tỉ lệ ads GTC: quảng cáo chạy theo doanh thu, tính lại ở đúng tỷ lệ đó thì lợi nhuận = 0", () => {
    const input = base({ fees: TABLE, goods_vnd: 38400, ads_gtc_ratio: 0.3 });
    const be = M.computeMargin(input).breakeven_delivery_rate;
    assert.ok(be > 0 && be < 1, String(be));
    near(M.computeMargin({ ...input, delivery_rate: be }).profit_vnd, 0, 1e-6);
    // cùng combo, quảng cáo cố định bằng đúng số tiền ở giao 65% thì hoà vốn ở tỷ lệ giao CAO hơn (giao tụt, quảng cáo không tụt theo)
    const fixedAds = M.computeMargin(base({ fees: TABLE, goods_vnd: 38400, ads_vnd: M.computeMargin(input).ads_vnd }));
    assert.ok(fixedAds.breakeven_delivery_rate > be);
    // tỉ lệ ads GTC ăn hết biên của đơn giao được → giao 100% vẫn lỗ
    assert.strictEqual(M.computeMargin(base({ fees: TABLE, ads_gtc_ratio: 0.99 })).breakeven_delivery_rate, null);
});
t("tỷ lệ giao hoà vốn: tính lại ở đúng tỷ lệ đó thì lợi nhuận = 0", () => {
    const input = base({ fees: TABLE, goods_vnd: 38400, ads_vnd: 150000 });
    const be = M.computeMargin(input).breakeven_delivery_rate;
    assert.ok(be > 0 && be < 1, String(be));
    near(M.computeMargin({ ...input, delivery_rate: be }).profit_vnd, 0, 1e-6);
});
t("giao 100% vẫn lỗ → không có tỷ lệ hoà vốn; không phí hoàn, không quảng cáo → tỷ lệ nào cũng không lỗ", () => {
    assert.strictEqual(M.computeMargin(base({ fees: TABLE, goods_vnd: 600000 })).breakeven_delivery_rate, null);
    assert.strictEqual(M.computeMargin(base({ fees: TABLE, ads_vnd: 600000 })).breakeven_delivery_rate, null);
    const free = { packing: 0, ship: 10, ship_vat_pct: 0.1, cod_flat: 2, cod_pct: 0, return_ship: 0 };   // đơn hoàn không mất gì
    assert.strictEqual(M.computeMargin(base({ fees: free })).breakeven_delivery_rate, 0);
    // có phí ship đơn hoàn là đơn hoàn mất tiền → có tỷ lệ hoà vốn > 0
    assert.ok(M.computeMargin(base({ fees: { ...free, return_ship: 6 } })).breakeven_delivery_rate > 0);
});
t("giá 0 hoặc tỷ lệ giao 0 → không có biên (null), không ra NaN / Infinity; giao 0% chỉ còn mất phí đơn hoàn", () => {
    const zeroPrice = M.computeMargin(base({ price: 0 }));
    assert.strictEqual(zeroPrice.margin, null);
    assert.strictEqual(zeroPrice.ffm_per_cod, null);
    const noDelivery = M.computeMargin(base({ delivery_rate: 0 }));
    assert.strictEqual(noDelivery.margin, null);
    near(noDelivery.profit_vnd, -77275, 1e-3);
    for (const r of [zeroPrice, noDelivery, M.computeMargin(base({ rate_vnd: NaN, delivery_rate: 5, goods_vnd: -1 }))]) {
        for (const v of Object.values(r)) if (typeof v === "number") assert.ok(Number.isFinite(v));
    }
    near(M.computeMargin(base({ delivery_rate: 5 })).revenue_vnd, 695475);   // quá 100% → coi là 100%
});
t("tiền hàng combo = số lượng × giá vốn + phần kèm theo mỗi đơn", () => {
    assert.strictEqual(M.comboGoodsVnd(3, 23400, 15000), 85200);
    assert.strictEqual(M.comboGoodsVnd(1, 23400), 23400);
    assert.strictEqual(M.comboGoodsVnd(-2, 23400, -5), 0);
});
t("đọc ô nhập: dấu phẩy thập phân, rỗng / rác / âm → 0", () => {
    assert.strictEqual(M.parseAmount("1,8"), 1.8);
    assert.strictEqual(M.parseAmount(" 7025 "), 7025);
    assert.strictEqual(M.parseAmount("0.02"), 0.02);
    for (const bad of ["", " ", ".", "abc", "-5", "1.2.3", "1e3", null, undefined, NaN]) assert.strictEqual(M.parseAmount(bad), 0, String(bad));
});

console.log("── Số mặc định từng nước (talpha_rules.json) ──");
const all = M.buildMarginPresets(RULES);
const by = (code, p = all) => p.markets.find((m) => m.code === code);
t("Saudi (shop thật từ 01/12/2026, trước đó là nước đang cân nhắc): tiền SAR, tỷ giá + bảng phí D&T gửi 28/11/2026, giá mẫu 99", () => {
    const sa = by("SA");
    assert.ok(sa && !sa.planned);
    assert.strictEqual(sa.partner, "D&T Fulfillment");
    assert.strictEqual(all.markets.filter((m) => m.code === "SA").length, 1);
    assert.strictEqual(sa.currency, "SAR");
    assert.strictEqual(sa.rate_vnd, 7025);
    assert.strictEqual(sa.sample_price, 99);
    assert.deepStrictEqual(sa.fees, { packing: 5, ship: 18, ship_vat_pct: 0.1, cod_flat: 3, cod_pct: 0, return_ship: 6 });
    near(M.computeMargin(base({ fees: sa.fees })).returned.total, 11);
    assert.deepStrictEqual(sa.packing_tiers.map((x) => x.fee), [5, 4, 3]);
    assert.strictEqual(sa.delivery_rate, RULES.margin_calculator.default_delivery_rate);
    assert.strictEqual(all.default_delivery_rate, 0.65);
});
t("P&L + Lãi lỗ tính phí D&T một đơn bằng CÙNG công thức với bảng tính này (dnt-fees.ts) — Saudi có VAT ship + thu hộ cố định", () => {
    const sa = by("SA"), fsa = RULES.shipping_fees.SA;
    // Saudi, đơn 149 SAR (đơn thật đầu tiên 01/12/2026): 5 + 18 × 1,1 + 3 = 27,8 SAR; phần giao (không đóng hàng) 22,8.
    near(D.dntDeliveredFee(fsa, 5, 149), 27.8);
    near(D.dntDeliveredFee(fsa, 0, 149), 22.8);
    near(D.dntDeliveredFee(fsa, 5, 149), M.computeMargin(base({ price: 149, fees: sa.fees })).success.total);
    assert.strictEqual(D.dntFeeText(fsa, "SAR"), "vận chuyển đơn thành công 18 SAR + VAT 10% + thu hộ COD 3 SAR/đơn");
    assert.strictEqual(D.dntReturnText(fsa, "SAR"), "mất thêm 6 SAR vận chuyển chiều về");
    // UAE không đổi số: 3 + 17 + 2% × 100 = 22 AED, đơn hoàn miễn phí chiều về.
    const ae = by("AE"), fae = RULES.shipping_fees.AE;
    near(D.dntDeliveredFee(fae, ae.fees.packing, 100), ae.fees.packing + fae.delivered_ship_fee + fae.cod_fee_pct * 100);
    near(D.dntDeliveredFee(fae, ae.fees.packing, 100), M.computeMargin(base({ price: 100, rate_vnd: ae.rate_vnd, fees: ae.fees })).success.total);
    assert.strictEqual(D.dntFeeText(fae, "AED"), `vận chuyển đơn thành công ${fae.delivered_ship_fee} AED + thu hộ COD ${(fae.cod_fee_pct * 100).toFixed(0)}% tiền đơn`);
    assert.strictEqual(D.dntReturnText(fae, "AED"), "miễn phí vận chuyển chiều về");
    assert.strictEqual(D.dntFeeText({ delivered_ship_fee: 10 }, "AED"), "vận chuyển đơn thành công 10 AED + thu hộ COD 0");
});
t("UAE + UAE LDP: phí D&T đang khai ở shipping_fees.AE (LDP mượn), tỷ giá theo markets", () => {
    const ae = by("AE"), ael = by("AEL"), f = RULES.shipping_fees.AE;
    assert.ok(ae && ael && !ae.planned);
    assert.deepStrictEqual(ae.fees, {
        packing: f.fulfillment_fee_tiers[0].fee, ship: f.delivered_ship_fee, ship_vat_pct: 0,
        cod_flat: 0, cod_pct: f.cod_fee_pct, return_ship: f.return_ship_fee,
    });
    // đơn hoàn UAE: D&T miễn phí ship hoàn → chỉ mất phí đóng hàng (cùng cách tab Lãi lỗ đang tính)
    near(M.computeMargin(base({ price: 100, rate_vnd: ae.rate_vnd, fees: ae.fees })).returned.total, ae.fees.packing);
    assert.deepStrictEqual(ael.fees, ae.fees);
    assert.strictEqual(ae.rate_vnd, RULES.markets.UAE.rate_vnd);
    assert.strictEqual(ae.partner, "D&T Fulfillment");
});
t("Việt Nam: phí J&T cố định một đơn — giao hay hoàn đều mất MỘT lần 16.000đ (ô ship đơn hoàn điền sẵn bằng phí giao)", () => {
    const vn = by("VN"), f = RULES.shipping_fees.VN;
    assert.strictEqual(vn.currency, "VND");
    assert.strictEqual(vn.rate_vnd, 1);
    assert.strictEqual(vn.fees.ship, f.delivery);
    assert.strictEqual(vn.fees.return_ship, f.delivery);
    assert.strictEqual(vn.fees.packing, f.packing);
    const r = M.computeMargin(base({ price: 200000, rate_vnd: 1, fees: vn.fees }));
    near(r.returned.total, f.packing + f.delivery);          // một lần, không cộng hai lần
    near(r.returned.total, r.success.total);
    // khối phí cố định có khai phí đơn hoàn riêng thì đơn hoàn theo số đó (kể cả 0), không cộng thêm phí giao
    const withReturn = M.feesFromShippingBlock({ ...f, return_delivery: 9000 }, "VND");
    assert.strictEqual(withReturn.return_ship, 9000);
    near(M.computeMargin(base({ price: 200000, rate_vnd: 1, fees: withReturn })).returned.total, f.packing + 9000);
    assert.strictEqual(M.feesFromShippingBlock({ ...f, return_delivery: 0 }, "VND").return_ship, 0);
});
t("nước 3PL tính theo cân bằng RMB (Đài, Singapore, Nhật): không điền phí, có ghi chú để tự nhập", () => {
    for (const code of ["TW", "SG", "JP"]) {
        const m = by(code);
        assert.ok(m, code);
        assert.strictEqual(m.fees, null, code);
        assert.ok(/RMB/.test(m.fee_note) && m.fee_note.includes(m.currency), `${code}: ${m.fee_note}`);
        assert.deepStrictEqual(m.packing_tiers, []);
    }
});
t("người xem theo team chỉ nhận nước của team + nước đang cân nhắc; nước đã tắt không hiện", () => {
    // Nước đang cân nhắc (chưa có shop) khai ở margin_calculator.extra_markets — từ 01/12/2026 danh sách đó trống
    // (Saudi đã thành shop thật), nên phép thử tự khai một nước giả để giữ đường này có người canh.
    const planned = JSON.parse(JSON.stringify(RULES));
    planned.margin_calculator.extra_markets.QA = { display: "Qatar", currency: "QAR", rate_vnd: 7200, sample_price: 99 };
    const onlyUae = M.buildMarginPresets(planned, (k) => k === "UAE");
    assert.deepStrictEqual(onlyUae.markets.map((m) => m.code), ["AE", "QA"]);
    assert.ok(by("QA", onlyUae).planned && by("QA", onlyUae).fees === null);
    assert.deepStrictEqual(M.buildMarginPresets(RULES, (k) => k === "UAE").markets.map((m) => m.code), ["AE"]);   // Saudi nay theo quyền xem như mọi nước
    const off = JSON.parse(JSON.stringify(RULES));
    off.markets.UAE.status = "disabled";
    assert.ok(!by("AE", M.buildMarginPresets(off)));
});
t("nước đang cân nhắc trùng mã nước đã có shop → bỏ, bảng phí thật của shop thắng", () => {
    const r = JSON.parse(JSON.stringify(RULES));
    r.margin_calculator.extra_markets.AE = { display: "UAE giả", currency: "AED", rate_vnd: 1, shipping_fees: { currency: "AED", delivered_ship_fee: 99 } };
    const p = M.buildMarginPresets(r);
    assert.strictEqual(p.markets.filter((m) => m.code === "AE").length, 1);
    assert.strictEqual(by("AE", p).fees.ship, RULES.shipping_fees.AE.delivered_ship_fee);
});
t("thiếu khối margin_calculator / luật rỗng → vẫn ra danh sách, không vỡ", () => {
    const r = JSON.parse(JSON.stringify(RULES));
    delete r.margin_calculator;
    const p = M.buildMarginPresets(r);
    assert.ok(p.markets.length > 0 && by("SA", p) && !by("SA", p).planned);   // Saudi là shop thật — không phụ thuộc khối margin_calculator
    assert.ok(p.default_delivery_rate > 0 && p.default_delivery_rate <= 1);
    assert.deepStrictEqual(M.buildMarginPresets(null).markets, []);
    assert.strictEqual(M.feesFromShippingBlock({ currency: "RMB", delivered_ship_fee: 17 }, "AED"), null);   // phí khác tiền bán
});

console.log(`\nmargin-calc: ${ok} phép thử qua`);
