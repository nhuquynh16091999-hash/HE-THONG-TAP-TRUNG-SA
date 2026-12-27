// node tests/ai-chatbot-nurture.test.cjs (chạy qua npm test)
// AI Chatbot — Chăm khách (22/12/2026, Tuân: "buổi tối sẽ chúc ngủ ngon, buổi sáng sẽ chúc vui vẻ kèm chào hàng" · "buổi sáng, buổi tối và thêm
// 1 tin sau 24h nhưng kiểu sáng hôm sau nữa"). Pancake, AI đều GIẢ; kho = MemoryStore + kho chăm khách trong bộ nhớ.
const assert = require("assert");
const B = "../.test-build/ai-chatbot/";
const N = require(B + "nurture.js");
const NR = require(B + "nurture-run.js");
const MS = require(B + "memory-store.js");
const S = require(B + "settings.js");
const PS = require(B + "page-settings.js");

const T = (s) => Date.parse(s);
const MIN = 60_000;
const DUBAI = "Asia/Dubai";
const NS = N.DEFAULT_NURTURE;

// Hội thoại kiểu khách Eilreg (page Birthstone UAE): đã chọn set, gửi SĐT, Sale xin lại địa chỉ rồi khách im.
const MSGS = () => [
    { id: "c1", kind: "customer", at: T("2026-12-19T07:26:00Z"), text: "Yes po" },
    { id: "s1", kind: "human", at: T("2026-12-19T07:28:00Z"), text: "Okay po, noted 💛 1 Set May (Emerald), AED 149, pay on delivery." },
    { id: "c2", kind: "customer", at: T("2026-12-20T07:30:00Z"), text: "my number 0501234567" },
    { id: "s2", kind: "human", at: T("2026-12-20T08:03:00Z"), text: "Hi, the delivery address is incomplete. Please check and provide me with the correct address." },
];
const SCORE_OK = { score: 82, stage: "ordering", reason: "Đã chọn set tháng 5, gửi SĐT, hỏi WhatsApp", missing: "Số nhà / mốc giao", language: "en" };

function setup(o = {}) {
    let now = o.now ?? T("2026-12-20T10:00:00Z");
    const store = new MS.MemoryStore(() => now);
    store.pages.set("P1", { pageId: "P1", name: "Birthstone Story UAE", market: "AE", enabled: true, canSend: o.canSend ?? true,
        settings: { nurture: { enabled: o.enabled ?? true, mode: o.mode || "live" }, ...(o.pageSettings || {}) } });
    const settings = S.normalizeSettings({
        enabled: true, mode: "live", market_language: { AE: "en" }, min_seconds_between_sends_page: 0, pause_tags: ["AI CHAT"],
        order_countries: { AE: { country_code: "971", phone_regex: "^0?5\\d{8}$", timezone: DUBAI } },
        reveal_phrases: ["ai assistant"], nurture: { ...(o.nurture || {}) },
    }).settings;
    const convs = new Map();
    const addConv = (id, messages, extra = {}) => convs.set(id, {
        info: { id, pageId: "P1", tags: extra.tags || [], assigneeIds: [], customerName: extra.name ?? "Eilreg Senoirb", adId: extra.adId || null },
        messages, updatedAt: extra.updatedAt ?? null,
    });
    if (!o.noConv) addConv("C1", MSGS(), o.conv || {});
    const chat = {
        sends: [], sendResult: null, lists: 0, fetches: 0,
        hidden: new Set(), windows: [],
        // Danh sách chính của vòng quét (5 trang) không có hội thoại trong `hidden` (đã trôi khỏi 300 hội thoại gần nhất); tìm theo khung giờ
        // (1 trang, khung hẹp) thì lọc đúng khung.
        async listRecentConversations(p, since, until, maxPages) {
            this.lists++;
            const narrow = maxPages === 1 && since && until && until - since <= 600;
            if (narrow) this.windows.push([since, until]);
            return [...convs.values()].map((c) => {
                const last = c.messages[c.messages.length - 1];
                return { id: c.info.id, type: "INBOX", updated_at: new Date(c.updatedAt ?? last.at).toISOString(), at: c.updatedAt ?? last.at,
                    tags: [null, ...c.info.tags.map((x, i) => ({ id: i + 1, text: x }))],
                    last_sent_by: last.kind === "customer" ? { id: "CUSTOMER" } : { admin_name: "Sale" } };
            }).filter((r) => (narrow ? r.at >= since * 1000 && r.at <= until * 1000 : !this.hidden.has(r.id)));
        },
        async fetchConversation(p, id) {
            this.fetches++;
            const c = convs.get(id);
            return { conversation: { ...c.info }, messages: c.messages.map((m) => ({ ...m })), complete: true };
        },
        async sendText(p, id, text) {
            this.sends.push({ id, text });
            const r = this.sendResult || { ok: true, messageId: `OUT${this.sends.length}` };
            // Tin gửi qua Public API hiện trong Pancake như tin "bot khác" — kho chăm khách nhận ra nhờ outbox.
            if (r.ok) { const c = convs.get(id); c.messages.push({ id: r.messageId, kind: "other_bot", at: now, text }); c.updatedAt = now; }
            return r;
        },
        async sendImages() { return { ok: true }; },
        async addTag() { return { ok: true }; },
    };
    const ai = {
        calls: [], queue: { classify: [], generate: [] },
        defaults: { classify: SCORE_OK, generate: { message: "Good evening Eilreg 🌙 Hope your day went well, dear — still thinking of that May set?" } },
        async chat(req) {
            this.calls.push(req);
            const q = this.queue[req.purpose];
            const next = q && q.length ? q.shift() : this.defaults[req.purpose];
            if (next instanceof Error) throw next;
            return { text: typeof next === "string" ? next : JSON.stringify(next), provider: "deepseek", model: "x", inputTokens: 10, outputTokens: 5,
                costUsd: 0.0001, latencyMs: 1 };
        },
    };
    const rows = new Map();
    const nurture = {
        locked: false, dismissed: new Map(),
        async dismissedAt(p, c) { return this.dismissed.get(`${p}|${c}`) ?? null; },
        async get(p, c) { const r = rows.get(`${p}|${c}`); return r ? JSON.parse(JSON.stringify(r)) : null; },
        async activeRows(p) { return [...rows.values()].filter((r) => r.pageId === p && r.status === "active" && !r.manualStop).map((r) => JSON.parse(JSON.stringify(r))); },
        async save(r) { rows.set(`${r.pageId}|${r.conversationId}`, JSON.parse(JSON.stringify(r))); },
        async sentSince(p, c, since) {
            return [...store.outbox.entries()].filter(([k, v]) => k.startsWith(`${p}|${c}|`) && k.includes("#nurture") && v.status === "sent" && v.at >= since).length;
        },
        async ownNurture(p, c) {
            const es = [...store.outbox.entries()].filter(([k, v]) => k.startsWith(`${p}|${c}|`) && k.includes("#nurture") && v.status === "sent");
            return { ids: new Set(es.map(([, v]) => v.messageId).filter(Boolean)), texts: new Set(es.map(([, v]) => v.text.replace(/\s+/g, " ").trim())) };
        },
        async lock() { return this.locked ? null : async () => {}; },
    };
    const focus = {
        async resolve() {
            return { key: "AE:BIRTHSTONE", name: "Birthstone Jewelry Set", country: "AE", source: "page_default", campaignId: null, campaignName: null,
                approved: true, knowledge: "1 set 149 AED, 2 sets 249 AED. Pay on delivery. Delivery 5-7 days.", greeting: "", images: [] };
        },
        async sentImageIds() { return []; },
    };
    const deps = { store, nurture, chat, ai: () => ai, focus, now: () => now, settings: async () => settings, pages: async () => [...store.pages.values()], log: () => {},
        memo: o.memo };
    return {
        store, chat, ai, rows, nurture, deps, addConv, convs, settings,
        setNow: (t) => { now = t; }, scan: () => NR.runNurtureScan(deps), row: (id = "C1") => rows.get(`P1|${id}`),
        gens: () => ai.calls.filter((c) => c.purpose === "generate"),
    };
}

let ok = 0;
const tests = [];
const t = (name, fn) => tests.push([name, fn]);

// ═══ Phần thuần ═══
t("cài đặt: mặc định an toàn (tắt, thử), số lạ bị loại có báo lỗi, page bật + chế độ riêng", () => {
    const d = S.normalizeSettings({}).settings.nurture;
    assert.strictEqual(d.enabled, false);
    assert.strictEqual(d.mode, "shadow");
    assert.strictEqual(d.night_at, "20:00");
    const errs = [];
    const n = N.parseNurture({ min_score: 300, night_at: "25:00", mode: "fast", max_messages: 2 }, N.DEFAULT_NURTURE, errs);
    assert.strictEqual(n.min_score, 60);
    assert.strictEqual(n.night_at, "20:00");
    assert.strictEqual(n.max_messages, 2);
    assert.strictEqual(errs.length, 3);
    const base = S.normalizeSettings({ nurture: { min_score: 70 } }).settings;
    const p = PS.applyPageSettings(base, { nurture: { enabled: true, mode: "live" } });
    assert.deepStrictEqual([p.nurture.enabled, p.nurture.mode, p.nurture.min_score], [true, "live", 70]);
    assert.deepStrictEqual(PS.normalizePageSettings({ nurture: { enabled: true, mode: "live" } }).value.nurture, { enabled: true, mode: "live" });
    assert.ok(PS.normalizePageSettings({ nurture: { enabled: true, mode: "boom" } }).errors.length);
});

t("lịch 3 tin theo giờ của khách: im buổi trưa → tối nay 20:00 · sáng mai 08:30 · sáng hôm sau nữa", () => {
    // Im từ 13:33 Dubai (09:33Z) ngày 20/12.
    const plan = N.planSteps(T("2026-12-20T09:33:00Z"), DUBAI, NS);
    assert.deepStrictEqual(plan.map((p) => [p.step, p.kind, new Date(p.at).toISOString()]), [
        [1, "night", "2026-12-20T16:00:00.000Z"],
        [2, "morning", "2026-12-21T04:30:00.000Z"],
        [3, "last", "2026-12-22T04:30:00.000Z"],
    ]);
});
t("lịch: im khuya → sáng mai, tối mai, rồi sáng sau tin tối; im giữa khung giờ tối → gửi ngay lúc yên", () => {
    const late = N.planSteps(T("2026-12-20T19:00:00Z"), DUBAI, NS);        // 23:00 Dubai
    assert.deepStrictEqual(late.map((p) => p.kind), ["morning", "night", "last"]);
    assert.strictEqual(new Date(late[2].at).toISOString(), "2026-12-22T04:30:00.000Z");   // sáng hôm sau tin tối
    const mid = N.planSteps(T("2026-12-20T16:15:00Z"), DUBAI, NS);         // 20:15 Dubai — khung 20:00–21:30 còn mở
    assert.strictEqual(mid[0].kind, "night");
    assert.strictEqual(N.sendAt(mid[0], T("2026-12-20T16:15:00Z")), T("2026-12-20T16:15:00Z"));
    assert.strictEqual(N.planSteps(T("2026-12-20T09:33:00Z"), DUBAI, { ...NS, max_messages: 2 }).length, 2);
    // Giờ Tokyo (UTC+9): 08:30 sáng = 23:30Z hôm trước.
    assert.strictEqual(new Date(N.localSlot(T("2026-12-20T03:00:00Z"), 1, "08:30", "Asia/Tokyo")).toISOString(), "2026-12-20T23:30:00.000Z");
});
t("khung nhắn tin Facebook: 24 giờ; quá 24 giờ chỉ khách đến từ quảng cáo (tới 7 ngày)", () => {
    const c = T("2026-12-20T07:30:00Z");
    assert.strictEqual(N.messagingWindow(c + 23 * 3600_000, c, false), "24h");
    assert.strictEqual(N.messagingWindow(c + 30 * 3600_000, c, false), null);
    assert.strictEqual(N.messagingWindow(c + 30 * 3600_000, c, true), "ad");
    assert.strictEqual(N.messagingWindow(c + 8 * 86_400_000, c, true), null);
    assert.ok(N.isWindowError("Pancake từ chối: (#10) This message is sent outside of allowed window. (mã 10)"));
    assert.ok(!N.isWindowError("Pancake từ chối: HTTP 502"));
});
t("đọc điểm AI: kẹp 0–100, giai đoạn lạ → chưa rõ, JSON hỏng → null; chỉ chăm khách đang quan tâm / chốt dở đủ điểm", () => {
    assert.deepStrictEqual(N.parseScore('{"score": 140, "stage": "ordering", "reason": "x", "language": "EN"}'),
        { score: 100, stage: "ordering", reason: "x", missing: "", language: "en", waiting: false });
    assert.strictEqual(N.parseScore('{"score": 50, "stage": "hot"}').stage, "unclear");
    assert.strictEqual(N.parseScore("not json"), null);
    assert.ok(N.worthNurturing({ score: 75, stage: "interested" }, 60));
    assert.ok(!N.worthNurturing({ score: 95, stage: "ordered" }, 60));
    assert.ok(!N.worthNurturing({ score: 95, stage: "later" }, 60));
    assert.ok(!N.worthNurturing({ score: 55, stage: "ordering" }, 60));
    assert.strictEqual(N.firstName("Eilreg Senoirb"), "Eilreg");
    assert.strictEqual(N.firstName("💛💛"), null);
});
t("lời nhắc chấm điểm: che SĐT, đủ giai đoạn; lời nhắc soạn tin theo loại tin", () => {
    const lines = N.chatLines(MSGS(), DUBAI);
    assert.ok(lines.some((l) => l.includes("Customer:")) && !lines.join("\n").includes("0501234567"));
    const p = N.buildScorePrompt({ pageName: "Birthstone", product: "Birthstone Jewelry Set", lines, localNow: "x" });
    for (const s of N.STAGES) assert.ok(p.system.includes(s), s);
    const night = N.buildNurturePrompt({ pageName: "B", persona: "", kind: "night", language: "en", maxChars: 350, knowledge: "k", lines, customerName: "Eilreg",
        missing: "", localNow: "", addressForm: "", emoji: true });
    assert.ok(night.system.includes("GOOD-EVENING") && night.system.includes('Never say "good night"') && night.system.includes("never mention AI"));
    const morning = N.buildNurturePrompt({ pageName: "B", persona: "", kind: "morning", language: "en", maxChars: 350, knowledge: "k", lines, customerName: null,
        missing: "số nhà", localNow: "", addressForm: "", emoji: false });
    assert.ok(morning.system.includes("GOOD-MORNING") && morning.system.includes("No emoji"));
    assert.strictEqual(N.parseNurtureMessage('{"message": "  Hi dear  "}'), "Hi dear");
    assert.strictEqual(N.parseNurtureMessage('{"msg": "x"}'), null);
});

// ═══ Phần chạy ═══
t("Eilreg: chấm 82 'đang chốt dở' → tối nay chào buổi tối, sáng mai chào hàng, sáng hôm sau nữa quá 24 giờ (không từ quảng cáo) → bỏ qua", async () => {
    const s = setup();
    let r = await s.scan();
    assert.strictEqual(r.scored, 1);
    assert.strictEqual(s.chat.sends.length, 0, "chưa tới mốc");
    const row = s.row();
    assert.deepStrictEqual([row.score, row.stage, row.status, row.anchorId, row.plan.length], [82, "ordering", "active", "s2", 3]);
    assert.ok(!s.ai.calls[0].messages[0].content.includes("0501234567"), "AI chấm không thấy SĐT");

    s.setNow(T("2026-12-20T16:05:00Z"));                                   // 20:05 Dubai
    r = await s.scan();
    assert.strictEqual(r.sent, 1);
    assert.strictEqual(s.chat.sends[0].text, "Good evening Eilreg 🌙 Hope your day went well, dear — still thinking of that May set?");
    assert.ok(s.gens()[0].system.includes("GOOD-EVENING") && s.gens()[0].messages[0].content.includes("Eilreg"));
    assert.strictEqual(s.store.outbox.get("P1|C1|s2#nurture1").status, "sent");
    assert.strictEqual(s.row().anchorId, "s2", "tin chăm không đổi mốc");
    assert.strictEqual(s.ai.calls.filter((c) => c.purpose === "classify").length, 1, "không chấm lại vì tin chăm");

    s.ai.defaults.generate = { message: "Good morning Eilreg ☀️ Your May set is still 149 AED, pay on delivery. Just send your building or a landmark and I'll ship it 💛" };
    s.setNow(T("2026-12-21T04:40:00Z"));                                   // 08:40 Dubai, 21 giờ sau tin cuối của khách
    r = await s.scan();
    assert.strictEqual(r.sent, 1);
    assert.ok(s.gens()[1].system.includes("GOOD-MORNING") && s.gens()[1].messages[0].content.includes("Số nhà"));

    s.setNow(T("2026-12-22T04:40:00Z"));                                   // 45 giờ sau tin cuối của khách
    await s.scan();
    assert.strictEqual(s.chat.sends.length, 2);
    const last = s.row().steps[2];
    assert.deepStrictEqual([last.kind, last.status], ["last", "skipped"]);
    assert.ok(/24 giờ/.test(last.detail));
    assert.strictEqual(s.row().status, "done");
});
t("tin nhắc chờ thông tin (Oliver Asporias, 24/12/2026): cài đặt + điểm 'waiting' + lịch 15 phút · 2 giờ rồi mới tới tin theo buổi", () => {
    const errs = [];
    assert.deepStrictEqual(N.parseNurture({ chase_minutes: [15, 120] }).chase_minutes, [15, 120]);
    assert.deepStrictEqual(N.parseNurture({ chase_minutes: [120, 15] }, NS, errs).chase_minutes, [], "phải tăng dần");
    N.parseNurture({ chase_minutes: [2] }, NS, errs);
    assert.strictEqual(errs.length, 2);
    assert.strictEqual(N.parseScore('{"score": 62, "stage": "interested", "waiting": true}').waiting, true);
    assert.strictEqual(N.parseScore('{"score": 62, "stage": "interested"}').waiting, false);
    assert.ok(N.worthChasing({ score: 62, stage: "interested", waiting: true }, 60));
    assert.ok(!N.worthChasing({ score: 62, stage: "interested", waiting: false }, 60));
    assert.ok(!N.worthChasing({ score: 40, stage: "ordering", waiting: true }, 60), "điểm thấp thì không nhắc");
    assert.match(N.buildScorePrompt({ pageName: "X", product: null, lines: [], localNow: "" }).system, /waiting = true ONLY when the shop's LAST message/);

    const Nc = { ...NS, chase_minutes: [15, 120] };
    const anchorAt = T("2026-12-20T08:03:00Z");                              // 12:03 Dubai
    const plan = N.planWithChase(anchorAt, anchorAt + 10 * MIN, DUBAI, Nc, true);
    assert.deepStrictEqual(plan.map((x) => [x.step, x.kind]), [[1, "chase"], [2, "chase"], [3, "night"], [4, "morning"], [5, "last"]]);
    assert.deepStrictEqual([plan[0].at, plan[1].at, plan[2].at], [anchorAt + 15 * MIN, anchorAt + 120 * MIN, T("2026-12-20T16:00:00Z")]);
    // Lập muộn ("qua rồi thì chạy lại luôn"): tin đã qua gửi ngay, tin sau giữ khoảng cách; qua hết → MỘT tin ngay.
    assert.deepStrictEqual(N.planWithChase(anchorAt, anchorAt + 30 * MIN, DUBAI, Nc, true).filter((x) => x.kind === "chase").map((x) => x.at),
        [anchorAt + 30 * MIN, anchorAt + 135 * MIN]);
    const way = N.planWithChase(anchorAt, anchorAt + 220 * MIN, DUBAI, Nc, true);
    assert.deepStrictEqual(way.filter((x) => x.kind === "chase").map((x) => x.at), [anchorAt + 220 * MIN], "qua cả hai mốc → một tin gửi ngay");
    assert.strictEqual(way[0].step, 1);
    assert.strictEqual(N.sendAt(plan[0], anchorAt + 90 * MIN), anchorAt + 15 * MIN, "tin nhắc không đợi yên quiet_minutes");
    // Hai luồng riêng (Tuân 25/12/2026): tin nhắc 20:10 Dubai không đẩy lùi / bỏ tin chào tối 20:00 — xếp theo giờ, lúc gửi giãn min_gap_minutes.
    const late = N.planWithChase(T("2026-12-20T14:10:00Z"), T("2026-12-20T14:26:00Z"), DUBAI, Nc, true);
    assert.deepStrictEqual(late.map((x) => x.kind), ["chase", "night", "chase", "morning", "last"], "tin nhắc 20:10 Dubai → vẫn chào tối 20:00");
    assert.deepStrictEqual(N.planWithChase(anchorAt, anchorAt + 16 * MIN, DUBAI, Nc, false).map((x) => x.kind), ["night", "morning", "last"]);
    assert.strictEqual(N.KIND_LABELS.chase, "Nhắc chờ thông tin");
});
t("tin nhắc mặc định đi ĐÚNG mốc kể cả ban đêm giờ khách (Mire Mohmad 25/12/2026: nhắn 02:42 Dubai — \"sao thực tế nó k đúng yc vậy\")", async () => {
    const N3 = { ...NS, chase_minutes: [15, 120, 480] };
    const D = (s) => T(`${s}+04:00`);                                      // giờ Dubai
    const kinds = (p) => p.map((x) => [x.kind, new Date(x.at + 4 * 3600_000).toISOString().slice(5, 16)]);
    assert.strictEqual(NS.chase_hours, null, "mặc định không chặn giờ");
    const anchor = D("2026-12-25T02:42:19");
    assert.deepStrictEqual(kinds(N.planWithChase(anchor, D("2026-12-25T02:50:00"), DUBAI, N3, true)).filter((x) => x[0] === "chase"),
        [["chase", "12-25T02:57"], ["chase", "12-25T04:42"], ["chase", "12-25T10:42"]]);
    assert.ok(N.inChaseHours(D("2026-12-25T03:00:00"), DUBAI, NS));
    assert.strictEqual(N.parseNurture({ chase_hours: null }, { ...NS, chase_hours: ["08:00", "23:00"] }).chase_hours, null);
    // Máy tắt qua đêm: tin nhắc lỡ lúc 02:57 → gửi bù ngay khi chạy lại (không chờ sáng).
    const s = setup({ nurture: { chase_minutes: [15, 120] }, now: T("2026-12-20T08:19:00Z") });
    s.ai.queue.classify.push({ ...SCORE_OK, waiting: true });
    s.ai.queue.generate.push({ message: "Hi Eilreg 😊 still waiting for your building or a landmark 💛" },
        { message: "Hi Eilreg, I'm still keeping the May set for you 💛 just send your building or a landmark." });
    await s.scan();
    s.setNow(D("2026-12-20T23:30:00"));
    await s.scan();
    assert.strictEqual(s.chat.sends.length, 2, "23:30 giờ khách vẫn gửi bù");
});
t("tin nhắc 8 giờ (\"thêm 8h sau nữa nhé\") + khung giờ khai tay chase_hours 08:00–23:00: rơi vào đêm → 08:00 sáng hôm sau, trùng thì giữ một; gửi bù không lúc khách ngủ", async () => {
    const NS = { ...N.DEFAULT_NURTURE, chase_hours: ["08:00", "23:00"] };
    const N3 = { ...NS, chase_minutes: [15, 120, 480] };
    const D = (s) => T(`${s}+04:00`);                                      // giờ Dubai
    const kinds = (p) => p.map((x) => [x.kind, new Date(x.at + 4 * 3600_000).toISOString().slice(5, 16)]);
    assert.deepStrictEqual(kinds(N.planWithChase(D("2026-12-20T12:03:00"), D("2026-12-20T12:10:00"), DUBAI, N3, true)),
        [["chase", "12-20T12:18"], ["chase", "12-20T14:03"], ["night", "12-20T20:00"], ["chase", "12-20T20:03"], ["morning", "12-21T08:30"], ["last", "12-22T08:30"]]);
    assert.deepStrictEqual(kinds(N.planWithChase(D("2026-12-20T18:00:00"), D("2026-12-20T18:05:00"), DUBAI, N3, true)).slice(0, 5),
        [["chase", "12-20T18:15"], ["chase", "12-20T20:00"], ["night", "12-20T20:00"], ["chase", "12-21T08:00"], ["morning", "12-21T08:30"]],
        "02:00 → 08:00; tin chào tối / sáng vẫn giữ nguyên giờ (hai luồng riêng)");
    assert.deepStrictEqual(kinds(N.planWithChase(D("2026-12-20T22:30:00"), D("2026-12-20T22:35:00"), DUBAI, N3, true)).filter((x) => x[0] === "chase"),
        [["chase", "12-20T22:45"], ["chase", "12-21T08:00"]], "00:30 và 06:30 cùng dời về 08:00 → một tin");
    assert.ok(N.inChaseHours(D("2026-12-20T08:00:00"), DUBAI, NS) && !N.inChaseHours(D("2026-12-20T23:00:00"), DUBAI, NS));
    const errs = [];
    N.parseNurture({ chase_hours: ["23:00", "08:00"] }, NS, errs);
    assert.strictEqual(errs.length, 1);

    // Máy tắt: tin nhắc 2 lỡ lúc 14:03, máy chạy lại 23:30 Dubai → chưa gửi; 08:05 sáng → gửi bù.
    const s = setup({ nurture: { chase_minutes: [15, 120], chase_hours: ["08:00", "23:00"] }, now: T("2026-12-20T08:19:00Z") });
    s.ai.queue.classify.push({ ...SCORE_OK, waiting: true });
    s.ai.queue.generate.push({ message: "Hi Eilreg 😊 still waiting for your building or a landmark 💛" });
    await s.scan();
    s.setNow(D("2026-12-20T23:30:00"));
    await s.scan();
    assert.strictEqual(s.chat.sends.length, 1, "không nhắn lúc 23:30 giờ khách");
    s.ai.queue.generate.push({ message: "Hi Eilreg, I'm still keeping the May set for you 💛 just send your building or a landmark." });
    s.setNow(D("2026-12-21T08:05:00"));
    await s.scan();
    assert.strictEqual(s.chat.sends.length, 2);
    assert.strictEqual(s.row().steps.at(-1).kind, "chase");
});
t("tin nhắc và tin chào tối / sáng là hai luồng riêng (Tuân 25/12/2026): tin nhắc 8 giờ rơi 20:03 Dubai không bỏ tin chào tối 20:00 — tin sau chờ min_gap_minutes", async () => {
    const s = setup({ nurture: { chase_minutes: [15, 120, 480], max_per_week: 6 }, now: T("2026-12-20T08:19:00Z") });
    s.ai.queue.classify.push({ ...SCORE_OK, waiting: true });
    s.ai.queue.generate.push({ message: "Hi Eilreg 😊 still waiting for your building or a landmark 💛" });
    await s.scan();
    s.ai.queue.generate.push({ message: "Hi Eilreg, I'm still keeping the May set for you 💛 just send your building or a landmark." });
    s.setNow(T("2026-12-20T10:05:00Z"));
    await s.scan();
    assert.strictEqual(s.chat.sends.length, 2);
    assert.deepStrictEqual(s.row().plan.map((x) => x.kind), ["chase", "chase", "night", "chase", "morning", "last"]);
    s.ai.queue.generate.push({ message: "Good evening Eilreg! Hope you had a lovely dinner 💛 Could you send your building or a landmark so I can send your May set?" });
    s.setNow(T("2026-12-20T16:01:00Z"));                                   // 20:01 Dubai
    await s.scan();
    assert.deepStrictEqual(s.row().steps.at(-1).kind, "night");
    s.setNow(T("2026-12-20T16:10:00Z"));                                   // tin nhắc 8 giờ (20:03) tới giờ nhưng mới 9 phút sau tin chào tối
    await s.scan();
    assert.strictEqual(s.chat.sends.length, 3, "không gửi tin nhắc sát tin chào tối");
    s.ai.queue.generate.push({ message: "Hi Eilreg, just checking in 💛 I'm still holding your May set, send your building or a landmark whenever you can." });
    s.setNow(T("2026-12-20T16:32:00Z"));
    await s.scan();
    assert.deepStrictEqual(s.row().steps.map((x) => [x.kind, x.status]), [["chase", "sent"], ["chase", "sent"], ["night", "sent"], ["chase", "sent"]]);
    assert.strictEqual(N.DEFAULT_NURTURE.min_gap_minutes, 30);
});
t("mốc 23h45 · 47h45 sau tin cuối của KHÁCH (Tuân 25/12/2026): đúng giờ, không dời theo tin nhắc gửi bù; đã qua thì bỏ; trùng tin nhắc khác thì một tin", async () => {
    const Nc = { ...NS, chase_minutes: [15, 120, 480], chase_after_customer_minutes: [1425, 2865] };
    const D = (s) => T(`${s}+04:00`);
    const hm = (p) => p.filter((x) => x.kind === "chase").map((x) => new Date(x.at + 4 * 3600_000).toISOString().slice(5, 16));
    const cust = D("2026-12-25T02:42:06"), anchor = D("2026-12-25T02:42:19");                  // Mire Mohmad
    assert.deepStrictEqual(hm(N.planWithChase(anchor, D("2026-12-25T02:50:00"), DUBAI, Nc, true, cust)),
        ["12-25T02:57", "12-25T04:42", "12-25T10:42", "12-26T02:27", "12-27T02:27"]);
    assert.deepStrictEqual(hm(N.planWithChase(anchor, D("2026-12-25T07:00:00"), DUBAI, Nc, true, cust)), ["12-25T07:00", "12-25T13:00", "12-26T02:27", "12-27T02:27"],
        "lập muộn: tin nhắc gửi bù ngay (tin 8 giờ giữ khoảng cách), mốc 23h45 / 47h45 vẫn đúng giờ");
    assert.deepStrictEqual(hm(N.planWithChase(anchor, D("2026-12-26T03:00:00"), DUBAI, Nc, true, cust)).slice(1), ["12-27T02:27"], "23h45 đã qua → bỏ");
    // Page trả lời sau 15h45 → tin nhắc 8 giờ trùng mốc 23h45 → một tin.
    assert.deepStrictEqual(hm(N.planWithChase(D("2026-12-25T18:27:00"), D("2026-12-25T18:30:00"), DUBAI, Nc, true, cust)),
        ["12-25T18:42", "12-25T20:27", "12-26T02:27", "12-27T02:27"]);
    assert.deepStrictEqual(N.planWithChase(anchor, D("2026-12-25T02:50:00"), DUBAI, Nc, false, cust).filter((x) => x.kind === "chase"), [], "không nhắc thì không có mốc nào");
    const errs = [];
    assert.deepStrictEqual(N.parseNurture({ chase_after_customer_minutes: [1425, 2865] }).chase_after_customer_minutes, [1425, 2865]);
    N.parseNurture({ chase_after_customer_minutes: [30] }, NS, errs);
    assert.strictEqual(errs.length, 1);
});
t("mỗi tin nhắc một ý khác (Tuân 25/12/2026: \"các lời nhắc khác nhau chút nhé\"): lời dặn theo thứ tự, tin đã gửi đưa vào <sent>, câu giống tin trước → viết lại", async () => {
    const base = { pageName: "X", persona: "", kind: "chase", language: "en", maxChars: 350, knowledge: "", lines: [], customerName: "Mire", missing: "name", localNow: "", addressForm: "", emoji: true };
    assert.match(N.buildNurturePrompt({ ...base, chaseNo: 1 }).system, /FIRST reminder/);
    assert.match(N.buildNurturePrompt({ ...base, chaseNo: 2 }).system, /SECOND reminder/);
    assert.match(N.buildNurturePrompt({ ...base, chaseNo: 5, chaseLast: true }).system, /LAST reminder/);
    const p = N.buildNurturePrompt({ ...base, chaseNo: 2, previous: ["Hi Mire, still waiting for your name 💛"] });
    assert.ok(p.user.includes("<sent>\n1. Hi Mire, still waiting for your name 💛") && /MUST read clearly different/.test(p.system));
    assert.ok(!N.buildNurturePrompt(base).user.includes("<sent>"));
    // xin thông tin: mỗi mục một dòng có icon, không dồn vào một câu (Tuân 27/12/2026); tắt emoji → không icon
    const form = N.buildNurturePrompt({ ...base, detailIcons: ["👤 full name"] }).system;
    assert.ok(form.includes("EACH detail still needed on its own line") && form.includes("👤 full name"));
    assert.ok(N.buildNurturePrompt({ ...base, emoji: false, detailIcons: ["👤 full name"] }).system.includes("without icons"));
    assert.ok(N.tooSimilar("Hi Mire 😊 still waiting for your name and WhatsApp number 💛", ["Hi Mire, still waiting for your name and number!"]));
    assert.ok(!N.tooSimilar("Hi Eilreg, I'm still keeping your May set for you 💛 Just send your building or a landmark and it's on its way.",
        ["Hi Eilreg 😊 I'm still waiting for your building number or a landmark so I can send your May set 💛"]), "cùng chào \"Hi Eilreg, I'm\" chưa phải trùng");
    assert.ok(!N.tooSimilar("Mire dear, I'm still holding the April set for you — just reply with your name whenever you're ready.", ["Hi Mire 😊 still waiting for your name and WhatsApp number 💛"]));

    // Chạy thật: tin nhắc 2 AI soạn giống hệt tin 1 → viết lại; mốc 23h45 sát tin chào sáng (min_gap 60) vẫn gửi vì khung 24 giờ sắp đóng.
    const s = setup({ nurture: { chase_minutes: [15], chase_after_customer_minutes: [1425], morning_at: "10:50", min_gap_minutes: 60, max_per_week: 8 }, now: T("2026-12-20T08:19:00Z") });
    s.ai.queue.classify.push({ ...SCORE_OK, waiting: true });
    const first = "Hi Eilreg 😊 still waiting for your building number or a landmark so I can send your May set 💛";
    s.ai.queue.generate.push({ message: first });
    await s.scan();
    assert.deepStrictEqual(s.row().plan.map((x) => x.kind), ["chase", "night", "morning", "chase", "last"]);
    s.ai.queue.generate.push({ message: "Good morning Eilreg! Hope your day starts well 💛 Your May set is still here for you, just send your building or a landmark." });
    s.setNow(T("2026-12-21T06:51:00Z"));                                   // 10:51 Dubai — tin chào tối hôm qua đã lỡ
    await s.scan();
    assert.deepStrictEqual(s.row().steps.map((x) => [x.kind, x.status]), [["chase", "sent"], ["night", "skipped"], ["morning", "sent"]]);
    s.ai.queue.generate.push({ message: first }, { message: "Eilreg dear, I'm still holding the May set for you 💛 whenever you're ready, just reply with your building number or a landmark." });
    s.setNow(T("2026-12-21T07:16:00Z"));                                   // 23h46 sau tin cuối của khách, 25 phút sau tin chào sáng
    await s.scan();
    assert.deepStrictEqual(s.row().steps.at(-1).kind, "chase");
    assert.strictEqual(s.row().steps.at(-1).status, "sent", "khung 24 giờ sắp đóng → không chờ min_gap");
    assert.ok(s.chat.sends.at(-1).text.startsWith("Eilreg dear"), "câu giống tin 1 → đã viết lại");
    const g = s.gens();
    assert.ok(g.at(-1).system.includes("too close to one already in <sent>") && g.at(-1).messages[0].content.includes(`<sent>`));
    assert.ok(g.at(-1).system.includes("LAST reminder"), "tin nhắc cuối của lịch → lời chào nhẹ cuối");
});
t("tin nhắc chờ thông tin: page xin thông tin, khách im 15 phút → nhắn; 2 giờ → nhắn tiếp; tối vẫn chào buổi tối; không chào theo buổi ở tin nhắc", async () => {
    const s = setup({ nurture: { chase_minutes: [15, 120], max_per_week: 6 }, now: T("2026-12-20T08:10:00Z") });
    let r = await s.scan();
    assert.deepStrictEqual([r.scored, s.chat.sends.length], [0, 0], "mới yên 7 phút — chưa chấm");

    s.ai.queue.classify.push({ ...SCORE_OK, score: 62, stage: "interested", waiting: true });
    s.ai.queue.generate.push({ message: "Good afternoon Eilreg! Still waiting for your building or a landmark 💛" },
        { message: "Hi Eilreg 😊 I'm still waiting for your building number or a landmark so I can send your May set 💛" });
    s.setNow(T("2026-12-20T08:19:00Z"));                                   // 16 phút sau tin xin địa chỉ
    r = await s.scan();
    assert.deepStrictEqual([r.scored, r.sent], [1, 1]);
    assert.strictEqual(s.chat.sends[0].text, "Hi Eilreg 😊 I'm still waiting for your building number or a landmark so I can send your May set 💛");
    assert.ok(s.gens()[0].system.includes("Earlier the shop asked") && s.gens()[0].system.includes("FIRST reminder") && !s.gens()[0].messages[0].content.includes("<now>"), "tin nhắc không nhận giờ địa phương");
    assert.ok(s.gens()[1].system.includes("plain hello"), "chào theo buổi → viết lại");
    assert.deepStrictEqual(s.row().plan.map((x) => x.kind), ["chase", "chase", "night", "morning", "last"]);
    assert.deepStrictEqual([s.row().steps[0].kind, s.row().steps[0].status], ["chase", "sent"]);
    assert.strictEqual(s.store.outbox.get("P1|C1|s2#nurture1").status, "sent");

    s.setNow(T("2026-12-20T09:30:00Z"));
    r = await s.scan();
    assert.strictEqual(s.chat.sends.length, 1, "chưa tới 2 giờ");
    assert.strictEqual(s.ai.calls.filter((c) => c.purpose === "classify").length, 1, "tin nhắc không đổi mốc, không chấm lại");

    s.ai.queue.generate.push({ message: "Hi Eilreg, I'm still keeping your May set for you 💛 Just send your building or a landmark and it's on its way." });
    s.setNow(T("2026-12-20T10:05:00Z"));
    r = await s.scan();
    assert.strictEqual(r.sent, 1);
    assert.strictEqual(s.chat.sends[1].text, "Hi Eilreg, I'm still keeping your May set for you 💛 Just send your building or a landmark and it's on its way.");
    assert.ok(s.gens().at(-1).messages[0].content.includes("still waiting for your building"), "AI thấy tin nhắc trước để viết khác");

    s.setNow(T("2026-12-20T16:05:00Z"));                                   // 20:05 Dubai
    r = await s.scan();
    assert.deepStrictEqual([r.sent, s.row().steps[2].kind], [1, "night"]);
    assert.ok(s.chat.sends[2].text.startsWith("Good evening"));
});
t("tin nhắc: khách chấm dưới min_score nhưng từ chase_min_score, page đang hỏi chốt (Wiwik Purwiani — 45 điểm) → chỉ tin nhắc, không chào tối / sáng; dưới ngưỡng nhắc → không", async () => {
    const s = setup({ nurture: { chase_minutes: [15, 120], chase_min_score: 40 }, now: T("2026-12-20T08:19:00Z") });
    s.ai.queue.classify.push({ ...SCORE_OK, score: 45, stage: "interested", waiting: true });
    s.ai.queue.generate.push({ message: "Hi Eilreg 😊 just checking in, shall I reserve the May set for you?" });
    const r = await s.scan();
    assert.deepStrictEqual([r.sent, s.row().status, s.row().plan.map((x) => x.kind)], [1, "active", ["chase", "chase"]]);
    s.ai.queue.generate.push({ message: "Eilreg, the May set is still on hold for you 💛 just reply \"yes\" and I'll reserve it right away." });
    s.setNow(T("2026-12-20T16:05:00Z"));
    await s.scan();
    assert.strictEqual(s.chat.sends.length, 2, "tin nhắc thứ hai lỡ khung → gửi bù, không có tin chào tối");
    assert.ok(N.tooSimilar("Hi Eilreg, I'm still keeping the May set for you 💛 shall I reserve it?", [s.chat.sends[0].text]), "câu mẫu cũ (cùng ý \"shall I reserve the May set for you\") giờ bị coi là trùng");
    assert.strictEqual(s.row().status, "done");

    // Lịch đủ (Oliver): máy tắt qua cả hai tin nhắc → gửi bù MỘT tin, tin chào tối không gửi sát sau đó.
    const off = setup({ nurture: { chase_minutes: [15, 120], max_per_week: 6 }, now: T("2026-12-20T08:19:00Z") });
    off.ai.queue.classify.push({ ...SCORE_OK, waiting: true });
    off.ai.queue.generate.push({ message: "Hi Eilreg 😊 still waiting for your building or a landmark 💛" });
    off.chat.sendResult = { ok: false, error: "network" };
    await off.scan();                                                       // tin nhắc 1 gửi lỗi (máy mất mạng)
    off.chat.sendResult = null;
    off.ai.queue.generate.push({ message: "Hi Eilreg 😊 still keeping your May set — just send your building or a landmark 💛" });
    off.setNow(T("2026-12-20T16:05:00Z"));                                 // 20:05 Dubai: tin nhắc 2 (10:04Z) lỡ khung, tin tối tới giờ
    await off.scan();
    assert.deepStrictEqual(off.chat.sends.slice(1).map((x) => x.text), ["Hi Eilreg 😊 still keeping your May set — just send your building or a landmark 💛"]);
    assert.deepStrictEqual(off.row().steps.map((x) => [x.kind, x.status]), [["chase", "failed"], ["chase", "sent"]]);
    off.setNow(T("2026-12-20T16:20:00Z"));
    await off.scan();
    assert.strictEqual(off.chat.sends.length, 2, "tin tối không gửi 15 phút sau tin nhắc");

    const low = setup({ nurture: { chase_minutes: [15, 120], chase_min_score: 40 }, now: T("2026-12-20T08:19:00Z") });
    low.ai.queue.classify.push({ ...SCORE_OK, score: 30, stage: "interested", waiting: true });
    await low.scan();
    assert.deepStrictEqual([low.row().status, low.row().plan.length, low.chat.sends.length], ["watching", 0, 0]);
    assert.strictEqual(N.parseNurture({ chase_min_score: 40 }).chase_min_score, 40);
    assert.strictEqual(N.DEFAULT_NURTURE.chase_min_score, 60, "mặc định như min_score");
});
t("tin nhắc: khách mới nhắn một lượt \"1 set po\", page xin tên + SĐT (Devie Oblena) → vẫn chấm, chỉ tin nhắc; hỏi giá suông / im quá 24 giờ → không chấm như cũ", async () => {
    const one = () => [
        { id: "c1", kind: "customer", at: T("2026-12-20T07:30:00Z"), text: "1 set po" },
        { id: "s1", kind: "ai", at: T("2026-12-20T07:31:00Z"), text: "Sige po, 1 set ito 🍀 Pwede ko na po i-reserve para sa inyo — paki-send lang ang pangalan at phone number." },
    ];
    const s = setup({ noConv: true, nurture: { chase_minutes: [15, 120, 480], chase_min_score: 40 }, now: T("2026-12-20T07:47:00Z") });
    s.addConv("C1", one(), { name: "Devie Oblena" });
    s.ai.queue.classify.push({ ...SCORE_OK, score: 70, stage: "ordering", waiting: true });
    s.ai.queue.generate.push({ message: "Hi Devie 😊 I'm still waiting for your name and phone number so I can reserve your set 💛" });
    const r = await s.scan();
    assert.deepStrictEqual([r.scored, r.sent], [1, 1]);
    assert.deepStrictEqual(s.row().plan.map((x) => x.kind), ["chase", "chase", "chase"], "một lượt → chỉ tin nhắc, không chào tối / sáng dù 70 điểm");
    assert.strictEqual(s.row().customerTurns, 1);

    const ask = setup({ noConv: true, nurture: { chase_minutes: [15, 120], chase_min_score: 40 }, now: T("2026-12-20T07:47:00Z") });
    ask.addConv("C1", [{ id: "c1", kind: "customer", at: T("2026-12-20T07:30:00Z"), text: "How much po?" },
        { id: "s1", kind: "ai", at: T("2026-12-20T07:31:00Z"), text: "1 set NT$999. Is it for you or a gift?" }]);
    ask.ai.queue.classify.push({ ...SCORE_OK, score: 20, stage: "browsing", waiting: false });
    await ask.scan();
    assert.deepStrictEqual([ask.row().status, ask.row().plan.length, ask.chat.sends.length], ["watching", 0, 0]);

    const old = setup({ noConv: true, nurture: { chase_minutes: [15, 120], chase_min_score: 40 }, now: T("2026-12-22T09:00:00Z") });
    old.addConv("C1", one(), { adId: "AD1" });
    const r3 = await old.scan();
    assert.deepStrictEqual([r3.scored, old.row("C1"), old.chat.sends.length], [0, undefined, 0], "im quá 24 giờ → không nhắc, không chấm");
});
t("tin nhắc chờ thông tin: page không xin gì (waiting false) / khách trả lời / tắt chase_minutes → không nhắc", async () => {
    const s = setup({ nurture: { chase_minutes: [15, 120] }, now: T("2026-12-20T08:19:00Z") });
    s.ai.queue.classify.push({ ...SCORE_OK, waiting: false });
    await s.scan();
    assert.deepStrictEqual([s.row().plan[0].kind, s.chat.sends.length], ["night", 0]);

    const s2 = setup({ nurture: { chase_minutes: [15, 120] }, now: T("2026-12-20T08:19:00Z") });
    s2.ai.queue.classify.push({ ...SCORE_OK, waiting: true });
    s2.ai.queue.generate.push({ message: "Hi Eilreg 😊 still waiting for your building or a landmark 💛" });
    await s2.scan();
    assert.strictEqual(s2.chat.sends.length, 1);
    s2.convs.get("C1").messages.push({ id: "c3", kind: "customer", at: T("2026-12-20T08:40:00Z"), text: "Villa 12" });
    s2.setNow(T("2026-12-20T10:05:00Z"));
    await s2.scan();
    assert.strictEqual(s2.chat.sends.length, 1, "khách đã trả lời → tin nhắc thứ hai không gửi");

    const s3 = setup({ now: T("2026-12-20T08:19:00Z") });
    s3.ai.queue.classify.push({ ...SCORE_OK, waiting: true });
    const r3 = await s3.scan();
    assert.deepStrictEqual([r3.scored, s3.chat.sends.length], [0, 0], "không bật tin nhắc → vẫn chờ yên 90 phút mới chấm");
});
t("khách đến từ quảng cáo: tin sáng hôm sau nữa vẫn thử; Facebook từ chối vì ngoài khung → dừng hẳn", async () => {
    const s = setup({ conv: { adId: "AD1" } });
    await s.scan();
    s.setNow(T("2026-12-20T16:05:00Z")); await s.scan();
    s.setNow(T("2026-12-21T04:40:00Z")); await s.scan();
    s.chat.sendResult = { ok: false, error: "Pancake từ chối: (#10) This message is sent outside of allowed window (mã 10)" };
    s.setNow(T("2026-12-22T04:40:00Z")); await s.scan();
    assert.strictEqual(s.chat.sends.length, 3, "tin 3 có thử gửi");
    assert.strictEqual(s.row().status, "stopped");
    assert.strictEqual(s.row().steps[2].status, "failed");
});
t("chế độ thử: AI soạn, ghi vào danh sách, KHÔNG gửi", async () => {
    const s = setup({ mode: "shadow", now: T("2026-12-20T16:05:00Z") });
    const r = await s.scan();
    assert.strictEqual(r.shadow, 1);
    assert.strictEqual(s.chat.sends.length, 0);
    assert.strictEqual(s.row().steps[0].status, "shadow");
    assert.ok(s.row().steps[0].text.startsWith("Good evening"));
    // Page chưa có token page → cũng chỉ soạn.
    const s2 = setup({ canSend: false, now: T("2026-12-20T16:05:00Z") });
    await s2.scan();
    assert.strictEqual(s2.chat.sends.length, 0);
    assert.strictEqual(s2.row().steps[0].status, "shadow");
});
t("không chăm: điểm thấp / đã chốt đơn → không lập lịch, không gọi AI soạn", async () => {
    for (const sc of [{ ...SCORE_OK, score: 40 }, { ...SCORE_OK, stage: "ordered" }, { ...SCORE_OK, stage: "later" }]) {
        const s = setup({ now: T("2026-12-20T16:05:00Z") });
        s.ai.queue.classify.push(sc);
        await s.scan();
        assert.deepStrictEqual([s.row().status, s.row().plan.length, s.gens().length, s.chat.sends.length], ["watching", 0, 0, 0]);
    }
});
t("khách nhắn chưa ai trả lời / hội thoại đang chat dở → không chấm, không gửi", async () => {
    const s = setup({ now: T("2026-12-20T16:05:00Z") });
    s.convs.get("C1").messages.push({ id: "c3", kind: "customer", at: T("2026-12-20T15:30:00Z"), text: "ok po" });
    await s.scan();
    assert.strictEqual(s.ai.calls.length, 0);
    const s2 = setup({ now: T("2026-12-20T08:30:00Z") });                 // Sale nhắn 08:03 — chưa đủ 90 phút
    await s2.scan();
    assert.strictEqual(s2.ai.calls.length, 0);
});
t("khách trả lời rồi lại im → mốc mới: chấm lại, lịch mới, nhật ký tin cũ bỏ", async () => {
    const s = setup();
    await s.scan();
    s.setNow(T("2026-12-20T16:05:00Z")); await s.scan();
    assert.strictEqual(s.chat.sends.length, 1);
    const c = s.convs.get("C1");
    c.messages.push({ id: "c3", kind: "customer", at: T("2026-12-20T16:30:00Z"), text: "thank you po, good night" });
    c.messages.push({ id: "s3", kind: "human", at: T("2026-12-20T16:35:00Z"), text: "Good night dear" });
    s.setNow(T("2026-12-20T20:00:00Z")); await s.scan();
    const row = s.row();
    assert.deepStrictEqual([row.anchorId, row.steps.length], ["s3", 0]);
    assert.strictEqual(s.ai.calls.filter((x) => x.purpose === "classify").length, 2);
    // Lịch mới tính từ lúc im (22:05 Dubai) — khung tối đã qua → tin đầu là sáng mai.
    assert.strictEqual(row.plan[0].kind, "morning");
});
t("không gửi: Sale tạm dừng AI · tag tắt AI · AI đã lên đơn · đủ trần tuần · Sale bấm Dừng chăm", async () => {
    const at = T("2026-12-20T16:05:00Z");
    const s1 = setup({ now: at });
    await s1.store.pauseConversation("P1", "C1", at + 3600_000, "escalated");
    await s1.scan();
    assert.strictEqual(s1.chat.sends.length, 0);
    assert.ok(/tạm dừng/.test(s1.row().steps[0].detail));

    const s2 = setup({ now: at, conv: { tags: ["AI CHAT"] } });
    await s2.scan();
    assert.strictEqual(s2.chat.sends.length, 0);
    assert.ok(/tag/.test(s2.row().steps[0].detail));

    const s3 = setup({ now: at });
    s3.store.orders.set(1, { id: 1, pageId: "P1", conversationId: "C1", status: "created", posOrderId: "POS1", updatedAt: at - 3600_000 });
    await s3.scan();
    assert.strictEqual(s3.chat.sends.length, 0);
    assert.strictEqual(s3.row().status, "stopped");

    const s4 = setup({ now: at, nurture: { max_per_week: 1 } });
    s4.store.outbox.set("P1|C1|old#nurture1", { status: "sent", text: "hi", messageId: "X", at: at - 86_400_000 });
    await s4.scan();
    assert.strictEqual(s4.chat.sends.length, 0);
    assert.ok(/7 ngày/.test(s4.row().steps[0].detail));

    const s5 = setup();
    await s5.scan();
    const stopped = NR.setManualStop(s5.row(), true, "Thương");
    await s5.nurture.save(stopped);
    s5.setNow(at); s5.convs.get("C1").updatedAt = T("2026-12-20T12:00:00Z"); await s5.scan();
    assert.strictEqual(s5.chat.sends.length, 0);
    const resumed = NR.setManualStop(s5.row(), false, "Thương");
    assert.deepStrictEqual([resumed.manualStop, resumed.status], [false, "active"]);
});
t("câu AI soạn có số không có trong hồ sơ → viết lại một lần; vẫn sai → không gửi", async () => {
    const s = setup({ now: T("2026-12-20T16:05:00Z") });
    s.ai.queue.generate.push({ message: "Good evening dear! Only 99 AED left for you tonight 🌙" }, { message: "Good evening dear 🌙 How was your day?" });
    await s.scan();
    assert.strictEqual(s.chat.sends[0].text, "Good evening dear 🌙 How was your day?");
    assert.ok(s.gens()[1].system.includes("rejected"));
    const s2 = setup({ now: T("2026-12-20T16:05:00Z") });
    s2.ai.queue.generate.push({ message: "Only 99 AED tonight!" }, { message: "Only 88 AED tonight!" });
    await s2.scan();
    assert.strictEqual(s2.chat.sends.length, 0);
    assert.ok(/chưa đạt/.test(s2.row().steps[0].detail));
});
t("lỡ khung giờ (máy tắt) → ghi 'lỡ mốc', xét mốc sau; hội thoại im từ trước khi bật chăm → lịch từ bây giờ", async () => {
    const s = setup();
    await s.scan();
    s.setNow(T("2026-12-21T06:30:00Z"));                                   // lỡ cả tối 20/12 lẫn sáng 21/12
    await s.scan();
    assert.strictEqual(s.chat.sends.length, 0);
    assert.deepStrictEqual(s.row().steps.map((x) => [x.step, x.status]), [[1, "skipped"], [2, "skipped"]]);
    assert.ok(/lỡ mốc/.test(s.row().steps[0].detail));

    // Như khách Eilreg: im từ 20/12, tới 22/12 mới bật chăm → vẫn vào danh sách; tin tối 22/12 quá 24 giờ → Sale nhắn tay.
    const s2 = setup({ now: T("2026-12-22T10:00:00Z") });
    await s2.scan();
    assert.strictEqual(s2.row().plan[0].at, T("2026-12-22T16:00:00Z"));
    s2.setNow(T("2026-12-22T16:05:00Z")); await s2.scan();
    assert.strictEqual(s2.chat.sends.length, 0);
    assert.ok(/24 giờ/.test(s2.row().steps[0].detail));
});
t("page tắt chăm / AI tắt → không đọc Pancake; mỗi vòng chấm tối đa max_scores_per_scan hội thoại", async () => {
    const off = setup({ enabled: false });
    await off.scan();
    assert.strictEqual(off.chat.lists, 0);
    const s = setup({ nurture: { max_scores_per_scan: 1 } });
    s.addConv("C2", MSGS().map((m) => ({ ...m, id: `${m.id}b` })), { name: "Melanie" });
    let r = await s.scan();
    assert.strictEqual(r.scored, 1);
    r = await s.scan();
    assert.strictEqual(r.scored, 1, "vòng sau chấm nốt");
    assert.ok(s.row("C1") && s.row("C2"));
});
t("đỡ Pancake: hội thoại không có gì để chăm chỉ đọc một lần (tới khi có tin mới) · mỗi vòng đọc tối đa max_reads_per_scan", async () => {
    const memo = new Map();
    const s = setup({ memo, noConv: true });
    // Khách nhắn lần cuối 9 ngày trước, page nhắn hôm nay → quá lookback, không chăm.
    s.addConv("OLD", [{ id: "o1", kind: "customer", at: T("2026-12-11T07:00:00Z"), text: "price?" },
        { id: "o2", kind: "human", at: T("2026-12-20T07:00:00Z"), text: "Hi dear, still interested?" }]);
    await s.scan();
    await s.scan();
    assert.strictEqual(s.chat.fetches, 1, "vòng hai không đọc lại");
    assert.strictEqual(s.row("OLD"), undefined);
    s.convs.get("OLD").updatedAt = T("2026-12-20T07:30:00Z");               // có tin mới → đọc lại
    await s.scan();
    assert.strictEqual(s.chat.fetches, 2);

    const s2 = setup({ noConv: true, nurture: { max_reads_per_scan: 5 } });
    for (let i = 0; i < 7; i++) s2.addConv(`K${i}`, MSGS().map((m) => ({ ...m, id: `${m.id}-${i}` })));
    let r = await s2.scan();
    assert.deepStrictEqual([r.checked, s2.chat.fetches], [5, 5]);
    r = await s2.scan();
    assert.strictEqual(r.checked, 2, "vòng sau đọc nốt, không đọc lại hội thoại đã chấm");
    // Hết lượt chấm thì không đọc hội thoại mới.
    const s3 = setup({ noConv: true, nurture: { max_scores_per_scan: 2 } });
    for (let i = 0; i < 4; i++) s3.addConv(`K${i}`, MSGS().map((m) => ({ ...m, id: `${m.id}-${i}` })));
    await s3.scan();
    assert.strictEqual(s3.chat.fetches, 2);
});
t("khách chỉ hỏi một lần rồi im → không chấm, không vào danh sách; dòng cũ chưa đếm lượt → đọc lại, ẩn + thôi chăm", async () => {
    assert.strictEqual(N.customerTurns([{ kind: "customer" }, { kind: "customer" }, { kind: "human" }, { kind: "customer" }, { kind: "system" },
        { kind: "customer" }, { kind: "ai" }]), 2);
    assert.strictEqual(N.customerTurns([{ kind: "human" }, { kind: "customer" }, { kind: "customer" }, { kind: "other_bot" }]), 1);
    const once = () => [{ id: "q1", kind: "customer", at: T("2026-12-20T07:00:00Z"), text: "How much po?" },
        { id: "q2", kind: "customer", at: T("2026-12-20T07:00:20Z"), text: "magkano" },
        { id: "q3", kind: "human", at: T("2026-12-20T07:05:00Z"), text: "Hi dear, 1 set 149 AED, 2 sets 249 AED. Pay on delivery 💛" }];
    const s = setup({ noConv: true, memo: new Map() });
    s.addConv("ONCE", once());
    const r = await s.scan();
    assert.deepStrictEqual([r.scored, s.ai.calls.length, s.row("ONCE")], [0, 0, undefined]);
    await s.scan();
    assert.strictEqual(s.chat.fetches, 1, "nhớ, không đọc lại");

    // Dòng ghi trước bản này (chưa đếm lượt) của khách hỏi một lần, đang trong lịch chăm → đọc lại, ẩn, bỏ lịch.
    const s2 = setup({ noConv: true });
    s2.addConv("ONCE", once());
    const upd = T("2026-12-20T07:05:00Z");
    await s2.nurture.save({ pageId: "P1", conversationId: "ONCE", market: "AE", pageName: "B", customerName: "X", anchorId: "q3", anchorAt: upd,
        convUpdatedAt: upd, lastCustomerAt: T("2026-12-20T07:00:20Z"), fromAd: true, customerTurns: null, score: 61, stage: "interested", reason: "r",
        missing: null, language: "en", product: null, scoredAt: upd, plan: N.planSteps(upd + 90 * MIN, DUBAI, NS), steps: [], status: "active",
        stopReason: null, manualStop: false });
    await s2.scan();
    assert.deepStrictEqual([s2.row("ONCE").customerTurns, s2.row("ONCE").status, s2.row("ONCE").plan.length, s2.ai.calls.length], [1, "watching", 0, 0]);
    // Khách hai lượt: dòng cũ chưa đếm → đếm, giữ nguyên lịch.
    const s3 = setup();
    await s3.scan();
    const row = s3.row();
    await s3.nurture.save({ ...row, customerTurns: null });
    await s3.scan();
    assert.deepStrictEqual([s3.row().customerTurns, s3.row().status, s3.row().plan.length], [2, "active", 3]);
    assert.strictEqual(s3.ai.calls.length, 1, "không chấm lại");
});
t("Sale đã gửi tin xác nhận đơn ('Your order total is 149 AED…') → đã chốt: không chấm, không vào danh sách; dòng đang chăm → dừng, không gửi (Marnely, Aileen)", async () => {
    const PH = ["your order total is", "thank you for choosing and shopping with us"];
    const parsed = N.parseNurture({ ordered_phrases: PH });
    assert.deepStrictEqual(parsed.ordered_phrases, PH);
    const errs = []; N.parseNurture({ ordered_phrases: "x" }, NS, errs); assert.ok(errs.length === 1);
    const confirm = { id: "s9", kind: "human", at: T("2026-12-20T10:05:00Z"), text: "👉 Your order total is  149 AED. Your package is expected to arrive within 2–5 days ❤️" };
    assert.strictEqual(N.orderConfirmedBy([{ kind: "customer", text: "your order total is?" }], PH), null, "chữ của khách không tính");
    assert.strictEqual(N.orderConfirmedBy([confirm], PH), "your order total is");
    assert.strictEqual(N.orderConfirmedBy([confirm], []), null);
    const msgs = () => [...MSGS().filter((m) => m.at < confirm.at), confirm];
    const s = setup({ noConv: true, memo: new Map(), nurture: { ordered_phrases: PH } });
    s.addConv("C1", msgs());
    await s.scan();
    assert.deepStrictEqual([s.row(), s.ai.calls.length], [undefined, 0], "không chấm, không liệt kê");
    // dòng chấm trước bản này (AI chấm nhầm "đang chốt dở") → lượt quét đọc lại thì dừng; tới mốc cũng không gửi
    const s2 = setup({ nurture: { ordered_phrases: PH } });
    await s2.scan();
    assert.strictEqual(s2.row().status, "active");
    s2.convs.get("C1").messages.push({ ...confirm, at: T("2026-12-20T10:30:00Z") });
    s2.setNow(T("2026-12-20T16:05:00Z"));
    await s2.scan();
    assert.deepStrictEqual([s2.row().stage, s2.row().status, s2.row().plan.length, s2.chat.sends.length], ["ordered", "stopped", 0, 0], JSON.stringify(s2.row().steps));
    assert.ok(s2.row().stopReason.includes("Sale đã chốt đơn"));
    // lời nhắc chấm điểm: tin xác nhận đơn của shop = ordered
    assert.ok(N.buildScorePrompt({ pageName: "B", product: null, lines: [], localNow: "" }).system.includes("When the shop has sent an order confirmation"));
});
t("Sale gắn thẻ 'Đã gửi' (lên đơn, không nhắn xác nhận — Lyn Alfonso) → không chấm; dòng đang chăm dừng hẳn dù giờ cập nhật không đổi, không gửi", async () => {
    assert.deepStrictEqual(N.parseNurture({ ordered_tags: [" Đã gửi "] }).ordered_tags, ["Đã gửi"]);
    const errs = []; N.parseNurture({ ordered_tags: "Đã gửi" }, NS, errs); assert.ok(errs.length === 1);
    assert.deepStrictEqual(N.rowTagNames({ tags: [null, { id: 3, text: "Đã gửi" }, 7] }), ["Đã gửi"]);
    assert.strictEqual(N.orderedTagHit(["Mua hàng", "da gui"], ["Đã gửi"]), "da gui", "không dấu, không phân biệt hoa thường");
    assert.strictEqual(N.orderedTagHit(["Mua hàng"], ["Đã gửi"]), null, "thẻ 'Mua hàng' không tính");
    assert.strictEqual(N.orderedTagHit(["Đã gửi"], []), null);
    // hội thoại mới có thẻ → không đọc tin, không chấm, không liệt kê
    const s = setup({ noConv: true, nurture: { ordered_tags: ["Đã gửi"] } });
    s.addConv("C1", MSGS(), { tags: ["Đã gửi"] });
    await s.scan();
    assert.deepStrictEqual([s.row(), s.ai.calls.length, s.chat.fetches], [undefined, 0, 0]);
    // dòng đang chăm, Sale gắn thẻ sau (giờ cập nhật không đổi) → vòng quét kế dừng hẳn, không gửi
    const s2 = setup({ nurture: { ordered_tags: ["Đã gửi"] } });
    await s2.scan();
    assert.strictEqual(s2.row().status, "active");
    s2.convs.get("C1").info.tags = ["Đã gửi"];
    s2.setNow(T("2026-12-20T16:05:00Z"));                                   // mốc chào buổi tối
    await s2.scan();
    assert.deepStrictEqual([s2.row().stage, s2.row().status, s2.row().plan.length, s2.chat.sends.length], ["ordered", "stopped", 0, 0]);
    assert.ok(s2.row().stopReason.includes('thẻ "Đã gửi"'), s2.row().stopReason);
    // thẻ chỉ có trong bản đọc tin (danh sách trả thẻ dạng mã) → đọc tin vẫn soát thấy, dừng, không gửi
    const s3 = setup({ nurture: { ordered_tags: ["Đã gửi"] } });
    await s3.scan();
    const list = s3.chat.listRecentConversations.bind(s3.chat);
    s3.chat.listRecentConversations = async (...a) => (await list(...a)).map((r) => ({ ...r, tags: [3] }));
    s3.convs.get("C1").info.tags = ["Đã gửi"];
    s3.setNow(T("2026-12-20T16:05:00Z"));
    await s3.scan();
    assert.deepStrictEqual([s3.row().status, s3.chat.sends.length], ["stopped", 0], JSON.stringify(s3.row().steps));
});
t("khách đang chăm trôi khỏi danh sách hội thoại gần nhất (page nhiều khách — Marnely, Aileen) → tới mốc vẫn tìm đúng hội thoại theo giờ cập nhật (một lần gọi) và gửi; chưa tới mốc thì không gọi", async () => {
    const s = setup();
    await s.scan();
    assert.strictEqual(s.row().status, "active");
    s.chat.hidden.add("C1");
    s.setNow(T("2026-12-20T12:00:00Z"));                                    // chưa tới mốc tối
    await s.scan();
    assert.deepStrictEqual([s.chat.windows.length, s.chat.sends.length], [0, 0], "chưa tới mốc: không tìm, không gửi");
    s.setNow(T("2026-12-20T16:05:00Z"));                                    // 20:05 Dubai — mốc chào buổi tối
    await s.scan();
    assert.strictEqual(s.chat.windows.length, 1, "tìm theo khung ±1 phút quanh giờ cập nhật");
    assert.strictEqual(s.chat.sends.length, 1, JSON.stringify(s.row().steps));
    // dòng cần đọc lại (giờ cập nhật trống) dù chưa tới mốc → tìm theo giờ tin cuối lúc chấm
    const s2 = setup();
    await s2.scan();
    await s2.nurture.save({ ...s2.row(), convUpdatedAt: null });
    s2.chat.hidden.add("C1");
    s2.setNow(T("2026-12-20T12:00:00Z"));
    await s2.scan();
    assert.deepStrictEqual([s2.chat.windows.length, s2.row().convUpdatedAt !== null], [1, true]);
});
t("Sale xoá khách khỏi danh sách → không chấm lại tới khi hội thoại có tin mới", async () => {
    const s = setup();
    await s.scan();
    s.rows.clear();                                                          // nút xoá: xoá hẳn dòng …
    s.nurture.dismissed.set("P1|C1", T("2026-12-20T10:05:00Z"));            // … nhớ lúc xoá
    s.setNow(T("2026-12-20T16:05:00Z"));
    await s.scan();
    assert.deepStrictEqual([s.row(), s.chat.sends.length, s.ai.calls.length, s.chat.fetches], [undefined, 0, 1, 1]);
    const c = s.convs.get("C1");
    c.messages.push({ id: "c3", kind: "customer", at: T("2026-12-20T16:30:00Z"), text: "hello po" }, { id: "s3", kind: "human", at: T("2026-12-20T16:32:00Z"), text: "Hi dear 💛" });
    s.setNow(T("2026-12-20T20:00:00Z"));
    await s.scan();
    assert.strictEqual(s.row().anchorId, "s3", "có tin mới sau lúc xoá → xét lại");
});
t("emoji ở chỗ cắt không bị cắt đôi (DeepSeek 400 'hex escape'); tin chăm viết ngôn ngữ page đang dùng, không theo tiếng khách gõ", async () => {
    const TX = require(B + "text.js");
    assert.strictEqual(TX.truncate("ab😀cd", 4), "ab…");
    assert.strictEqual(TX.truncate("abc😀d", 4), "abc…");
    const long = "x".repeat(298) + "😀😀😀";
    const line = N.chatLines([{ id: "m", kind: "customer", at: T("2026-12-20T07:00:00Z"), text: long }], DUBAI)[0];
    assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(line), "không còn nửa emoji");
    // Khách gõ Taglish, AI chấm ra "tl" — page vẫn nhắn tiếng Anh.
    const s = setup({ now: T("2026-12-20T16:05:00Z") });
    s.ai.queue.classify.push({ ...SCORE_OK, language: "tl" });
    await s.scan();
    assert.ok(s.gens()[0].system.includes("ONLY in English"), s.gens()[0].system.slice(0, 400));
    // Bot đã trả lời khách bằng tiếng Indonesia → tin chăm theo.
    const s2 = setup({ now: T("2026-12-20T16:05:00Z") });
    await s2.store.saveConversationState({ ...(await s2.store.getConversationState("P1", "C1") || {}), pageId: "P1", conversationId: "C1", language: "id" });
    await s2.scan();
    assert.ok(/ONLY in (Indonesian|Bahasa|id)/.test(s2.gens()[0].system));
});
t("đang có job trả lời giữ khoá hội thoại → chưa gửi, vòng sau gửi (còn trong khung giờ)", async () => {
    const s = setup({ now: T("2026-12-20T16:05:00Z") });
    s.nurture.locked = true;
    await s.scan();
    assert.strictEqual(s.chat.sends.length, 0);
    assert.strictEqual(s.row().steps.length, 0);
    s.nurture.locked = false;
    s.setNow(T("2026-12-20T16:15:00Z"));
    await s.scan();
    assert.strictEqual(s.chat.sends.length, 1);
});

t("Gửi ngay: soạn không gửi, không chào theo buổi; gửi đúng chữ Sale sửa dù page đang Thử; không gửi đúp; mốc tự động kế bên bị bỏ", async () => {
    const s = setup({ mode: "shadow", now: T("2026-12-20T10:00:00Z") });
    await s.scan();
    s.ai.queue.generate.push({ message: "Good morning Eilreg! Still thinking of the May set?" }, { message: "Hi Eilreg 😊 Could you share your building name so I can send your May set?" });
    const d = await NR.draftManual(s.deps, "P1", "C1");
    assert.ok(d.ok && d.text.startsWith("Hi Eilreg") && !N.DAYPART_RE.test(d.text), JSON.stringify(d));
    const g = s.gens();
    assert.ok(g[g.length - 1].system.includes("time-of-day greeting") && !JSON.stringify(g[g.length - 1].messages).includes("Customer's local time"));
    assert.strictEqual(s.chat.sends.length, 0, "soạn thì chưa gửi");
    const r = await NR.sendManual(s.deps, "P1", "C1", "  Hi Eilreg, sửa lại  ", "sale1");
    assert.ok(r.ok, JSON.stringify(r));
    assert.deepStrictEqual(s.chat.sends.map((x) => x.text), ["Hi Eilreg, sửa lại"]);
    assert.ok(!(await NR.sendManual(s.deps, "P1", "C1", "Hi Eilreg, sửa lại", "sale1")).ok);
    assert.strictEqual(s.chat.sends.length, 1, "bấm lại không gửi đúp");
    const last = s.row().steps.slice(-1)[0];
    assert.deepStrictEqual([last.kind, last.status], ["now", "sent"]);
    // Tin gửi tay không thành "mốc" mới; 20:00 Dubai còn trong 6 giờ → bỏ.
    const scored = s.ai.calls.filter((c) => c.purpose === "classify").length;
    s.setNow(T("2026-12-20T15:50:00Z")); s.deps.pages = async () => [...s.store.pages.values()].map((p) => ({ ...p, settings: { nurture: { enabled: true, mode: "live" } } }));
    await s.scan(); s.setNow(T("2026-12-20T16:00:00Z")); 
    s.rows.get("P1|C1").steps.find((x) => x.kind === "now").at = T("2026-12-20T15:00:00Z");
    await s.scan();
    assert.strictEqual(s.ai.calls.filter((c) => c.purpose === "classify").length, scored, "không chấm lại");
    assert.strictEqual(s.chat.sends.length, 1);
    assert.ok(s.row().steps.some((x) => x.kind === "night" && x.status === "skipped" && /gửi tay/.test(x.detail)));
});
t("soạn tin chăm: theo thứ tiếng shop đang nhắn với khách, không theo tiếng quen của nước", async () => {
    const s = setup(); s.settings.market_language.AE = "zh"; await s.scan();
    s.ai.queue.generate.push({ message: "Hi Eilreg 😊 Could you share your building name?" });
    assert.ok((await NR.draftManual(s.deps, "P1", "C1")).ok);
    assert.ok(s.gens().slice(-1)[0].system.includes("ONLY in English"));
});
t("Gửi ngay: khách vừa nhắn, thẻ tắt AI, quá khung, page chưa gửi thật, đang khoá → không gửi, nói lý do", async () => {
    const mk = async (f, o = {}) => { const s = setup(o); await s.scan(); await f(s); const r = await NR.sendManual(s.deps, "P1", "C1", "Hi", "x"); assert.strictEqual(s.chat.sends.length, 0); assert.ok(!r.ok); return r.error; };
    assert.match(await mk((s) => s.convs.get("C1").messages.push({ id: "c9", kind: "customer", at: T("2026-12-20T09:59:00Z"), text: "hello" })), /Khách vừa nhắn/);
    assert.match(await mk((s) => { s.convs.get("C1").info.tags = ["AI CHAT"]; }), /thẻ/);
    assert.match(await mk((s) => s.setNow(T("2026-12-22T10:00:00Z"))), /quá khung/);
    assert.match(await mk(() => {}, { canSend: false }), /gửi thật/);
    assert.match(await mk((s) => { s.nurture.locked = true; }), /đang xử lý/);
    assert.match(await mk((s) => s.convs.get("C1").messages.push({ id: "c9", kind: "customer", at: T("2026-12-20T08:10:00Z"), text: "stop messaging me" }, { id: "s9", kind: "human", at: T("2026-12-20T08:11:00Z"), text: "ok" })), /đừng nhắn/);
});

(async () => {
    for (const [name, fn] of tests) {
        try { await fn(); ok++; console.log(`  ✓ ${name}`); } catch (e) { console.error(`  ✗ ${name}\n    ${e && e.stack || e}`); process.exitCode = 1; }
    }
    console.log(`ai-chatbot-nurture: ${ok}/${tests.length} pass`);
})();
