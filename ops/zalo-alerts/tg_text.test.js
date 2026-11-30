// node tg_text.test.js   (không gọi mạng)
// Định dạng tin Telegram: cờ → HTML luôn hợp lệ, chia tin theo 2 giới hạn của Telegram (ký tự + số thẻ định dạng).
const assert = require("assert");
const { B, I, C, Q, X, M, F, medal, plainText, toHtml, splitMessage } = require("./tg_text");

let ok = 0;
const t = (name, fn) => {
    try { fn(); ok++; }
    catch (e) { console.error(`✗ ${name}`); throw e; }
};
const countTags = (html) => (html.match(/<(b|i|code|blockquote|a)[ >]/g) || []).length;
const balanced = (html) => ["b", "i", "code", "blockquote", "a"].every((tag) =>
    (html.match(new RegExp(`<${tag}[ >]`, "g")) || []).length === (html.match(new RegExp(`</${tag}>`, "g")) || []).length);

t("cờ → thẻ HTML của Telegram; chữ trơn bỏ hết cờ", () => {
    const m = `${B("TIÊU ĐỀ")}\n${I("nguồn")}\n👤 Ana · ${C("0912345359")}\n${Q("trích")}\n${X("thu gọn")}`;
    assert.strictEqual(toHtml(m), "<b>TIÊU ĐỀ</b>\n<i>nguồn</i>\n👤 Ana · <code>0912345359</code>\n<blockquote>trích</blockquote>\n<blockquote expandable>thu gọn</blockquote>");
    assert.strictEqual(plainText(m), "TIÊU ĐỀ\nnguồn\n👤 Ana · 0912345359\ntrích\nthu gọn");
});

t("tên khách / tên camp có < > & không làm hỏng tin (Telegram từ chối cả tin nếu HTML hỏng)", () => {
    assert.strictEqual(toHtml(`${B("A&B <Sale>")} x > y`), "<b>A&amp;B &lt;Sale&gt;</b> x &gt; y");
    assert.strictEqual(toHtml(C("JP/THANG/<b>fake</b>&")), "<code>JP/THANG/&lt;b&gt;fake&lt;/b&gt;&amp;</code>");
    assert.strictEqual(plainText(B("A&B <Sale>")), "A&B <Sale>");
});

t("gạch dưới và dấu sao trong tên camp là chữ thường (không dùng markdown)", () => {
    assert.strictEqual(toHtml(`camp_a *b* _c_ ${B("d_e")}`), "camp_a *b* _c_ <b>d_e</b>");
});

t("nhắc tên: có mã người dùng Telegram → thẻ tg://user; thiếu mã → chỉ là chữ", () => {
    assert.strictEqual(toHtml(M("Thương", "5551234567")), '<a href="tg://user?id=5551234567">@Thương</a>');
    assert.strictEqual(toHtml(M("@Thương", "")), "@Thương");
    assert.strictEqual(plainText(`☎️ ${M("Thương", 42)} · gọi`), "☎️ @Thương · gọi");
    assert.strictEqual(toHtml(`☎️ ${M("Thương", 42)} · ${B("GỌI 2 KHÁCH")}`), '☎️ <a href="tg://user?id=42">@Thương</a> · <b>GỌI 2 KHÁCH</b>');
});

t("HTML luôn cân: thẻ thiếu đóng tự đóng, cờ đóng lạc bị bỏ, đan chéo được lồng lại", () => {
    assert.strictEqual(toHtml("\uE000mở mà không đóng"), "<b>mở mà không đóng</b>");
    assert.strictEqual(toHtml("đóng lạc\uE001 đây"), "đóng lạc đây");
    assert.strictEqual(toHtml("\uE000a\uE002b\uE001c\uE003"), "<b>a<i>b</i></b><i>c</i>");
});

t("luật lồng của Telegram: trong <code> không còn thẻ nào; khối trích dẫn không lồng khối trích dẫn", () => {
    assert.strictEqual(toHtml(C(`${B("đậm")} trong mã`)), "<code>đậm trong mã</code>");
    assert.strictEqual(toHtml(X(`ngoài ${Q("trong")}`)), "<blockquote expandable>ngoài trong</blockquote>");
    assert.strictEqual(toHtml(X(`${B("👤 Lộc")}\n🟢 ${C("TW/LOC/042")}`)), "<blockquote expandable><b>👤 Lộc</b>\n🟢 <code>TW/LOC/042</code></blockquote>");
    assert.strictEqual(C(""), "", "không có gì để chép thì không sinh thẻ rỗng (Telegram từ chối thẻ rỗng)");
    assert.strictEqual(X(""), "");
});

t("F: một dòng một ý — nhãn đậm, giá trị thường; medal: 🥇🥈🥉 rồi số", () => {
    assert.strictEqual(toHtml(F("💰", "Tiền ads", "2.400.000đ ▲12%")), "💰 <b>Tiền ads:</b> 2.400.000đ ▲12%");
    assert.deepStrictEqual([0, 1, 2, 3, 9].map(medal), ["🥇", "🥈", "🥉", "4.", "10."]);
});

t("tin ngắn: một phần, y nguyên", () => {
    assert.deepStrictEqual(splitMessage(`${B("ngắn")} thôi`), [`${B("ngắn")} thôi`]);
});

t("chia theo KÝ TỰ: cắt ở dòng trống, mỗi phần bắt đầu ở đầu một khách", () => {
    const text = Array.from({ length: 40 }, (_, i) => `${B(`Khách ${i}`)}\n${"y".repeat(200)}`).join("\n\n");
    const parts = splitMessage(text);
    assert.ok(parts.length >= 3);
    for (const p of parts) {
        assert.ok(plainText(p).length <= 3900, `phần dài ${plainText(p).length}`);
        assert.ok(/^Khách \d+\n/.test(plainText(p)), "không xẻ đôi một khách");
        assert.ok(balanced(toHtml(p)));
    }
    assert.strictEqual(parts.map(plainText).join("\n\n"), plainText(text), "không mất chữ nào");
});

t("chia theo SỐ THẺ: quá 100 thẻ định dạng một tin là Telegram lặng lẽ bỏ định dạng phần sau", () => {
    const text = Array.from({ length: 150 }, (_, i) => `${B(`${i + 1}.`)} ${C(`0912${String(i).padStart(6, "0")}`)}`).join("\n");
    assert.ok(plainText(text).length < 3900, "ngắn hơn một tin — chỉ số thẻ buộc phải chia");
    const parts = splitMessage(text);
    assert.ok(parts.length >= 4);
    for (const p of parts) assert.ok(countTags(toHtml(p)) <= 100, `${countTags(toHtml(p))} thẻ`);
    assert.strictEqual(parts.map(plainText).join("\n"), plainText(text));
});

t("cắt giữa một khối thu gọn: đóng khối ở tin trước, mở lại ở tin sau", () => {
    const text = `${B("ĐẦU TIN")}\n\n${X(Array.from({ length: 300 }, (_, i) => `${B(`camp ${i}`)} · ${"x".repeat(30)}`).join("\n"))}\n\ncuối`;
    const parts = splitMessage(text);
    assert.ok(parts.length >= 3);
    for (const [i, p] of parts.entries()) {
        const html = toHtml(p);
        assert.ok(balanced(html), `phần ${i} lệch thẻ`);
        assert.ok(countTags(html) <= 100);
        if (i > 0) assert.ok(html.startsWith("<blockquote expandable>"), "tin sau mở lại khối đang dở");
    }
    assert.ok(toHtml(parts[parts.length - 1]).endsWith("</blockquote>\n\ncuối"));
});

t("một dòng dài hơn cả một tin: vẫn chia được, không xẻ đôi emoji", () => {
    const parts = splitMessage("😀 ".repeat(3000));
    assert.ok(parts.length >= 2);
    for (const p of parts) {
        assert.ok(plainText(p).length <= 3900);
        assert.ok(!/[\uD800-\uDBFF]$/.test(p) && !/^[\uDC00-\uDFFF]/.test(p), "cắt giữa cặp surrogate");
    }
});

t("chuỗi HTML gửi đi (chữ + thẻ + ký tự thoát) cũng dưới 4096 — tin toàn dấu & < > hay toàn thẻ vẫn lọt", () => {
    const escapes = Array.from({ length: 60 }, (_, i) => `${i} ${"A&B <x> ".repeat(8)}`).join("\n");
    const tags = X(Array.from({ length: 200 }, (_, i) => `${B(`${i}.`)} ${C("camp")} ${I("x")}`).join("\n"));
    for (const text of [escapes, tags]) {
        const parts = splitMessage(text);
        assert.ok(parts.length >= 2);
        for (const p of parts) assert.ok(toHtml(p).length <= 4096, `HTML dài ${toHtml(p).length}`);
        assert.strictEqual(parts.map(plainText).join("\n"), plainText(text));
    }
});

t("giới hạn riêng (config maxChars) được tôn trọng", () => {
    const parts = splitMessage(Array.from({ length: 30 }, (_, i) => `dòng ${i} ${"z".repeat(80)}`).join("\n"), { maxChars: 500 });
    assert.ok(parts.length >= 5 && parts.every((p) => plainText(p).length <= 500));
});

console.log(`tg_text.test.js: ${ok}/${ok} PASS`);
