// node bot_session.test.js   (không gọi mạng — Telegram và kho của bot là bản giả)
// Kết nối Telegram của bot: nhớ nhóm bot đang ở, chỉ nghe lệnh ở nhóm đã chọn cho một nước, nút bấm, /phutrach,
// nhóm đổi mã, token hỏng.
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
session.enableServiceMode(async (text, sender, m, hooks = {}) => {
    if (ran.some((r) => r.text === text && r.m === m) && hooks.onDuplicate) hooks.onDuplicate();
    ran.push({ text, sender, m });
    return true;
}, (m, messageId, sender, data) => { refreshed.push({ m, messageId, sender, data }); return { answer: data === "the:capnhat" ? "⏳ Đang lấy số mới nhất — thẻ đổi sau vài giây." : "", done: Promise.resolve() }; });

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

    await t("nút dưới thẻ ngày (cập nhật · đổi mục · lật trang): sửa CHÍNH thẻ đó, không đi qua bộ lệnh nên không gửi tin nào", async () => {
        reset();
        await session.handleUpdate({ callback_query: { id: "cb9", data: "the:capnhat", from, message: { chat: TW, message_id: 4321 } } });
        assert.deepStrictEqual(refreshed, [{ m: "TW", messageId: 4321, sender: "Thương", data: "the:capnhat" }]);
        assert.deepStrictEqual(api.answers, [{ id: "cb9", text: "⏳ Đang lấy số mới nhất — thẻ đổi sau vài giây." }]);
        await session.handleUpdate({ callback_query: { id: "cb9b", data: "the:xem:khach", from, message: { chat: TW, message_id: 4321 } } });
        await session.handleUpdate({ callback_query: { id: "cb9c", data: "the:trang:1", from, message: { chat: TW, message_id: 4321 } } });
        assert.deepStrictEqual(refreshed.slice(1).map((r) => r.data), ["the:xem:khach", "the:trang:1"]);
        assert.strictEqual(api.answers.length, 3, "nút nào cũng được trả lời (tắt vòng xoay trên nút)");
        refreshed.length = 1;
        assert.strictEqual(ran.length, 0);
        assert.strictEqual(api.sent.length, 0);
        // Nút cập nhật ở nhóm không gắn nước nào: không làm gì.
        await session.handleUpdate({ callback_query: { id: "cb10", data: "the:capnhat", from, message: { chat: OTHER, message_id: 1 } } });
        assert.strictEqual(refreshed.length, 1);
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
        assert.deepStrictEqual(api.sent[0].buttons.flat().map((b) => b.data), ["/baocao"], "tin chi tiết: một nút đưa thẻ hôm nay xuống cuối nhóm");
        // Nút của THẺ NGÀY: cập nhật tại chỗ + các phần dài lấy theo yêu cầu.
        const { cardButtons } = require("./bot_config");
        assert.deepStrictEqual(cardButtons("TW", { soCamp: 5, viec: 3 }).map((row) => row.map((b) => b.data)),
            [["the:capnhat"], ["the:xem:tong", "the:xem:camp", "the:xem:khach"], ["the:xem:homqua", "the:xem:dottien"]]);
        assert.ok(cardButtons("TW").flat().every((b) => b.data.startsWith("the:")), "không nút nào của thẻ gửi tin riêng");
        assert.deepStrictEqual(cardButtons("TW", { view: "khach", page: 1, pages: 3 })[1].map((b) => [b.text, b.data]), [["◀ Trước", "the:trang:0"], ["Trang 2/3", "the:trang:1"], ["Sau ▶", "the:trang:2"]]);
        assert.ok(cardButtons("JP").flat().some((b) => b.data === "the:xem:page"), "nước có số theo page thêm mục ⏰");
        assert.ok(cardButtons("JP").flat().every((b) => Buffer.byteLength(b.data) <= 64));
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
