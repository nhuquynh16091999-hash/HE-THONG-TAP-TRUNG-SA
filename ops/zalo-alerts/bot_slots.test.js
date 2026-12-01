// node bot_slots.test.js   (không gọi mạng — kho, nhóm, thẻ và đồng hồ là bản giả)
// Vòng rà mốc: tin ngày GỬI 08:30 rồi CHỈ TỰ CẬP NHẬT MỖI GIỜ lúc HH:30, cho MỌI nhóm (Sỹ Anh 01/12/2026: "cập nhật 1h 1 lần"
// · "mỗi ngày nó gửi 1 lần và nó chỉ cập nhật theo giờ") — lượt mỗi giờ chỉ sửa tin, không bao giờ tự gửi tin; ba mốc 13:00 ·
// 18:00 · 22:00 của bản trước đã bỏ. Mỗi lượt mang mốc giờ của nó để bot_card.js chụp số, mai cùng giờ in ▲▼.
process.env.TALPHA_MARKET_OVERRIDES_FILE = process.env.TALPHA_MARKET_OVERRIDES_FILE || "./_no_market_overrides.json";
const assert = require("assert");

let ok = 0;
const t = async (name, fn) => {
    try { await fn(); ok++; }
    catch (e) { console.error(`✗ ${name}`); throw e; }
};
const stub = (rel, exports) => { const id = require.resolve(rel); require.cache[id] = { id, filename: id, loaded: true, exports }; };

const real = require("./bot_config");
const TODAY = "2026-12-01";
const clock = { now: "10:32" };
const mem = { state: { moc: {} } };
stub("./bot_config", { ...real, log: () => {}, vnDateStr: () => TODAY, vnHHMM: () => clock.now,
    inQuietHours: () => { const h = Number(clock.now.slice(0, 2)); return h >= 23 || h < 7; },
    loadState: () => JSON.parse(JSON.stringify(mem.state)), markState: (mut) => { mut(mem.state); } });
const BOARD = { key: "-1003333", group: { id: "-1003333", name: "BÁO CÁO CHUNG" }, markets: ["TW", "SG", "AE"] };   // không có Nhật
stub("./bot_session", { boards: () => [BOARD] });
const card = { today: true, calls: [], fail: false, heal: false };
stub("./bot_card", {
    sendBoardCard: async (b, opts) => { if (card.fail) throw new Error("dashboard không trả lời"); card.calls.push({ key: b.key, ...opts }); card.today = true; return { ghiChu: "thẻ", chuaDu: false }; },
    cardNeedsHeal: () => card.heal, hasCardToday: () => card.today,
});
const { checkSlots } = require("./bot_slots");
const at = async (hhmm) => { clock.now = hhmm; card.calls.length = 0; await checkSlots(); return card.calls.map((c) => `${c.mode}${c.slot ? `@${c.slot}` : ""}`); };
const done = (suffix) => mem.state.moc[`the:${BOARD.key}:${suffix}`] === TODAY;

(async () => {
    await t("lịch mặc định: HH:30 từ 09:30 tới 23:30 — sau giờ gửi tin; config không còn mốc 13:00 · 18:00 · 22:00", () => {
        const slots = real.refreshSlots();
        assert.deepStrictEqual([slots[0], slots[slots.length - 1], slots.length], ["09:30", "23:30", 15]);
        assert.ok(slots.every((s) => s.endsWith(":30") && s > real.DAILY_AT), slots.join(" "));
        assert.strictEqual(real.refreshNote(), "mỗi giờ (phút 30, 09:30 → 23:30)");
        assert.deepStrictEqual(real.INTRADAY_SLOTS, [], "tin chỉ được sửa theo lịch giờ");
    });

    await t("08:31: GỬI tin đầu ngày — đúng MỘT lượt, kèm mốc 08:30 để chụp số; lượt mỗi giờ chưa tới", async () => {
        card.today = false;
        assert.deepStrictEqual(await at("08:31"), ["auto@08:30"]);
        assert.ok(done("sang"));
        assert.deepStrictEqual(await at("08:36"), [], "vòng rà sau không gửi lại");
    });

    await t("mỗi giờ lúc HH:30: nhóm KHÔNG có Nhật cũng được sửa tin tại chỗ — mỗi giờ đúng một lần, kèm mốc giờ đó", async () => {
        assert.deepStrictEqual(await at("09:29"), []);
        assert.deepStrictEqual(await at("09:31"), ["auto@09:30"]);
        assert.deepStrictEqual(await at("09:36"), [], "cùng giờ không sửa lần hai");
        assert.deepStrictEqual(await at("10:32"), ["auto@10:30"]);
        assert.ok(done("gio:09:30") && done("gio:10:30"));
    });

    await t("CHỈ cập nhật theo giờ: 13:00 · 18:00 · 22:00 không còn lượt sửa riêng", async () => {
        await at("11:31"); await at("12:31");
        assert.deepStrictEqual(await at("13:02"), []);
        assert.deepStrictEqual(await at("13:31"), ["auto@13:30"]);
        for (const x of ["18:02", "22:02"]) { clock.now = x; card.calls.length = 0; }
    });

    await t("bot bận / tắt quá 25 phút: bỏ lượt giờ đó, chờ giờ sau — không sửa dồn", async () => {
        assert.deepStrictEqual(await at("14:58"), []);
        assert.ok(done("gio:14:30"), "lượt quá hạn được đánh dấu bỏ");
        assert.deepStrictEqual(await at("15:31"), ["auto@15:30"]);
    });

    await t("lỗi lấy số lúc HH:30: chưa đánh dấu, vòng rà sau (5 phút) thử lại", async () => {
        card.fail = true;
        assert.deepStrictEqual(await at("16:31"), []);
        assert.ok(!done("gio:16:30"));
        card.fail = false;
        assert.deepStrictEqual(await at("16:36"), ["auto@16:30"]);
    });

    await t("23:30 nằm trong giờ yên vẫn sửa (sửa tin không chuông)", async () => {
        for (const x of ["17:31", "18:31", "19:31", "20:31", "21:31", "22:31"]) assert.strictEqual((await at(x)).length, 1, x);
        assert.deepStrictEqual(await at("23:31"), ["auto@23:30"]);
    });

    await t("hôm nay CHƯA có tin (dashboard hỏng suốt giờ gửi): lượt mỗi giờ KHÔNG tự gửi tin", async () => {
        mem.state.moc = { [`the:${BOARD.key}:sang`]: TODAY };          // mốc 08:30 đã hết cửa sổ gửi bù
        card.today = false;
        assert.deepStrictEqual(await at("09:31"), [], "không gửi tin, không ai nghe chuông lệch giờ");
        assert.ok(done("gio:09:30"));
        assert.deepStrictEqual(await at("13:31"), []);
    });

    await t("tin đang mang cờ 'số chưa đủ': mỗi vòng rà dựng lại (không kèm mốc — không chụp số, không đổi mốc đang so)", async () => {
        card.today = true; card.heal = true;
        assert.deepStrictEqual(await at("14:02"), ["auto"]);
        card.heal = false;
        assert.deepStrictEqual(await at("14:07"), []);
    });

    console.log(`bot_slots.test.js: ${ok}/${ok} PASS`);
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
