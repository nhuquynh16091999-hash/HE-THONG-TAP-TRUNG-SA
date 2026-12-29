// node tests/ai-chatbot-kb-chat.test.cjs (chạy qua npm test)
// AI Chatbot — học kiến thức từ tin mẫu Pancake (lib/ai-chatbot/kb-chat.ts): lọc tin mẫu, soát căn cứ kết quả AI. Dữ liệu giả.
const assert = require("assert");
const K = require("../.test-build/ai-chatbot/kb-chat.js");
const Q = require("../.test-build/ai-chatbot/kb-quick-replies.js");

const T0 = Date.UTC(2026, 10, 20);
const SCRIPT_A = "Vòng tay phong thủy đá thạch anh tóc vàng, size 10mm, giá 350.000đ, combo 2 vòng 600.000đ. Freeship toàn quốc, kiểm hàng rồi mới thanh toán.";
const SCRIPT_B = "Shop gửi bạn bảng size nhẫn: đo chu vi ngón tay bằng sợi chỉ rồi báo shop số mm, shop chọn size giúp bạn nha ạ.";
const msg = (conv, body, dayOffset = 0) => ({ conversationId: conv, body, sentAt: T0 + dayOffset * 86_400_000 });

const tests = [];
const t = (name, fn) => tests.push([name, fn]);

t("pickScripts: chỉ giữ tin page gửi ở ≥ N hội thoại khác nhau", () => {
    const msgs = [
        msg("c1", SCRIPT_A), msg("c2", SCRIPT_A), msg("c3", SCRIPT_A),
        msg("c1", SCRIPT_B), msg("c2", SCRIPT_B),                               // chỉ 2 hội thoại → bỏ
        msg("c4", "Dạ chị Lan ơi đơn của chị đã gửi bưu điện hôm nay rồi ạ, chị để ý điện thoại giúp em nhé."),
    ];
    const s = K.pickScripts(msgs, { minConversations: 3 });
    assert.strictEqual(s.length, 1);
    assert.strictEqual(s[0].conversations, 3);
    assert.ok(s[0].text.includes("350.000đ"));
});

t("pickScripts: cùng hội thoại gửi nhiều lần vẫn tính là 1 hội thoại", () => {
    const s = K.pickScripts([msg("c1", SCRIPT_A), msg("c1", SCRIPT_A), msg("c1", SCRIPT_A), msg("c2", SCRIPT_A)], { minConversations: 3 });
    assert.strictEqual(s.length, 0);
});

t("pickScripts: gần y hệt (khác dấu câu / một chữ) gom chung, giữ bản MỚI NHẤT", () => {
    const newer = SCRIPT_A.replace("350.000đ", "390.000đ");
    const s = K.pickScripts([msg("c1", SCRIPT_A, 0), msg("c2", SCRIPT_A + " ", 1), msg("c3", newer, 5)], { minConversations: 3 });
    assert.strictEqual(s.length, 1);
    assert.ok(s[0].text.includes("390.000đ"), "phải giữ bản gửi gần nhất (giá mới)");
});

t("pickScripts: bỏ tin có SĐT / email (thông tin khách, xác nhận đơn) và tin quá ngắn", () => {
    const withPhone = "Shop xác nhận đơn: vòng tay thạch anh 350.000đ, giao tới số 0912 345 678, phường 5 quận 3 nhé ạ.";
    const s = K.pickScripts([msg("c1", withPhone), msg("c2", withPhone), msg("c3", withPhone),
        msg("c1", "Dạ vâng ạ"), msg("c2", "Dạ vâng ạ"), msg("c3", "Dạ vâng ạ")], { minConversations: 3 });
    assert.strictEqual(s.length, 0);
});

t("pickScripts: giới hạn số mẫu + tổng ký tự gửi AI", () => {
    const msgs = [];
    for (let i = 0; i < 10; i++) {
        const body = `Mẫu số ${i}: sản phẩm ${"abcdefghij"[i]}x có công dụng riêng thứ ${i}, dùng mỗi ngày hai lần sau bữa ăn, hộp ${i}0 viên nha.`;
        for (const c of ["c1", "c2", "c3"]) msgs.push(msg(c, body));
    }
    assert.strictEqual(K.pickScripts(msgs, { minConversations: 3, maxScripts: 4 }).length, 4);
    const capped = K.pickScripts(msgs, { minConversations: 3, maxChars: 250 });
    assert.ok(capped.reduce((n, s) => n + s.text.length, 0) <= 250 || capped.length === 1);
});

t("scriptsHash: không phụ thuộc thứ tự, đổi nội dung thì đổi", () => {
    const a = [{ text: "x1", conversations: 3, uses: 3, lastAt: 1 }, { text: "x2", conversations: 4, uses: 4, lastAt: 2 }];
    assert.strictEqual(K.scriptsHash(a), K.scriptsHash([a[1], a[0]]));
    assert.notStrictEqual(K.scriptsHash(a), K.scriptsHash([a[0], { ...a[1], text: "x3" }]));
});

t("buildExtractPrompt: có tên page, nước, từng mẫu kèm số hội thoại, cấm bịa", () => {
    const p = K.buildExtractPrompt({ pageName: "Golden Pearl Jewelry TW", market: "TW", scripts: [{ text: SCRIPT_A, conversations: 7, uses: 9, lastAt: T0 }] });
    assert.ok(p.system.includes("Golden Pearl Jewelry TW") && p.system.includes("TW"));
    assert.ok(/ONLY/.test(p.system) && /EXACTLY/.test(p.system));
    assert.ok(p.user.includes("sent in 7 conversations") && p.user.includes(SCRIPT_A));
});

t("parseExtracted: nhận mục đúng, giữ nguyên giá có trong mẫu", () => {
    const out = JSON.stringify({ entries: [
        { kind: "product", title: "Vòng tay thạch anh tóc vàng", content: "Size 10mm. Giá 350.000đ, combo 2 vòng 600.000đ.", keywords: ["vòng tay", "thạch anh"] },
        { kind: "policy", title: "Giao hàng", content: "Freeship toàn quốc, kiểm hàng rồi mới thanh toán.", keywords: [] },
    ] });
    const r = K.parseExtracted("```json\n" + out + "\n```", SCRIPT_A);
    assert.strictEqual(r.entries.length, 2);
    assert.strictEqual(r.dropped.length, 0);
    assert.deepStrictEqual(r.entries[0].keywords, ["vòng tay", "thạch anh"]);
});

t("parseExtracted: BỎ mục có con số / link không nằm trong mẫu (AI tự thêm giá)", () => {
    const out = JSON.stringify({ entries: [
        { kind: "product", title: "Vòng tay thạch anh", content: "Giá 450.000đ, bảo hành 12 tháng.", keywords: [] },
        { kind: "policy", title: "Đặt hàng", content: "Đặt tại https://shop-la.vn nhé.", keywords: [] },
        { kind: "policy", title: "Giao hàng", content: "Freeship toàn quốc.", keywords: [] },
    ] });
    const r = K.parseExtracted(out, SCRIPT_A);
    assert.deepStrictEqual(r.entries.map((e) => e.title), ["Giao hàng"]);
    assert.strictEqual(r.dropped.length, 2);
    assert.ok(r.dropped[0].why.includes("450000"));
});

t("parseExtracted: bỏ loại lạ, thiếu nội dung, có SĐT, trùng tiêu đề", () => {
    const out = JSON.stringify({ entries: [
        { kind: "order", title: "Đơn của chị Lan", content: "Đơn đã gửi bưu điện hôm nay." },
        { kind: "faq", title: "Hỏi", content: "ngắn" },
        { kind: "page_info", title: "Liên hệ", content: "Gọi 0912 345 678 để được tư vấn thêm nhé." },
        { kind: "policy", title: "Giao hàng", content: "Freeship toàn quốc." },
        { kind: "policy", title: "giao  hàng", content: "Freeship toàn quốc, kiểm hàng." },
    ] });
    const r = K.parseExtracted(out, SCRIPT_A + " 0912 345 678");
    assert.deepStrictEqual(r.entries.map((e) => e.title), ["Giao hàng"]);
    assert.strictEqual(r.dropped.length, 4);
});

t("parseExtracted: JSON hỏng / sai khuôn → null (nơi gọi thử lại)", () => {
    assert.strictEqual(K.parseExtracted("không phải json", SCRIPT_A), null);
    assert.strictEqual(K.parseExtracted(JSON.stringify({ items: [] }), SCRIPT_A), null);
    assert.deepStrictEqual(K.parseExtracted(JSON.stringify({ entries: [] }), SCRIPT_A).entries, []);
});

t("chatEntryRef: cùng page + loại + tên (khác hoa thường / dấu cách) → cùng khoá; khác page → khác", () => {
    const a = K.chatEntryRef("123", "product", "Vòng tay  Thạch Anh");
    assert.strictEqual(a, K.chatEntryRef("123", "product", "vòng tay thạch anh"));
    assert.notStrictEqual(a, K.chatEntryRef("456", "product", "vòng tay thạch anh"));
    assert.ok(K.isChatEntryRef(a) && a.startsWith("pancake_chat:123:product:"));
    assert.ok(!K.isChatEntryRef("pos:1:2"));
});

// ─── File "Trả lời nhanh" Pancake (kb-quick-replies.ts) — dòng giả đúng khuôn file thật (sheet quick_replies) ───
const QR_ROWS = [
    ["quickReplyIndex", "topic", "shortcut", "message", "photos", "folders", "files"],
    [0, "1. Chào & giá", "chao", "✨ 18K GOLD HEART SET ✨\n\n💛 Necklace + Earrings\n⚖️ Approx. 0.9 grams", "https://content.pancake.vn/a.jpg https://content.pancake.vn/b.jpg", "", "[]"],
    [0, "1. Chào & giá", "chao", "🎉 PROMO 🎉\n🌈 1 Set – ¥8,999\n🌈 2 Sets – ¥15,999", "", "", "[]"],
    [1, "3. Giải đáp", "cod", "💵 YES PO, CASH ON DELIVERY!\n\nNo advance payment.", "", "", "[]"],
    [2, "4. Chốt đơn", "thongtin", "Okay po 💬 Please send:\n\n👤 Full name:\n📞 Phone number:\n📮 Postal code (〒):", "", "", "[]"],
    [3, "4. Chốt đơn", "xacnhan", "📝 ORDER CONFIRMATION\n💛 Order: ___ Heart Set(s) – ¥___", "", "", "[]"],
    [4, "6. Sau bán", "anh", "", "https://content.pancake.vn/c.jpg", "", "[]"],
    [5, "1. Chào & giá", "MUA,K", "Would you like 1 or 2 sets, po? 😊", "", "", "[]"],
];

t("parseQuickReplyRows: gom nhiều dòng cùng quickReplyIndex thành MỘT câu, giữ thứ tự + ảnh", () => {
    const p = Q.parseQuickReplyRows(QR_ROWS);
    assert.strictEqual(p.error, null);
    assert.deepStrictEqual(p.replies.map((r) => r.shortcut), ["chao", "cod", "thongtin", "xacnhan", "anh", "MUA,K"]);
    assert.strictEqual(p.replies[0].messages.length, 2);
    assert.strictEqual(p.replies[0].photos.length, 2);
});

t("parseQuickReplyRows: file không đúng khuôn → báo lỗi dễ hiểu", () => {
    assert.ok(Q.parseQuickReplyRows([["a", "b"], ["1", "2"]]).error.includes("shortcut"));
    assert.ok(Q.parseQuickReplyRows([["shortcut", "message"]]).error);
});

t("quickRepliesToKb: giữ nguyên chữ, tiêu đề bỏ emoji; mẫu điền thông tin / xác nhận đơn và câu chỉ có ảnh được GIỮ và đánh dấu", () => {
    const { entries, skipped } = Q.quickRepliesToKb("P1", Q.parseQuickReplyRows(QR_ROWS).replies);
    assert.deepStrictEqual(entries.map((e) => e.metadata.shortcut), ["chao", "cod", "thongtin", "xacnhan", "anh", "MUA,K"]);
    assert.deepStrictEqual(skipped, []);
    const by = (k) => entries.find((e) => e.metadata.shortcut === k);
    assert.strictEqual(by("thongtin").metadata.form, "ask");
    assert.ok(by("thongtin").content.includes("📮 Postal code (〒):"), "mẫu giữ nguyên từng dòng");
    assert.strictEqual(by("xacnhan").metadata.form, "confirm");
    assert.strictEqual(by("anh").metadata.photo_only, true);
    assert.deepStrictEqual(by("anh").metadata.photos, ["https://content.pancake.vn/c.jpg"]);
    assert.strictEqual(by("chao").metadata.form, undefined);
    // Câu không chữ, không ảnh thì vẫn bỏ.
    assert.strictEqual(Q.quickRepliesToKb("P1", [{ index: "9", topic: "X", shortcut: "rong", messages: [""], photos: [] }]).skipped.length, 1);
    const chao = entries[0];
    assert.strictEqual(chao.title, "18K GOLD HEART SET");
    assert.ok(chao.content.includes("¥8,999") && chao.content.includes("¥15,999") && chao.content.includes("0.9 grams"));
    assert.deepStrictEqual(chao.keywords, ["chao", "Chào & giá"]);
    assert.ok(chao.ref.startsWith("pancake_qr:P1:") && Q.isQuickReplyRef(chao.ref));
    assert.deepStrictEqual(by("MUA,K").keywords, ["MUA", "K", "Chào & giá"]);
});

t("quickRepliesToKb: cùng phím tắt ở hai page → khoá khác; tải lại cùng file → cùng khoá", () => {
    const r = Q.parseQuickReplyRows(QR_ROWS).replies;
    const a = Q.quickRepliesToKb("P1", r).entries.map((e) => e.ref);
    assert.deepStrictEqual(a, Q.quickRepliesToKb("P1", r).entries.map((e) => e.ref));
    assert.notDeepStrictEqual(a, Q.quickRepliesToKb("P2", r).entries.map((e) => e.ref));
});

t("isFormTemplate: nhận mẫu có ___ hoặc ≥ 3 ô 'Tên:' trống; không nhầm câu thường có dấu hai chấm", () => {
    assert.ok(Q.isFormTemplate("Order: ___"));
    assert.ok(Q.isFormTemplate("Please send:\nName:\nPhone:\nAddress:"));
    assert.ok(!Q.isFormTemplate("📮 HOW TO SEND YOUR ADDRESS:\nJust type your postal code and address."));
});

t("guessPageFromFileName: tên file Pancake → đúng page (ưu tiên trùng tên hẳn)", () => {
    const pages = [{ name: "Luxeora Gold Jewelry JP" }, { name: "Luxeora Gold Jewelry" }, { name: "Golden Pearl Jewelry TW" }];
    assert.strictEqual(Q.guessPageFromFileName("quick_replies_Luxeora Gold Jewelry_1795872758.xlsx", pages).name, "Luxeora Gold Jewelry");
    assert.strictEqual(Q.guessPageFromFileName("quick_replies_Golden Pearl Jewelry TW_123456789.xlsx", pages).name, "Golden Pearl Jewelry TW");
    assert.strictEqual(Q.guessPageFromFileName("abc.xlsx", pages), null);
});

t("đoán page CHỈ khi trùng hẳn tên (28/11/2026: file HerbaLife KSA từng bị gán nhầm vào page HerbaLife Đài) + chặn tải nhầm hàng", () => {
    const pages = [{ page_id: "TW1", name: "HerbaLife Natural Care " }, { page_id: "JP1", name: "Luxeora Gold Jewelry" },
        { page_id: "JP2", name: "Luxeora Gold Jewelry JP" }, { page_id: "JP3", name: "𝑯𝒐𝒏𝒈𝑲𝒐𝒏𝒈 𝑮𝒐𝒍𝒅𝒆𝒏 𝑩𝒓𝒂𝒄𝒆𝒍𝒆𝒕" },
        { page_id: "SG1", name: "Golden Elegance Singapore" }, { page_id: "SG2", name: "Golden Elegance Singapore" }];
    assert.strictEqual(Q.guessPageFromFileName("quick_replies_HerbaLife Natural Care - KSA_1794543337.xlsx", pages), null);
    assert.strictEqual(Q.filePageKey("quick_replies_HerbaLife Natural Care - KSA_1794543337 (1).xlsx"), "herbalife natural care ksa");
    assert.strictEqual(Q.guessPageFromFileName("quick_replies_𝑯𝒐𝒏𝒈𝑲𝒐𝒏𝒈 𝑮𝒐𝒍𝒅𝒆𝒏 𝑩𝒓𝒂𝒄𝒆𝒍𝒆𝒕_1793259880.xlsx", pages).page_id, "JP3");
    // tải file của Luxeora JP vào hàng Luxeora → chặn; đúng hàng → cho; tên file không trùng page nào → cho (file đổi tên)
    assert.strictEqual(Q.fileBelongsToOtherPage("quick_replies_Luxeora Gold Jewelry JP_1794644630.xlsx", "JP1", pages).page_id, "JP2");
    assert.strictEqual(Q.fileBelongsToOtherPage("quick_replies_Luxeora Gold Jewelry JP_1794644630.xlsx", "JP2", pages), null);
    assert.strictEqual(Q.fileBelongsToOtherPage("kich-ban-moi.xlsx", "JP1", pages), null);
    // hai page trùng tên: tải ở hàng nào trong hai hàng đó cũng được
    assert.strictEqual(Q.fileBelongsToOtherPage("quick_replies_Golden Elegance Singapore_1.xlsx", "SG2", pages), null);
});

t("buildKeywordPrompt / parseKeywordResult: từ khoá theo đúng thứ tự câu, bỏ số dài, gộp trùng, câu thiếu = rỗng", () => {
    const p = Q.buildKeywordPrompt("Luxeora", [{ title: "SPECIAL PROMO", content: "1 Set – ¥8,999", shortcut: "gia", topic: "1. Chào & giá" },
        { title: "COD", content: "Cash on delivery", shortcut: "cod", topic: "3. Giải đáp" }]);
    assert.ok(p.user.includes('i="1" shortcut="gia"') && p.user.includes('i="2" shortcut="cod"') && /no prices/i.test(p.system));
    const r = Q.parseKeywordResult(JSON.stringify({ items: [
        { i: 2, keywords: ["cod", "pay on delivery", "bayad pagdating", "COD"] },
        { i: 1, keywords: ["how much", "magkano", "price 8999", "hm", "how  much"] },
        { i: 9, keywords: ["ngoài phạm vi"] },
    ] }), 3);
    assert.deepStrictEqual(r[0], ["how much", "magkano", "hm"]);
    assert.deepStrictEqual(r[1], ["cod", "pay on delivery", "bayad pagdating", "COD"]);
    assert.deepStrictEqual(r[2], []);
    assert.strictEqual(Q.parseKeywordResult("hỏng", 2), null);
});

t("ảnh mẫu của page: chỉ tải từ máy chủ ảnh trong danh sách, phải https", () => {
    const hosts = ["content.pancake.vn"];
    assert.strictEqual(K.allowedImageUrl("https://content.pancake.vn/2-2611/2026/11/12/de0be1be.jpg", hosts), true);
    assert.strictEqual(K.allowedImageUrl("http://content.pancake.vn/a.jpg", hosts), false);
    assert.strictEqual(K.allowedImageUrl("https://content.pancake.vn.evil.io/a.jpg", hosts), false);
    assert.strictEqual(K.allowedImageUrl("https://scontent.xx.fbcdn.net/v/t1/x.jpg", hosts), false);
    assert.strictEqual(K.allowedImageUrl("https://127.0.0.1/a.jpg", hosts), false);
    assert.strictEqual(K.allowedImageUrl("không phải url", hosts), false);
    assert.strictEqual(K.allowedImageUrl("https://content.pancake.vn/a.jpg", []), false);
});

(async () => {
    console.log("── AI Chatbot: học kiến thức từ tin mẫu Pancake ──");
    let ok = 0;
    for (const [n, f] of tests) {
        try { await f(); ok++; console.log("  ✓", n); } catch (e) { console.error("  ✗", n); console.error(e); process.exit(1); }
    }
    console.log(`\n${ok} phép thử học tin nhắn đạt.`);
})();
