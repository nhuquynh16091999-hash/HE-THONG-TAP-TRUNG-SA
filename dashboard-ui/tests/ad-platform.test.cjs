// Nhận tài khoản TikTok trong kho số + chia tiền theo nền tảng (src/lib/talpha/ad-platform.ts).
const assert = require("node:assert");
const P = require("../.test-build/ad-platform.js");
assert.strictEqual(P.isTikTokAccount("TikTok - Dzus - 1"), true);
assert.strictEqual(P.isTikTokAccount("Linh Thy Hoang"), false);
assert.strictEqual(P.isTikTokAccount(null), false);
assert.strictEqual(P.accountLabel("TikTok - Dzus - 1"), "Dzus - 1");
assert.strictEqual(P.accountLabel("Linh Thy Hoang"), "Linh Thy Hoang");
assert.deepStrictEqual(P.splitSpend([{ account_name: "TikTok - A", spend: 5 }, { account_name: "B", spend: 7 }, { account_name: null, spend: 1 }]), { meta: 8, tiktok: 5 });
const find = P.orderAdFinder([
    { ad_id: "m1", campaign_id: "c1", account_name: "Linh Thy Hoang" },
    { ad_id: "", campaign_id: "1884", account_name: "TikTok - Dzus - 1" },
]);
assert.strictEqual(find({ ad_id: "m1", utm_id: "1884" }), 0);      // ad_id đứng trước
assert.strictEqual(find({ ad_id: null, utm_id: "1884" }), 1);
assert.strictEqual(find({ ad_id: null, utm_id: "c1" }), undefined); // mã camp Meta: giữ cách ghép cũ
assert.strictEqual(find({ ad_id: "khac", utm_id: null }), undefined);
console.log("ad-platform: đạt");
