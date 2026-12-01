// node commands.test.js   (không gọi mạng, không cần cài zca-js)
const assert = require("assert");
const { parseCommand, adsHelpMessage, dayBefore, splitMarket, sharedHelpMessage } = require("./commands");
const { plainText } = require("./tg_text");

const MARKETER_LIST = [
    { key: "Loc", ten: "Lộc" }, { key: "SAnh", ten: "Sỹ Anh" }, { key: "Thai", ten: "Thái" },
    { key: "Thuong", ten: "Thương" }, { key: "Quynh", ten: "Quỳnh" }, { key: "Thang", ten: "Thắng" },
];
const TODAY = "2026-09-15";
const parse = (text) => parseCommand(text, { today: TODAY, nguoi: MARKETER_LIST });

let ok = 0;
const t = (name, actual, expected) => { assert.deepStrictEqual(actual, expected, `${name}: ra ${JSON.stringify(actual)}`); ok++; };

// Không phải lệnh → bot im. Tin báo cáo của chính bot cũng đi qua bộ đọc này.
t("chữ thường không phải lệnh", parse("báo cáo cho anh với"), null);
t("tin báo cáo của bot", parse("🏆 TỔNG TEAM — 14/09\n💰 Tiền ads: 3.317.956đ"), null);
t("lệnh lạ", parse("/kho"), null);
t("/vandon", parse("/vandon"), { lenh: "vandon" });
t("/vd viết tắt, hoa thường", parse(" /VD "), { lenh: "vandon" });
t("/vận đơn có dấu", parse("/vậnđơn"), { lenh: "vandon" });
t("/vandon sg → chỉ Singapore", parse("/vandon sg"), { lenh: "vandon", nuoc: "SG" });
t("/vd Singapore có hoa", parse("/vd Singapore"), { lenh: "vandon", nuoc: "SG" });
t("/vandon đài loan có dấu", parse("/vandon Đài Loan"), { lenh: "vandon", nuoc: "TW" });
t("/vandon uae → chỉ UAE", parse("/vandon uae"), { lenh: "vandon", nuoc: "AE" });
t("/vd Dubai", parse("/vd Dubai"), { lenh: "vandon", nuoc: "AE" });
t("/vandon chữ lạ → lỗi nhưng vẫn là lệnh vận đơn", parse("/vandon abc").lenh, "vandon");
t("rỗng", parse(""), null);

t("/baocao = số hôm nay, đủ tin", parse("/baocao"), { lenh: "baocao", ngay: TODAY, homNay: true, loc: null });
t("/BaoCao hoa thường", parse("  /BaoCao "), { lenh: "baocao", ngay: TODAY, homNay: true, loc: null });
t("/bc viết tắt", parse("/bc"), { lenh: "baocao", ngay: TODAY, homNay: true, loc: null });
t("hôm qua có dấu", parse("/baocao hôm qua"), { lenh: "baocao", ngay: "2026-09-14", homNay: false, loc: null });
t("homqua không dấu", parse("/baocao homqua"), { lenh: "baocao", ngay: "2026-09-14", homNay: false, loc: null });
t("hôm nay ghi rõ", parse("/baocao hôm nay"), { lenh: "baocao", ngay: TODAY, homNay: true, loc: null });
t("ngày dd/mm", parse("/baocao 14/09"), { lenh: "baocao", ngay: "2026-09-14", homNay: false, loc: null });
t("ngày d/m", parse("/baocao 3/9"), { lenh: "baocao", ngay: "2026-09-03", homNay: false, loc: null });
t("ngày có năm", parse("/baocao 30/08/2026"), { lenh: "baocao", ngay: "2026-08-30", homNay: false, loc: null });
t("ngày = hôm nay thì là số đang chạy", parse("/baocao 15/09"), { lenh: "baocao", ngay: TODAY, homNay: true, loc: null });

t("một người, có dấu", parse("/baocao Lộc"), { lenh: "baocao", ngay: TODAY, homNay: true, loc: "Lộc" });
t("một người, không dấu", parse("/baocao thuong"), { lenh: "baocao", ngay: TODAY, homNay: true, loc: "Thương" });
t("Sỹ Anh viết S.Anh", parse("/baocao S.Anh"), { lenh: "baocao", ngay: TODAY, homNay: true, loc: "Sỹ Anh" });
t("Sỹ Anh viết sy anh", parse("/baocao sy anh"), { lenh: "baocao", ngay: TODAY, homNay: true, loc: "Sỹ Anh" });
t("ghép ngày + người", parse("/baocao homqua Thắng"), { lenh: "baocao", ngay: "2026-09-14", homNay: false, loc: "Thắng" });
t("ghép người + ngày", parse("/baocao quỳnh 14/09"), { lenh: "baocao", ngay: "2026-09-14", homNay: false, loc: "Quỳnh" });
t("chỉ TỔNG TEAM", parse("/baocao team"), { lenh: "baocao", ngay: TODAY, homNay: true, loc: "team" });
t("tổng không dấu", parse("/baocao tong homqua"), { lenh: "baocao", ngay: "2026-09-14", homNay: false, loc: "team" });

t("ngày chưa tới", parse("/baocao 16/09"), { loi: "Ngày 16/09 chưa tới — chưa có số." });
t("ngày không có thật", parse("/baocao 31/02"), { loi: "Ngày \"31/02\" không có thật. Viết kiểu /baocao 14/09." });
t("người lạ", parse("/baocao Hùng"), { loi: "Không hiểu \"Hùng\". Gõ /bot xem cách dùng." });

t("/canhbao", parse("/canhbao"), { lenh: "canhbao" });
t("/cảnh báo có dấu", parse("/cảnhbáo"), { lenh: "canhbao" });
t("/bot", parse("/bot"), { lenh: "trogiup" });

t("hôm qua của ngày đầu tháng", dayBefore("2026-10-01"), "2026-09-30");

// 30/11/2026 — thẻ ngày: /baocao trần là thẻ hôm nay; "chitiet" (nút 📋 Chi tiết camp) là bản đủ kèm camp.
t("/baocao chitiet", parse("/baocao chitiet"), { lenh: "baocao", ngay: TODAY, homNay: true, loc: "chitiet" });
t("/baocao Chi Tiết", parse("/baocao Chi Tiết").loc, "chitiet");
t("/bc camp", parse("/bc camp").loc, "chitiet");
t("/baocao homqua chitiet", parse("/baocao homqua chitiet"), { lenh: "baocao", ngay: dayBefore(TODAY), homNay: false, loc: "chitiet" });
t("/baocao trần = thẻ hôm nay", parse("/baocao").loc, null);

const helpText = plainText(adsHelpMessage({ at: "08:30", toi: "22:00", nguoi: MARKETER_LIST }));
assert.ok(helpText.includes("Tự gửi 08:30 (kết quả hôm qua) và 22:00 (kết quả hôm nay)") && helpText.includes("/baocao homqua Lộc") && helpText.includes("/canhbao"), helpText);
ok++;

// 01/12/2026 — NHÓM CHUNG (nhiều nước một nhóm): tên nước ghi sau lệnh được tách ra, phần còn lại là lệnh như cũ.
const CODES = ["TW", "SG", "AE", "JP", "VN", "AEL"];
t("nhóm chung: /vandon tw", splitMarket("/vandon tw", CODES), { nuoc: "TW", text: "/vandon" });
t("nhóm chung: tên đầy đủ có dấu, đứng giữa lệnh", splitMarket("/baocao việt nam homqua", CODES), { nuoc: "VN", text: "/baocao homqua" });
t("nhóm chung: 'uae ldp' không bị bắt thành 'uae'", splitMarket("/baocao uae ldp Lộc", CODES), { nuoc: "AEL", text: "/baocao Lộc" });
t("nhóm chung: 'uae' trần là UAE", splitMarket("/canhbao UAE", CODES), { nuoc: "AE", text: "/canhbao" });
t("nhóm chung: cách viết của talpha_rules (sgp, nhật)", [splitMarket("/baocao 14/09 sgp team", CODES).nuoc, splitMarket("/gio nhật", CODES).nuoc], ["SG", "JP"]);
// 01/12/2026 — mở Ả Rập Saudi (mã shop SA): gõ saudi / sa / ksa đều nhận, khi nhóm có nước đó.
t("nhóm chung: saudi / sa / ksa (01/12/2026)", ["/baocao saudi homqua", "/canhbao SA", "/baocao ksa team"].map((x) => splitMarket(x, [...CODES, "SA"])),
    [{ nuoc: "SA", text: "/baocao homqua" }, { nuoc: "SA", text: "/canhbao" }, { nuoc: "SA", text: "/baocao team" }]);
t("nhóm chung: nhóm chưa có Saudi thì 'saudi' không bị bắt", splitMarket("/baocao saudi", CODES), { nuoc: null, text: "/baocao saudi" });
t("nhóm chung: không ghi tên nước → lệnh nguyên", splitMarket("/baocao homqua Thái", CODES), { nuoc: null, text: "/baocao homqua Thái" });
t("nhóm chung: nước không thuộc nhóm thì không nhận", splitMarket("/vandon tw", ["SG", "JP"]), { nuoc: null, text: "/vandon tw" });
t("nhóm chung: lệnh sau khi tách vẫn đọc được", parse(splitMarket("/baocao tw homqua thuong", CODES).text), { lenh: "baocao", ngay: "2026-09-14", homNay: false, loc: "Thương" });
const NUOC = [{ ma: "TW", ten: "Đài Loan", flag: "🇹🇼" }, { ma: "SG", ten: "Singapore", flag: "🇸🇬" }, { ma: "AE", ten: "UAE", flag: "🇦🇪" }, { ma: "JP", ten: "Nhật Bản", flag: "🇯🇵" }];
const sharedHelp = plainText(sharedHelpMessage({ cacNuoc: NUOC, at: "08:30", capNhat: "mỗi giờ (phút 30, 09:30 → 23:30)", nguoi: MARKETER_LIST, coVanDon: true, coMoiGio: true }));
assert.ok(sharedHelp.includes("Nhóm này nhận số của 4 thị trường: 🇹🇼 Đài Loan · 🇸🇬 Singapore · 🇦🇪 UAE · 🇯🇵 Nhật Bản")
    && sharedHelp.includes("gửi 08:30 (lần duy nhất trong ngày nhóm nghe chuông), sau đó mỗi giờ (phút 30, 09:30 → 23:30) bot tự cập nhật tại chỗ — không bắn thêm tin.")
    && sharedHelp.includes("• 📊 Ads tổng —") && sharedHelp.includes("• 📦 Vận đơn tổng —") && sharedHelp.includes("• 🇹🇼 Đài Loan · 🇸🇬 Singapore · 🇦🇪 UAE … — vào riêng một thị trường (số của từng thị trường chỉ nằm ở đây)")
    && sharedHelp.includes("📊 Tổng quan · 📦 Vận đơn (danh sách khách + câu nhắn soạn sẵn; dài thì lật trang ◀ ▶) · 📋 Camp · 🔥 Đốt tiền · 📅 Hôm qua · ⏰ Theo page; ⬅️ Tổng để quay lại")
    && sharedHelp.includes("/vandon tw") && sharedHelp.includes("/baocao tw Lộc") && sharedHelp.includes("/phutrach tw") && sharedHelp.includes("/gio jp")
    && sharedHelp.includes("tw · sg · ae · jp") && !sharedHelp.includes("🔄"), sharedHelp);
ok++;

console.log(`commands.test.js: ${ok}/${ok} PASS`);
