// Hồ sơ sản phẩm (20/12/2026; khuôn mới 21/12/2026): khoá món, nước của hồ sơ, câu cần bằng chứng, chữ đưa AI theo nước, chuyển hồ sơ
// 17 ô cũ, tag ảnh, đọc ghi chú đơn, bản nháp soạn sẵn.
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

// Nước của hồ sơ: UAE LDP dùng phần của UAE; danh sách nước không có nước gộp nhóm.
assert.strictEqual(P.countryOf("AEL"), "AE");
assert.strictEqual(P.countryOf("tw"), "TW");
const countries = P.profileCountries();
const codes = countries.map((c) => c.code);
for (const c of ["TW", "SG", "AE", "JP", "VN", "SA"]) assert.ok(codes.includes(c), `thiếu nước ${c}`);
assert.ok(!codes.includes("AEL"), "UAE LDP phải gộp vào UAE");
assert.strictEqual(new Set(codes).size, codes.length);
assert.ok(P.shopsOfCountries(["AE"]).includes("AEL") && P.shopsOfCountries(["AE"]).includes("AE"));
assert.deepStrictEqual(P.shopsOfCountries(["TW"]), ["TW"]);
assert.strictEqual(P.keyCountry("AE:JEWELRY - 01"), "AE");
assert.strictEqual(P.keyCountry("VN:HẠT GIỐNG MÙNG TƠI"), "VN");
assert.strictEqual(P.keyCountry("011"), null);

// Câu nói mạnh — ô nội dung chung + phần riêng nước; mục "KHÔNG ĐƯỢC NÓI" không xét. Chỉ cảnh báo, không chặn duyệt (21/12/2026).
const base = { name: "Dây chuyền", content: "## Mô tả\nDây chuyền mặt tim" };
const withContent = (extra) => ({ ...base, content: `${base.content}\n\n${extra}` });
const R = (info) => P.riskyClaims(info).length;
assert.deepStrictEqual(P.approvalErrors(base), []);
assert.strictEqual(R(withContent("## Chất liệu\n18K Saudi Gold (AU750)")), 1);
assert.strictEqual(R(withContent("## Khách hay hỏi\nH: Real gold?\nĐ: Yes, pawnable anywhere")) > 0, true);
assert.strictEqual(R(withContent("Vàng thật, không xi mạ")), 1);
assert.strictEqual(R(withContent("## Công dụng\nChữa khỏi bệnh đau khớp")), 1);
assert.strictEqual(R({ ...base, countries: { AE: "Real gold 18K, 149 AED" } }), 1);
assert.strictEqual(P.riskyClaims({ ...base, countries: { AE: "Real gold 18K" } })[0].field, "Riêng AE");
assert.strictEqual(R(withContent("## Chất liệu\nThép không gỉ mạ vàng 18K")), 0);
assert.strictEqual(R(withContent("Đây là thực phẩm bổ sung, không phải thuốc chữa bệnh")), 0);
assert.strictEqual(R(withContent("## KHÔNG ĐƯỢC NÓI\nVàng thật 18K, cầm được")), 0);
assert.strictEqual(R(withContent("Không được nói là vàng thật")), 0);
// Câu nói mạnh không chặn duyệt, có hay không có bằng chứng.
assert.deepStrictEqual(P.approvalErrors(withContent("## Chất liệu\n18K Saudi Gold (AU750), pawnable")), []);
assert.deepStrictEqual(P.approvalErrors({ ...withContent("## Chất liệu\n18K (AU750)"), evidence: "Phiếu kiểm định số 123" }), []);
assert.deepStrictEqual(P.approvalErrors({ name: "", content: "" }).length, 2);
assert.strictEqual(R({ ...base, aliases: "real gold necklace", camp_names: "18K GOLD" }), 0);   // không nói với khách
assert.strictEqual(P.approvalErrors({}).length, 2);
assert.ok(P.approvalErrors({ name: "A", content: P.CONTENT_TEMPLATE }).includes("Chưa có nội dung chung"), "khung chưa điền không phải nội dung");

// Chia mục.
assert.deepStrictEqual(P.splitSections("mở đầu\n## Mô tả\nA\n\n## Trống\n\n### Hỏi đáp ##\nH: x"), [
    { title: "", body: "mở đầu" }, { title: "Mô tả", body: "A" }, { title: "Hỏi đáp", body: "H: x" },
]);
assert.ok(P.isForbiddenTitle("KHÔNG ĐƯỢC NÓI") && P.isForbiddenTitle("Cấm nói") && P.isForbiddenTitle("không nói với khách") && !P.isForbiddenTitle("Mô tả"));

// Chữ đưa AI: bằng chứng / tên camp / từ khoá không vào; điều cấm đứng đầu, rồi phần riêng ĐÚNG nước, rồi nội dung chung.
const full = {
    name: "Dây chuyền", camp_names: "SET 9", aliases: "birthstone", evidence: "BI-MAT",
    content: "## Mô tả\nThép mạ vàng\n\n## KHÔNG ĐƯỢC NÓI\nKhông hứa giao 2 ngày",
    countries: { AE: "1 set 149 AED", JP: "1 set 7.499 yên" },
};
const ae = P.renderProfile(full, "AE");
// MỘT dòng (gộp main 26/12/2026): ai-chatbot/text.ts → groundingText bỏ cả dòng này khỏi căn cứ khi soát câu trả lời.
assert.ok(ae.startsWith("KHÔNG ĐƯỢC NÓI VỚI KHÁCH: Không hứa giao 2 ngày\n"), ae);
assert.ok(ae.includes("149 AED") && !ae.includes("yên") && ae.includes("Mô tả:\nThép mạ vàng"));
assert.ok(ae.indexOf("149 AED") < ae.indexOf("Thép mạ vàng"), "phần nước đứng trước phần chung (hồ sơ dài bị cắt đuôi)");
for (const hidden of ["BI-MAT", "SET 9", "birthstone"]) assert.ok(!ae.includes(hidden), hidden);
assert.ok(!P.renderProfile(full, "TW").includes("AED"), "nước chưa có phần riêng: chỉ phần chung");
const all = P.renderProfile(full);
assert.ok(all.includes("RIÊNG AE:\n1 set 149 AED") && all.includes("RIÊNG JP:\n1 set 7.499 yên") && !all.includes("BI-MAT"));

// Làm sạch.
assert.deepStrictEqual(P.sanitizeInfo({ name: "  A ", la: "bỏ", content: 5, countries: { tw: "x", AE: "  ", SG: " 69 SGD ", "A E": "y" } }), { name: "A", countries: { SG: "69 SGD" } });
assert.deepStrictEqual(P.sanitizeInfo({ custom_tags: [{ name: " Bảng size ", when: "Khách hỏi size" }, { name: "bảng SIZE" }, { name: "" }] }).custom_tags, [{ name: "Bảng size", when: "Khách hỏi size" }]);
assert.strictEqual(P.sanitizeInfo({ content: "x".repeat(9000) }).content.length, P.PROFILE_LIMITS.content);

// Đủ chưa: tên, nội dung chung, phần riêng mỗi nước đang bán.
assert.deepStrictEqual(P.completeness(full, ["AE", "TW", "AE"]), { filled: 3, total: 4, missing: ["Phần riêng TW"] });
assert.deepStrictEqual(P.completeness({}, []).filled, 0);

// Hồ sơ 17 ô cũ → khuôn mới.
assert.ok(P.isLegacyInfo({ name: "A", pricing: "Đài Loan: 799 NT$" }));
assert.ok(!P.isLegacyInfo({ name: "A", aliases: "b" }));
assert.ok(!P.isLegacyInfo({ name: "A", content: "x", description: "cũ" }));
const legacy = {
    name: "Bộ đá tháng sinh", aliases: "birthstone", evidence: "Hoá đơn 1", description: "Dây chuyền + bông tai", faq: "H: Đen không?\nĐ: Không", forbidden: "Không nói vàng thật",
    pricing: "Đài Loan: 1 bộ 799 NT$\nSingapore: 1 bộ 69 SGD\nUAE, theo đơn gần đây: 1 bộ 149 AED\nNhật: 1 bộ 7.499 yên\nĐã miễn phí ship.",
    shipping: "Đài Loan, Singapore: giao 7–10 ngày. COD.\nGiao 7–10 ngày. Đài Loan nhận tại 7-11, Nhật qua Japan Post.",
};
const conv = P.fromLegacy(legacy, { countries });
assert.deepStrictEqual(Object.keys(conv.info.countries).sort(), ["AE", "JP", "SG", "TW"]);
assert.strictEqual(conv.info.countries.TW, "Đài Loan: 1 bộ 799 NT$\nĐài Loan, Singapore: giao 7–10 ngày. COD.");
assert.strictEqual(conv.info.countries.SG, "Singapore: 1 bộ 69 SGD\nĐài Loan, Singapore: giao 7–10 ngày. COD.");
assert.strictEqual(conv.info.countries.AE, "UAE, theo đơn gần đây: 1 bộ 149 AED");
assert.strictEqual(conv.info.countries.JP, "Nhật: 1 bộ 7.499 yên");
assert.deepStrictEqual(conv.unsure, ["Giao 7–10 ngày. Đài Loan nhận tại 7-11, Nhật qua Japan Post."]);
assert.ok(conv.info.content.includes("## Giá\nĐã miễn phí ship.") && conv.info.content.includes("Nhật qua Japan Post"));
assert.ok(conv.info.content.startsWith("## Mô tả\nDây chuyền + bông tai") && conv.info.content.endsWith("## KHÔNG ĐƯỢC NÓI\nKhông nói vàng thật"));
assert.ok(!conv.info.content.includes("799 NT$"), "giá đã về đúng nước thì không lặp ở phần chung");
assert.strictEqual(conv.info.evidence, "Hoá đơn 1");
assert.strictEqual(conv.info.aliases, "birthstone");
// Món chỉ bán một nước (khoá "VN:…"): mọi dòng về nước đó, không có dòng nào "không rõ".
const vn = P.readProfile("VN:HẠT GIỐNG MÙNG TƠI", { name: "Mùng tơi", description: "Hạt", pricing: "4 gói 49.000đ", shipping: "Giao 2–5 ngày toàn quốc." });
assert.deepStrictEqual(vn.info.countries, { VN: "4 gói 49.000đ\nGiao 2–5 ngày toàn quốc." });
assert.deepStrictEqual(vn.unsure, []);
assert.ok(vn.legacy && vn.legacy.pricing === "4 gói 49.000đ");
// Hồ sơ khuôn mới đọc lại y nguyên.
assert.deepStrictEqual(P.readProfile("011", full), { info: P.sanitizeInfo(full), legacy: null, unsure: [] });

// Tag ảnh.
assert.deepStrictEqual(P.sanitizeImageTags(["greeting", "variant: Tháng 9 ", "variant:tháng 9", "custom:Bảng size", "bogus", "variant:", "variant", 5, "feedback", "greeting"]),
    ["greeting", "variant:Tháng 9", "custom:Bảng size", "feedback"]);
assert.strictEqual(P.imageTagLabel("variant:Tháng 9"), "Mẫu · Tháng 9");
assert.strictEqual(P.imageTagLabel("custom:Bảng size"), "Bảng size");
assert.strictEqual(P.imageTagLabel("certificate"), "Giấy chứng nhận");
assert.strictEqual(P.imageKindOf(["greeting", "feedback"]), "feedback");
assert.strictEqual(P.imageKindOf(["variant:Tháng 9"]), "product");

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

// Bản nháp soạn sẵn (khuôn 17 ô): chuyển được, không tự mang câu cần bằng chứng, đúng khoá.
const seed = JSON.parse(fs.readFileSync(path.join(__dirname, "../../config/product_profiles_seed.json"), "utf8")).products;
for (const [key, raw] of Object.entries(seed)) {
    const p = P.readProfile(key, raw);
    assert.ok(p.legacy && p.info.name && P.splitSections(p.info.content || "").length, `nháp ${key} không chuyển được`);
    assert.deepStrictEqual(P.riskyClaims(p.info), [], `nháp ${key} có câu cần bằng chứng`);
    const [shop, name] = key.includes(":") ? key.split(":") : ["TW", key];
    assert.strictEqual(P.productKey(shop, name), key, `nháp ${key} sai khoá`);
}
// Tin chào / tin nhắc theo nước (21/12/2026): mã nước hợp lệ, cắt độ dài; có câu cần bằng chứng thì cũng soát; chữ cho AI theo món.
{
    const info = P.sanitizeInfo({ name: "Bộ dây chuyền tim", content: "## Mô tả\nDây chuyền", countries: { AE: "1 set 149 AED" },
        greetings: { AE: "Hello\n---\n149 AED", xx: "bỏ", TW: " " }, reminders: { AE: "Còn hàng ạ" } });
    assert.deepStrictEqual(info.greetings, { AE: "Hello\n---\n149 AED" });
    assert.deepStrictEqual(info.reminders, { AE: "Còn hàng ạ" });
    assert.ok(!P.isLegacyInfo({ greetings: { AE: "x" }, description: "cũ" }), "có greetings = khuôn mới");
    assert.ok(P.riskyClaims({ ...info, greetings: { AE: "Real 18K gold vàng thật" } }).some((r) => r.field === "Tin chào AE"));
    const k = P.focusKnowledge(info, "AE", "Camp này giảm còn 129 AED");
    assert.ok(k.startsWith("SẢN PHẨM KHÁCH ĐANG HỎI: Bộ dây chuyền tim"));
    assert.ok(k.includes("1 set 149 AED") && k.includes("Camp này giảm còn 129 AED"));
    assert.ok(!k.includes("Hello"), "tin chào không vào kiến thức");
    assert.ok(!P.focusKnowledge(info, "TW").includes("149 AED"), "nước khác không thấy giá UAE");
}

console.log(`product-profile: OK (${Object.keys(seed).length} bản nháp)`);
