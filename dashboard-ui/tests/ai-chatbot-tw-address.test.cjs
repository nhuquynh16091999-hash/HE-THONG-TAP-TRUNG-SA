// node tests/ai-chatbot-tw-address.test.cjs (chạy qua npm test — tsc dựng .test-build/ai-chatbot trước)
// Kiểm tra địa chỉ Đài Loan bằng danh sách hành chính chính thức, không gọi mạng (31/12/2026 — Tuân: "check địa chỉ như bên UAE" · "tải
// toàn bộ dữ liệu hành chính về db rồi check" · "cần gì phải check onl"). Dữ liệu mẫu: tests/fixtures/tw_county.xml = nguyên file
// County_h_10906.xml của bưu điện Đài (Chunghwa Post, dữ liệu mở). Địa chỉ thử lấy dạng từ đơn POS Đài thật (đã đổi số).
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const B = "../.test-build/ai-chatbot/";
const T = require(B + "tw-address.js");
const AL = require(B + "address-lookup.js");
const S = require(B + "settings.js");
const G = require(B + "generator.js");

const ROWS = T.parseTwCounty(fs.readFileSync(path.join(__dirname, "fixtures/tw_county.xml"), "utf8"));
const RULES = require(path.join(__dirname, "../../config/talpha_rules.json")).ai_chatbot;

let ok = 0;
const t = (name, fn) => { try { fn(); ok++; console.log("  ✓", name); } catch (e) { console.error("  ✗", name); throw e; } };
/** Kết quả khớp → chuỗi gọn để so: "屏東縣萬丹鄉 913 ~" (~ = khớp lỏng), "city:桃園市", "none". */
const show = (m) => (m.kind === "district" ? m.rows.map((r) => `${r.city}${r.district} ${r.zip}`).join(" | ") + (m.loose ? " ~" : "")
    : m.kind === "city" ? `city:${m.cities.join(",")}${m.loose ? " ~" : ""}` : "none");
const match = (text, ctx) => show(T.matchTwAddress(text, ROWS, ctx));

t("đọc file bưu điện: 368 quận / huyện, mã 3 số, chữ Hán + tiếng Anh; đảo xa (Đông Sa, Điếu Ngư) bỏ", () => {
    assert.strictEqual(ROWS.length, 368);
    assert.deepStrictEqual(ROWS[0], { zip: "100", city: "臺北市", district: "中正區", cityEn: "Taipei City", districtEn: "Zhongzheng Dist." });
    assert.ok(!ROWS.some((r) => /釣魚|沙群島/.test(r.city + r.district)));
    assert.strictEqual(T.parseTwCounty("<html>trang lỗi</html>").length, 0);
});
t("địa chỉ chữ Hán (dạng đơn POS thật): đúng quận + mã; giản thể / 台 cũng nhận", () => {
    assert.strictEqual(match("932屏東縣新園鄉仙吉路9-2號"), "屏東縣新園鄉 932");
    assert.strictEqual(match("臺北市信義區建國南路25巷25-2號2樓"), "臺北市信義區 110");
    assert.strictEqual(match("台中市豐原區豐西里豐社路57巷12之3號"), "臺中市豐原區 420");
    assert.strictEqual(match("新竹縣新埔鎮照門里照鏡5之1號"), "新竹縣新埔鎮 305");
    assert.strictEqual(match("延壽街9號11號1樓 桃園區 桃園市 Taiwan"), "桃園市桃園區 330");
    assert.strictEqual(match("桃园市芦竹区南工路一段11号"), "桃園市蘆竹區 338");
});
t("chữ Hán: tên đường trùng tên quận không tính ('中正路'); tên ngắn trong tên dài không tính ('南區' trong '安南區'); tên bỏ đuôi ghép với tên kề", () => {
    assert.strictEqual(match("中正路100號"), "none");
    assert.strictEqual(match("台南安南區"), "臺南市安南區 709");
    assert.strictEqual(match("台北信義區"), "臺北市信義區 110");
    assert.strictEqual(match("桃園中壢中正路"), "桃園市中壢區 320");
    assert.strictEqual(match("桃園"), "city:桃園市", "tên trần trùng thành phố lẫn quận → thành phố");
});
t("tiếng Anh pinyin + phiên âm kiểu cũ (Wade-Giles / Tongyong) — khớp lỏng ghi '~' để AI hỏi lại khách", () => {
    assert.strictEqual(match("245 DACHENG TOWN SHIP NANPING RD CHANG HUA Country TAIWAN ROC 527"), "彰化縣大城鄉 527");
    assert.strictEqual(match("No. 211, Wenya St, Wenya Village, East District, Chiayi City, 600"), "嘉義市東區 600");
    assert.strictEqual(match("104_6 fan she Lane_3 Shiang she_tsun Wantan Shiang Pingtung  Hsien  Taiwan"), "屏東縣萬丹鄉 913 ~");
    assert.strictEqual(match("Jhongli Dist Taoyuan"), "桃園市中壢區 320 ~");
    assert.strictEqual(match("Panchiao"), "新北市板橋區 220 ~");
    assert.strictEqual(match("Chu Pei"), "新竹縣竹北市 302 ~");
    assert.strictEqual(match("Xinzhuang district new taipei city"), "新北市新莊區 242");
    assert.strictEqual(match("Kaohsiung Fengshan"), "高雄市鳳山區 830");
    assert.strictEqual(match("Ilan Luodong"), "宜蘭縣羅東鎮 265");
});
t("tiếng Anh: tên đường ('Zhongzheng Rd') / từ chỉ hướng ('East Rd') không phải quận; từ đứng sau quyết định loại", () => {
    assert.strictEqual(match("No. 5 Zhongzheng Rd, Xinyi Dist, Keelung"), "基隆市信義區 201");
    assert.strictEqual(match("East Rd. Tainan"), "city:臺南市");
    assert.strictEqual(match("Taoyuan Dist., Taoyuan City"), "桃園市桃園區 330");
    assert.strictEqual(match("Hsinchu City East District"), "新竹市東區 300");
    assert.strictEqual(match("Taoyuan"), "city:桃園市");
});
t("quận trùng tên: lọc theo thành phố khách ghi (cả ở tin khác — ngữ cảnh), rồi mã bưu chính; còn nhiều thì liệt kê", () => {
    assert.strictEqual(match("信義區松仁路"), "臺北市信義區 110 | 基隆市信義區 201");
    assert.strictEqual(match("信義區松仁路", "I live in Keelung"), "基隆市信義區 201");
    assert.strictEqual(match("Xinyi District 110"), "臺北市信義區 110");
    assert.strictEqual(match("Hsinchu"), "city:新竹市,新竹縣");
});
t("kết quả cho router (cùng khuôn tra bản đồ): một nơi / nhiều nơi / chỉ thành phố / chưa nạp danh sách", () => {
    const one = T.twLookup(["Wantan", "Pingtung"], ROWS);
    assert.strictEqual(one.length, 1);
    assert.match(one[0].hits[0].place, /^Wandan Township, Pingtung County 913 \(屏東縣萬丹鄉\) — spelled differently/);
    assert.match(AL.renderLookup(one), /→ All results are ONE place: Wandan Township, Pingtung County 913/);
    const two = T.twLookup(["信義區"], ROWS);
    assert.strictEqual(AL.distinctPlaces(two).length, 2);
    assert.match(AL.renderLookup(two), /2 DIFFERENT places/);
    const city = T.twLookup(["Taoyuan"], ROWS);
    assert.match(city[0].hits[0].place, /Taoyuan City \(桃園市\) — city \/ county only, the district \/ township is not given/);
    assert.deepStrictEqual(T.twLookup(["Zhongli"], []), [{ query: "Zhongli", hits: [], error: "chưa nạp danh sách quận / huyện Đài Loan" }]);
    assert.deepStrictEqual(T.twLookup([" "], ROWS), []);
});
t("luật thật: Đài tra bằng danh sách trong kho (không bản đồ), nguồn bưu điện Đài, mẫu nhận ở cửa hàng + số nhà 'No. 100' + dặn AI", () => {
    const s = S.normalizeSettings(RULES).settings;
    assert.deepStrictEqual(s.address_lookup.offline_countries, ["tw"]);
    assert.ok(AL.lookupAvailable({ ...s.address_lookup, enabled: false }, "tw"), "tắt bản đồ vẫn tra được Đài");
    assert.ok(!AL.lookupAvailable({ ...s.address_lookup, enabled: false }, "ae"));
    assert.deepStrictEqual(s.postal_sources.TW, { url: "https://www.post.gov.tw/post/download/County_h_10906.xml", format: "tw_county", refresh_days: 90, min_rows: 300 });
    const tw = s.order_countries.TW;
    assert.strictEqual(tw.lookup_country, "tw");
    const pickup = new RegExp(tw.pickup_pattern, "iu");
    for (const x of ["7-11 pick up", "7-ELEVEN receipt", "FamilyMart Zhongli", "全家 中壢店", "桃中門市", "seven eleven"]) assert.ok(pickup.test(x), x);
    for (const x of ["No. 7, Lane 110", "my family", "Zhongli Dist"]) assert.ok(!pickup.test(x), x);
    assert.ok(G.hasHouseNumber("No. 100, Zhongzheng Rd.", tw.house_number_pattern));
    assert.ok(tw.address_notes.length === 2 && tw.address_notes.some((n) => n.includes("7-ELEVEN")));
});

console.log(`\n${ok} phép thử địa chỉ Đài Loan qua`);
