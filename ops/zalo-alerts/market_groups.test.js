// node market_groups.test.js   (không gọi mạng, không cần cài zca-js)
// Mỗi nước một nhóm "ADS + VẬN ĐƠN <nước>" (Sỹ Anh chốt 08/10/2026). Số dưới đây là số DỰNG.
const assert = require("assert");
const { buildMarketReport, buildMarketAlert } = require("./daily_report");
const { marketFromGroupName, pickGroupsByName, MARKETS } = require("./rules");
const { marketHelpMessage } = require("./commands");
const { plainText, toHtml } = require("./tg_text");

let ok = 0;
const t = async (name, fn) => {
    try { await fn(); ok++; }
    catch (e) { console.error(`✗ ${name}`); throw e; }
};

const CFG = { realtimeUrl: "http://dash/api/talpha/realtime", sheetReportUrl: "http://dash/api/talpha/sheet-report", recWasteSpend: 300000 };
const DATE = "2026-10-07";
// Bảng format_all.py ghi: data/bao_cao_nuoc/2026-10.json
const MARKET_REPORT = {
    thang: "2026-10", ghi_luc: "2026-10-08T01:21:00Z", khong_gan: "(không gán)",
    nuoc: {
        Taiwan: {
            "2026-10-06": { Thuong: { ads: 1000000, mess: 40, don: 5, doanh_so: 3000000, ds_giao_tc: 0 } },
            [DATE]: {
                Thuong: { ads: 1500000, mess: 60, don: 9, doanh_so: 6000000, ds_giao_tc: 0 },
                Loc: { ads: 900000, mess: 30, don: 3, doanh_so: 2000000, ds_giao_tc: 0 },
                "(không gán)": { ads: 0, mess: 0, don: 1, doanh_so: 640000, ds_giao_tc: 0 },
            },
        },
        Singapore: { [DATE]: { Thai: { ads: 4000000, mess: 120, don: 2, doanh_so: 3600000, ds_giao_tc: 0 } } },
        Japan: { [DATE]: { Thang: { ads: 300000, mess: 12, don: 0, doanh_so: 0, ds_giao_tc: 0 }, Thuong: { ads: 200000, mess: 4, don: 0, doanh_so: 0, ds_giao_tc: 0 } } },
    },
};
const CAMPS = [
    { campaign_name: "TW/THƯƠNG/PHI/057 - SET12/Golden Fortune Energy Necklace TW/4-10", spend_vnd: 1500000, messages: 60, orders: 6, revenue_vnd: 4000000 },
    { campaign_name: "TW/LỘC/PHI/042/Japan Prime Leather/26-9", spend_vnd: 900000, messages: 30, orders: 0, revenue_vnd: 0 },
    { campaign_name: "SGP/THÁI/PHI/011/Lucky Silver Philippines/05-10", spend_vnd: 4000000, messages: 120, orders: 2, revenue_vnd: 3600000 },
    { campaign_name: "JP/THANG/PHI/002-ATTL/Lucky Charm JP/08-10", spend_vnd: 300000, messages: 12, orders: 0, revenue_vnd: 0 },
    { campaign_name: "JP/THƯƠNG/PHI/011/Lucky Silver JP/08-10", spend_vnd: 200000, messages: 4, orders: 0, revenue_vnd: 0 },
];
const rt = async () => ({ campaigns: CAMPS });
const noNetworkFetch = async (url) => { throw new Error(`không được gọi mạng: ${url}`); };

(async () => {
    await t("tên nhóm → nước: đúng mẫu 'ADS + VẬN ĐƠN <nước>' mới nhận", () => {
        assert.strictEqual(marketFromGroupName("ADS + VẬN ĐƠN TAIWAN"), "TW");
        assert.strictEqual(marketFromGroupName("ADS + VẬN ĐƠN SGP"), "SG");
        assert.strictEqual(marketFromGroupName("ADS + VẬN ĐƠN UAE"), "AE");
        assert.strictEqual(marketFromGroupName("ADS + VẬN ĐƠN JAPAN"), "JP");
        assert.strictEqual(marketFromGroupName("ads+van don nhật bản"), "JP");
        // Nhóm cũ và nhóm lạ: KHÔNG nhận — tin vận đơn có SĐT khách.
        for (const x of ["VẬN ĐƠN SGP", "BÁO CÁO ADS", "ADS + VẬN ĐƠN KOREA", "ADS + VẬN ĐƠN SGP cũ", "Nhóm ADS + VẬN ĐƠN TAIWAN"]) {
            assert.strictEqual(marketFromGroupName(x), null, x);
        }
    });

    await t("chọn nhóm theo tên: một nước hai nhóm thì không đoán", () => {
        const ds = [
            { id: "1", name: "ADS + VẬN ĐƠN TAIWAN" }, { id: "2", name: "ADS + VẬN ĐƠN SGP" },
            { id: "3", name: "ADS + VẬN ĐƠN UAE" }, { id: "4", name: "ADS + VẬN ĐƠN UAE" }, { id: "5", name: "VẬN ĐƠN TW" },
        ];
        const r = pickGroupsByName(ds, ["TW", "SG", "AE", "JP"]);
        assert.deepStrictEqual(Object.keys(r.chon).sort(), ["SG", "TW"]);
        assert.strictEqual(r.chon.TW.id, "1");
        assert.deepStrictEqual(r.trung.AE.map((g) => g.id), ["3", "4"]);
        assert.deepStrictEqual(r.thieu, ["JP"]);
    });

    await t("tin Đài: chỉ số + camp của Đài, xếp hạng người trong nước, số đầu tin gồm cả ô không gán", async () => {
        const r = await buildMarketReport(CFG, DATE, { nuoc: "TW", docBan: () => MARKET_REPORT, layRealtime: rt, fetch: noNetworkFetch, tieuDe: "☀️ 🇹🇼 ADS ĐÀI LOAN · SÁNG 08/10" });
        const c = plainText(r.tinGop);
        assert.strictEqual(c.split("\n")[0], "☀️ 🇹🇼 ADS ĐÀI LOAN · SÁNG 08/10");
        // Khuôn Telegram (30/11/2026): một dòng một ý, nhãn đậm; xếp hạng 🥇🥈🥉.
        // 29/11/2026 (Sỹ Anh chốt): số theo nước lấy hết đơn POS — 12 đơn của người trong team + 1 đơn chưa gán.
        assert.ok(c.includes("💰 Tiền ads: 2.400.000đ\n🛍 Doanh số: 8.640.000đ\n📈 % Ads: 27,8%"), c);
        assert.ok(c.includes("🛒 Đơn: 13  ·  💬 Mess: 90  ·  🎯 Chốt: 14,4%"), "số đầu tin phải tính cả ô (không gán)");
        assert.ok(c.includes("🏆 XẾP HẠNG THEO DOANH SỐ\n🥇 Thương — 6tr · 9 đơn · ads 1,5tr · %ads 25%\n🥈 Lộc — 2tr · 3 đơn · ads 900k · %ads 45%"), c);
        assert.ok(c.includes("📍 Chưa gán cho ai: 640k · 1 đơn"));
        // Chi tiết camp nằm trong MỘT khối thu gọn; tên camp là chữ chạm-là-chép.
        const html = toHtml(r.tinGop);
        assert.ok(/<b>📋 CHI TIẾT CAMP<\/b> · 2 camp .*\n<blockquote expandable><b>👤 /.test(html), html);
        assert.strictEqual((html.match(/<blockquote/g) || []).length, 1, "cả phần chi tiết camp là một khối");
        assert.ok(html.includes("<code>TW/THƯƠNG/PHI/057 - SET12/Golden Fortune Energy Necklace TW/4-10</code>"), html);
        assert.ok(html.includes("<b>Tiền ads:</b> 2.400.000đ"));
        assert.ok(c.includes("TW/THƯƠNG/PHI/057 - SET12/Golden Fortune Energy Necklace TW/4-10"));
        assert.ok(!c.includes("SGP/THÁI") && !c.includes("JP/THANG"), "camp nước khác không được lọt vào nhóm Đài");
        assert.ok(!c.includes("Thái"), "người chỉ chạy nước khác không có trong bảng Đài");
        assert.deepStrictEqual(r.so, { ads: 2400000, don: 13, mess: 90, doanh_so: 8640000 });
        assert.deepStrictEqual(r.nguoi, ["Thương", "Lộc"]);
    });

    await t("nước chưa có shop POS (như Nhật 08/10): chỉ tiền ads + tin nhắn, không %ads, không chấm 🔴 camp", async () => {
        // Nhật nối shop 09/10/2026 nên trong rules đã là active — giả lập lại lúc chưa có shop.
        const savedValue = MARKETS.JP.sapChay;
        MARKETS.JP.sapChay = true;
        let r;
        try { r = await buildMarketReport(CFG, DATE, { nuoc: "JP", docBan: () => MARKET_REPORT, layRealtime: rt, fetch: noNetworkFetch }); }
        finally { MARKETS.JP.sapChay = savedValue; }
        const c = plainText(r.tinGop);
        assert.ok(c.includes("📊 🇯🇵 ADS NHẬT BẢN"));
        assert.ok(c.includes("💰 Tiền ads: 500.000đ\n💬 Mess: 16 · 31k/mess"), c);
        assert.ok(c.includes("Nhật Bản chưa nối shop POS — chưa có đơn, doanh số."));
        assert.ok(c.includes("🏆 XẾP HẠNG THEO TIỀN ADS\n🥇 Thắng — ads 300k · 12 mess"), c);
        assert.ok(c.includes("JP/THANG/PHI/002-ATTL/Lucky Charm JP/08-10") && c.includes("JP/THƯƠNG/PHI/011/Lucky Silver JP/08-10"));
        assert.ok(!c.includes("🔴") && !c.includes("%ads"), "Nhật chưa có đơn — không gắn đốt tiền, không %ads");
        assert.ok(!c.includes("TW/"), "camp Đài không lọt vào nhóm Nhật");
    });

    await t("Nhật đã nối shop (09/10/2026): tin như các nước khác — có đơn, DS, %ads", async () => {
        assert.strictEqual(MARKETS.JP.sapChay, false);
        const report = JSON.parse(JSON.stringify(MARKET_REPORT));
        report.nuoc.Japan[DATE].Thang = { ads: 300000, mess: 12, don: 1, doanh_so: 1439840, ds_giao_tc: 0 };
        const c = plainText((await buildMarketReport(CFG, DATE, { nuoc: "JP", docBan: () => report, layRealtime: rt, fetch: noNetworkFetch })).tinGop);
        assert.ok(c.includes("💰 Tiền ads: 500.000đ\n🛍 Doanh số: 1.439.840đ\n📈 % Ads: 34,7%"), c);
        assert.ok(c.includes("🥇 Thắng — 1,4tr · 1 đơn · ads 300k"));
        assert.ok(!c.includes("chưa nối shop POS"));
    });

    await t("tối: ▲▼ so cả ngày hôm qua CỦA CHÍNH NƯỚC ĐÓ", async () => {
        const r = await buildMarketReport(CFG, DATE, { nuoc: "TW", docBan: () => MARKET_REPORT, layRealtime: rt, fetch: noNetworkFetch, intraday: true });
        const c = plainText(r.tinGop);
        // Số đầu tin gồm cả ô (không gán) của hôm nay (640k · 1 đơn); hôm qua không có đơn chưa gán.
        assert.ok(c.includes("💰 Tiền ads: 2.400.000đ ▲140%\n🛍 Doanh số: 8.640.000đ ▲188%"), c);
        assert.ok(c.includes("🛒 Đơn: 13 ▲8  ·  💬 Mess: 90 ▲50"));
        assert.ok(c.includes("▲▼ so với cả ngày hôm qua"));
    });

    await t("trưa: so CÙNG MỐC hôm qua bot đã nhớ, không so cả ngày", async () => {
        const r = await buildMarketReport(CFG, DATE, { nuoc: "SG", docBan: () => MARKET_REPORT, layRealtime: rt, fetch: noNetworkFetch, intraday: true,
            khongSoCaNgay: true, soCungGio: { so: { ads: 2000000, don: 1, mess: 100, doanh_so: 1800000 }, nhan: "13:00 hôm qua" } });
        const c = plainText(r.tinGop);
        assert.ok(c.includes("💰 Tiền ads: 4.000.000đ ▲100%"), c);
        assert.ok(c.includes("▲▼ so với 13:00 hôm qua"));
    });

    await t("chưa có bảng nước × người: lấy tab nước của file TỔNG TEAM, báo thiếu xếp hạng", async () => {
        const calls = [];
        const f = async (url) => {
            calls.push(url);
            return { ok: true, status: 200, json: async () => ({ team: { ads: 1 }, marketers: [
                { tab: "Đài Loan", ads: 2400000, mess: 90, don: 12, doanh_so: 8000000, ds_giao_tc: 0 },
                { tab: "Thuong", ads: 9, mess: 9, don: 9, doanh_so: 9, ds_giao_tc: 0 } ] }) };
        };
        const r = await buildMarketReport(CFG, DATE, { nuoc: "TW", docBan: () => null, layRealtime: rt, fetch: f });
        const c = plainText(r.tinGop);
        assert.ok(calls[0].startsWith(CFG.sheetReportUrl));
        assert.ok(c.includes("💰 Tiền ads: 2.400.000đ\n🛍 Doanh số: 8.000.000đ"));
        assert.ok(c.includes("(chưa có xếp hạng theo người — đang đọc tab nước của file TỔNG TEAM)"));
    });

    await t("bảng cũ hơn vòng ghi Sheet OK gần nhất quá 45' → không tin bảng, đọc Sheet", async () => {
        let sheetCalled = false;
        const f = async () => { sheetCalled = true; return { ok: true, status: 200, json: async () => ({ team: {}, marketers: [] }) }; };
        const stale = { okAge: 10, limit: 120, lastOkTs: Date.parse("2026-10-08T03:21:00Z"), loi: null };
        await buildMarketReport(CFG, DATE, { nuoc: "TW", docBan: () => MARKET_REPORT, layRealtime: rt, fetch: f, stale });
        assert.ok(sheetCalled);
    });

    await t("/baocao <tên> trong nhóm nước: chỉ camp của người đó ở nước đó", async () => {
        const r = await buildMarketReport(CFG, DATE, { nuoc: "JP", docBan: () => MARKET_REPORT, layRealtime: rt, fetch: noNetworkFetch });
        const c = plainText(r.tinNguoi("Thắng"));
        assert.ok(c.includes("Thắng") && c.includes("JP/THANG/PHI/002-ATTL/Lucky Charm JP/08-10"));
        assert.ok(!c.includes("JP/THƯƠNG") && !c.includes("TW/THƯƠNG"), c);
        // 03/11/2026: Thương ngừng chạy từ 01/10 — camp cũ JP/THƯƠNG… tính cho người cầm Nhật (Sỹ Anh).
        const sa = plainText(r.tinNguoi("Sỹ Anh"));
        assert.ok(sa.includes("JP/THƯƠNG/PHI/011/Lucky Silver JP/08-10") && !sa.includes("JP/THANG"), sa);
        assert.ok(plainText(r.tinNguoi("Lộc")).includes("Lộc chưa có số ở 🇯🇵 Nhật Bản"));
        assert.ok(!plainText(r.teamMessage).includes("CHI TIẾT CAMP"), "/baocao team không kèm camp");
    });

    await t("/canhbao nhóm nước: chỉ camp nước đó", () => {
        const camps = [...CAMPS, { campaign_name: "SGP/THÁI/PHI/SET 05/Master Jewelry Gold/05-10", spend_vnd: 450000, messages: 0 }];
        assert.ok(plainText(buildMarketAlert(camps, CFG, "TW", DATE)).startsWith("✅ ADS — chưa thấy gì bất thường"));
        const sg = plainText(buildMarketAlert(camps, CFG, "SG", DATE));
        assert.ok(sg.startsWith("🔥 CAMP ĐỐT TIỀN KHÔNG RA TIN NHẮN · 1 camp"), sg);
        assert.ok(sg.includes("1. SGP/THÁI/PHI/SET 05/Master Jewelry Gold/05-10\n     450.000đ · 0 tin nhắn · Thái"), sg);
        assert.ok(toHtml(buildMarketAlert(camps, CFG, "SG", DATE)).includes("<code>SGP/THÁI/PHI/SET 05/Master Jewelry Gold/05-10</code>"), "tên camp chạm là chép");
    });

    await t("tin hướng dẫn: nhóm Nhật nói rõ chưa có vận đơn", () => {
        const jp = plainText(marketHelpMessage({ nuoc: { ...MARKETS.JP, sapChay: true }, at: "08:30", mocAds: "13:00 · 18:00 · 22:00", vanDon: null }));
        assert.ok(jp.includes("Vận đơn Nhật Bản chưa theo dõi") && !jp.includes("/vandon"));
        const tw = plainText(marketHelpMessage({ nuoc: MARKETS.TW, at: "08:30", vanDon: { at: "08:30", toi: "22:00" } }));
        assert.ok(tw.includes("/vandon") && tw.includes("xếp hạng từng người"));
    });

    console.log(`market_groups.test.js: ${ok}/${ok} PASS`);
})().catch((e) => { console.error(e); process.exit(1); });
