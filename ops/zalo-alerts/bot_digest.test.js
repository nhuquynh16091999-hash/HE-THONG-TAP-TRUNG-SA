// node bot_digest.test.js   (không gọi mạng — Telegram, kho và nguồn số là bản giả; bot_card.js + daily_form.js là bản thật)
// TIN THEO MỐC của NHÓM THỨ HAI (Sỹ Anh 10/12/2026: "tạo 1 nhóm mới để làm nơi gửi báo cáo vào, tách riêng với nhóm cũ" · "tự động
// gửi mỗi ngày 3 tin là 8h sáng, 13h30 chiều và 22h đêm"): mỗi mốc MỘT tin MỚI không nút, số từng thị trường in ngay trong tin,
// ▲▼ so với chính mốc đó hôm qua, không đụng tin ngày của nhóm chung.
process.env.TALPHA_MARKET_OVERRIDES_FILE = process.env.TALPHA_MARKET_OVERRIDES_FILE || "./_no_market_overrides.json";
const assert = require("assert");
const { plainText } = require("./tg_text");

let ok = 0;
const t = async (name, fn) => {
    try { await fn(); ok++; }
    catch (e) { console.error(`✗ ${name}`); throw e; }
};
const stub = (rel, exports) => { const id = require.resolve(rel); require.cache[id] = { id, filename: id, loaded: true, exports }; };
const clone = (v) => JSON.parse(JSON.stringify(v));

// ── kho giả ──
const mem = { state: {} };
stub("./bot_store", { getStore: () => ({ loadState: () => clone(mem.state), markState: (mut) => { mut(mem.state); return clone(mem.state); } }) });
const { vnDateStr, vnHHMM, MARKET_CODES, slotNumbersKey, ddmm } = require("./bot_config");
const { dayBefore } = require("./commands");
const { MARKETS } = require("./rules");
const TODAY = vnDateStr(), YDAY = dayBefore(TODAY);

// ── Telegram giả (qua bot_session) ──
const tg = { calls: [], nextId: 500 };
stub("./bot_session", {
    enqueue: (fn) => fn(), boardOf: () => null,
    sendCard: async (text, group, opts = {}) => { const id = tg.nextId++; tg.calls.push({ op: "send", id, chat: group.id, text, buttons: opts.buttons }); return id; },
    editCard: async () => { throw new Error("tin theo mốc không bao giờ sửa tin"); },
    deleteCard: async () => { throw new Error("tin theo mốc không bao giờ xoá tin"); },
    clearCardButtons: async () => true,
});

// ── nguồn số giả ──
const src = { ads: 1000000, chuaDu: false, failAll: false, failMarket: "", reportCalls: 0 };
const fakeReport = (date, m) => {
    const k = (date === TODAY ? 1 : 2) * (m === "JP" ? 2 : 1);
    const team = { ads: src.ads * k, mess: 40 * k, don: 4 * k, doanh_so: 4000000 * k, ty_le_chot: 10, phan_tram_ads: 25 };
    return { dateStr: date, team, rows: [{ mk: "Thương", ...team }], khongGan: null, camps: [], chuaDu: src.chuaDu,
        canhBaoSo: src.chuaDu ? "⚠️ SỐ CHƯA ĐỦ — sync đứng 3 giờ.\n\n" : "", chuaCoSoHomNay: false, tinGop: "",
        so: { ads: team.ads, don: team.don, mess: team.mess, doanh_so: team.doanh_so } };
};
stub("./bot_reports", {
    buildReport: async (m, date) => {
        if (src.failAll || src.failMarket === m) throw new Error("market-report HTTP 500");
        src.reportCalls++;
        return fakeReport(date, m);
    },
    buildHourly: async (m) => ({ text: `⏰ THEO PAGE ${m}` }),
});
stub("./bot_sources", { fetchStale: async () => ({ okAge: 10, limit: 120, lastOkTs: Date.now() - 600000, loi: null }), getRealtime: async () => ({ campaigns: [] }) });
const realShip = require("./shipment_alerts");
stub("./shipment_alerts", { ...realShip, fetchShipments: async (cfg, today, f, m) => ({ market: { code: m, label: m, currency: "NT$" }, has_api_key: true,
    last_sync: { at: new Date().toISOString(), ok: true }, last_import: new Date().toISOString(),
    counts: { AvailableForPickup: 5, OutForDelivery: 2, InTransit: 3 }, totals: { at_store_value: 5000 }, shipments: [], alerts: [] }) });

const { loadMany } = require("./bot_card");
const { sendSlotDigest, snapKey } = require("./bot_digest");
const GROUP = { id: "-1005555", name: "BÁO CÁO 3 TIN" };
const reset = () => { tg.calls.length = 0; };
const body = (i = 0) => plainText(tg.calls[i].text);
/** Tin ngày vừa lấy số mới (lượt sửa mỗi giờ). */
const freshNumbers = () => loadMany(MARKET_CODES, { fresh: true, today: TODAY });
// Số vừa lấy được giữ 90 giây (bot_card.js → DATA_TTL_MS) — các phép thử chạy liền nhau nên đẩy đồng hồ 2 phút để số đang giữ hết hạn.
const realNow = Date.now;
let skew = 0;
Date.now = () => realNow() + skew;
const expireNumbers = () => { skew += 120000; };
const jp = MARKETS.JP;

(async () => {
    await t("mốc 13:30 ngày đầu: gửi ĐÚNG MỘT tin MỚI vào nhóm tin theo mốc, KHÔNG nút; tổng + từng thị trường + vận đơn; chưa có gì để so nên không ▲▼", async () => {
        const r = await sendSlotDigest(GROUP, { slot: "13:30" });
        assert.deepStrictEqual(tg.calls.map((c) => [c.op, c.chat, c.buttons]), [["send", GROUP.id, undefined]]);
        const c = body();
        assert.ok(c.startsWith(`📊 BÁO CÁO 13:30 · ${ddmm(TODAY)} · ${MARKET_CODES.length} THỊ TRƯỜNG\n🕐 Cập nhật ${vnHHMM().slice(0, 2)}`), c.slice(0, 100));
        assert.ok(c.includes(" · tin kế tiếp 22:00\n"), c.slice(0, 160));
        assert.ok(c.includes("📈 HÔM NAY · đang chạy\n💰 Tiền ads: ") && c.includes(`📅 HÔM QUA ${ddmm(YDAY)} · đã chốt\n💰 Tiền ads: `) && c.includes("📦 VẬN ĐƠN\n✅ Giao / lấy xong: "), c);
        assert.ok(c.includes(`${jp.flag} ${jp.ten}: 8tr · 8 đơn · ads 2tr · %ads 25%`) && c.includes(`${jp.flag} ${jp.ten}: 16tr · 16 đơn · ads 4tr · %ads 25%`), "số riêng của Nhật: hôm nay + hôm qua");
        for (const m of MARKET_CODES) assert.strictEqual(c.split(`${MARKETS[m].flag} ${MARKETS[m].ten}: `).length - 1, 2, `${m}: một dòng hôm nay + một dòng hôm qua`);
        assert.ok(!/▲|▼|so với|tự cập nhật|Bấm/.test(c), c);
        assert.ok(r.ghiChu.includes('tin theo mốc 13:30 → "BÁO CÁO 3 TIN"') && r.chuaDu === false, r.ghiChu);
        // Chụp số của mốc này bằng khoá RIÊNG — không đụng số chụp mỗi giờ của tin ngày, không sinh trạng thái tin ngày.
        assert.deepStrictEqual(mem.state.soMoc[snapKey("JP", "13:30")], { ngay: TODAY, so: { ads: 2000000, don: 8, mess: 80, doanh_so: 8000000 } });
        assert.deepStrictEqual(Object.keys(mem.state.soMoc).sort(), MARKET_CODES.map((m) => snapKey(m, "13:30")).sort());
        assert.ok(!mem.state.soMoc[slotNumbersKey("JP", "13:30")] && !mem.state.the, "tin ngày của nhóm chung không bị đụng");
    });

    await t("mốc trùng giờ sửa tin ngày (13:30): dùng lại số tin ngày vừa lấy — không hỏi dashboard lần hai", async () => {
        await freshNumbers();
        const before = src.reportCalls;
        reset();
        await sendSlotDigest(GROUP, { slot: "13:30" });
        assert.strictEqual(src.reportCalls, before);
        assert.strictEqual(tg.calls.length, 1, "vẫn là một tin MỚI — không sửa tin trước");
    });

    await t("hôm sau cùng mốc: ▲▼ so với số đã chụp ở CHÍNH MỐC ĐÓ hôm qua, ghi rõ mốc so; chụp lại số hôm nay", async () => {
        for (const k of Object.keys(mem.state.soMoc)) mem.state.soMoc[k].ngay = YDAY;        // coi số vừa chụp là của hôm qua
        src.ads = 1500000;
        await freshNumbers();
        reset();
        await sendSlotDigest(GROUP, { slot: "13:30" });
        const c = body();
        assert.ok(c.includes(`${jp.flag} ${jp.ten}: 8tr`) && c.includes("ads 3tr ▲50%") && c.includes("▲▼ so với 13:30 hôm qua"), c);
        assert.ok(/💰 Tiền ads: [\d.]+đ ▲50%\n/.test(c), "tổng cũng so khi mọi nước có số cùng mốc hôm qua");
        assert.deepStrictEqual(mem.state.soMoc[snapKey("JP", "13:30")], { ngay: TODAY, so: { ads: 3000000, don: 8, mess: 80, doanh_so: 8000000 } });
        // Mốc khác (22:00) chưa từng chụp: không ▲▼ — không mượn số của mốc 13:30.
        reset();
        await sendSlotDigest(GROUP, { slot: "22:00" });
        assert.ok(body().startsWith("📊 BÁO CÁO 22:00 · ") && body().includes(" · tin kế tiếp 08:00 ngày mai\n") && !/▲|▼|so với/.test(body()), body().slice(0, 200));
    });

    await t("gửi tay (nút Gửi thử trên trang, dòng lệnh): tiêu đề ghi giờ gửi, không ▲▼, KHÔNG chụp số; chạy tay kèm mốc thì có ▲▼ nhưng không đè số của mốc thật", async () => {
        const snapshot = clone(mem.state.soMoc);
        reset();
        const r = await sendSlotDigest(GROUP);
        assert.ok(body().startsWith(`📊 BÁO CÁO ${vnHHMM().slice(0, 2)}`) && !/▲|▼|so với/.test(body()) && r.ghiChu.includes("(gửi tay)"), body().slice(0, 120));
        for (const k of Object.keys(mem.state.soMoc)) mem.state.soMoc[k].ngay = YDAY;
        const yesterday = clone(mem.state.soMoc);
        src.ads = 3000000;
        await freshNumbers();
        reset();
        await sendSlotDigest(GROUP, { slot: "13:30", record: false });
        assert.ok(body().includes("ads 6tr ▲100%") && body().includes("▲▼ so với 13:30 hôm qua"), body());
        assert.deepStrictEqual(mem.state.soMoc, yesterday, "record: false → số của mốc thật còn nguyên");
        mem.state.soMoc = snapshot;
    });

    await t("một nước hỏng số: tin vẫn đi, dòng nước đó ghi rõ; hỏng số MỌI nước: ném lỗi, không gửi, không chụp — mốc thử lại vòng sau", async () => {
        src.failMarket = "JP";
        expireNumbers();
        reset();
        await sendSlotDigest(GROUP, { slot: "08:00" });
        assert.ok(body().includes(`${jp.flag} ${jp.ten}: ⚠️ chưa lấy được số ads (market-report HTTP 500)`) && body().includes("📈 HÔM NAY · đang chạy\n💰 Tiền ads: "), body());
        assert.ok(!mem.state.soMoc[snapKey("JP", "08:00")] && mem.state.soMoc[snapKey("TW", "08:00")], "nước hỏng số không được chụp");
        src.failMarket = ""; src.failAll = true;
        expireNumbers();
        reset();
        const before = clone(mem.state);
        await assert.rejects(() => sendSlotDigest(GROUP, { slot: "22:00" }), /market-report HTTP 500/);
        assert.deepStrictEqual([tg.calls.length, mem.state], [0, before]);
        src.failAll = false;
    });

    await t("sync đang đứng (số chưa đủ): tin vẫn gửi ĐÚNG GIỜ kèm dòng cảnh báo đầu tin, nhưng KHÔNG chụp số (mai so với số thiếu là ▲ giả)", async () => {
        src.chuaDu = true;
        expireNumbers();
        reset();
        delete mem.state.soMoc[snapKey("TW", "22:00")];
        const r = await sendSlotDigest(GROUP, { slot: "22:00" });
        const c = body();
        assert.ok(r.chuaDu && r.ghiChu.includes("số chưa đủ"), r.ghiChu);
        assert.ok(c.split("⚠️ SỐ CHƯA ĐỦ — sync đứng 3 giờ.").length - 1 === 1 && c.indexOf("⚠️ SỐ CHƯA ĐỦ") < c.indexOf("📈 HÔM NAY"), c.slice(0, 300));
        assert.ok(!mem.state.soMoc[snapKey("TW", "22:00")]);
        src.chuaDu = false;
    });

    console.log(`bot_digest.test.js: ${ok}/${ok} PASS`);
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
