/**
 * Luật nhận diện người — 6 marketer của đội Đài Loan.
 *
 * Đây là chỗ dễ sai nhất mà không ai phát hiện: gán nhầm người thì số vẫn cộng
 * đủ, báo cáo vẫn ra, chỉ có tiền chạy sang ô của người khác. Nên test ở đây
 * bám vào những cái bẫy thật:
 *   • Chữ HOA tiếng Việt VẪN GIỮ DẤU — "THẮNG" không chứa "THANG"
 *   • "ANH" nằm trong rất nhiều tên Việt, không được dùng làm mồi bắt Sỹ Anh
 *   • Tên này không được nuốt tên kia khi là chuỗi con
 */
const assert = require("assert");
const R = require("../.test-build/rules.js");

let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log("  ✓", name); };

const ROSTER = ["Loc", "SAnh", "Thai", "Thuong", "Quynh", "Thang", "Huong", "Chinh", "Tuan", "Lam"];
// Ba người chạy mới (Sỹ Anh chốt 13/12/2026) CHƯA có luật tag POS: đơn Đài / Việt Nam trên POS không gắn tên nhân
// viên, đơn về đúng người nhờ mã quảng cáo / UTM → tên camp. Khai 'HUONG' / 'TUAN' trần là vơ nhầm Thương, Hương, Tuấn.
const NO_POS_TAG = ["Huong", "Chinh", "Tuan"];
const ROSTER_POS = ROSTER.filter((k) => !NO_POS_TAG.includes(k));

console.log("── Danh sách đội ──");
t("đúng 10 marketer — Hường, Chinh, Tuân thêm 13/12/2026, Lam 28/12/2026", () => {
    assert.deepStrictEqual(Object.keys(R.RULES.marketers), ROSTER);
});
t("Thương có mặt ở cả marketer và sale", () => {
    assert.ok(R.RULES.marketers.Thuong, "thiếu ở marketers");
    assert.ok(R.SALES.Thuong, "thiếu ở sales");
});
t("tên hiển thị giữ nguyên dấu tiếng Việt", () => {
    assert.strictEqual(R.DISPLAY.Loc, "Lộc");
    assert.strictEqual(R.DISPLAY.Thuong, "Thương");
    assert.strictEqual(R.DISPLAY.Thang, "Thắng");
});

console.log("── Tag POS → marketer ──");
const pos = (s) => R.normPosMarketer(s);
t("tên có dấu bắt đúng", () => {
    assert.strictEqual(pos("Hồ Sỹ Lộc"), "Loc");
    assert.strictEqual(pos("Nguyễn Thái"), "Thai");
    assert.strictEqual(pos("Trần Thương"), "Thuong");
    assert.strictEqual(pos("Lê Quỳnh"), "Quynh");
    assert.strictEqual(pos("Phạm Thắng"), "Thang");
});
t("tên KHÔNG dấu cũng bắt đúng", () => {
    assert.strictEqual(pos("Ho Sy Loc"), "Loc");
    assert.strictEqual(pos("Nguyen Thai"), "Thai");
    assert.strictEqual(pos("Tran Thuong"), "Thuong");
    assert.strictEqual(pos("Le Quynh"), "Quynh");
    assert.strictEqual(pos("Pham Thang"), "Thang");
});
t("Sỹ Anh bắt được cả ba cách viết", () => {
    assert.strictEqual(pos("Hồ Sỹ Anh"), "SAnh");
    assert.strictEqual(pos("Ho Sy Anh"), "SAnh");
    assert.strictEqual(pos("S.Anh"), "SAnh");
});
t("tên tài khoản POS shop TAIWAN SỸ ANH (Sỹ Anh xác nhận 15/09/2026)", () => {
    // Tài khoản POS không mang tên thật — thiếu luật là đơn rơi về chủ campaign hoặc "(không gán)".
    assert.strictEqual(pos("Chun Ho"), "Loc");
    assert.strictEqual(pos("Thanh Ngô Thanh"), "Thai");
    assert.strictEqual(pos("Linh Thy Hoang"), "Thang");
    assert.strictEqual(pos("Thương Thương"), "Thuong");
});
t("BẪY: tên khác có chữ 'Anh' KHÔNG được rơi vào Sỹ Anh", () => {
    // Nếu luật dùng 'ANH' trần thì mấy tên này bị vơ hết về Sỹ Anh.
    for (const name of ["Nguyễn Thanh", "Trần Ánh", "Lê Anh Tuấn", "Vũ Ngọc Anh"]) {
        assert.notStrictEqual(pos(name), "SAnh", `"${name}" bị nhận nhầm là Sỹ Anh`);
    }
});
t("BẪY: 'THẮNG' viết hoa vẫn còn dấu nên phải khai riêng bản không dấu", () => {
    assert.strictEqual("Thắng".toUpperCase().includes("THANG"), false);
    assert.strictEqual(pos("Thắng"), "Thang");   // bản có dấu
    assert.strictEqual(pos("Thang"), "Thang");   // bản không dấu
});
t("không ai trong đội nuốt tên người khác", () => {
    const seen = new Map();
    for (const key of ROSTER_POS) {
        const name = R.RULES.marketers[key].display;
        const got = pos(name);
        assert.strictEqual(got, key, `"${name}" ra "${got}" thay vì "${key}"`);
        seen.set(name, got);
    }
    assert.strictEqual(new Set(seen.values()).size, ROSTER_POS.length);
});
t("BẪY: người chạy mới chưa có luật tag POS — không vơ nhầm Thương / Hương / Tuấn", () => {
    for (const key of NO_POS_TAG) assert.strictEqual(pos(R.RULES.marketers[key].display), null, `${key} đã có luật tag POS — bỏ khỏi NO_POS_TAG`);
    assert.strictEqual(pos("Tran Thuong"), "Thuong");        // 'THUONG' chứa 'HUONG'
    assert.strictEqual(pos("Nguyen Thi Huong"), null);       // Hương ≠ Hường
    assert.strictEqual(pos("Le Anh Tuan"), null);            // Tuấn ≠ Tuân
});
t("người lạ → null, không gán bừa", () => {
    assert.strictEqual(pos("Người Lạ Hoắc"), null);
    assert.strictEqual(pos(""), null);
    assert.strictEqual(pos(null), null);
});

console.log("── Tên campaign → marketer ──");
t("campaign đúng quy ước tách được người", () => {
    const [mkt, key] = R.parseCampaign("Taiwan / Lộc / Vòng tay / 123456");
    assert.strictEqual(mkt, "Taiwan");
    assert.strictEqual(key, "Loc");
});
t("segment không dấu vẫn ra đúng người", () => {
    assert.strictEqual(R.parseCampaign("TAIWAN / Thuong / SP / 1")[1], "Thuong");
    assert.strictEqual(R.parseCampaign("TAIWAN / S.Anh / SP / 1")[1], "SAnh");
});
t("campaign lạc quy ước → không đoán MARKETER, nhưng thị trường mặc định là Đài", () => {
    // Chỉ có MỘT thị trường nên tên campaign không cần ghi — suy ra từ cấu hình,
    // không phải đoán. Còn marketer thì tuyệt đối không đoán.
    assert.deepStrictEqual(R.parseCampaign("Camp linh tinh khong theo mau"), ["Taiwan", null]);
});

console.log("── Thị trường ──");
t("bảy thị trường đang bán — Nhật mở 08/10/2026, Việt Nam nối shop 11/11/2026, UAE LDP 27/11/2026, Saudi 01/12/2026", () => {
    assert.deepStrictEqual(Object.keys(R.RULES.markets), ["Taiwan", "Singapore", "UAE", "Japan", "Vietnam", "UAELDP", "Saudi"]);
    const activeMarkets = Object.entries(R.RULES.markets).filter(([, v]) => v.status === "active").map(([k]) => k);
    assert.deepStrictEqual(activeMarkets, ["Taiwan", "Singapore", "UAE", "Japan", "Vietnam", "UAELDP", "Saudi"]);
    assert.strictEqual(R.RULES.markets.Vietnam.shop_id, "1329125435");
    assert.strictEqual(R.posMoneyDivisor("VN"), 1);
    assert.strictEqual(R.EXCHANGE_RATES.Vietnam, 1);
    assert.strictEqual(R.RULES.markets.Japan.shop_id, "1022115860");
    assert.strictEqual(R.posMoneyDivisor("JP"), 1);
});
t("VN chỉ là nước khi ở Ô ĐẦU — ô khác là tệp khách người Việt ở Đài (11/11/2026)", () => {
    assert.deepStrictEqual(R.campaignMarket("VN/THÁI/VN/VẠN THỌ / Hạt Giống Nông Nghiệp F1/10-11"), { market: "Vietnam", source: "o_dau" });
    assert.deepStrictEqual(R.parseCampaign("VN/THÁI/HOA VẠN THỌ/Kho Hạt Giống Việt/04-11"), ["Vietnam", "Thai"]);
    assert.strictEqual(R.campaignMarket("TW/THUONG/VN/TEST/Trang Sức Vàng Thái/14-09").market, "Taiwan");
    assert.deepStrictEqual(R.campaignMarket("THUONG/VN/042/Trang/1-9"), { market: "Taiwan", source: "mac_dinh" });
    assert.strictEqual(R.parseAudience("TW/THUONG/VN/042/Trang/1-9"), "VN");
});
t("UAE LDP (27/11/2026): shop landing page là thị trường RIÊNG — mã ô đầu UAELDP, 'UAE' trần vẫn là UAE chat", () => {
    const m = R.RULES.markets.UAELDP;
    assert.strictEqual(m.shop_label, "AEL");
    assert.strictEqual(m.shop_id, "101122738");
    assert.notStrictEqual(m.shop_id, R.RULES.markets.UAE.shop_id);
    // Đo 27/11/2026: cod 9900 = 99 AED (đúng giá landing) → chia 100, 7.000đ/AED như UAE.
    assert.strictEqual(R.posMoneyDivisor("AEL"), 100);
    assert.strictEqual(R.posMoneyDivisor("UAELDP"), 100);
    assert.strictEqual(R.EXCHANGE_RATES.UAELDP, 7000);
    assert.strictEqual(R.SHOP2MKT.AEL, "UAELDP");
    // Mọi nhãn shop trong kho phải ra được tỷ giá của nước mình — thiếu là doanh số 0đ.
    for (const [ma, nuoc] of Object.entries(R.SHOP2MKT)) assert.ok(nuoc in R.EXCHANGE_RATES, ma);
    assert.deepStrictEqual(R.SHOP_POS.find((s) => s.label === "AEL"),
        { name: "UAELDP", label: "AEL", shop_id: "101122738", api_url: R.POS_API_URL, bien_key: "TALPHA_POSCAKE_AEL_KEY" });
    assert.deepStrictEqual(R.campaignMarket("UAELDP/THÁI/PHI/VÒNG THÁNH GIÁ/Elzaria Jewelry/26-11"), { market: "UAELDP", source: "o_dau" });
    assert.deepStrictEqual(R.parseCampaign("uaeldp/THÁI/PHI/NHẪN UAE/Elzaria Jewelry/24-11 01"), ["UAELDP", "Thai"]);
    assert.strictEqual(R.campaignMarket("LDPUAE/THAI/x").market, "UAELDP");
    assert.strictEqual(R.campaignMarket("AELDP/THAI/x").market, "UAELDP");
    // Camp chưa đổi tên vẫn là UAE chat-sale — máy không đoán landing hay chat từ tên.
    assert.deepStrictEqual(R.campaignMarket("UAE/THÁI/PHI/VÒNG THÁNH GIÁ/Elzaria Jewelry/26-11"), { market: "UAE", source: "o_dau" });
    assert.strictEqual(R.campaignMarket("AE/LOC/x").market, "UAE");
    // Cách viết tự nhiên có dấu cách / gạch nối cũng nhận — so NGUYÊN Ô nên không lẫn với "UAE" trần.
    assert.deepStrictEqual(R.campaignMarket("UAE LDP/THÁI/PHI/SET 9/Elzaria Jewelry/27-11"), { market: "UAELDP", source: "o_dau" });
    assert.deepStrictEqual(R.parseCampaign("uae-ldp/THAI/PHI/SET 9/Elzaria Jewelry/27-11"), ["UAELDP", "Thai"]);
    assert.strictEqual(R.campaignMarket("UAE /THÁI/x").market, "UAE");              // ô "UAE" có dấu cách thừa vẫn là UAE
    assert.strictEqual(R.campaignMarket("TW/THAI/PHI/UAE LDP/Trang/1-12").market, "Taiwan");   // ô trái nhất thắng
    assert.ok(R.RULES.test_campaign.exempt_markets.includes("UAELDP"));
});
t("Saudi (01/12/2026): shop D&T × landing page là thị trường thứ bảy — mã ô đầu SAUDI / KSA / SA, tiền SAR ÷100", () => {
    const m = R.RULES.markets.Saudi;
    assert.strictEqual(m.shop_label, "SA");
    assert.strictEqual(m.shop_id, "1022150309");
    assert.strictEqual(m.owner, "SAnh");
    // Đo 01/12/2026 trên đơn thật đầu tiên: cod 14900 = 149 SAR → chia 100; 7.025đ/SAR (tỷ giá bảng D&T 28/11/2026).
    assert.strictEqual(R.posMoneyDivisor("SA"), 100);
    assert.strictEqual(R.posMoneyDivisor("Saudi"), 100);
    assert.strictEqual(R.EXCHANGE_RATES.Saudi, 7025);
    assert.strictEqual(R.SHOP2MKT.SA, "Saudi");
    assert.deepStrictEqual(R.SHOP_POS.find((s) => s.label === "SA"),
        { name: "Saudi", label: "SA", shop_id: "1022150309", api_url: R.POS_API_URL, bien_key: "TALPHA_POSCAKE_SA_KEY" });
    // Camp thật đang chạy — trước khi khai mã Saudi, tiền ads của nó rơi về Đài Loan (mặc định).
    const camp = "SAUDI/S.ANH/PHI/VÒNG THÁNH GIÁ 1/Zahra Gold Jewelry/1-12";
    assert.deepStrictEqual(R.campaignMarket(camp), { market: "Saudi", source: "o_dau" });
    assert.deepStrictEqual(R.parseCampaign(camp), ["Saudi", "SAnh"]);
    assert.strictEqual(R.parseAudience(camp), "PHI");
    assert.strictEqual(R.campaignMarket("KSA/THAI/x").market, "Saudi");
    assert.strictEqual(R.campaignMarket("sa/thai/x").market, "Saudi");
    // So NGUYÊN Ô: tên page có chữ Saudi không kéo camp nước khác về đây; ô trái nhất thắng.
    assert.strictEqual(R.campaignMarket("TW/THAI/PHI/Jewelry Saudi Store UAE/1-12").market, "Taiwan");
    assert.strictEqual(R.campaignMarket("UAE/THÁI/PHI/SAUDI/Trang/1-12").market, "UAE");
    assert.deepStrictEqual(R.campaignMarket("S.ANH/PHI/x"), { market: "Taiwan", source: "mac_dinh" });   // "S.ANH" không phải mã SA
    assert.ok(R.RULES.test_campaign.exempt_markets.includes("Saudi"));
    // Bảng phí D&T Saudi là bảng RIÊNG (không mượn UAE): ship có VAT, thu hộ cố định, đơn hoàn mất phí chiều về.
    const f = R.RULES.shipping_fees.SA;
    assert.strictEqual(f.currency, "SAR");
    assert.deepStrictEqual([f.delivered_ship_fee, f.ship_vat_pct, f.cod_fee_flat, f.cod_fee_pct, f.return_ship_fee], [18, 0.1, 3, 0, 6]);
    assert.deepStrictEqual(f.fulfillment_fee_tiers.map((x) => x.fee), [5, 4, 3]);
});
t("camp landing của nước ĐÃ có shop: ô đầu '<NƯỚC> LDP' là chính nước đó (07/12/2026) — trước đó rơi về Đài", () => {
    // Tên camp thật chạy 06/12/2026: 6,49tr tiền ads Nhật + Sing nằm ở dòng Đài, Nhật 47 đơn mà ads 0đ.
    const jp = "JAPAN LDP/THƯƠNG/PHI/THÁNH GIÁ 2/Luxeora Gold Jewelry/5-12";
    assert.deepStrictEqual(R.campaignMarket(jp), { market: "Japan", source: "o_dau" });
    assert.deepStrictEqual(R.parseCampaign(jp), ["Japan", "Thuong"]);
    assert.deepStrictEqual(R.parseCampaign("SING LDP/THƯƠNG/PHI/THÁNH GIÁ 2/Luxeora Gold Jewelry/6-12"), ["Singapore", "Thuong"]);
    assert.deepStrictEqual(R.parseCampaign("SAUDI LDP/S.ANH/PHI/VÒNG THÁNH GIÁ 1/Zahra Gold Jewelry/1-12"), ["Saudi", "SAnh"]);
    assert.strictEqual(R.campaignMarket("jp ldp/thuong/x").market, "Japan");
    assert.strictEqual(R.campaignMarket("SGP LDP/THAI/x").market, "Singapore");
    assert.deepStrictEqual(R.campaignMarket("TW LDP/S.ANH/x"), { market: "Taiwan", source: "o_dau" });
    // UAE là nước duy nhất landing có shop POS riêng → vẫn là thị trường riêng.
    assert.strictEqual(R.campaignMarket("UAE LDP/THÁI/PHI/SET 9/Noura Gold UAE/02-12").market, "UAELDP");
    // Sổ đơn: đơn landing không tag, UTM mang tên camp → hiện người ghi ở camp (trước đó tên camp "không ghi nước" nên bỏ qua).
    assert.strictEqual(R.posOrderMarketerDisplay(null, [null, null], jp, {}), "Thương");
});
t("UAE LDP mượn bảng phí D&T, giá vốn, cấu hình vận đơn của UAE (same_as) — không chép hai bản", () => {
    const fees = R.RULES.shipping_fees;
    assert.strictEqual(fees.AEL.partner, "D&T Fulfillment");
    assert.deepStrictEqual(fees.AEL.fulfillment_fee_tiers, fees.AE.fulfillment_fee_tiers);
    assert.strictEqual(fees.AEL.delivered_ship_fee, fees.AE.delivered_ship_fee);
    assert.strictEqual(fees.AEL.cod_fee_pct, fees.AE.cod_fee_pct);
    const cost = (m) => Object.fromEntries(Object.entries(R.RULES.markets[m].product_costs_vnd).filter(([k]) => !k.startsWith("_")));
    assert.deepStrictEqual(cost("UAELDP"), cost("UAE"));
    // Ba món shop LDP đang bán (đo 27/11/2026) đều có giá theo mã vạch.
    const barcodes = Object.values(cost("UAELDP")).map((v) => v.barcode);
    for (const b of ["1-1", "4-1", "9-1"]) assert.ok(barcodes.includes(b), b);
});
t("Sổ đơn nước đọc POS: không tag thì gán người theo quảng cáo, rồi tên camp ở UTM (đơn landing page)", () => {
    const owner = R.buildAdidOwner([
        { ad_id: "52513604828001", campaign_name: "UAELDP/THÁI/PHI/VÒNG THÁNH GIÁ/Elzaria Jewelry/26-11" },
        { ad_id: "52513604827801", campaign_name: "UAELDP/THÁI/PHI/VÒNG THÁNH GIÁ/Elzaria Jewelry/26-11" },   // mã nhóm quảng cáo
        { ad_id: "120255440789130450", campaign_name: "VN/S.ANH/VN/HOA CÁT TƯỜNG/Tổng Kho Hạt Giống/15-11" },
    ]);
    const f = R.posOrderMarketerDisplay;
    // 23/12/2026 — mã quảng cáo của đơn thắng tag POS (tag = người thao tác đơn); đơn không có mã mới theo tag.
    assert.strictEqual(f("Thái Ngô Xuân", ["120255440789130450"], "VN/S.ANH/VN/x/y/1-1", owner), "Sỹ Anh");
    assert.strictEqual(f("Thái Ngô Xuân", [null, ""], null, owner), "Thái");
    assert.strictEqual(f("Thái Ngô Xuân", ["999"], "VN/S.ANH/VN/x/y/1-1", owner), "Sỹ Anh");   // tên camp ở UTM cũng thắng tag
    // Không tag (view trả 'unknown'): chủ quảng cáo theo mã — mã quảng cáo trước, mã nhóm sau.
    assert.strictEqual(f("unknown", ["52513604828001", null], null, owner), "Thái");
    assert.strictEqual(f("unknown", [null, "52513604827801"], null, owner), "Thái");
    assert.strictEqual(f(null, ["120255440789130450"], "khong-phai-ten-camp", owner), "Sỹ Anh");
    // Mã không tra ra chủ (TKQC token không đọc được): đọc ô marketer trong tên camp ghi ở UTM — tên đúng chuẩn mới tin.
    assert.strictEqual(f("unknown", ["999"], "UAE/THÁI/PHI/NHẪN UAE/Elzaria Jewelry/24-11 01", owner), "Thái");
    assert.strictEqual(f("unknown", [], "THÁI/PHI/NHẪN", owner), null);             // ô đầu không phải nước → không đoán
    assert.strictEqual(f("unknown", [], "52513604828201", owner), null);            // utm_campaign là mã số
    assert.strictEqual(f("", [undefined, ""], "", owner), null);
});
t("đơn có mã quảng cáo → chủ camp, không có mã mới theo tag POS (Sỹ Anh chốt 23/12/2026)", () => {
    const ads = [
        { ad_id: "120200000000001", campaign_name: "SAUDI LDP/S.ANH/PHI/VÒNG THÁNH GIÁ 1/Zahra Gold Jewelry/1-12" },
        { ad_id: "120200000000002", campaign_name: "UAE/LỘC/PHI/NHẪN/Elzaria Jewelry/1-12" },
        { ad_id: "120200000000003", campaign_name: "SAUDI LDP/NGUOIMOI/PHI/SET 30/Wellora Health Store/15-12" },
    ];
    const owner = R.buildAdidOwner(ads), adidMarket = R.buildAdidMarket(ads);
    assert.deepStrictEqual(adidMarket, { "120200000000001": "Saudi", "120200000000002": "UAE", "120200000000003": "Saudi" });
    const saudi = { market: "Saudi", adidMarket };
    // Ca thật tháng 12/2026: 39 đơn Saudi từ camp của Sỹ Anh mang tag 'Tô Lâm' (tài khoản người chốt đơn = Lộc).
    assert.deepStrictEqual(R.attributeOrder("Tô Lâm", "120200000000001", owner, saudi), { key: "SAnh", source: "ad_id" });
    // Sale tự lên đơn, không mã quảng cáo → tag POS vẫn là căn cứ.
    assert.deepStrictEqual(R.attributeOrder("Tô Lâm", null, owner, saudi), { key: "Loc", source: "pos_tag" });
    // Mã trỏ về camp nước KHÁC với shop của đơn → coi như không có mã.
    assert.deepStrictEqual(R.attributeOrder("Sỹ Anh Hồ", "120200000000002", owner, saudi), { key: "SAnh", source: "pos_tag" });
    assert.deepStrictEqual(R.attributeOrder(null, "120200000000002", owner, saudi), { key: R.UNASSIGNED, source: "unassigned" });
    // Ô người chạy của camp chưa khai → mã không ra người: có tag thì theo tag, không thì "(không gán)".
    assert.deepStrictEqual(R.attributeOrder("Tô Lâm", "120200000000003", owner, saudi), { key: "Loc", source: "pos_tag" });
    assert.deepStrictEqual(R.attributeOrder("unknown", "120200000000003", owner, saudi), { key: R.UNASSIGNED, source: "unassigned" });
    // Nhãn Sổ đơn cùng thứ tự; tên camp ở UTM của nước khác không được tính.
    const f = R.posOrderMarketerDisplay;
    assert.strictEqual(f("Tô Lâm", ["120200000000001", null], null, owner, saudi), "Sỹ Anh");
    assert.strictEqual(f("Tô Lâm", ["120200000000002", null], "UAE/THÁI/PHI/NHẪN UAE/Elzaria Jewelry/24-11 01", owner, saudi), "Lộc");
    assert.strictEqual(f(null, [], "SAUDI LDP/S.ANH/PHI/x/y/1-12", owner, saudi), "Sỹ Anh");
});
t("người đã ngừng chạy → số về người cầm nước; lấn nước chỉ còn áp tới hết 30/11/2026 (≡ credited_marketer)", () => {
    const c = R.creditedMarketer;
    assert.strictEqual(c("Thuong", "Japan", "2026-12-06"), "SAnh");
    assert.strictEqual(c("Thuong", "Singapore", "2026-12-06"), "Thai");
    assert.strictEqual(c("Thuong", "UAE", "2026-11-03"), "Loc");
    assert.strictEqual(c("Thuong", "Taiwan", "2026-09-30"), "Thuong");
    assert.strictEqual(c("Thuong", "Singapore", "2026-09-30"), "Thai");      // lấn nước (luật cũ) vẫn như cũ
    assert.strictEqual(c("Thuong", "Taiwan"), "SAnh");                       // không ngày = số hiện tại
    assert.strictEqual(c("Thuong", "Vietnam", "2026-12-06"), "Thuong");      // nước chưa có người cầm → giữ tên
    for (const [nv, mkt] of [["Loc", "Taiwan"], ["Thai", "UAE"], ["SAnh", "Singapore"], ["Huong", "Saudi"]]) {
        assert.strictEqual(c(nv, mkt, "2026-12-01"), nv);
        assert.strictEqual(c(nv, mkt), nv);
    }
    assert.strictEqual(c("Loc", "Taiwan", "2026-11-30"), "SAnh");
    assert.strictEqual(c("Thai", "UAE", "2026-11-30"), "Loc");
    assert.strictEqual(c("Loc", "UAE", "2026-11-30"), "Loc");
    assert.strictEqual(c(R.UNASSIGNED, "Taiwan", "2026-11-30"), R.UNASSIGNED);
    assert.strictEqual(c("Loc", "UAE", "2026-11-30T17:00:00Z"), "Loc");     // nhận cả chuỗi ngày giờ
});
t("camp JP/… tính về Nhật, không rơi về Đài", () => {
    assert.deepStrictEqual(R.campaignMarket("JP/THANG/PHI/002-ATTL/Lucky Charm JP/08-10"), { market: "Japan", source: "o_dau" });
    assert.strictEqual(R.campaignMarket("TW/THƯƠNG/PHI/042/Japan Prime Leather/6-10").market, "Taiwan");
});
t("mỗi nước có shop thì có mốc ngày tính đơn hợp lệ", () => {
    for (const [marketKey, v] of Object.entries(R.RULES.markets)) {
        if (v.orders_from == null) continue;
        assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(v.orders_from), `${marketKey}: orders_from phải dạng YYYY-MM-DD`);
    }
    // Singapore có 54 đơn là bản sao đơn Đài tạo trước 14/09 — mốc này là thứ chặn đếm hai lần.
    assert.strictEqual(R.RULES.markets.Singapore.orders_from, "2026-09-14");
});
t("nước đang bán hoặc đã tắt phải khai đủ shop, tỷ giá, số chia", () => {
    for (const [marketKey, v] of Object.entries(R.RULES.markets)) {
        assert.ok(["active", "upcoming", "disabled"].includes(v.status || "active"), `${marketKey}: status lạ ${v.status}`);
        // Nước đã tắt: đơn cũ vẫn trong báo cáo, cần tỷ giá + số chia như lúc còn bán.
        if (v.status !== "active" && v.status !== "disabled") continue;
        assert.ok(String(v.shop_id || "").trim(), `${marketKey}: thiếu shop_id`);
        assert.ok(v.rate_vnd > 0, `${marketKey}: thiếu tỷ giá`);
        assert.ok(Number.isInteger(v.pos_money_divisor) && v.pos_money_divisor > 0, `${marketKey}: thiếu số chia`);
    }
});
t("số chia của Đài là 1, không phải 100", () => {
    assert.strictEqual(R.RULES.markets.Taiwan.pos_money_divisor, 1);
});

console.log("── Gán sale ──");
t("chưa khai luật nào thì trả null, KHÔNG đoán bừa", () => {
    assert.strictEqual(R.resolveSale({ order_uid: "TW-1", page_id: "999", tags: "Thương" }), null);
});
t("gán tay theo order_uid được ưu tiên cao nhất, kể cả hơn người bán POS", () => {
    const sa = R.RULES.sale_assignment;
    sa.manual["TW-42"] = "Thuong";
    assert.strictEqual(R.resolveSale({ order_uid: "TW-42", seller_name: "Ai Đó" }), "Thuong");
    delete sa.manual["TW-42"];
});
t("người bán trên POS khớp tên trong `sales`, không phân biệt dấu/hoa thường", () => {
    assert.strictEqual(R.resolveSale({ order_uid: "TW-7", seller_name: "Thương" }), "Thuong");
    assert.strictEqual(R.resolveSale({ order_uid: "TW-7", seller_name: "thuong" }), "Thuong");
});
t("người bán POS chưa khai trong `sales` thì giữ nguyên tên POS", () => {
    assert.strictEqual(R.resolveSale({ order_uid: "TW-8", seller_name: "  Minh Anh " }), "Minh Anh");
});
t("đơn POS chưa gán người bán thì vẫn trả null", () => {
    assert.strictEqual(R.resolveSale({ order_uid: "TW-9", seller_name: "" }), null);
});

console.log("── Tên gọi khác ──");
t("Lâm là Lộc — tên xuất hiện NHIỀU NHẤT trong file đối tác", () => {
    // Sỹ Anh xác nhận 07/09/2026. Không khai thì 35 đơn của Lộc rơi vào ô trống.
    assert.strictEqual(pos("Lâm"), "Loc");
    assert.strictEqual(pos("Nguyễn Văn Lâm"), "Loc");
    assert.strictEqual(pos("Tô Lâm"), "Loc");
    assert.strictEqual(pos("To Lam"), "Loc");
});
t("LAM không dấu là người KHÁC (Sỹ Anh chốt 28/12/2026 'Tách LAM riêng')", () => {
    assert.strictEqual(pos("Lam Nguyen"), "Lam");
    assert.deepStrictEqual(R.parseCampaign("UAE LDP/LAM/PHI/Magnesium 12 In 1 Complex/Jamal Care/26-12"), ["UAELDP", "Lam"]);
    assert.deepStrictEqual(R.parseCampaign("SAUDI/LOC/Malabar JWR Shop/25-12/Birstone"), ["Saudi", "Loc"]);
    assert.strictEqual(R.scanCampaignMarketer("UAE LDP/LAM/PHI/Corn Soup/Jamal Care/25-12"), "Lam");
    assert.strictEqual(R.scanCampaignMarketer("LADI/SAUDI/LOC/Jewelry - 04/Riyadh Jewelry Shop/25-12/Birstone"), "Loc");
});
t("khai tên gọi khác không làm hỏng người khác", () => {
    for (const key of ROSTER_POS) {
        assert.strictEqual(pos(R.RULES.marketers[key].display), key);
    }
});
t("campaign ghi Lâm cũng về Lộc", () => {
    assert.strictEqual(R.parseCampaign("TAIWAN / Lâm / SP / 1")[1], "Loc");
});

console.log("── Người chạy mới: Hường, Chinh, Tuân (13/12/2026) ──");
t("camp thật của ba người ra đúng nước + đúng người (trước đó vòng báo cáo bỏ hẳn 4,27tr tiền ads tháng 12)", () => {
    assert.deepStrictEqual(R.parseCampaign("TAIWAN LDP/HƯỜNG/PHI/VÒNG CỎ 4 LÁ/Velmora Jewels/11-12"), ["Taiwan", "Huong"]);
    assert.deepStrictEqual(R.parseCampaign("VN LDP/CHINH/PHI/HẠT GIỐNG/Kho Hạt Giống Việt/08-12"), ["Vietnam", "Chinh"]);
    assert.deepStrictEqual(R.parseCampaign("TW/TUÂN/PHI/VÒNG TAY/Trang/04-12"), ["Taiwan", "Tuan"]);
    assert.strictEqual(R.normCampMarketer("Huong"), "Huong");
    assert.strictEqual(R.normCampMarketer("tuan"), "Tuan");
});
t("camp tin nhắn: ô đầu '<NƯỚC> MESS' là chính nước đó (19/12/2026) — trước đó rơi về Đài", () => {
    assert.deepStrictEqual(R.parseCampaign("UAE MESS/TUÂN/PHI/BIRTHSTONE 3/Birthstone Story UAE/18-12"), ["UAE", "Tuan"]);
    assert.deepStrictEqual(R.parseCampaign("SINGAPORE MESS/HƯỜNG/PHI/VÒNG CỎ 4 LÁ/Velmora Jewels SGP/18-12"), ["Singapore", "Huong"]);
    assert.deepStrictEqual(R.parseCampaign("JAPAN MESS/HƯỜNG/PHI/VÒNG CỎ 4 LÁ/Lumi Jewels/16-12"), ["Japan", "Huong"]);
    assert.deepStrictEqual(R.campaignMarket("TAIWAN MESS/HƯỜNG/PHI/VÒNG CỎ 4 LÁ/Velmora Jewels/15-12"), { market: "Taiwan", source: "o_dau" });
    assert.strictEqual(R.campaignMarket("KSA MESS/S.ANH/x").market, "Saudi");
});
t("'VN LDP' ở ô đầu là Việt Nam — không rơi về Đài (mặc định)", () => {
    assert.deepStrictEqual(R.campaignMarket("VN LDP/CHINH/PHI/HẠT GIỐNG/Kho Hạt Giống Việt/08-12"), { market: "Vietnam", source: "o_dau" });
    assert.strictEqual(R.campaignMarket("VN-LDP/CHINH/x").market, "Vietnam");
    assert.strictEqual(R.campaignMarket("VIỆT NAM LDP/CHINH/x").market, "Vietnam");
});
t("BẪY: ô người chạy so NGUYÊN Ô — Thương không thành Hường, người cũ giữ nguyên", () => {
    assert.strictEqual(R.normCampMarketer("THUONG"), "Thuong");
    assert.strictEqual(R.normCampMarketer("THƯƠNG"), "Thuong");
    assert.strictEqual(R.parseCampaign("JAPAN LDP/THƯƠNG/PHI/VÒNG TRÁI/Luxeora Gold Jewelry/5-12")[1], "Thuong");
    assert.strictEqual(R.scanCampaignMarketer("TW/THUONG/VN/TEST/Trang Sức Vàng Thái/14-09"), "Thai");   // y như trước: luật quét lấy người khớp đầu tiên
    assert.strictEqual(R.scanCampaignMarketer("JAPAN LDP/THƯƠNG/PHI/VÒNG TRÁI/x/5-12"), "Thuong");
    assert.strictEqual(R.scanCampaignMarketer("TAIWAN LDP/HƯỜNG/PHI/VÒNG CỎ 4 LÁ/Velmora Jewels/11-12"), "Huong");
    assert.strictEqual(R.scanCampaignMarketer("VN LDP/CHINH/PHI/x/08-12"), "Chinh");
    assert.strictEqual(R.scanCampaignMarketer("TW/TUÂN/PHI/x/04-12"), "Tuan");
});


console.log("── Hai quy ước đặt tên campaign ──");
t("quy ước MỚI: marketer ở ô ĐẦU", () => {
    // Quy ước đang dùng thật: "Marketer / Thị trường / SP / Trang / Ngày".
    // Luật cũ chỉ biết quy ước "Thị trường / Marketer" nên bỏ sót 88% chi tiêu.
    assert.strictEqual(R.parseCampaign("Lộc/Philippine/042 - BLACK/Taiwan Prime Leather/28-8")[1], "Loc");
    assert.strictEqual(R.parseCampaign("THƯƠNG/VN/TÚI DU LỊCH/A.T.Shop/1347370118449146/1-9")[1], "Thuong");
});
t("quy ước CŨ vẫn chạy, không phá bản cũ", () => {
    assert.strictEqual(R.parseCampaign("Taiwan / Lộc / Vòng tay / 123456")[1], "Loc");
});
t("không theo quy ước nào thì quét cả tên", () => {
    assert.strictEqual(R.parseCampaign("khuyến mãi hè Lộc chạy thử")[1], "Loc");
});
t("thật sự không có ai thì marketer trả null, KHÔNG đoán bừa", () => {
    assert.strictEqual(R.parseCampaign("Camp linh tinh khong ten nguoi")[1], null);
});


console.log("── Chuẩn đặt tên campaign ──");
// THỊTRƯỜNG/MARKETER/TỆPKHÁCH/SANPHAM/TENTRANG/NGAY
const STANDARD_NAMES = [
    ["TW/LOC/PHI/042-BLACK/TaiwanPrimeLeather/2808", "Loc",    "PHI"],
    ["TW/SANH/INDO/SET-KIM-CUONG/LuxeGold/0109",     "SAnh",   "INDO"],
    ["TW/THAI/VN/040-VONGVANG1/Lumora/1908",         "Thai",   "VN"],
    ["TW/THUONG/TW/BONGTAI-TRON/LuckyClover/2808",   "Thuong", "TW"],
    ["TW/QUYNH/PHI/TUI-DU-LICH/ATShop/0109",         "Quynh",  "PHI"],
    ["TW/THANG/INDO/036-BROWN/TaiwanSavings/2808",   "Thang",  "INDO"],
];
t("6 marketer × 4 tệp khách đọc đúng theo chuẩn 6 ô", () => {
    for (const [name, key, aud] of STANDARD_NAMES) {
        assert.strictEqual(R.parseCampaign(name)[0], "Taiwan", `thị trường của ${name}`);
        assert.strictEqual(R.parseCampaign(name)[1], key, `marketer của ${name}`);
        assert.strictEqual(R.parseAudience(name), aud, `tệp khách của ${name}`);
    }
});
t("BẪY CHẾT NGƯỜI: TW vừa là thị trường vừa là tệp người Đài", () => {
    // "TW/LOC/PHI/..." — quét từ trái sang thì ô đầu khớp ngay TW, MỌI campaign
    // đều bị gán tệp "người Đài" kể cả cái ghi rõ PHI. Không lỗi, không cảnh báo,
    // chỉ có toàn bộ bảng tệp khách sai. Phải loại ô thị trường ra trước.
    assert.strictEqual(R.parseAudience("TW/LOC/PHI/SP/Trang/2808"), "PHI");
    assert.strictEqual(R.parseAudience("TW/LOC/INDO/SP/Trang/2808"), "INDO");
    // Mà "TW/SANH/TW/..." thì tệp ĐÚNG là người Đài — không được loại nhầm.
    assert.strictEqual(R.parseAudience("TW/SANH/TW/SP/Trang/2808"), "TW");
});
t("BẪY: mã marketer không được nuốt ô tệp khách", () => {
    assert.strictEqual(R.parseAudience("TW/THAI/VN/SP/Trang/2808"), "VN");
    assert.strictEqual(R.parseCampaign("TW/THAI/VN/SP/Trang/2808")[1], "Thai");
});
t("định dạng CŨ vẫn đọc được, không phá campaign đang chạy", () => {
    assert.strictEqual(R.parseAudience("LOC/PHI/042-BLACK/Trang/2808"), "PHI");
    assert.strictEqual(R.parseCampaign("LOC/PHI/042-BLACK/Trang/2808")[1], "Loc");
    assert.strictEqual(R.parseAudience("Lộc/Philippine/036/TaiwanSavings/28-8"), "PHI");
    assert.strictEqual(R.parseCampaign("THƯƠNG/VN/TÚI/ATShop/1-9")[1], "Thuong");
});
t("/TEST ở cuối được nhận là campaign thử", () => {
    assert.strictEqual(R.isTestCampaign("TW/SANH/TW/BONGTAI/LuckyClover/2808/TEST"), true);
    assert.strictEqual(R.isTestCampaign("TW/SANH/TW/BONGTAI/LuckyClover/2808"), false);
});
t("BẪY: ngày viết 27/08 tự đẻ thêm ô — marketer và tệp vẫn phải đúng", () => {
    const n = "TW/THUONG/PHI/SET KIM CUONG/LuxeGold - 27/08";
    assert.strictEqual(R.parseCampaign(n)[1], "Thuong");
    assert.strictEqual(R.parseAudience(n), "PHI");
});
t("mã không dấu tránh bẫy chữ hoa tiếng Việt", () => {
    assert.strictEqual("Thắng".toUpperCase().includes("THANG"), false);
    assert.strictEqual(R.parseCampaign("TW/THANG/PHI/SP/Trang/2808")[1], "Thang");
});
t("không rõ tệp thì trả null, KHÔNG mặc định về tệp nào", () => {
    assert.strictEqual(R.parseAudience("Camp linh tinh khong theo mau"), null);
});


console.log("── Mã sản phẩm trong tên campaign ──");
t("bóc mã 3 số từ ô sản phẩm", () => {
    assert.strictEqual(R.parseProductCode("TW/LOC/PHI/042-BLACK/Trang/2808"), "042");
    assert.strictEqual(R.parseProductCode("TW/THAI/INDO/040 - VONGVANG1/Lumora/1908"), "040");
    assert.strictEqual(R.parseProductCode("Lộc/Philippine/036 - BROWN/TaiwanSavings/28-8"), "036");
});
t("BẪY: ngày 2808 KHÔNG bị bắt nhầm thành mã sản phẩm", () => {
    // Bốn số liền không phải mã. Bắt nhầm là chi phí chạy vào một mã không tồn tại.
    assert.strictEqual(R.parseProductCode("TW/LOC/PHI/SP-KHONG-MA/Trang/2808"), null);
});
t("không ghi mã thì trả null, KHÔNG đoán", () => {
    assert.strictEqual(R.parseProductCode("TW/SANH/TW/SET-KIM-CUONG/LuxeGold/2808"), null);
});
t("mã CHƯA khai giá vốn phải bị nêu ra", () => {
    // Im lặng bỏ qua mã chưa khai giá là lãi gộp ảo cao.
    // 042 TỪNG chưa khai — nay đã có (bảng mua hàng 08/09/2026, 15,5 tệ), nên
    // phép thử này đổi sang một mã chắc chắn không tồn tại. Giữ nguyên bản cũ
    // là nó sẽ hỏng mỗi lần khai thêm giá, mà hỏng vì dữ liệu tốt lên.
    assert.strictEqual(R.isUnknownProduct("042"), false, "042 đã khai giá vốn");
    assert.strictEqual(R.isUnknownProduct("999"), true, "mã không tồn tại phải bị nêu");
    assert.strictEqual(R.isUnknownProduct(""), false, "chuỗi rỗng không phải mã lạ");
    assert.strictEqual(R.productName("053"), "Gold Heart Necklace");
});
t("/TEST ở ô cuối — chuẩn 7 ô đầy đủ", () => {
    const n = "TW/LOC/PHI/042-BLACK/TaiwanPrimeLeather/2808/TEST";
    assert.strictEqual(R.isTestCampaign(n), true);
    assert.strictEqual(R.parseCampaign(n)[1], "Loc");
    assert.strictEqual(R.parseAudience(n), "PHI");
    assert.strictEqual(R.parseProductCode(n), "042");
});


console.log("── Sản phẩm đang test, chưa có mã ──");
const TESTCAMP = "TW/THƯƠNG/VN/TEST/Balo Da Giá Tốt/7-9";
t("chuỗi thật của Sỹ Anh đọc đúng đủ bốn chiều", () => {
    assert.strictEqual(R.parseCampaign(TESTCAMP)[0], "Taiwan");
    assert.strictEqual(R.parseCampaign(TESTCAMP)[1], "Thuong");
    assert.strictEqual(R.parseAudience(TESTCAMP), "VN");
    assert.strictEqual(R.isTestCampaign(TESTCAMP), true);
});
t("TEST ở ô mã sản phẩm = đang thử, KHÁC với quên ghi mã", () => {
    // Sản phẩm test chưa nhập hàng nên chưa có SKU — đúng, không phải lỗi.
    // Gộp chung với "quên ghi mã" là không biết chỗ nào đáng đi nhắc.
    assert.strictEqual(R.isProductTesting(TESTCAMP), true);
    assert.strictEqual(R.parseProductCode(TESTCAMP), null);
    // Quên ghi mã thì KHÔNG được tính là đang test.
    assert.strictEqual(R.isProductTesting("TW/LOC/PHI/SET-KIM-CUONG/LuxeGold/2808"), false);
});
t("win rồi thay TEST bằng mã thật — số ô không đổi", () => {
    const after = "TW/THƯƠNG/VN/058-BALO-DA/Balo Da Giá Tốt/7-9";
    assert.strictEqual(R.parseProductCode(after), "058");
    assert.strictEqual(R.isProductTesting(after), false);
    assert.strictEqual(R.isTestCampaign(after), false);
    // Marketer và tệp khách giữ nguyên — số lịch sử không gãy.
    assert.strictEqual(R.parseCampaign(after)[1], "Thuong");
    assert.strictEqual(R.parseAudience(after), "VN");
});
t("TEST ở ô cuối vẫn nhận, không bắt phải đổi chỗ", () => {
    assert.strictEqual(R.isProductTesting("TW/LOC/PHI/042-BLACK/Trang/2808/TEST"), true);
    assert.strictEqual(R.parseProductCode("TW/LOC/PHI/042-BLACK/Trang/2808/TEST"), "042");
});
t("chữ 'test' nằm trong tên trang KHÔNG bị nhận nhầm", () => {
    // "Contest" hay "Latest" không được biến campaign thành campaign thử.
    assert.strictEqual(R.isProductTesting("TW/LOC/PHI/042-BLACK/ContestShop/2808"), false);
});


console.log("── Ba thị trường: Đài Loan · Singapore · UAE (chốt 15/09/2026) ──");
t("ô đầu là nước", () => {
    assert.deepStrictEqual(R.campaignMarket("TW/LOC/PHI/042-BLACK/Trang/2808"), { market: "Taiwan", source: "o_dau" });
    assert.deepStrictEqual(R.campaignMarket("SG/LOC/PHI/042-BLACK/LuxeGold/1509"), { market: "Singapore", source: "o_dau" });
    assert.deepStrictEqual(R.campaignMarket("AE/THAI/PHI/040-VONGVANG1/Lumora/1509"), { market: "UAE", source: "o_dau" });
});
t("các cách viết nước khác vẫn nhận", () => {
    assert.strictEqual(R.campaignMarket("Singapore/LOC/x").market, "Singapore");
    // Đội đặt "SGP/…" cho camp Singapore (khai thêm 15/09/2026) — thiếu mã này là tiền tính về Đài.
    assert.deepStrictEqual(R.campaignMarket("SGP/LOC/PHI/075 - SETTS01/Lucky Silver Philippines/13-9"),
        { market: "Singapore", source: "o_dau" });
    assert.strictEqual(R.parseCampaign("SGP/LOC/PHI/075 - SETTS01/Lucky Silver Philippines/13-9")[1], "Loc");
    assert.strictEqual(R.campaignMarket("Dubai/LOC/x").market, "UAE");
    assert.strictEqual(R.campaignMarket("UAE/LOC/x").market, "UAE");
});
t("tên cũ không ghi nước: tính Đài nhưng đánh dấu để sửa", () => {
    assert.deepStrictEqual(R.campaignMarket("Lộc/Philippine/050 - SET8/Catholic Essentials HK/3-9"),
        { market: "Taiwan", source: "mac_dinh" });
    // parseCampaign dùng CHUNG luật nước này — Sheet và dashboard không được lệch nhau.
    assert.strictEqual(R.parseCampaign("SG/LOC/PHI/042-BLACK/LuxeGold/1509")[0], "Singapore");
    assert.strictEqual(R.parseCampaign("SG/LOC/PHI/042-BLACK/LuxeGold/1509")[1], "Loc");
});
t("chữ TW nằm trong tên trang KHÔNG phải ô nước", () => {
    assert.strictEqual(R.campaignMarket("Thainx/INDO/SET KC/Master Jewelry Gold - TW - 02/09").source, "mac_dinh");
});
t("tệp khách vẫn đọc đúng khi ô đầu là SG", () => {
    assert.strictEqual(R.parseAudience("SG/LOC/PHI/042-BLACK/LuxeGold/1509"), "PHI");
});
t("tỷ giá và số chia: Singapore 20.000 ÷100, UAE 7.000 ÷100", () => {
    assert.strictEqual(R.EXCHANGE_RATES.Taiwan, 800);
    assert.strictEqual(R.EXCHANGE_RATES.Singapore, 20000);
    assert.strictEqual(R.EXCHANGE_RATES.UAE, 7000);
    assert.strictEqual(R.posMoneyDivisor("TW"), 1);
    assert.strictEqual(R.posMoneyDivisor("SG"), 100);
    // Phải khớp view (db/views): UAE để trống số chia thì dashboard chia 1, view chia 100.
    assert.strictEqual(R.posMoneyDivisor("AE"), 100);
    assert.strictEqual(R.posMoneyDivisor("UAE"), 100);
});
t("thông tin nước cho giao diện: mã, ký hiệu tiền, trạng thái, mã trong tên campaign", () => {
    const m = Object.fromEntries(R.MARKETS_PUBLIC.markets.map((x) => [x.code, x]));
    assert.deepStrictEqual(Object.keys(m).sort(), ["AE", "AEL", "JP", "SA", "SG", "TW", "VN"]);
    assert.deepStrictEqual(m.SA, { key: "Saudi", code: "SA", display: "Saudi", currency: "SAR", symbol: "SAR", rate_vnd: 7025, status: "active", tokens: ["SAUDI", "KSA", "SA", "SAUDI LDP", "SAUDI-LDP", "KSA LDP", "SAUDI MESS", "KSA MESS"] });
    assert.strictEqual(m.AEL.display, "UAE LDP");
    assert.strictEqual(m.AEL.symbol, "AED");
    assert.deepStrictEqual(m.AEL.tokens, ["UAELDP", "UAE LDP", "UAE-LDP", "LDPUAE", "AELDP"]);
    assert.strictEqual(m.VN.symbol, "đ");
    assert.strictEqual(m.TW.symbol, "NT$");
    assert.strictEqual(m.JP.symbol, "¥");
    assert.strictEqual(m.JP.status, "active");
    assert.strictEqual(m.JP.rate_vnd, 160);
    assert.ok(m.JP.tokens.includes("JP"));
    assert.strictEqual(m.SG.symbol, "S$");
    assert.strictEqual(m.SG.status, "active");
    assert.strictEqual(m.AE.status, "active");
    assert.strictEqual(m.TW.status, "active");
    assert.ok(m.SG.tokens.includes("SG") && m.AE.tokens.includes("UAE"));
    assert.strictEqual(R.MARKETS_PUBLIC.primary, "Taiwan");
});
t("giá vốn quy từ TỆ × cost_rate_rmb_vnd, không dùng giá VND cũ", () => {
    const exchangeRate = R.RULES.cost_rate_rmb_vnd;
    assert.strictEqual(exchangeRate, 3860);
    const p = R.RULES.products["002"];
    assert.strictEqual(R.costPriceVnd("002"), Math.round(p.cost_price_rmb * exchangeRate));
    assert.strictEqual(R.costPriceVnd("khong-co-ma-nay"), null);
});
t("ba nước đều miễn luật campaign test", () => {
    assert.strictEqual(R.isTestCampaign("SG/LOC/PHI/TEST/Trang/1509", "Singapore"), false);
    assert.strictEqual(R.isTestCampaign("AE/LOC/PHI/TEST/Trang/1509", "UAE"), false);
});

console.log("── Phí ship Nhật theo bảng giá NAZA (13/10/2026) + giá vốn 077–086 ──");
const J = require("../.test-build/jp-shipping-fee.js");
t("phí thu hộ Nhật theo bậc tiền COD (yên), vượt bậc cuối thì không đoán", () => {
    assert.strictEqual(J.jpCodFee(8999), 480);
    assert.strictEqual(J.jpCodFee(9999), 480);
    assert.strictEqual(J.jpCodFee(10000), 570);
    assert.strictEqual(J.jpCodFee(29999), 570);
    assert.strictEqual(J.jpCodFee(30000), 810);
    assert.strictEqual(J.jpCodFee(150000), 1335);
    assert.strictEqual(J.jpCodFee(300000), null);
});
t("cước Nhật: 45 tệ 0,5 kg đầu + 9 tệ mỗi 0,5 kg tiếp (hàng thường)", () => {
    assert.strictEqual(J.jpFreightRmb(1), 45);
    assert.strictEqual(J.jpFreightRmb(3), 63);
    assert.strictEqual(J.jpFreightRmb(1.5), 49.5, "trung bình bậc của nhiều kiện");
});
t("phí ship một đơn Nhật quy VND: cước × 3.860 + thu hộ × 160", () => {
    assert.strictEqual(J.jpShippingFeeVnd(8999, 1, 160, 3860), 45 * 3860 + 480 * 160);
    assert.strictEqual(J.jpShippingFeeVnd(18000, 2, 160, 3860), 54 * 3860 + 570 * 160);
    assert.strictEqual(J.jpShippingFeeVnd(8999, null, 160, 3860), null, "chưa có cân → không đoán");
});
t("giá vốn mã mới từ file báo giá: 084 MAGNESIUM 16 tệ, 086 SET 26 23,8 tệ", () => {
    assert.strictEqual(R.costPriceVnd("084"), Math.round(16 * 3860));
    assert.strictEqual(R.costPriceVnd("086"), Math.round(23.8 * 3860));
});

console.log(`\n${pass} phép thử — tất cả đạt.`);
