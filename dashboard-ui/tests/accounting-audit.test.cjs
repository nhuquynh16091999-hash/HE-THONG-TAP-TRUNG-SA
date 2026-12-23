/** Agent kế toán (23/12/2026) — bộ soát thuần. Số lấy theo hình dạng thật của sao kê Nhật tháng 11–12/2026. */
const assert = require("assert");
const { auditAccounting, auditSourcePaths } = require("../.test-build/accounting-audit/audit.js");
const { AUDIT_DEFAULTS, resolveAuditConfig } = require("../.test-build/accounting-audit/config.js");
const { ruleSummary, acceptAiSummary } = require("../.test-build/accounting-audit/summary.js");
const { withStatus } = require("../.test-build/accounting-audit/status.js");

let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log("  ✓", name); };
const ctx = { today: "2026-12-23", markets: [{ code: "JP", display: "Nhật Bản" }] };
const ok = (body) => ({ ok: true, status: 200, path: "", body });
const period = (ngay, phai, o = {}) => ({
    ngay, phai_nhan_vnd: phai, trang_thai: phai < 0 ? "am" : "khop", so_dong: 5, phi_rmb: 144, don_phi: 3, tru_vao_dai: null, lech_bank_vnd: null, phi_sai: [],
    luong: { rmb: 100, tru_rmb: [{ so: 40 }], rmb_rong: 60, tru_vnd: [], chenh_vnd: 0, ...(o.luong || {}) }, ...o.k,
});
const cod = (o = {}) => ok({
    market: { code: "JP", symbol: "¥", rate_vnd: 160 }, lech: [], khong_co_don: [], tra_hai_lan: [],
    don: [{ order_id: "J1", order_date: "2026-12-20", nhom: "da_giao", cod_local: 9999, trang_thai: "Giao thành công", khach: "Tên Khách" },
        { order_id: "J2", order_date: "2026-11-20", nhom: "da_giao", cod_local: 6999, da_tra: { ky: "x", so_tien: 6999 } }],
    ...o, so: { ky: [period("2026-12-18", 5e6), period("2026-12-11", 4e6)], tien_ve: { con_lai_da_giao: { vnd_uoc: 1.5e6 } }, tong_quan: { ky_cho_nhap: 0 }, ...(o.so || {}) },
});
const ledger = (rows = [["J1", 9999], ["J2", 6999]]) => ok({ rows: rows.map(([order_no, cod_local]) => ({ order_no, cod_local, status: "Delivered" })) });
const run = (src) => auditAccounting(src, AUDIT_DEFAULTS, ctx);
const ids = (r) => r.findings.map((f) => f.id);

t("sổ sạch → không báo gì; đã giao = đã trả + chờ trả", () => {
    const r = run({ cod_JP: cod(), ledger_JP: ledger() });
    assert.deepStrictEqual(ids(r), []);
    const d = r.delivered[0];
    assert.deepStrictEqual([d.ledger_delivered, d.delivered, d.paid, d.waiting], [2, 2, 1, 1]);
    assert.ok(r.passed.length >= 4);
});
t("hai màn lệch đơn / lệch tiền → nguy cấp, nêu đúng mã đơn", () => {
    const r = run({ cod_JP: cod(), ledger_JP: ledger([["J1", 9999], ["J2", 7999], ["J3", 1], ["J4", 1]]) });
    const f = r.findings.find((x) => x.id === "khop-don:JP");
    assert.strictEqual(f.severity, "critical");
    assert.ok(f.evidence.some((x) => x.startsWith("J3")) && f.evidence.some((x) => x.startsWith("J2: tiền")));
});
t("một mã đơn hai kiện khác tiền (Singapore S1041) → không báo lệch giả", () => {
    const c = cod(); c.body.don.push({ order_id: "J1", order_date: "2026-12-20", nhom: "da_giao", cod_local: 5000 });
    assert.ok(!ids(run({ cod_JP: c, ledger_JP: ledger([["J1", 5000], ["J2", 6999], ["J1", 9999]]) })).includes("khop-don:JP"));
});
t("Nhật 04/12: phép tính không ra (đọc sót đơn) + phí 1.291 tệ một kiện (đọc yên thành tệ)", () => {
    const r = run({ cod_JP: cod({ so: { ky: [period("2026-12-04", 2e6, { luong: { rmb: 0, tru_rmb: [{ so: 1038.84 }], rmb_rong: -626.79 }, k: { phi_rmb: 10330, don_phi: 8 } })] } }), ledger_JP: ledger() });
    assert.ok(ids(r).includes("phep-tinh:JP") && ids(r).includes("phi-la:JP"));
});
t("kỳ âm: đã có dòng trừ đúng số ở kỳ sau thì thôi, chưa thì báo; quãng 14 ngày = thiếu kỳ", () => {
    const ky = [period("2026-12-18", -28943407), period("2026-11-06", 32926269, { luong: { tru_vnd: [{ loai: "ky_truoc", so: 14027698 }] } }), period("2026-10-23", -14027698)];
    const r = run({ cod_JP: cod({ so: { ky } }), ledger_JP: ledger() });
    const f = r.findings.find((x) => x.id === "ky-am:JP");
    assert.strictEqual(f.money_vnd, 28943407);
    assert.strictEqual(f.evidence.length, 1);
    assert.ok(ids(r).includes("thieu-ky:JP"));
});
t("trả gấp đôi (J1036) → nêu rõ gấp đôi", () => {
    const r = run({ cod_JP: cod({ lech: [{ order_id: "J1036", cod_don: 6999, tra: 13998 }] }), ledger_JP: ledger() });
    assert.match(r.findings.find((x) => x.id === "tra-sai:JP").detail, /gấp đôi/);
});
t("chưa có sao kê nào → báo số đơn đã giao đang nằm ở đối tác", () => {
    const r = run({ cod_JP: cod({ so: { ky: [] } }), ledger_JP: ledger() });
    assert.ok(ids(r).includes("chua-co-sao-ke:JP") === false, "đơn mới 3 ngày thì chưa báo");
    const old = cod({ so: { ky: [] } }); old.body.don[0].order_date = "2026-11-01";
    assert.ok(ids(run({ cod_JP: old, ledger_JP: ledger() })).includes("chua-co-sao-ke:JP"));
});
t("Lãi lỗ: phí một kiện phi lý, thiếu giá vốn, trống vận hành; màn không đọc được thì nói rõ", () => {
    const income = ok({ nuoc: [{ code: "JP", ten: "Nhật Bản", tk: { kien: { tong: { n: 349, cod: 630320320 } }, du_kien: { phi: { di: 314352114 } }, thieu_gia_von: 219 } }], van_hanh: { items: [] }, missing_months: [] });
    const r = run({ cod_JP: cod(), ledger_JP: ledger(), income, ads_recon: { ok: false, status: 500, path: "", body: null } });
    for (const id of ["phi-kien:JP", "thieu-gia-von", "thieu-van-hanh"]) assert.ok(ids(r).includes(id), id);
    assert.deepStrictEqual(r.missing_sources, ["ads_recon"]);
});
t("kết quả không chứa tên khách", () => {
    const r = run({ cod_JP: cod({ so: { ky: [period("2026-12-18", 5e6)], tien_ve: { tuoi: { da_giao: { qua_han: { so_don: 1, vnd_uoc: 1e6 } } } } } }), ledger_JP: ledger() });
    assert.ok(ids(r).includes("qua-han:JP") && !JSON.stringify(r).includes("Tên Khách"));
});
t("AI tóm tắt: số có trong danh sách thì nhận, số lạ thì bỏ cả đoạn", () => {
    const r = run({ cod_JP: cod({ lech: [{ order_id: "J1036", cod_don: 6999, tra: 13998 }] }), ledger_JP: ledger() });
    assert.strictEqual(acceptAiSummary({ tom_tat: "Nhật Bản trả lệch 6.999 ¥.", lam_truoc: ["Hỏi NAZA"] }, r).source, "ai");
    assert.strictEqual(acceptAiSummary({ tom_tat: "Mất khoảng 45 triệu.", lam_truoc: ["Hỏi NAZA"] }, r), null);
    assert.strictEqual(acceptAiSummary(null, r), null);
    assert.match(ruleSummary(r).text, /1 việc/);
});
t("đánh dấu đã xử lý: số đổi thì hiện lại; lỗi mới / đã hết so với hôm trước", () => {
    const f = (id, title) => ({ id, title, severity: "warning" });
    const mk = (at, findings) => ({ at, result: { findings } });
    const v = withStatus([mk("2026-12-23T01:05:00Z", [f("a", "A 5 đơn"), f("b", "B")]), mk("2026-12-22T01:05:00Z", [f("a", "A 4 đơn"), f("c", "C")])],
        { a: { title: "A 4 đơn" }, b: { title: "B" } });
    assert.deepStrictEqual(v.findings.map((x) => [x.is_new, !!x.handled]), [[false, false], [true, true]]);
    assert.deepStrictEqual(v.cleared, ["C"]);
});
t("nguồn: Sổ đơn các nước đọc từ xa về (so mọi ngày); ngưỡng sai kiểu thì bỏ qua", () => {
    const p = auditSourcePaths("2026-12-23", [{ code: "TW", display: "" }, { code: "JP", display: "" }]);
    assert.match(p.ledger_JP, /from=2025-11-18&to=2026-12-23/);
    assert.ok(!p.cod_TW);
    assert.strictEqual(resolveAuditConfig({ period_gap_days: "x", mismatch_orders: 5 }).period_gap_days, 13);
    assert.strictEqual(resolveAuditConfig({ mismatch_orders: 5 }).mismatch_orders, 5);
});
console.log(`\n${pass} phép thử Agent kế toán qua.`);
