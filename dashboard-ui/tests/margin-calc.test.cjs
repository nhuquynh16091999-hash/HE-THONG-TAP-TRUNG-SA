// node tests/margin-calc.test.cjs (chạy qua npm test — tsc dựng .test-build trước)
// Tính biên lợi nhuận (28/11/2026): công thức một combo COD + số mặc định từng nước đọc từ talpha_rules.json.
// 29/11/2026 (Sỹ Anh): đơn hoàn = đóng hàng + phí ship đơn hoàn, KHÔNG mất phí ship của đơn giao thành công (+ VAT).
// 08/12/2026 (Sỹ Anh gửi báo giá NAZA Nhật): Nhật có bảng phí THEO CÂN — cước tệ bậc 0,5 kg + thu hộ theo bậc tiền COD,
// đơn hoàn vẫn mất cước + thu hộ, cộng phí từ chối nhận 800¥.
// 23/12/2026 (Sỹ Anh chỉ sheet báo giá 3PL "VẬN HÀNH CEO"): Đài Loan + Singapore cũng theo cân — Đài cước theo kênh giao
// + đóng gói hộ, không thu hộ; Singapore hai chặng + gửi lẻ + thu hộ 4% (tối thiểu 8 tệ) + nhập kho hàng hoàn. Mọi nước
// đang bán đều tự điền phí; hai bảng mới phải ra đúng số mà phần đối soát sao kê đang soát.
const assert = require("assert");
const M = require("../.test-build/margin-calc.js");
const { RULES } = require("../.test-build/rules.js");
const D = require("../.test-build/dnt-fees.js");
const JP = require("../.test-build/jp-shipping-fee.js");
const NZ = require("../.test-build/naza-statement-config.js");
const CM = require("../.test-build/cod-market-ledger.js");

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
t("mọi nước đang bán đều tự điền phí: phí cố định một đơn (UAE, UAE LDP, Saudi, Việt Nam) HOẶC bảng phí theo cân (Đài Loan, Singapore, Nhật) — không nước nào còn phải tự gõ", () => {
    for (const m of all.markets) {
        assert.ok(!!m.fees !== !!m.weight_fees, `${m.code}: phải có đúng một trong hai kiểu bảng phí`);
        assert.ok(m.fee_note === null || !/nhập phí bình quân|Chưa khai bảng phí/.test(m.fee_note), `${m.code}: ${m.fee_note}`);
    }
    assert.deepStrictEqual(all.markets.filter((m) => m.fees).map((m) => m.code).sort(), ["AE", "AEL", "SA", "VN"]);
    assert.deepStrictEqual(all.markets.filter((m) => m.weight_fees).map((m) => m.code).sort(), ["JP", "SG", "TW"]);
    for (const code of ["TW", "SG", "JP"]) {
        const m = by(code);
        assert.strictEqual(m.fees, null, code);                 // không quy được về phí cố định một đơn
        assert.deepStrictEqual(m.packing_tiers, [], code);
        assert.strictEqual(m.weight_fees.freight_currency, "RMB", code);
        assert.strictEqual(m.weight_fees.freight_rate_vnd, RULES.cost_rate_rmb_vnd, code);
        assert.ok(m.weight_fees.kinds.length >= 2 && m.weight_fees.kinds.every((k) => k.legs.length >= 1), code);
    }
});

console.log("── Nhật Bản: bảng phí NAZA theo cân (báo giá Sỹ Anh gửi 08/12/2026) ──");
const jp = by("JP"), W = jp.weight_fees, FJP = RULES.shipping_fees.JP;
// Một combo Nhật: cân (kg), giá bán (¥), loại hàng — tỷ giá lấy theo luật (3.860đ/tệ, 160đ/¥) trừ khi truyền khác.
const jpFees = (o = {}) => M.weightMarketFees(W, {
    weight_kg: 0, price: 5980, kind_key: "thuong", freight_rate_vnd: W.freight_rate_vnd, rate_vnd: jp.rate_vnd,
    return_fee: W.return_fee, remote_share: 0, ...o,
});
// Chặng cước duy nhất của một loại hàng Nhật.
const jpLeg = (key) => W.kinds.find((k) => k.key === key).legs[0];
t("Nhật đọc được bảng phí theo cân từ shipping_fees.JP: cước tệ hai loại hàng, 4 bậc thu hộ, từ chối nhận 800¥, vùng xa 1.600¥, thể tích ÷ 8000", () => {
    assert.ok(jp && !jp.planned);
    assert.strictEqual(jp.fees, null);                       // không quy được về phí cố định một đơn
    assert.strictEqual(jp.currency, "JPY");
    assert.strictEqual(jp.partner, "NAZA");
    assert.strictEqual(W.freight_currency, "RMB");
    assert.strictEqual(W.freight_rate_vnd, RULES.cost_rate_rmb_vnd);
    assert.strictEqual(W.step_kg, 0.5);
    assert.strictEqual(W.kind_title, "Loại hàng");
    assert.deepStrictEqual(W.kinds, [
        { key: "thuong", label: "Hàng thường", cod_surcharge: null, legs: [{ label: "Cước", step_kg: 0.5, base_kg: 0.5, base: 45, extra: 9, heavy: null }] },
        { key: "dac_thu", label: "Mỹ phẩm · thiết bị làm đẹp", cod_surcharge: null, legs: [{ label: "Cước", step_kg: 0.5, base_kg: 0.5, base: 55, extra: 13.5, heavy: null }] },
    ]);
    assert.deepStrictEqual(W.cod_tiers, [
        { max_cod: 9999, fee: 480 }, { max_cod: 29999, fee: 570 }, { max_cod: 99999, fee: 810 }, { max_cod: 299999, fee: 1335 },
    ]);
    assert.deepStrictEqual([W.return_fee, W.return_fee_unit, W.return_fee_label], [800, "local", "Phí từ chối nhận"]);
    // Nhật: không có phí cố định một kiện, không thu hộ theo %, phí thu hộ thu cả đơn hoàn
    assert.deepStrictEqual([W.parcel_fee, W.cod_pct, W.cod_min, W.cod_on_return], [0, 0, 0, true]);
    assert.strictEqual(W.remote_surcharge, 1600);
    assert.strictEqual(W.remote_areas, "Hokkaido, Okinawa, Kagoshima");
    assert.strictEqual(W.volumetric_divisor, 8000);
    assert.ok(/NAZA/.test(jp.fee_note) && !/nhập phí bình quân/.test(jp.fee_note), jp.fee_note);   // hết ghi chú "tự nhập"
});
t("cước theo cân làm tròn LÊN bậc 0,5 kg, tối thiểu 1 bậc: 0 / 0,3 / 0,5 kg → 45 tệ · 0,51 kg → 54 · 1,2 kg → 63 · mỹ phẩm 1,2 kg → 82", () => {
    const thuong = jpLeg("thuong"), dacThu = jpLeg("dac_thu");
    for (const [kg, steps, rmb] of [[0, 1, 45], [0.3, 1, 45], [0.5, 1, 45], [0.51, 2, 54], [1, 2, 54], [1.2, 3, 63], [1.5, 3, 63], [15, 30, 306]]) {
        const f = M.legFreight(kg, thuong);
        assert.deepStrictEqual([f.steps, f.amount], [steps, rmb], `${kg} kg`);
        near(f.charged_kg, steps * 0.5);
        near(f.amount, JP.jpFreightRmb(steps, FJP));          // cùng số với P&L (jp-shipping-fee.ts)
        near(M.kindFreight(kg, W.kinds[0]).amount, rmb);      // bảng một chặng: cước loại hàng = cước chặng đó
    }
    near(M.legFreight(1.2, dacThu).amount, 55 + 2 * 13.5);
    near(M.legFreight(0.1 + 0.2 + 0.2, thuong).steps, 1);     // 0,5000000000000001 không nhảy lên bậc 2
    assert.strictEqual(M.legFreight("rác", thuong).amount, 45);
    assert.strictEqual(M.legFreight(1, null).amount, 0);
    assert.deepStrictEqual(M.kindFreight(1, null), { legs: [], amount: 0 });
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
    const f = jpFees({ freight_rate_vnd: 3900, rate_vnd: 165, return_fee: 900 });
    near(f.fees.ship, 45 * 3900 / 165);
    assert.deepStrictEqual([f.fees.cod_flat, f.fees.return_ship], [480, 900]);
    assert.strictEqual(jpFees({ rate_vnd: 0 }).fees.ship, 0);                // chưa có tỷ giá yên: không chia 0
    // Nhật không có phí cố định một kiện, phí thu hộ theo %, phụ thu thu hộ: các ô mới của bảng theo cân đều 0
    const plain = jpFees();
    assert.deepStrictEqual([plain.parcel_fee, plain.parcel_local, plain.cod_pct_fee, plain.cod_at_min, plain.cod_surcharge_local, plain.return_local], [0, 0, 0, false, 0, 800]);
    assert.strictEqual(plain.legs.length, 1);
    near(plain.legs[0].amount_local, plain.freight_local);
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
t("khối phí theo cân kiểu Nhật chỉ nhận khi nước bán bằng yên và có tỷ giá tệ; thiếu bậc thu hộ / cước → null (tự nhập như cũ)", () => {
    assert.ok(M.weightFeesFromShippingBlock(FJP, "JPY", 3860));
    assert.strictEqual(M.weightFeesFromShippingBlock(FJP, "TWD", 3860), null);
    assert.strictEqual(M.weightFeesFromShippingBlock(FJP, "JPY", 0), null);
    assert.strictEqual(M.weightFeesFromShippingBlock({ ...FJP, cod_fee_jpy_tiers: [] }, "JPY", 3860), null);
    assert.strictEqual(M.weightFeesFromShippingBlock({ ...FJP, first_half_kg: undefined }, "JPY", 3860), null);
    assert.strictEqual(M.weightFeesFromShippingBlock(null, "JPY", 3860), null);
    assert.strictEqual(M.weightFeesFromShippingBlock({ currency: "RMB", something_else: 1 }, "JPY", 3860), null);   // khối lạ, không thuộc kiểu nào
    // thiếu cost_rate_rmb_vnd trong luật → cả ba nước theo cân quay về ghi chú tự nhập, trang không vỡ
    const r = JSON.parse(JSON.stringify(RULES));
    delete r.cost_rate_rmb_vnd;
    for (const code of ["JP", "TW", "SG"]) {
        const noRate = by(code, M.buildMarginPresets(r));
        assert.strictEqual(noRate.weight_fees, null, code);
        assert.strictEqual(noRate.fees, null, code);
        assert.ok(/RMB/.test(noRate.fee_note) && noRate.fee_note.includes(noRate.currency), `${code}: ${noRate.fee_note}`);
    }
    // thiếu tên loại hàng → lấy mã làm tên
    const noLabel = M.weightFeesFromShippingBlock({ ...FJP, goods_kind_labels: undefined }, "JPY", 3860);
    assert.deepStrictEqual(noLabel.kinds.map((k) => k.label), ["thuong", "dac_thu"]);
});
console.log("── Đài Loan: bảng giá NAZA theo kênh giao (sheet báo giá 3PL \"VẬN HÀNH CEO\", 23/12/2026) ──");
const tw = by("TW"), WT = tw.weight_fees, FTW = RULES.shipping_fees.TW;
// Một combo Đài: cân (kg), giá bán (NT$), kênh giao — tỷ giá theo luật (3.860đ/tệ, 800đ/NT$) trừ khi truyền khác.
const twFees = (o = {}) => M.weightMarketFees(WT, {
    weight_kg: 0.3, price: 1280, kind_key: "cvs", freight_rate_vnd: WT.freight_rate_vnd, rate_vnd: tw.rate_vnd,
    return_fee: WT.return_fee, remote_share: 0, ...o,
});
t("Đài Loan đọc được bảng phí từ shipping_fees.TW: ba kênh giao 27 / 32 / 38 tệ cho 1 kg đầu, mỗi kg tiếp 15 tệ (kiện từ 3 kg: 19 tệ), đóng gói hộ 3 tệ, không thu hộ, đảo xa 220 NT$", () => {
    assert.ok(tw && !tw.planned);
    assert.strictEqual(tw.currency, "TWD");
    assert.strictEqual(tw.partner, FTW.partner);
    assert.deepStrictEqual([WT.step_kg, WT.kind_title], [1, "Kênh giao hàng"]);
    assert.deepStrictEqual(WT.kinds.map((k) => k.key), FTW.channels.map((c) => c.code));
    assert.deepStrictEqual(WT.kinds.map((k) => k.label), FTW.channels.map((c) => c.name));
    assert.deepStrictEqual(WT.kinds.map((k) => k.legs), [27, 32, 38].map((base) => [
        { label: "Cước", step_kg: 1, base_kg: 1, base, extra: 15, heavy: { from_kg: 3, extra: 19 } },
    ]));
    // phụ thu thu hộ: cửa hàng tiện lợi không có; HCT trên 5.000 NT$, Yamato trên 10.000 NT$ — 1%
    assert.deepStrictEqual(WT.kinds.map((k) => k.cod_surcharge), [null, { over_cod: 5000, pct: 0.01 }, { over_cod: 10000, pct: 0.01 }]);
    assert.deepStrictEqual([WT.parcel_fee, WT.parcel_fee_label], [FTW.op_fee_per_parcel, "Phí đóng gói hộ"]);
    assert.deepStrictEqual([WT.cod_tiers, WT.cod_pct, WT.cod_min, WT.cod_on_return], [[], 0, 0, false]);
    assert.deepStrictEqual([WT.return_fee, WT.return_fee_unit], [0, "local"]);       // nhập kho hàng hoàn miễn phí
    assert.strictEqual(WT.remote_surcharge, 220);
    assert.ok(/Bành Hồ/.test(WT.remote_areas));
    assert.strictEqual(WT.volumetric_divisor, null);                                // bảng giá Đài không ghi cân thể tích
    assert.ok(/NAZA/.test(tw.fee_note) && !/nhập phí bình quân/.test(tw.fee_note), tw.fee_note);
    // ô *_twd là tiền Đài: nước bán bằng tiền khác thì không nhận phụ thu đảo xa / ngưỡng thu hộ, cước tệ vẫn đọc được
    const other = M.weightFeesFromShippingBlock(FTW, "SGD", 3860);
    assert.strictEqual(other.remote_surcharge, 0);
    assert.deepStrictEqual(other.kinds.map((k) => k.cod_surcharge), [null, null, null]);
    assert.strictEqual(M.weightFeesFromShippingBlock({ ...FTW, channels: [] }, "TWD", 3860), null);
    assert.strictEqual(M.weightFeesFromShippingBlock(FTW, "TWD", 0), null);
});
t("cước Đài bằng ĐÚNG expectedShipFee() của phần đối soát sao kê (đã khớp 463 dòng phí thật) ở mọi cân, mọi kênh", () => {
    for (const ch of FTW.channels) {
        const kind = WT.kinds.find((k) => k.key === ch.code);
        for (const kg of [0, 0.2, 0.5, 1, 1.01, 1.5, 2, 2.5, 2.99, 3, 3.2, 4, 5, 9.7]) {
            near(M.kindFreight(kg, kind).amount, NZ.expectedShipFee(ch, kg), 1e-9);
        }
    }
    const cvs = WT.kinds[0];
    // phần lẻ làm tròn lên 1 kg; kiện DƯỚI 3 kg mỗi kg tiếp 15 tệ, TỪ 3 kg mỗi kg tiếp 19 tệ
    for (const [kg, rmb, charged] of [[0.3, 27, 1], [1, 27, 1], [1.5, 42, 2], [2.5, 57, 3], [3, 65, 3], [3.2, 84, 4]]) {
        const f = M.kindFreight(kg, cvs);
        near(f.amount, rmb);
        near(f.legs[0].charged_kg, charged);
    }
});
t("một combo Đài 1.280 NT$, kiện 0,3 kg, giao cửa hàng tiện lợi: cước 27 tệ + đóng gói 3 tệ = 144,75 NT$ (115.800đ), không phí thu hộ; đơn HOÀN mất đúng số đó", () => {
    const f = twFees();
    assert.deepStrictEqual([f.steps, f.charged_kg, f.freight, f.parcel_fee, f.cod_fee, f.cod_tier_index, f.cod_surcharge_local, f.return_local], [1, 1, 27, 3, 0, -1, 0, 0]);
    near(f.freight_local, 27 * 3860 / 800);                   // 130,275 NT$
    near(f.parcel_local, 3 * 3860 / 800);                     // 14,475 NT$
    near(f.fees.packing, 14.475);
    near(f.fees.ship, 130.275);
    assert.deepStrictEqual([f.fees.ship_vat_pct, f.fees.cod_flat, f.fees.cod_pct, f.fees.return_ship, f.fees.ship_on_return, f.fees.cod_on_return], [0, 0, 0, 0, true, false]);
    const r = M.computeMargin({ price: 1280, rate_vnd: 800, goods_vnd: 0, fees: f.fees, delivery_rate: 0.65, ads_vnd: 0 });
    near(r.success.total, 144.75);
    near(r.success.total * 800, 30 * 3860);                   // 115.800đ = (27 + 3) tệ
    near(r.returned.total, 144.75);                           // NAZA thu cả kiện hoàn; nhập kho hàng hoàn miễn phí
    near(r.ffm_vnd, 115800);                                  // giao hay hoàn đều mất cùng một số
    near(r.profit_vnd, 0.65 * 1280 * 800 - 115800);           // 549.800đ / đơn gửi đi khi chưa tính tiền hàng
});
t("Đài: giao tận nhà HCT 32 tệ, Yamato 38 tệ; COD VƯỢT ngưỡng của kênh thì phụ thu 1% tiền COD, chỉ đơn giao được; đảo xa tính theo % đơn", () => {
    near(twFees({ kind_key: "hct" }).freight, 32);
    near(twFees({ kind_key: "yamato" }).freight, 38);
    near(twFees({ kind_key: "không-có" }).freight, 27);       // kênh lạ (bản lưu cũ) → kênh đầu
    assert.strictEqual(twFees({ kind_key: "hct", price: 5000 }).cod_fee, 0);          // đúng 5.000 NT$ là chưa vượt
    near(twFees({ kind_key: "hct", price: 5001 }).cod_fee, 50.01);
    assert.strictEqual(twFees({ kind_key: "yamato", price: 9000 }).cod_fee, 0);
    near(twFees({ kind_key: "yamato", price: 12000 }).cod_fee, 120);
    assert.strictEqual(twFees({ kind_key: "cvs", price: 20000 }).cod_fee, 0);         // cửa hàng tiện lợi: bảng giá không ghi phụ thu
    const f = twFees({ kind_key: "hct", price: 6000 });
    const r = M.computeMargin({ price: 6000, rate_vnd: 800, goods_vnd: 0, fees: f.fees, delivery_rate: 0.65, ads_vnd: 0 });
    near(r.success.cod_fee, 60);
    near(r.returned.cod_fee, 0);
    near(r.returned.total, (32 + 3) * 3860 / 800);
    // vùng đảo xa 10% đơn × 220 NT$ = 22 NT$, cộng vào cả đơn giao được lẫn đơn hoàn
    const remote = twFees({ remote_share: 0.1 });
    near(remote.remote_local, 22);
    near(remote.fees.ship, 130.275 + 22);
    // người dùng tự nhập một khoản phí đơn hoàn (NT$) thì cộng thẳng vào đơn hoàn
    near(twFees({ return_fee: 80 }).fees.return_ship, 80);
});

console.log("── Singapore: bảng giá hai chặng (sheet báo giá 3PL \"VẬN HÀNH CEO\", 23/12/2026) ──");
const sg = by("SG"), WS = sg.weight_fees, FSG = RULES.shipping_fees.SG;
// Một combo Singapore: cân (kg), giá bán (S$), loại hàng — tỷ giá theo luật (3.860đ/tệ, 20.000đ/S$) trừ khi truyền khác.
const sgFees = (o = {}) => M.weightMarketFees(WS, {
    weight_kg: 0.3, price: 59.9, kind_key: "thuong", freight_rate_vnd: WS.freight_rate_vnd, rate_vnd: sg.rate_vnd,
    return_fee: WS.return_fee, remote_share: 0, ...o,
});
const sgLeg = (f, label) => f.legs.find((l) => l.label === label);
t("Singapore đọc được bảng phí từ shipping_fees.SG: chặng đầu 2,8 / 3,5 tệ mỗi 0,1 kg + chặng cuối 28 tệ 2 kg đầu (+6 tệ / kg), gửi lẻ 3 tệ, thu hộ 4% tối thiểu 8 tệ, nhập kho hàng hoàn 3 tệ, thể tích ÷ 6000", () => {
    assert.ok(sg && !sg.planned);
    assert.strictEqual(sg.currency, "SGD");
    assert.deepStrictEqual([WS.step_kg, WS.kind_title], [0.1, "Loại hàng"]);
    assert.deepStrictEqual(WS.kinds, [["thuong", "Hàng thường", 2.8], ["dac_thu", "Hàng đặc thù", 3.5]].map(([key, label, firstLeg]) => ({
        key, label, cod_surcharge: null, legs: [
            { label: "Chặng đầu", step_kg: 0.1, base_kg: 0, base: 0, extra: firstLeg, heavy: null },
            { label: "Chặng cuối", step_kg: 1, base_kg: 2, base: 28, extra: 6, heavy: null },
        ],
    })));
    assert.deepStrictEqual([WS.parcel_fee, WS.parcel_fee_label], [FSG.single_parcel_fee, "Phí gửi lẻ"]);
    assert.deepStrictEqual([WS.cod_tiers, WS.cod_pct, WS.cod_min, WS.cod_on_return], [[], FSG.cod_fee.pct, FSG.cod_fee.min, false]);
    assert.deepStrictEqual([WS.return_fee, WS.return_fee_unit, WS.return_fee_label], [FSG.returns.return_inbound, "freight", "Phí nhập kho hàng hoàn"]);
    assert.deepStrictEqual([WS.remote_surcharge, WS.volumetric_divisor], [0, 6000]);          // bảng giá Singapore không có phụ thu vùng xa
    assert.ok(/Singapore/.test(sg.fee_note) && !/nhập phí bình quân/.test(sg.fee_note), sg.fee_note);
    assert.strictEqual(M.weightFeesFromShippingBlock({ ...FSG, last_leg: undefined }, "SGD", 3860), null);
    assert.strictEqual(M.weightFeesFromShippingBlock({ ...FSG, first_leg_per_100g: {} }, "SGD", 3860), null);
    // thiếu tên loại hàng → lấy mã làm tên
    assert.deepStrictEqual(M.weightFeesFromShippingBlock({ ...FSG, goods_kind_labels: undefined }, "SGD", 3860).kinds.map((k) => k.label), ["thuong", "dac_thu"]);
});
t("cước Singapore đúng bảng giá mà phần đối soát sao kê đang soát từng dòng phí (auditFeeLine: chặng cuối + chặng đầu + gửi lẻ) ở mọi cân", () => {
    for (const kg of [0.05, 0.1, 0.3, 0.31, 1, 1.95, 2, 2.01, 3.4, 7]) {
        const f = sgFees({ weight_kg: kg });
        const line = { tracking: "x", order_id: "y", kg, ship: sgLeg(f, "Chặng cuối").amount, first_leg: sgLeg(f, "Chặng đầu").amount, op: f.parcel_fee };
        assert.strictEqual(CM.auditFeeLine(line, FSG), null, `${kg} kg: ${JSON.stringify(CM.auditFeeLine(line, FSG))}`);
        near(f.freight, line.ship + line.first_leg);
        // phép soát có "răng": lệch một bậc 0,1 kg ở chặng đầu là bị bắt
        assert.ok(CM.auditFeeLine({ ...line, first_leg: line.first_leg + 2.8 }, FSG), `${kg} kg: dòng lệch phải bị bắt`);
    }
    // chặng đầu làm tròn LÊN từng 0,1 kg (tối thiểu 0,1 kg); chặng cuối đồng giá tới 2 kg, phần vượt làm tròn lên từng kg
    for (const [kg, first, last] of [[0, 2.8, 28], [0.05, 2.8, 28], [0.3, 8.4, 28], [0.31, 11.2, 28], [2, 56, 28], [2.01, 58.8, 34], [3.4, 95.2, 40]]) {
        const f = sgFees({ weight_kg: kg });
        near(sgLeg(f, "Chặng đầu").amount, first);
        near(sgLeg(f, "Chặng cuối").amount, last);
    }
    near(sgFees({ weight_kg: 0.1 + 0.2 }).steps, 3);          // 0,30000000000000004 không nhảy lên bậc 4
    near(sgFees({ weight_kg: 0.3 }).charged_kg, 0.3);
    near(sgLeg(sgFees({ weight_kg: 0.3 }), "Chặng cuối").charged_kg, 2);   // kiện 0,3 kg vẫn trả giá "2 kg đầu" của chặng cuối
});
t("một combo Singapore S$59,9, kiện 0,3 kg, hàng thường: cước 36,4 tệ + gửi lẻ 3 tệ; thu hộ 4% = S$2,396 CHỈ đơn giao được; đơn HOÀN = cước + gửi lẻ + nhập kho 3 tệ", () => {
    const f = sgFees();
    near(f.freight, 8.4 + 28);                                // chặng đầu 3 × 2,8 + chặng cuối 28
    near(f.freight_local, 36.4 * 3860 / 20000);               // S$7,0252
    near(f.parcel_local, 3 * 3860 / 20000);                   // S$0,579
    near(f.cod_fee, 0.04 * 59.9);                             // 4% × 310,4 tệ = 12,4 tệ — trên mức sàn 8 tệ
    assert.strictEqual(f.cod_at_min, false);
    near(f.cod_pct_fee, 0.04 * 59.9 * 20000 / 3860);
    near(f.return_local, 3 * 3860 / 20000);
    assert.deepStrictEqual([f.fees.ship_vat_pct, f.fees.cod_pct, f.fees.ship_on_return, f.fees.cod_on_return], [0, 0, true, false]);
    const r = M.computeMargin({ price: 59.9, rate_vnd: 20000, goods_vnd: 0, fees: f.fees, delivery_rate: 0.65, ads_vnd: 0 });
    near(r.success.total * 20000, 39.4 * 3860 + 0.04 * 59.9 * 20000, 1e-6);   // 152.084 + 47.920 = 200.004đ
    near(r.returned.total * 20000, (39.4 + 3) * 3860, 1e-6);                  // 163.664đ: cước + gửi lẻ + nhập kho hàng hoàn
    near(r.returned.cod_fee, 0);                              // thu hộ chỉ khi thu được tiền
    near(r.returned.return_ship, 0.579);
    // cùng cách tab Lãi lỗ ước một kiện Singapore chưa có sao kê (income-statement-sources.ts → partnerParcels):
    // chặng đầu × số bậc 0,1 kg + chặng cuối + gửi lẻ · thu hộ max(4% × COD quy tệ, 8 tệ) khi giao được · hoàn + nhập kho hàng hoàn
    const outboundRmb = FSG.first_leg_per_100g.thuong * Math.ceil(0.3 * 10 - 1e-9) + FSG.last_leg.first_2kg + FSG.single_parcel_fee;
    const codRmb = Math.max(FSG.cod_fee.pct * (59.9 * 20000 / RULES.cost_rate_rmb_vnd), FSG.cod_fee.min);
    near(r.success.total * 20000, (outboundRmb + codRmb) * RULES.cost_rate_rmb_vnd, 1e-6);
    near(r.returned.total * 20000, (outboundRmb + FSG.returns.return_inbound) * RULES.cost_rate_rmb_vnd, 1e-6);
});
t("Singapore: đơn rẻ chạm mức thu hộ tối thiểu 8 tệ; hàng đặc thù chặng đầu 3,5 tệ / 0,1 kg; đổi tỷ giá trên trang thì phí tệ quy lại, phần 4% đứng yên", () => {
    const cheap = sgFees({ price: 30 });                      // 4% × S$30 = S$1,2 = 6,2 tệ < 8 tệ
    assert.strictEqual(cheap.cod_at_min, true);
    near(cheap.cod_pct_fee, 8);
    near(cheap.cod_fee, 8 * 3860 / 20000);                    // S$1,544
    near(sgFees({ price: 0 }).cod_pct_fee, 8);                // chưa nhập giá: tạm lấy mức sàn
    near(sgFees({ kind_key: "dac_thu" }).freight, 3 * 3.5 + 28);
    near(sgFees({ kind_key: "không-có" }).freight, 36.4);     // loại lạ → loại đầu
    near(sgFees({ weight_kg: 2.4 }).freight, 24 * 2.8 + 28 + 6);
    const f = sgFees({ freight_rate_vnd: 3900, rate_vnd: 19500, return_fee: 5 });
    near(f.freight_local, 36.4 * 3900 / 19500);
    near(f.fees.packing, 3 * 3900 / 19500);
    near(f.fees.return_ship, 5 * 3900 / 19500);               // phí đơn hoàn của Singapore nhập bằng TỆ
    near(f.cod_fee, 0.04 * 59.9, 1e-9);
    const noRate = sgFees({ rate_vnd: 0 });                   // chưa có tỷ giá S$: không chia 0
    assert.deepStrictEqual([noRate.fees.ship, noRate.fees.packing, noRate.fees.cod_flat, noRate.fees.return_ship], [0, 0, 0, 0]);
    for (const v of Object.values(sgFees({ freight_rate_vnd: 0 }).fees)) if (typeof v === "number") assert.ok(Number.isFinite(v));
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
