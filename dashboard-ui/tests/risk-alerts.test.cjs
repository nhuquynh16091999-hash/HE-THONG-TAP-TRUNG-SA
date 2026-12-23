/** Cảnh báo rủi ro (22/12/2026): 7 agent là hàm thuần trên JSON các màn — thử từng agent, bộ chạy, sổ qua các lượt. */
const assert = require("assert");
const { runAgents, completeAgents, sortFindings } = require("../.test-build/risk/run.js");
const { resolveRiskConfig, RISK_DEFAULTS } = require("../.test-build/risk/config.js");
const { planUpsert, keysToResolve } = require("../.test-build/risk/reconcile.js");
const { sourcePaths } = require("../.test-build/risk/sources-plan.js");
const { systemAgent } = require("../.test-build/risk/agents/system.js");
const { adsAgent } = require("../.test-build/risk/agents/ads.js");
const { ordersAgent } = require("../.test-build/risk/agents/orders.js");
const { deliveryAgent } = require("../.test-build/risk/agents/delivery.js");
const { codAgent } = require("../.test-build/risk/agents/cod.js");
const { inventoryAgent } = require("../.test-build/risk/agents/inventory.js");
const { profitAgent } = require("../.test-build/risk/agents/profit.js");
const { vnd, slug } = require("../.test-build/risk/format.js");

let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log("  ✓", name); };
const CFG = resolveRiskConfig(null);
const NOW = Date.parse("2026-12-22T15:00:00Z");
const CTX = { today: "2026-12-22", now: NOW, markets: [{ code: "TW", display: "Đài Loan" }, { code: "SG", display: "Singapore" }, { code: "AE", display: "UAE" }] };
const ok = (body, path = "x") => ({ ok: true, status: 200, path, body });
const keys = (list) => list.map((f) => f.key).sort();
const find = (list, key) => list.find((f) => f.key === key);
const hoursAgo = (h) => new Date(NOW - h * 3600e3).toISOString();

console.log("── Ngưỡng ──");
t("không khai gì → số mặc định; khai thì phủ đúng khoá, bỏ khoá lạ / kiểu sai", () => {
    assert.deepStrictEqual(resolveRiskConfig(undefined), RISK_DEFAULTS);
    const c = resolveRiskConfig({ _note: "chú thích", delivery: { rate_warn: 0.7, la: 1, failed_warn: "5" }, khong_co: { a: 1 }, ads: { spike_ratio: -1 } });
    assert.strictEqual(c.delivery.rate_warn, 0.7);
    assert.strictEqual(c.delivery.failed_warn, RISK_DEFAULTS.delivery.failed_warn);
    assert.strictEqual(c.ads.spike_ratio, RISK_DEFAULTS.ads.spike_ratio);
    assert.ok(!("la" in c.delivery) && !("khong_co" in c));
    assert.strictEqual(RISK_DEFAULTS.delivery.rate_warn, 0.6, "mặc định không bị sửa theo");
});
t("viết tiền + khoá gọn", () => {
    assert.strictEqual(vnd(367409000), "367,4 triệu");
    assert.strictEqual(vnd(1234567890), "1,23 tỷ");
    assert.strictEqual(vnd(950000), "950 nghìn");
    assert.strictEqual(vnd(-2000000), "−2 triệu");
    assert.strictEqual(slug("Chu Thuý / Hường"), "chu-thuy-huong");
});

console.log("── Agent Hệ thống ──");
const syncOk = { status: "ok", last_ok_age_minutes: 20, accounts: { age_minutes: 20, failing: [] }, fetch_errors: { tkqc: [], shops: [], mat_quyen: [] }, stalled_shops: [], health_check_stale_minutes: 180 };
t("mọi thứ ổn → không kêu", () => {
    assert.deepStrictEqual(systemAgent({ sync: ok(syncOk), refresh: ok({ tiktok_luc: hoursAgo(3) }), adAccounts: ok({ accounts: [{ name: "A", account_status: 1, spend_7d: 9e6 }] }) }, CFG, CTX), []);
});
t("số đứng quá ngưỡng / lượt cuối lỗi → nguy cấp", () => {
    const r = systemAgent({ sync: ok({ ...syncOk, status: "fail", last_ok_age_minutes: 400, sync_rc: 1 }) }, CFG, CTX);
    assert.strictEqual(find(r, "system:sync-stale").severity, "critical");
    assert.ok(/6,7 giờ/.test(find(r, "system:sync-stale").title));
});
t("TKQC mất quyền, shop không đọc được, shop đứng im, bộ soát ngừng ghi", () => {
    const r = systemAgent({ sync: ok({ ...syncOk, accounts: { age_minutes: 500, failing: [{ name: "TK 9", status: "drop", rows: 2, prev_rows: 90 }, { name: "TK nghỉ", status: "stale" }] },
        fetch_errors: { tkqc: ["TK 1", "TK 2"], mat_quyen: ["TK 1"], shops: ["SG"] }, stalled_shops: [{ shop: "SG", days: 4, ads_vnd: 2e6, last_order_date: "2026-12-18" }] }) }, CFG, CTX);
    assert.deepStrictEqual(keys(r), ["system:ad-accounts-unreadable", "system:health-check-stale", "system:pos-shops-unreadable", "system:rows-dropped", "system:stalled-shop:SG"]);
    assert.ok(/Mất quyền đọc: TK 1\. Không đọc được: TK 2/.test(find(r, "system:ad-accounts-unreadable").detail));
    assert.ok(/^1 nguồn/.test(find(r, "system:rows-dropped").title), "stale không tính là tụt dòng");
    assert.strictEqual(find(r, "system:stalled-shop:SG").market, "SG");
});
t("TKQC bị khoá chỉ kêu khi 7 ngày qua còn tiêu", () => {
    const r = systemAgent({ adAccounts: ok({ accounts: [{ name: "Cũ", account_status: 2, spend_7d: 0 }, { name: "Vừa khoá", account_status: 2, spend_7d: 3e6 }, { name: "Nợ", account_status: 3, spend_7d: 1e6 }] }) }, CFG, CTX);
    assert.deepStrictEqual(keys(r), ["system:ad-accounts-blocked"]);
    assert.ok(/^2 tài khoản/.test(r[0].title) && /nợ tiền/.test(r[0].title) && !/Cũ/.test(r[0].detail));
});
t("vận đơn / TikTok lâu không cập nhật; sổ báo thiếu nguồn", () => {
    const r = systemAgent({ refresh: ok({ tiktok_luc: hoursAgo(40) }), ledger_TW: ok({ nhap_bang_don: { luc: hoursAgo(2) } }),
        ledger_SG: ok({ nguon: { cap_nhat: hoursAgo(30), nhan: "Bảng đối tác" }, canh_bao: null }), ledger_AE: ok({ nguon: { cap_nhat: hoursAgo(1) }, canh_bao_don_moi: "Không đọc được đơn Mới" }) }, CFG, CTX);
    assert.deepStrictEqual(keys(r), ["system:ledger-warning:AE", "system:tiktok-stale", "system:tracking-stale:SG"]);
    assert.strictEqual(find(r, "system:tracking-stale:SG").severity, "critical");
});

// ── Soát "người" trong số liệu (23/12/2026): nguồn people = /api/talpha/people-health ──
const peopleOk = { days: 7, unknown_runners: [], unknown_pos_tags: [], unknown_sellers: [], silent_ad_accounts: [], tiktok: { last_write_at: hoursAgo(3), hours_since: 3, spend_7d_vnd: 9e6 } };
t("danh bạ đủ, TKQC đủ → không kêu", () => {
    assert.deepStrictEqual(systemAgent({ people: ok(peopleOk), refresh: ok({ tiktok_luc: hoursAgo(3) }) }, CFG, CTX), []);
});
t("TKQC đang tiêu thì mất dấu → nguy cấp, kèm ước tính tiền ads thiếu; TK bỏ lâu / vừa chớp thì thôi", () => {
    const r = systemAgent({ people: ok({ ...peopleOk, silent_ad_accounts: [
        { account_id: "1", name: "UAE - 06 - BM Hoang 1", hours_unseen: 192, spend_before_vnd: 7e6, missing_estimate_vnd: 8e6 },
        { account_id: "2", name: "UAE - 05 - BM Hoang 1", hours_unseen: 30, spend_before_vnd: 3.5e6, missing_estimate_vnd: 625000 },
        { account_id: "3", name: "TK bỏ lâu", hours_unseen: 900, spend_before_vnd: 100000, missing_estimate_vnd: 500000 },
        { account_id: "4", name: "Vừa chớp", hours_unseen: 2, spend_before_vnd: 9e6, missing_estimate_vnd: 100000 },
        { account_id: "5", name: "Đã ngừng từ trước", hours_unseen: 94, spend_before_vnd: 643390, missing_estimate_vnd: 0, still_spending: false },
    ] }) }, CFG, CTX);
    assert.deepStrictEqual(keys(r), ["system:ad-accounts-silent"]);
    const f = r[0];
    assert.strictEqual(f.severity, "critical");
    assert.ok(/^2 tài khoản quảng cáo đang tiêu tiền thì mất dấu/.test(f.title));
    assert.ok(/UAE - 06 - BM Hoang 1 — 8 ngày nay/.test(f.detail) && /UAE - 05 - BM Hoang 1 — 30 giờ nay/.test(f.detail), f.detail);
    assert.ok(!/TK bỏ lâu|Vừa chớp|Đã ngừng từ trước/.test(f.detail));
    assert.strictEqual(f.money_vnd, 8625000);
    assert.strictEqual(f.tab, "ad-spend");
});
t("mã người chạy lạ trên tên camp: dưới ngưỡng thì thôi, đủ tiền → cảnh báo, nhiều tiền → nguy cấp; mở Quản trị → Nhân sự", () => {
    const runner = (spend) => ({ token: "HÀ", label: "Hà", spend_vnd: spend, campaigns: 2, markets: ["Taiwan"], example: "TW/Hà/PHI/042/Page/2012", last_day: "2026-12-22" });
    assert.deepStrictEqual(systemAgent({ people: ok({ ...peopleOk, unknown_runners: [runner(200000)] }) }, CFG, CTX), []);
    const warn = systemAgent({ people: ok({ ...peopleOk, unknown_runners: [runner(1.2e6), { ...runner(300000), token: "", label: "" }] }) }, CFG, CTX);
    assert.deepStrictEqual(keys(warn), ["system:unknown-camp-runners"]);
    assert.strictEqual(warn[0].severity, "warning");
    assert.strictEqual(warn[0].title, "1,5 triệu tiền ads 7 ngày qua không tính cho ai — 1 mã người chạy lạ trên tên camp, 2 camp đặt tên sai quy ước");
    assert.ok(/Hà: 1,2 triệu · 2 camp/.test(warn[0].detail) && /Tên camp không theo quy ước: 300 nghìn/.test(warn[0].detail), warn[0].detail);
    assert.deepStrictEqual([warn[0].tab, warn[0].money_vnd], ["admin:staff", 1500000]);
    const crit = systemAgent({ people: ok({ ...peopleOk, unknown_runners: [runner(4.27e6)] }) }, CFG, CTX);
    assert.strictEqual(crit[0].severity, "critical");
});
t("tên gắn trên đơn POS / tài khoản lên đơn chưa có trong danh bạ: đủ số đơn mới kêu", () => {
    const few = systemAgent({ people: ok({ ...peopleOk, unknown_pos_tags: [{ name: "Ai Đó", orders: 4 }], unknown_sellers: [{ name: "Austin Fortin", orders: 19 }] }) }, CFG, CTX);
    assert.deepStrictEqual(few, []);
    const r = systemAgent({ people: ok({ ...peopleOk,
        unknown_pos_tags: [{ name: "Tuân Lưu Minh", orders: 12 }, { name: "Huong Huong", orders: 3 }],
        unknown_sellers: [{ name: "Lê Xuyến Nguyên", orders: 150 }, { name: "Austin Fortin", orders: 90 }] }) }, CFG, CTX);
    assert.deepStrictEqual(keys(r), ["system:unknown-pos-tags", "system:unknown-sellers"]);
    assert.strictEqual(find(r, "system:unknown-pos-tags").severity, "warning");
    assert.ok(/^15 đơn 7 ngày qua gắn tên người chạy chưa có trong danh bạ \(2 tên\)/.test(find(r, "system:unknown-pos-tags").title));
    assert.strictEqual(find(r, "system:unknown-sellers").severity, "info");
    assert.ok(/^2 tài khoản POS đang lên đơn chưa có trong danh bạ \(240 đơn/.test(find(r, "system:unknown-sellers").title));
    assert.ok(r.every((f) => f.tab === "admin:staff"));
});
t("TikTok quá nửa ngày không có số mới → cảnh báo (quá một ngày → nguy cấp); TikTok không chạy 7 ngày thì không kêu", () => {
    assert.strictEqual(CFG.system.tiktok_stale_hours, 12);
    // Quãng nghỉ đêm của lịch đọc (22h55 → 8h55 = 10 giờ) không được kêu.
    assert.deepStrictEqual(systemAgent({ refresh: ok({ tiktok_luc: hoursAgo(10.5) }), people: ok(peopleOk) }, CFG, CTX), []);
    const warn = systemAgent({ refresh: ok({ tiktok_luc: hoursAgo(13) }), people: ok({ ...peopleOk, tiktok: { spend_7d_vnd: 8.4e6 } }) }, CFG, CTX);
    assert.deepStrictEqual(keys(warn), ["system:tiktok-stale"]);
    assert.strictEqual(warn[0].severity, "warning");
    assert.ok(/chưa có số mới 13 giờ/.test(warn[0].title) && /7 ngày qua TikTok tiêu 8,4 triệu/.test(warn[0].detail));
    assert.strictEqual(warn[0].money_vnd, 650000);
    assert.strictEqual(systemAgent({ refresh: ok({ tiktok_luc: hoursAgo(30) }), people: ok(peopleOk) }, CFG, CTX)[0].severity, "critical");
    assert.deepStrictEqual(systemAgent({ refresh: ok({ tiktok_luc: hoursAgo(200) }), people: ok({ ...peopleOk, tiktok: { spend_7d_vnd: 0 } }) }, CFG, CTX), []);
    // Không đọc được nguồn people thì vẫn kêu theo giờ (không biết TikTok có chạy không → báo cho chắc).
    assert.deepStrictEqual(keys(systemAgent({ refresh: ok({ tiktok_luc: hoursAgo(13) }) }, CFG, CTX)), ["system:tiktok-stale"]);
});
t("nguồn people hỏng → agent Hệ thống bị che mắt một phần, cảnh báo đang mở của nó được giữ", () => {
    const r = runAgents({ people: { ok: false, status: 500, path: "people-health?days=7&silent_hours=1", body: null, error: "HTTP 500" } }, CFG, CTX);
    assert.deepStrictEqual(r.agents.find((a) => a.id === "system").failed_sources, ["people"]);
    assert.ok(find(r.findings, "system:sources-unreadable"));
});

console.log("── Agent Quảng cáo ──");
const sheet = (markets, extra = {}) => ({ markets, marketers: [], team: { ads: 0, don: 0, doanh_so: 0 }, unassigned: { don: 0, doanh_so: 0 }, ...extra });
t("ads ÷ doanh thu giao được: dưới ngưỡng im, vượt thì cảnh báo / nguy cấp; tiêu mà 0 đơn → nguy cấp", () => {
    const src = {
        sheet7: ok(sheet([{ code: "TW", ads: 3e6, don: 10, doanh_so: 20e6 }, { code: "SG", ads: 6e6, don: 10, doanh_so: 20e6 }, { code: "AE", ads: 2e6, don: 0, doanh_so: 0 }, { code: "JP", ads: 1e6, don: 0, doanh_so: 0 }])),
        pnl7: ok({ delivery_rates: { TW: { r: 0.7 }, SG: { r: 0.5 } } }),
    };
    const r = adsAgent(src, CFG, CTX);
    assert.deepStrictEqual(keys(r), ["ads:no-orders:AE", "ads:ratio:SG"]);   // TW 21% im · JP tiêu dưới mức xét
    assert.strictEqual(find(r, "ads:ratio:SG").severity, "critical");         // 6 ÷ (20 × 0,5) = 60%
    assert.ok(/60%/.test(find(r, "ads:ratio:SG").title));
});
t("nước chưa có tỷ lệ giao thì không đoán", () => {
    assert.deepStrictEqual(adsAgent({ sheet7: ok(sheet([{ code: "SG", ads: 9e6, don: 5, doanh_so: 10e6 }])), pnl7: ok({ delivery_rates: {} }) }, CFG, CTX), []);
});
t("người chạy lệch xa cả team, đơn không gán được, doanh số tụt, chi tiêu vọt", () => {
    const src = {
        sheet7: ok(sheet([{ code: "SG", ads: 1e6, don: 30, doanh_so: 30e6 }], {
            team: { ads: 10e6, don: 100, doanh_so: 100e6 }, unassigned: { don: 20, doanh_so: 15e6 },
            marketers: [{ display: "An", ads: 5e6, don: 5, doanh_so: 10e6 }, { display: "Bình", ads: 5e6, don: 95, doanh_so: 90e6 }, { display: "Cúc", ads: 2e6, don: 0, doanh_so: 0 }],
        })),
        sheetPrev7: ok(sheet([{ code: "SG", ads: 1e6, don: 80, doanh_so: 80e6 }], { team: { ads: 12e6, don: 200, doanh_so: 200e6 } })),
        adsAlerts: ok({ day: "2026-12-22", totalSpend: 9e6, avg7d: 4e6 }),
    };
    const r = adsAgent(src, CFG, CTX);
    assert.deepStrictEqual(keys(r), ["ads:marketer:an", "ads:marketer:cuc", "ads:revenue-drop", "ads:revenue-drop:SG", "ads:spend-spike", "ads:unassigned-orders"]);
    assert.strictEqual(find(r, "ads:marketer:cuc").severity, "critical");
    assert.strictEqual(find(r, "ads:revenue-drop").severity, "critical");     // tụt 50%
    assert.strictEqual(find(r, "ads:revenue-drop:SG").severity, "critical");  // tụt 62%
});
t("sản phẩm đốt ads + camp chưa nối sản phẩm (7 ngày)", () => {
    const r = adsAgent({ delivery7_SG: ok({ rows: [{ ten: "A", ads: 2e6, don: 0, doanh_so: 0 }, { ten: "B", ads: 3e6, don: 3, doanh_so: 4e6 }, { ten: "C", ads: 3e6, don: 30, doanh_so: 40e6 }],
        ads: { chua_noi: [{ ten: "camp lạ", spend: 500000 }] } }), delivery7_AE: ok({ rows: [], ads: null }) }, CFG, CTX);
    assert.deepStrictEqual(keys(r), ["ads:products:SG", "ads:unlinked-camps:SG"]);
    assert.ok(/^Singapore: 2 sản phẩm/.test(find(r, "ads:products:SG").title));
    assert.strictEqual(find(r, "ads:unlinked-camps:SG").severity, "info");
});

console.log("── Agent Đơn hàng + Giao hàng ──");
const row = (o) => ({ order_no: "1", order_date: "2026-12-10", status: "InTransit", light: "vang", light_note: "Đang đi", cod_vnd: 1e6, fail_count: null, ...o });
t("đơn Mới để qua ngày + đơn chưa gửi hàng; đơn Mới của hôm nay chưa tính", () => {
    const rows = [
        ...[1, 2, 3].map((i) => row({ order_no: `M${i}`, status: "Draft", order_date: "2026-12-20" })), row({ status: "Draft", order_date: "2026-12-22" }),
        ...[1, 2, 3].map((i) => row({ order_no: `G${i}`, light: "do", light_note: "Chưa gửi hàng 6 ngày — Đơn chưa có mã vận đơn" })),
    ];
    const r = ordersAgent({ ledger_SG: ok({ rows }), ledger_TW: ok({ rows }) }, CFG, CTX);
    assert.deepStrictEqual(keys(r), ["orders:unconfirmed:SG", "orders:unshipped:SG"]);
    assert.ok(/3 đơn Mới/.test(find(r, "orders:unconfirmed:SG").title) && /2 ngày/.test(find(r, "orders:unconfirmed:SG").detail));
    assert.strictEqual(find(r, "orders:unshipped:SG").money_vnd, 3e6);
});
t("kiện giao hỏng, kiện đứng im (đèn đỏ của sổ), tỷ lệ giao nước, sản phẩm giao kém", () => {
    const rows = [
        ...Array.from({ length: 6 }, (_, i) => row({ order_no: `H${i}`, light: "do", light_note: "Giao không thành công — khách không nghe máy", fail_count: i < 2 ? 3 : 1 })),
        ...Array.from({ length: 3 }, (_, i) => row({ order_no: `D${i}`, light: "do", light_note: "Đứng im 9 ngày — không có cập nhật" })),
        row({ light: "xam", light_note: "Hoàn / huỷ" }),
    ];
    const src = {
        ledger_SG: ok({ rows }),
        ledger_TW: ok({ ty_gia_vnd: 800, rows: Array.from({ length: 5 }, () => ({ status: "Exception", light: "xam", cod_twd: 1000 })) }),
        pnl7: ok({ delivery_rates: { SG: { r: 0.4, giao: 40, hoan: 60 }, AE: { r: 0.3, giao: 3, hoan: 7 }, TW: { r: 0.7, giao: 70, hoan: 30 } } }),
        delivery_SG: ok({ from: "2026-11-07", to: "2026-12-22", rows: [{ ten: "Kém", co_ket_qua: 20, giao: 5, ti_le_giao: 0.25, ads: 2e6 }, { ten: "Mẫu nhỏ", co_ket_qua: 5, giao: 0, ti_le_giao: 0, ads: 5e6 }, { ten: "Hết chạy", co_ket_qua: 30, giao: 3, ti_le_giao: 0.1, ads: 0 }] }),
    };
    const r = deliveryAgent(src, CFG, CTX);
    assert.deepStrictEqual(keys(r), ["delivery:failed:SG", "delivery:failed:TW", "delivery:products:SG", "delivery:rate:SG", "delivery:stuck:SG"]);
    assert.strictEqual(find(r, "delivery:failed:SG").money_vnd, 6e6);
    assert.ok(/2 kiện đã hỏng từ 3 lần/.test(find(r, "delivery:failed:SG").detail));
    assert.strictEqual(find(r, "delivery:failed:TW").money_vnd, 4e6, "Đài quy tiền theo tỷ giá sổ");
    assert.strictEqual(find(r, "delivery:rate:SG").severity, "critical");   // AE mẫu 10 kiện: chưa xét
    assert.ok(/^Singapore: 1 sản phẩm/.test(find(r, "delivery:products:SG").title));
});

console.log("── Agent Tiền COD ──");
const bucket = (so_don, vnd_uoc) => ({ so_don, cod: 0, vnd_uoc });
const age = (o = {}) => ({ da_giao: { dung_nhip: bucket(0, 0), qua_1_ky: bucket(0, 0), qua_han: bucket(0, 0), lau_nhat_ngay: 0, ...o.da_giao }, chua_giao: { duoi_15: bucket(0, 0), tu_15_30: bucket(0, 0), tren_30: bucket(0, 0), ...o.chua_giao } });
t("quá hạn, lệch ngân hàng, kỳ chưa đối chiếu, sao kê trễ, sai lệch, nằm đường lâu", () => {
    const src = { cod_SG: ok({ sao_ke: 4, so: {
        tien_ve: { tuoi: age({ da_giao: { qua_han: bucket(5, 40e6), lau_nhat_ngay: 90 }, chua_giao: { tren_30: bucket(6, 9e6) } }) },
        tong_quan: { ky_lech: 1, tien_lech_vnd: -2e6, ky_cho_nhap: 3, tien_cho_nhap_vnd: 50e6 },
        viec: [{ id: "thieu-sao-ke", so: 18, chi_tiet: "Kỳ gần nhất 27/11" }, { id: "phi-sai", tieu_de: "Phí cao hơn bảng giá", so: 25, don_vi: "đơn" }, { id: "bank", so: 1 }],
    } }) };
    const r = codAgent(src, CFG, CTX);
    assert.deepStrictEqual(keys(r), ["cod:bank-mismatch:SG", "cod:bank-unchecked:SG", "cod:long-transit:SG", "cod:overdue:SG", "cod:statement-issues:SG", "cod:statement-late:SG"]);
    assert.strictEqual(find(r, "cod:overdue:SG").severity, "critical");
    assert.strictEqual(find(r, "cod:bank-mismatch:SG").money_vnd, 2e6);
});
t("nước chưa từng có sao kê: kêu khi tiền đã giao nằm lâu; mới bán thì chưa kêu; không báo 'quá hạn' theo ngày", () => {
    const held = (oldest) => ok({ sao_ke: 0, so: { tien_ve: { tuoi: age({ da_giao: { dung_nhip: bucket(20, 20e6), qua_han: bucket(300, 230e6), lau_nhat_ngay: oldest } }) }, tong_quan: {}, viec: [] } });
    const r = codAgent({ cod_AE: held(90), cod_SG: held(20) }, CFG, CTX);
    assert.deepStrictEqual(keys(r), ["cod:no-statement:AE"]);
    assert.strictEqual(r[0].severity, "critical");
    assert.strictEqual(r[0].money_vnd, 250e6);
});
t("Đài đọc từ Sổ đơn Đài", () => {
    const r = codAgent({ ledger_TW: ok({ periods: [{}, {}], tien_ve: { tuoi: age({ da_giao: { qua_han: bucket(11, 9e6), lau_nhat_ngay: 119 } }) }, tong_quan: { ky_cho_nhap: 1 }, viec: [] }) }, CFG, CTX);
    assert.deepStrictEqual(keys(r), ["cod:overdue:TW"]);
    assert.strictEqual(r[0].tab, "order-ledger");
});

console.log("── Agent Tồn kho + Lợi nhuận ──");
t("chỉ mã CÓ tồn trên POS và đang bán; kho không nhập tồn (0) thì im", () => {
    const r = inventoryAgent({ inventory: ok({ skuMatrix: [
        { name: "A", shops: ["AE"], total: 10, perDay: 2, days: 5 }, { name: "B", shops: ["AE"], total: 100, perDay: 9, days: 11 },
        { name: "Kho ngoài", shops: ["TW"], total: 0, perDay: 5, days: 0 }, { name: "Bán chậm", shops: ["AE"], total: 3, perDay: 0.1, days: 30 }, { name: "Dư", shops: ["AE"], total: 900, perDay: 2, days: 450 },
    ] }) }, CFG, CTX);
    assert.strictEqual(r.length, 1);
    assert.strictEqual(r[0].severity, "critical");
    assert.ok(/^2 mã hàng/.test(r[0].title) && /1 mã dưới 7 ngày/.test(r[0].title));
});
t("nước lỗ dự kiến, biên mỏng, nhịp KPI, mã chưa khai giá vốn", () => {
    const nuoc = (code, du_kien, toi_thieu, doanh_so = 100e6) => ({ code, ten: code, don: 10, doanh_so, ads: 10e6, loi: null, ty_le: { r: 0.6 }, loi_nhuan: { du_kien, toi_thieu } });
    const src = {
        income: ok({ nuoc: [nuoc("TW", -5e6, -20e6), nuoc("SG", 2e6, -30e6), nuoc("AE", 40e6, -10e6), { ...nuoc("JP", -9e6, -9e6), loi: "không đọc được" }] }),
        targets: ok({ monthly_revenue_vnd: { "2026-12": 3100e6 } }), sheetMonth: ok({ team: { doanh_so: 1100e6 } }),
        pnl7: ok({ missing_costs: [{ ten: "X", orders: 15 }, { ten: "Y", orders: 10 }] }),
    };
    const r = profitAgent(src, CFG, CTX);
    assert.deepStrictEqual(keys(r), ["profit:kpi-pace", "profit:loss:TW", "profit:missing-costs", "profit:thin:SG"]);
    assert.strictEqual(find(r, "profit:kpi-pace").severity, "critical");   // 1.100 ÷ (3.100 × 22/31) = 50%
    assert.ok(/50%/.test(find(r, "profit:kpi-pace").title));
});
t("đầu tháng chưa xét nhịp KPI; tháng không khai KPI thì thôi", () => {
    const src = { targets: ok({ monthly_revenue_vnd: { "2026-12": 3100e6 } }), sheetMonth: ok({ team: { doanh_so: 1 } }) };
    assert.deepStrictEqual(profitAgent(src, CFG, { ...CTX, today: "2026-12-03" }), []);
    assert.deepStrictEqual(profitAgent({ ...src, targets: ok({ monthly_revenue_vnd: {} }) }, CFG, CTX), []);
});

console.log("── Bộ chạy + sổ ──");
t("nguồn hỏng: agent đọc nguồn đó bị đánh dấu thiếu, có dòng báo, không agent nào sập", () => {
    const src = { sync: ok(syncOk), cod_SG: { ok: false, status: 500, path: "cod-recon/market?market=SG", body: { error: "x" }, error: "x" }, inventory: undefined };
    const r = runAgents(src, CFG, CTX);
    const byId = Object.fromEntries(r.agents.map((a) => [a.id, a]));
    assert.deepStrictEqual(byId.cod.failed_sources, ["cod_SG"]);
    assert.deepStrictEqual(byId.inventory.failed_sources, ["inventory"]);
    assert.deepStrictEqual(byId.ads.failed_sources, []);
    assert.deepStrictEqual(completeAgents(r.agents).sort(), ["ads", "delivery", "orders", "profit", "system"]);
    assert.ok(find(r.findings, "system:sources-unreadable"));
});
t("agent ném lỗi → thành cảnh báo, agent khác vẫn chạy, agent lỗi không được tự đóng cảnh báo", () => {
    const r = runAgents({ inventory: ok({ skuMatrix: "không phải mảng" }), sync: ok({ ...syncOk, status: "fail" }) }, CFG, CTX);
    assert.ok(find(r.findings, "system:agent-error:inventory") && find(r.findings, "system:sync-stale"));
    assert.ok(!completeAgents(r.agents).includes("inventory"));
});
t("xếp: nặng trước, cùng mức thì tiền nhiều trước", () => {
    const s = sortFindings([{ severity: "warning", money_vnd: 9 }, { severity: "critical", money_vnd: 1 }, { severity: "critical", money_vnd: 5 }, { severity: "info" }]);
    assert.deepStrictEqual(s.map((x) => `${x.severity}:${x.money_vnd ?? ""}`), ["critical:5", "critical:1", "warning:9", "info:"]);
});
t("ghi đè dòng cũ: mới / quay lại = đợt mới; nặng lên thì bỏ 'Đã nắm'; giữ nguyên mức thì giữ", () => {
    assert.deepStrictEqual(planUpsert(undefined, "warning"), { reopen: true, clear_ack: true });
    assert.deepStrictEqual(planUpsert({ key: "k", status: "resolved", severity: "critical", ack_at: "x" }, "warning"), { reopen: true, clear_ack: true });
    assert.deepStrictEqual(planUpsert({ key: "k", status: "open", severity: "warning", ack_at: "x" }, "critical"), { reopen: false, clear_ack: true });
    assert.deepStrictEqual(planUpsert({ key: "k", status: "open", severity: "critical", ack_at: "x" }, "warning"), { reopen: false, clear_ack: false });
});
t("tự đóng: chỉ khoá không còn thấy CỦA agent soát đủ nguồn", () => {
    const open = [{ key: "cod:a", agent: "cod" }, { key: "cod:b", agent: "cod" }, { key: "ads:a", agent: "ads" }];
    assert.deepStrictEqual(keysToResolve(open, new Set(["cod:a"]), ["cod"]), ["cod:b"]);
    assert.deepStrictEqual(keysToResolve(open, new Set(), []), []);
});
t("danh sách route: 7 ngày TRỌN (không gồm hôm nay), Đài không có cod_/ledger_ kiểu nước khác", () => {
    const p = sourcePaths("2026-12-22", CTX.markets);
    assert.strictEqual(p.sheet7, "sheet-report?from=2026-12-15&to=2026-12-21");
    assert.strictEqual(p.sheetPrev7, "sheet-report?from=2026-12-08&to=2026-12-14");
    assert.strictEqual(p.income, "income-statement?from=2026-12-01&to=2026-12-22");
    assert.strictEqual(p.ledger_TW, "order-ledger?from=2026-11-07&to=2026-12-22");
    assert.ok(!p.cod_TW && p.cod_SG === "cod-recon/market?market=SG" && p.delivery7_AE && p.delivery_TW);
    assert.strictEqual(p.people, "people-health?days=7&silent_hours=1");
});
console.log(`\n${pass} phép thử cảnh báo rủi ro đều qua.`);
