// Camp → Sản phẩm (21/12/2026): nhận món từ tên camp, chọn tay thắng, ai thấy camp nào.
const assert = require("node:assert");
const M = require("../.test-build/camp-match.js");

const SET9 = "UAE MESS/TUÂN/PHI/SET 9/Marikit Gold UAE/19-12";
const opt = (key, name, countries, campNames = []) => ({ key, name, countries, campNames });
const J05 = opt("AE:JEWELRY - 05", "Jewelry - 05", ["AE"]);
const BIRTH = opt("011", "Dây chuyền đá tháng sinh", ["TW", "SG", "JP"]);

// Nước của camp: UAE MESS → UAE, shop AE, hồ sơ AE. UAE LDP dùng phần của UAE.
assert.deepStrictEqual(M.campPlace(SET9), { market: "UAE", shop: "AE", country: "AE" });
assert.strictEqual(M.campPlace("UAELDP/LOC/PHI/SET 9/Page/12-12").country, "AE");

// Chưa ai nhớ "SET 9" → chưa nhận ra; nhớ rồi → tự nhận theo tên gọi trong camp.
assert.deepStrictEqual(M.matchCamp(SET9, [J05, BIRTH]), { key: null, how: "none" });
const J05set9 = { ...J05, campNames: ["Set 9", "Marikit"] };
assert.deepStrictEqual(M.matchCamp(SET9, [J05set9, BIRTH]), { key: "AE:JEWELRY - 05", how: "camp_name" });
// Gõ khác kiểu vẫn khớp (khoảng trắng, hoa thường, số 0 đứng trước).
assert.strictEqual(M.matchCamp("UAE MESS/TUÂN/PHI/set 09/Marikit Gold UAE/19-12", [J05set9]).key, "AE:JEWELRY - 05");
// Hai món cùng nhớ một tên → không đoán.
assert.strictEqual(M.matchCamp(SET9, [J05set9, opt("AE:JEWELRY - 06", "Jewelry - 06", ["AE"], ["SET 9"])]).key, null);
// Món không bán ở nước của camp thì không nhận.
assert.strictEqual(M.matchCamp(SET9, [{ ...BIRTH, campNames: ["SET 9"] }]).key, null);

// Chọn tay thắng mọi cách tự nhận; món chọn tay không còn → về tự nhận.
assert.deepStrictEqual(M.matchCamp(SET9, [J05set9, J05, BIRTH], "011"), { key: "011", how: "manual" });
assert.deepStrictEqual(M.matchCamp(SET9, [J05set9], "XYZ"), { key: "AE:JEWELRY - 05", how: "camp_name" });

// Mã 3 số trong ô sản phẩm; tên món của shop nước không đặt mã (UAE "Jewelry - 05").
assert.deepStrictEqual(M.matchCamp("TW/LOC/PHI/011/Page Đài/12-12", [BIRTH]), { key: "011", how: "code" });
assert.deepStrictEqual(M.matchCamp("UAE/LOC/Jewelry - 05/Page UAE/12-12", [J05]), { key: "AE:JEWELRY - 05", how: "shop_name" });
// Camp thử, tên không đúng quy ước → không nhận.
assert.strictEqual(M.matchCamp("UAE/LOC/TEST/Page UAE/12-12", [J05set9]).key, null);
assert.strictEqual(M.matchCamp("camp lạ", [J05set9]).key, null);

// Nhớ tên gọi: thêm cuối, không trùng.
assert.strictEqual(M.addCampName("", "SET 9"), "SET 9");
assert.strictEqual(M.addCampName("Marikit, set 9", "SET 9"), "Marikit, set 9");
assert.strictEqual(M.addCampName("Marikit", "SET 9"), "Marikit, SET 9");
assert.deepStrictEqual(M.splitCampNames(" a ,b;; c\n"), ["a", "b", "c"]);
assert.ok(M.knowsCampName(J05set9, "SET 9"));
assert.ok(!M.knowsCampName(J05, "SET 9"));

// Ai thấy camp nào: giám đốc hết · leader camp nước mình · marketer camp mang tên mình.
assert.strictEqual(M.marketerOfUser("Tuân"), "Tuan");
assert.strictEqual(M.marketerOfUser("tuan"), "Tuan");
assert.strictEqual(M.marketerOfUser("Hồ Sỹ Anh"), "SAnh");
assert.strictEqual(M.marketerOfUser("Người lạ"), null);
const who = (role, markets, name, full = false) => ({ full, role, markets, name });
assert.ok(M.campVisible(who("director", [], "Sỹ Anh", true), SET9));
assert.ok(M.campVisible(who("leader", ["UAE"], "Ai đó"), SET9));
assert.ok(!M.campVisible(who("leader", ["Taiwan"], "Ai đó"), SET9));
assert.ok(M.campVisible(who("marketer", ["UAE"], "Tuân"), SET9));
assert.ok(!M.campVisible(who("marketer", ["UAE"], "Lộc"), SET9));
assert.ok(!M.campVisible(who("marketer", ["Taiwan"], "Tuân"), SET9));

// Camp → page (21/12/2026): ô trang của tên camp so với tên page Pancake — trùng nguyên thắng, khớp một phần phải duy nhất.
const P = require("../.test-build/camp-product.js");
assert.strictEqual(P.campPageText(SET9), "Marikit Gold UAE");
assert.strictEqual(P.campPageText("LADI/SAUDI/LOC/Jewelry - 02/Malabar Shop JWR/9-12/Set dây chuyền"), "Malabar Shop JWR");
assert.strictEqual(P.campPageText("UAE MESS/TUÂN/PHI/SET 9/19-12"), null);   // thiếu ô trang: ô sau sản phẩm là ngày
assert.strictEqual(M.campOnPage(SET9, "Marikit Gold UAE"), "exact");
assert.strictEqual(M.campOnPage(SET9, "marikit  gold uae"), "exact");
assert.strictEqual(M.campOnPage(SET9, "Almira Royal Jewels"), null);
const pages = [{ page_id: "1", name: "Velmora Jewels" }, { page_id: "2", name: "Velmora Jewels SGP" }, { page_id: "3", name: "Marikit Gold UAE" }];
assert.strictEqual(M.pageOfCamp("SINGAPORE MESS/HƯỜNG/PHI/VÒNG CỎ 4 LÁ/Velmora Jewels SGP/18-12", pages).page_id, "2");
assert.strictEqual(M.pageOfCamp("TAIWAN MESS/HƯỜNG/PHI/VÒNG CỎ 4 LÁ/Velmora Jewels/15-12", pages).page_id, "1");
assert.strictEqual(M.pageOfCamp("UAE MESS/TUÂN/PHI/SET 9/Marikit Gold/19-12", pages).page_id, "3");   // ghi thiếu đuôi
assert.strictEqual(M.pageOfCamp("UAE MESS/TUÂN/PHI/SET 9/Velmora/19-12", pages), null);           // khớp hai page → không đoán
assert.strictEqual(M.pageOfCamp("UAE LDP/THÁI/PHI/SET 3/ Aurevia Jewels/17-12", pages), null);

// Camp landing (ô đầu có LDP / LADI) — không cần nối món cho AI.
for (const n of ["UAE LDP/THÁI/PHI/SET 3/ Aurevia Jewels/17-12", "UAELDP/LOC/PHI/SET 9/Page/12-12", "SING LDP/THƯƠNG/PHI/VÒNG 2 MÀU/Aurevia Collection/11-12",
    "LADI/SAUDI/LOC/Jewelry - 02/Malabar Shop JWR/9-12/Set dây chuyền", "JAPAN-LDP/THƯƠNG/PHI/VÒNG TRÁI TYM 2/Lunessa Jewelry/13-12"]) {
    assert.strictEqual(M.campIsLanding(n), true, n);
}
assert.strictEqual(M.campIsLanding(SET9), false);
assert.strictEqual(M.campIsLanding("TAIWAN MESS/HƯỜNG/PHI/VÒNG CỎ 4 LÁ/Velmora Jewels/15-12"), false);
// Camp chưa nhận ra page: cùng nước (mã shop) với page, không landing, không khớp page nào trên Pancake.
const known = [...pages, { page_id: "4", name: "Birthstone Story UAE" }];
assert.strictEqual(M.campUnmatched("UAE MESS/TUÂN/PHI/SET 9/Marikt Gld/19-12", "AE", known), true);          // gõ sai tên page
assert.strictEqual(M.campUnmatched("UAE MESS/TUÂN/PHI/SET 9/19-12", "ae", known), true);                     // thiếu ô trang
assert.strictEqual(M.campUnmatched(SET9, "AE", known), false);                                               // đã thuộc page
assert.strictEqual(M.campUnmatched("UAE MESS/TUÂN/PHI/BIRTHSTONE 3/Birthstone Story UAE/18-12", "AE", known), false); // page khác (không AI)
assert.strictEqual(M.campUnmatched("UAE MESS/TUÂN/PHI/SET 9/Marikt Gld/19-12", "JP", known), false);         // khác nước
assert.strictEqual(M.campUnmatched("UAE LDP/THÁI/PHI/SET 3/ Aurevia Jewels/17-12", "AEL", known), false);    // landing
assert.strictEqual(M.campUnmatched("UAE MESS/TUÂN/PHI/SET 9/Marikt Gld/19-12", null, known), false);         // page chưa có nước

console.log("camp-match: OK");
