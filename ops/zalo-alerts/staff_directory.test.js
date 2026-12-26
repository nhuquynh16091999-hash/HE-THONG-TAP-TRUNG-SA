// node staff_directory.test.js   (không gọi mạng)
// Danh bạ Nhân sự nhập ở /admin → Nhân sự (23/12/2026): bản bot phủ lên luật phải ra CÙNG kết quả với bản dashboard
// và bản Python — bộ dữ liệu chung tests/fixtures/staff_directory.json.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { applyStaffDirectory, posTagMarketer, loadStaffDirectory, normPosName, normCampToken } = require("./staff_directory");

let ok = 0;
const t = (name, fn) => {
    try { fn(); ok++; }
    catch (e) { console.error(`✗ ${name}`); throw e; }
};
const FIXTURE = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "tests", "fixtures", "staff_directory.json"), "utf8"));
const REAL_RULES = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "config", "talpha_rules.json"), "utf8"));
const withoutNotes = (d) => Object.fromEntries(Object.entries(d).filter(([k]) => !k.startsWith("_")));
const withEnv = (vars, fn) => {
    const saved = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
    for (const [k, v] of Object.entries(vars)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    const origConsoleError = console.error;
    console.error = () => {};
    try { return fn(); }
    finally {
        console.error = origConsoleError;
        for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    }
};

t("ra đúng kết quả chung của ba bản", () => {
    const r = applyStaffDirectory(FIXTURE.luat, FIXTURE.danh_ba);
    const md = FIXTURE.mong_doi;
    assert.deepStrictEqual(withoutNotes(r.marketers), md.marketers);
    assert.deepStrictEqual(Object.keys(r.marketers).filter((k) => !k.startsWith("_")), md.marketers_order);
    assert.deepStrictEqual(r.sales, md.sales);
    assert.deepStrictEqual(withoutNotes(r.camp_marketer_tokens), md.camp_marketer_tokens);
    assert.deepStrictEqual(r.camp_scan_rules, md.camp_scan_rules);
    assert.deepStrictEqual(r.pos_account_names, md.pos_account_names);
    for (const [tag, expected] of Object.entries(md.tag_pos)) assert.strictEqual(posTagMarketer(tag, r), expected, tag);
});

t("không sửa luật truyền vào; không có danh bạ thì y nguyên", () => {
    const before = JSON.stringify(FIXTURE.luat);
    applyStaffDirectory(FIXTURE.luat, FIXTURE.danh_ba);
    assert.strictEqual(JSON.stringify(FIXTURE.luat), before);
    for (const empty of [null, undefined, { people: {} }, { people: "hỏng" }]) assert.deepStrictEqual(applyStaffDirectory(FIXTURE.luat, empty), FIXTURE.luat);
});

t("chuẩn hoá: chữ gõ kiểu tổ hợp (NFD) ≡ dựng sẵn (NFC)", () => {
    assert.strictEqual(normPosName("  tô \u00a0 lâm "), "TÔ LÂM");
    assert.strictEqual(normPosName("Thu\u0301y"), normPosName("Thúy"));
    assert.strictEqual(normCampToken(" s.Anh "), "SANH");
    assert.strictEqual(normCampToken("THA\u0301I"), "THÁI");
});

t("luật thật + người mới: tên hiển thị và mã camp tới được bot, người có sẵn không đổi", () => {
    const r = applyStaffDirectory(REAL_RULES, { people: { Minh: { display: "Minh", roles: ["mkt"], camp_tokens: ["MINH"] } } });
    assert.strictEqual(r.marketers.Minh.display, "Minh");
    assert.strictEqual(r.camp_marketer_tokens.MINH, "Minh");
    assert.deepStrictEqual(withoutNotes(r.marketers).SAnh, withoutNotes(REAL_RULES.marketers).SAnh);
    assert.strictEqual(Object.keys(r.marketers).pop(), "Minh");
});

t("đang test (có file phủ thị trường) mà không trỏ file danh bạ = không có danh bạ; file hỏng thì bỏ qua", () => {
    const primed = { people: { Minh: { display: "Minh", roles: ["mkt"] } } };
    withEnv({ TALPHA_MARKET_OVERRIDES_FILE: "./_khong_co.json", TALPHA_STAFF_DIRECTORY_FILE: undefined }, () => {
        assert.strictEqual(loadStaffDirectory(primed), null);
    });
    withEnv({ TALPHA_MARKET_OVERRIDES_FILE: undefined, TALPHA_STAFF_DIRECTORY_FILE: undefined }, () => {
        assert.strictEqual(loadStaffDirectory(primed), primed);
        assert.strictEqual(loadStaffDirectory(null), null);
        assert.strictEqual(loadStaffDirectory({ people: {} }), null);
    });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nhan-su-"));
    const good = path.join(dir, "danh_ba.json");
    fs.writeFileSync(good, JSON.stringify(FIXTURE.danh_ba));
    const bad = path.join(dir, "hong.json");
    fs.writeFileSync(bad, "{hỏng");
    withEnv({ TALPHA_STAFF_DIRECTORY_FILE: good }, () => assert.deepStrictEqual(loadStaffDirectory(null), FIXTURE.danh_ba));
    withEnv({ TALPHA_STAFF_DIRECTORY_FILE: bad }, () => assert.strictEqual(loadStaffDirectory(primed), null));
    withEnv({ TALPHA_STAFF_DIRECTORY_FILE: path.join(dir, "khong_co.json") }, () => assert.strictEqual(loadStaffDirectory(primed), null));
});

t("bot nạp luật kèm danh bạ: người mới có tên trong tin, camp mang mã mới ra đúng người", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nhan-su-"));
    const file = path.join(dir, "danh_ba.json");
    fs.writeFileSync(file, JSON.stringify({ people: { Minh: { display: "Minh Mới", roles: ["mkt"], camp_tokens: ["MINH"] } } }));
    withEnv({ TALPHA_STAFF_DIRECTORY_FILE: file, TALPHA_MARKET_OVERRIDES_FILE: "./_no_market_overrides.json" }, () => {
        for (const m of ["./rules", "./market_config", "./staff_directory"]) delete require.cache[require.resolve(m)];
        const rules = require("./rules");
        try {
            assert.strictEqual(rules.normCampMarketer("minh"), "Minh");
            assert.strictEqual(rules.normCampMarketer("M.INH"), "Minh");
            assert.strictEqual(rules.DISPLAY.Minh, "Minh Mới");
            assert.ok(rules.MARKETER_ORDER.includes("Minh Mới"));
        } finally {
            for (const m of ["./rules", "./market_config", "./staff_directory"]) delete require.cache[require.resolve(m)];
        }
    });
});

console.log(`staff_directory.test.js: ${ok}/${ok} PASS`);
