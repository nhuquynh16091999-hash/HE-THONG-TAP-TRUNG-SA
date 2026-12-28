/** Bản cập nhật hệ thống (lib/talpha/releases/notes.ts): xếp loại commit + dựng ghi chú phát hành. */
const assert = require("assert");
const R = require("../.test-build/releases/notes.js");

let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log("  ✓", name); };
const c = (s, extra = {}) => ({ h: "h" + Math.abs(s.length * 7919 + s.charCodeAt(0)), t: 1, s, ...extra });
const kind = (s, extra) => R.classify(c(s, extra));

t("tách mảng việc khỏi câu mô tả, kể cả kiểu feat(x):", () => {
    assert.deepStrictEqual(R.splitSubject("Tổng quan: dời Lãi gộp sang Kế toán"), { area: "Tổng quan", text: "Dời Lãi gộp sang Kế toán", conventional: "" });
    assert.deepStrictEqual(R.splitSubject("feat(chatbot-sy-anh): bỏ bước sản phẩm chính"), { area: "chatbot-sy-anh", text: "Bỏ bước sản phẩm chính", conventional: "feat" });
    assert.strictEqual(R.splitSubject("fix xin thông tin").area, "");
});
t("commit thật của ANTALO rơi đúng loại", () => {
    assert.strictEqual(kind("Tổng quan: thay dải cột xu hướng bằng 7 biểu đồ dễ đọc"), "giao-dien");
    assert.strictEqual(kind("Chatbot Sỹ Anh: gọn còn 2 tab — Tổng quan (có quản lý page) + Cài đặt chung"), "giao-dien");
    assert.strictEqual(kind("Tự xác nhận đơn VN: POS báo lỗi bằng một chuỗi thì không sập cả lượt"), "ban-va");
    assert.strictEqual(kind("fix xin thông tin"), "ban-va");
    assert.strictEqual(kind("Giá vốn UAE: sửa 5 mã khai lẫn giá, khớp lại bằng ảnh"), "so-lieu");
    assert.strictEqual(kind("Giá vốn Saudi: kem Oxyelle dùng giá tạm 23.800đ (giá về UAE)"), "so-lieu");
    assert.strictEqual(kind("Bộ canh gác: lượt soát rơi đúng lúc deploy thì tha một lượt, không báo 🔴 nhầm"), "he-thong");
    assert.strictEqual(kind("Sổ đơn hàng: lọc theo marketer (mọi nước)"), "tinh-nang");
    assert.strictEqual(kind("Tiền COD về UAE: đọc sao kê D&T và soát phí theo bảng giá"), "tinh-nang");
});
t("dòng Loai: của commit thắng luật đoán; Sua-cho / revert là bản vá", () => {
    assert.strictEqual(kind("Giá vốn UAE: sửa 5 mã", { loai: "ban-va" }), "ban-va");
    assert.strictEqual(kind("Tổng quan: thêm ô lọc", { loai: "linh-tinh" }), "tinh-nang");
    assert.strictEqual(kind("AI Chatbot: xin thông tin mỗi mục một dòng", { fixes: "abc1234" }), "ban-va");
    assert.strictEqual(kind('Revert "AI Chatbot: tin nhắc"'), "ban-va");
});

const RAW = [
    { version: "26.12.27", status: "ok", source: "backfill", to: "3023915", started_at: 10, finished_at: 10, commits: [{ h: "3023915", t: 1, s: "AI Chatbot: xin thông tin khách mỗi mục một dòng" }] },
    { version: null, status: "failed", source: "deploy", to: "aaa0001", started_at: 20, finished_at: null, commits: [{ h: "aaa0001", t: 2, s: "Sổ đơn: thêm cột" }] },
    { version: "26.12.28", status: "ok", source: "deploy", to: "bbb0002", started_at: 30, finished_at: 40, commits: [
        { h: "bbb0002", t: 4, s: "AI Chatbot: xin thông tin gộp lại một tin", fixes: "30239154ff" },
        { h: "aaa0001", t: 2, s: "Sổ đơn: thêm cột" },
        { h: "ccc0003", t: 3, s: "Giá vốn UAE: khai 9 mã còn thiếu" }] },
];
t("ghi chú: mới nhất trước, nhóm theo loại, đúng thứ tự loại", () => {
    const notes = R.buildNotes(RAW);
    assert.deepStrictEqual(notes.map((n) => n.version), ["26.12.28", null, "26.12.27"]);
    assert.deepStrictEqual(notes[0].groups.map((g) => g.kind), ["tinh-nang", "ban-va", "so-lieu"]);
    assert.strictEqual(notes[0].total, 3);
    assert.strictEqual(R.countLine(notes[0]), "1 tính năng mới · 1 bản vá lỗi · 1 số liệu & cấu hình");
    assert.strictEqual(notes[2].backfilled, true);
    assert.strictEqual(R.buildNotes(RAW, 1).length, 1);
});
t("bản vá nối với thay đổi nó thay: hai đầu đều ghi số bản", () => {
    const notes = R.buildNotes(RAW);
    const fix = notes[0].groups.find((g) => g.kind === "ban-va").items[0];
    assert.strictEqual(fix.replaces, "26.12.27");
    const bad = notes[2].groups[0].items[0];
    assert.strictEqual(bad.fixed_in, "26.12.28");
    // commit bị sai không nằm trong bản nào của sổ → vẫn là bản vá, không ghi số bản
    const lone = R.buildNotes([{ ...RAW[2], commits: [{ h: "ddd", t: 1, s: "X: y", fixes: "khongco" }] }])[0].groups[0].items[0];
    assert.strictEqual(lone.replaces, "");
});
t("bản cài hỏng không được tính là nơi một thay đổi đã lên", () => {
    const raw = [RAW[1], { ...RAW[2], commits: [{ h: "eee", t: 5, s: "Sổ đơn: bỏ cột thừa", fixes: "aaa0001" }] }];
    const fix = R.buildNotes(raw)[0].groups[0].items[0];
    assert.strictEqual(fix.replaces, "");
});
t("lượt cài đang dở: dưới 40 phút là đang cài, quá thì là chết dở", () => {
    assert.strictEqual(R.pendingState(null, 1000), "none");
    assert.strictEqual(R.pendingState(1000, 1000 + 39 * 60), "installing");
    assert.strictEqual(R.pendingState(1000, 1000 + 41 * 60), "stuck");
});
t("đề xuất của agent: chờ duyệt lâu nhất lên đầu, đã đóng mới nhất trước, dòng hỏng bị bỏ", () => {
    const P = require("../.test-build/releases/proposals.js");
    const base = { kind: "ban-va", title: "Sổ đơn: lọc ngày", why: "a", what: "b", tests: "c", commit: "abc1234" };
    const got = P.buildProposals([
        { ...base, id: "agent/va-moi", status: "cho-duyet", at: 500 },
        { ...base, id: "agent/va-cu", status: "cho-duyet", at: 100 },
        { ...base, id: "agent/tn-xong", kind: "tinh-nang", status: "da-len", at: 50, closed_at: 300 },
        { ...base, id: "agent/va-tu-choi", status: "tu-choi", at: 60, closed_at: 400 },
        { ...base, id: "agent/la", status: "dang-lam", at: 1 },
        { ...base, id: "agent/sai-loai", kind: "so-lieu", status: "cho-duyet", at: 1 },
        null, "chữ",
    ]);
    assert.deepStrictEqual(got.waiting.map((p) => p.id), ["agent/va-cu", "agent/va-moi"]);
    assert.deepStrictEqual(got.recent.map((p) => p.id), ["agent/va-tu-choi", "agent/tn-xong"]);
    assert.deepStrictEqual(P.buildProposals({ khong: "phải mảng" }), { waiting: [], recent: [] });
    assert.strictEqual(P.approveLine(got.waiting[0]), "duyệt agent/va-cu");
    assert.strictEqual(P.waitingFor(0, 3 * 86400), "chờ 3 ngày");
    assert.strictEqual(P.waitingFor(0, 5 * 3600), "chờ 5 giờ");
    assert.strictEqual(P.waitingFor(0, 60), "vừa đề xuất");
});
console.log(`system-releases: ${pass} phép thử qua`);
