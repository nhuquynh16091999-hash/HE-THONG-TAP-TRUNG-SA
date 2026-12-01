/**
 * Hai cột nhập tay "Xử lý" + "Ghi chú xử lý" của Sổ đơn hàng (Sỹ Anh yêu cầu 01/12/2026).
 *
 * Chỗ sai là hại thật:
 *   • gửi lên mỗi ghi chú mà ô "Xử lý" bị đặt lại "chưa" (hoặc ngược lại) → người sau tưởng đơn chưa ai gọi, gọi
 *     trùng khách; nên ô nào KHÔNG gửi thì phải ra null (= giữ nguyên trong câu ghi), không ra '' / false;
 *   • ghi chú dài bị cắt cụt lặng lẽ → người ghi tưởng đã lưu đủ;
 *   • thiếu mã đơn mà vẫn ghi → dòng mồ côi không hiện ở đơn nào.
 */
const assert = require("assert");
const H = require("../.test-build/order-handling.js");

let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log("  ✓", name); };

console.log("── Soát đầu vào ──");
t("chỉ đánh dấu: note không có trong patch (giữ nguyên ghi chú đang lưu)", () => {
    const r = H.parseHandlingPatch({ order_no: "161", done: true });
    assert.deepStrictEqual(r, { ok: true, patch: { order_no: "161", done: true } });
    assert.ok(!("note" in r.patch));
});
t("chỉ ghi chú: done không có trong patch (giữ nguyên dấu đã xử lý)", () => {
    const r = H.parseHandlingPatch({ order_no: "161", note: "đã gọi, hẹn giao lại thứ 5" });
    assert.deepStrictEqual(r, { ok: true, patch: { order_no: "161", note: "đã gọi, hẹn giao lại thứ 5" } });
    assert.ok(!("done" in r.patch));
});
t("ghi chú gom về một dòng, bỏ khoảng trắng thừa; chuỗi rỗng = xoá ghi chú (vẫn là một lượt ghi)", () => {
    assert.strictEqual(H.parseHandlingPatch({ order_no: "1", note: "  gọi lần 1\n không nghe   máy \t" }).patch.note, "gọi lần 1 không nghe máy");
    assert.deepStrictEqual(H.parseHandlingPatch({ order_no: "1", note: "   " }), { ok: true, patch: { order_no: "1", note: "" } });
});
t("mã đơn: số cũng nhận (POS trả số), bỏ khoảng trắng; thiếu / rỗng / dài quá thì từ chối", () => {
    assert.strictEqual(H.parseHandlingPatch({ order_no: 161, done: false }).patch.order_no, "161");
    assert.strictEqual(H.parseHandlingPatch({ order_no: " TW-0912 ", done: false }).patch.order_no, "TW-0912");
    for (const body of [{ done: true }, { order_no: "", done: true }, { order_no: "   ", done: true }, { order_no: null, done: true },
        { order_no: "x".repeat(H.HANDLING_ORDER_NO_MAX + 1), done: true }]) {
        assert.strictEqual(H.parseHandlingPatch(body).ok, false, JSON.stringify(body).slice(0, 60));
    }
});
t("ghi chú dài quá giới hạn thì TỪ CHỐI, không cắt cụt; đúng giới hạn thì nhận", () => {
    assert.strictEqual(H.parseHandlingPatch({ order_no: "1", note: "a".repeat(H.HANDLING_NOTE_MAX) }).ok, true);
    const r = H.parseHandlingPatch({ order_no: "1", note: "a".repeat(H.HANDLING_NOTE_MAX + 1) });
    assert.strictEqual(r.ok, false);
    assert.ok(/dài quá/.test(r.error), r.error);
});
t("sai kiểu / không có gì để lưu / body rác thì từ chối", () => {
    for (const body of [{ order_no: "1" }, { order_no: "1", done: "true" }, { order_no: "1", done: 1 }, { order_no: "1", note: 5 },
        { order_no: "1", note: null }, null, "abc", 7, []]) {
        assert.strictEqual(H.parseHandlingPatch(body).ok, false, JSON.stringify(body));
    }
});

console.log("── Ghi và đọc ──");
t("giá trị cột status: không gửi = null (giữ nguyên), true = 'done', false = '' (bỏ đánh dấu)", () => {
    assert.strictEqual(H.handlingStatusValue(undefined), null);
    assert.strictEqual(H.handlingStatusValue(true), "done");
    assert.strictEqual(H.handlingStatusValue(false), "");
});
t("dòng bảng → giao diện: Date của Postgres ra ISO; trạng thái lạ / trống coi là chưa xử lý", () => {
    assert.deepStrictEqual(
        H.handlingItem({ order_no: "161", status: "done", note: "đã gọi", updated_by_name: "Thương", updated_at: new Date("2026-12-01T03:32:00Z") }),
        { done: true, note: "đã gọi", by: "Thương", at: "2026-12-01T03:32:00.000Z" });
    assert.deepStrictEqual(
        H.handlingItem({ order_no: "160", status: "", note: null, updated_by_name: null, updated_at: null }),
        { done: false, note: "", by: null, at: null });
    assert.strictEqual(H.handlingItem({ order_no: "1", status: "khac", note: "", updated_by_name: "A", updated_at: "2026-12-01T03:32:00Z" }).done, false);
});

console.log(`\n${pass} test qua`);
