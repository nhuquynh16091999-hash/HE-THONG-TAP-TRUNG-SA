// Hồ sơ sản phẩm (20/12/2026): khoá món, câu cần bằng chứng, đọc ghi chú đơn, bản nháp soạn sẵn.
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const P = require("../.test-build/product-profile.js");

// Một món = một khoá; không dồn cả nhóm.
assert.strictEqual(P.productKey("AE", "Jewelry - 01"), "AE:JEWELRY - 01");
assert.notStrictEqual(P.productKey("AE", "Jewelry - 01"), P.productKey("AE", "Jewelry - 08"));
assert.strictEqual(P.productKey("AEL", "Jewelry - 08"), P.productKey("AE", "jewelry -  08"));         // UAE LDP chung kho UAE
assert.notStrictEqual(P.productKey("SA", "Jewelry - 01"), P.productKey("AE", "Jewelry - 01"));        // cùng tên, khác món
assert.notStrictEqual(P.productKey("VN", "Hạt giống Khổ qua rừng"), P.productKey("VN", "Hạt giống Mùng Tơi"));
assert.strictEqual(P.productKey("TW", "097"), P.productKey("JP", "097 - SET 30"));
assert.strictEqual(P.productKey("TW", "011"), P.productKey("SG", "011-ATTL birth month set"));
assert.strictEqual(P.productKey("TW", "Gold Heart Chain Necklace"), P.productKey("JP", "Gold Heart Chain Necklace"));
assert.strictEqual(P.productKey("TW", " "), "");

// Câu cần bằng chứng.
const base = { name: "Dây chuyền", description: "Dây chuyền mặt tim" };
assert.deepStrictEqual(P.approvalErrors(base), []);
assert.strictEqual(P.approvalErrors({ ...base, material: "18K Saudi Gold (AU750)" }).length, 1);
assert.strictEqual(P.approvalErrors({ ...base, faq: "H: Real gold?\nĐ: Yes, pawnable anywhere" }).length, 1);
assert.strictEqual(P.approvalErrors({ ...base, material: "Vàng thật, không xi mạ" }).length, 1);
assert.strictEqual(P.approvalErrors({ ...base, benefits: "Chữa khỏi bệnh đau khớp" }).length, 1);
assert.deepStrictEqual(P.approvalErrors({ ...base, material: "Thép không gỉ mạ vàng 18K" }), []);
assert.deepStrictEqual(P.approvalErrors({ ...base, description: "Đây là thực phẩm bổ sung, không phải thuốc chữa bệnh" }), []);
assert.deepStrictEqual(P.approvalErrors({ ...base, forbidden: "Không nói là vàng thật, 18K" }), []);
assert.deepStrictEqual(P.approvalErrors({ ...base, material: "18K (AU750)", evidence: "Phiếu kiểm định số 123" }), []);
assert.strictEqual(P.approvalErrors({}).length, 2);

// Bằng chứng là nội bộ, không vào chữ cho AI.
const text = P.renderProfile({ ...base, evidence: "BI-MAT", forbidden: "x", material: "Thép" });
assert.ok(!text.includes("BI-MAT") && text.startsWith("KHÔNG ĐƯỢC NÓI VỚI KHÁCH: x") && text.includes("Thép"));
assert.deepStrictEqual(P.sanitizeInfo({ name: "  A ", la: "bỏ", faq: 5 }), { name: "A" });

// Ghi chú đơn: chỉ lấy combo, link, tên món — không lấy tên / SĐT / địa chỉ.
const note = "Name: Maria | Phone: 0501234567 | Product: Gold Zircon Cross Necklace | Package: Buy 2 necklaces: 199 AED | https://www.antalo.io.vn/gold-zircon-cross-necklace?fbclid=abc";
assert.strictEqual(P.comboFromNote(note), "Buy 2 necklaces: 199 AED");
assert.strictEqual(P.landingProductFromNote(note), "Gold Zircon Cross Necklace");
assert.strictEqual(P.landingFromNote(note), "https://www.antalo.io.vn/gold-zircon-cross-necklace");
assert.strictEqual(P.comboFromNote("khách Maria 0501234567 hẹn giao chiều"), null);

// Máy chủ chỉ tải từ tên miền đã khai (chặn gọi vào mạng trong).
for (const u of ["http://www.antalo.io.vn/a", "https://127.0.0.1/a", "https://antalo.io.vn.evil.com/a", "https://antalo.io.vn:8443/a", "https://u:p@antalo.io.vn/a", "https://antalo.io.vn/"]) assert.strictEqual(P.ownLandingUrl(u), null, u);
for (const u of ["http://content.pancake.vn/a.png", "https://169.254.169.254/a.png", "https://content.pancake.vn.evil.com/a.png", "file:///etc/passwd"]) assert.strictEqual(P.ownImageUrl(u), false, u);
assert.deepStrictEqual(P.imagesFromHtml('<img src="https://content.pancake.vn/a.png"><img src="https://content.pancake.vn/a.png"><img src="https://evil.com/b.png">'), ["https://content.pancake.vn/a.png"]);

// Bản nháp soạn sẵn: ô hợp lệ, không tự mang câu cần bằng chứng.
const seed = JSON.parse(fs.readFileSync(path.join(__dirname, "../../config/product_profiles_seed.json"), "utf8")).products;
for (const [key, info] of Object.entries(seed)) {
    assert.deepStrictEqual(P.sanitizeInfo(info), info, `nháp ${key} có ô lạ / quá dài`);
    assert.deepStrictEqual(P.riskyClaims(info), [], `nháp ${key} có câu cần bằng chứng`);
    const [shop, name] = key.includes(":") ? key.split(":") : ["TW", key];
    assert.strictEqual(P.productKey(shop, name), key, `nháp ${key} sai khoá`);
}
console.log(`product-profile: OK (${Object.keys(seed).length} bản nháp)`);
