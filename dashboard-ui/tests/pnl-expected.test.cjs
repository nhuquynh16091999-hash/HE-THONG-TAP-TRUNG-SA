/**
 * Doanh thu dự kiến theo tỉ lệ giao (tab Tổng quan + P&L). Chỗ sai là số lãi sai: doanh thu dự kiến
 * tính trên một bộ đơn, ô Doanh số tính trên bộ đơn khác.
 */
const assert = require("assert");
const { expectedByDeliveryRate } = require("../.test-build/pnl-expected.js");

let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log("  ✓", name); };
const approx = (a, b, eps = 0.01) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);

const RATES = { TW: { r: 0.8 }, AE: { r: 0.5 } };

console.log("── Doanh thu dự kiến ──");
t("tab nước cộng đúng bằng dòng Tổng: mỗi nước nhân tỉ lệ giao của nó", () => {
    const x = expectedByDeliveryRate({
        markets: [{ code: "TW", doanh_so: 1000 }, { code: "AE", doanh_so: 1000 }],
        days: [{ date: "2026-11-01", doanh_so: 2000 }],
        market_days: [{ code: "TW", date: "2026-11-01", doanh_so: 1000 }, { code: "AE", date: "2026-11-01", doanh_so: 1000 }],
        delivery_rates: RATES,
    });
    approx(x.revenue, 1300);
    approx(x.periodRate, 0.65);
});
t("dòng Tổng lớn hơn tab nước (số ngoài tab nước): phần dư lấy tỉ lệ bình quân", () => {
    const x = expectedByDeliveryRate({
        markets: [{ code: "TW", doanh_so: 1000 }, { code: "AE", doanh_so: 1000 }],
        days: [{ date: "2026-11-01", doanh_so: 2400 }],
        market_days: [{ code: "TW", date: "2026-11-01", doanh_so: 1000 }, { code: "AE", date: "2026-11-01", doanh_so: 1000 }],
        delivery_rates: RATES,
    });
    approx(x.revenue, 1300 + 400 * 0.65);
});
t("tab nước lớn hơn dòng Tổng (29/11/2026: tab nước gồm cả đơn chưa gán marketer): tính trên doanh số dòng Tổng", () => {
    // Shop AE có thêm 1000 đơn chưa gán: tab nước AE 2000, dòng Tổng (người trong team) vẫn 2000.
    const x = expectedByDeliveryRate({
        markets: [{ code: "TW", doanh_so: 1000 }, { code: "AE", doanh_so: 2000 }],
        days: [{ date: "2026-11-01", doanh_so: 2000 }],
        market_days: [{ code: "TW", date: "2026-11-01", doanh_so: 1000 }, { code: "AE", date: "2026-11-01", doanh_so: 2000 }],
        delivery_rates: RATES,
    });
    // Tỉ lệ giao của ngày theo cơ cấu nước: (1000×0,8 + 2000×0,5) ÷ 3000 = 0,6 → 2000 × 0,6.
    approx(x.revenue, 1200);
    approx(x.periodRate, 0.6);
    assert.ok(x.periodRate <= 1, "tỉ lệ giao cả kỳ không được vượt 100%");
});

console.log(`pnl-expected: ${pass} phép thử qua`);
