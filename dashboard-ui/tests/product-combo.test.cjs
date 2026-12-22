// Combo sản phẩm chỉ có trên dashboard (21/12/2026): làm sạch món lẻ, mẫu, tách combo thành món lẻ khi lên đơn.
const assert = require("node:assert");
const C = require("../.test-build/product-combo.js");

assert.strictEqual(C.comboNameError(" "), "Đặt tên combo (ít nhất 2 ký tự)");
assert.strictEqual(C.comboNameError("Birthstone - combo"), null);
assert.ok(C.comboNameError("x".repeat(81)));

const items = new Map([["n1", "Dây chuyền tháng 1"], ["r1", "Nhẫn tháng 1"], ["n2", "Dây chuyền tháng 2"], ["box", "Hộp quà"]]);
const parts = C.sanitizeParts([
    { variation_id: "n1", qty: 1, variant: " January " },
    { variation_id: "r1", qty: "2", variant: "january" },
    { variation_id: "n1", qty: 1, variant: "JANUARY" },          // trùng món + mẫu → gộp số lượng
    { variation_id: "n2", qty: 0, variant: "February" },          // số lượng < 1 → 1
    { variation_id: "box", qty: 99 },                              // mọi mẫu, tối đa 20
    { variation_id: "la", qty: 1 },                                // món lạ → bỏ
    null, "x",
], items);
assert.deepStrictEqual(parts, [
    { variation_id: "n1", name: "Dây chuyền tháng 1", qty: 2, variant: "January" },
    { variation_id: "r1", name: "Nhẫn tháng 1", qty: 2, variant: "january" },
    { variation_id: "n2", name: "Dây chuyền tháng 2", qty: 1, variant: "February" },
    { variation_id: "box", name: "Hộp quà", qty: 20, variant: "" },
]);
assert.deepStrictEqual(C.sanitizeParts("không phải mảng", items), []);
assert.deepStrictEqual(C.comboVariants(parts), ["January", "February"]);

// Lên đơn: 2 combo January → món của January × 2 + món mọi mẫu × 2; mẫu khác bỏ.
assert.deepStrictEqual(C.partsForOrder(parts, "january", 2), [
    { variation_id: "n1", qty: 4 }, { variation_id: "r1", qty: 4 }, { variation_id: "box", qty: 40 },
]);
assert.strictEqual(C.partsForOrder(parts, null, 1), null);          // combo có mẫu mà không nói mẫu nào → không đoán
assert.strictEqual(C.partsForOrder(parts, "March", 1), null);       // mẫu không có
assert.strictEqual(C.partsForOrder([], "January", 1), null);        // chưa khai món lẻ
const plain = C.sanitizeParts([{ variation_id: "n1", qty: 1 }, { variation_id: "r1", qty: 1 }], items);
assert.deepStrictEqual(C.partsForOrder(plain, null, 3), [{ variation_id: "n1", qty: 3 }, { variation_id: "r1", qty: 3 }]);
assert.strictEqual(C.partsForOrder(plain, null, 0), null);

console.log("product-combo: OK");
