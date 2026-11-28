// node tests/market-config.test.cjs (chạy qua npm test — tsc dựng .test-build trước)
// Thị trường nhập ở /admin → Thị trường (04/11/2026): phủ lên talpha_rules.json, và soát nước nhập
// trên trang. Bộ dữ liệu phủ dùng chung với bản Python và bản bot — ba bản phải ra cùng kết quả.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const T = require("../.test-build/market-config.js");
const R = require("../.test-build/rules.js");

let ok = 0;
const t = (name, fn) => { try { fn(); ok++; console.log("  ✓", name); } catch (e) { console.error("  ✗", name); throw e; } };
const FIXTURE = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "tests", "fixtures", "market_overrides.json"), "utf8"));
const withoutNotes = (d) => Object.fromEntries(Object.entries(d).filter(([k]) => !k.startsWith("_")));

console.log("── Thị trường: phủ lên luật gốc ──");
t("ra đúng kết quả chung của ba bản (dashboard · Python · bot)", () => {
    const result = T.applyMarketOverrides(FIXTURE.luat, FIXTURE.phu);
    const expected = FIXTURE.mong_doi;
    assert.deepStrictEqual(withoutNotes(result.markets), expected.markets);
    assert.deepStrictEqual(withoutNotes(result.market_aliases), expected.market_aliases);
    assert.deepStrictEqual(result.camp_market_tokens, expected.camp_market_tokens);
    assert.deepStrictEqual(Object.fromEntries(Object.entries(result.access.teams).map(([k, v]) => [k, v.markets])), expected.teams);
});
t("không sửa luật gốc truyền vào; không có file phủ thì y nguyên", () => {
    const before = JSON.stringify(FIXTURE.luat);
    T.applyMarketOverrides(FIXTURE.luat, FIXTURE.phu);
    assert.strictEqual(JSON.stringify(FIXTURE.luat), before);
    assert.deepStrictEqual(T.applyMarketOverrides(FIXTURE.luat, null), FIXTURE.luat);
});
t("shop POS sinh từ markets trùng đúng talpha.yaml cũ (đổi nguồn mà không đổi shop nào)", () => {
    const yaml = require("js-yaml");
    const y = yaml.load(fs.readFileSync(path.join(__dirname, "..", "..", "config", "projects", "talpha.yaml"), "utf8"));
    const oldShops = y.poscake.shops.map((s) => ({ name: s.name, shop_id: String(s.shop_id), bien: s.api_key.replace(/^\$\{|\}$/g, "") }));
    const newShops = R.SHOP_POS.map((s) => ({ name: s.name, shop_id: s.shop_id, bien: s.bien_key }));
    assert.deepStrictEqual(newShops, oldShops);
});

console.log("── Thị trường: soát nước nhập trên trang ──");
const BASE_RULES = T.applyMarketOverrides(FIXTURE.luat, null);
const thailand = (patch = {}) => ({
    key: "Thailand", display: "Thái Lan", shop_label: "TH", currency: "THB", currency_symbol: "฿",
    rate_vnd: 700, pos_money_divisor: 1, shop_id: "123456", status: "active", orders_from: "2026-11-05",
    flag: "🇹🇭", tokens: ["TH", "THAI"], team: "dong_nam_a", ...patch,
});
t("nước mới khai đủ thì không lỗi", () => {
    assert.deepStrictEqual(T.marketInputErrors(thailand(), BASE_RULES, true), []);
});
t("sắp chạy được để trống tỷ giá, số chia, shop; đang bán / đã tắt thì không", () => {
    assert.deepStrictEqual(T.marketInputErrors(thailand({ status: "upcoming", rate_vnd: null, pos_money_divisor: null, shop_id: "" }), BASE_RULES, true), []);
    for (const status of ["active", "disabled"]) {
        const errors = T.marketInputErrors(thailand({ status, rate_vnd: null, pos_money_divisor: null, shop_id: "" }), BASE_RULES, true).join(" | ");
        assert.ok(/tỷ giá/.test(errors) && /số chia/.test(errors) && /shop POS/.test(errors), errors);
    }
});
t("mã shop vào thẳng SQL của view → chỉ 2–3 chữ in hoa; không trùng nước khác", () => {
    assert.ok(T.marketInputErrors(thailand({ shop_label: "T'H" }), BASE_RULES, true).some((x) => /Mã shop/.test(x)));
    assert.ok(T.marketInputErrors(thailand({ shop_label: "SG" }), BASE_RULES, true).some((x) => /đã thuộc nước khác/.test(x)));
});
t("không đổi được mã shop của nước đã có — đơn cũ đang mang mã đó", () => {
    const sg = { ...thailand(), key: "Singapore", display: "Singapore", shop_label: "SP", shop_id: "715135541", tokens: ["SG"], team: null };
    assert.ok(T.marketInputErrors(sg, BASE_RULES, false).some((x) => /Không đổi được mã shop SG/.test(x)));
});
t("mã campaign đang thuộc nước khác → từ chối (chi tiêu nước kia sẽ chạy sang)", () => {
    assert.ok(T.marketInputErrors(thailand({ tokens: ["TH", "SG"] }), BASE_RULES, true).some((x) => /SG đang thuộc Singapore/.test(x)));
    assert.ok(T.marketInputErrors(thailand({ tokens: [] }), BASE_RULES, true).some((x) => /ít nhất một mã/.test(x)));
});
t("shop POS trùng nước khác, số chia lẻ, team lạ, thêm trùng tên → từ chối", () => {
    assert.ok(T.marketInputErrors(thailand({ shop_id: "715135541" }), BASE_RULES, true).some((x) => /Shop POS 715135541/.test(x)));
    assert.ok(T.marketInputErrors(thailand({ pos_money_divisor: 1.5 }), BASE_RULES, true).some((x) => /số nguyên/.test(x)));
    assert.ok(T.marketInputErrors(thailand({ team: "khong_co" }), BASE_RULES, true).some((x) => /Không có team/.test(x)));
    assert.ok(T.marketInputErrors({ ...thailand(), key: "Singapore" }, BASE_RULES, true).some((x) => /Đã có nước Singapore/.test(x)));
});

console.log("── Thị trường: form ⇄ file phủ ──");
t("mở form từ luật: mã campaign + team đọc ngược từ market_aliases, access.teams", () => {
    const sg = T.inputFromRules("Singapore", BASE_RULES);
    assert.deepStrictEqual(sg.tokens, ["SG"]);
    assert.strictEqual(sg.team, "dong_nam_a");
    assert.strictEqual(sg.rate_vnd, 20000);
});
t("sửa nước có trong config: CHỈ ghi ô đã sửa — ô khác vẫn theo file gốc", () => {
    const sg = T.inputFromRules("Singapore", BASE_RULES);
    assert.deepStrictEqual(T.overrideFromInput(sg, BASE_RULES), {});
    assert.deepStrictEqual(T.overrideFromInput({ ...sg, rate_vnd: 19500 }, BASE_RULES), { rate_vnd: 19500 });
    assert.deepStrictEqual(T.overrideFromInput({ ...sg, tokens: ["SG", "sgp"], team: "dong_a" }, BASE_RULES), { tokens: ["SGP"], team: "dong_a" });
});
t("thêm nước: ghi đủ; phủ lại rồi mở form ra đúng cái đã nhập", () => {
    const block = T.overrideFromInput(thailand(), BASE_RULES);
    assert.strictEqual(block.shop_label, "TH");
    assert.deepStrictEqual(block.tokens, ["TH", "THAI"]);
    const after = T.applyMarketOverrides(FIXTURE.luat, { markets: { Thailand: block } });
    assert.deepStrictEqual(T.inputFromRules("Thailand", after), thailand());
});

console.log("── Thị trường: camp thuộc nước nào (soát trước khi xoá nước) ──");
t("cùng kết quả campaignMarket của rules.ts trên luật đang chạy", () => {
    const rules = { market_aliases: R.RULES.market_aliases, camp_market_tokens: R.RULES.camp_market_tokens };
    for (const name of ["TW/SAnh/001/ABC", "SG/Thai/x", "Thuong/JP/abc", "ae/loc", "khong ma nuoc", "", "Thuong/SG/TW"]) {
        const m = R.campaignMarket(name);
        assert.strictEqual(T.marketOfCampaign(name, rules), m.source === "mac_dinh" ? null : m.market, name);
    }
});
t("nước vừa thêm trên trang (chưa khởi động lại) đã nhận camp mang mã của nó", () => {
    const after = T.applyMarketOverrides(FIXTURE.luat, { markets: { Thailand: { display: "Thái Lan", shop_label: "TH", tokens: ["TH", "THAI"] } } });
    assert.strictEqual(T.marketOfCampaign("TH/SAnh/001", after), "Thailand");
    assert.strictEqual(T.marketOfCampaign("Thuong/thai/abc", after), "Thailand");
    assert.strictEqual(T.marketOfCampaign("TH/SAnh/001", FIXTURE.luat), null);
});

console.log("── Thị trường: ô mã campaign gõ trên trang (27/11/2026 — mã nhiều chữ không bị tách đôi) ──");
t("tách theo dấu phẩy; mã nhiều chữ ĐÃ CÓ của nước giữ nguyên; mảnh mới vẫn tách theo khoảng trắng như cũ", () => {
    assert.deepStrictEqual(T.parseTokenInput("TH, THAI"), ["TH", "THAI"]);
    assert.deepStrictEqual(T.parseTokenInput("TH THAI"), ["TH", "THAI"]);
    assert.deepStrictEqual(T.parseTokenInput(" th ;thai\n"), ["th", "thai"]);
    const own = ["VN", "VIETNAM", "VIỆT NAM", "VIET NAM"];
    assert.deepStrictEqual(T.parseTokenInput("VN, VIETNAM, VIỆT NAM, VIET NAM", own), own);
    assert.deepStrictEqual(T.parseTokenInput("vn, việt  nam, VNM", own), ["vn", "việt nam", "VNM"]);
    assert.deepStrictEqual(T.parseTokenInput("UAELDP, UAE LDP, UAE-LDP, LDP UAE", ["UAELDP", "UAE LDP", "UAE-LDP"]),
        ["UAELDP", "UAE LDP", "UAE-LDP", "LDP", "UAE"]);       // "LDP UAE" chưa khai → tách, rồi "UAE" bị soát là của nước khác
    assert.deepStrictEqual(T.parseTokenInput(["VIỆT NAM", " TH "], []), ["VIỆT NAM", "TH"]);
    assert.deepStrictEqual(T.parseTokenInput("", own), []);
    assert.deepStrictEqual(T.parseTokenInput(undefined), []);
});
t("mở form nước có mã nhiều chữ rồi bấm Lưu: không lỗi, không sinh mã mới (trước đây 'VIỆT NAM' thành 'VIỆT' + 'NAM')", () => {
    const rules = R.RULES;
    for (const key of ["Vietnam", "UAELDP"]) {
        const form = T.inputFromRules(key, rules);
        assert.ok(form.tokens.some((t) => /[ -]/.test(t)), key + ": phải có mã nhiều chữ để phép thử có nghĩa");
        const saved = { ...form, tokens: T.parseTokenInput(form.tokens.join(", "), form.tokens) };
        assert.deepStrictEqual(saved.tokens, form.tokens, key);
        assert.deepStrictEqual(T.marketInputErrors(saved, rules, false), [], key);
        assert.deepStrictEqual(T.overrideFromInput(saved, rules), {}, key);
    }
    // Mã MỚI gõ trên trang vẫn theo luật dạng cũ; mã của nước khác vẫn bị từ chối.
    const ldp = T.inputFromRules("UAELDP", rules);
    assert.ok(T.marketInputErrors({ ...ldp, tokens: [...ldp.tokens, "LDP MOI"] }, rules, false).some((x) => /không hợp lệ/.test(x)));
    assert.ok(T.marketInputErrors({ ...ldp, tokens: T.parseTokenInput("UAELDP, LDP UAE", ldp.tokens) }, rules, false).some((x) => /UAE đang thuộc UAE/.test(x)));
});

console.log("── Thị trường: nước mượn cấu hình của nước khác (same_as — UAE LDP mượn UAE, 27/11/2026) ──");
const SHARED = {
    markets: {
        UAE: { shop_label: "AE", product_costs_vnd: { _note: "bảng gốc", "JEWELRY - 02": { hang: 23400, hop: 15000, barcode: "1-1" }, "JEWELRY - 03": { hang: 25500, barcode: "4-1" } } },
        UAELDP: { shop_label: "AEL", product_costs_same_as: "UAE" },
        Japan: { shop_label: "JP" },
    },
    shipping_fees: {
        AE: { partner: "D&T Fulfillment", fulfillment_fee_tiers: [{ max_orders_per_day: 150, fee: 3 }], delivered_ship_fee: 17, cod_fee_pct: 0.02 },
        AEL: { same_as: "AE", _note: "mượn AE" },
        VN: { partner: "J&T", packing: 0, delivery: 16000 },
        _todo: "chuỗi ghi chú, không phải khối",
    },
    tracking: {
        provider: "17track",
        markets: {
            AE: { label: "UAE", store: "tracking_ae", source: "pos", pos_market: "AE", provider: "weship", stale_days: 4, status_rules: [{ match: "^delivered$", status: "Delivered" }] },
            AEL: { same_as: "AE", label: "UAE LDP", store: "tracking_ael", pos_market: "AEL" },
        },
    },
};
t("phí ship, vận đơn, giá vốn: khối mượn nhận đủ ô của khối gốc; ô khai riêng thắng", () => {
    const r = T.resolveSameAs(SHARED);
    assert.strictEqual(r.shipping_fees.AEL.delivered_ship_fee, 17);
    assert.deepStrictEqual(r.shipping_fees.AEL.fulfillment_fee_tiers, SHARED.shipping_fees.AE.fulfillment_fee_tiers);
    assert.strictEqual(r.shipping_fees.AEL._note, "mượn AE");
    assert.deepStrictEqual(r.shipping_fees.VN, SHARED.shipping_fees.VN);
    assert.strictEqual(r.shipping_fees._todo, SHARED.shipping_fees._todo);
    const ael = r.tracking.markets.AEL;
    assert.deepStrictEqual([ael.label, ael.store, ael.pos_market], ["UAE LDP", "tracking_ael", "AEL"]);      // riêng
    assert.deepStrictEqual([ael.source, ael.provider, ael.stale_days], ["pos", "weship", 4]);                 // mượn
    assert.deepStrictEqual(ael.status_rules, SHARED.tracking.markets.AE.status_rules);
    assert.strictEqual(r.tracking.provider, "17track");
    assert.deepStrictEqual(r.markets.UAELDP.product_costs_vnd, SHARED.markets.UAE.product_costs_vnd);
    assert.strictEqual(r.markets.UAELDP.shop_label, "AEL");
    assert.deepStrictEqual(r.markets.Japan, SHARED.markets.Japan);
});
t("món chỉ shop mượn có thì khai riêng — thắng bảng mượn, không đụng bảng gốc", () => {
    const own = JSON.parse(JSON.stringify(SHARED));
    own.markets.UAELDP.product_costs_vnd = { "JEWELRY - 03": { hang: 99999, barcode: "4-1" }, "RING - 01": { hang: 12000 } };
    own.shipping_fees.AEL.delivered_ship_fee = 15;
    const r = T.resolveSameAs(own);
    assert.strictEqual(r.markets.UAELDP.product_costs_vnd["JEWELRY - 03"].hang, 99999);
    assert.strictEqual(r.markets.UAELDP.product_costs_vnd["RING - 01"].hang, 12000);
    assert.strictEqual(r.markets.UAELDP.product_costs_vnd["JEWELRY - 02"].hang, 23400);
    assert.strictEqual(r.markets.UAE.product_costs_vnd["JEWELRY - 03"].hang, 25500);
    assert.strictEqual(r.shipping_fees.AEL.delivered_ship_fee, 15);
    assert.strictEqual(r.shipping_fees.AE.delivered_ship_fee, 17);
});
t("không sửa luật truyền vào; trỏ tới khối không có / trỏ vào chính nó thì giữ nguyên, không bịa phí", () => {
    const before = JSON.stringify(SHARED);
    T.resolveSameAs(SHARED);
    assert.strictEqual(JSON.stringify(SHARED), before);
    const bad = { shipping_fees: { AEL: { same_as: "XX" }, AE: { same_as: "AE", delivered_ship_fee: 17 } }, markets: { UAELDP: { product_costs_same_as: "KhongCo" } } };
    assert.deepStrictEqual(T.resolveSameAs(bad), bad);
    assert.deepStrictEqual(T.resolveSameAs({}), { shipping_fees: undefined });
});

console.log(`${ok} phép thử thị trường qua.`);
