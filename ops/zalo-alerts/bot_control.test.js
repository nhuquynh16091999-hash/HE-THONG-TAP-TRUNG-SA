// node bot_control.test.js   (không gọi mạng)
// Điều khiển bot từ trang /admin → Khoá kết nối → Telegram: bot nhặt yêu cầu, làm, ghi kết quả + trạng thái.
// Kết nối Telegram, kho và dashboard đều là bản giả — kiểm luồng, không gọi Telegram thật.
const assert = require("assert");
const { createControl, testMessage, CONTROL_PATH } = require("./bot_control");
const { plainText, toHtml } = require("./tg_text");

let ok = 0;
const t = async (name, fn) => {
    try { await fn(); ok++; }
    catch (e) { console.error(`✗ ${name}`); throw e; }
};

const GROUPS = [{ id: "-1001111", name: "ADS + VẬN ĐƠN TAIWAN", members: 6 }, { id: "-1002222", name: "TEST BOT", members: 2 }];

function harness({ requests = [], groups = GROUPS, token = "tok-A", pageToken = "tok-A", badToken = false, flushOk = true, chosen = {}, digestError = "" } = {}) {
    const queue = [...requests];
    const posts = [], sent = [], saved = [], removed = [], introduced = [], digests = [];
    const state = { marketGroups: { ...chosen }, connected: !badToken && !!token, token, pageToken, reset: 0, woke: 0, pageManaged: false, problem: null };
    const fp = (x) => (x ? `fp:${x}` : "");
    const session = {
        isLoggedIn: () => state.connected,
        botName: () => (state.connected ? "@talpha_report_bot" : null),
        getMarketGroups: () => Object.fromEntries(Object.entries(state.marketGroups).filter(([m]) => m !== "ALL" && m !== "MOC")),
        getSharedGroup: () => state.marketGroups.ALL || null,       // dòng "ALL" của kho = nhóm chung
        getDigestGroup: () => state.marketGroups.MOC || null,       // dòng "MOC" của kho = nhóm tin theo mốc (nhóm thứ hai)
        getLoginProblem: () => state.problem,
        tokenFingerprint: () => fp(state.token),
        connect: async () => {
            state.token = state.pageToken;                       // connect() đọc lại token đang lưu trên trang
            if (!state.token) { state.connected = false; throw new Error("chưa có Bot Token Telegram"); }
            if (badToken) { state.connected = false; throw new Error("Telegram từ chối getMe: Unauthorized"); }
            state.connected = true;
            return {};
        },
        listGroups: async () => { if (!state.connected) throw new Error("chưa kết nối"); return groups; },
        loadGroups: () => {
            for (const x of saved) if (!removed.includes(x.market)) state.marketGroups[x.market] = x.group;
            for (const m of removed) delete state.marketGroups[m];
        },
        markPageManaged: () => { state.pageManaged = true; },
        markIntroduced: (id) => { introduced.push(id); },
        pruneGroups: (list) => {
            const ids = new Set(list.map((g) => g.id));
            const dropped = Object.keys(state.marketGroups).filter((m) => !ids.has(state.marketGroups[m].id));
            for (const m of dropped) delete state.marketGroups[m];
            return dropped;
        },
        enqueue: (fn) => fn(),
        sendOne: async (text, group) => { sent.push({ text, group }); return 1; },
        resetSession: () => { state.reset++; state.connected = false; },
        wakeUp: () => { state.woke++; },
    };
    const store = {
        flush: async () => flushOk,
        saveGroup: (market, group, method) => { saved.push({ market, group, method }); },
        removeGroup: (market) => { removed.push(market); },
    };
    const http = {
        get: async (path) => { assert.strictEqual(path, `${CONTROL_PATH}?claim=1`); return { request: queue.shift() || null, token_fp: fp(state.pageToken) }; },
        post: async (path, body) => { assert.strictEqual(path, CONTROL_PATH); posts.push(body); return { ok: true }; },
    };
    const control = createControl({
        session, http, store, log: () => {}, markets: ["TW", "SG"], marketInfo: { TW: { ten: "Đài Loan", flag: "🇹🇼" } },
        now: () => new Date("2026-11-30T09:30:00Z"),
        digestSlots: ["08:00", "13:30", "22:00"],
        sendDigest: async (group) => { if (digestError) throw new Error(digestError); digests.push(group); },
    });
    const finishes = () => posts.filter((p) => p.finish).map((p) => p.finish);
    const statuses = () => posts.filter((p) => p.status).map((p) => p.status);
    return { control, state, posts, sent, saved, removed, introduced, digests, finishes, statuses };
}

(async () => {
    await t("không có yêu cầu, token không đổi: không làm gì", async () => {
        const h = harness();
        assert.strictEqual(await h.control.pollOnce(), null);
        assert.strictEqual(h.posts.length, 0);
        assert.strictEqual(h.state.reset, 0, "token như cũ thì không kết nối lại");
    });

    await t("kết nối lại (pair): đọc token trên trang, báo tên bot + nhóm bot đang ở, đánh thức bot", async () => {
        const h = harness({ requests: [{ id: 1, action: "pair", payload: {} }] });
        const r = await h.control.pollOnce();
        assert.ok(r.ok, r.result);
        assert.strictEqual(h.state.reset, 1);
        const done = h.statuses().find((s) => s.pairing && s.pairing.stage === "done");
        assert.ok(done && done.logged_in === true && done.account_name === "@talpha_report_bot");
        assert.deepStrictEqual(done.groups, GROUPS);
        assert.ok(done.pairing.message.includes("@talpha_report_bot") && done.pairing.message.includes("2 nhóm"), done.pairing.message);
        assert.strictEqual(done.last_error, null);
        assert.strictEqual(h.state.woke, 1);
        assert.deepStrictEqual(h.finishes(), [{ id: 1, ok: true, result: "Đã kết nối bot @talpha_report_bot · bot đang ở 2 nhóm" }]);
    });

    await t("trang vừa đổi Bot Token: bot tự kết nối lại ngay lượt nhặt kế tiếp, không cần ai bấm", async () => {
        const h = harness({ token: "tok-A", pageToken: "tok-B" });
        assert.strictEqual(await h.control.pollOnce(), null, "không có yêu cầu nào — nhưng token đã đổi");
        assert.strictEqual(h.state.reset, 1);
        assert.strictEqual(h.state.token, "tok-B");
        assert.ok(h.statuses().some((s) => s.pairing && s.pairing.stage === "done"));
        // Lượt sau: dấu vân tay đã khớp → không kết nối lại nữa.
        await h.control.pollOnce();
        assert.strictEqual(h.state.reset, 1);
    });

    await t("token mới hỏng: không lặp kết nối mỗi 3 giây, trang thấy danh sách nhóm trống", async () => {
        const h = harness({ token: "tok-A", pageToken: "tok-B", badToken: true });
        await h.control.pollOnce();
        await h.control.pollOnce();
        assert.strictEqual(h.state.reset, 1, "token hỏng chỉ thử một lần cho tới khi trang đổi token khác");
        assert.deepStrictEqual(h.statuses().pop().groups, []);
        assert.strictEqual(h.statuses().pop().logged_in, false);
    });

    await t("kết nối lại: bỏ nhóm đã chọn mà bot không còn ở trong (mã nhóm Zalo cũ, bot bị gỡ khỏi nhóm)", async () => {
        const h = harness({ requests: [{ id: 2, action: "pair", payload: {} }], chosen: { TW: { id: "9999", name: "nhóm Zalo cũ" } } });
        const r = await h.control.pollOnce();
        assert.ok(r.ok && r.result.includes("bỏ nhóm của TW"), r.result);
        assert.deepStrictEqual(h.state.marketGroups, {});
    });

    await t("chọn nhóm: ghi nhóm của nước (mã nhóm Telegram là số ÂM), nạp lại, báo nhóm mới", async () => {
        const h = harness({ requests: [{ id: 3, action: "set_group", payload: { market: "TW", group_id: "-1001111" } }] });
        const r = await h.control.pollOnce();
        assert.ok(r.ok, r.result);
        assert.deepStrictEqual(h.saved, [{ market: "TW", group: GROUPS[0], method: "trang" }]);
        assert.ok(h.state.pageManaged, "chọn trên trang → nhóm do trang quản lý");
        assert.deepStrictEqual(h.introduced, ["-1001111"], "không tự nhắn giới thiệu vào nhóm vừa chọn");
        assert.deepStrictEqual(h.statuses().pop().market_groups, { TW: { id: "-1001111", name: "ADS + VẬN ĐƠN TAIWAN" } });
        assert.strictEqual(h.sent.length, 0);
    });

    await t("bỏ chọn nhóm (trống): xoá nhóm của nước, không gửi gì", async () => {
        const h = harness({ requests: [{ id: 4, action: "set_group", payload: { market: "TW", group_id: "" } }], chosen: { TW: GROUPS[0] } });
        const r = await h.control.pollOnce();
        assert.ok(r.ok, r.result);
        assert.deepStrictEqual(h.removed, ["TW"]);
        assert.deepStrictEqual(h.state.marketGroups, {});
    });

    await t("chọn nhóm bot không ở trong: lỗi rõ cách làm, không ghi gì", async () => {
        const h = harness({ requests: [{ id: 5, action: "set_group", payload: { market: "TW", group_id: "-100404" } }] });
        const r = await h.control.pollOnce();
        assert.ok(!r.ok && r.result.includes("thêm bot vào nhóm"), r.result);
        assert.strictEqual(h.saved.length, 0);
    });

    await t("chọn nhóm mà database chưa ghi được: báo lỗi, không báo xong", async () => {
        const h = harness({ requests: [{ id: 6, action: "set_group", payload: { market: "TW", group_id: "-1001111" } }], flushOk: false });
        const r = await h.control.pollOnce();
        assert.ok(!r.ok && r.result.includes("chưa lưu được"), r.result);
    });

    await t("gửi thử: đúng nhóm của nước, tin có tên nước", async () => {
        const h = harness({ requests: [{ id: 7, action: "send_test", payload: { market: "TW" } }], chosen: { TW: GROUPS[1] } });
        const r = await h.control.pollOnce();
        assert.ok(r.ok, r.result);
        assert.strictEqual(h.sent.length, 1);
        assert.strictEqual(h.sent[0].group.id, "-1002222");
        assert.ok(plainText(h.sent[0].text).includes("🇹🇼 Đài Loan"));
    });

    await t("gửi thử nước chưa có nhóm: lỗi, không gửi gì", async () => {
        const h = harness({ requests: [{ id: 8, action: "send_test", payload: { market: "SG" } }] });
        const r = await h.control.pollOnce();
        assert.ok(!r.ok && r.result.includes("chưa chọn nhóm"), r.result);
        assert.strictEqual(h.sent.length, 0);
    });

    // ── NHÓM CHUNG (01/12/2026 — Sỹ Anh: "gộp lại thành 1 nhóm chung cho tất cả các thị trường") ──
    await t("chọn NHÓM CHUNG (market ALL): ghi MỘT dòng chung, bỏ nhóm riêng từng nước, trang thấy nhóm đang chọn", async () => {
        const h = harness({ requests: [{ id: 20, action: "set_group", payload: { market: "ALL", group_id: "-1002222" } }], chosen: { TW: GROUPS[0] } });
        const r = await h.control.pollOnce();
        assert.ok(r.ok && r.result.includes('"TEST BOT"') && r.result.includes("2 thị trường"), r.result);
        assert.deepStrictEqual(h.saved, [{ market: "ALL", group: GROUPS[1], method: "trang" }]);
        assert.deepStrictEqual(h.removed, ["TW", "SG"], "nhóm chung thay mọi nhóm riêng từng nước");
        assert.ok(h.state.pageManaged);
        assert.deepStrictEqual(h.introduced, ["-1002222"], "không tự nhắn giới thiệu");
        assert.deepStrictEqual(h.statuses().pop().market_groups, { ALL: { id: "-1002222", name: "TEST BOT" } });
        assert.strictEqual(h.sent.length, 0);
    });

    await t("chọn nhóm chung mà bot không ở trong: lỗi, KHÔNG đụng nhóm đang dùng", async () => {
        const h = harness({ requests: [{ id: 21, action: "set_group", payload: { market: "ALL", group_id: "-100404" } }], chosen: { TW: GROUPS[0] } });
        const r = await h.control.pollOnce();
        assert.ok(!r.ok && r.result.includes("thêm bot vào nhóm"), r.result);
        assert.deepStrictEqual([h.saved, h.removed], [[], []]);
    });

    await t("gửi thử nhóm chung: vào đúng nhóm, tin kể tên các thị trường; chưa chọn nhóm thì lỗi", async () => {
        const h = harness({ requests: [{ id: 22, action: "send_test", payload: { market: "ALL" } }], chosen: { ALL: GROUPS[1] } });
        assert.ok((await h.control.pollOnce()).ok);
        assert.strictEqual(h.sent[0].group.id, "-1002222");
        assert.ok(plainText(h.sent[0].text).includes("Nhóm này nhận: báo cáo ads + vận đơn của 2 thị trường: 🇹🇼 Đài Loan · SG"), plainText(h.sent[0].text));
        const none = harness({ requests: [{ id: 23, action: "send_test", payload: { market: "ALL" } }] });
        const r = await none.control.pollOnce();
        assert.ok(!r.ok && r.result.includes("chưa chọn nhóm nhận báo cáo"), r.result);
        assert.strictEqual(none.sent.length, 0);
    });

    await t("bỏ nhóm chung (trống): xoá dòng chung + mọi nhóm riêng — bot không gửi gì nữa", async () => {
        const h = harness({ requests: [{ id: 24, action: "set_group", payload: { market: "ALL", group_id: "" } }], chosen: { ALL: GROUPS[1] } });
        const r = await h.control.pollOnce();
        assert.ok(r.ok && r.result.includes("không gửi gì nữa"), r.result);
        assert.deepStrictEqual(h.removed, ["TW", "SG", "ALL"]);
        assert.deepStrictEqual(h.statuses().pop().market_groups, {});
    });

    // ── NHÓM TIN THEO MỐC (10/12/2026 — Sỹ Anh: "tạo 1 nhóm mới để làm nơi gửi báo cáo vào, tách riêng với nhóm cũ" · "tự động gửi
    //    mỗi ngày 3 tin là 8h sáng, 13h30 chiều và 22h đêm") ──
    const TAIWAN = { id: "-1001111", name: "ADS + VẬN ĐƠN TAIWAN" }, TEST_BOT = { id: "-1002222", name: "TEST BOT" };
    await t("chọn nhóm tin theo mốc (market MOC): ghi MỘT dòng riêng, KHÔNG đụng nhóm chung; trang thấy cả hai nhóm; chọn xong không tự gửi gì", async () => {
        const h = harness({ requests: [{ id: 30, action: "set_group", payload: { market: "MOC", group_id: "-1002222" } }], chosen: { ALL: GROUPS[0] } });
        const r = await h.control.pollOnce();
        assert.ok(r.ok && r.result.includes('"TEST BOT"') && r.result.includes("mỗi ngày 3 tin mới lúc 08:00 · 13:30 · 22:00"), r.result);
        assert.deepStrictEqual(h.saved, [{ market: "MOC", group: GROUPS[1], method: "trang" }]);
        assert.deepStrictEqual(h.removed, [], "nhóm chung và nhóm riêng từng nước giữ nguyên");
        assert.deepStrictEqual(h.statuses().pop().market_groups, { ALL: TAIWAN, MOC: TEST_BOT });
        assert.deepStrictEqual(h.introduced, ["-1002222"]);
        assert.deepStrictEqual([h.sent.length, h.digests.length], [0, 0]);
    });

    await t("đã tách thì tách hẳn: nhóm đang nhận tin ngày không chọn được làm nhóm tin theo mốc, và ngược lại — không ghi gì", async () => {
        const a = harness({ requests: [{ id: 31, action: "set_group", payload: { market: "MOC", group_id: "-1001111" } }], chosen: { ALL: GROUPS[0] } });
        const ra = await a.control.pollOnce();
        assert.ok(!ra.ok && ra.result.includes("đang là nhóm nhận tin ngày"), ra.result);
        assert.deepStrictEqual([a.saved, a.removed], [[], []]);
        const own = harness({ requests: [{ id: 32, action: "set_group", payload: { market: "MOC", group_id: "-1001111" } }], chosen: { TW: GROUPS[0] } });
        assert.ok(!(await own.control.pollOnce()).ok, "nhóm riêng của một nước cũng là nhóm nhận tin ngày");
        const b = harness({ requests: [{ id: 33, action: "set_group", payload: { market: "ALL", group_id: "-1002222" } }], chosen: { ALL: GROUPS[0], MOC: GROUPS[1] } });
        const rb = await b.control.pollOnce();
        assert.ok(!rb.ok && rb.result.includes("đang là nhóm tin theo mốc"), rb.result);
        assert.deepStrictEqual([b.saved, b.removed], [[], []], "nhóm chung đang dùng không bị đụng");
    });

    await t("đổi / bỏ nhóm chung khi đã có nhóm tin theo mốc: dòng MOC giữ nguyên, nhóm đó vẫn nhận tin", async () => {
        const h = harness({ requests: [{ id: 34, action: "set_group", payload: { market: "ALL", group_id: "-1001111" } }, { id: 35, action: "set_group", payload: { market: "ALL", group_id: "" } }], chosen: { MOC: GROUPS[1] } });
        assert.ok((await h.control.pollOnce()).ok);
        assert.ok(!h.removed.includes("MOC"));
        assert.deepStrictEqual(h.statuses().pop().market_groups, { ALL: TAIWAN, MOC: TEST_BOT });
        const r = await h.control.pollOnce();
        assert.ok(r.ok && r.result.includes('nhóm tin theo mốc "TEST BOT" vẫn nhận tin'), r.result);
        assert.ok(!h.removed.includes("MOC") && h.removed.includes("ALL"));
        assert.deepStrictEqual(h.statuses().pop().market_groups, { MOC: TEST_BOT });
    });

    await t("bỏ nhóm tin theo mốc (trống): chỉ xoá dòng đó — nhóm chung không đổi", async () => {
        const h = harness({ requests: [{ id: 36, action: "set_group", payload: { market: "MOC", group_id: "" } }], chosen: { ALL: GROUPS[0], MOC: GROUPS[1] } });
        const r = await h.control.pollOnce();
        assert.ok(r.ok && r.result.includes("thôi gửi tin theo mốc"), r.result);
        assert.deepStrictEqual(h.removed, ["MOC"]);
        assert.deepStrictEqual(h.statuses().pop().market_groups, { ALL: TAIWAN });
    });

    await t("gửi thử nhóm tin theo mốc: gửi luôn MỘT tin báo cáo thật vào ĐÚNG nhóm đó; chưa chọn nhóm / hỏng số thì lỗi, không gửi nhầm vào nhóm chung", async () => {
        const h = harness({ requests: [{ id: 37, action: "send_test", payload: { market: "MOC" } }], chosen: { ALL: GROUPS[0], MOC: GROUPS[1] } });
        const r = await h.control.pollOnce();
        assert.ok(r.ok && r.result.includes('một tin báo cáo vào "TEST BOT"'), r.result);
        assert.deepStrictEqual([h.digests.map((g) => g.id), h.sent.length], [["-1002222"], 0]);
        const none = harness({ requests: [{ id: 38, action: "send_test", payload: { market: "MOC" } }], chosen: { ALL: GROUPS[0] } });
        const rn = await none.control.pollOnce();
        assert.ok(!rn.ok && rn.result.includes("chưa chọn nhóm tin theo mốc"), rn.result);
        assert.deepStrictEqual([none.digests.length, none.sent.length], [0, 0]);
        const bad = harness({ requests: [{ id: 39, action: "send_test", payload: { market: "MOC" } }], chosen: { MOC: GROUPS[1] }, digestError: "chưa lấy được số ads (market-report HTTP 500)" });
        const rb = await bad.control.pollOnce();
        assert.ok(!rb.ok && rb.result.includes("HTTP 500"), rb.result);
        assert.deepStrictEqual(bad.finishes().map((f) => [f.id, f.ok]), [[39, false]]);
    });

    await t("việc lạ (kể cả 'unpair' của bản Zalo): lỗi, vẫn đóng yêu cầu", async () => {
        const h = harness({ requests: [{ id: 9, action: "unpair", payload: {} }] });
        const r = await h.control.pollOnce();
        assert.ok(!r.ok && r.result.includes("việc lạ"));
        assert.deepStrictEqual(h.finishes().map((f) => f.id), [9]);
    });

    await t("mất kết nối (token bị thu hồi): báo logged_in false + lỗi nói phải nhập lại token; nối lại thì xoá đúng lỗi đó", async () => {
        const h = harness();
        h.state.connected = false;
        h.state.problem = { error: "Telegram từ chối getMe: Unauthorized", since: "2026-11-30T02:00:00Z", needsToken: true };
        await h.control.pushStatus();
        const down = h.statuses().pop();
        assert.strictEqual(down.logged_in, false);
        assert.ok(down.last_error.includes("09:00 30/11") && down.last_error.includes("cần nhập lại Bot Token"), down.last_error);
        h.state.problem = { ...h.state.problem, needsToken: false };
        await h.control.pushStatus();
        assert.ok(h.statuses().pop().last_error.includes("bot đang tự thử lại"));
        h.state.problem = null; h.state.connected = true;
        await h.control.pushStatus();
        const up = h.statuses().pop();
        assert.strictEqual(up.logged_in, true);
        assert.strictEqual(up.last_error, null, "nối lại được thì xoá dòng lỗi đã ghi");
        await h.control.pushStatus();
        assert.ok(!("last_error" in h.statuses().pop()), "lần sau không đụng tới last_error (lỗi khác giữ nguyên)");
    });

    await t("bot khởi động lại rồi nối được ngay: xoá dòng lỗi của LẦN CHẠY TRƯỚC còn nằm trên trang (một lần); chưa nối được thì chưa xoá", async () => {
        const h = harness();
        h.state.connected = false; h.state.problem = null;          // vừa khởi động, chưa thử kết nối
        await h.control.pushStatus();
        assert.ok(!("last_error" in h.statuses().pop()), "chưa nối được thì không xoá lỗi cũ");
        h.state.connected = true;
        await h.control.pushStatus();
        assert.strictEqual(h.statuses().pop().last_error, null, "nối được lần đầu → xoá 'chưa có Bot Token' của lần chạy trước");
        await h.control.pushStatus();
        assert.ok(!("last_error" in h.statuses().pop()));
    });

    await t("nhịp tim: danh sách nhóm tự về trang khi bot vừa kết nối / vừa gặp nhóm mới — không cần bấm 'Tải lại'", async () => {
        const h2 = harness();
        const sessionSig = { value: "A" };
        const c = require("./bot_control").createControl({
            session: { isLoggedIn: () => true, botName: () => "@b", getMarketGroups: () => ({}), getLoginProblem: () => null,
                listGroups: async () => GROUPS, knownChatsSignature: () => sessionSig.value },
            http: { post: async (p, body) => { h2.posts.push(body); return { ok: true }; } }, log: () => {}, markets: ["TW"],
        });
        await c.heartbeat();
        assert.deepStrictEqual(h2.statuses().pop().groups, GROUPS, "nhịp đầu sau khi kết nối: báo danh sách nhóm");
        await c.heartbeat();
        assert.ok(!("groups" in h2.statuses().pop()), "danh sách không đổi thì không hỏi lại Telegram mỗi 30 giây");
        sessionSig.value = "B";                      // bot vừa được thêm vào một nhóm mới
        await c.heartbeat();
        assert.deepStrictEqual(h2.statuses().pop().groups, GROUPS);
    });

    await t("tin thử: khuôn nhãn đậm, HTML hợp lệ, không còn ký tự cờ", () => {
        const m = testMessage("TW", { ten: "Đài Loan", flag: "🇹🇼" }, new Date("2026-11-30T09:30:00Z"));
        const html = toHtml(m);
        assert.ok(html.startsWith("✅ <b>TIN THỬ — bot báo cáo ANTALO</b>\n"), html);
        assert.ok(html.includes("<b>Nhóm này nhận:</b> báo cáo ads + vận đơn 🇹🇼 Đài Loan"));
        assert.ok(html.includes("<b>Gửi thử lúc:</b> 16:30 30/11 ") && !/[\uE000-\uE00C]/.test(html), html);
    });

    console.log(`bot_control.test.js: ${ok}/${ok} PASS`);
})().catch((e) => { console.error(e); process.exit(1); });
