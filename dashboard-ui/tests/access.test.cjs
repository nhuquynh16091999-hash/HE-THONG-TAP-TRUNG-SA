/**
 * Phân quyền theo team (Sỹ Anh chốt 05/10/2026): Trung Đông (UAE — Lộc), Đông Nam Á
 * (Singapore — Thái), Đông Á (Đài Loan — tạm Sỹ Anh). Thương: vận đơn + sale cả ba.
 * Sỹ Anh: giám đốc, thấy hết.
 *
 * Chỗ sai là lộ số thật: leader team này đọc được doanh số, đơn, khách của team kia —
 * đúng điều Sỹ Anh dặn "không liên quan đến nhau". Test bằng luật đang khai trong
 * talpha_rules.json → access, không dựng luật giả.
 */
const assert = require("assert");
const A = require("../.test-build/access-rules.js");

// 22/12/2026: file luật chỉ còn HAI cấp (director, nhan_vien). Các phép thử dưới đây soát BỘ MÁY phân quyền (tab × nước ×
// route) bằng bộ vai nhiều cấp của bản trước — nạp qua setRoleOverrides, đúng đường trang /admin → Phân quyền ghi vào.
const VAI_NHIEU_CAP = A.normalizeRoles({
    leader: { label: "Leader thị trường", tabs: ["overview", "pnl", "product-pnl", "order-ledger", "product-delivery", "products", "marketing",
        "ad-spend", "ads-command", "ad-health", "customers", "customer-portrait", "market-intel", "customer-segments", "competitor-research", "messages",
        "ai-overview", "ai-knowledge", "ai-logs", "ai-reservations", "ai-nurture"] },
    marketer: { label: "Marketer", tabs: ["marketing", "ad-spend", "ads-command", "ad-health", "products", "customer-portrait", "customer-segments", "competitor-research",
        "ai-overview", "ai-knowledge", "ai-logs", "ai-reservations", "ai-nurture"] },
    sale: { label: "Sale · vận đơn", tabs: ["order-ledger", "product-delivery", "products", "customers",
        "ai-overview", "ai-knowledge", "ai-logs", "ai-reservations", "ai-nurture"] },
});
// AI Chatbot cho mọi vai (Tuân 21/12/2026: "cho tất cả mn dùng AI chatbot") — bộ vai mẫu mang theo như file luật trước khi gộp main.
assert.ok(VAI_NHIEU_CAP.ok, VAI_NHIEU_CAP.error);
A.setRoleOverrides(VAI_NHIEU_CAP.roles);

let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log("  ✓", name); };

const loc = A.accessForUser({ id: "1", name: "Lộc", role: "leader", teams: ["trung_dong"] });
const thai = A.accessForUser({ id: "2", name: "Thái", role: "leader", teams: ["dong_nam_a"] });
const thuong = A.accessForUser({ id: "3", name: "Thương", role: "sale", teams: ["*"] });
const sanh = A.accessForUser({ id: "4", name: "Sỹ Anh", role: "director", teams: [] });
const q = (s) => new URLSearchParams(s);
const track = (m) => (["SG", "AE", "AEL"].includes(String(m || "").toUpperCase()) ? String(m).toUpperCase() : "TW");

console.log("── Luật khai ở talpha_rules.json ──");
t("ba team: Đông Á = Đài + Nhật (gộp 10/10/2026); khoá nhat_ban giữ cho tài khoản cũ", () => {
    assert.deepStrictEqual(A.TEAMS.trung_dong.markets, ["UAE"]);
    // 27/11/2026: UAE LDP (landing page, Thái chạy) nằm ở team của Thái — UAE chat-sale vẫn ở Trung Đông.
    assert.deepStrictEqual(A.TEAMS.dong_nam_a.markets, ["Singapore", "UAELDP"]);
    assert.deepStrictEqual(A.TEAMS.dong_a.markets, ["Taiwan", "Japan"]);
    // 01/12/2026 (Sỹ Anh): "Saudi tách thành 1 team riêng" — không nằm trong Đông Á.
    assert.deepStrictEqual(A.TEAMS.saudi.markets, ["Saudi"]);
    assert.strictEqual(A.TEAMS.saudi.name, "Saudi");
    assert.deepStrictEqual(A.TEAMS.nhat_ban.markets, ["Japan"]);
    assert.deepStrictEqual(A.TEAMS.viet_nam.markets, ["Vietnam"]);
    assert.deepStrictEqual([...A.ALL_MARKET_KEYS].sort(), ["Japan", "Saudi", "Singapore", "Taiwan", "UAE", "UAELDP", "Vietnam"]);
});
t("SQL gán nước theo tên camp: VN chỉ nhận ở ô đầu (≡ campaignMarket)", () => {
    const sql = A.sqlCampaignMarketKey("c");
    assert.ok(sql.includes("seg_pos = 1 OR UPPER(TRIM(seg)) NOT IN ('VN'"), sql);
});
t("mọi tab khai trong access.roles đều là tab có thật của shell", () => {
    for (const [k, r] of Object.entries(A.getRoles())) {
        for (const tab of r.tabs || []) assert.ok(A.ALL_TABS.includes(tab), `${k}: tab lạ ${tab}`);
    }
});

t("vai Nhân viên mặc định (file luật) có Tổng quan AI, Cài đặt theo page, Nhật ký AI, Khách hẹn, Chăm khách — không Cài đặt chung", () => {
    const nv = A.BASE_ROLES.nhan_vien;
    for (const tab of ["ai-overview", "ai-knowledge", "ai-logs", "ai-reservations", "ai-nurture"]) assert.ok(nv.tabs.includes(tab), tab);
    assert.ok(!nv.tabs.includes("ai-settings"));
});

console.log("── Ai thấy nước nào ──");
t("Lộc chỉ thấy UAE", () => {
    assert.deepStrictEqual(loc.codes, ["AE"]);
    assert.ok(A.canMarket(loc, "AE") && A.canMarket(loc, "UAE"));
    // UAE LDP là thị trường khác, team khác — Lộc không thấy đơn / khách của shop landing.
    assert.ok(!A.canMarket(loc, "AEL") && !A.canMarket(loc, "UAELDP"));
    assert.ok(!A.checkApi(loc, "/api/talpha/order-ledger/market", q("market=AEL")).ok);
    assert.ok(!A.canMarket(loc, "TW") && !A.canMarket(loc, "SG") && !A.canMarket(loc, "Singapore"));
    assert.strictEqual(loc.full, false);
});
t("tab Tin nhắn (hộp thư Pancake): chỉ leader + giám đốc — marketer, sale không thấy, không gọi được API", () => {
    const marketer = A.accessForUser({ id: "5", name: "Thắng", role: "marketer", teams: ["dong_a"] });
    assert.ok(A.canTab(thai, "messages") && A.canTab(sanh, "messages"));
    assert.ok(!A.canTab(thuong, "messages") && !A.canTab(marketer, "messages"));
    assert.ok(A.checkApi(thai, "/api/talpha/messages", new URLSearchParams("list=1")).ok);
    assert.ok(!A.checkApi(thuong, "/api/talpha/messages", new URLSearchParams("")).ok);
    assert.ok(!A.checkApi(marketer, "/api/talpha/messages", new URLSearchParams("")).ok);
});
t("Thái thấy Singapore + UAE LDP (27/11/2026), không thấy UAE chat-sale", () => {
    assert.deepStrictEqual(thai.codes, ["SG", "AEL"]);
    assert.ok(A.canMarket(thai, "AEL") && A.canMarket(thai, "UAELDP"));
    assert.ok(A.checkApi(thai, "/api/talpha/order-ledger/market", q("market=AEL")).ok);
    assert.ok(A.checkApi(thai, "/api/talpha/tracking", q("market=AEL"), track).ok);
    assert.ok(!A.canMarket(thai, "AE") && !A.canMarket(thai, "TW"));
});
t("team Saudi riêng (01/12/2026): người của team Saudi chỉ thấy Saudi; Đông Á, Đông Nam Á, Trung Đông không thấy Saudi", () => {
    const saudiLeader = A.accessForUser({ id: "7", name: "Leader Saudi", role: "leader", teams: ["saudi"] });
    assert.deepStrictEqual(saudiLeader.codes, ["SA"]);
    assert.ok(A.canMarket(saudiLeader, "SA") && A.canMarket(saudiLeader, "Saudi"));
    assert.ok(!A.canMarket(saudiLeader, "TW") && !A.canMarket(saudiLeader, "JP") && !A.canMarket(saudiLeader, "AE"));
    const dongA = A.accessForUser({ id: "5", name: "Thắng", role: "marketer", teams: ["dong_a"] });
    assert.deepStrictEqual(dongA.codes, ["TW", "JP"]);
    assert.ok(!A.canMarket(dongA, "SA") && !A.canMarket(thai, "SA") && !A.canMarket(loc, "SA"));
    // Một tài khoản gắn cả hai team thì thấy nước của cả hai.
    const both = A.accessForUser({ id: "8", name: "Hai team", role: "leader", teams: ["dong_a", "saudi"] });
    assert.deepStrictEqual(both.codes, ["TW", "JP", "SA"]);
    assert.ok(A.canMarket(sanh, "SA"));                                            // giám đốc thấy hết
});
t("Thương (sale, mọi team) thấy mọi nước (cả Nhật từ 08/10/2026) nhưng không phải giám đốc", () => {
    assert.deepStrictEqual([...thuong.codes].sort(), ["AE", "AEL", "JP", "SA", "SG", "TW", "VN"]);
    assert.strictEqual(thuong.full, false);
    assert.ok(A.seesAllMarkets(thuong));
});
t("giám đốc thấy hết, kể cả team rỗng", () => {
    assert.ok(sanh.full && A.seesAllMarkets(sanh));
    assert.ok(A.canTab(sanh, "ads-recon"));
});
t("mặc định ĐÓNG: vai lạ / team lạ / thiếu team → không thấy tab số liệu nào (chỉ còn Chấm công của chính mình)", () => {
    for (const u of [
        { role: "leader" }, { role: "leader", teams: [] }, { role: "leader", teams: ["khong_co"] },
        { role: "giam_doc_gia", teams: ["*"] }, { role: "", teams: ["*"] },
    ]) {
        const a = A.accessForUser(u);
        assert.strictEqual(a.full, false);
        assert.deepStrictEqual([...a.tabs].sort(), ["attendance", "mkt-policy"], JSON.stringify(u));
    }
});
// Chấm công (20/11/2026): ai đăng nhập cũng tự chấm, kể cả người chưa có team; cấu hình nơi chấm chỉ giám đốc.
t("Chấm công: mọi tài khoản gọi được /attendance, chỉ giám đốc gọi được /attendance/settings", () => {
    const noTeam = A.accessForUser({ id: "9", name: "Mới", role: "sale", teams: [] });
    for (const a of [loc, thai, thuong, noTeam]) {
        assert.ok(A.canTab(a, "attendance"), a.name);
        assert.ok(A.checkApi(a, "/api/talpha/attendance", q("month=2026-11")).ok, a.name);
        assert.ok(!A.checkApi(a, "/api/talpha/attendance/settings", q("")).ok, a.name);
        // Ô bản đồ đi qua máy chủ (mini-map) — cùng luật tab Chấm công.
        assert.ok(A.checkApi(a, "/api/talpha/attendance/tile/16/52066/29143", q("")).ok, a.name);
    }
    assert.ok(A.canTab(sanh, "attendance") && A.checkApi(sanh, "/api/talpha/attendance/settings", q("")).ok);
    assert.ok(A.PERSONAL_TABS.every((t) => A.ALL_TABS.includes(t)));
});
// Quy chế → Cơ chế MKT (30/11/2026): văn bản quy chế, mọi tài khoản đăng nhập cùng đọc.
t("Quy chế: mọi tài khoản thấy Cơ chế MKT, kể cả người chưa có team", () => {
    const noTeam = A.accessForUser({ id: "9", name: "Mới", role: "sale", teams: [] });
    for (const a of [loc, thai, thuong, noTeam, sanh]) assert.ok(A.canTab(a, "mkt-policy"), a.name);
});

console.log("── Ai thấy tab nào ──");
t("leader thấy báo cáo, đơn, vận đơn, kho, khách của team", () => {
    for (const tab of ["overview", "pnl", "product-pnl", "order-ledger", "product-delivery", "products", "marketing", "ad-spend", "ads-command", "ad-health", "customers", "market-intel"]) {
        assert.ok(A.canTab(loc, tab), tab);
    }
});
t("leader KHÔNG thấy đối soát chi phí QC (thẻ trả TKQC chung công ty)", () => {
    assert.ok(!A.canTab(loc, "ads-recon"));
});
t("leader thấy Chi phí quảng cáo + Ads Command Center (route đã tự lọc theo nước)", () => {
    assert.ok(A.canTab(loc, "ad-spend") && A.canTab(loc, "ads-command"));
    assert.ok(A.checkApi(thai, "/api/talpha/ad-spend", q("from=2026-10-01&to=2026-10-05")).ok);
    assert.ok(A.checkApi(thai, "/api/talpha/realtime", q("")).ok);
});
t("Thương thấy đơn, vận đơn, kho, khách + AI Chatbot — không báo cáo, không quảng cáo, không Kế toán", () => {
    assert.deepStrictEqual([...thuong.tabs].sort(), ["ai-knowledge", "ai-logs", "ai-nurture", "ai-overview", "ai-reservations", "attendance", "customers", "mkt-policy", "order-ledger",
        "product-delivery", "products"]);
});
// Tuân chốt 21/12/2026: "cho tất cả mn dùng AI chatbot đi" — mọi vai có Tổng quan AI, Cài đặt theo page, Nhật ký AI (route lọc theo nước);
// Cài đặt chung + sửa page vẫn chỉ giám đốc. Món của camp chọn ở tab "Sản phẩm & camp" của page (màn Camp → Sản phẩm bỏ cùng ngày).
t("mọi vai dùng AI Chatbot (trừ Cài đặt chung) và chọn món cho camp mình thấy", () => {
    const mk = A.accessForUser({ id: "6", name: "MK", role: "marketer", teams: ["trung_dong"] });
    for (const a of [loc, thai, thuong, mk]) {
        // Khách hẹn mua sau (21/12/2026): ai thấy Nhật ký AI thì thấy luôn — Sale lên đơn đúng ngày hẹn.
        // Chăm khách (22/12/2026): ai thấy Khách hẹn thì thấy luôn; bật / tắt chăm từng page chỉ giám đốc (route tự chặn).
        for (const tab of ["ai-overview", "ai-knowledge", "ai-logs", "ai-reservations", "ai-nurture"]) assert.ok(A.canTab(a, tab), `${a.name} ${tab}`);
        assert.ok(A.checkApi(a, "/api/talpha/ai-chatbot/reservations", q("")).ok, `${a.name} reservations`);
        assert.ok(A.checkApi(a, "/api/talpha/ai-chatbot/nurture", q("")).ok, `${a.name} nurture`);
        assert.ok(!A.canTab(a, "ai-settings"), `${a.name} ai-settings`);
        assert.ok(A.checkApi(a, "/api/talpha/ai-camps", q("page_id=1")).ok, `${a.name} ai-camps`);
        assert.ok(A.checkApi(a, "/api/talpha/ai-chatbot/logs", q("")).ok, `${a.name} logs`);
        assert.ok(!A.checkApi(a, "/api/talpha/ai-chatbot/settings", q("")).ok, `${a.name} settings`);
    }
    assert.ok(!A.canTab(thai, "ai-camps"));
});
// Chatbot Sỹ Anh gọn còn 2 tab (Sỹ Anh 28/12/2026): Page vào Tổng quan; Luật chat chung + Chạy thử + Dạy AI vào Cài đặt chung;
// bỏ màn Hàng chờ sale và Nhật ký. Mặc định chỉ giám đốc — nhân viên chỉ thấy khi được tích ở /admin → Phân quyền.
t("Chatbot Sỹ Anh 2 tab: route đi theo đúng tab mới; cài đặt + hàng chờ sale chỉ giám đốc", () => {
    for (const tab of ["chatbot-overview", "chatbot-settings"]) assert.ok(A.GRANTABLE_TABS.includes(tab) && !A.DIRECTOR_ONLY_TABS.has(tab), tab);
    for (const tab of ["chatbot-queue", "chatbot-pages", "chatbot-rules", "chatbot-test", "chatbot-learning", "chatbot-logs"]) assert.ok(!A.ALL_TABS.includes(tab), tab);
    for (const a of [loc, thai, thuong]) for (const tab of ["chatbot-overview", "chatbot-settings"]) assert.ok(!A.canTab(a, tab), `${a.name} ${tab}`);
    const them = A.normalizeRoles({ xem_bot: { label: "Xem bot", tabs: ["chatbot-overview"] }, thu_bot: { label: "Thử bot", tabs: ["chatbot-settings"] } });
    assert.ok(them.ok, them.error);
    A.setRoleOverrides({ ...VAI_NHIEU_CAP.roles, ...them.roles });
    try {
        const xem = A.accessForUser({ id: "81", name: "Xem bot", role: "xem_bot", teams: ["trung_dong"] });
        const thu = A.accessForUser({ id: "82", name: "Thử bot", role: "thu_bot", teams: ["trung_dong"] });
        const api = (a, r) => A.checkApi(a, `/api/talpha/ai-chatbot/${r}`, q("")).ok;
        // Tổng quan: số hôm nay + danh sách page, đọc qua một route (thêm / sửa page chỉ giám đốc — route tự chặn).
        assert.ok(api(xem, "sy-anh"));
        for (const r of ["pages", "sandbox", "tests", "learning", "images"]) assert.ok(!api(xem, r), `xem ${r}`);
        // Nút "Tải kịch bản Pancake" nằm ở Tổng quan → Các page: chỉ mở đúng route tải file, không mở cả kho kiến thức.
        assert.ok(api(xem, "knowledge/import") && !api(xem, "knowledge") && !api(xem, "knowledge/12"));
        assert.ok(!api(thu, "knowledge/import"));
        assert.ok(api(xem, "knowledge/ldp") && !api(thu, "knowledge/ldp"));                        // ô Link landing page trong box page
        // Cài đặt chung: Chạy thử + Dạy AI.
        for (const r of ["sy-anh", "pages", "sandbox", "tests", "learning", "images"]) assert.ok(api(thu, r), `thu ${r}`);
        // Lưu luật chat chung / công tắc tổng, hàng chờ sale, nhật ký: không đi theo hai tab này.
        for (const a of [xem, thu]) for (const r of ["settings", "queue", "logs", "conversation", "worker"]) assert.ok(!api(a, r), `${a.name} ${r}`);
        assert.ok(A.checkApi(sanh, "/api/talpha/ai-chatbot/queue", q("")).ok && A.checkApi(sanh, "/api/talpha/ai-chatbot/settings", q("")).ok);
    } finally { A.setRoleOverrides(VAI_NHIEU_CAP.roles); }
});
// Sỹ Anh chốt 18/12/2026: "phần tính biên độ lợi nhuận, kế toán chỉ có giám đốc mới có quyền truy cập" — thay
// hai lần chốt cũ (07/10: leader xem Tiền COD về của nước mình; 04/11: mọi vai xem Lãi lỗ).
const KE_TOAN_VA_BIEN = ["income-statement", "cod-recon", "ads-recon", "margin-calc"];
t("Kế toán + Tính biên lợi nhuận: chỉ giám đốc thấy tab — leader, marketer, sale đều không", () => {
    const mk = A.accessForUser({ id: "6", name: "MK", role: "marketer", teams: ["dong_nam_a"] });
    const taiwanLeader = A.accessForUser({ id: "5", name: "Leader Đài", role: "leader", teams: ["dong_a"] });
    const leaderAll = A.accessForUser({ id: "7", name: "Leader mọi team", role: "leader", teams: ["*"] });
    for (const tab of KE_TOAN_VA_BIEN) {
        assert.ok(A.canTab(sanh, tab), tab);
        assert.ok(A.DIRECTOR_ONLY_TABS.has(tab), tab);
        for (const u of [loc, thai, thuong, mk, taiwanLeader, leaderAll]) assert.ok(!A.canTab(u, tab), `${u.name} ${tab}`);
    }
});
t("Kế toán + Tính biên lợi nhuận: route chỉ giám đốc gọi được, kể cả nước của chính team mình", () => {
    const mk = A.accessForUser({ id: "6", name: "MK", role: "marketer", teams: ["dong_nam_a"] });
    const taiwanLeader = A.accessForUser({ id: "5", name: "Leader Đài", role: "leader", teams: ["dong_a"] });
    const duong = [
        ["/api/talpha/income-statement", "from=2026-10-01&to=2026-10-31"], ["/api/talpha/income-statement/opex", ""],
        ["/api/talpha/cod-recon", ""], ["/api/talpha/cod-recon/market", "market=ae"], ["/api/talpha/cod-recon/market", "market=sg"],
        ["/api/talpha/cod-recon/market/actions", "market=ae"], ["/api/talpha/cod-recon/jt-vn", "market=VN"],
        ["/api/talpha/ads-recon", ""], ["/api/talpha/margin-calc", ""],
    ];
    for (const [p, s] of duong) {
        assert.ok(A.checkApi(sanh, p, q(s)).ok, p);
        for (const u of [loc, thai, thuong, mk, taiwanLeader]) assert.ok(!A.checkApi(u, p, q(s)).ok, `${u.name} ${p}?${s}`);
    }
    assert.ok(A.checkApi(thuong, "/api/talpha/order-ledger", q("")).ok);       // Sổ đơn Đài vẫn mở
    assert.ok(A.checkApi(loc, "/api/talpha/order-ledger/market", q("market=AE")).ok);
});
t("cod-actions: Thương + leader ghi được 'đã nhắn NAZA' (việc theo đơn ở Sổ đơn); tiền về / hỏi / bỏ qua / huỷ chỉ giám đốc", () => {
    assert.ok(A.checkApi(thuong, "/api/talpha/cod-actions", q("")).ok);       // cửa mở cho Sổ đơn
    assert.ok(A.canWriteCodAction(thuong, "done", "da_doi"));
    for (const [k, v] of [["bank"], ["done", "da_hoi"], ["done", "bo_qua"], ["xoa"]]) {
        assert.ok(!A.canWriteCodAction(thuong, k, v), `${k}/${v}`);
        assert.ok(A.canWriteCodAction(sanh, k, v), `${k}/${v}`);
    }
    const taiwanLeader = A.accessForUser({ id: "5", name: "Leader Đài", role: "leader", teams: ["dong_a"] });
    assert.ok(A.canWriteCodAction(taiwanLeader, "done", "da_doi"));
    assert.ok(A.checkApi(taiwanLeader, "/api/talpha/cod-actions", q("")).ok);
    for (const [k, v] of [["bank"], ["done", "da_hoi"], ["done", "bo_qua"], ["xoa"]]) assert.ok(!A.canWriteCodAction(taiwanLeader, k, v), `leader ${k}/${v}`);
    assert.ok(!A.checkApi(taiwanLeader, "/api/talpha/cod-recon", q("")).ok);
    assert.ok(!A.checkApi(loc, "/api/talpha/cod-actions", q("")).ok);          // Lộc vẫn không đụng sổ Đài
});

console.log("── API ──");
t("Lộc không mở được Sổ đơn / Đối soát / Vận đơn của Đài, Singapore", () => {
    assert.ok(!A.checkApi(loc, "/api/talpha/order-ledger", q("")).ok);           // sổ Đài
    assert.ok(!A.checkApi(loc, "/api/talpha/cod-recon", q("")).ok);
    assert.ok(!A.checkApi(loc, "/api/talpha/cod-actions", q("")).ok);
    assert.ok(!A.checkApi(loc, "/api/talpha/order-ledger/market", q("market=SG")).ok);
    assert.ok(!A.checkApi(loc, "/api/talpha/cod-recon/market", q("market=sg")).ok);
    assert.ok(!A.checkApi(loc, "/api/talpha/tracking", q("market=SG"), track).ok);
    assert.ok(!A.checkApi(loc, "/api/talpha/tracking", q(""), track).ok);           // không ghi nước = Đài
    assert.ok(!A.checkApi(loc, "/api/talpha/tracking", q("market=XX"), track).ok);  // mã lạ = Đài
    assert.ok(!A.checkApi(loc, "/api/talpha/tracking/import", q("")).ok);
});
t("Lộc mở được của UAE", () => {
    assert.ok(A.checkApi(loc, "/api/talpha/order-ledger/market", q("market=AE")).ok);
    assert.ok(A.checkApi(loc, "/api/talpha/tracking", q("market=AE"), track).ok);
});
t("route một nước không ghi nước → từ chối người xem một phần", () => {
    assert.ok(!A.checkApi(loc, "/api/talpha/order-ledger/market", q("")).ok);
});
t("route chỉ giám đốc: ads-recon, ceo-ask, export, users, ad-accounts, ads-alerts, credentials, market-config", () => {
    for (const p of ["/api/talpha/ads-recon", "/api/talpha/ceo-ask", "/api/talpha/export-report",
        "/api/users", "/api/ad-accounts", "/api/talpha/sync-inventory", "/api/talpha/ads-alerts",
        "/api/talpha/credentials", "/api/talpha/market-config"]) {
        assert.ok(!A.checkApi(thuong, p, q("")).ok, p);
        assert.ok(A.checkApi(sanh, p, q("")).ok, p);
    }
});
t("route chưa khai = chỉ giám đốc (thêm route mới mà quên khai thì chặn, không hở)", () => {
    assert.ok(!A.checkApi(loc, "/api/talpha/route-moi-chua-khai", q("")).ok);
    assert.ok(A.checkApi(sanh, "/api/talpha/route-moi-chua-khai", q("")).ok);
});
t("cột Xử lý / Ghi chú xử lý của Sổ đơn (order-handling): ai thấy Sổ đơn của nước đó thì ghi được, nước khác thì không", () => {
    assert.ok(A.checkApi(loc, "/api/talpha/order-handling", q("market=AE")).ok);
    assert.ok(!A.checkApi(loc, "/api/talpha/order-handling", q("market=AEL")).ok);   // UAE LDP thuộc team Thái
    assert.ok(!A.checkApi(loc, "/api/talpha/order-handling", q("market=TW")).ok);
    assert.ok(!A.checkApi(loc, "/api/talpha/order-handling", q("")).ok);             // không ghi nước = từ chối
    assert.ok(A.checkApi(thai, "/api/talpha/order-handling", q("market=AEL")).ok);
    assert.ok(A.checkApi(thai, "/api/talpha/order-handling", q("market=sg")).ok);
    for (const m of ["TW", "SG", "AE", "AEL", "JP", "VN", "SA"]) assert.ok(A.checkApi(thuong, "/api/talpha/order-handling", q(`market=${m}`)).ok, m);   // sale · vận đơn mọi team
    const mkt = A.accessForUser({ id: "9", name: "Marketer", role: "marketer", teams: ["trung_dong"] });
    assert.ok(!A.checkApi(mkt, "/api/talpha/order-handling", q("market=AE")).ok);    // marketer không có tab Sổ đơn
});
t("tiền tố dài nhất thắng: order-ledger/market khác order-ledger", () => {
    assert.deepStrictEqual(A.apiRule("/api/talpha/order-ledger/market").market, "param");
    assert.deepStrictEqual(A.apiRule("/api/talpha/order-ledger").market, "TW");
    assert.strictEqual(A.apiRule("/api/talpha/order-ledgerX"), null);
});
t("Giao hàng theo SP: theo nước của team; sale thấy số giao nhưng không có tab P&L theo SP nên route bỏ tiền ads", () => {
    const p = "/api/talpha/product-delivery";
    assert.ok(A.checkApi(loc, p, q("market=AE")).ok && !A.checkApi(loc, p, q("market=SG")).ok && !A.checkApi(loc, p, q("")).ok);
    assert.ok(A.checkApi(thuong, p, q("market=TW")).ok && !A.canTab(thuong, "product-pnl"));
    assert.ok(A.canTab(loc, "product-pnl"));
});
t("Thương: đơn mọi nước được, báo cáo + SQL chung không", () => {
    assert.ok(A.checkApi(thuong, "/api/talpha/order-ledger", q("")).ok);
    assert.ok(A.checkApi(thuong, "/api/talpha/tracking", q("market=SG"), track).ok);
    assert.ok(!A.checkApi(thuong, "/api/talpha/sheet-report", q("from=2026-10-01&to=2026-10-05")).ok);
    assert.ok(A.checkApi(thuong, "/api/query", q("")).ok);   // tab Khách hàng
    assert.ok(!A.checkApi(thuong, "/api/talpha/realtime", q("")).ok);
});
t("ai đăng nhập cũng đọc được markets, me, report-config", () => {
    for (const p of ["/api/talpha/markets", "/api/talpha/me", "/api/talpha/report-config"]) assert.ok(A.checkApi(thai, p, q("")).ok);
});

console.log("── /api/query: câu SQL dựng ở trình duyệt (Postgres, 04/11/2026) ──");
// Mọi bảng / view khác trong database — route lấy danh sách lúc chạy.
const KHAC = ["sale_order_raw", "order_items_raw", "fb_ads_data_raw", "monthly_report_tabs", "partner_orders",
    "product_catalog", "vw_product_pnl", "sync_health", "schema_migrations"];
const sc = (sql, a = loc, ds = KHAC) => A.scopeQuery(sql, a, ds);
t("giám đốc và người xem đủ ba nước: câu giữ nguyên", () => {
    const s = "SELECT 1 FROM vw_orders_std";
    assert.deepStrictEqual(sc(s, sanh), { ok: true, sql: s });
    assert.deepStrictEqual(sc(s, thuong), { ok: true, sql: s });
});
t("đơn: lọc theo cột market; có hay không tiền tố public. đều bị thay", () => {
    for (const ref of ["vw_orders_std", "public.vw_orders_std", "PUBLIC . VW_ORDERS_STD"]) {
        const r = sc(`SELECT v.market, SUM(v.revenue_vnd) FROM ${ref} v GROUP BY 1`);
        assert.ok(r.ok, ref + " " + r.error);
        assert.ok(r.sql.includes("WHERE market IN ('AE')"), r.sql);
        assert.ok(!/FROM\s+(public\s*\.\s*)?vw_orders_std\s+v/i.test(r.sql), "còn bảng trần: " + r.sql);
    }
});
t("sale_order, order_items lọc theo shop; chi tiêu Meta lọc theo nước ở tên campaign", () => {
    const r = sc("SELECT o.id FROM sale_order o JOIN order_items i ON i.order_id = o.id");
    assert.ok(r.ok && r.sql.includes("UPPER(shop_label) IN ('AE')") && r.sql.includes("shop_id IN (SELECT DISTINCT shop_id FROM sale_order"), r.sql);
    const m = sc("SELECT SUM(spend) FROM vw_ad_windows WHERE NOT is_test_campaign", thai);
    // Thái: Singapore + UAE LDP (27/11/2026) — camp 'UAELDP/…' vào, camp 'UAE/…' (UAE chat-sale của Lộc) không.
    assert.ok(m.ok && m.sql.includes("IN ('Singapore', 'UAELDP')") && m.sql.includes("string_to_array(COALESCE(campaign_name, ''), '/')"), m.sql);
    assert.ok(m.sql.includes("WHEN 'UAELDP' THEN 'UAELDP'") && m.sql.includes("WHEN 'UAE' THEN 'UAE'"), m.sql);
});
t("bảng gộp mọi nước (vw_attribution_quality), bảng thô và bảng khác → từ chối", () => {
    assert.ok(!sc("SELECT * FROM vw_attribution_quality").ok);
    assert.ok(!sc("SELECT * FROM fb_ads_data").ok);
    for (const b of KHAC) assert.ok(!sc(`SELECT * FROM vw_orders_std v, ${b} x`).ok, b);
});
t("đường vòng tới dữ liệu đều bị chặn", () => {
    const xau = [
        'SELECT * FROM vw_orders_std v, "sale_order_raw" x',                                 // tên trong nháy kép
        'SELECT * FROM "vw_orders_std"',
        "SELECT * FROM vw_orders_std v WHERE v.x IN (SELECT 1 FROM pg_stats)",                // thống kê lộ giá trị cột
        "SELECT * FROM vw_orders_std v, information_schema.tables t",
        "SELECT query_to_xml('select * from sale_order', true, true, '') FROM vw_orders_std", // câu SQL trong chuỗi
        "SELECT table_to_xml('sale_order', true, true, '') FROM vw_orders_std",
        "SELECT ts_stat('select 1') FROM vw_orders_std",
        "SELECT set_config('role', 'talpha', true) FROM vw_orders_std",
        "SELECT * FROM vw_orders_std v, otherdb.public.sale_order x",                          // 3 phần
        "SELECT $$x$$ FROM vw_orders_std",                                                     // chuỗi $$
        "SELECT E'\\x27' FROM vw_orders_std",                                                  // chuỗi có ký tự thoát
        "SELECT U&'\\0041' FROM vw_orders_std",
        "SELECT 1 FROM vw_orders_std /* ' */ , sale_order_raw x -- '",                         // chú thích /* */
        "SELECT __T0__ FROM vw_orders_std",
        "SELECT 1",                                                                            // không đọc bảng dashboard
        "SELECT 'chưa đóng FROM vw_orders_std",
    ];
    for (const s of xau) assert.ok(!sc(s).ok, s);
});
t("chữ trùng tên bảng nằm TRONG chuỗi hoặc chú thích không làm hỏng câu", () => {
    const r = sc("SELECT 'sale_order_raw' AS s, 'it''s vw_orders_std' AS k -- pg_stats monthly_report_tabs\nFROM vw_orders_std");
    assert.ok(r.ok, r.error);
    assert.ok(r.sql.includes("'it''s vw_orders_std'") && r.sql.includes("-- pg_stats monthly_report_tabs"), r.sql);
});
t("câu thật của 4 tab chạy được với leader", () => {
    const cau = [
        `SELECT account_name, ROUND(SUM(spend), 0) as spend FROM vw_fb_ads_std WHERE date BETWEEN '2026-09-15' AND '2026-10-05' AND spend > 0 GROUP BY 1 ORDER BY spend DESC`,
        `SELECT ad_id, campaign_name FROM vw_ad_windows WHERE NOT is_test_campaign AND health_severity >= 3 ORDER BY health_severity DESC, spend_7d DESC LIMIT 50`,
        `WITH o AS (SELECT id, ANY_VALUE(bill_phone_number) phone FROM sale_order GROUP BY id)
         SELECT v.market, COUNT(DISTINCT o.phone) c, STRING_AGG(DISTINCT v.market, ', ') s
         FROM vw_orders_std v JOIN o ON o.id = v.order_id GROUP BY 1`,
        `SELECT v.market, SUM(oi.quantity) OVER (PARTITION BY oi.shop_id, oi.order_id) q
         FROM order_items oi
         JOIN vw_orders_std v ON oi.shop_id = v.shop_id AND oi.order_id = v.order_id`,
    ];
    for (const s of cau) { const r = sc(s); assert.ok(r.ok, r.error + "\n" + s); }
});
t("biểu thức nước theo tên campaign khớp luật campaignMarket (ô đầu tiên là nước thắng, không có → Đài)", () => {
    const e = A.sqlCampaignMarketKey("campaign_name");
    assert.ok(e.includes("WHEN 'SGP' THEN 'Singapore'") && e.includes("WHEN 'AE' THEN 'UAE'") && e.includes("WHEN 'TW' THEN 'Taiwan'"));
    assert.ok(/ORDER BY seg_pos LIMIT 1\s*\), 'Taiwan'\)$/.test(e.trim()), e);
});

t("Lãi lỗ, Tính biên lợi nhuận vẫn là tab của dashboard (giám đốc thấy), không phải tab cá nhân", () => {
    for (const tab of ["income-statement", "cod-recon", "margin-calc"]) {
        assert.ok(A.ALL_TABS.includes(tab) && !A.PERSONAL_TABS.includes(tab), tab);
        assert.ok(sanh.tabs.includes(tab), tab);
    }
});

A.setRoleOverrides(null);
console.log("── Phân quyền sửa trên trang (/admin → Phân quyền, 22/12/2026) ──");
t("danh mục tab sinh từ nav-config: tab khoá, tab cá nhân, tab tích được không chồng nhau", () => {
    for (const tab of ["income-statement", "cod-recon", "ads-recon", "ask-ai", "ai-settings", "margin-calc"]) assert.ok(A.DIRECTOR_ONLY_TABS.has(tab), tab);
    assert.deepStrictEqual([...A.PERSONAL_TABS].sort(), ["attendance", "mkt-policy"]);
    for (const tab of A.GRANTABLE_TABS) assert.ok(!A.DIRECTOR_ONLY_TABS.has(tab) && !A.PERSONAL_TABS.includes(tab), tab);
    assert.strictEqual(A.GRANTABLE_TABS.length + A.DIRECTOR_ONLY_TABS.size + A.PERSONAL_TABS.length, A.ALL_TABS.length);
});
t("file luật chỉ HAI cấp: Giám đốc (thấy hết + Quản trị, cố định) và Nhân viên", () => {
    assert.deepStrictEqual(Object.keys(A.BASE_ROLES).sort(), ["director", "nhan_vien"]);
    assert.deepStrictEqual([...A.PROTECTED_ROLES], ["director"]);
    assert.ok(sanh.full && sanh.admin);
    const nv = A.accessForUser({ id: "8", name: "Hường", role: "nhan_vien", teams: ["dong_a"] });
    assert.ok(!nv.full && !nv.admin && nv.roleLabel === "Nhân viên");
    assert.ok(A.canTab(nv, "marketing") && A.canTab(nv, "attendance") && !A.canTab(nv, "income-statement"));
    assert.deepStrictEqual(nv.codes.sort(), ["JP", "TW"]);
    assert.ok(!A.checkApi(nv, "/api/users", q("")).ok && !A.checkApi(nv, "/api/talpha/income-statement", q("")).ok);
});
t("tài khoản còn ghi vai của bản 5 cấp cũ: admin → Giám đốc; leader, marketer, sale → Nhân viên", () => {
    assert.strictEqual(A.resolveRole("admin"), "director");
    for (const cu of ["leader", "marketer", "sale"]) assert.strictEqual(A.resolveRole(cu), "nhan_vien");
    assert.strictEqual(A.resolveRole("vai_la"), "vai_la");
    const kt = A.accessForUser({ id: "9", name: "KT", role: "admin", teams: ["*"] });
    assert.ok(kt.full && kt.admin && kt.role === "director");
    const h = A.accessForUser({ id: "7", name: "huong", role: "marketer", teams: ["*"] });
    assert.ok(!h.full && h.role === "nhan_vien" && A.seesAllMarkets(h));
    // Bản đổi không làm ai thấy thêm: mục của Nhân viên mặc định = đúng mục Marketer bản cũ.
    assert.deepStrictEqual([...A.BASE_ROLES.nhan_vien.tabs].sort(), [...VAI_NHIEU_CAP.roles.marketer.tabs].sort());
    assert.deepStrictEqual(A.accessForUser({ id: "0", name: "?", role: "vai_la", teams: ["*"] }).tabs, [...A.PERSONAL_TABS]);
});
t("normalizeRoles: bỏ tab khoá / tab lạ, chặn mã sai, tên trống, tên trùng; vai được bảo vệ gửi kèm bị bỏ qua", () => {
    const r = A.normalizeRoles({
        director: { label: "Hạ quyền", tabs: [] },
        ke_toan: { label: " Kế toán ", tabs: ["order-ledger", "income-statement", "attendance", "khong-co"], admin: true },
        quan_ly: { label: "Quản lý", full: true, tabs: ["overview"] },
    });
    assert.ok(r.ok, r.error);
    assert.deepStrictEqual(Object.keys(r.roles).sort(), ["ke_toan", "quan_ly"]);
    assert.deepStrictEqual(r.roles.ke_toan, { label: "Kế toán", desc: "", tabs: ["order-ledger"] });
    assert.deepStrictEqual(r.roles.quan_ly, { label: "Quản lý", desc: "", full: true, admin: false });
    assert.ok(!A.normalizeRoles({ "Kế toán": { label: "x" } }).ok);
    assert.ok(!A.normalizeRoles({ ke_toan: { label: "  " } }).ok);
    assert.ok(!A.normalizeRoles({ a1: { label: "Trùng" }, a2: { label: "trùng" } }).ok);
    assert.ok(!A.normalizeRoles({ a1: { label: "Giám đốc" } }).ok, "trùng tên vai được bảo vệ");
    assert.ok(!A.normalizeRoles([]).ok && !A.normalizeRoles(null).ok);
});
t("bản sửa trên trang thay vai của file luật; vai xem toàn bộ KHÔNG kèm Quản trị bị chặn ở API quản trị", () => {
    const n = A.normalizeRoles({
        leader: { label: "Leader thị trường", tabs: ["overview", "messages"] },
        cskh: { label: "CSKH", tabs: ["order-ledger", "customers", "cod-recon"] },
        quan_ly: { label: "Quản lý", full: true, admin: false },
    });
    A.setRoleOverrides(n.roles);
    try {
        assert.deepStrictEqual(Object.keys(A.getRoles()).sort(), ["cskh", "director", "leader", "quan_ly"]);
        const l = A.accessForUser({ id: "1", name: "Lộc", role: "leader", teams: ["trung_dong"] });
        assert.deepStrictEqual(l.tabs, ["overview", "messages", ...A.PERSONAL_TABS]);
        assert.ok(!A.checkApi(l, "/api/talpha/order-ledger/market", q("market=AE")).ok, "leader đã bị bỏ Sổ đơn");
        const c = A.accessForUser({ id: "2", name: "Mai", role: "cskh", teams: ["dong_a"] });
        assert.ok(A.canTab(c, "order-ledger") && !A.canTab(c, "cod-recon") && !c.full && !c.admin);
        assert.ok(A.checkApi(c, "/api/talpha/order-ledger/market", q("market=JP")).ok);
        assert.ok(!A.checkApi(c, "/api/talpha/order-ledger/market", q("market=AE")).ok);
        // Vai không còn trong danh sách → tài khoản mang vai đó không thấy số nào (mặc định đóng).
        const m = A.accessForUser({ id: "3", name: "Thắng", role: "marketer", teams: ["*"] });
        assert.deepStrictEqual(m.tabs, [...A.PERSONAL_TABS]);
        const ql = A.accessForUser({ id: "4", name: "Thương", role: "quan_ly", teams: [] });
        assert.ok(ql.full && !ql.admin && A.canTab(ql, "income-statement") && A.seesAllMarkets(ql));
        assert.ok(A.checkApi(ql, "/api/talpha/income-statement", q("")).ok && A.checkApi(ql, "/api/talpha/cod-recon/market", q("market=SG")).ok);
        for (const p of ["/api/users", "/api/talpha/credentials/reveal", "/api/talpha/market-config", "/api/talpha/ad-accounts",
            "/api/talpha/access-roles", "/api/talpha/attendance/settings", "/api/talpha/duong-chua-khai"]) {
            assert.ok(!A.checkApi(ql, p, q("")).ok, p);
            assert.ok(A.checkApi(sanh, p, q("")).ok, p);
            assert.ok(!A.checkApi(l, p, q("")).ok, p);
        }
        // Giám đốc không bị bản sửa trên trang đụng tới.
        assert.ok(A.accessForUser({ id: "5", name: "SA", role: "director", teams: [] }).admin);
    } finally { A.setRoleOverrides(null); }
    assert.ok(A.getRoles().nhan_vien && !A.getRoles().cskh, "bỏ bản sửa → quay về file luật");
});
console.log(`\n${pass} phép thử phân quyền qua.`);
