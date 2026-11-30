// node telegram.test.js   (không gọi mạng — fetch giả đóng vai máy chủ Telegram)
// Gửi / nghe qua Bot API: chia tin + nút bấm, bị giới hạn tốc độ, nhóm đổi mã, HTML bị từ chối, token hỏng.
const assert = require("assert");
const tg = require("./telegram");
const { B, C, plainText } = require("./tg_text");

let ok = 0;
const t = async (name, fn) => {
    try { await fn(); ok++; }
    catch (e) { console.error(`✗ ${name}`); throw e; }
};

const TOKEN = "123456:SECRET-TOKEN";
const okRes = (result) => ({ ok: true, status: 200, json: async () => ({ ok: true, result }) });
const errRes = (code, description, parameters) => ({ ok: false, status: code, json: async () => ({ ok: false, error_code: code, description, ...(parameters ? { parameters } : {}) }) });

/** fetch giả: handler(method, body, lần gọi thứ mấy) → câu trả lời; ghi lại mọi lượt gọi. */
function fakeApi(handler) {
    const calls = [];
    const fetchFn = async (url, init) => {
        const method = url.split("/").pop();
        assert.ok(url.startsWith(`https://api.telegram.org/bot${TOKEN}/`), "gọi sai địa chỉ");
        const body = JSON.parse(init.body);
        calls.push({ method, body });
        return handler(method, body, calls.length);
    };
    return { calls, opts: { fetchFn }, wait: async () => {} };
}

(async () => {
    await t("gửi một tin: HTML, tắt xem trước link, nút bấm thành inline_keyboard", async () => {
        const api = fakeApi(() => okRes({ message_id: 1 }));
        const n = await tg.sendToGroup(TOKEN, "-1001111", `${B("ADS")} · ${C("0912345359")}`, {
            buttons: [[{ text: "🔄 Cập nhật", data: "/baocao" }, { text: "📅 Hôm qua", data: "/baocao homqua" }]], opts: api.opts, wait: api.wait,
        });
        assert.strictEqual(n, 1);
        const { method, body } = api.calls[0];
        assert.strictEqual(method, "sendMessage");
        assert.strictEqual(body.chat_id, "-1001111");
        assert.strictEqual(body.parse_mode, "HTML");
        assert.strictEqual(body.text, "<b>ADS</b> · <code>0912345359</code>");
        assert.deepStrictEqual(body.link_preview_options, { is_disabled: true });
        assert.deepStrictEqual(body.reply_markup, { inline_keyboard: [[{ text: "🔄 Cập nhật", callback_data: "/baocao" }, { text: "📅 Hôm qua", callback_data: "/baocao homqua" }]] });
    });

    await t("tin dài: chia nhiều tin, nút bấm CHỈ gắn ở tin cuối", async () => {
        const api = fakeApi(() => okRes({}));
        const text = Array.from({ length: 60 }, (_, i) => `${B(`Khách ${i}`)}\n${"y".repeat(150)}`).join("\n\n");
        const n = await tg.sendToGroup(TOKEN, "-1", text, { buttons: [[{ text: "🔄", data: "/vandon" }]], opts: api.opts, wait: api.wait });
        assert.ok(n >= 3);
        assert.strictEqual(api.calls.length, n);
        assert.ok(api.calls.slice(0, -1).every((c) => c.body.reply_markup === undefined));
        assert.ok(api.calls[n - 1].body.reply_markup);
        assert.ok(api.calls.every((c) => c.body.text.length <= 4096));
    });

    await t("bị giới hạn tốc độ (429): đợi đúng số giây Telegram bảo rồi gửi lại, không mất tin", async () => {
        const waits = [];
        const api = fakeApi((m, b, n) => (n === 1 ? errRes(429, "Too Many Requests: retry after 7", { retry_after: 7 }) : okRes({})));
        await tg.sendToGroup(TOKEN, "-1", "tin", { opts: api.opts, wait: async (ms) => { waits.push(ms); } });
        assert.strictEqual(api.calls.length, 2);
        assert.strictEqual(waits[0], 7500);
    });

    await t("nhóm được nâng thành siêu nhóm (mã nhóm đổi): báo mã mới rồi gửi tiếp vào mã mới", async () => {
        let migrated = null;
        const api = fakeApi((m, b) => (b.chat_id === "-5" ? errRes(400, "Bad Request: group chat was upgraded to a supergroup chat", { migrate_to_chat_id: -1009 }) : okRes({})));
        const n = await tg.sendToGroup(TOKEN, "-5", "tin", { opts: api.opts, wait: api.wait, onMigrate: async (id) => { migrated = id; } });
        assert.strictEqual(n, 1);
        assert.strictEqual(migrated, "-1009");
        assert.strictEqual(api.calls[1].body.chat_id, "-1009");
    });

    await t("Telegram chê HTML: gửi lại chữ trơn — mất định dạng còn hơn mất tin", async () => {
        const api = fakeApi((m, b) => (b.parse_mode ? errRes(400, "Bad Request: can't parse entities: Unsupported start tag") : okRes({})));
        await tg.sendToGroup(TOKEN, "-1", `${B("ADS")} x`, { opts: api.opts, wait: api.wait });
        assert.strictEqual(api.calls.length, 2);
        assert.strictEqual(api.calls[1].body.parse_mode, undefined);
        assert.strictEqual(api.calls[1].body.text, "ADS x");
    });

    await t("lỗi mạng: thử lại; lỗi không bao giờ kèm Bot Token (lỗi của fetch có thể chứa URL)", async () => {
        let n = 0;
        const fetchFn = async (url) => { n++; throw new Error(`fetch failed ${url}`); };
        let err;
        try { await tg.sendToGroup(TOKEN, "-1", "tin", { opts: { fetchFn }, wait: async () => {} }); } catch (e) { err = e; }
        assert.strictEqual(n, 3, "1 lần + thử lại 2 lần");
        assert.ok(err.network && !err.message.includes("SECRET-TOKEN"), err.message);
        assert.ok(err.message.includes("***"));
    });

    await t("hết giờ chờ: KHÔNG gửi lại (Telegram có thể đã nhận — gửi lại là trùng tin)", async () => {
        let n = 0;
        const fetchFn = (url, init) => new Promise((_, reject) => { n++; init.signal.addEventListener("abort", () => reject(new Error("aborted"))); });
        let err;
        try { await tg.sendToGroup(TOKEN, "-1", "tin", { opts: { fetchFn, timeoutMs: 20 }, wait: async () => {} }); } catch (e) { err = e; }
        assert.strictEqual(n, 1);
        assert.ok(err.timeout);
    });

    await t("phân loại lỗi: token hỏng · bot không còn ở nhóm · mã nhóm không phải của Telegram", async () => {
        const call = async (res) => { try { await tg.callApi(TOKEN, "getChat", {}, { fetchFn: async () => res }); } catch (e) { return e; } };
        assert.ok(tg.isAuthError(await call(errRes(401, "Unauthorized"))));
        assert.ok(tg.isChatGone(await call(errRes(403, "Forbidden: bot was kicked from the supergroup chat"))));
        assert.ok(tg.isChatGone(await call(errRes(400, "Bad Request: chat not found"))), "mã nhóm Zalo cũ rơi vào đây");
        assert.ok(!tg.isChatGone(await call(errRes(400, "Bad Request: message is too long"))));
        let noToken;
        try { await tg.callApi("", "getMe"); } catch (e) { noToken = e; }
        assert.ok(tg.isAuthError(noToken) && noToken.message.includes("Khoá kết nối → Telegram"));
    });

    await t("getMe / getChat: tên bot, tên nhóm + số người", async () => {
        const api = fakeApi((m) => (m === "getMe" ? okRes({ id: 777, username: "talpha_report_bot", first_name: "TALPHA" })
            : m === "getChat" ? okRes({ id: -1001111, title: "ADS + VẬN ĐƠN TAIWAN", type: "supergroup" }) : okRes(6)));
        assert.deepStrictEqual(await tg.getMe(TOKEN, api.opts), { id: "777", username: "talpha_report_bot", name: "TALPHA" });
        assert.deepStrictEqual(await tg.getChat(TOKEN, "-1001111", api.opts), { id: "-1001111", name: "ADS + VẬN ĐƠN TAIWAN", type: "supergroup", members: 6 });
    });

    await t("nghe việc: xử lý lần lượt, lượt sau xin từ việc kế tiếp (không nhận lại việc cũ), dừng được", async () => {
        const seen = [];
        let poller;
        const api = fakeApi((m, b, n) => {
            if (n === 1) return okRes([{ update_id: 10, message: { text: "/baocao" } }, { update_id: 11, message: { text: "/vandon" } }]);
            setTimeout(() => poller.stop(), 0);
            return okRes([]);
        });
        await new Promise((resolve) => {
            poller = tg.startPolling({ token: TOKEN, opts: api.opts, pollSeconds: 0, idleGapMs: 5,
                onUpdate: async (u) => { seen.push(u.message.text); if (u.update_id === 10) throw new Error("hỏng một việc"); } });
            setTimeout(resolve, 60);
        });
        assert.deepStrictEqual(seen, ["/baocao", "/vandon"], "hỏng một việc không làm rơi việc sau");
        assert.strictEqual(api.calls[0].body.offset, 0);
        assert.strictEqual(api.calls[1].body.offset, 12);
        assert.deepStrictEqual(api.calls[0].body.allowed_updates, ["message", "callback_query", "my_chat_member"]);
    });

    await t("nghe việc: Telegram trả rỗng ngay lập tức thì nghỉ giữa hai lượt — không quay vòng không nghỉ", async () => {
        const api = fakeApi(() => okRes([]));
        const poller = tg.startPolling({ token: TOKEN, opts: api.opts, pollSeconds: 0, idleGapMs: 20, onUpdate: async () => {} });
        await new Promise((r) => setTimeout(r, 110));
        poller.stop();
        assert.ok(api.calls.length >= 2 && api.calls.length <= 8, `${api.calls.length} lượt trong 110ms`);
    });

    await t("nghe việc: token bị thu hồi → báo một lần rồi DỪNG, không gọi dồn dập", async () => {
        let lost = 0;
        const api = fakeApi(() => errRes(401, "Unauthorized"));
        tg.startPolling({ token: TOKEN, opts: api.opts, pollSeconds: 0, onUpdate: async () => {}, onAuthLost: () => { lost++; } });
        await new Promise((r) => setTimeout(r, 40));
        assert.strictEqual(lost, 1);
        assert.strictEqual(api.calls.length, 1);
    });

    await t("nghe việc: kết nối giữ sẵn bị Telegram đóng (đứt ngay một lần) → hỏi lại liền, KHÔNG nghỉ, KHÔNG ghi log", async () => {
        const logs = [], times = [];
        let n = 0;
        const fetchFn = async () => {
            n++; times.push(Date.now());
            if (n === 2) throw Object.assign(new TypeError("fetch failed"), { cause: { code: "UND_ERR_SOCKET" } });
            if (n === 1) return okRes([{ update_id: 5, message: { text: "/baocao" } }]);
            return new Promise((r) => setTimeout(() => r(okRes([])), 30));
        };
        const poller = tg.startPolling({ token: TOKEN, opts: { fetchFn }, idleGapMs: 5, onUpdate: async () => {}, log: (...a) => logs.push(a.join(" ")) });
        await new Promise((r) => setTimeout(r, 60));
        poller.stop();
        assert.ok(n >= 3, `${n} lượt`);
        assert.ok(times[2] - times[1] < 1000, "lượt thứ ba đi ngay sau lượt đứt, không chờ 5 giây");
        assert.deepStrictEqual(logs, []);
    });

    await t("nghe việc: mất mạng thật (đứt liên tiếp) → lùi dần; lỗi kèm mã tầng dưới, không lộ token, lặp lại chỉ ghi một dòng", async () => {
        const logs = [];
        let n = 0;
        const fetchFn = async (url, init) => {
            n++;
            if (n === 1) assert.strictEqual(JSON.parse(init.body).timeout, 50);
            if (n <= 5) throw Object.assign(new TypeError(`fetch failed ${url}`), { cause: { code: "ECONNRESET" } });
            return okRes([]);
        };
        const realSetTimeout = global.setTimeout;
        global.setTimeout = (fn, ms, ...a) => realSetTimeout(fn, Math.min(ms, 5), ...a);      // khỏi chờ 5 → 10 → 20 giây lùi dần
        let poller;
        try {
            poller = tg.startPolling({ token: TOKEN, opts: { fetchFn }, idleGapMs: 5, onUpdate: async () => {}, log: (...a) => logs.push(a.join(" ")) });
            await new Promise((r) => realSetTimeout(r, 80));
        } finally { if (poller) poller.stop(); global.setTimeout = realSetTimeout; }
        assert.ok(n >= 6, `${n} lượt`);
        assert.strictEqual(logs.length, 1, "năm lần đứt liên tiếp chỉ ghi một dòng: " + logs.join(" | "));
        assert.ok(logs[0].includes("ECONNRESET") && !logs[0].includes("SECRET"), logs[0]);
    });

    await t("thẻ ngày — sửa tại chỗ: đúng tin, kèm nút; nội dung y như cũ không phải lỗi; tin đã bị xoá thì báo để gửi thẻ mới", async () => {
        const api = fakeApi(() => okRes({}));
        const r = await tg.editMessage(TOKEN, "-1", 321, `${B("THẺ")} mới`, { buttons: [[{ text: "🔄 Cập nhật mới nhất", data: "the:capnhat" }]], opts: api.opts, wait: api.wait });
        assert.deepStrictEqual(r, { unchanged: false });
        assert.strictEqual(api.calls[0].method, "editMessageText");
        assert.deepStrictEqual([api.calls[0].body.chat_id, api.calls[0].body.message_id, api.calls[0].body.text, api.calls[0].body.parse_mode], ["-1", 321, "<b>THẺ</b> mới", "HTML"]);
        assert.deepStrictEqual(api.calls[0].body.reply_markup, { inline_keyboard: [[{ text: "🔄 Cập nhật mới nhất", callback_data: "the:capnhat" }]] });
        const same = fakeApi(() => errRes(400, "Bad Request: message is not modified: specified new message content and reply markup are exactly the same"));
        assert.deepStrictEqual(await tg.editMessage(TOKEN, "-1", 321, "y", { opts: same.opts, wait: same.wait }), { unchanged: true });
        const gone = fakeApi(() => errRes(400, "Bad Request: message to edit not found"));
        let err;
        try { await tg.editMessage(TOKEN, "-1", 321, "y", { opts: gone.opts, wait: gone.wait }); } catch (e) { err = e; }
        assert.ok(tg.isMessageGone(err));
        assert.ok(!tg.isMessageGone(new tg.TelegramError("x", { code: 400, description: "Bad Request: chat not found" })));
    });

    await t("thẻ ngày — bị giới hạn tốc độ khi sửa thì đợi rồi sửa lại; xoá tin / gỡ nút hỏng thì thôi, không ném lỗi", async () => {
        const waits = [];
        const api = fakeApi((m, b, n) => (n === 1 ? errRes(429, "Too Many Requests: retry after 3", { retry_after: 3 }) : okRes({})));
        await tg.editMessage(TOKEN, "-1", 5, "x", { opts: api.opts, wait: async (ms) => { waits.push(ms); } });
        assert.deepStrictEqual([api.calls.length, waits[0]], [2, 3500]);
        const del = fakeApi((m) => (m === "deleteMessage" ? errRes(400, "Bad Request: message can't be deleted") : okRes(true)));
        assert.strictEqual(await tg.deleteMessage(TOKEN, "-1", 5, del.opts), false);
        assert.strictEqual(await tg.clearButtons(TOKEN, "-1", 5, del.opts), true);
        assert.deepStrictEqual(del.calls[1].body, { chat_id: "-1", message_id: 5, reply_markup: { inline_keyboard: [] } });
    });

    await t("nút bấm: dữ liệu nút không vượt 64 byte của Telegram", () => {
        const kb = tg.keyboard([[{ text: "x", data: "/".padEnd(100, "a") }]]);
        assert.strictEqual(kb.inline_keyboard[0][0].callback_data.length, 64);
        assert.strictEqual(tg.keyboard([]), undefined);
        assert.strictEqual(plainText(B("x")), "x");
    });

    await t("menu lệnh: đặt RIÊNG cho một nhóm (scope chat, mã nhóm dạng số) — bot dùng chung với bot báo Sale nên không đặt chung", async () => {
        const api = fakeApi(() => okRes(true));
        await tg.setCommands(TOKEN, [["baocao", "Thẻ hôm nay"]], "-1001111", api.opts);
        await tg.clearCommands(TOKEN, "-1001111", api.opts);
        assert.deepStrictEqual(api.calls.map((c) => c.method), ["setMyCommands", "deleteMyCommands"]);
        assert.deepStrictEqual(api.calls[0].body, { commands: [{ command: "baocao", description: "Thẻ hôm nay" }], scope: { type: "chat", chat_id: -1001111 } });
        assert.deepStrictEqual(api.calls[1].body, { scope: { type: "chat", chat_id: -1001111 } });
    });

    console.log(`telegram.test.js: ${ok}/${ok} PASS`);
})().catch((e) => { console.error(e); process.exit(1); });
