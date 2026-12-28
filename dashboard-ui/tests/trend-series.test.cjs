/** Dãy điểm cho biểu đồ xu hướng tab Tổng quan: gộp tuần, tỉ lệ, trung bình 7 ngày. */
const assert = require("assert");
const { buildTrend, MAX_DAILY_POINTS } = require("../.test-build/trend-series.js");

let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log("  ✓", name); };
const day = (i, extra = {}) => ({
    date: new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10), // 01/10/2026 là thứ Năm
    ads: 10, ads_tiktok: 4, don: 2, doanh_so: 100, ...extra,
});
const days = (n) => Array.from({ length: n }, (_, i) => day(i));

console.log("── Biểu đồ xu hướng ──");
t("khoảng ngắn: mỗi ngày một điểm, tách Facebook / TikTok", () => {
    const { weekly, points } = buildTrend(days(3), "2026-12-28");
    assert.strictEqual(weekly, false);
    assert.strictEqual(points.length, 3);
    assert.deepStrictEqual([points[0].label, points[0].adsFacebook, points[0].adsTiktok, points[0].adsPct, points[0].costPerOrder], ["01/10", 6, 4, 10, 5]);
});
t("ngày không có doanh số / đơn: tỉ lệ là null, không phải 0", () => {
    const [p] = buildTrend([day(0, { doanh_so: 0, don: 0 })], "").points;
    assert.strictEqual(p.adsPct, null);
    assert.strictEqual(p.costPerOrder, null);
});
t("trung bình 7 ngày: trống tới khi đủ 7 ngày, bỏ ngày đang chạy", () => {
    const list = days(9);
    const { points } = buildTrend(list, list[8].date);
    assert.strictEqual(points[5].salesAverage, null);
    assert.strictEqual(points[6].salesAverage, 100);
    assert.strictEqual(points[8].inProgress, true);
    assert.strictEqual(points[8].salesAverage, null);
});
t("khoảng dài gộp tuần từ thứ Hai, tổng giữ nguyên, tỉ lệ = tổng ÷ tổng", () => {
    const list = days(MAX_DAILY_POINTS + 1);
    list[5] = day(5, { ads: 90, doanh_so: 300 });
    const { weekly, points } = buildTrend(list, "");
    assert.strictEqual(weekly, true);
    assert.deepStrictEqual([points[0].from, points[0].to, points[1].from, points[1].to], ["2026-10-01", "2026-10-04", "2026-10-05", "2026-10-11"]);
    assert.strictEqual(points.reduce((s, p) => s + p.sales, 0), list.reduce((s, d) => s + d.doanh_so, 0));
    assert.ok(Math.abs(points[1].adsPct - (150 / 900) * 100) < 1e-9);
});
console.log(`trend-series: ${pass} phép thử đạt`);
