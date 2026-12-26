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
    const eff = PS.applyPageSettings(base, { house_rules: "Giao 3 ngày" });
    assert.strictEqual(eff.house_rules, "Luôn xưng shop\n\nGiao 3 ngày");
    assert.ok(eff.persona.includes("<owner_rules>") && eff.persona.includes("Giao 3 ngày"));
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
    const two = setup({ text: "I want to order 2 pcs" });
    two.ai.queue.classify.push(ORDER);
    assert.strictEqual((await two.run()).decision, "escalated", "page chưa bật AI lên đơn → Sale lên đơn");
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
    const none = setup({ messages: talk, takeover: { product_key: "" }, kb: [] });
    none.ai.queue.classify.push(ask);
    assert.strictEqual((await none.run()).reason, "no_knowledge", "không có luật + không có kiến thức → Sale");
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

(async () => {
    console.log("── Chatbot Sỹ Anh: chào hàng · nhắc khách · bình luận · luật chat ──");
    let bad = 0;
    for (const [name, fn] of tests) {
        try { await fn(); ok++; console.log("  ✓", name); } catch (e) { bad++; console.error("  ✗", name, "\n", e.message); }
    }
    if (bad) { console.error(`\n${bad} phép thử HỎNG`); process.exit(1); }
    console.log(`\n${ok} phép thử Chatbot Sỹ Anh đạt.`);
})();
