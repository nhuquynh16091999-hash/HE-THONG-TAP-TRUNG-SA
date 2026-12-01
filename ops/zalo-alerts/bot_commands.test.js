// node bot_commands.test.js   (không gọi mạng — nhóm, tin ngày và nguồn số là bản giả)
// Lệnh gõ trong nhóm. NHÓM CHUNG (01/12/2026): /baocao trần đưa TIN NGÀY (mẫu cố định) xuống cuối nhóm; lệnh kèm tên nước trả số
// riêng nước đó thành một tin rời — không đụng tin ngày; lệnh cần nước mà thiếu tên nước thì nhắc cách gõ.
process.env.TALPHA_MARKET_OVERRIDES_FILE = process.env.TALPHA_MARKET_OVERRIDES_FILE || "./_no_market_overrides.json";
const assert = require("assert");
const { plainText } = require("./tg_text");

let ok = 0;
const t = async (name, fn) => {
    try { await fn(); ok++; }
    catch (e) { console.error(`✗ ${name}`); throw e; }
};
const stub = (rel, exports) => { const id = require.resolve(rel); require.cache[id] = { id, filename: id, loaded: true, exports }; };

const real = require("./bot_config");
stub("./bot_config", { ...real, log: () => {} });
const GROUP = { id: "-1003333", name: "BÁO CÁO CHUNG" };
const did = { sent: [], moved: [], lists: [], reports: [] };
stub("./bot_session", {
    enqueue: (fn) => fn(), groupOf: () => GROUP,
    sendOne: async (text, group, opts = {}) => { did.sent.push({ text: plainText(text), buttons: opts.buttons }); return 1; },
    sendBatch: async (texts, group, opts = {}) => { for (const x of texts) did.sent.push({ text: plainText(x), buttons: opts.buttons }); return texts.length; },
    marketHint: (markets, command) => `GỢI Ý ${command} ${markets[0].toLowerCase()}`,
});
stub("./bot_card", { sendDayCard: async (m, opts) => { did.moved.push({ m, ...opts }); return { ghiChu: "tin ngày" }; } });
stub("./bot_reports", {
    buildReport: async (m, date, isToday) => { did.reports.push({ m, isToday }); return { tinGop: `BẢN ĐỦ ${m}`, teamMessage: `TỔNG ${m}`, tinNguoi: (x) => `CAMP CỦA ${x} Ở ${m}` }; },
    buildHourly: async (m) => ({ text: `THEO PAGE ${m}` }),
    sendShipmentList: async (m) => { did.lists.push(m); return { ghiChu: "danh sách" }; },
});
stub("./bot_sources", { getRealtime: async () => ({ campaigns: [] }) });
const { runCommand } = require("./bot_commands");
const CODES = real.MARKET_CODES;
const reset = () => { for (const k of Object.keys(did)) did[k].length = 0; };
let n = 0;
const who = () => `người ${++n}`;       // mỗi lượt một người — không dính luật bỏ lệnh lặp 60 giây

(async () => {
    await t("nhóm chung, /baocao trần: TIN NGÀY chuyển xuống cuối nhóm — không gửi tin nào khác", async () => {
        await runCommand("/baocao", who(), CODES[0], { chung: CODES });
        assert.deepStrictEqual(did.moved, [{ m: CODES[0], mode: "move" }]);
        assert.deepStrictEqual([did.sent.length, did.reports.length], [0, 0]);
    });

    await t("nhóm chung, lệnh cần nước mà không ghi tên nước: nhắc cách gõ (đúng lệnh vừa gõ); /bot trả hướng dẫn nhóm chung", async () => {
        reset();
        await runCommand("/vandon", who(), CODES[0], { chung: CODES });
        await runCommand("/baocao homqua", who(), CODES[0], { chung: CODES });
        await runCommand("/canhbao", who(), CODES[0], { chung: CODES });
        assert.deepStrictEqual(did.sent.map((x) => x.text), ["GỢI Ý /vandon tw", "GỢI Ý /baocao tw", "GỢI Ý /canhbao tw"]);
        assert.deepStrictEqual([did.lists.length, did.reports.length, did.moved.length], [0, 0, 0], "không lấy số của nước nào khi chưa biết nước");
        reset();
        await runCommand("/bot", who(), CODES[0], { chung: CODES });
        assert.ok(did.sent[0].text.startsWith("🤖 BOT BÁO CÁO · TẤT CẢ THỊ TRƯỜNG") && did.sent[0].text.includes("📦 Vận đơn tổng"), did.sent[0].text.slice(0, 120));
    });

    await t("nhóm chung, lệnh KÈM tên nước (bot_session đã tách, cờ rieng): số riêng nước đó thành tin rời — tin ngày đứng yên", async () => {
        reset();
        await runCommand("/baocao", who(), "SG", { rieng: true });                 // "/baocao sg"
        await runCommand("/baocao homqua", who(), "SG", { rieng: true });
        await runCommand("/baocao Lộc", who(), "JP", { rieng: true });
        await runCommand("/vandon", who(), "TW", { rieng: true });
        await runCommand("/gio", who(), "JP", { rieng: true });
        assert.deepStrictEqual(did.sent.map((x) => x.text), ["BẢN ĐỦ SG", "BẢN ĐỦ SG", "CAMP CỦA Lộc Ở JP", "THEO PAGE JP"]);
        assert.deepStrictEqual([did.reports.map((r) => [r.m, r.isToday]), did.lists, did.moved], [[["SG", true], ["SG", false], ["JP", true]], ["TW"], []]);
        assert.ok(did.sent.every((x) => x.buttons && x.buttons[0][0].data === "/baocao"), "tin rời có một nút đưa tin ngày xuống cuối nhóm");
    });

    await t("nhóm chỉ một nước: /baocao trần vẫn là chuyển tin ngày; lệnh khác chạy cho nước của nhóm", async () => {
        reset();
        await runCommand("/baocao", who(), "TW");
        await runCommand("/baocao team", who(), "TW");
        assert.deepStrictEqual([did.moved, did.sent.map((x) => x.text)], [[{ m: "TW", mode: "move" }], ["TỔNG TW"]]);
    });

    await t("cùng một lệnh gõ / bấm hai lần trong 60 giây: lần sau bỏ, báo cho người bấm", async () => {
        reset();
        let dup = 0;
        await runCommand("/baocao", "Thương", CODES[0], { chung: CODES });
        await runCommand("/baocao", "Thương", CODES[0], { chung: CODES, onDuplicate: () => { dup++; } });
        assert.deepStrictEqual([did.moved.length, dup], [0, 1], "lượt đầu của phép thử này trùng lệnh ở phép thử đầu tiên (cùng nhóm, trong 60 giây)");
        // "/baocao" (chuyển tin ngày) và "/baocao sg" (số riêng Singapore) là hai lệnh khác nhau — không bỏ nhầm.
        await runCommand("/baocao", "Thương", "TW", { rieng: true });
        assert.deepStrictEqual(did.sent.map((x) => x.text), ["BẢN ĐỦ TW"]);
    });

    console.log(`bot_commands.test.js: ${ok}/${ok} PASS`);
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
