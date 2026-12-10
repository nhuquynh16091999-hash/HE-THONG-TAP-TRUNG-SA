// node bot_session.test.js   (không gọi mạng — Telegram và kho của bot là bản giả)
// Kết nối Telegram của bot: nhớ nhóm bot đang ở, chỉ nghe lệnh ở nhóm đã chọn cho một nước, nút bấm, /phutrach,
// nhóm đổi mã, token hỏng. NHÓM CHUNG (01/12/2026): một nhóm nhận số của mọi nước.
process.env.TALPHA_MARKET_OVERRIDES_FILE = process.env.TALPHA_MARKET_OVERRIDES_FILE || "./_no_market_overrides.json";
const assert = require("assert");
const realTg = require("./telegram");
const { plainText, toHtml } = require("./tg_text");

let ok = 0;
const t = async (name, fn) => {
    try { await fn(); ok++; }
    catch (e) { console.error(`✗ ${name}`); throw e; }
};
const stub = (rel, exports) => { const id = require.resolve(rel); require.cache[id] = { id, filename: id, loaded: true, exports }; };

// ── Telegram giả ──
const api = { sent: [], answers: [], chats: {}, getMeError: null, sendError: null, polling: 0, commands: null, commandChats: [], clearedChats: [] };
stub("./telegram", {
    ...realTg,
    getMe: async () => { if (api.getMeError) throw api.getMeError; return { id: "777", username: "talpha_report_bot", name: "TALPHA" }; },
    getChat: async (token, id) => {
        const c = api.chats[String(id)];
        if (!c) throw new realTg.TelegramError("Telegram từ chối getChat: Bad Request: chat not found", { code: 400, description: "Bad Request: chat not found" });
        return { id: String(id), name: c.name, type: "supergroup", members: c.members };
    },
    sendToGroup: async (token, groupId, text, opts) => { if (api.sendError) throw api.sendError; api.sent.push({ groupId: String(groupId), text, buttons: opts.buttons }); return 1; },
    answerCallback: async (token, id, text) => { api.answers.push({ id, text }); },
    setCommands: async (token, commands, chatId) => { api.commands = commands; api.commandChats.push(chatId == null ? "*" : String(chatId)); },
    clearCommands: async (token, chatId) => { api.clearedChats.push(String(chatId)); },
    startPolling: () => { api.polling++; return { stop() { api.polling--; } }; },
});

// ── Kho giả (bộ nhớ) ──
const mem = { state: {}, groups: {}, token: "tok-A", saleChat: "" };
const clone = (v) => JSON.parse(JSON.stringify(v));
stub("./bot_store", {
    getStore: () => ({
        loadState: () => clone(mem.state),
        markState: (mut) => { mut(mem.state); return clone(mem.state); },
        readGroup: (m) => (mem.groups[m] ? { ...mem.groups[m] } : null),
        saveGroup: (m, g, method) => { mem.groups[m] = { id: String(g.id), name: g.name, method }; },
        removeGroup: (m) => { delete mem.groups[m]; },
        getToken: () => mem.token,
        getSaleChat: () => mem.saleChat,
        refreshToken: async () => mem.token,
    }),
});

const session = require("./bot_session");
const ran = [];
const refreshed = [];
const digestPressed = [];
session.enableServiceMode(async (text, sender, m, hooks = {}) => {
    if (ran.some((r) => r.text === text && r.m === m) && hooks.onDuplicate) hooks.onDuplicate();
    ran.push({ text, sender, m, opts: hooks });
    return true;
}, (m, messageId, sender, data) => { refreshed.push({ m, messageId, sender, data }); return { answer: data === "the:nuoc:TW" ? "⏳ Đang lấy số — tin đổi sau vài giây." : "", done: Promise.resolve() }; },
// Nút dưới tin theo mốc của nhóm thứ hai → bot_digest.js (nhận NHÓM, không phải mã nước).
(group, messageId, sender, data) => { digestPressed.push({ group: String(group.id), messageId, sender, data }); return { answer: data === "the:nuoc:JP" ? "⏳ Đang lấy số — tin đổi sau vài giây." : "", done: Promise.resolve() }; });

const now = () => Math.floor(Date.now() / 1000);
const TW = { id: -1001111, title: "ADS + VẬN ĐƠN TAIWAN", type: "supergroup" };
const OTHER = { id: -1002222, title: "COD đối tác", type: "supergroup" };
const from = { id: 5551234567, first_name: "Thương" };
const message = (chat, text, extra = {}) => ({ message: { chat, text, date: now(), from, ...extra } });
const reset = () => { api.sent.length = 0; api.answers.length = 0; ran.length = 0; };

(async () => {
    await t("kết nối: đọc token ở kho, hỏi tên bot, bật bộ nghe; chưa gán nhóm nào thì KHÔNG đặt menu lệnh ở đâu cả", async () => {
        await session.connect();
        assert.ok(session.isLoggedIn());
        assert.strictEqual(session.botName(), "@talpha_report_bot");
        assert.strictEqual(api.polling, 1);
        await new Promise((r) => setImmediate(r));
        assert.deepStrictEqual(api.commandChats, [], "bot dùng chung với bot báo Sale: không đặt menu chung cho mọi nhóm");
        assert.strictEqual(session.tokenFingerprint(), session.fingerprint("tok-A"));
        assert.ok(!session.tokenFingerprint().includes("tok"), "dấu vân tay không lộ token");
    });

    await t("bot được thêm vào nhóm → nhớ nhóm; trang lấy danh sách này để chọn (Telegram không cho hỏi 'tôi ở nhóm nào')", async () => {
        api.chats = { "-1001111": { name: TW.title, members: 6 }, "-1002222": { name: OTHER.title, members: 30 } };
        await session.handleUpdate({ my_chat_member: { chat: TW, new_chat_member: { status: "member" } } });
        await session.handleUpdate(message(OTHER, "chào cả nhà"));          // tin thường ở nhóm khác cũng đủ để biết nhóm
        assert.deepStrictEqual(await session.listGroups(), [
            { id: "-1001111", name: "ADS + VẬN ĐƠN TAIWAN", members: 6 }, { id: "-1002222", name: "COD đối tác", members: 30 }]);
    });

    await t("nhóm CHƯA chọn cho nước nào: /baocao thì im (không lộ số); /start chỉ trả tên + mã nhóm", async () => {
        reset();
        await session.handleUpdate(message(OTHER, "/baocao"));
        assert.strictEqual(ran.length, 0);
        assert.strictEqual(api.sent.length, 0);
        await session.handleUpdate(message(OTHER, "/start"));
        assert.strictEqual(api.sent.length, 1);
        const reply = plainText(api.sent[0].text);
        assert.ok(reply.includes("COD đối tác") && reply.includes("-1002222") && reply.includes("Khoá kết nối → Telegram"), reply);
        assert.ok(!/\d{1,3}(\.\d{3})+đ/.test(reply), "không kèm con số nào");
        assert.strictEqual(ran.length, 0);
    });

    await t("nhóm đã chọn cho Đài: lệnh gõ chạy cho ĐÚNG nước của nhóm; @tên-bot được gỡ; gọi bot khác thì bỏ", async () => {
        mem.groups.TW = { id: "-1001111", name: TW.title, method: "trang" };
        session.loadGroups();
        session.loadGroups();           // gọi lại nhiều lần (mỗi vòng bot) không đặt menu lần nữa
        await new Promise((r) => setImmediate(r));
        assert.deepStrictEqual(api.commandChats, ["-1001111"], "menu lệnh chỉ đặt cho nhóm đã gán nước — nhóm Sale / nhóm khác không hiện /baocao");
        assert.ok(api.commands.some(([c]) => c === "baocao") && api.commands.every(([c]) => /^[a-z0-9_]{1,32}$/.test(c)), "tên lệnh Telegram: chữ thường không dấu");
        reset();
        await session.handleUpdate(message(TW, "/baocao homqua"));
        await session.handleUpdate(message(TW, "/vandon@Talpha_Report_Bot"));
        await session.handleUpdate(message(TW, "/baocao@some_other_bot"));
        await session.handleUpdate(message(TW, "số hôm nay bao nhiêu"));
        assert.deepStrictEqual(ran.map((r) => [r.text, r.m, r.sender]), [["/baocao homqua", "TW", "Thương"], ["/vandon", "TW", "Thương"]]);
    });

    await t("lệnh gõ lúc bot tắt (tới tay muộn hơn 2 phút): không trả lời muộn", async () => {
        reset();
        await session.handleUpdate(message(TW, "/baocao", { date: now() - 600 }));
        assert.strictEqual(ran.length, 0);
    });

    await t("bấm nút dưới tin = gõ lệnh đó trong nhóm; người bấm thấy báo ngay", async () => {
        reset();
        await session.handleUpdate({ callback_query: { id: "cb1", data: "/baocao homqua", from, message: { chat: TW } } });
        assert.deepStrictEqual(ran.map((r) => [r.text, r.m]), [["/baocao homqua", "TW"]]);
        assert.ok(ran[0].sender.includes("bấm nút"));
        assert.deepStrictEqual(api.answers, [{ id: "cb1", text: "⏳ Đang lấy số…" }]);
        // Người thứ hai bấm cùng nút ngay sau: lệnh lặp bị bỏ — báo cho người bấm biết xem tin bên dưới.
        await session.handleUpdate({ callback_query: { id: "cb2", data: "/baocao homqua", from, message: { chat: TW } } });
        assert.ok(api.answers[1].text.includes("Vừa có người bấm"));
        // Nút ở nhóm không gắn nước nào (nhóm vừa bị bỏ chọn): không chạy gì.
        await session.handleUpdate({ callback_query: { id: "cb3", data: "/baocao", from, message: { chat: OTHER } } });
        assert.strictEqual(ran.length, 2);
        assert.ok(api.answers[2].text.includes("chưa được chọn"));
    });

    await t("nút dưới tin ngày (màn tổng · thị trường · nút nhỏ · lật trang): chuyển thẳng cho bot_card.js đổi MÀN của chính tin đó — không đi qua bộ lệnh, không gửi tin nào", async () => {
        reset();
        await session.handleUpdate({ callback_query: { id: "cb9", data: "the:nuoc:TW", from, message: { chat: TW, message_id: 4321 } } });
        assert.deepStrictEqual(refreshed, [{ m: "TW", messageId: 4321, sender: "Thương", data: "the:nuoc:TW" }]);
        assert.deepStrictEqual(api.answers, [{ id: "cb9", text: "⏳ Đang lấy số — tin đổi sau vài giây." }]);
        for (const [id, data] of [["cb9b", "the:xem:vandon:TW"], ["cb9c", "the:trang:1:TW:vandon"], ["cb9d", "the:tong:vandon"]]) {
            await session.handleUpdate({ callback_query: { id, data, from, message: { chat: TW, message_id: 4321 } } });
        }
        assert.deepStrictEqual(refreshed.slice(1).map((r) => r.data), ["the:xem:vandon:TW", "the:trang:1:TW:vandon", "the:tong:vandon"]);
        assert.strictEqual(api.answers.length, 4, "nút nào cũng được trả lời (tắt vòng xoay trên nút)");
        assert.deepStrictEqual([ran.length, api.sent.length], [0, 0]);
        refreshed.length = 0;
        // Nút ở nhóm chưa chọn nhận báo cáo: không làm gì.
        await session.handleUpdate({ callback_query: { id: "cb10", data: "the:tong:ads", from, message: { chat: OTHER, message_id: 1 } } });
        assert.ok(refreshed.length === 0 && api.answers[4].text.includes("chưa được chọn"));
    });

    await t("/phutrach: người gõ nhận nhắc tên thật trong tin vận đơn của nước đó; '/phutrach bo' thôi", async () => {
        reset();
        await session.handleUpdate(message(TW, "/phutrach"));
        assert.deepStrictEqual(mem.state.phuTrach, { TW: { ten: "Thương", uid: "5551234567" } });
        assert.ok(toHtml(api.sent[0].text).includes('<a href="tg://user?id=5551234567">@Thương</a>'));
        assert.deepStrictEqual(require("./bot_config").ownerOf("TW"), { ten: "Thương", uid: "5551234567" });
        await session.handleUpdate(message(TW, "/phutrach bo"));
        assert.deepStrictEqual(mem.state.phuTrach, {});
        assert.strictEqual(ran.length, 0, "/phutrach không đi qua bộ lệnh báo cáo");
    });

    await t("gửi tin: vào đúng mã nhóm, kèm nút bấm", async () => {
        reset();
        const buttons = require("./bot_config").buttonsFor("ads", "TW");
        assert.strictEqual(await session.sendOne("tin", session.groupOf("TW"), { buttons }), 1);
        assert.strictEqual(api.sent[0].groupId, "-1001111");
        assert.deepStrictEqual(api.sent[0].buttons.flat().map((b) => [b.text, b.data]), [["📊 Báo cáo hôm nay ⬇️", "/baocao"]], "tin chi tiết (tin rời): một nút đưa tin ngày xuống cuối nhóm");
        // Nút của TIN NGÀY (bot_config.js → cardButtons). Tầng TỔNG: hai màn tổng + mỗi thị trường một nút.
        const { cardButtons, MARKET_CODES, ALL_MARKETS } = require("./bot_config");
        const top = cardButtons(ALL_MARKETS, { view: "vandon", markets: MARKET_CODES });
        assert.deepStrictEqual(top[0].map((b) => [b.text, b.data]), [["📊 Ads tổng", "the:tong:ads"], ["● 📦 Vận đơn tổng", "the:tong:vandon"]]);
        assert.deepStrictEqual(top.slice(1).flat().map((b) => b.data), MARKET_CODES.map((c) => `the:nuoc:${c}`));
        assert.ok(top.slice(1).every((row) => row.length <= 3) && top.flat().some((b) => b.text === "🇦🇪 UAE LDP"));
        // Tầng MỘT THỊ TRƯỜNG: ⬅️ Tổng + các nút nhỏ (● = màn đang mở, kèm số khách / số camp), lật trang khi màn dài.
        const tw = cardButtons("TW", { view: "tong", soCamp: 5, viec: 3, dotTien: 2, markets: MARKET_CODES });
        assert.deepStrictEqual(tw.map((row) => row.map((b) => b.text)), [["⬅️ Tổng", "● 📊 Tổng quan", "📦 Vận đơn · 3"], ["📋 Camp · 5", "🔥 Đốt tiền · 2", "📅 Hôm qua"]]);
        assert.deepStrictEqual(tw.flat().map((b) => b.data), ["the:tong:ads", "the:xem:tong:TW", "the:xem:vandon:TW", "the:xem:camp:TW", "the:xem:dottien:TW", "the:xem:homqua:TW"]);
        const ael = cardButtons("AEL", { view: "vandon", page: 1, pages: 3, markets: MARKET_CODES });
        assert.deepStrictEqual(ael[0].map((b) => [b.text, b.data]), [["◀ Trước", "the:trang:0:AEL:vandon"], ["Trang 2/3", "the:trang:1:AEL:vandon"], ["Sau ▶", "the:trang:2:AEL:vandon"]]);
        assert.ok(cardButtons("JP", { markets: MARKET_CODES }).flat().some((b) => b.data === "the:xem:page:JP"), "nước có số theo page thêm nút ⏰");
        assert.ok(!cardButtons("TW", { markets: ["TW"] }).flat().some((b) => b.data.startsWith("the:tong")), "nhóm một nước: không có tầng tổng, không nút ⬅️ Tổng");
        assert.ok([top, tw, ael].flat(2).every((b) => b.data.startsWith("the:") && Buffer.byteLength(b.data) <= 64), "nút của tin ngày không gửi tin riêng; vừa khung 64 byte của Telegram");
        assert.ok(![top, tw, ael].flat(2).some((b) => /Cập nhật/.test(b.text)), "không có nút Cập nhật — số tự cập nhật theo giờ");
    });

    await t("Telegram nâng nhóm thành siêu nhóm (mã đổi): nhóm đã chọn + danh sách đã gặp chuyển sang mã mới", async () => {
        session.migrateGroup("-1001111", "-1009999");
        assert.strictEqual(mem.groups.TW.id, "-1009999");
        assert.strictEqual(session.marketOfChat("-1009999"), "TW");
        assert.ok(mem.state.tgNhom["-1009999"] && !mem.state.tgNhom["-1001111"]);
        session.migrateGroup("-1009999", "-1001111");
    });

    await t("bot bị gỡ khỏi nhóm / mã nhóm Zalo cũ còn trong kho: soát với Telegram rồi bỏ", async () => {
        mem.groups.SG = { id: "7700112233445566", name: "ADS + VẬN ĐƠN SGP (Zalo)", method: "trang" };
        session.loadGroups();
        assert.deepStrictEqual(await session.pruneStaleGroups(), ["SG"]);
        assert.strictEqual(mem.groups.SG, undefined);
        assert.ok(mem.groups.TW, "nhóm Telegram còn vào được thì giữ");
        await session.handleUpdate({ my_chat_member: { chat: OTHER, new_chat_member: { status: "kicked" } } });
        assert.deepStrictEqual((await session.listGroups()).map((g) => g.id), ["-1001111"]);
    });

    // ── NHÓM CHUNG: "gộp lại thành 1 nhóm chung cho tất cả các thị trường, thêm nút chọn thị trường" (Sỹ Anh 01/12/2026) ──
    await t("nhóm chung: mọi nước nhận tin ở MỘT nhóm (một thẻ); lệnh ghi tên nước chạy cho nước đó, thiếu tên nước thì báo cho bộ lệnh", async () => {
        const ALL = { id: -1003333, title: "BÁO CÁO CHUNG", type: "supergroup" };
        const codes = require("./bot_config").MARKET_CODES;
        api.chats["-1003333"] = { name: ALL.title, members: 9 };
        const own = mem.groups.TW;
        delete mem.groups.TW;
        mem.groups.ALL = { id: "-1003333", name: ALL.title, method: "trang" };
        api.commandChats.length = 0;
        session.loadGroups();
        await new Promise((r) => setImmediate(r));
        assert.deepStrictEqual(session.marketsOfChat("-1003333"), codes, "nước nào không có nhóm riêng thì nhận tin ở nhóm chung");
        assert.deepStrictEqual(session.boards().map((b) => [b.key, b.group.name, b.markets]), [["-1003333", ALL.title, codes]], "một bảng → một thẻ ngày cho cả nhóm");
        assert.strictEqual(session.getSharedGroup().id, "-1003333");
        assert.deepStrictEqual(api.commandChats, ["-1003333"], "menu lệnh đặt đúng MỘT lần cho nhóm chung");
        reset(); refreshed.length = 0;
        // Nút dưới tin ở nhóm chung: đi thẳng tới bot_card.js (nước / màn / trang nằm trong chữ của nút).
        await session.handleUpdate({ callback_query: { id: "s1", data: "the:nuoc:JP", from, message: { chat: ALL, message_id: 77 } } });
        assert.deepStrictEqual(refreshed.map((r) => [r.messageId, r.data]), [[77, "the:nuoc:JP"]]);
        // Lệnh ghi tên nước (mã, tên đầy đủ, có dấu / không dấu): như gõ ở nhóm riêng của nước đó — tên nước được gỡ khỏi lệnh.
        await session.handleUpdate(message(ALL, "/vandon tw"));
        await session.handleUpdate(message(ALL, "/baocao homqua việt nam"));
        await session.handleUpdate(message(ALL, "/baocao uae ldp Lộc"));
        assert.deepStrictEqual(ran.map((r) => [r.text, r.m, r.opts.chung, r.opts.rieng]), [["/vandon", "TW", undefined, true], ["/baocao homqua", "VN", undefined, true], ["/baocao Lộc", "AEL", undefined, true]]);
        // "/baocao tw": tên nước được tách, cờ `rieng` báo cho bộ lệnh trả số riêng của Đài (không đụng tin ngày).
        await session.handleUpdate(message(ALL, "/baocao tw"));
        assert.deepStrictEqual([ran[3].text, ran[3].m, ran[3].opts.rieng], ["/baocao", "TW", true]);
        // Thiếu tên nước: bộ lệnh nhận cờ `chung` (bot_commands.js: /baocao trần đưa tin ngày xuống cuối, lệnh khác nhắc ghi tên nước).
        reset();
        await session.handleUpdate(message(ALL, "/baocao"));
        await session.handleUpdate({ callback_query: { id: "s2", data: "/baocao", from, message: { chat: ALL } } });
        assert.deepStrictEqual(ran.map((r) => [r.opts.chung, r.opts.rieng]), [[codes, undefined], [codes, undefined]]);
        // /phutrach: nhắc tên trong tin vận đơn là theo TỪNG nước.
        reset();
        await session.handleUpdate(message(ALL, "/phutrach"));
        assert.ok(plainText(api.sent[0].text).includes("thêm tên thị trường sau lệnh, ví dụ /phutrach tw") && api.sent[0].groupId === "-1003333", plainText(api.sent[0].text));
        await session.handleUpdate(message(ALL, "/phutrach sg"));
        assert.deepStrictEqual(mem.state.phuTrach.SG, { ten: "Thương", uid: "5551234567" });
        assert.strictEqual(ran.length, 0);
        delete mem.state.phuTrach.SG;
        // Nước có nhóm riêng thì nhận tin ở nhóm riêng, các nước còn lại vẫn ở nhóm chung.
        mem.groups.TW = own;
        session.loadGroups();
        assert.deepStrictEqual([session.marketsOfChat("-1001111"), session.marketsOfChat("-1003333").includes("TW"), session.boards().length], [["TW"], false, 2]);
        // Telegram nâng nhóm chung thành siêu nhóm: chỉ dòng chung đổi mã — không sinh ra dòng riêng cho từng nước.
        api.chats["-1004444"] = api.chats["-1003333"];
        session.migrateGroup("-1003333", "-1004444");
        assert.deepStrictEqual([mem.groups.ALL.id, Object.keys(mem.groups).sort()], ["-1004444", ["ALL", "TW"]]);
        // Bot bị gỡ khỏi nhóm chung: bỏ dòng chung, các nước thôi nhận tin (Đài còn nhóm riêng).
        assert.deepStrictEqual(session.pruneGroups([{ id: "-1001111" }]), ["tất cả thị trường"]);
        assert.deepStrictEqual([Object.keys(mem.groups), Object.keys(session.getMarketGroups()), session.getSharedGroup()], [["TW"], ["TW"], null]);
        delete api.chats["-1003333"]; delete api.chats["-1004444"];
        session.forgetChat("-1004444");
    });

    // ── NHÓM TIN THEO MỐC (Sỹ Anh 10/12/2026: "tạo 1 nhóm mới để làm nơi gửi báo cáo vào, tách riêng với nhóm cũ") ──
    await t("nhóm tin theo mốc: dòng RIÊNG của kho — không thành nhóm của nước nào (không tin ngày, không menu lệnh, bot không nghe lệnh GÕ ở đó); nút dưới tin báo cáo đi về bot_digest.js; nhóm đổi mã / bot bị gỡ thì theo", async () => {
        const DIGEST = { id: -1005555, title: "BÁO CÁO 3 TIN", type: "supergroup" };
        api.chats["-1005555"] = { name: DIGEST.title, members: 3 };
        const before = { boards: session.boards().map((b) => [b.key, b.markets]), markets: Object.keys(session.getMarketGroups()) };
        assert.strictEqual(session.getDigestGroup(), null, "chưa chọn thì không có nhóm tin theo mốc");
        mem.groups.MOC = { id: "-1005555", name: DIGEST.title, method: "trang" };
        api.commandChats.length = 0;
        session.loadGroups();
        await new Promise((r) => setImmediate(r));
        assert.deepStrictEqual([session.getDigestGroup().id, session.getDigestGroup().name], ["-1005555", DIGEST.title]);
        assert.deepStrictEqual({ boards: session.boards().map((b) => [b.key, b.markets]), markets: Object.keys(session.getMarketGroups()) }, before, "bảng tin ngày + nhóm từng nước không đổi");
        assert.deepStrictEqual([session.marketsOfChat("-1005555"), session.marketOfChat("-1005555")], [[], null]);
        assert.ok(!api.commandChats.includes("-1005555"), "không đặt menu lệnh ở nhóm này");
        // Gõ lệnh trong nhóm này: không chạy lệnh, không lộ số.
        reset(); refreshed.length = 0;
        await session.handleUpdate(message(DIGEST, "/baocao"));
        await session.handleUpdate(message(DIGEST, "/vandon tw"));
        assert.deepStrictEqual([ran.length, refreshed.length, api.sent.length, digestPressed.length], [0, 0, 0, 0]);
        // Bấm nút dưới tin báo cáo ("ở chỗ này làm thêm các nút như giao diện cũ"): chuyển cho bot_digest.js đổi màn CHÍNH tin đó —
        // không đi qua bộ lệnh, không đụng tin ngày của nhóm chung, không gửi tin nào; nút nào cũng được trả lời.
        await session.handleUpdate({ callback_query: { id: "d1", data: "the:nuoc:JP", from, message: { chat: DIGEST, message_id: 5 } } });
        await session.handleUpdate({ callback_query: { id: "d2", data: "the:tong:ads", from, message: { chat: DIGEST, message_id: 5 } } });
        assert.deepStrictEqual(digestPressed, [{ group: "-1005555", messageId: 5, sender: "Thương", data: "the:nuoc:JP" }, { group: "-1005555", messageId: 5, sender: "Thương", data: "the:tong:ads" }]);
        assert.deepStrictEqual(api.answers, [{ id: "d1", text: "⏳ Đang lấy số — tin đổi sau vài giây." }, { id: "d2", text: "" }]);
        // Nút kiểu lệnh ("/baocao" — nút của tin rời ở nhóm chung) lạc sang nhóm này: chỉ tắt vòng xoay, không chạy lệnh.
        await session.handleUpdate({ callback_query: { id: "d3", data: "/baocao", from, message: { chat: DIGEST, message_id: 5 } } });
        assert.deepStrictEqual([ran.length, refreshed.length, api.sent.length, digestPressed.length, api.answers.length], [0, 0, 0, 2, 3]);
        digestPressed.length = 0;
        // Trang thấy nhóm này trong danh sách để chọn (kể cả khi chưa từng gặp trong danh sách đã nhớ).
        session.forgetChat("-1005555");
        assert.ok((await session.listGroups()).some((g) => g.id === "-1005555" && g.name === DIGEST.title));
        // Telegram nâng nhóm thành siêu nhóm: dòng MOC đổi mã, các dòng khác đứng yên.
        api.chats["-1006666"] = api.chats["-1005555"];
        session.migrateGroup("-1005555", "-1006666");
        assert.deepStrictEqual([mem.groups.MOC.id, session.getDigestGroup().id, Object.keys(session.getMarketGroups())], ["-1006666", "-1006666", before.markets]);
        // Bot bị gỡ khỏi nhóm này: bỏ đúng dòng đó — nhóm nhận tin ngày giữ nguyên.
        const stillIn = [...new Set(Object.values(session.getMarketGroups()).map((g) => String(g.id)))].map((id) => ({ id }));
        assert.deepStrictEqual(session.pruneGroups(stillIn), ["tin theo mốc"]);
        assert.deepStrictEqual([mem.groups.MOC, session.getDigestGroup(), Object.keys(session.getMarketGroups())], [undefined, null, before.markets]);
        delete api.chats["-1005555"]; delete api.chats["-1006666"];
        session.forgetChat("-1006666");
    });

    await t("token bị thu hồi lúc gửi: bỏ kết nối, tắt bộ nghe, ghi lỗi để trang hiện băng đỏ", async () => {
        api.sendError = new realTg.TelegramError("Telegram từ chối sendMessage: Unauthorized", { code: 401, description: "Unauthorized" });
        await assert.rejects(() => session.sendOne("tin", session.groupOf("TW")), /Unauthorized/);
        assert.ok(!session.isLoggedIn());
        assert.strictEqual(api.polling, 0);
        assert.strictEqual(session.getLoginProblem().needsToken, true);
        // Trang nhập token mới → kết nối lại được, lỗi tự hết.
        api.sendError = null; mem.token = "tok-B";
        await session.connect();
        assert.strictEqual(session.getLoginProblem(), null);
        assert.strictEqual(session.tokenFingerprint(), session.fingerprint("tok-B"));
        assert.strictEqual(api.polling, 1);
    });

    await t("chưa nhập token: lỗi nói rõ nhập ở đâu, không lặp kết nối", async () => {
        session.resetSession();
        mem.token = "";
        api.getMeError = new realTg.TelegramError("chưa có Bot Token Telegram — nhập ở /admin → Khoá kết nối → Telegram", { code: 0, noToken: true });
        await assert.rejects(() => session.connect(), /Khoá kết nối → Telegram/);
        assert.strictEqual(session.tokenFingerprint(), "", "khớp dấu vân tay rỗng của trang → bot_control không thử lại mỗi 3 giây");
        assert.strictEqual(session.getLoginProblem().needsToken, true);
    });

    await t("dùng chung bot báo Sale: nhóm Sale của AI Chatbot tự vào danh sách nhóm (không tự gán nước); nhóm thôi nhận tin thì gỡ menu", async () => {
        session.resetSession();
        api.getMeError = null; mem.token = "tok-A"; mem.saleChat = "-5550001";
        api.chats["-5550001"] = { name: "AI báo Sale", members: 4 };
        api.commandChats.length = 0;
        await session.connect();
        await new Promise((r) => setImmediate(r));
        const groups = await session.listGroups();
        assert.ok(groups.some((g) => g.id === "-5550001" && g.name === "AI báo Sale"), JSON.stringify(groups));
        assert.strictEqual(session.marketOfChat("-5550001"), null, "nhóm Sale không tự thành nhóm của nước nào");
        assert.ok(!api.commandChats.includes("-5550001") && !api.commandChats.includes("*"), "nhóm Sale không có menu lệnh báo cáo");
        // Kết nối lại → đặt lại menu cho các nhóm đang gán; nhóm vừa bỏ gán thì gỡ menu.
        const assigned = Object.values(session.getMarketGroups()).map((g) => String(g.id));
        assert.deepStrictEqual([...api.commandChats].sort(), [...assigned].sort());
        const gone = assigned[0], code = session.marketOfChat(gone);
        delete mem.groups[code];
        session.loadGroups();
        await new Promise((r) => setImmediate(r));
        assert.ok(api.clearedChats.includes(gone), "nhóm thôi nhận tin: gỡ menu lệnh");
        // Mã nhóm Sale trỏ vào chat riêng / nhóm bot không vào được → bỏ qua, không làm hỏng kết nối.
        session.resetSession(); mem.saleChat = "-999";
        await session.connect();
        await new Promise((r) => setImmediate(r));
        assert.ok(session.isLoggedIn());
    });

    console.log(`bot_session.test.js: ${ok}/${ok} PASS`);
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
