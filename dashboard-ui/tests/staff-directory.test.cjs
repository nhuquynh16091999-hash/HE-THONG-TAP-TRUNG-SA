// Danh bạ Nhân sự nhập ở /admin → Nhân sự (23/12/2026) — bản TypeScript của phần phủ + soát khối nhập + soát tên lạ.
// Chạy: npm test (trong dashboard-ui). Bộ dữ liệu chung với Python và bot: tests/fixtures/staff_directory.json.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const S = require("../.test-build/staff-directory.js");
const H = require("../.test-build/people-health.js");

const FIXTURE = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "tests", "fixtures", "staff_directory.json"), "utf8"));
const REAL_RULES = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "config", "talpha_rules.json"), "utf8"));
const stripComments = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith("_")));
let ok = 0;
const t = (name, fn) => { try { fn(); ok++; console.log("  ✓", name); } catch (e) { console.error("  ✗", name); throw e; } };

console.log("── Danh bạ Nhân sự: phủ lên luật (≡ Python, bot) ──");
t("khớp kết quả chung của cả ba bản", () => {
    const r = S.applyStaffDirectory(FIXTURE.luat, FIXTURE.danh_ba);
    const md = FIXTURE.mong_doi;
    assert.deepStrictEqual(stripComments(r.marketers), md.marketers);
    assert.deepStrictEqual(Object.keys(r.marketers).filter((k) => !k.startsWith("_")), md.marketers_order);
    assert.deepStrictEqual(r.sales, md.sales);
    assert.deepStrictEqual(stripComments(r.camp_marketer_tokens), md.camp_marketer_tokens);
    assert.deepStrictEqual(r.camp_scan_rules, md.camp_scan_rules);
    assert.deepStrictEqual(r.pos_account_names, md.pos_account_names);
    assert.deepStrictEqual(r.pos_marketer_rules, FIXTURE.luat.pos_marketer_rules, "luật chữ không đổi");
});
t("tag người chạy trên đơn POS: tên tài khoản đã khai thắng luật chữ", () => {
    const r = S.applyStaffDirectory(FIXTURE.luat, FIXTURE.danh_ba);
    for (const [tag, expected] of Object.entries(FIXTURE.mong_doi.tag_pos)) assert.strictEqual(S.posTagMarketer(tag, r), expected, tag);
});
t("không sửa luật truyền vào; không có danh bạ thì luật giữ nguyên", () => {
    const before = JSON.stringify(FIXTURE.luat);
    S.applyStaffDirectory(FIXTURE.luat, FIXTURE.danh_ba);
    assert.strictEqual(JSON.stringify(FIXTURE.luat), before);
    for (const empty of [null, undefined, { people: {} }, { people: "hỏng" }]) assert.deepStrictEqual(S.applyStaffDirectory(FIXTURE.luat, empty), FIXTURE.luat);
});
t("chuẩn hoá: mã camp, tên tài khoản POS, chữ gõ kiểu tổ hợp (NFD) ≡ dựng sẵn (NFC)", () => {
    assert.strictEqual(S.normCampToken(" s.Anh "), "SANH");
    assert.strictEqual(S.normCampToken("Hường"), "HƯỜNG");
    assert.strictEqual(S.normPosName("  tô \u00a0 lâm "), "TÔ LÂM");
    assert.strictEqual(S.normPosName("Thu\u0301y"), S.normPosName("Thúy"));
    assert.strictEqual(S.normCampToken("THA\u0301I"), "THÁI");
});
t("dấu vân tay: trống khi chưa ai nhập, không phụ thuộc thứ tự khoá, đổi khi nội dung đổi", () => {
    assert.strictEqual(S.staffFingerprint(null), "");
    assert.strictEqual(S.staffFingerprint({ people: {} }), "");
    const a = S.staffFingerprint({ people: { A: { display: "A", roles: ["mkt"] }, B: { display: "B" } }, updated_at: "x" });
    const b = S.staffFingerprint({ people: { B: { display: "B" }, A: { roles: ["mkt"], display: "A" } }, updated_at: "y" });
    assert.strictEqual(a, b);
    assert.notStrictEqual(a, S.staffFingerprint({ people: { A: { display: "A", roles: ["sale"] }, B: { display: "B" } } }));
});
t("luật thật + danh bạ: người có sẵn không đổi, người mới vào đúng chỗ", () => {
    const doc = { people: { Minh: { display: "Minh", roles: ["mkt"], camp_tokens: ["MINH"], pos_names: ["Tuân Lưu Minh"] } } };
    const r = S.applyStaffDirectory(REAL_RULES, doc);
    assert.deepStrictEqual(stripComments(r.marketers).SAnh, stripComments(REAL_RULES.marketers).SAnh);
    assert.strictEqual(r.camp_marketer_tokens.MINH, "Minh");
    assert.strictEqual(r.camp_marketer_tokens.SANH, "SAnh");
    assert.strictEqual(Object.keys(r.marketers).pop(), "Minh");
    assert.strictEqual(S.posTagMarketer("Tuân Lưu Minh", r), "Minh");
    assert.strictEqual(S.posTagMarketer("Thái Ngô Xuân", r), "Thai");
});

console.log("── Danh bạ Nhân sự: bảng cho trang + soát khối nhập ──");
const rows = S.staffRows(FIXTURE.luat, FIXTURE.danh_ba);
const row = (k) => rows.find((x) => x.key === k);
t("bảng cho trang: vai, mã của config / thêm trên trang, nguồn", () => {
    assert.deepStrictEqual(rows.map((x) => x.key), ["Loc", "Thuong", "Huong", "Minh", "Xuyen"]);
    assert.deepStrictEqual(row("Loc").roles, ["mkt", "sale"]);
    assert.deepStrictEqual(row("Loc").base_tokens, ["LỘC", "LOC", "LÂM", "LAM"]);
    assert.deepStrictEqual(row("Loc").base_pos_rules, ["LÂM", "LAM"]);
    assert.deepStrictEqual(row("Loc").pos_names, [], "'Huong Huong' đã của Hường — Lộc không giữ");
    assert.strictEqual(row("Loc").source, "sua_tren_trang");
    assert.strictEqual(row("Loc").locked_marketer, true);
    assert.deepStrictEqual(row("Thuong").roles, ["mkt"]);
    assert.strictEqual(row("Thuong").inactive_from, null);
    assert.deepStrictEqual(row("Huong").tokens, ["HƯƠNG"]);
    assert.deepStrictEqual(row("Huong").pos_names, ["Huong Huong"]);
    assert.strictEqual(row("Huong").inactive_from, "2026-12-22");
    assert.deepStrictEqual([row("Minh").source, row("Minh").locked_marketer, row("Minh").joined], ["them_tren_trang", false, "2026-12-20"]);
    assert.deepStrictEqual(row("Minh").tokens, ["MINH"]);
    assert.deepStrictEqual(row("Minh").pos_names, ["Tuân Lưu Minh", "Toasty's Weird"]);
    assert.deepStrictEqual(row("Xuyen").roles, ["sale"]);
    assert.deepStrictEqual(row("Xuyen").pos_names, ["Lê Xuyến Nguyên", "tô lâm"]);
    assert.strictEqual(row("Xuyen").joined, "2026-11-01");
    const base = S.staffRows(FIXTURE.luat, null);
    assert.deepStrictEqual(base.map((x) => [x.key, x.source]), [["Loc", "config"], ["Thuong", "config"], ["Huong", "config"]]);
    assert.deepStrictEqual(base.find((x) => x.key === "Thuong").roles, ["mkt", "sale"]);
});
t("ghế trống khai sẵn trong config không hiện như một nhân sự", () => {
    const withSeat = { ...FIXTURE.luat, sales: { ...FIXTURE.luat.sales, Sale2: { display: "Sale 2", full: "", _todo: "ghế trống" } } };
    assert.ok(!S.staffRows(withSeat, null).some((x) => x.key === "Sale2"));
});
const input = (o) => ({ key: "", display: "", full: "", roles: [], camp_tokens: [], pos_names: [], joined: null, inactive_from: null, ...o });
t("khoá người tự đặt từ tên hiển thị, tránh khoá đang có", () => {
    assert.strictEqual(S.keyFromDisplay("Xuyến", []), "Xuyen");
    assert.strictEqual(S.keyFromDisplay("Lê Thị Đào", []), "LeThiDao");
    assert.strictEqual(S.keyFromDisplay("Minh", ["Loc", "minh"]), "Minh2");
    assert.strictEqual(S.keyFromDisplay("9x", []), "N9x");
    assert.ok(/^[A-Za-z][A-Za-z0-9]{1,23}$/.test(S.keyFromDisplay("Một cái tên rất dài để xem có bị cắt cho vừa không nhé", ["x"])));
});
t("người mới hợp lệ → lưu đủ ô; phủ xong đúng như đã nhập", () => {
    const n = input({ key: "Dao", display: "Đào", roles: ["mkt"], camp_tokens: ["đào", "DAO"], pos_names: ["Đào Lê"], joined: "2026-12-23" });
    assert.deepStrictEqual(S.staffInputErrors(n, FIXTURE.luat, FIXTURE.danh_ba, true), []);
    const entry = S.entryFromInput(n, FIXTURE.luat);
    assert.deepStrictEqual(entry, { display: "Đào", roles: ["mkt"], camp_tokens: ["ĐÀO", "DAO"], pos_names: ["Đào Lê"], joined: "2026-12-23" });
    const r = S.applyStaffDirectory(FIXTURE.luat, { people: { ...FIXTURE.danh_ba.people, Dao: entry } });
    assert.strictEqual(r.camp_marketer_tokens["ĐÀO"], "Dao");
    assert.strictEqual(S.posTagMarketer("đào  lê", r), "Dao");
});
t("báo rõ lỗi: thiếu tên, thiếu vai, trùng tên, mã của người khác, mã nước, mã tệp khách, tên POS đã khai, ngày sai", () => {
    const rules = { ...FIXTURE.luat, audiences: { PHI: { display: "Người Philippines", tokens: ["PHI", "PH"] } } };
    const errs = (n, isNew = true) => S.staffInputErrors(input(n), rules, FIXTURE.danh_ba, isNew).join(" | ");
    assert.match(errs({ key: "Dao", roles: ["mkt"] }), /Thiếu tên hiển thị/);
    assert.match(errs({ key: "Dao", display: "Đào" }), /ít nhất một vai/);
    assert.match(errs({ key: "khong hop le", display: "Đào", roles: ["mkt"] }), /Mã người chỉ gồm/);
    // Form còn trống (mã do máy tự đặt từ tên): chỉ báo thiếu tên, không báo lỗi mã người chưa hề gõ.
    assert.match(errs({ key: "", display: "", roles: ["mkt"] }), /Thiếu tên hiển thị/);
    assert.doesNotMatch(errs({ key: "", display: "", roles: ["mkt"] }), /Mã người chỉ gồm/);
    assert.match(errs({ key: "minh", display: "Minh B", roles: ["mkt"] }), /đã có/);
    assert.match(errs({ key: "Taiwan", display: "Đào", roles: ["mkt"] }), /đã có/);
    assert.match(errs({ key: "Dao", display: "lộc", roles: ["mkt"] }), /đang là của người khác \(mã Loc\)/);
    assert.match(errs({ key: "Dao", display: "Đài Loan", roles: ["mkt"] }), /trùng tên một thị trường/);
    assert.match(errs({ key: "Dao", display: "Đào/Mai", roles: ["mkt"] }), /không chứa/);
    assert.match(errs({ key: "Dao", display: "Đào", roles: ["mkt"], camp_tokens: ["LOC"] }), /Mã camp "LOC" đang là của Lộc/);
    assert.match(errs({ key: "Dao", display: "Đào", roles: ["mkt"], camp_tokens: ["minh"] }), /Mã camp "MINH" đang là của Minh/);
    assert.match(errs({ key: "Dao", display: "Đào", roles: ["mkt"], camp_tokens: ["japan"] }), /mã thị trường/);
    assert.match(errs({ key: "Dao", display: "Đào", roles: ["mkt"], camp_tokens: ["ph"] }), /mã tệp khách/);
    assert.match(errs({ key: "Dao", display: "Đào", roles: ["mkt"], camp_tokens: ["a-b"] }), /chỉ gồm chữ và số/);
    assert.match(errs({ key: "Dao", display: "Đào", roles: ["sale"], camp_tokens: ["DAO"] }), /chỉ làm Sale không có mã/);
    assert.match(errs({ key: "Dao", display: "Đào", roles: ["sale"], pos_names: ["TÔ  LÂM"] }), /"TÔ LÂM" đã khai cho Xuyến/);
    assert.match(errs({ key: "Dao", display: "Đào", roles: ["sale"], inactive_from: "2026-12-01" }), /chỉ áp cho người chạy quảng cáo/);
    assert.match(errs({ key: "Dao", display: "Đào", roles: ["mkt"], joined: "2026-02-30" }), /Ngày vào phải là ngày có thật/);
    assert.match(errs({ key: "Dao", display: "Đào", roles: ["mkt"], joined: "2026-12-10", inactive_from: "2026-12-01" }), /trước ngày vào/);
    assert.match(errs({ key: "Khong", display: "Ai", roles: ["mkt"] }, false), /Không có người mang mã/);
});
t("người có sẵn trong config: không bỏ vai MKT được; không đổi gì thì không lưu gì; xoá ngày ngừng chạy = null", () => {
    assert.match(S.staffInputErrors(input({ key: "Loc", display: "Lộc", roles: ["sale"] }), FIXTURE.luat, null, false).join(), /không bỏ vai MKT được/);
    const same = input({ key: "Thuong", display: "Thương", full: "Thương", roles: ["mkt", "sale"], inactive_from: "2026-10-01" });
    assert.deepStrictEqual(S.staffInputErrors(same, FIXTURE.luat, null, false), []);
    assert.strictEqual(S.entryFromInput(same, FIXTURE.luat), null);
    assert.deepStrictEqual(S.entryFromInput({ ...same, inactive_from: null }, FIXTURE.luat), { inactive_from: null });
    assert.deepStrictEqual(S.entryFromInput({ ...same, roles: ["mkt"], inactive_from: "2026-11-01" }, FIXTURE.luat), { roles: ["mkt"], inactive_from: "2026-11-01" });
    // Sửa chính mình: mã / tên mình đã khai không bị coi là "của người khác"; mã có sẵn trong config không lưu lại lần nữa.
    const huong = input({ key: "Huong", display: "Hường (mới)", roles: ["mkt"], camp_tokens: ["HƯƠNG", "huong"], pos_names: ["Huong Huong"], inactive_from: "2026-12-22" });
    assert.deepStrictEqual(S.staffInputErrors(huong, FIXTURE.luat, FIXTURE.danh_ba, false), []);
    assert.deepStrictEqual(S.entryFromInput(huong, FIXTURE.luat), { display: "Hường (mới)", camp_tokens: ["HƯƠNG"], pos_names: ["Huong Huong"], inactive_from: "2026-12-22" });
});
t("ô nhiều giá trị: mã camp tách dấu phẩy / dòng, tên tài khoản POS chỉ tách theo dòng", () => {
    assert.deepStrictEqual(S.parseListInput("HƯỜNG, HUONG;  h.uong \n"), ["HƯỜNG", "HUONG", "h.uong"]);
    assert.deepStrictEqual(S.parseListInput("Nguyễn, Văn A\nToasty's Weird\n\n", true), ["Nguyễn, Văn A", "Toasty's Weird"]);
    assert.deepStrictEqual(S.parseListInput(["a", " b ", ""]), ["a", "b"]);
});

console.log("── Soát tên lạ, TKQC mất dấu ──");
const RULES = { ...S.applyStaffDirectory(FIXTURE.luat, FIXTURE.danh_ba), primary_market: "Taiwan", camp_market_tokens_first_segment: ["JP"] };
t("người chạy của camp ≡ vòng báo cáo: ô ngay sau nước; tên kiểu cũ thì ô đầu hoặc ô hai", () => {
    assert.deepStrictEqual(H.campRunner("TW/LOC/PHI/042/Page/1012", RULES), { market: "Taiwan", key: "Loc", segment: "LOC", named: true });
    assert.deepStrictEqual(H.campRunner("Tặng/JAPAN/m.inh/PHI/x", RULES), { market: "Japan", key: "Minh", segment: "m.inh", named: true });
    assert.deepStrictEqual(H.campRunner("TW/HA\u0300/PHI/x", RULES), { market: "Taiwan", key: null, segment: "HA\u0300", named: true });
    assert.deepStrictEqual(H.campRunner("JAPAN", RULES), { market: "Japan", key: null, segment: null, named: true });
    assert.deepStrictEqual(H.campRunner("Lộc/Philippine/042", RULES), { market: "Taiwan", key: "Loc", segment: "Lộc", named: false });
    assert.deepStrictEqual(H.campRunner("Bí Siêu Nụ - 20/11", RULES), { market: "Taiwan", key: null, segment: "Bí Siêu Nụ - 20", named: false });
    // Mã nước chỉ nhận ở ô ĐẦU (JP ở fixture này): 'LOC/JP/…' là tên kiểu cũ của Lộc, không phải camp Nhật thiếu người.
    assert.deepStrictEqual(H.campRunner("LOC/JP/x", RULES), { market: "Taiwan", key: "Loc", segment: "LOC", named: false });
});
t("camp tiêu tiền mà không ra người chạy: gom theo mã, nhiều tiền đứng trước; camp nhận ra thì bỏ qua", () => {
    const rowsIn = [
        { campaign_name: "TW/HÀ/PHI/1/Page/1012", spend: "1500000.4", last_day: "2026-12-20" },
        { campaign_name: "JAPAN/hà/PHI/2/Page/1512", spend: 500000, last_day: "2026-12-22" },
        { campaign_name: "TW/LOC/PHI/3", spend: 9000000, last_day: "2026-12-22" },
        { campaign_name: "TW/NAM/PHI/4", spend: 2500000, last_day: "2026-12-21" },
        { campaign_name: "JAPAN", spend: 100, last_day: "2026-12-01" },
        { campaign_name: "TW/TÚ/PHI/5", spend: 0, last_day: "2026-12-22" },
        // Không có mã nước: ô đầu là tên sản phẩm, KHÔNG phải mã của ai (số thật 23/12/2026) — gom vào dòng mã "".
        { campaign_name: "Bí Siêu Nụ - 20/11", spend: 700000, last_day: "2026-11-28" },
        { campaign_name: "Hoa hồng leo - 21/11", spend: 300000, last_day: "2026-11-26" },
    ];
    const u = H.unknownCampRunners(rowsIn, RULES);
    assert.deepStrictEqual(u.map((x) => [x.token, x.spend_vnd, x.campaigns]), [["NAM", 2500000, 1], ["HÀ", 2000000, 2], ["", 1000100, 3]]);
    assert.deepStrictEqual([u[2].label, u[2].markets, u[2].example], ["", ["Japan"], "JAPAN"], "camp sai quy ước: không nhãn mã, không đoán nước cho camp thiếu mã nước; ví dụ = camp chạy gần nhất");
    assert.deepStrictEqual(u[1].markets, ["Taiwan", "Japan"]);
    assert.strictEqual(u[1].example, "JAPAN/hà/PHI/2/Page/1512", "ví dụ = camp chạy gần nhất");
    assert.strictEqual(u[1].last_day, "2026-12-22");
    // Khai mã "HÀ" trên trang là hết lạ.
    const fixed = S.applyStaffDirectory(RULES, { people: { Ha: { display: "Hà", roles: ["mkt"], camp_tokens: ["HÀ"] } } });
    assert.deepStrictEqual(H.unknownCampRunners(rowsIn, fixed).map((x) => x.token), ["NAM", ""]);
});
t("bỏ một người khỏi danh bạ: đếm camp đã tiêu tiền sẽ mất chủ (chốt chặn nút Xoá); người ngoài team không phải tên lạ", () => {
    const rowsIn = [
        { campaign_name: "TW/MINH/PHI/1", spend: 2000000, last_day: "2026-12-20" },
        { campaign_name: "JAPAN/m.inh/PHI/2", spend: "750000.6", last_day: "2026-12-22" },
        { campaign_name: "TW/LOC/PHI/3", spend: 9000000, last_day: "2026-12-22" },
        { campaign_name: "TW/MINH/PHI/4", spend: 0, last_day: "2026-12-22" },
    ];
    const people = Object.fromEntries(Object.entries(FIXTURE.danh_ba.people).filter(([k]) => k !== "Minh"));
    const after = { ...S.applyStaffDirectory(FIXTURE.luat, { people }), primary_market: "Taiwan" };
    assert.deepStrictEqual(H.orphanedCamps(rowsIn, RULES, after, "Minh"), { campaigns: 2, spend_vnd: 2750001, example: "TW/MINH/PHI/1" });
    assert.deepStrictEqual(H.orphanedCamps(rowsIn, RULES, RULES, "Minh"), { campaigns: 0, spend_vnd: 0, example: "" });
    assert.deepStrictEqual(H.orphanedCamps(rowsIn, RULES, after, "Loc"), { campaigns: 0, spend_vnd: 0, example: "" }, "Lộc có sẵn trong config, không mất camp");
    // Người NGOÀI team (camp_external_tokens / pos_external_rules): vòng báo cáo cố ý loại — không báo thành tên lạ.
    const withExternal = { ...RULES, camp_external_tokens: { KHACH: "DoiTac" }, pos_external_rules: [{ contains: "ĐỐI TÁC", key: "DoiTac" }] };
    const camps = [{ campaign_name: "TW/khach/PHI/9", spend: 5e6, last_day: "2026-12-22" }, { campaign_name: "TW/NAM/PHI/4", spend: 1e6, last_day: "2026-12-21" }];
    assert.deepStrictEqual(H.unknownCampRunners(camps, withExternal).map((x) => x.token), ["NAM"]);
    assert.deepStrictEqual(H.unknownCampRunners(camps, RULES).map((x) => x.token), ["KHACH", "NAM"]);
    const names = [{ name: "Đối Tác A", orders: 9, last_day: "2026-12-22", shops: "TW" }, { name: "Ai Đó", orders: 2, last_day: "2026-12-22", shops: "TW" }];
    assert.deepStrictEqual(H.unknownPosTags(names, withExternal).map((x) => x.name), ["Ai Đó"]);
    assert.deepStrictEqual(H.unknownSellers(names, withExternal).map((x) => x.name), ["Ai Đó"]);
});
t("tag POS lạ / tài khoản lên đơn chưa khai: người đã khai (marketer hay sale) không còn là lạ", () => {
    const tags = [
        { name: "Ai Đó", orders: 12, last_day: "2026-12-22", shops: "TW,JP" },
        { name: "ai  đó", orders: "3", last_day: "2026-12-23", shops: "SA" },
        { name: "Tô Lâm", orders: 39, last_day: "2026-12-22", shops: "SA" },
        { name: "Huong Huong", orders: 5, last_day: "2026-12-22", shops: "TW" },
        { name: "Thuong Thuong", orders: 5, last_day: "2026-12-22", shops: "TW" },
        { name: "unknown", orders: 900, last_day: "2026-12-23", shops: "TW" },
        { name: "Lạ Hai", orders: 1, last_day: "2026-12-02", shops: "" },
    ];
    assert.deepStrictEqual(H.unknownPosTags(tags, RULES), [
        { name: "Ai Đó", orders: 15, last_day: "2026-12-23", shops: ["TW", "JP", "SA"] },
        { name: "Lạ Hai", orders: 1, last_day: "2026-12-02", shops: [] },
    ]);
    const sellers = [
        { name: "Lê Xuyến Nguyên", orders: 594, last_day: "2026-12-23", shops: "TW" },
        { name: "Austin Fortin", orders: 371, last_day: "2026-12-23", shops: "SA,AE" },
        { name: "Thương", orders: 365, last_day: "2026-12-23", shops: "TW" },
        { name: "Nguyễn Văn Lộc", orders: 2, last_day: "2026-12-23", shops: "AE" },
        { name: "Toasty's Weird", orders: 154, last_day: "2026-12-23", shops: "JP" },
    ];
    assert.deepStrictEqual(H.unknownSellers(sellers, RULES).map((x) => x.name), ["Austin Fortin"]);
    // Chưa có danh bạ: luật gốc của bộ thử chỉ nhận chữ LÂM / THƯƠNG — bốn tài khoản còn lại đều là "chưa khai".
    assert.deepStrictEqual(H.unknownSellers(sellers, { ...FIXTURE.luat }).map((x) => x.name),
        ["Lê Xuyến Nguyên", "Austin Fortin", "Toasty's Weird", "Nguyễn Văn Lộc"]);
    assert.strictEqual(H.saleOfSeller("to lam", RULES), "Xuyen");
    assert.strictEqual(H.saleOfSeller("", RULES), null);
});
t("TKQC đang tiêu thì mất dấu: lọc theo giờ + tiền, kèm ước tính tiền ads đang thiếu", () => {
    const rowsIn = [
        { account_id: "1", name: "UAE - 05", last_seen_at: "2026-12-15T01:21:00Z", hours_unseen: "192", spend_before_vnd: 3500000, last_spend_day: "2026-12-14" },
        { account_id: "2", name: "UAE - 06", last_seen_at: "2026-12-15T01:21:00Z", hours_unseen: 192, spend_before_vnd: 7000000, last_spend_day: "2026-12-14" },
        { account_id: "3", name: "TK bỏ lâu", last_seen_at: "2026-11-20T00:00:00Z", hours_unseen: 800, spend_before_vnd: 0, last_spend_day: null },
        { account_id: "4", name: "Vừa chớp", last_seen_at: "2026-12-23T00:00:00Z", hours_unseen: 2, spend_before_vnd: 9000000, last_spend_day: "2026-12-22" },
        // Số thật 23/12/2026: TK tiêu lần cuối 13/12, tới 19/12 mới bị gỡ — đã tự ngừng từ trước, báo cáo không thiếu gì.
        { account_id: "5", name: "Đã ngừng từ trước", last_seen_at: "2026-12-19T04:21:59.942Z", hours_unseen: 94.2, spend_before_vnd: 643390, last_spend_day: "2026-12-13" },
    ];
    const s = H.silentAdAccounts(rowsIn, { minHours: 6, minSpendVnd: 500000 });
    assert.deepStrictEqual(s.map((a) => [a.name, a.hours_unseen, a.spend_before_vnd, a.missing_estimate_vnd, a.still_spending]),
        [["UAE - 06", 192, 7000000, 8000000, true], ["UAE - 05", 192, 3500000, 4000000, true], ["Đã ngừng từ trước", 94.2, 643390, 0, false]]);
});
console.log(`${ok} phép thử danh bạ Nhân sự qua.`);
