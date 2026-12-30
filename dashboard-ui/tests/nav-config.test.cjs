/** Menu dashboard (lib/talpha/nav-config.ts): mục → (thư mục con) → tab. Thử cấu trúc sau đợt gộp menu 23/12/2026. */
const assert = require("assert");
const N = require("../.test-build/nav-config.js");

let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log("  ✓", name); };
const group = (id) => N.NAV_GROUPS.find((g) => g.id === id);
const ids = (tabs) => tabs.map((x) => x.id);
const ALL = N.NAV_GROUPS.flatMap((g) => ids(g.tabs));

t("mỗi tab nằm đúng MỘT chỗ, mã và đường dẫn không trùng", () => {
    assert.strictEqual(new Set(ALL).size, ALL.length);
    const slugs = N.NAV_GROUPS.flatMap((g) => g.tabs.map((x) => x.slug));
    assert.strictEqual(new Set(slugs).size, slugs.length);
    assert.strictEqual(new Set(N.NAV_GROUPS.map((g) => g.id)).size, N.NAV_GROUPS.length);
    for (const id of ALL) assert.strictEqual(N.TAB_BY_SLUG[N.TAB_INFO[id].slug], id);
});
t("mục có thư mục con: tabs = mọi tab của các thư mục con, đúng thứ tự", () => {
    for (const g of N.NAV_GROUPS.filter((x) => x.sections)) {
        assert.deepStrictEqual(ids(g.tabs), g.sections.flatMap((s) => ids(s.tabs)), g.id);
        for (const s of g.sections) assert.ok(s.tabs.length > 0 && s.label, `${g.id}/${s.id}`);
    }
});
t("Sổ tay quản lí gồm Quân sư AI + Agent kế toán + Hỏi AI; không còn mục Hỏi AI riêng", () => {
    assert.deepStrictEqual(ids(group("so-tay-quan-li").tabs), ["advisor", "accounting-audit", "closing-coach", "ask-ai"]);
    assert.ok(!group("hoi-ai"));
    assert.strictEqual(N.TAB_INFO["ask-ai"].nhom, "so-tay-quan-li");
    assert.strictEqual(N.TAB_BY_SLUG["ask-ai"], "ask-ai");   // link cũ /talpha/ask-ai vẫn mở
});
t("Thông báo gồm 2 tab: Cập nhật hệ thống + Cảnh báo, đều chỉ giám đốc", () => {
    assert.deepStrictEqual(ids(group("thong-bao").tabs), ["system-updates", "risk-alerts"]);
    assert.deepStrictEqual(group("thong-bao").tabs.map((x) => x.label), ["Cập nhật hệ thống", "Cảnh báo"]);
    for (const id of ["system-updates", "risk-alerts"]) assert.strictEqual(N.TAB_INFO[id].access, "director");
});
t("Tin nhắn + Chatbot Sỹ Anh + AI Chatbot là MỘT mục, ba thư mục con", () => {
    const g = group("tin-nhan");
    assert.deepStrictEqual(g.sections.map((s) => s.label), ["Tin nhắn", "Chatbot Sỹ Anh", "AI Chatbot"]);
    assert.deepStrictEqual(ids(g.sections[0].tabs), ["messages"]);
    // Gọn còn 2 tab 28/12/2026 (Sỹ Anh: bỏ Hàng chờ sale + Nhật ký, Page vào Tổng quan, phần còn lại vào Cài đặt chung).
    assert.deepStrictEqual(ids(g.sections[1].tabs), ["chatbot-overview", "chatbot-settings"]);
    assert.deepStrictEqual(g.sections[1].tabs.map((x) => x.label), ["Tổng quan", "Cài đặt chung"]);
    // AI Learning bỏ khỏi 🧠 21/12/2026 (câu chưa trả lời xem ở Nhật ký AI); Khách hẹn 21/12 + Chăm khách 22/12 (nhánh AI theo camp, gộp 26/12/2026).
    assert.deepStrictEqual(ids(g.sections[2].tabs), ["ai-overview", "ai-knowledge", "ai-logs", "ai-settings", "ai-reservations", "ai-nurture"]);
    assert.ok(!group("chatbot-sy-anh") && !group("ai-chatbot"));
    assert.strictEqual(N.sectionOf(g, "chatbot-settings").id, "chatbot-sy-anh");
    assert.strictEqual(N.sectionOf(g, "ai-logs").id, "ai-chatbot");
    assert.strictEqual(N.sectionOf(group("bao-cao"), "overview"), null);
});
t("Chatbot Sỹ Anh: link cũ của các tab đã gộp vẫn mở đúng chỗ; Cài đặt chung không khoá cả tab cho giám đốc", () => {
    for (const slug of ["chatbot-pages", "chatbot-queue"]) assert.strictEqual(N.TAB_BY_SLUG[slug], "chatbot-overview", slug);
    for (const slug of ["chatbot-rules", "chatbot-test", "chatbot-learning"]) assert.strictEqual(N.TAB_BY_SLUG[slug], "chatbot-settings", slug);
    assert.strictEqual(N.TAB_BY_SLUG["chatbot-logs"], "ai-logs");
    // Link cũ chỉ là bí danh của đường dẫn — không phải tab (không lên menu, không vào trang Phân quyền).
    for (const id of ["chatbot-pages", "chatbot-queue", "chatbot-rules", "chatbot-test", "chatbot-learning", "chatbot-logs"]) assert.ok(!N.TAB_INFO[id], id);
    // Chạy thử + Dạy AI vẫn tích được cho nhân viên; riêng luật chat chung route chỉ trả cho giám đốc.
    assert.strictEqual(N.TAB_INFO["chatbot-settings"].access, undefined);
    // "Cài đặt chung" của AI Chatbot là tab khác, vẫn chỉ giám đốc.
    assert.strictEqual(N.TAB_INFO["ai-settings"].access, "director");
    assert.strictEqual(N.tabTitle("chatbot-test"), "Cài đặt chung · ANTALO");
});
t("Cơ chế MKT nằm trong Kế toán, vẫn ai đăng nhập cũng đọc; không còn mục Quy chế riêng", () => {
    assert.deepStrictEqual(ids(group("ke-toan").tabs), ["income-statement", "cod-recon", "ads-recon", "margin-calc", "mkt-policy"]);
    assert.strictEqual(N.TAB_INFO["mkt-policy"].access, "personal");
    for (const id of ["income-statement", "cod-recon", "ads-recon"]) assert.strictEqual(N.TAB_INFO[id].access, "director");
    assert.ok(!group("quy-che") && group("ke-toan").folder);
});
t("Tính biên lợi nhuận nằm trong Kế toán, vẫn chỉ giám đốc; không còn mục riêng, đường dẫn giữ nguyên", () => {
    assert.ok(!group("bien-loi-nhuan"));
    assert.strictEqual(N.TAB_INFO["margin-calc"].nhom, "ke-toan");
    assert.strictEqual(N.TAB_INFO["margin-calc"].access, "director");
    assert.strictEqual(N.TAB_BY_SLUG["margin-calc"], "margin-calc");
});
t("menu của một người: bỏ tab không được xem, bỏ thư mục con và mục trống", () => {
    const g = N.visibleGroups(["messages", "chatbot-settings", "mkt-policy", "attendance", "products"]);
    assert.deepStrictEqual(g.map((x) => x.id), ["ke-toan", "san-pham", "tin-nhan", "cham-cong"]);
    assert.deepStrictEqual(ids(g[0].tabs), ["mkt-policy"]);
    const chat = g[2];
    assert.deepStrictEqual(chat.sections.map((s) => s.id), ["tin-nhan", "chatbot-sy-anh"]);
    assert.deepStrictEqual(ids(chat.tabs), ["messages", "chatbot-settings"]);
    assert.deepStrictEqual(ids(chat.sections[1].tabs), ["chatbot-settings"]);
    // Giám đốc thấy hết: đúng các mục gốc, không mục nào rỗng.
    assert.deepStrictEqual(N.visibleGroups(ALL).map((x) => x.id), N.NAV_GROUPS.map((x) => x.id));
});
t("trang mở đầu: không rơi vào Cơ chế MKT khi còn màn khác (dù Kế toán đứng trước trong menu)", () => {
    const land = (tabs) => N.landingTabId(N.visibleGroups(tabs));
    assert.strictEqual(land(ALL), "overview");                                              // giám đốc
    assert.strictEqual(land(["marketing", "products", "mkt-policy", "attendance"]), "products");   // nhân viên mặc định
    assert.strictEqual(land(["mkt-policy", "attendance"]), "attendance");                    // chưa có team: Chấm công như trước
    assert.strictEqual(land(["mkt-policy"]), "mkt-policy");
    assert.strictEqual(land([]), null);
});
console.log(`\n${pass} phép thử menu đều qua.`);
