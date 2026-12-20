// Nhận tài khoản TikTok trong kho số + chia tiền theo nền tảng (src/lib/talpha/ad-platform.ts).
const assert = require("node:assert");
const P = require("../.test-build/ad-platform.js");
assert.strictEqual(P.isTikTokAccount("TikTok - Dzus - 1"), true);
assert.strictEqual(P.isTikTokAccount("Linh Thy Hoang"), false);
assert.strictEqual(P.isTikTokAccount(null), false);
assert.strictEqual(P.accountLabel("TikTok - Dzus - 1"), "Dzus - 1");
assert.strictEqual(P.accountLabel("Linh Thy Hoang"), "Linh Thy Hoang");
assert.deepStrictEqual(P.splitSpend([{ account_name: "TikTok - A", spend: 5 }, { account_name: "B", spend: 7 }, { account_name: null, spend: 1 }]), { meta: 8, tiktok: 5 });
const find = P.orderAdFinder([{ ad_id: "m1" }, { ad_id: "" }, { ad_id: "m2" }]);
assert.strictEqual(find({ ad_id: "m1", utm_content: "m2" }), 0);           // ad_id đứng trước
assert.strictEqual(find({ ad_id: null, utm_content: "m2" }), 2);
assert.strictEqual(find({ ad_id: "la", utm_content: "m2" }), 2);
assert.strictEqual(find({ ad_id: null, utm_content: "Content 1" }), undefined);
assert.strictEqual(find({ ad_id: "", utm_content: "" }), undefined);       // dòng camp không có mã QC
console.log("ad-platform: đạt");
