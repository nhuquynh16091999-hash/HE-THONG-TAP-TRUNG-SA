// Tải nhiều file sao kê một lượt (lib/talpha/statement-batch.ts).
const assert = require("node:assert");
const B = require("../.test-build/statement-batch.js");
let n = 0;
const t = (name, fn) => { fn(); n++; console.log("  ✓", name); };
const f = (name, lastModified = 0) => ({ name, lastModified });
const r = (name, period, replaced = [], ok = true) => ({ name, ok, period, rows: 1, replaced, notes: [] });

console.log("── Tải nhiều sao kê ──");
t("xếp tuần cũ trước theo NGÀY, không theo chữ (6/11 trước 13/11); không ngày để cuối", () => {
    const out = B.orderStatementFiles([f("la.csv"), f("COD 2026-11-13.xlsx"), f("COD 2026-11-6.xlsx"), f("COD 2026-10-30.xlsx")]);
    assert.deepStrictEqual(out.map((x) => x.name), ["COD 2026-10-30.xlsx", "COD 2026-11-6.xlsx", "COD 2026-11-13.xlsx", "la.csv"]);
});
t("hai file cùng tuần: bản lưu về máy sau được gửi sau (thắng)", () => {
    const out = B.orderStatementFiles([f("COD 2026-11-27 (1).xlsx", 200), f("COD 2026-11-27.xlsx", 100)]);
    assert.strictEqual(out[1].name, "COD 2026-11-27 (1).xlsx");
});
t("file thay file cùng lượt → đếm MỘT kỳ, kỳ cũ có sẵn vẫn báo đã thay", () => {
    let l = B.addUploadResult([], r("COD 2026-11-27.xlsx", "2026-11-27", ["cũ trên sổ.xlsx"]));
    l = B.addUploadResult(l, r("COD 2026-11-27 (1).xlsx", "2026-11-27", ["COD 2026-11-27.xlsx"]));
    l = B.addUploadResult(l, { ...r("hỏng.xlsx", null, [], false), error: "x" });
    assert.deepStrictEqual(B.summarizeUpload(l), { saved: 1, superseded: 1, failed: 1 });
    assert.strictEqual(l[0].supersededBy, "COD 2026-11-27 (1).xlsx");
    assert.deepStrictEqual(l[1].replaced, []);
    assert.strictEqual(B.sortUploadResults(l)[0].name, "hỏng.xlsx");
});
t("quá số kỳ giữ → bỏ NGÀY cũ nhất, không bỏ kỳ mới dù kỳ mới tải trước", () => {
    const list = ["2026-12-18", "2026-12-11", "2026-10-02", "2026-10-09"];
    assert.deepStrictEqual(B.keepNewestPeriods(list, (x) => x, 3), ["2026-12-18", "2026-12-11", "2026-10-09"]);
    assert.strictEqual(B.keepNewestPeriods(list, (x) => x, 4), list);
});
t("nhận file Nhật qua tên, không nhầm 'cập nhật'", () => {
    assert.ok(B.isJpFile("A.SỸ ANH ĐỐI SOÁT COD NHẬT 2026-11-27.xlsx".normalize("NFD")));
    assert.ok(!B.isJpFile("ĐỐI SOÁT COD TAIWAN cập nhật 2026-11-27.xlsx"));
    assert.ok(!B.isJpFile("AT ĐỐI SOÁT COD SINGAPORE 2026-12-4.xlsx"));
});
console.log(`${n} phép thử đạt`);
