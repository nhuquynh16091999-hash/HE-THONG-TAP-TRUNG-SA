// node tests/pancake.test.cjs (chạy qua npm test — tsc dựng .test-build trước)
// Đếm tin nhắn Pancake theo page cho nước Meta không báo mess (Nhật, 09/10/2026).
// Mẫu hội thoại lấy đúng dạng API trả về ngày 09/10/2026 (giờ UTC không ghi múi).
const assert = require("assert");
const P = require("../.test-build/pancake.js");

let ok = 0;
const t = (name, fn) => { try { fn(); ok++; console.log("  ✓", name); } catch (e) { console.error("  ✗", name); throw e; } };

console.log("── Pancake: tin nhắn theo page ──");
t("tên page chuẩn hoá — kiểu chữ trang trí, hoa thường, dấu câu", () => {
    assert.strictEqual(P.normalizePageName("𝑱𝒂𝒑𝒂𝒏 𝑷𝒓𝒊𝒎𝒆 𝑳𝒆𝒂𝒕𝒉𝒆𝒓"), "japan prime leather");
    assert.strictEqual(P.normalizePageName("Glow & Grace  - PH"), "glow grace ph");
    assert.strictEqual(P.normalizePageName("Kreain Nature - Skin Soothing Cream JP"), "kreain nature skin soothing cream jp");
});
t("ô tên page trong tên camp (chuẩn mới + kiểu cũ)", () => {
    assert.strictEqual(P.pageOfCampaign("JP/THANG/PHI/002-ATTL/Lucky Charm JP/08-10"), "Lucky Charm JP");
    assert.strictEqual(P.pageOfCampaign("JP/THƯƠNG/PHI/011/Lucky Silver JP/08-10"), "Lucky Silver JP");
    assert.strictEqual(P.pageOfCampaign("Lộc/Philippine/042 - BLACK/Trang Da/28-8"), "Trang Da");
    assert.strictEqual(P.pageOfCampaign("Camp linh tinh"), null);
});
t("giờ UTC không múi → ngày VN", () => {
    assert.strictEqual(P.toVnDate("2026-10-08T22:39:09.188061"), "2026-10-09");
    assert.strictEqual(P.toVnDate("2026-10-08T16:59:59"), "2026-10-08");
    assert.strictEqual(P.toVnDate(""), null);
});
const HT = [
    { id: "a", type: "INBOX", inserted_at: "2026-10-08T22:39:09", updated_at: "2026-10-09T03:27:02", has_phone: false },
    { id: "b", type: "INBOX", inserted_at: "2026-10-09T01:41:00", updated_at: "2026-10-09T06:11:00", has_phone: true },
    { id: "c", type: "COMMENT", inserted_at: "2026-10-08T23:11:24", updated_at: "2026-10-08T23:11:14" },
    { id: "d", type: "INBOX", inserted_at: "2026-10-08T06:08:39", updated_at: "2026-10-09T07:29:02", has_phone: true },
    { id: "b", type: "INBOX", inserted_at: "2026-10-09T01:41:00", updated_at: "2026-10-09T06:11:00", has_phone: true },
];
t("đếm hội thoại MỚI trong ngày VN — khách cũ nhắn lại không tính, trùng id một lần", () => {
    assert.deepStrictEqual(P.countForDay(HT, "2026-10-09"), { inbox_moi: 2, comment_moi: 1, co_sdt: 1 });
    assert.deepStrictEqual(P.countForDay(HT, "2026-10-08"), { inbox_moi: 1, comment_moi: 0, co_sdt: 1 });
});
t("lật tiếp hay thôi: cả lô cập nhật trước 00:00 VN thì thôi", () => {
    assert.strictEqual(P.batchDoneForDay(HT, "2026-10-09"), false);
    assert.strictEqual(P.batchDoneForDay([{ id: "x", updated_at: "2026-10-08T16:00:00" }], "2026-10-09"), true);
    assert.strictEqual(P.batchDoneForDay([], "2026-10-09"), true);
});
t("page của nước theo tên: CHỈ từ cuối là mã nước — 'Japan Prime Leather' là page Đài", () => {
    const jp = ["JP", "JPN", "JAPAN", "NHẬT", "NHAT"];
    assert.ok(P.isMarketPage("Lucky Charm JP", jp));
    assert.ok(P.isMarketPage("Kreain Nature - Skin Soothing Cream JP", jp));
    assert.ok(!P.isMarketPage("𝑱𝒂𝒑𝒂𝒏 𝑷𝒓𝒊𝒎𝒆 𝑳𝒆𝒂𝒕𝒉𝒆𝒓", jp));
    assert.ok(!P.isMarketPage("Golden Fortune Energy Necklace TW", jp));
});
t("hạn token Pancake đọc từ JWT", () => {
    const pl = Buffer.from(JSON.stringify({ exp: 1798876733 })).toString("base64url");
    assert.strictEqual(P.tokenExpiry(`x.${pl}.y`), 1798876733000);
    assert.strictEqual(P.tokenExpiry("khong-phai-jwt"), null);
});
t("10 ô token tài khoản (30/11/2026) — ba tên đầu giữ nguyên để khoá đã lưu vẫn chạy", () => {
    assert.strictEqual(P.PANCAKE_TOKEN_SLOTS, 10);
    assert.deepStrictEqual(P.PANCAKE_TOKEN_VARS.slice(0, 3),
        ["TALPHA_PANCAKE_API_TOKEN", "TALPHA_PANCAKE_API_TOKEN_2", "TALPHA_PANCAKE_API_TOKEN_3"]);
    assert.strictEqual(P.PANCAKE_TOKEN_VARS.length, 10);
    assert.strictEqual(P.PANCAKE_TOKEN_VARS[9], "TALPHA_PANCAKE_API_TOKEN_10");
    assert.strictEqual(new Set(P.PANCAKE_TOKEN_VARS).size, 10);
});
console.log("── Dashboard Nhật (13/10/2026): mess theo khoảng ngày, chia cho camp, bản số theo nước ──");
t("đếm hội thoại TẠO trong khoảng ngày VN, bỏ trùng id, comment tách riêng", () => {
    const hts = [
        { id: "a", type: "INBOX", inserted_at: "2026-10-10T17:30:00", has_phone: true },   // 11/10 VN
        { id: "b", type: "INBOX", inserted_at: "2026-10-12T02:00:00" },                    // 12/10
        { id: "b", type: "INBOX", inserted_at: "2026-10-12T02:00:00" },                    // trùng
        { id: "c", type: "COMMENT", inserted_at: "2026-10-12T03:00:00" },
        { id: "d", type: "INBOX", inserted_at: "2026-10-09T10:00:00" },                    // trước khoảng
    ];
    assert.deepStrictEqual(P.countForRange(hts, "2026-10-11", "2026-10-12"), { inbox_moi: 2, comment_moi: 1, co_sdt: 1 });
    assert.deepStrictEqual(P.countForRange(hts, "2026-10-12", "2026-10-12"), P.countForDay(hts, "2026-10-12"));
});
t("chia mess page cho camp: theo click, không click thì theo tiền, tổng luôn đủ", () => {
    assert.deepStrictEqual(P.splitMessByCampaign(10, [{ link_clicks: 30 }, { link_clicks: 10 }]), [8, 2]);
    assert.deepStrictEqual(P.splitMessByCampaign(7, [{ spend_vnd: 100 }, { spend_vnd: 100 }]).reduce((a, b) => a + b, 0), 7);
    assert.deepStrictEqual(P.splitMessByCampaign(5, [{ spend_vnd: 1 }]), [5]);
    assert.deepStrictEqual(P.splitMessByCampaign(0, [{ link_clicks: 3 }, { link_clicks: 1 }]), [0, 0]);
});
const B = require("../.test-build/market-monthly-report.js");
t("bản số theo nước: tháng trong khoảng, gom mess Nhật theo người trong khoảng ngày", () => {
    assert.deepStrictEqual(B.monthsInRange("2026-09-28", "2026-11-02"), ["2026-09", "2026-10", "2026-11"]);
    assert.deepStrictEqual(B.monthsInRange("2026-12-30", "2027-01-02"), ["2026-12", "2027-01"]);
    const report = { thang: "2026-10", nuoc: {
        Japan: { "2026-10-11": { SAnh: { mess: 56 }, Thang: { mess: 30 } }, "2026-10-12": { SAnh: { mess: 10 } }, "2026-10-13": { SAnh: { mess: 99 } } },
        Taiwan: { "2026-10-12": { Thuong: { mess: 40 } } },
    } };
    assert.deepStrictEqual(B.sumMessByPerson([report], "2026-10-11", "2026-10-12", ["Japan"]), { tong: 96, theoNguoi: { SAnh: 66, Thang: 30 } });
    assert.deepStrictEqual(B.sumMessByPerson([report], "2026-10-11", "2026-10-12", []), { tong: 0, theoNguoi: {} }, "người xem không thấy Nhật → 0");
});
console.log("── Số từng người: một bộ tính cho mọi tab (23/12/2026) ──");
// Bản số theo nước × người của vòng báo cáo, dạng ghi từ 23/12/2026 (có ads_tiktok + chuyen_so).
const DEC = { thang: "2026-12", ghi_luc: "2026-12-22T09:20:00Z", khong_gan: "(không gán)", nuoc: {
    Japan: {
        "2026-12-05": { SAnh: { ads: 3000000, ads_tiktok: 500000, mess: 40, don: 12, doanh_so: 14000000, ds_giao_tc: 4000000 },
                        "(không gán)": { ads: 0, ads_tiktok: 0, mess: 0, don: 2, doanh_so: 1800000, ds_giao_tc: 0 } },
        "2026-12-06": { SAnh: { ads: 2000000, ads_tiktok: 0, mess: 25, don: 9, doanh_so: 9000000, ds_giao_tc: 0 } },
    },
    Saudi: { "2026-12-06": { SAnh: { ads: 1000000, ads_tiktok: 1000000, mess: 0, don: 5, doanh_so: 7000000, ds_giao_tc: 700000 },
                             Loc: { ads: 0, ads_tiktok: 0, mess: 0, don: 1, doanh_so: 1100000, ds_giao_tc: 0 } } },
    Singapore: { "2026-12-06": { Thai: { ads: 800000, ads_tiktok: 0, mess: 9, don: 3, doanh_so: 2400000, ds_giao_tc: 0 } } },
}, chuyen_so: {
    Japan: { "2026-12-05": [{ tu: "Thuong", sang: "SAnh", ads: 2500000, mess: 30, don: 10, doanh_so: 12000000, ds_giao_tc: 4000000 }],
             "2026-12-06": [{ tu: "Thuong", sang: "SAnh", ads: 1500000, mess: 20, don: 7, doanh_so: 7000000, ds_giao_tc: 0 }] },
    Singapore: { "2026-12-06": [{ tu: "Thuong", sang: "Thai", ads: 800000, mess: 9, don: 3, doanh_so: 2400000, ds_giao_tc: 0 }] },
} };
t("cộng mọi nước = tab từng người của bảng TỔNG TEAM; ô (không gán) tách riêng", () => {
    const r = B.sumByPerson([DEC], "2026-12-01", "2026-12-31", ["Japan", "Saudi", "Singapore"]);
    assert.deepStrictEqual(r.people.SAnh, { ads: 6000000, ads_tiktok: 1500000, mess: 65, don: 26, doanh_so: 30000000, ds_giao_tc: 4700000 });
    assert.deepStrictEqual(r.people.Thai, { ads: 800000, ads_tiktok: 0, mess: 9, don: 3, doanh_so: 2400000, ds_giao_tc: 0 });
    assert.deepStrictEqual(r.people.Loc, { ads: 0, ads_tiktok: 0, mess: 0, don: 1, doanh_so: 1100000, ds_giao_tc: 0 });
    assert.deepStrictEqual(r.unassigned, { ads: 0, ads_tiktok: 0, mess: 0, don: 2, doanh_so: 1800000, ds_giao_tc: 0 });
    assert.ok(!("(không gán)" in r.people) && !("Thuong" in r.people), "người đã ngừng chạy không có dòng riêng — số đã về người cầm nước");
    assert.strictEqual(r.tiktok_split, true);
});
t("xem theo team: chỉ cộng nước của team, lọc theo khoảng ngày", () => {
    const saudi = B.sumByPerson([DEC], "2026-12-01", "2026-12-31", ["Saudi"]);
    assert.deepStrictEqual(Object.keys(saudi.people).sort(), ["Loc", "SAnh"]);
    assert.strictEqual(saudi.people.SAnh.don, 5);
    assert.strictEqual(saudi.unassigned, null);
    assert.deepStrictEqual(saudi.transfers, []);
    const day5 = B.sumByPerson([DEC], "2026-12-05", "2026-12-05", ["Japan", "Saudi", "Singapore"]);
    assert.deepStrictEqual(Object.keys(day5.people), ["SAnh"]);
    assert.strictEqual(day5.people.SAnh.ads, 3000000);
    assert.deepStrictEqual(B.sumByPerson([DEC], "2026-12-01", "2026-12-31", []).people, {}, "không thấy nước nào → không có số");
});
t("phần số đã chuyển tên: gom theo (từ, sang, nước), không cộng thêm vào số của người nhận", () => {
    const r = B.sumByPerson([DEC], "2026-12-01", "2026-12-31", ["Japan", "Saudi", "Singapore"]);
    assert.deepStrictEqual(r.transfers, [
        { tu: "Thuong", sang: "SAnh", market: "Japan", ads: 4000000, mess: 50, don: 17, doanh_so: 19000000, ds_giao_tc: 4000000 },
        { tu: "Thuong", sang: "Thai", market: "Singapore", ads: 800000, mess: 9, don: 3, doanh_so: 2400000, ds_giao_tc: 0 },
    ]);
    assert.strictEqual(r.people.SAnh.ads, 6000000, "số của Sỹ Anh không đổi khi có dòng chuyển số");
    assert.deepStrictEqual(B.sumByPerson([DEC], "2026-12-06", "2026-12-06", ["Japan"]).transfers.map((x) => x.ads), [1500000]);
});
t("bản ghi trước 23/12/2026 (chưa có ads_tiktok, chuyen_so): vẫn cộng đủ, báo không tách được TikTok", () => {
    const old = { thang: "2026-11", nuoc: { Taiwan: { "2026-11-03": { SAnh: { ads: 900000, mess: 12, don: 4, doanh_so: 3200000, ds_giao_tc: 800000 } } } } };
    const r = B.sumByPerson([old, DEC], "2026-11-01", "2026-12-31", ["Taiwan", "Japan"]);
    assert.strictEqual(r.people.SAnh.ads, 900000 + 5000000);
    assert.strictEqual(r.tiktok_split, false);
    assert.strictEqual(r.transfers.length, 1);
    // Ô không tiêu tiền thiếu ads_tiktok thì không làm mất phần tách (đơn của sale, 0đ ads).
    const noSpend = { thang: "2026-12", nuoc: { Saudi: { "2026-12-01": { Loc: { ads: 0, mess: 0, don: 2, doanh_so: 100, ds_giao_tc: 0 } } } } };
    assert.strictEqual(B.sumByPerson([noSpend], "2026-12-01", "2026-12-31", ["Saudi"]).tiktok_split, true);
});
console.log(`${ok} phép thử Pancake qua.`);
