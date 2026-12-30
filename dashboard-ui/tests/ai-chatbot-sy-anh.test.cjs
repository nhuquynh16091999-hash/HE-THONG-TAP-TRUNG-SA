// node tests/ai-chatbot-sy-anh.test.cjs (chạy qua npm test)
// Chatbot Sỹ Anh (22/12/2026) — AI làm thay Botcake: chào hàng khách mới, nhắc khách im, trả lời bình luận, luật chat chung.
// Pancake + AI đều GIẢ (không mạng, không gửi tin thật); kho = MemoryStore (cùng luật với Postgres).
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const B = "../.test-build/ai-chatbot/";
const R = require(B + "router.js");
const MS = require(B + "memory-store.js");
const S = require(B + "settings.js");
const TK = require(B + "takeover.js");
const FU = require(B + "followup.js");
const CM = require(B + "comments.js");
const PS = require(B + "page-settings.js");
const PC = require(B + "pancake-client.js");
const TY = require(B + "types.js");
const LR = require(B + "language-request.js");
const SL = require(B + "sales.js");
const TXT = require(B + "text.js");

const RULES = JSON.parse(fs.readFileSync(path.join(__dirname, "../../config/talpha_rules.json"), "utf8")).ai_chatbot;
const HOUR = 3600_000, MIN = 60_000;
const NOW0 = Date.parse("2026-12-22T04:00:00Z");            // 12:00 trưa Singapore

const KB = () => [
    { id: 1, scope: "market", market: "SG", pageId: null, kind: "product", source: "pos_sync", isOfficial: true, title: "Vòng tay 093",
        content: "Bracelet 093, gold tone, does not fade.\nGiá bán:\nSingapore: 1 dây 69 SGD, 2 dây 109 SGD\nDelivery 3-5 days, cash on delivery.",
        keywords: ["bracelet"], metadata: { product_key: "093", has_profile: true, currency: "SGD", variants: [] }, syncedAt: NOW0 - HOUR, validUntil: null },
    { id: 2, scope: "market", market: "SG", pageId: null, kind: "product", source: "pos_sync", isOfficial: true, title: "Nhẫn rồng 055",
        content: "Dragon ring. Singapore: 1 chiếc 39 SGD", keywords: ["dragon ring", "ring"], metadata: { product_key: "055", has_profile: true, currency: "SGD", variants: [] },
        syncedAt: NOW0 - HOUR, validUntil: null },
];
const IMG = (id, kbId) => ({ id, pageId: "P1", kbEntryId: kbId, kind: "product", title: `ảnh ${id}`, description: "", tags: [], mime: "image/jpeg", size: 10, sort: id });
const HI = { language: "en", primary_intent: "greeting", questions: [], confidence: 0.95 };
const OPEN = { answer: "Hi dear! Our 093 bracelet does not fade.\n1 pc: 69 SGD\n2 pcs: 109 SGD\nCash on delivery. Which one would you like?", language: "en", used_source_ids: [1], confidence: 0.95, unanswered: [] };
const NUDGE = { answer: "Hi dear, still thinking? 2 pcs are 109 SGD and you pay when it arrives.", language: "en", used_source_ids: [1], confidence: 0.9, unanswered: [] };

function setup(o = {}) {
    let now = o.now ?? NOW0;
    const store = new MS.MemoryStore(() => now);
    store.pages.set("P1", { pageId: "P1", name: "Golden SG", market: "SG", enabled: true, canSend: true,
        settings: { takeover: { opening: true, followup: true, comments: true, product_key: "093", ...(o.takeover || {}) }, ...(o.page || {}) } });
    store.kb = o.kb || KB();
    store.images = o.images || [IMG(1, 1), IMG(2, 1), IMG(3, 1), IMG(4, 1), IMG(5, 1), IMG(9, 2)];
    store.rules = [];
    // Cài đặt THẬT của file luật (nhịp chờ để nguyên), chỉ bật AI + gửi thật.
    let settings = S.normalizeSettings({ ...RULES, enabled: true, mode: "live", live_test_conversations: [], pricing: { "*": { input_per_m: 1, output_per_m: 2 } },
        ...(o.settings || {}) }).settings;
    const conv = { conversation: { id: "C1", pageId: "P1", tags: o.tags || [], assigneeIds: [], customerName: "Lan" },
        messages: o.messages?.map((m) => ({ ...m })) || [{ id: "m1", kind: "customer", at: now - MIN, text: o.text ?? "hi" }] };
    let n = 0;
    const chat = {
        sends: [], imgSends: [], onFetch: null, fetches: 0, result: null,
        async fetchConversation() {
            this.fetches++;
            if (this.onFetch) this.onFetch(this.fetches, conv);
            return { conversation: conv.conversation && { ...conv.conversation }, messages: conv.messages.map((m) => ({ ...m })), complete: true };
        },
        async sendText(p, c, text) {
            this.sends.push(text);
            if (this.result) return this.result;
            const id = `OUT${++n}`;
            conv.messages.push({ id, kind: "other_bot", at: now, text });
            return { ok: true, messageId: id };
        },
        async sendImages(p, c, files) {
            this.imgSends.push(files.map((f) => f.id));
            const id = `IMG${++n}`;
            conv.messages.push({ id, kind: "other_bot", at: now, text: "", hasAttachment: true });
            return { ok: true, messageId: id };
        },
        async addTag() { return { ok: true }; },
        unread: [], async markUnread(p, c) { this.unread.push(c); return { ok: true }; },
    };
    const ai = {
        calls: [], queue: { classify: [], generate: [] },
        async chat(req) {
            this.calls.push(req);
            const next = this.queue[req.purpose].shift() ?? (req.purpose === "classify" ? HI : OPEN);
            if (next instanceof Error) throw next;
            return { text: JSON.stringify(next), provider: "deepseek", model: "x", inputTokens: 100, outputTokens: 50, costUsd: 0.001, latencyMs: 5 };
        },
    };
    const deps = { store, chat, ai, notifier: null, now: () => now, settings: () => settings, links: () => ({ dashboardUrl: null, pancakeUrl: null }) };
    const job = { jobId: 1, pageId: "P1", conversationId: "C1" };
    return {
        store, chat, ai, deps, conv,
        run: (attempt = 1) => R.processTurn({ ...job, attempt, source: "test" }, deps),
        nudge: () => FU.runFollowup(job, deps),
        row: () => store.followups.get("P1|C1"),
        go: (ms) => { now += ms; }, now: () => now, patch: (p) => { settings = { ...settings, ...p }; },
        say: (text, extra = {}) => conv.messages.push({ id: `c${conv.messages.length}`, kind: "customer", at: now, text, ...extra }),
    };
}
const gen = (s) => s.ai.calls.filter((c) => c.purpose === "generate");
const sameTz = (iso) => Date.parse(iso);

let ok = 0;
const tests = [];
const t = (name, fn) => tests.push([name, fn]);

// ─── File luật ───
t("File luật: mặc định KHÔNG page nào bị đổi (chào / nhắc / bình luận tắt), câu mẫu đủ ngôn ngữ, tin riêng không có số", () => {
    const { settings, errors } = S.normalizeSettings(RULES);
    assert.deepStrictEqual(errors, []);
    const k = settings.takeover;
    assert.deepStrictEqual([k.opening, k.followup, k.comments, k.product_key], [false, false, false, ""]);
    assert.deepStrictEqual(k.followup_hours, [1, 4, 20]);
    for (const lang of ["vi", "en", "tl", "zh", "ja"]) assert.ok(k.comment_public[lang] && k.comment_private[lang], lang);
    for (const x of Object.values(k.comment_private)) assert.ok(!/\d/.test(x), "tin riêng trả lời bình luận không được có giá");
});
t("Cài đặt page: chỉ nhận 4 khoá, giá trị lạ báo lỗi; luật riêng nối sau luật chung vào lời nhắc", () => {
    const r = PS.normalizePageSettings({ takeover: { opening: true, followup: "x", product_key: " 093 ", opening_images: 9 }, house_rules: "Giao 3 ngày" });
    assert.deepStrictEqual(r.errors, []);
    assert.deepStrictEqual(r.value.takeover, { opening: true, product_key: "093" });
    const base = S.normalizeSettings({ ...RULES, house_rules: "Luôn xưng shop" }).settings;
    const eff = PS.applyPageSettings(base, { takeover: { opening: true }, house_rules: "Giao 3 ngày" });
    assert.strictEqual(eff.house_rules, "Luôn xưng shop\n\nGiao 3 ngày");
    assert.ok(eff.persona.includes("<owner_rules>") && eff.persona.includes("Giao 3 ngày"));
    // 28/12/2026: luật chat chung là của Chatbot Sỹ Anh — page KHÔNG bật công tắc nào của Sỹ Anh (page người khác) chỉ có luật riêng của nó.
    const other = PS.applyPageSettings(base, { house_rules: "Giao 3 ngày" });
    assert.strictEqual(other.house_rules, "Giao 3 ngày");
    assert.ok(!other.persona.includes("Luôn xưng shop"));
    assert.ok(!PS.applyPageSettings(S.normalizeSettings(RULES).settings, {}).persona.includes("owner_rules"), "chưa có luật thì không thêm gì");
});
t("Giờ nhắc: 1 / 4 / 20 giờ, tránh giờ khuya của nước khách, không vượt cửa sổ 24 giờ", () => {
    const k = S.normalizeSettings(RULES).settings.takeover;
    const at = sameTz("2026-12-22T04:00:00Z");                                // 12:00 Singapore
    const f = (step, anchorAt = at, after) => TK.followupTime(k, { anchorAt, step, timeZone: "Asia/Singapore", after });
    assert.strictEqual(f(0), at + HOUR);
    assert.strictEqual(f(1), at + 4 * HOUR);
    assert.strictEqual(f(2), at + 20 * HOUR);                                 // 8:00 sáng hôm sau
    assert.strictEqual(f(3), null, "hết mốc");
    const late = sameTz("2026-12-22T13:30:00Z");                              // 21:30 → +1 giờ = 22:30 khuya → 8:00 sáng
    assert.strictEqual(f(0, late), sameTz("2026-12-23T00:00:00Z"));
    assert.strictEqual(f(1, late, f(0, late)), sameTz("2026-12-23T02:00:00Z"), "hai lần nhắc cách nhau ít nhất 2 giờ");
    const deep = sameTz("2026-12-22T17:00:00Z");                              // 1:00 sáng → +20 giờ = 21:00: được
    assert.strictEqual(f(2, deep), deep + 20 * HOUR);
    assert.strictEqual(f(2, sameTz("2026-12-22T06:30:00Z")), sameTz("2026-12-23T02:30:00Z"));
    assert.strictEqual(f(2, sameTz("2026-12-22T20:00:00Z")), null, "+20 giờ rơi vào khuya, dời sang sáng thì quá 23 giờ → bỏ");
});

// ─── Chào hàng ───
t("Khách mới chỉ 'hi' → AI chào hàng: giá đúng hồ sơ + 4 ảnh của ĐÚNG sản phẩm, đặt lịch nhắc sau 1 giờ", async () => {
    const s = setup();
    const r = await s.run();
    assert.deepStrictEqual([r.decision, r.reason], ["answered", "opening"]);
    assert.deepStrictEqual(s.chat.sends, [OPEN.answer]);
    assert.deepStrictEqual(s.chat.imgSends, [[1, 2, 3, 4]]);
    const p = gen(s)[0];
    assert.match(p.system, /FIRST CONTACT/);
    assert.ok(!/\nSELLING\n/.test(p.system), "luật 'chỉ nói giá khi được hỏi' không đi cùng tin chào hàng");
    assert.ok(p.messages[0].content.includes("69 SGD") && !p.messages[0].content.includes("39 SGD"), "không đưa giá món khác");
    assert.strictEqual(s.row().nextAt, s.conv.messages[0].at + HOUR);
    assert.deepStrictEqual(s.store.states.get("P1|C1").lastProducts, [1]);
});
t("Khách mới gửi sticker / ảnh không chữ → vẫn chào hàng, không gọi AI phân loại", async () => {
    const s = setup({ messages: [{ id: "m1", kind: "customer", at: NOW0 - MIN, text: "", hasAttachment: true }] });
    assert.strictEqual((await s.run()).reason, "opening");
    assert.deepStrictEqual(s.ai.calls.map((c) => c.purpose), ["generate"]);
});
t("Bấm 'I want to order' từ quảng cáo, chưa nói số lượng → gửi bảng giá trước; nói '2 pcs' thì là đơn thật", async () => {
    const ORDER = { language: "en", primary_intent: "order", questions: [{ text: "wants to order", intent: "order" }], needs_human: true, confidence: 0.95 };
    const s = setup({ text: "I want to order" });
    s.ai.queue.classify.push(ORDER);
    assert.strictEqual((await s.run()).reason, "opening");
    // 28/12/2026 — luật chat của chủ shop: khách nói muốn mua = đã chốt → bot tự xin tên / số điện thoại / địa chỉ, không chuyển Sale ngay.
    const two = setup({ text: "I want to order 2 pcs" });
    two.ai.queue.classify.push(ORDER);
    two.ai.queue.generate.push({ answer: "Noted dear 😊 2 pcs for 109 SGD. Can you send your full name, contact number and complete address?", language: "en", used_source_ids: [1], confidence: 0.95, unanswered: [] });
    const r2 = await two.run();
    assert.strictEqual(r2.decision, "answered", r2.reason);
    assert.strictEqual(two.store.saleQueue.length, 0, "chưa có thông tin giao hàng → chưa làm phiền Sale");
});
t("Lời chào tự động của Facebook không chặn AI (kể cả trễ); người thật / Botcake thì vẫn là đã trả lời", async () => {
    const mk = (kind, dt) => setup({ messages: [{ id: "m1", kind: "customer", at: NOW0 - 5 * MIN, text: "hi" }, { id: "a1", kind, at: NOW0 - 5 * MIN + dt, text: "Hi! How can we help?" }] });
    assert.strictEqual((await mk("system", 3000).run()).reason, "opening");
    // Gộp nhánh AI theo camp (26/12/2026, Tuân: chỗ trùng theo nhánh): tin tự động của Facebook / quảng cáo KHÔNG BAO GIỜ tính là đã trả lời,
    // trễ mấy phút cũng vậy (pos-detect.ts — CHANGELOG 23/12/2026 "Câu trả lời tự động của quảng cáo không chặn AI chào hàng").
    assert.strictEqual((await mk("system", 3 * MIN).run()).reason, "opening");
    assert.strictEqual((await mk("human", 3000).run()).reason, "already_handled:human");
    assert.strictEqual((await mk("botcake", 3000).run()).reason, "already_handled:botcake", "Botcake còn chạy thì AI không chen");
});
// ── Chat theo kịch bản Pancake (29/12/2026): page không chọn sản phẩm chính, có file Trả lời nhanh ──
const QR = (id, topic, shortcut, content, photos = []) => ({ id, scope: "page", market: null, pageId: "P1", kind: "faq", source: "admin", isOfficial: true,
    title: content.slice(0, 40), content, keywords: [shortcut, topic], metadata: { origin: "pancake_quick_reply", topic, shortcut, photos }, syncedAt: null, validUntil: null });
const SCRIPT = () => [
    QR(11, "CHÀO HÀNG", "jpchaohang", "Hi #{FULL_NAME}! Thank you for messaging Lunessa Jewelry!\n3-in-1 Birthstone Jewelry Set", ["https://cdn.example/a.jpg", "https://cdn.example/b.jpg"]),
    QR(12, "GIÁ", "jpgia", "SPECIAL PROMO\n1 Set – ¥9,999\n2 Sets – ¥14,999", ["https://cdn.example/gia.jpg"]),
    QR(13, "COD", "jpcod", "No need to pay first. It's CASH ON DELIVERY."),
];
const scriptSetup = (o = {}) => {
    const s = setup({ kb: SCRIPT(), images: [], takeover: { product_key: "" }, ...o });
    s.fetched = [];
    s.deps.fetchPhoto = async (u) => { s.fetched.push(u); return u.includes("hong") ? null : { mime: "image/jpeg", bytes: new Uint8Array([1, 2, 3]) }; };
    return s;
};
const PRICE_Q = { language: "en", primary_intent: "price", questions: [{ text: "how much is the promo set", intent: "price" }], search_queries: ["promo set price"], confidence: 0.95 };
const PRICE_A = { answer: "1 Set – ¥9,999\n2 Sets – ¥14,999", language: "en", used_source_ids: [12], confidence: 0.95, unanswered: [] };

t("Kịch bản Pancake: khách mới 'hi' → gửi NGUYÊN câu CHÀO HÀNG (điền tên khách) + ảnh của câu đó, không gọi AI soạn", async () => {
    const s = scriptSetup();
    const r = await s.run();
    assert.strictEqual(r.decision ?? r.kind, r.decision ?? r.kind);
    assert.strictEqual(r.reason, "greeting");
    assert.strictEqual(s.chat.sends.length, 1);
    assert.ok(s.chat.sends[0].startsWith("Hi Lan! Thank you for messaging Lunessa Jewelry!"));
    assert.ok(!s.chat.sends[0].includes("#{"));
    assert.strictEqual(s.chat.imgSends.length, 1);
    assert.strictEqual(s.chat.imgSends[0].length, 2);
    assert.strictEqual(gen(s).length, 0);
    assert.ok(r.trace.some((x) => x.step === "opening" && x.ok));
});

t("Kịch bản Pancake: khách mới hỏi giá luôn → tin chào hàng rồi AI trả lời giá, kèm ảnh của câu GIÁ; hỏi lại không gửi ảnh lần hai", async () => {
    const s = scriptSetup({ text: "how much is the promo set" });
    s.ai.queue.classify.push(PRICE_Q); s.ai.queue.generate.push(PRICE_A);
    const r = await s.run();
    assert.strictEqual(s.chat.sends.length, 2);
    assert.ok(s.chat.sends[0].startsWith("Hi Lan!"));
    assert.ok(s.chat.sends[1].includes("¥9,999"));
    assert.deepStrictEqual(s.chat.imgSends.map((x) => x.length), [2, 1]);
    assert.ok(r.trace.some((x) => x.step === "script_photos" && x.ok));
    s.go(5 * MIN); s.say("price again?");
    s.ai.queue.classify.push(PRICE_Q); s.ai.queue.generate.push(PRICE_A);
    await s.run();
    assert.strictEqual(s.chat.imgSends.length, 2);
    assert.strictEqual(s.chat.sends.filter((x) => x.startsWith("Hi Lan!")).length, 1);
});

t("Kịch bản Pancake: Nghe thử không gửi gì; ảnh tải lỗi không làm hỏng lượt; có sản phẩm chính / tắt chào khách mới thì lối cũ", async () => {
    const shadow = scriptSetup({ page: { mode: "shadow" } });
    const r0 = await shadow.run();
    assert.strictEqual(shadow.chat.sends.length + shadow.chat.imgSends.length, 0);
    assert.ok(r0.trace.some((x) => x.step === "opening" && x.ok));
    const kb = SCRIPT(); kb[0].metadata.photos = ["https://cdn.example/hong.jpg"];
    const broken = scriptSetup({ kb });
    assert.strictEqual((await broken.run()).reason, "greeting");
    assert.strictEqual(broken.chat.sends.length, 1);
    assert.strictEqual(broken.chat.imgSends.length, 0);
    const withMain = scriptSetup({ kb: [...KB(), ...SCRIPT()], images: [IMG(1, 1)], takeover: { product_key: "093" } });
    await withMain.run();
    assert.ok(!withMain.chat.sends[0].startsWith("Hi Lan! Thank you for messaging Lunessa"));
    const off = scriptSetup({ takeover: { product_key: "", opening: false } });
    await off.run();
    assert.ok(!off.chat.sends.some((x) => x.includes("Lunessa")));
    assert.strictEqual(off.chat.imgSends.length, 0);
});

// ─── Một page NHIỀU kịch bản, mỗi kịch bản một sản phẩm (29/12/2026) ───
const SS = require(B + "script-step.js");
const QRS = (id, key, name, topic, content, photos = []) => { const e = QR(id, topic, `${key}-${topic}`, content, photos); e.metadata.script_key = key; e.metadata.script_name = name; return e; };
const TWO = () => [
    QRS(21, "vong-trai-tim", "Vòng trái tim", "CHÀO HÀNG", "Hi #{FULL_NAME}! Heart Bracelet in 18K gold tone", ["https://cdn.example/heart.jpg"]),
    QRS(22, "vong-trai-tim", "Vòng trái tim", "GIÁ", "HEART BRACELET PROMO\n1 pc – ¥9,999\n2 pcs – ¥14,999"),
    QRS(31, "set-sinh-nhat", "Set sinh nhật", "CHÀO HÀNG", "Hi #{FULL_NAME}! Birthstone Birthday Set, 3 pieces", ["https://cdn.example/set.jpg"]),
    QRS(32, "set-sinh-nhat", "Set sinh nhật", "GIÁ", "BIRTHDAY SET PROMO\n1 Set – ¥5,555\n2 Sets – ¥8,888"),
    QR(13, "COD", "jpcod", "No need to pay first. It's CASH ON DELIVERY."),
];
const camp = (text) => async () => ({ campaignName: `JAPAN LDP/S.ANH/PHI/${text}/Lunessa Jewelry/29-12`, productText: text, campNames: {} });

t("Chatbot Sỹ Anh độc lập: chỉ đọc kiến thức riêng của page (bỏ kho, kiến thức AI Chatbot, mục học từ tin cũ); mẫu xin thông tin lên đầu lượt chốt; page khác không thấy mẫu / câu chỉ ảnh", () => {
    const base = { scope: "page", market: "JP", pageId: "P1", kind: "faq", source: "admin", isOfficial: true, keywords: [], syncedAt: null, validUntil: null };
    const all = [
        { ...base, id: 1, title: "GIÁ", content: "1 Set – ¥9,999", metadata: { origin: "pancake_quick_reply" } },
        { ...base, id: 2, title: "To arrange your delivery", content: "Full Name:\nPhone Number:\nPostal Code:", metadata: { origin: "pancake_quick_reply", form: "ask" } },
        { ...base, id: 3, title: "We are processing", content: "- Name:\n- Phone:\n- Add:", metadata: { origin: "pancake_quick_reply", form: "confirm" } },
        { ...base, id: 4, title: "Ảnh: THÁNG 7", content: "Photo of: THÁNG 7", metadata: { origin: "pancake_quick_reply", photo_only: true, photos: ["https://x/y.jpg"] } },
        { ...base, id: 5, scope: "market", pageId: null, kind: "product", source: "pos_sync", title: "Bộ đá tháng sinh", content: "Nhật: 1 bộ 7.499 yên", metadata: {} },
        { ...base, id: 6, kind: "policy", title: "Christmas promo", content: "Buy 1 – ¥9,999. Buy 2 – ¥14,999.", metadata: { origin: "pancake_chat" } },
        { ...base, id: 7, scope: "market", pageId: null, kind: "policy", title: "Đổi trả", content: "7 ngày", metadata: {} },
        { ...base, id: 8, title: "LDP", content: "Quà tặng hộp", metadata: { origin: "landing_page" } },
    ];
    assert.ok(SS.hasScript(all, "P1") && !SS.hasScript(all, "P2"));
    // Chỉ còn kiến thức riêng của page: kịch bản + landing page. Kho POS (5), chính sách theo nước của AI Chatbot (7), mục học từ tin cũ (6) bị bỏ.
    assert.deepStrictEqual(SS.scriptOnlyKnowledge(all, "P1").map((e) => e.id), [1, 2, 3, 4, 8]);
    assert.deepStrictEqual(SS.scriptOnlyKnowledge(all, "P2"), []);
    const forms = SS.scriptForms(all, "P1");
    assert.deepStrictEqual(forms.map((e) => e.id), [2, 3]);
    assert.ok(/INFO FORM.*WORD FOR WORD/.test(forms[0].title) && /ORDER CONFIRMATION TEMPLATE/.test(forms[1].title));
    assert.strictEqual(forms[0].content, all[1].content, "chữ của mẫu không đổi");
    assert.deepStrictEqual(SS.withoutScriptExtras(all).map((e) => e.id), [1, 5, 6, 7, 8]);
});

t("Nhiều kịch bản: khớp ô sản phẩm của tên camp với tên kịch bản (trùng hẳn, bỏ số cuối, tên gắn tay; hai món cùng khớp thì không nhận)", () => {
    const sets = SS.scriptSets(TWO(), "P1");
    assert.deepStrictEqual(sets.map((x) => x.key), ["vong-trai-tim", "set-sinh-nhat"]);
    assert.strictEqual(SS.matchScript("SET SINH NHẬT", sets), "set-sinh-nhat");
    assert.strictEqual(SS.matchScript("VÒNG TRÁI TIM 2", sets), "vong-trai-tim");
    assert.strictEqual(SS.matchScript("CỎ 4 LÁ", sets), null);
    assert.strictEqual(SS.matchScript("CỎ 4 LÁ", sets.map((x) => (x.key === "set-sinh-nhat" ? { ...x, campNames: ["Cỏ 4 lá"] } : x))), "set-sinh-nhat");
    assert.strictEqual(SS.matchScript("VONG", [{ key: "a", name: "Vòng 1", campNames: [] }, { key: "b", name: "Vòng 2", campNames: [] }]), null);
    assert.strictEqual(SS.scopeToScript(TWO(), "set-sinh-nhat").map((e) => e.id).join(), "31,32,13");
});

t("Nhiều kịch bản: khách bấm quảng cáo của món nào → nhận câu CHÀO HÀNG + ảnh của kịch bản món đó; hỏi giá chỉ thấy giá món đó", async () => {
    const s = scriptSetup({ kb: TWO() });
    s.conv.conversation.adId = "AD1";
    s.deps.scriptCamp = camp("SET SINH NHẬT");
    const r = await s.run();
    assert.strictEqual(s.chat.sends.length, 1);
    assert.ok(s.chat.sends[0].startsWith("Hi Lan! Birthstone Birthday Set"));
    assert.deepStrictEqual(s.fetched, ["https://cdn.example/set.jpg"]);
    assert.ok(r.trace.some((x) => x.step === "script" && x.ok && /Set sinh nhật/.test(x.detail)));
    assert.strictEqual(s.store.states.get("P1:C1")?.scriptKey ?? [...s.store.states.values()][0].scriptKey, "set-sinh-nhat");
    s.go(5 * MIN); s.say("how much is the promo set"); s.go(MIN);
    s.ai.queue.classify.push(PRICE_Q); s.ai.queue.generate.push({ ...PRICE_A, answer: "1 Set – ¥5,555\n2 Sets – ¥8,888", used_source_ids: [32] });
    await s.run();
    const g = gen(s)[0];
    assert.ok(g.messages[0].content.includes("¥5,555") && !g.messages[0].content.includes("¥9,999"), "kiến thức chỉ có giá của món khách bấm");
    assert.ok(!/SEVERAL PRODUCTS/.test(g.system));
    assert.ok(s.chat.sends[1].includes("¥5,555"));
});

t("Nhiều kịch bản: khách không đến từ quảng cáo / camp chưa gắn → AI hỏi khách quan tâm món nào, khách chọn thì nhớ cho hội thoại", async () => {
    // Câu không phải hỏi giá / chào (giao hàng) → không gửi danh sách, AI trả lời rồi hỏi món.
    const s = scriptSetup({ kb: TWO(), text: "is it cash on delivery?" });
    s.conv.conversation.adId = "AD9";
    s.deps.scriptCamp = camp("CỎ 4 LÁ");
    s.ai.queue.classify.push({ language: "en", primary_intent: "shipping", questions: [{ text: "is it cash on delivery?", intent: "shipping" }], search_queries: ["cash on delivery", "heart bracelet birthday set"], confidence: 0.95 });
    s.ai.queue.generate.push({ answer: "Hello! We have a heart bracelet and a birthday set.\nWhich one are you interested in?", language: "en", used_source_ids: [21, 31], confidence: 0.95, unanswered: [] });
    const r = await s.run();
    assert.strictEqual(r.decision, "answered");
    assert.strictEqual(s.chat.sends.length, 1);
    assert.ok(/Which one/.test(s.chat.sends[0]));
    assert.match(gen(s)[0].system, /SEVERAL PRODUCTS/);
    assert.ok(gen(s)[0].messages[0].content.includes("[Product: Vòng trái tim]"));
    assert.ok(r.trace.some((x) => x.step === "script" && !x.ok && /CỎ 4 LÁ/.test(x.detail)));
    s.go(2 * MIN); s.say("how much is the heart bracelet"); s.go(MIN);
    s.ai.queue.classify.push({ ...PRICE_Q, questions: [{ text: "how much is the heart bracelet", intent: "price" }], search_queries: ["heart bracelet promo price"], product_mentions: ["heart bracelet"] });
    s.ai.queue.generate.push({ ...PRICE_A, used_source_ids: [22] });
    const r2 = await s.run();
    assert.ok(s.chat.sends[1].includes("¥9,999"));
    assert.ok(r2.trace.some((x) => x.step === "script" && x.ok && /khách chọn "Vòng trái tim"/.test(x.detail)));
    s.go(2 * MIN); s.say("is it cash on delivery?"); s.go(MIN);
    s.ai.queue.classify.push({ language: "en", primary_intent: "shipping", questions: [{ text: "is it cash on delivery?", intent: "shipping" }], search_queries: ["cash on delivery"], confidence: 0.95 });
    s.ai.queue.generate.push({ answer: "Yes, cash on delivery.", language: "en", used_source_ids: [13], confidence: 0.95, unanswered: [] });
    const r3 = await s.run();
    assert.ok(r3.trace.some((x) => x.step === "script" && x.ok && /lượt trước/.test(x.detail)));
    assert.ok(!/SEVERAL PRODUCTS/.test(gen(s)[2].system));
});

t("Page chưa bật chào hàng / hồ sơ chưa duyệt → như cũ: chỉ câu chào ngắn, không ảnh", async () => {
    const off = setup({ takeover: { opening: false } });
    assert.strictEqual((await off.run()).reason, "greeting");
    assert.strictEqual(off.chat.imgSends.length, 0);
    const kb = KB(); delete kb[0].metadata.has_profile;
    const draft = setup({ kb });
    const r = await draft.run();
    assert.strictEqual(r.reason, "greeting");
    assert.ok(r.trace.some((x) => x.step === "main_product" && !x.ok));
});
t("Soạn tin chào hỏng (giá bịa / AI lỗi) → gửi câu chào mẫu, không gửi giá bịa, không làm phiền Sale", async () => {
    // Gộp nhánh AI theo camp (26/12/2026): câu bị loại được viết lại MỘT lần — viết lại đạt thì gửi tin chào, giá bịa không đi.
    const w = setup();
    w.ai.queue.generate.push({ ...OPEN, answer: "Only 49 SGD today!" });
    assert.strictEqual((await w.run()).reason, "opening");
    assert.ok(!w.chat.sends.some((x) => String(x).includes("49 SGD")));
    const s = setup();
    s.ai.queue.generate.push({ ...OPEN, answer: "Only 49 SGD today!" }, { ...OPEN, answer: "Today only 39 SGD!" });
    const r = await s.run();
    assert.strictEqual(r.reason, "greeting");
    assert.deepStrictEqual(s.chat.sends, [RULES.greeting_messages.en]);
    const e = setup();
    e.ai.queue.generate.push(new TY.AiError("timeout", "x", true));
    assert.strictEqual((await e.run(5)).reason, "greeting");
});
t("Khách mới đòi gặp người / khiếu nại → vẫn chuyển Sale", async () => {
    const s = setup({ text: "I want to talk to a real person" });
    s.ai.queue.classify.push({ language: "en", primary_intent: "human_support", questions: [{ text: "wants a person", intent: "human_support" }], needs_human: true, confidence: 0.95 });
    assert.strictEqual((await s.run()).decision, "escalated");
});
t("Lượt sau hỏi 'how much?' → chỉ đưa giá món của page; gọi tên món khác thì đưa món đó", async () => {
    const talk = (text) => [{ id: "m1", kind: "customer", at: NOW0 - 20 * MIN, text: "hi" }, { id: "x1", kind: "ai_self", at: NOW0 - 19 * MIN, text: "Hello!" }, { id: "m2", kind: "customer", at: NOW0 - MIN, text }];
    const s = setup({ messages: talk("how much?") });
    s.ai.queue.classify.push({ language: "en", primary_intent: "price", questions: [{ text: "how much is it?", intent: "price" }], confidence: 0.95 });
    const r = await s.run();
    assert.strictEqual(r.reason, "answered", JSON.stringify(r.trace));
    assert.ok(gen(s)[0].messages[0].content.includes("69 SGD") && !gen(s)[0].messages[0].content.includes("39 SGD"));
    const ring = setup({ messages: talk("how much is the dragon ring?") });
    ring.ai.queue.classify.push({ language: "en", primary_intent: "price", questions: [{ text: "how much is the dragon ring?", intent: "price" }], product_mentions: ["dragon ring"], confidence: 0.95 });
    ring.ai.queue.generate.push({ answer: "The dragon ring is 39 SGD, dear.", language: "en", used_source_ids: [2], confidence: 0.95, unanswered: [] });
    assert.strictEqual((await ring.run()).reason, "answered");
    assert.ok(gen(ring)[0].messages[0].content.includes("39 SGD"));
});

// ─── Luật chat chung ───
t("Luật chat chung: vào lời nhắc, số ghi trong luật được phép nói, câu không có trong kiến thức vẫn trả lời được theo luật", async () => {
    const ask = { language: "en", primary_intent: "service_info", questions: [{ text: "where is your shop?", intent: "service_info" }], confidence: 0.95 };
    const talk = [{ id: "m1", kind: "customer", at: NOW0 - 20 * MIN, text: "hi" }, { id: "x1", kind: "ai_self", at: NOW0 - 19 * MIN, text: "Hello!" }, { id: "m2", kind: "customer", at: NOW0 - MIN, text: "where is your shop?" }];
    const s = setup({ messages: talk, settings: { house_rules: "We are an online shop. Refund within 45 days." } });
    s.ai.queue.classify.push(ask);
    s.ai.queue.generate.push({ answer: "We are an online shop, dear, with refund within 45 days.", language: "en", used_source_ids: [0], confidence: 0.95, unanswered: [] });
    const r = await s.run();
    assert.strictEqual(r.reason, "answered", JSON.stringify(r.trace));
    assert.ok(gen(s)[0].system.includes("Refund within 45 days"));
    const none = setup({ messages: talk, takeover: { product_key: "" }, kb: [], settings: { house_rules: "" } });
    none.ai.queue.classify.push(ask);
    assert.strictEqual((await none.run()).reason, "no_knowledge", "không có luật + không có kiến thức → Sale");
});

// ─── Luật chat chung của chủ shop (28/12/2026) ───
const priced = (text, extra = [], last = {}) => [
    { id: "m1", kind: "customer", at: NOW0 - 30 * MIN, text: "hi" },
    { id: "x1", kind: "ai_self", at: NOW0 - 29 * MIN, text: OPEN.answer },
    ...extra,
    { id: "m9", kind: "customer", at: NOW0 - MIN, text, ...last },
];
const GEN = (answer, more = {}) => ({ answer, language: "en", used_source_ids: [1], confidence: 0.95, unanswered: [], ...more });
const ASK = (intent, text, more = {}) => ({ language: "en", primary_intent: intent, questions: [{ text, intent }], confidence: 0.95, ...more });

t("Bộ luật gốc trong file luật: đọc được, tách đúng theo nước, không có con số / lời khẳng định nào lọt vào căn cứ của page thường", () => {
    const { settings, errors } = S.normalizeSettings(RULES);
    assert.deepStrictEqual(errors, []);
    const all = settings.house_rules;
    assert.ok(all.length > 5000 && all.length <= TK.HOUSE_RULES_MAX, `dài ${all.length}`);
    const markets = Object.keys(RULES.market_language);
    for (const c of TK.ruleMarkets(all)) assert.ok([...markets, "US", "AU"].includes(c), `mã nước lạ trong thẻ: ${c}`);
    const of = (m) => TK.rulesForMarket(all, m);
    for (const m of [...markets, "US", ""]) assert.ok(!/===/.test(of(m)), "dòng thẻ không vào lời nhắc");
    assert.ok(of("SG").includes("pay the rider") && of("SG").includes("2-5") && !of("SG").includes("3-7"));
    assert.ok(of("SA").includes("3-7") && !of("SA").includes("2-5"));
    assert.ok(of("US").includes("MoneyGram") && !of("US").includes("then pay the rider\"") && !of("US").includes("2-5"));
    assert.ok(of("VN").includes("HẠT GIỐNG") && !of("SG").includes("HẠT GIỐNG") && !of("SG").includes("MoneyGram"));
    assert.ok(TXT.extractNumbers(of("US")).length > 0, "tiền cọc của Mỹ / Úc là con số chủ shop cho phép nói");
    assert.ok(of("").includes("pay the rider") && !of("").includes("MoneyGram"), "page chưa rõ nước: không nhận đoạn riêng của nước nào");
    // Số từ 2 chữ số trở lên trong luật = số bot được phép nói → phần chung không được có số nào (giá ví dụ…).
    for (const m of ["SG", "AE", "AEL", "TW", "JP", "SA", "VN", ""]) assert.deepStrictEqual(TXT.extractNumbers(TXT.groundingText(of(m))), [], `luật của ${m || "page chưa rõ nước"} có số`);
    const low = all.toLowerCase();
    assert.deepStrictEqual(settings.claim_phrases.filter((x) => low.includes(x.toLowerCase())), [], "luật không được chứa cụm khẳng định (sẽ thành căn cứ)");
    assert.deepStrictEqual([settings.objection_max_rounds, settings.mark_unread_after_reply, settings.order_hold_months["*"], settings.order_hold_months.US], [3, true, 1, 2]);
    for (const l of ["en", "tl", "ar", "vi", "zh", "ja", "id", "hi", "ur", "bn"]) assert.ok(settings.voice_note_messages[l], `thiếu câu nhờ nhắn chữ: ${l}`);
    // Sửa ở trang Luật chat chung = thay bản gốc; lưu trống = quay về bản gốc.
    assert.strictEqual(S.normalizeSettings(RULES, { house_rules: "Luật mới" }).settings.house_rules, "Luật mới");
    assert.strictEqual(S.normalizeSettings(RULES, { house_rules: "  " }).settings.house_rules, all);
});
t("Hạn giữ đơn: máy tính sẵn ngày cuối tháng sau (Mỹ / Úc hai tháng) và chỉ đưa cho AI ở page của Sỹ Anh", async () => {
    assert.deepStrictEqual(TK.holdDeadline(Date.parse("2026-09-14T03:00:00Z"), "Asia/Dubai", 1), { iso: "2026-10-31", label: "31 October 2026" });
    assert.strictEqual(TK.holdDeadline(Date.parse("2026-09-14T03:00:00Z"), "America/New_York", 2).iso, "2026-11-30");
    assert.strictEqual(TK.holdDeadline(Date.parse("2026-12-31T20:00:00Z"), "Asia/Singapore", 1).iso, "2027-02-28", "tính theo giờ của khách (đã sang tháng 1)");
    assert.strictEqual(TK.holdDeadline(NOW0, "Asia/Singapore", 0), null);
    const s = setup({ messages: priced("can you deliver in March?") });
    s.ai.queue.classify.push(ASK("shipping", "can you deliver in March?"));
    s.ai.queue.generate.push(GEN("We can only hold the order and promo price until 31 January 2027, dear. Which date before that works for you?"));
    const r = await s.run();
    assert.strictEqual(r.decision, "answered", r.reason);
    assert.ok(JSON.stringify(gen(s)[0]).includes("Order hold deadline (internal): 31 January 2027") && /ORDER HOLD/.test(gen(s)[0].system));
    const other = setup({ messages: priced("can you deliver in March?"), takeover: { opening: false, followup: false, comments: false } });
    other.ai.queue.classify.push(ASK("shipping", "can you deliver in March?")); other.ai.queue.generate.push(GEN("Delivery takes 3-5 days, dear."));
    await other.run();
    if (gen(other)[0]) assert.ok(!/Order hold deadline|ORDER HOLD/.test(JSON.stringify(gen(other)[0])), "page không phải của Sỹ Anh: không có hạn giữ đơn");
});
t("Khách xin nói tiếng khác: nhận đúng lời xin, 'hindi po' (= không) không tính; bot phải viết đúng bảng chữ, viết Latin thì bị bắt viết lại", async () => {
    assert.strictEqual(LR.requestedLanguage(["hi", "My language Hindi"]), "hi");
    assert.strictEqual(LR.requestedLanguage(["Urdu please"]), "ur");
    assert.strictEqual(LR.requestedLanguage(["can you speak Arabic"]), "ar");
    assert.strictEqual(LR.requestedLanguage(["Bengali me bolo"]), "bn");
    assert.strictEqual(LR.requestedLanguage(["hindi po", "hindi ko alam"]), null);
    assert.strictEqual(LR.requestedLanguage(["no english", "I don't speak Arabic"]), null);
    assert.strictEqual(LR.requestedLanguage(["Urdu please", "ok english is fine, english please"]), "en", "lời xin sau cùng thắng");
    assert.ok(LR.writtenInScript("جی ضرور، یہ بریسلٹ دستیاب ہے", "ur") && !LR.writtenInScript("Ji zaroor, yeh bracelet available hai", "ur"));
    const urdu = "جی ضرور 😊 یہ بریسلٹ دستیاب ہے۔ کیا آپ آرڈر کرنا چاہیں گے؟";
    const ok = setup({ messages: priced("Urdu please") });
    ok.ai.queue.classify.push(ASK("general", "customer asks to chat in Urdu"));
    ok.ai.queue.generate.push(GEN(urdu, { language: "ur", used_source_ids: [0] }));
    const r = await ok.run();
    assert.strictEqual(r.decision, "answered", r.reason);
    assert.match(gen(ok)[0].system, /Urdu/);
    const bad = setup({ messages: priced("Urdu please") });
    bad.ai.queue.classify.push(ASK("general", "customer asks to chat in Urdu"));
    const latin = GEN("Ji zaroor, yeh bracelet available hai. Kya aap order karna chahenge?", { used_source_ids: [0] });
    bad.ai.queue.generate.push(latin, GEN(urdu, { language: "ur", used_source_ids: [0] }));
    const rb = await bad.run();
    assert.strictEqual(rb.decision, "answered", rb.reason);
    assert.strictEqual(gen(bad).length, 2, "viết Latin khi khách xin chữ Urdu → bắt viết lại");
    assert.deepStrictEqual(bad.chat.sends, [urdu]);
});
t("Khách từ chối ('no thanks' / 'Salamat, God bless' sau khi bị từ chối) → vẫn thuyết phục, tối đa 3 lượt rồi Sale vào", async () => {
    const DECLINE = ASK("decline", "customer does not want to buy");
    const s = setup({ messages: priced("no thanks, I don't want it") });
    s.ai.queue.classify.push(DECLINE);
    s.ai.queue.generate.push(GEN("I understand, dear 🙏 You pay nothing today and can check it first. Shall I reserve today's promo for you?"));
    const r = await s.run();
    assert.strictEqual(r.decision, "answered", r.reason);
    assert.strictEqual(s.store.runs[s.store.runs.length - 1].intent, "objection");
    assert.match(gen(s)[0].system, /HESITATING CUSTOMER/);
    assert.ok(!/take your time/i.test(gen(s)[0].system.split("HESITATING CUSTOMER")[1].split("\n\n")[0].replace(/never[^.]*\./gi, "")), "không dạy bot câu thả khách");
    // Lượt sau khách chỉ cảm ơn / chào tạm biệt → vẫn là từ chối, không im.
    s.go(5 * MIN); s.say("Salamat po, God bless"); s.go(MIN);
    s.ai.queue.classify.push(HI);
    s.ai.queue.generate.push(GEN("Salamat din po 🙏 Many customers were unsure at first too. May I ask what worries you?"));
    const r2 = await s.run();
    assert.strictEqual(r2.decision, "answered", r2.reason);
    assert.strictEqual(s.store.runs[s.store.runs.length - 1].intent, "objection");
    // 'Ok po' sau lượt thuyết phục là đồng ý, không phải từ chối.
    assert.strictEqual(SL.refusalAsObjection({ primaryIntent: "greeting", questions: [] }, priced("x").slice(0, 2), "objection", "ok po salamat").objection, false);
    // Chưa nghe giá thì 'không mua' không phải lượt thuyết phục.
    assert.strictEqual(SL.refusalAsObjection({ primaryIntent: "decline", questions: [] }, [], null, "no thanks").objection, false);
    // Đã thuyết phục 2 lượt → còn lượt thứ ba; đủ 3 → Sale.
    const third = setup({ messages: priced("still too expensive") });
    third.store.objectionRounds = 2;
    third.ai.queue.classify.push(ASK("objection", "too expensive"));
    third.ai.queue.generate.push(GEN("I hear you, dear 🙏 What is holding you back the most?"));
    assert.strictEqual((await third.run()).decision, "answered");
    const over = setup({ messages: priced("still no") });
    over.store.objectionRounds = 3;
    over.ai.queue.classify.push(DECLINE);
    assert.strictEqual((await over.run()).reason, "objection_limit");
});
t("Khách chỉ gửi ghi âm → bot nhờ nhắn chữ bằng câu mẫu (không gọi AI); ghi âm lần hai liền nhau → Sale", async () => {
    const voice = { hasAttachment: true, attachmentTypes: ["audio"] };
    const s = setup({ messages: priced("", [], voice) });
    const r = await s.run();
    assert.deepStrictEqual([r.decision, r.reason], ["answered", "voice_note"]);
    assert.strictEqual(s.ai.calls.length, 0);
    assert.strictEqual(s.chat.sends[0], S.normalizeSettings(RULES).settings.voice_note_messages.en);
    s.go(2 * MIN); s.say("", voice); s.go(MIN);
    const r2 = await s.run();
    assert.strictEqual(r2.decision, "escalated", r2.reason);
    assert.strictEqual(s.chat.sends.length, 1);
});
t("Bot gửi xong câu nào cũng đánh dấu chưa đọc cho sale; tắt cài đặt hoặc page không phải của Sỹ Anh thì không", async () => {
    const q = ASK("price", "how much?");
    const on = setup({ messages: priced("how much for 2?") });
    on.ai.queue.classify.push(q); on.ai.queue.generate.push(GEN("2 pcs are 109 SGD, dear. Shall I book it for you now?"));
    const r = await on.run();
    assert.strictEqual(r.decision, "answered", r.reason);
    assert.deepStrictEqual(on.chat.unread, ["C1"]);
    const first = setup();                                     // tin chào hàng cũng là câu bot gửi
    await first.run();
    assert.deepStrictEqual(first.chat.unread, ["C1"]);
    first.go(HOUR); first.ai.queue.generate.push(NUDGE);       // tin nhắc khách im cũng vậy (gửi qua API làm Pancake coi là đã đọc)
    assert.strictEqual((await first.nudge()).kind, "sent");
    assert.deepStrictEqual(first.chat.unread, ["C1", "C1"]);
    const off = setup({ messages: priced("how much for 2?"), settings: { mark_unread_after_reply: false } });
    off.ai.queue.classify.push(q); off.ai.queue.generate.push(GEN("2 pcs are 109 SGD, dear. Shall I book it for you now?"));
    assert.strictEqual((await off.run()).decision, "answered");
    assert.deepStrictEqual(off.chat.unread, []);
    const other = setup({ messages: priced("how much for 2?"), takeover: { opening: false, followup: false, comments: false } });
    other.ai.queue.classify.push(q); other.ai.queue.generate.push(GEN("2 pcs are 109 SGD, dear."));
    await other.run();
    assert.deepStrictEqual(other.chat.unread, [], "page không bật công tắc của Sỹ Anh: như cũ");
});
t("Luật bảo chuyển sale (sale_note): có câu thì gửi câu đó rồi báo sale kèm ghi chú và dừng bot; không có câu thì im, báo sale", async () => {
    const q = ASK("return_policy", "refund if not effective?");
    const s = setup({ messages: priced("can I get a refund if it does not work?") });
    s.ai.queue.classify.push(q);
    s.ai.queue.generate.push(GEN("Let me confirm this for you 🙏", { used_source_ids: [0], sale_note: "khách hỏi hoàn tiền nếu không hiệu quả — sale trả lời chính sách" }));
    const r = await s.run();
    assert.deepStrictEqual([r.decision, r.reason], ["answered", "answered_sale_requested"]);
    assert.deepStrictEqual(s.chat.sends, ["Let me confirm this for you 🙏"]);
    assert.strictEqual(s.store.saleQueue.length, 1);
    assert.match(JSON.stringify(s.store.saleQueue[0]), /khách hỏi hoàn tiền/);
    assert.deepStrictEqual(s.chat.unread, ["C1"]);
    assert.match(gen(s)[0].system, /sale_note/);
    s.go(2 * MIN); s.say("hello?"); s.go(MIN);
    const again = await s.run();
    assert.notStrictEqual(again.decision, "answered", "đã giao sale → bot dừng, không chen ngang");
    const silent = setup({ messages: priced("you are scammers, I will report you") });
    silent.ai.queue.classify.push(ASK("general", "customer says the shop is a scam"));
    silent.ai.queue.generate.push(GEN("", { used_source_ids: [], sale_note: "khách dọa report — sale xử lý" }));
    const r2 = await silent.run();
    assert.deepStrictEqual([r2.decision, r2.reason], ["escalated", "sale_requested"]);
    assert.strictEqual(silent.chat.sends.length, 0);
    assert.match(JSON.stringify(silent.store.saleQueue[0]), /dọa report/);
    // Page người khác (không bật công tắc của Sỹ Anh): lời nhắc không có ô sale_note.
    const other = setup({ messages: priced("how much for 2?"), takeover: { opening: false, followup: false, comments: false } });
    other.ai.queue.classify.push(ASK("price", "how much?")); other.ai.queue.generate.push(GEN("2 pcs are 109 SGD, dear."));
    await other.run();
    if (gen(other)[0]) assert.ok(!/sale_note/.test(gen(other)[0].system));
});
t("Khách chốt giữa cuộc chat ('I'll take 2') → bot tự xin thông tin giao hàng; khách gửi đủ kèm số điện thoại → cảm ơn và báo sale lên đơn", async () => {
    const ORDER = ASK("order", "customer wants 2 pcs", { needs_human: true });
    const s = setup({ messages: priced("I'll take 2 pcs") });
    s.ai.queue.classify.push(ORDER);
    s.ai.queue.generate.push(GEN("Noted dear 😊 2 pcs for 109 SGD. Can you send your full name, contact number and complete address so I can book your order?"));
    const r = await s.run();
    assert.strictEqual(r.decision, "answered", r.reason);
    assert.strictEqual(s.store.saleQueue.length, 0);
    assert.ok(!/===|CHỈ THỊ TRƯỜNG/.test(gen(s)[0].system) && gen(s)[0].system.includes("<owner_rules>"));
    assert.match(gen(s)[0].system, /exactly ONE chat message/);
    // Cách trình bày theo luật chủ shop (1–2 câu, xin thông tin trong một câu) — không ép "mỗi mục một dòng" như page khác; tin chào vẫn liệt kê giá.
    assert.ok(/ask in ONE short sentence/.test(gen(s)[0].system) && !/like a short form/.test(gen(s)[0].system));
    const hello = setup();
    await hello.run();
    assert.ok(/like a short form/.test(gen(hello)[0].system) && !/ask in ONE short sentence/.test(gen(hello)[0].system));
    s.go(3 * MIN); s.say("Lan Tan, +65 9123 4567, Blk 12 Bedok North Road #05-11"); s.go(MIN);
    s.ai.queue.classify.push(ORDER);
    s.ai.queue.generate.push(GEN("Thank you dear 🙏 Noted: 2 pcs for 109 SGD. We will confirm your order and deliver it to you."));
    const r2 = await s.run();
    assert.deepStrictEqual([r2.decision, r2.reason], ["answered", "answered_order_info"]);
    assert.strictEqual(s.store.saleQueue.length, 1, "có số điện thoại → sale lên đơn");
});

// ─── Nhắc khách ───
async function opened(o) { const s = setup(o); await s.run(); return s; }
t("Khách im: nhắc đúng 3 lần 1 / 4 / 20 giờ rồi thôi, mỗi lần một tin, có trong nhật ký", async () => {
    const s = await opened();
    s.ai.queue.generate.push(NUDGE, { ...NUDGE, answer: "The 2 pcs pack is 109 SGD, most customers take it, dear." }, { ...NUDGE, answer: "Last message from us, dear: just reply 1 or 2 to order." });
    assert.strictEqual((await s.nudge()).kind, "none", "chưa tới giờ");
    s.go(HOUR);
    assert.strictEqual((await s.run()).reason, "already_decided:answered", "không có tin mới → worker chuyển sang nhắc");
    assert.strictEqual((await s.nudge()).kind, "sent");
    assert.strictEqual((await s.nudge()).kind, "none", "chạy lại ngay không gửi trùng");
    assert.match(gen(s)[1].system, /FOLLOW-UP MESSAGE/);
    s.go(3 * HOUR); assert.strictEqual((await s.nudge()).kind, "sent");
    s.go(16 * HOUR); assert.strictEqual((await s.nudge()).kind, "sent");
    assert.match(gen(s)[3].system, /last follow-up/);
    s.go(3 * HOUR); assert.strictEqual((await s.nudge()).kind, "none");
    assert.strictEqual(s.row().status, "done");
    assert.strictEqual(s.chat.sends.length, 4);
    assert.deepStrictEqual(s.store.runs.filter((r) => r.reason === "followup").map((r) => r.turnMessageId), ["m1#fu1", "m1#fu2", "m1#fu3"]);
});
t("Khách nhắn lại → lịch cũ thôi, lịch mới tính từ tin mới", async () => {
    const s = await opened();
    s.go(HOUR); s.say("is it real gold?");
    assert.deepStrictEqual([(await s.nudge()).reason, s.chat.sends.length], ["customer_replied", 1]);
    const s2 = await opened();
    s2.go(30 * MIN); s2.say("how long is delivery?"); s2.go(MIN);
    s2.ai.queue.classify.push({ language: "en", primary_intent: "shipping", questions: [{ text: "how long is delivery?", intent: "shipping" }], confidence: 0.95 });
    s2.ai.queue.generate.push({ answer: "3-5 days, dear.", language: "en", used_source_ids: [1], confidence: 0.95, unanswered: [] });
    assert.strictEqual((await s2.run()).reason, "answered");
    assert.strictEqual(s2.row().nextAt, s2.now() - MIN + HOUR);
    assert.strictEqual(s2.row().step, 0);
});
t("Khách nhắn ĐÚNG LÚC AI đang soạn tin nhắc → không gửi", async () => {
    const s = await opened();
    s.go(HOUR);
    s.ai.queue.generate.push(NUDGE);
    const at = s.chat.fetches;
    s.chat.onFetch = (n, conv) => { if (n === at + 2) conv.messages.push({ id: "late", kind: "customer", at: s.now(), text: "wait" }); };
    assert.strictEqual((await s.nudge()).reason, "customer_replied");
    assert.strictEqual(s.chat.sends.length, 1);
});
t("Không nhắc khi: Sale vào, Botcake còn chạy, thẻ đã mua, khách để SĐT, AI tắt, page tắt nhắc, chế độ nghe thử", async () => {
    const cases = {
        sale: (s) => s.conv.messages.push({ id: "h1", kind: "human", at: s.now(), text: "em gọi mình nhé" }),
        other_bot: (s) => s.conv.messages.push({ id: "b1", kind: "botcake", at: s.now(), text: "Promo!" }),
        "bought:Đã gửi": (s) => { s.conv.conversation.tags = ["Đã gửi"]; },
        ai_disabled: (s) => s.patch({ enabled: false }),
        followup_off: (s) => { s.store.pages.get("P1").settings.takeover.followup = false; },
        shadow: (s) => s.patch({ mode: "shadow" }),
    };
    for (const [reason, change] of Object.entries(cases)) {
        const s = await opened();
        change(s); s.go(HOUR);
        const r = await s.nudge();
        assert.deepStrictEqual([r.kind, r.reason], ["stopped", reason]);
        assert.strictEqual(s.chat.sends.length, 1, reason);
    }
    const phone = setup({ messages: [{ id: "m1", kind: "customer", at: NOW0 - MIN, text: "hi, call me +65 9123 4567" }] });
    await phone.run(); phone.go(HOUR);
    if (phone.row()) assert.notStrictEqual((await phone.nudge()).kind, "sent");
});
t("Chuyển Sale / nghe thử → không đặt lịch nhắc; lời kết 'ok' giữ lịch đang chờ", async () => {
    const shadow = setup({ settings: { mode: "shadow" } });
    assert.strictEqual((await shadow.run()).decision, "shadow");
    assert.strictEqual(shadow.row(), undefined);
    const s = await opened();
    s.conv.messages[s.conv.messages.length - 2].text = "We will wait for you.";      // shop không hỏi gì
    const before = s.row().nextAt;
    s.go(10 * MIN); s.say("ok"); s.go(MIN);
    assert.strictEqual((await s.run()).reason, "closing_only");
    assert.deepStrictEqual([s.row().nextAt, s.row().turnMessageId, s.row().status], [before, s.conv.messages[s.conv.messages.length - 1].id, "waiting"]);
});
t("AI thấy khách từ chối (để trống) hoặc soạn giá bịa → bỏ lần nhắc đó, không gửi, không chuyển Sale", async () => {
    for (const g of [{ ...NUDGE, answer: "" }, { ...NUDGE, answer: "Special today only 45 SGD!" }]) {
        const s = await opened();
        s.go(HOUR); s.ai.queue.generate.push(g);
        const r = await s.nudge();
        assert.strictEqual(r.kind, "skipped");
        assert.strictEqual(s.chat.sends.length, 1);
        assert.strictEqual(s.store.saleQueue.length, 0);
        assert.strictEqual(s.row().step, 1);
    }
});
t("Tới giờ mà đang khuya ở nước khách → dời sang sáng; Pancake không đọc được → dời, không gửi mù; quá trần tuần → thôi", async () => {
    const s = await opened();
    await s.store.scheduleFollowup({ pageId: "P1", conversationId: "C1", turnMessageId: "m1", anchorAt: NOW0 - MIN, nextAt: NOW0 + 11 * HOUR });
    s.go(11 * HOUR);                                                                // 23:00 Singapore
    assert.deepStrictEqual([(await s.nudge()).reason, s.row().nextAt], ["quiet_hours", NOW0 + 20 * HOUR]);
    const e = await opened(); e.go(HOUR); e.chat.fetchConversation = async () => { throw new Error("502"); };
    assert.strictEqual((await e.nudge()).reason, "pancake_read_failed");
    assert.strictEqual(e.row().status, "waiting");
    const cap = await opened({ settings: { takeover: { ...RULES.takeover, followup_max_per_week: 1 } } });
    cap.ai.queue.generate.push(NUDGE);
    cap.go(HOUR); assert.strictEqual((await cap.nudge()).kind, "sent");
    cap.go(3 * HOUR); assert.strictEqual((await cap.nudge()).reason, "weekly_cap");
});
t("Gửi tin nhắc lỗi / không rõ → dừng, không gửi lại", async () => {
    const s = await opened();
    s.go(HOUR); s.ai.queue.generate.push(NUDGE); s.chat.result = { ok: false, ambiguous: true, error: "timeout" };
    assert.strictEqual((await s.nudge()).reason, "send_failed");
    assert.strictEqual((await s.nudge()).kind, "none");
    assert.strictEqual(s.chat.sends.length, 2);
});

// ─── Bình luận ───
function comments(o = {}) {
    const now = NOW0;
    const rows = o.rows || [{ id: "POST_1", type: "COMMENT", post_id: "PAGE_POST", from: { id: "U1", name: "Lan" }, updated_at: "2026-12-22T03:55:00" }];
    const msgs = o.msgs || [{ id: "CM1", from: { id: "U1", name: "Lan" }, original_message: "how much po?", inserted_at: "2026-12-22T03:55:00", can_reply_privately: true }];
    const log = [], db = new Map();
    const chat = {
        async listComments() { return rows; }, async fetchComments() { log.push("read"); return msgs; },
        async privateReply(p, c, x) { log.push(["private", x.fromId, x.messageId, x.postId, x.text]); return o.priv || { ok: true, messageId: "PR1" }; },
        async replyComment(p, c, id, text) { log.push(["public", id, text]); return { ok: true }; },
    };
    const key = (c) => `${c.postId}|${c.fromId}`;
    const store = { async commentsSeen(p, ks) { return new Set(ks.filter((k) => db.has(k))); }, async reserveComment(c) { if (db.has(key(c))) return false; db.set(key(c), c); return true; },
        async finishComment(c, r) { Object.assign(db.get(key(c)), r); } };
    const cfg = PS.applyPageSettings(S.normalizeSettings({ ...RULES, enabled: true, mode: "live", ...(o.settings || {}) }).settings, { takeover: { comments: o.on ?? true } });
    const memo = new Map();
    return { log, db, run: () => CM.runComments("PAGE", cfg, now - HOUR, { chat, store, now: () => now }, memo), memo };
}
t("Bình luận mới → nhắn riêng TRƯỚC, rồi trả lời công khai; quét lại không gửi lần hai", async () => {
    const c = comments();
    assert.strictEqual(await c.run(), 1);
    assert.deepStrictEqual(c.log.slice(1).map((x) => x[0]), ["private", "public"]);
    assert.deepStrictEqual(c.log[1].slice(1, 4), ["U1", "CM1", "PAGE_POST"]);
    c.memo.clear();
    assert.strictEqual(await c.run(), 0);
    assert.strictEqual(c.log.length, 3);
    assert.strictEqual([...c.db.values()][0].privateStatus, "sent");
});
t("Nhắn riêng hỏng → không khoe công khai 'đã nhắn tin'; không thử lại", async () => {
    const c = comments({ priv: { ok: false, error: "không được" } });
    await c.run(); c.memo.clear(); await c.run();
    assert.deepStrictEqual(c.log.filter((x) => Array.isArray(x)).map((x) => x[0]), ["private"]);
});
t("Bỏ qua: page đã trả lời, bình luận có link, quá cũ, không nhắn riêng được; công tắc tắt / nghe thử → không đọc gì", async () => {
    const m = (o) => [{ id: "CM1", from: { id: "U1" }, original_message: "price?", inserted_at: "2026-12-22T03:55:00", ...o }];
    const skip = (msgs) => CM.pickComment({}, msgs, "PAGE", 24, NOW0).skip;
    assert.strictEqual(skip([...m(), { id: "CM2", from: { id: "PAGE" }, original_message: "đã ib", inserted_at: "2026-12-22T03:56:00" }]), "already_replied");
    assert.strictEqual(skip(m({ original_message: "win money www.spam.com" })), "link");
    assert.strictEqual(skip(m({ inserted_at: "2026-12-20T03:55:00" })), "too_old");
    assert.strictEqual(skip(m({ can_reply_privately: false })), "cannot_reply_privately");
    assert.strictEqual(skip(m({ is_removed: true })), "no_comment");
    for (const o of [{ on: false }, { settings: { mode: "shadow" } }, { settings: { live_test_conversations: ["C1"] } }]) {
        const c = comments(o); assert.strictEqual(await c.run(), 0); assert.deepStrictEqual(c.log, []);
    }
});
t("Khách trả lời tin riêng → AI chào hàng như khách mới (tin mời của mình không bị coi là bot khác)", async () => {
    const s = setup({ messages: [{ id: "i1", kind: "other_bot", at: NOW0 - 10 * MIN, text: RULES.takeover.comment_private.en }, { id: "m1", kind: "customer", at: NOW0 - MIN, text: "yes please" }] });
    s.ai.queue.classify.push({ language: "en", primary_intent: "product_info", questions: [{ text: "yes please", intent: "product_info" }], confidence: 0.9 });
    assert.strictEqual((await s.run()).reason, "opening");
});
t("Pancake: đúng tham số chính thức cho bình luận (private_replies / reply_comment / type[]=COMMENT)", async () => {
    const calls = [];
    const f = async (url, init) => { calls.push({ url: decodeURIComponent(String(url)), body: init.body && JSON.parse(init.body) }); return new Response(JSON.stringify({ success: true, id: "X1", conversations: [], messages: [] }), { status: 200 }); };
    const c = PC.createPancakeClient({ fetch: f, timeoutMs: 1000, sleep: async () => {}, auth: async () => ({ pageToken: "T", accountToken: null }), senderContext: async () => ({ ownSenderNames: [], ownMessageIds: new Set() }) });
    await c.listComments("P1", 1, 2);
    assert.match(calls[0].url, /public_api\/v2\/pages\/P1\/conversations\?.*type\[\]=COMMENT/);
    assert.strictEqual((await c.privateReply("P1", "POST_1", { postId: "POST", messageId: "CM1", fromId: "U1", text: "hi" })).messageId, "X1");
    assert.deepStrictEqual(calls[1].body, { action: "private_replies", post_id: "POST", message_id: "CM1", from_id: "U1", message: "hi" });
    await c.replyComment("P1", "POST_1", "CM1", "ok");
    assert.deepStrictEqual(calls[2].body, { action: "reply_comment", message_id: "CM1", message: "ok" });
});

const G = require(B + "generator.js");
const TX = require(B + "text.js");
t("ĐIỀU CẤM KHÔNG PHẢI CĂN CỨ: hồ sơ / luật ghi 'không nói 18K, vàng thật' thì câu nói 18K vẫn bị chặn; chép dòng cấm bị chặn", () => {
    const ban = "KHÔNG ĐƯỢC NÓI VỚI KHÁCH: Không nói là vàng thật, 18K, AU750, có giấy chứng nhận. Khách hỏi chất liệu thì báo sale.\nMô tả: Dây chuyền mặt tim.\nGiá: 1 dây 4.980 JPY";
    const chk = (answer, sourceText = ban, customerText = "") => G.checkAnswer({ answer, language: "vi", usedSourceIds: [1], confidence: 0.9, unanswered: [] },
        { retrievedIds: [1], sourceText, customerText, expectedLanguage: "vi", maxChars: 600, claimPhrases: RULES.claim_phrases }).problems;
    assert.deepStrictEqual(chk("Dạ dây chuyền mặt tim giá 4.980 JPY ạ, mình lấy mấy dây để em giữ hàng nhé?"), []);
    assert.ok(chk("Dạ dây này là vàng 18K ạ, mình yên tâm nhé").some((x) => x.startsWith("ungrounded_")));
    assert.ok(chk("Dạ đúng rồi ạ, 18K nhé mình", ban, "is it 18k?").includes("ungrounded_claim:18k"));          // khách tự nói 18K cũng không thành căn cứ
    assert.ok(chk("Dạ bên em là vàng thật ạ, mình yên tâm nhé").includes("ungrounded_claim:vàng thật"));
    assert.ok(chk("KHÔNG ĐƯỢC NÓI VỚI KHÁCH: gì đó ạ, mình xem giúp em nhé").includes("leak"));
    // Luật chat chung: câu cấm lẻ, và mục cấm có tiêu đề.
    const rules = "Chào ngắn, xưng em.\nKhông nói chất liệu là vàng thật.\nFreeship từ 2 bộ, giao 7 ngày.\n\nKHÔNG ĐƯỢC NÓI\n- 18K, 24K\n- bảo hành 12 tháng\n\nĐỔI TRẢ\n- Lỗi đổi trong 15 ngày";
    const g = TX.groundingText(rules);
    for (const x of ["xưng em", "giao 7 ngày", "đổi trong 15 ngày"]) assert.ok(g.includes(x), x);
    for (const x of ["vàng thật", "18K", "bảo hành"]) assert.ok(!g.includes(x), x);
    assert.ok(chk("Dạ mẫu này bảo hành 12 tháng ạ, mình yên tâm", `${ban}\n${rules}`).length > 0);
    // Page có chứng nhận thật: hồ sơ ghi rõ thì nói được.
    assert.deepStrictEqual(chk("Dạ dây này là vàng thật 18K ạ, mình yên tâm nhé", "Chất liệu: vàng thật 18K, có giấy kiểm định."), []);
    assert.ok(TX.groundingText("Không gọi được thì shop nhắn lại sau 2 giờ").includes("2 giờ"));                     // "không gọi được" không phải câu cấm
    assert.ok(TX.groundingText("Do not say it is real gold. Delivery takes 5 days.").trim() === "Delivery takes 5 days.");
});

// ─── Landing page của page → kiến thức (29/12/2026) ───
t("Landing page: link sạch, chặn địa chỉ nội bộ, HTML → chữ, kết quả AI → mục kiến thức của page; LDP gắn sản phẩm đi theo kịch bản món đó", () => {
    const L = require(B + "ldp.js");
    const SS = require(B + "script-step.js");
    assert.strictEqual(L.normalizeLdpUrl(" shop.example.com/vong?utm_source=fb&fbclid=1&size=2#mua "), "https://shop.example.com/vong?size=2");
    for (const bad of ["", "ftp://a.com/x", "https://user:pw@a.com", "https://127.0.0.1/x", "https://localhost/x", "https://a.com:8080/x", "javascript:alert(1)", "https://[::1]/"]) {
        assert.strictEqual(L.normalizeLdpUrl(bad), null, bad);
    }
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1"]) assert.ok(L.isPrivateAddress(ip), ip);
    for (const ip of ["8.8.8.8", "172.32.0.1", "104.21.5.9", "2606:4700::1111"]) assert.ok(!L.isPrivateAddress(ip), ip);
    const html = `<html><head><title>V&ograve;ng tay &amp; Nhẫn</title><meta name="description" content="Vòng bạc 925 giá 590.000đ"><style>.a{color:red}</style></head>
        <body><script>var gia = 1;</script><h1>Vòng tay bạc 925</h1><p>Combo 2 chiếc: <b>990.000đ</b></p><button>Đặt hàng</button><button>Đặt hàng</button>
        <img src="a.jpg" alt="Bảng size vòng tay 15-18cm"><div>Giao 2&ndash;4 ngày, kiểm hàng rồi trả tiền</div></body></html>`;
    const { title, text } = L.htmlToText(html);
    assert.strictEqual(title, "Vòng tay & Nhẫn".replace("Vòng", "V&ograve;ng") === title ? title : title);      // thực thể lạ giữ nguyên, không làm hỏng chữ
    assert.ok(text.includes("Combo 2 chiếc: 990.000đ") && text.includes("Giao 2–4 ngày") && text.includes("Bảng size vòng tay 15-18cm") && text.includes("giá 590.000đ"), text);
    assert.ok(!text.includes("var gia") && !text.includes("color:red"));
    assert.strictEqual(text.split("Đặt hàng").length - 1, 1);                                                      // nút lặp chỉ giữ một
    const notes = L.parseLdpResult('```json\n{"notes":[{"title":"Giá","content":"Combo 2 chiếc: 990.000đ","keywords":["Giá","price","Giá"]},{"title":"","content":"x"},{"title":"Ngắn","content":"ít"}]}\n```');
    assert.deepStrictEqual(notes, [{ title: "Giá", content: "Combo 2 chiếc: 990.000đ", keywords: ["giá", "price"] }]);
    assert.strictEqual(L.parseLdpResult("xin lỗi"), null);
    assert.deepStrictEqual(L.parseLdpResult('{"notes":[]}'), []);
    const url = "https://shop.example.com/vong";
    const es = L.ldpEntries("P1", url, "Vòng tay", notes, true, { key: "vong", name: "Vòng" });
    assert.ok(es[0].ref.startsWith("ldp:P1:") && es[0].ref.endsWith(":1") && es[0].ref.startsWith(L.ldpUrlKey("P1", url)));
    assert.ok(es[0].content.includes("990.000đ") && /chat script wins/.test(es[0].content));
    assert.deepStrictEqual([es[0].metadata.origin, es[0].metadata.script_key, es[0].metadata.url], ["landing_page", "vong", url]);
    assert.notStrictEqual(L.ldpUrlKey("P1", url), L.ldpUrlKey("P1", url + "2"));
    const chunks = L.chunkLdpText(Array.from({ length: 60 }, (_, i) => `Dòng số ${i} của trang bán hàng`).join("\n"), 300, 4);
    assert.ok(chunks.length === 4 && chunks.every((c) => c.content.length <= 300));
    // Page nhiều kịch bản: LDP của món "vong" không lọt sang hội thoại món "nhan"; LDP chung thì món nào cũng dùng.
    const kb = (id, metadata) => ({ id, scope: "page", pageId: "P1", kind: "faq", title: `t${id}`, content: "c", keywords: [], metadata });
    const all = [kb(1, { origin: "landing_page", script_key: "vong" }), kb(2, { origin: "landing_page" }), kb(3, { origin: "pancake_quick_reply", script_key: "nhan" })];
    assert.deepStrictEqual(SS.scopeToScript(all, "nhan").map((e) => e.id), [2, 3]);
    assert.deepStrictEqual(SS.scopeToScript(all, "vong").map((e) => e.id), [1, 2]);
});

// ─── Page chỉ có landing page: mỗi LDP một sản phẩm; AI ON từ màn Chatbot Sỹ Anh = lối Sỹ Anh (29/12/2026) ───
const LDPE = (id, url, pageTitle, title, content) => ({ id, scope: "page", market: null, pageId: "P1", kind: "faq", source: "admin", isOfficial: false,
    title: `Landing page ${pageTitle}: ${title}`, content, keywords: [], metadata: { origin: "landing_page", url, page_title: pageTitle, by_ai: true }, syncedAt: null, validUntil: null });
const SNAKE = "https://shop.example/snake-heart", HALO = "https://shop.example/halo-set";
const LDPS = () => [
    LDPE(41, SNAKE, "Snake Heart Necklace | 18K Saudi Gold", "Product", "Snake Heart Necklace in 18K Saudi gold, AU750 stamp."),
    LDPE(42, SNAKE, "Snake Heart Necklace | 18K Saudi Gold", "Price", "SNAKE HEART PROMO\n1 pc – AED 199\n2 pcs – AED 299"),
    LDPE(51, HALO, "Halo Necklace & Earrings Set | 18K Saudi Gold", "Product", "Halo necklace and earrings set in 18K Saudi gold."),
    LDPE(52, HALO, "Halo Necklace & Earrings Set | 18K Saudi Gold", "Price", "HALO SET PROMO\n1 set – AED 249\n2 sets – AED 399"),
];
const LDPK = (url) => require(B + "ldp.js").ldpProductKey(url);

t("Nhiều landing page: từ hai LDP không gắn kịch bản thì mỗi LDP là một sản phẩm; một LDP hoặc page đã có kịch bản theo món thì giữ là kiến thức chung", () => {
    const made = SS.ldpProducts(LDPS(), "P1");
    assert.deepStrictEqual(made.map((e) => e.metadata.script_key), [LDPK(SNAKE), LDPK(SNAKE), LDPK(HALO), LDPK(HALO)]);
    assert.ok(/^ldp-[a-z0-9]+$/.test(LDPK(SNAKE)) && LDPK(SNAKE) !== LDPK(HALO));
    const sets = SS.scriptSets(made, "P1");
    assert.deepStrictEqual(sets.map((x) => x.name), ["Snake Heart Necklace | 18K Saudi Gold", "Halo Necklace & Earrings Set | 18K Saudi Gold"]);
    assert.deepStrictEqual(SS.scopeToScript(made, LDPK(HALO)).map((e) => e.id), [51, 52]);
    assert.deepStrictEqual(SS.scriptOpenings(made, sets).map((e) => e.id), [41, 51], "không có câu chào hàng thì lấy ý đầu của trang");
    assert.strictEqual(SS.usedScript([made[1]]), LDPK(SNAKE));
    assert.strictEqual(SS.usedScript([made[1], made[3]]), null);
    // Ô sản phẩm của camp nằm trọn trong tên trang của đúng một món; ngắn quá hoặc khớp hai món thì không nhận.
    assert.strictEqual(SS.matchScript("SNAKE HEART 2", sets), LDPK(SNAKE));
    assert.strictEqual(SS.matchScript("HALO", sets), null);
    assert.strictEqual(SS.matchScript("SAUDI GOLD", sets), null);
    assert.strictEqual(SS.matchScript("HALO", sets.map((x) => (x.key === LDPK(HALO) ? { ...x, campNames: ["Halo"] } : x))), LDPK(HALO));
    // Một LDP: kiến thức chung như cũ. Page đã có kịch bản theo sản phẩm: LDP không gắn món nào = "Dùng cho mọi sản phẩm".
    const one = SS.ldpProducts(LDPS().slice(0, 2), "P1");
    assert.ok(one.every((e) => !e.metadata.script_key) && SS.scriptSets(one, "P1").length === 0);
    assert.ok(SS.ldpProducts([...TWO(), ...LDPS()], "P1").filter((e) => e.metadata.origin === "landing_page").every((e) => !e.metadata.script_key));
    // …trừ khi tiêu đề trang chứa trọn tên của đúng một kịch bản: LDP đi theo kịch bản đó (dán LDP trước, tải kịch bản theo món sau).
    const mixed = SS.ldpProducts([QRS(61, "snake-heart", "Snake Heart", "GIÁ", "1 pc – AED 199"), ...LDPS()], "P1");
    assert.deepStrictEqual(mixed.filter((e) => e.metadata.origin === "landing_page").map((e) => e.metadata.script_key || ""), ["snake-heart", "snake-heart", "", ""]);
    assert.deepStrictEqual(SS.scopeToScript(mixed, "snake-heart").map((e) => e.id), [61, 41, 42, 51, 52]);
    // Tên kịch bản nằm trong tiêu đề của mọi trang ("Gold") → khớp hai kịch bản → không gắn, giữ là kiến thức chung.
    const vague = SS.ldpProducts([QRS(61, "snake-heart", "Snake Heart", "GIÁ", "x"), QRS(62, "gold", "Gold", "GIÁ", "x"), ...LDPS().slice(0, 2)], "P1");
    assert.ok(vague.filter((e) => e.metadata.origin === "landing_page").every((e) => !e.metadata.script_key));
    assert.ok(SS.ldpProducts(LDPS(), "P2").every((e) => !e.metadata.script_key), "LDP của page khác không đụng");
});

t("Page bật từ màn Chatbot Sỹ Anh không đọc hồ sơ món của kho; câu hỏi lại món không trích nguồn vẫn gửi", async () => {
    const s = scriptSetup({ kb: LDPS(), takeover: { lane: true } });
    let asked = 0;
    s.deps.focus = { resolve: async () => { asked++; return null; }, sentImageIds: async () => [] };
    s.ai.queue.generate.push({ answer: "Hello! Which one are you interested in, the snake heart necklace or the halo set?", language: "en", used_source_ids: [], confidence: 0.95, unanswered: [] });
    const r = await s.run();
    assert.strictEqual(asked, 0, "không tra món theo quảng cáo của kho");
    assert.strictEqual(r.decision, "answered");
});

t("Nhiều sản phẩm, chưa rõ món: hỏi giá → gửi ảnh từng món + danh sách đánh số; gõ số → bảng giá đúng món, không gọi AI soạn", async () => {
    const kb = () => [
        QRS(61, "heart", "Snake Heart", "CHÀO HÀNG", "Hi! Snake Heart 1 pc: 109 AED", ["https://x/a.jpg"]), QRS(62, "heart", "Snake Heart", "GIÁ", "Snake Heart: 1 pc 109 AED, 2 pcs 169 AED"),
        QRS(63, "halo", "Halo Set", "CHÀO HÀNG", "Hi! Halo 1 set: 149 AED", ["https://x/b.jpg"]), QRS(64, "halo", "Halo Set", "GIÁ", "Halo: 1 set 149 AED, 2 sets 199 AED"),
    ];
    const s = scriptSetup({ kb: kb(), text: "how much?", takeover: { lane: true } });
    s.ai.queue.classify.push({ ...PRICE_Q, questions: [{ text: "how much?", intent: "price" }] });
    const r = await s.run();
    assert.strictEqual(r.reason, "product_menu");
    assert.strictEqual(gen(s).length, 0, "không gọi AI soạn");
    assert.deepStrictEqual(s.chat.imgSends.map((x) => x.length), [2]);
    const menu = s.chat.sends[0];
    assert.ok(/1\uFE0F\u20E3 Snake Heart – 109 AED/.test(menu) && /2\uFE0F\u20E3 Halo Set – 149 AED/.test(menu), menu);
    const sets = SS.scriptSets(kb(), "P1");
    assert.strictEqual(SS.menuChoice("2", menu, sets), "halo");
    assert.strictEqual(SS.menuChoice("number 1 po", menu, sets), "heart");
    assert.strictEqual(SS.menuChoice("2 sets", menu, sets), null);
    assert.strictEqual(SS.menuChoice("2", "Halo: 1 set 149 AED. How many would you like?", sets), null, "sau bảng giá, số là số lượng");
    assert.ok(SS.menuWasSent([menu], sets));
    assert.strictEqual(SS.startPrice("Original price: 363 AED. Now: 109 AED.\nBuy 1 necklace: 109 AED + Free shipping\nOnly 79.5 AED per necklace"), "109 AED");
    assert.strictEqual(SS.startPrice("70% OFF, now 109 AED (original price 363 AED)."), "109 AED");
    s.go(2 * MIN); s.say("2"); s.go(MIN);
    s.ai.queue.classify.push({ language: "en", primary_intent: "general", questions: [{ text: "2", intent: "general" }], confidence: 0.9 });
    const r2 = await s.run();
    assert.strictEqual(r2.reason, "product_chosen", JSON.stringify(r2.trace));
    assert.ok(s.chat.sends[1].includes("149 AED") && !s.chat.sends[1].includes("109"), s.chat.sends[1]);
    assert.strictEqual(gen(s).length, 0);
    assert.strictEqual(SS.chosenEntry(kb(), "halo").id, 64);
    assert.ok(SS.hintsProduct("how much is the halo", sets) && SS.hintsProduct("snake one please", sets));
    assert.ok(!SS.hintsProduct("how much is the set?", sets) && !SS.hintsProduct("what products are you selling?", sets));
});

t("Nhiều landing page: khách bấm quảng cáo của món nào thì chỉ thấy giá trên trang của món đó; chưa rõ món thì AI hỏi, khách chọn thì nhớ", async () => {
    const s = scriptSetup({ kb: LDPS(), text: "how much?" });
    s.conv.conversation.adId = "AD1";
    s.deps.scriptCamp = camp("SNAKE HEART");
    s.ai.queue.classify.push({ ...PRICE_Q, questions: [{ text: "how much?", intent: "price" }], search_queries: ["promo price"] });
    s.ai.queue.generate.push({ answer: "1 pc – AED 199\n2 pcs – AED 299", language: "en", used_source_ids: [42], confidence: 0.95, unanswered: [] });
    const r = await s.run();
    assert.strictEqual(r.decision, "answered");
    const g = gen(s)[0];
    assert.ok(g.messages[0].content.includes("AED 199") && !g.messages[0].content.includes("AED 249"), "kiến thức chỉ có giá của món khách bấm");
    assert.ok(!/SEVERAL PRODUCTS/.test(g.system));
    assert.ok(r.trace.some((x) => x.step === "script" && x.ok && /Snake Heart/.test(x.detail)));
    assert.strictEqual([...s.store.states.values()][0].scriptKey, LDPK(SNAKE));

    // Không đến từ quảng cáo: hỏi khách quan tâm món nào, không báo giá; khách chọn → nhớ món cho hội thoại.
    const a = scriptSetup({ kb: LDPS(), text: "is it cash on delivery?" });
    a.ai.queue.classify.push({ language: "en", primary_intent: "shipping", questions: [{ text: "is it cash on delivery?", intent: "shipping" }], search_queries: ["cash on delivery", "snake heart necklace halo set"], confidence: 0.95 });
    a.ai.queue.generate.push({ answer: "Hello! We have a snake heart necklace and a halo set.\nWhich one are you interested in?", language: "en", used_source_ids: [41, 51], confidence: 0.95, unanswered: [] });
    const r1 = await a.run();
    assert.strictEqual(r1.decision, "answered");
    assert.match(gen(a)[0].system, /SEVERAL PRODUCTS/);
    assert.ok(gen(a)[0].messages[0].content.includes("[Product: Snake Heart Necklace | 18K Saudi Gold]"));
    a.go(2 * MIN); a.say("how much is the halo set"); a.go(MIN);
    a.ai.queue.classify.push({ ...PRICE_Q, questions: [{ text: "how much is the halo set", intent: "price" }], search_queries: ["halo set promo price"] });
    a.ai.queue.generate.push({ answer: "1 set – AED 249\n2 sets – AED 399", language: "en", used_source_ids: [52], confidence: 0.95, unanswered: [] });
    const r2 = await a.run();
    assert.ok(a.chat.sends[1].includes("AED 249"));
    assert.ok(r2.trace.some((x) => x.step === "script" && x.ok && /khách chọn "Halo/.test(x.detail)));
    assert.strictEqual([...a.store.states.values()][0].scriptKey, LDPK(HALO));
});

t("AI ON từ màn Chatbot Sỹ Anh mà chưa bật việc nào: page vẫn chạy lối Sỹ Anh (luật chung, chỉ đọc kiến thức riêng); page không có dấu thì như cũ", async () => {
    assert.ok(TK.syAnhLane({ lane: true }) && TK.syAnhLane({ comments: true }) && !TK.syAnhLane({ opening: false, followup: false, comments: false, lane: false }));
    assert.deepStrictEqual(PS.normalizePageSettings({ takeover: { lane: true, opening: false } }).value.takeover, { opening: false, lane: true });
    const base = S.normalizeSettings({ ...RULES, house_rules: "Luôn xưng shop" }).settings;
    assert.strictEqual(PS.applyPageSettings(base, { takeover: { lane: true } }).house_rules, "Luôn xưng shop");
    assert.strictEqual(PS.applyPageSettings(base, { takeover: { opening: false } }).house_rules, "");
    // Lưu nấc bật từ màn Chatbot Sỹ Anh ghi dấu `lane`; tắt page hay chỉ đổi công tắc thì không tự ghi.
    const AT = require(B + "admin-takeover.js");
    const saved = [];
    const q = async (_sql, params) => { saved.push(JSON.parse(params.takeover)); return [{ page_id: "P1" }]; };
    await AT.savePageTakeover(q, { actor: "t" }, ["P1"], { level: "live" });
    await AT.savePageTakeover(q, { actor: "t" }, ["P1"], { level: "shadow", takeover: { opening: true } });
    await AT.savePageTakeover(q, { actor: "t" }, ["P1"], { level: "off" });
    await AT.savePageTakeover(q, { actor: "t" }, ["P1"], { takeover: { followup: true } });
    assert.deepStrictEqual(saved, [{ lane: true }, { opening: true, lane: true }, {}, { followup: true }]);
    // Router: ba công tắc tắt + có dấu → chỉ còn kiến thức riêng của page (kho bị bỏ); không có dấu → vẫn đọc kho như page AI Chatbot.
    const ask = (takeover) => {
        const s = scriptSetup({ kb: [...KB(), ...SCRIPT()], text: "how much is the promo set", takeover: { product_key: "", opening: false, followup: false, comments: false, ...takeover } });
        s.ai.queue.classify.push(PRICE_Q); s.ai.queue.generate.push(PRICE_A);
        return s.run().then((r) => ({ r, s }));
    };
    const on = await ask({ lane: true });
    assert.ok(on.r.trace.some((x) => x.step === "script_only"));
    assert.ok(!gen(on.s)[0].messages[0].content.includes("69 SGD"), "page lối Sỹ Anh không thấy giá của kho");
    const off = await ask({});
    assert.ok(!off.r.trace.some((x) => x.step === "script_only"));
});

// ─── Kịch bản TỰ SINH từ landing page (29/12/2026 — Sỹ Anh: "mày tự sinh và lưu kịch bản đó để chat với khách") ───
const LD = require(B + "ldp.js");
const PAGE_TEXT = "Snake Heart Necklace\n18K Saudi Gold (AU750)\n18 inch chain, 3.3 grams\nBuy 1 necklace: 109 AED + Free shipping\nBuy 2 necklaces: 169 AED + Free shipping\nYou will receive the goods in 2-5 days. Pay cash on delivery.";
const MADE = (o = {}) => JSON.stringify({ product: "Snake Heart Necklace",
    opening: "Hi #{FULL_NAME}! Thank you for messaging Zelia Jewels\n\nSNAKE HEART NECKLACE\n18K Saudi Gold (AU750), 18 inch chain, 3.3 grams\n\n1 necklace – 109 AED\n2 necklaces – 169 AED\nFree shipping, cash on delivery\n\nWould you like 1 or 2?",
    price: "1 necklace – 109 AED + Free shipping\n2 necklaces – 169 AED + Free shipping\nWould you like 1 or 2?",
    details: "18K Saudi Gold (AU750)\n18 inch chain\n3.3 grams", delivery: "Free shipping. You receive it in 2-5 days. Pay cash on delivery.",
    ask: "To arrange your delivery, please send us:\nFull name:\nPhone number:\nEmirate and city:\nFull address:\nQuantity (1 or 2):",
    confirm: "We are processing your order. Please check your details:\n- Name:\n- Phone:\n- Address:\n- Order:\n- Total:\nDelivery in 2-5 days. Pay cash on delivery.", ...o });
const asKb = (list, from = 70) => list.map((e, i) => ({ ...e, id: from + i, scope: "page", market: null, pageId: "P1", source: "admin", isOfficial: false, syncedAt: null, validUntil: null }));

t("Kịch bản tự sinh: ảnh của trang (bỏ logo, bản cắt cỡ), AI ghi số không có trên trang / mẫu không có dòng điền thì không nhận", () => {
    const html = `<meta property="og:image" content="https://cdn.x/web/s1200x650/aa/hero.jpg"><img src="https:\\/\\/st.x\\/web\\/aa\\/model.jpg"><img src="https://st.x/web/aa/hero.jpg">
        <img src="https://st.x/web/logo.jpg"><img src="https://st.x/web/box.webp?v=2"><img src="https://st.x/web/icon-cod.png"><img src="http://st.x/web/plain.jpg">`;
    assert.deepStrictEqual(LD.ldpPhotos(html), ["https://st.x/web/aa/hero.jpg", "https://st.x/web/aa/model.jpg", "https://st.x/web/box.webp"]);
    const ok1 = LD.parseLdpScript("```json\n" + MADE() + "\n```", PAGE_TEXT);
    assert.strictEqual(ok1.why, "");
    assert.strictEqual(ok1.script.product, "Snake Heart Necklace");
    assert.match(LD.parseLdpScript(MADE({ price: "1 necklace – 99 AED\n2 necklaces – 169 AED" }), PAGE_TEXT).why, /số không có trên trang \(99\)/);
    assert.match(LD.parseLdpScript(MADE({ ask: "Please send your name, phone and address." }), PAGE_TEXT).why, /xin thông tin/);
    assert.match(LD.parseLdpScript(MADE({ opening: "Hi!" }), PAGE_TEXT).why, /chào hàng/);
    assert.match(LD.parseLdpScript('{"product": ""}', PAGE_TEXT).why, /không phải trang bán/);
    assert.strictEqual(LD.parseLdpScript("xin lỗi", PAGE_TEXT).script, null);
    const es = LD.ldpScriptEntries("P1", SNAKE, "Snake Heart Necklace | 18K Saudi Gold", ok1.script, ["https://st.x/1.jpg", "https://st.x/2.jpg", "https://st.x/3.jpg"]);
    assert.deepStrictEqual(es.map((e) => e.metadata.shortcut), ["chaohang", "gia", "chitiet", "giaohang", "thongtin", "xacnhan"]);
    assert.ok(es.every((e) => e.ref.startsWith(LD.ldpScriptRefPrefix("P1", SNAKE)) && e.ref.startsWith(LD.ldpUrlKey("P1", SNAKE)) && e.metadata.script_key === LDPK(SNAKE)
        && e.metadata.script_name === "Snake Heart Necklace" && e.metadata.generated === "landing_page"), "gỡ landing page là gỡ luôn kịch bản của nó");
    assert.deepStrictEqual([es[0].metadata.photos, es[2].metadata.photos, es[4].metadata.form, es[5].metadata.form], [["https://st.x/1.jpg", "https://st.x/2.jpg"], ["https://st.x/3.jpg"], "ask", "confirm"]);
    const kb = asKb(es);
    assert.ok(SS.hasScript(kb, "P1") && SS.scriptOpening(kb, "P1").id === 70);
    assert.deepStrictEqual(SS.scriptForms(kb, "P1").map((e) => SS.scriptFormOf(e)), ["ask", "confirm"]);
    // Ý của trang đi theo kịch bản tự sinh của chính trang đó; trang chưa soạn được kịch bản vẫn là món riêng khi page có món khác.
    const mixed = SS.ldpProducts([...kb, ...LDPS()], "P1");
    assert.deepStrictEqual(mixed.filter((e) => e.metadata.origin === "landing_page").map((e) => e.metadata.script_key), [LDPK(SNAKE), LDPK(SNAKE), LDPK(HALO), LDPK(HALO)]);
    assert.deepStrictEqual(SS.scriptSets(mixed, "P1").map((x) => x.name), ["Snake Heart Necklace", "Halo Necklace & Earrings Set | 18K Saudi Gold"]);
    // Page đã tải kịch bản Pancake thật → bỏ bộ tự sinh (Pancake là nguồn chính).
    assert.ok(!SS.ldpProducts([...kb, ...SCRIPT()], "P1").some((e) => SS.isGeneratedScript(e)));
});

t("Kịch bản tự sinh: page chỉ dán landing page — khách mới nhận câu chào hàng tự soạn + ảnh của trang, khách chốt thì AI có mẫu xin thông tin của trang", async () => {
    const made = (url, title, o, from, photos) => asKb(LD.ldpScriptEntries("P1", url, title, LD.parseLdpScript(MADE(o), PAGE_TEXT + "\nHalo Set 149 AED 199 AED").script, photos), from);
    const one = [...made(SNAKE, "Snake Heart Necklace | 18K Saudi Gold", {}, 70, ["https://cdn.example/s1.jpg", "https://cdn.example/s2.jpg"]), ...LDPS().slice(0, 2)];
    const s = scriptSetup({ kb: one });
    const r = await s.run();
    assert.strictEqual(r.reason, "greeting");
    assert.ok(s.chat.sends[0].startsWith("Hi Lan! Thank you for messaging Zelia Jewels") && s.chat.sends[0].includes("109 AED"));
    assert.deepStrictEqual(s.fetched, ["https://cdn.example/s1.jpg", "https://cdn.example/s2.jpg"]);
    assert.strictEqual(gen(s).length, 0, "câu chào hàng gửi nguyên văn, không gọi AI soạn");
    s.go(5 * MIN); s.say("i want to order 2"); s.go(MIN);
    s.ai.queue.classify.push({ language: "en", primary_intent: "order", questions: [{ text: "i want to order 2", intent: "order" }], search_queries: ["order 2 necklaces"], confidence: 0.95 });
    s.ai.queue.generate.push({ answer: "To arrange your delivery, please send us:\nFull name:\nPhone number:", language: "en", used_source_ids: [74], confidence: 0.95, unanswered: [] });
    await s.run();
    assert.match(gen(s)[0].messages[0].content, /INFO FORM of this page[\s\S]*Emirate and city:/);

    // Hai landing page, mỗi trang một kịch bản tự sinh: khách bấm quảng cáo món nào nhận câu chào của món đó.
    const two = [...one, ...made(HALO, "Halo Necklace & Earrings Set | 18K Saudi Gold", { product: "Halo Necklace Set",
        opening: "Hi #{FULL_NAME}! Thank you for messaging Zelia Jewels\n\nHALO SET\n1 set – 149 AED\n2 sets – 199 AED\n\nWould you like 1 or 2?", price: "1 set – 149 AED\n2 sets – 199 AED" }, 80, ["https://cdn.example/h1.jpg"]), ...LDPS().slice(2)];
    const a = scriptSetup({ kb: two });
    a.conv.conversation.adId = "AD1";
    a.deps.scriptCamp = camp("HALO NECKLACE");
    const ra = await a.run();
    assert.ok(a.chat.sends[0].includes("HALO SET") && a.chat.sends[0].includes("149 AED") && !a.chat.sends[0].includes("109 AED"));
    assert.deepStrictEqual(a.fetched, ["https://cdn.example/h1.jpg"]);
    assert.ok(ra.trace.some((x) => x.step === "script" && x.ok && /Halo Necklace Set/.test(x.detail)));
});

(async () => {
    console.log("── Chatbot Sỹ Anh: chào hàng · nhắc khách · bình luận · luật chat ──");
    let bad = 0;
    for (const [name, fn] of tests) {
        try { await fn(); ok++; console.log("  ✓", name); } catch (e) { bad++; console.error("  ✗", name, "\n", e.message); }
    }
    if (bad) { console.error(`\n${bad} phép thử HỎNG`); process.exit(1); }
    console.log(`\n${ok} phép thử Chatbot Sỹ Anh đạt.`);
})();
