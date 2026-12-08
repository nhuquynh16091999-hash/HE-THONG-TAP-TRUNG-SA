// node tests/margin-calc.test.cjs (chạy qua npm test — tsc dựng .test-build trước)
// Tính biên lợi nhuận (28/11/2026): công thức một combo COD + số mặc định từng nước đọc từ talpha_rules.json.
// 29/11/2026 (Sỹ Anh): đơn hoàn = đóng hàng + phí ship đơn hoàn, KHÔNG mất phí ship của đơn giao thành công (+ VAT).
// 08/12/2026 (Sỹ Anh gửi báo giá NAZA Nhật): Nhật có bảng phí THEO CÂN — cước tệ bậc 0,5 kg + thu hộ theo bậc tiền COD,
// đơn hoàn vẫn mất cước + thu hộ, cộng phí từ chối nhận 800¥.
const assert = require("assert");
const M = require("../.test-build/margin-calc.js");
const { RULES } = require("../.test-build/rules.js");
const D = require("../.test-build/dnt-fees.js");
const JP = require("../.test-build/jp-shipping-fee.js");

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
    assert.deepStrictEqual(Object.keys(r.returned), ["packing", "ship", "ship_vat", "cod_fee", "return_ship", "total"]);
    // bảng phí kho trong nước (D&T): đơn hoàn không dính ship chiều đi, VAT, thu hộ — ba ô đó luôn 0
    assert.deepStrictEqual([r.returned.ship, r.returned.ship_vat, r.returned.cod_fee], [0, 0, 0]);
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
t("nước 3PL tính theo cân bằng RMB chưa đọc được bảng (Đài, Singapore): không điền phí, có ghi chú để tự nhập", () => {
    for (const code of ["TW", "SG"]) {
        const m = by(code);
        assert.ok(m, code);
        assert.strictEqual(m.fees, null, code);
        assert.strictEqual(m.weight_fees, null, code);
        assert.ok(/RMB/.test(m.fee_note) && m.fee_note.includes(m.currency), `${code}: ${m.fee_note}`);
        assert.deepStrictEqual(m.packing_tiers, []);
    }
    for (const code of ["AE", "AEL", "SA", "VN"]) assert.strictEqual(by(code).weight_fees, null, code);   // nước phí cố định không có bảng theo cân
});

console.log("── Nhật Bản: bảng phí NAZA theo cân (báo giá Sỹ Anh gửi 08/12/2026) ──");
const jp = by("JP"), W = jp.weight_fees, FJP = RULES.shipping_fees.JP;
// Một combo Nhật: cân (kg), giá bán (¥), loại hàng — tỷ giá lấy theo luật (3.860đ/tệ, 160đ/¥) trừ khi truyền khác.
const jpFees = (o = {}) => M.weightMarketFees(W, {
    weight_kg: 0, price: 5980, kind_key: "thuong", freight_rate_vnd: W.freight_rate_vnd, rate_vnd: jp.rate_vnd,
    refusal_fee: W.refusal_fee, remote_share: 0, ...o,
});
t("Nhật đọc được bảng phí theo cân từ shipping_fees.JP: cước tệ hai loại hàng, 4 bậc thu hộ, từ chối nhận 800¥, vùng xa 1.600¥, thể tích ÷ 8000", () => {
    assert.ok(jp && !jp.planned);
    assert.strictEqual(jp.fees, null);                       // không quy được về phí cố định một đơn
    assert.strictEqual(jp.currency, "JPY");
    assert.strictEqual(jp.partner, "NAZA");
    assert.strictEqual(W.freight_currency, "RMB");
    assert.strictEqual(W.freight_rate_vnd, RULES.cost_rate_rmb_vnd);
    assert.strictEqual(W.step_kg, 0.5);
    assert.deepStrictEqual(W.kinds, [
        { key: "thuong", label: "Hàng thường", first: 45, extra: 9 },
        { key: "dac_thu", label: "Mỹ phẩm · thiết bị làm đẹp", first: 55, extra: 13.5 },
    ]);
    assert.deepStrictEqual(W.cod_tiers, [
        { max_cod: 9999, fee: 480 }, { max_cod: 29999, fee: 570 }, { max_cod: 99999, fee: 810 }, { max_cod: 299999, fee: 1335 },
    ]);
    assert.strictEqual(W.refusal_fee, 800);
    assert.strictEqual(W.remote_surcharge, 1600);
    assert.strictEqual(W.remote_areas, "Hokkaido, Okinawa, Kagoshima");
    assert.strictEqual(W.volumetric_divisor, 8000);
    assert.ok(/NAZA/.test(jp.fee_note) && !/nhập phí bình quân/.test(jp.fee_note), jp.fee_note);   // hết ghi chú "tự nhập"
});
t("cước theo cân làm tròn LÊN bậc 0,5 kg, tối thiểu 1 bậc: 0 / 0,3 / 0,5 kg → 45 tệ · 0,51 kg → 54 · 1,2 kg → 63 · mỹ phẩm 1,2 kg → 82", () => {
    const thuong = W.kinds[0], dacThu = W.kinds[1];
    for (const [kg, steps, rmb] of [[0, 1, 45], [0.3, 1, 45], [0.5, 1, 45], [0.51, 2, 54], [1, 2, 54], [1.2, 3, 63], [1.5, 3, 63], [15, 30, 306]]) {
        const f = M.freightByWeight(kg, thuong, 0.5);
        assert.deepStrictEqual([f.steps, f.amount], [steps, rmb], `${kg} kg`);
        near(f.charged_kg, steps * 0.5);
        near(f.amount, JP.jpFreightRmb(steps, FJP));          // cùng số với P&L (jp-shipping-fee.ts)
    }
    near(M.freightByWeight(1.2, dacThu, 0.5).amount, 55 + 2 * 13.5);
    near(M.freightByWeight(0.1 + 0.2 + 0.2, thuong, 0.5).steps, 1);   // 0,5000000000000001 không nhảy lên bậc 2
    assert.strictEqual(M.freightByWeight("rác", thuong, 0.5).amount, 45);
    assert.strictEqual(M.freightByWeight(1, null, 0.5).amount, 0);
});
t("phí ủy thác thu hộ theo bậc tiền COD — cùng bậc với P&L; vượt bậc cuối thì tạm lấy bậc cao nhất và báo", () => {
    for (const [cod, fee, index] of [[0, 480, 0], [5980, 480, 0], [9999, 480, 0], [10000, 570, 1], [29999, 570, 1], [30000, 810, 2], [99999, 810, 2], [100000, 1335, 3], [299999, 1335, 3]]) {
        const c = M.codTierFee(cod, W.cod_tiers);
        assert.deepStrictEqual([c.fee, c.index, c.over], [fee, index, false], `${cod}¥`);
        assert.strictEqual(c.fee, JP.jpCodFee(cod, FJP), `${cod}¥`);
    }
    assert.deepStrictEqual(M.codTierFee(300000, W.cod_tiers), { fee: 1335, index: 3, over: true });
    assert.strictEqual(JP.jpCodFee(300000, FJP), null);       // P&L không đoán — bảng tính thì cần một con số
    assert.deepStrictEqual(M.codTierFee(5000, []), { fee: 0, index: -1, over: false });
});
t("một combo Nhật 5.980¥, kiện 0,5 kg, hàng thường: đơn thành công = cước 45 tệ (1.085,625¥) + thu hộ 480¥; đơn HOÀN mất thêm 800¥ từ chối nhận", () => {
    const f = jpFees();
    near(f.freight, 45);
    near(f.freight_local, 45 * 3860 / 160);                  // 1.085,625¥
    assert.deepStrictEqual([f.steps, f.charged_kg, f.cod_fee, f.cod_tier_index, f.cod_over, f.remote_local], [1, 0.5, 480, 0, false, 0]);
    assert.deepStrictEqual(f.fees, {
        packing: 0, ship: 1085.625, ship_vat_pct: 0, cod_flat: 480, cod_pct: 0, return_ship: 800, ship_on_return: true, cod_on_return: true,
    });
    const r = M.computeMargin({ price: 5980, rate_vnd: 160, goods_vnd: 0, fees: f.fees, delivery_rate: 0.65, ads_vnd: 0 });
    near(r.success.total, 1565.625);                         // 250.500đ
    near(r.success.total * 160, 45 * 3860 + 480 * 160);
    near(r.returned.ship, 1085.625);                         // cước TQ → Nhật trả lúc gửi: hoàn vẫn mất
    near(r.returned.cod_fee, 480);                           // "thu dù khách có ký nhận hay không"
    near(r.returned.return_ship, 800);
    near(r.returned.total, 2365.625);                        // 378.500đ
    // cùng số tiền một đơn với P&L (jpShippingFeeVnd: cước + thu hộ) cho đơn giao được
    near(r.success.total * 160, JP.jpShippingFeeVnd(5980, 1, 160, 3860, FJP));
});
t("biên lợi nhuận Nhật: 5.980¥, giao 65%, tiền hàng 100.000đ → lãi 261.620đ / đơn gửi đi, biên 42,07%; hoà vốn ở tỷ lệ giao 38,43%", () => {
    const r = M.computeMargin({ price: 5980, rate_vnd: 160, goods_vnd: 100000, fees: jpFees().fees, delivery_rate: 0.65, ads_vnd: 0 });
    near(r.price_vnd, 956800);
    near(r.revenue_vnd, 621920);
    near(r.goods_vnd, 65000);
    near(r.ffm_success_vnd, 0.65 * 250500, 1e-6);            // 162.825
    near(r.ffm_return_vnd, 0.35 * 378500, 1e-6);             // 132.475
    near(r.profit_vnd, 621920 - 65000 - 162825 - 132475, 1e-6);   // 261.620
    near(r.margin, 261620 / 621920, 1e-9);
    assert.strictEqual((r.margin * 100).toFixed(2), "42.07");
    near(r.ffm_per_cod, (0.65 * 1565.625 + 0.35 * 2365.625) / 5980, 1e-12);
    // hoà vốn: tính lại ở đúng tỷ lệ đó thì lợi nhuận = 0
    const again = M.computeMargin({ price: 5980, rate_vnd: 160, goods_vnd: 100000, fees: jpFees().fees, delivery_rate: r.breakeven_delivery_rate, ads_vnd: 0 });
    near(again.profit_vnd, 0, 1e-6);
    near(r.breakeven_delivery_rate, 378500 / (956800 - 100000 - 250500 + 378500), 1e-12);
    assert.strictEqual((r.breakeven_delivery_rate * 100).toFixed(2), "38.43");
});
t("combo nặng hơn / giá cao hơn đổi phí của riêng combo đó: 1,2 kg → 63 tệ; giá 12.800¥ → thu hộ 570¥; mỹ phẩm → 55 tệ", () => {
    near(jpFees({ weight_kg: 1.2 }).freight, 63);
    near(jpFees({ weight_kg: 1.2 }).fees.ship, 63 * 3860 / 160);
    assert.strictEqual(jpFees({ price: 12800 }).fees.cod_flat, 570);
    near(jpFees({ kind_key: "dac_thu" }).freight, 55);
    near(jpFees({ kind_key: "không-có" }).freight, 45);       // loại lạ (bản lưu cũ) → loại đầu
    // đổi tỷ giá tệ / yên trên trang thì cước quy ra yên đổi theo; phí yên (thu hộ, từ chối nhận) đứng yên
    const f = jpFees({ freight_rate_vnd: 3900, rate_vnd: 165, refusal_fee: 900 });
    near(f.fees.ship, 45 * 3900 / 165);
    assert.deepStrictEqual([f.fees.cod_flat, f.fees.return_ship], [480, 900]);
    assert.strictEqual(jpFees({ rate_vnd: 0 }).fees.ship, 0);                // chưa có tỷ giá yên: không chia 0
});
t("phụ thu vùng xa tính bình quân theo % đơn: 10% × 1.600¥ = 160¥ cộng vào cả đơn giao được lẫn đơn hoàn", () => {
    const f = jpFees({ remote_share: 0.1 });
    near(f.remote_local, 160);
    near(f.fees.ship, 1085.625 + 160);
    const r = M.computeMargin({ price: 5980, rate_vnd: 160, goods_vnd: 0, fees: f.fees, delivery_rate: 0.65, ads_vnd: 0 });
    near(r.success.total, 1565.625 + 160);
    near(r.returned.total, 2365.625 + 160);
    near(jpFees({ remote_share: 5 }).remote_local, 1600);     // gõ quá 100% → chặn ở 100%
});
t("khối phí theo cân chỉ nhận khi nước bán bằng yên và có tỷ giá tệ; thiếu bậc thu hộ / cước → null (tự nhập như cũ)", () => {
    assert.ok(M.weightFeesFromShippingBlock(FJP, "JPY", 3860));
    assert.strictEqual(M.weightFeesFromShippingBlock(FJP, "TWD", 3860), null);
    assert.strictEqual(M.weightFeesFromShippingBlock(FJP, "JPY", 0), null);
    assert.strictEqual(M.weightFeesFromShippingBlock({ ...FJP, cod_fee_jpy_tiers: [] }, "JPY", 3860), null);
    assert.strictEqual(M.weightFeesFromShippingBlock({ ...FJP, first_half_kg: undefined }, "JPY", 3860), null);
    assert.strictEqual(M.weightFeesFromShippingBlock(RULES.shipping_fees.TW, "TWD", 3860), null);
    assert.strictEqual(M.weightFeesFromShippingBlock(null, "JPY", 3860), null);
    // thiếu cost_rate_rmb_vnd trong luật → Nhật quay về ghi chú tự nhập, trang không vỡ
    const r = JSON.parse(JSON.stringify(RULES));
    delete r.cost_rate_rmb_vnd;
    const noRate = by("JP", M.buildMarginPresets(r));
    assert.strictEqual(noRate.weight_fees, null);
    assert.ok(/RMB/.test(noRate.fee_note));
    // thiếu tên loại hàng → lấy mã làm tên
    const noLabel = M.weightFeesFromShippingBlock({ ...FJP, goods_kind_labels: undefined }, "JPY", 3860);
    assert.deepStrictEqual(noLabel.kinds.map((k) => k.label), ["thuong", "dac_thu"]);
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
