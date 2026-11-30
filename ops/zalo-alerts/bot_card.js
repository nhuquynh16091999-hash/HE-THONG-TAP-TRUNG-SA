// THẺ NGÀY của bot.js (30/11/2026 — Sỹ Anh: gộp vận đơn vào báo cáo ads, mỗi ngày MỘT tin, có nút cập nhật mới nhất;
// cùng ngày: "làm thành 1 tin đi, nó vẫn đang là 2 tin" → nút 📞 / 📋 KHÔNG gửi tin riêng nữa, chính thẻ đổi nội dung).
// Lấy số (ads hôm nay + hôm qua, vận đơn), dựng MỤC đang mở của thẻ, rồi GỬI MỚI / SỬA TẠI CHỖ / CHUYỂN XUỐNG CUỐI nhóm.
// Thẻ nhớ ở trạng thái bot: state.the[<nước>] = { ngay, id (mã tin Telegram), chat, luc, chuaDu, moc, xem (mục), trang }.
//
//   mode "auto"    mốc tự gửi (08:30 · 13:00 · 18:00 · 22:00, Nhật thêm mỗi giờ): hôm nay CHƯA có thẻ → gửi thẻ mới (lần
//                  duy nhất trong ngày nhóm nghe chuông); đã có → sửa tại chỗ, GIỮ mục người ta đang xem.
//   mode "refresh" bấm "🔄 Cập nhật mới nhất": lấy số mới, sửa tại chỗ, giữ mục.
//   mode "view"    bấm nút mục (📊 📋 📞 📅 🔥 ⏰) / lật trang: CHÍNH tin đó đổi sang mục ấy — dùng số vừa lấy (≤ 90 giây).
//   mode "move"    gõ /baocao: gửi thẻ mới xuống cuối nhóm rồi xoá thẻ cũ — vẫn một thẻ, về mục Tổng quan.
// Mục dài hơn một tin Telegram (danh sách khách kèm câu nhắn soạn sẵn) thì chia TRANG, lật bằng nút ngay trong thẻ.
// Thẻ bị ai đó xoá tay thì lần cập nhật kế tiếp gửi thẻ mới. Sang ngày mới: thẻ hôm qua ở lại làm lịch sử, bị gỡ nút.
const CFG = require("./config");
const { buildDayCard } = require("./daily_card");
const { buildShipmentCardSection } = require("./shipment_card");
const { fetchShipments, buildShipmentMorning, recordNudges } = require("./shipment_alerts");
const { buildMarketAlert } = require("./daily_report");
const { skippedAccountsNote, systemHealthNotes } = require("./daily_report_stale");
const { dayBefore } = require("./commands");
const { toMin } = require("./schedule");
const { MARKETS } = require("./rules");
const tg = require("./telegram");
const { B, I, unfold, splitMessage } = require("./tg_text");
const {
    DRY, SHIPMENT_CFG, SHIPMENT_MARKETS, INTRADAY_SLOTS, log, ddmm, loadState, markState, vnDateStr, vnHHMM, formatHHMM, slotKind, slotNumbersKey,
    cardButtons, cardViews, CARD_VIEWS, ownerOf,
} = require("./bot_config");
const { fetchStale, getRealtime } = require("./bot_sources");
const { enqueue, groupOf, sendCard, editCard, deleteCard, clearCardButtons } = require("./bot_session");
const { buildReport, buildHourly } = require("./bot_reports");

const CARD_KEY = "the";
const headline = (T) => ({ ads: Math.round(T.ads || 0), don: Number(T.don || 0), mess: Number(T.mess || 0), doanh_so: Math.round(T.doanh_so || 0) });
const cardOf = (m) => (loadState()[CARD_KEY] || {})[m] || null;
const settle = (p) => p.then((r) => ({ r }), (e) => ({ loi: e.message }));

// ─── Số của một nước lúc này ───
// Đổi mục / lật trang dùng lại số vừa lấy (90 giây) — bấm qua lại giữa các mục không hỏi Meta + POS live mỗi lần.
const DATA_TTL_MS = 90_000;
const dataCache = new Map();
async function loadData(m, { fresh = true } = {}) {
    const today = vnDateStr(), hit = dataCache.get(m);
    if (!fresh && hit && hit.today === today && Date.now() - hit.at < DATA_TTL_MS) return hit;
    const yesterday = dayBefore(today);
    const stale = await fetchStale();
    const [t, y] = await Promise.all([
        settle(buildReport(m, today, true, undefined, stale)),
        settle(buildReport(m, yesterday, false, undefined, stale, "", "", { khongCamp: true })),
    ]);
    // Không lấy được cả hôm nay lẫn hôm qua → không có gì để gửi: ném lỗi cho mốc thử lại vòng sau.
    if (!t.r && !y.r) throw new Error(`chưa lấy được số ads (${t.loi})`);
    let shipData = null, shipError = "";
    if (SHIPMENT_MARKETS.includes(m)) {
        try { shipData = await fetchShipments(SHIPMENT_CFG, today, fetch, m); }
        catch (e) { log(`Vận đơn ${m} lỗi — thẻ vẫn đi, thiếu phần vận đơn:`, e.message); shipError = e.message; }
    }
    const data = { at: Date.now(), today, yesterday, stale, t, y, shipData, shipError, yFull: null };
    dataCache.set(m, data);
    return data;
}

/** Dựng MỘT mục của thẻ từ số đã lấy → { view, pages: [chuỗi có cờ, mỗi cái vừa một tin], counts, section, daNhan }. */
async function renderView(m, data, wantView, snaps) {
    const n = MARKETS[m], today = data.today;
    const shipOpts = { today, soNhac: (loadState().vanDonNhac || {})[m] || {}, phuTrach: ownerOf(m), quotaWarn: SHIPMENT_CFG.quotaWarn };
    const morning = (loadState().vanDonSang || {})[m];
    const section = data.shipData ? buildShipmentCardSection(data.shipData, { ...shipOpts, sangNay: morning && morning.ngay === today ? morning : null, maxList: SHIPMENT_CFG.maxTheNgay }) : null;
    const counts = { soCamp: data.t.r ? data.t.r.camps.length : 0, viec: section ? section.dem.viec : 0 };
    const view = cardViews(m).includes(wantView) ? wantView : "tong";
    const missing = (what, why) => `${B(`${CARD_VIEWS[view]} · ${n.flag} ${n.ten.toUpperCase()} · ${ddmm(today)}`)}\n${I(`⚠️ chưa lấy được ${what} (${why || "dashboard không trả lời"}) — bấm 🔄 Cập nhật mới nhất để thử lại`)}`;
    let text, daNhan = null;
    if (view === "camp") text = data.t.r ? unfold(data.t.r.tinGop) : missing("số hôm nay", data.t.loi);
    else if (view === "khach") {
        if (!data.shipData) text = missing("danh sách vận đơn", data.shipError);
        else {
            const r = buildShipmentMorning(data.shipData, { ...shipOpts, maxGoi: SHIPMENT_CFG.maxGap, maxMoiToi: SHIPMENT_CFG.maxMoiToi,
                tieuDe: `📞 ${n.flag} KHÁCH CẦN GỌI, NHẮN · ${n.ten.toUpperCase()} · ${vnHHMM()} ${ddmm(today)}` });
            text = r.text; daNhan = r.daNhan;
        }
    } else if (view === "homqua") {
        // Bản đủ của hôm qua cần camp của hôm qua (Meta + POS live) — chỉ hỏi khi có người mở mục này.
        if (!data.yFull) data.yFull = await settle(buildReport(m, data.yesterday, false, undefined, data.stale));
        text = data.yFull.r ? unfold(data.yFull.r.tinGop) : missing("số hôm qua", data.yFull.loi);
    } else if (view === "dottien") {
        try { text = buildMarketAlert((await getRealtime(today)).campaigns, CFG, m, today); } catch (e) { text = missing("camp từ Meta", e.message); }
    } else if (view === "page") {
        try { text = (await buildHourly(m)).text; } catch (e) { text = missing("số theo page", e.message); }
    } else {
        text = buildDayCard({
            n, today, nowTime: vnHHMM(), syncTime: data.stale && data.stale.lastOkTs ? formatHHMM(data.stale.lastOkTs) : "",
            homNay: data.t.r || null, loiHomNay: data.t.loi, homQua: data.y.r || null, loiHomQua: data.y.loi,
            moc: Object.values(snaps).sort((a, b) => a.moc.localeCompare(b.moc)),
            ghiChu: [skippedAccountsNote(data.stale), systemHealthNotes(data.stale, n.ma)],
            vanDon: section || (SHIPMENT_MARKETS.includes(m) ? { loi: data.shipError } : null),
            homQuaTruoc: !!INTRADAY_SLOTS.length && toMin(vnHHMM()) < toMin([...INTRADAY_SLOTS].sort()[0]),
        });
    }
    return { view, pages: splitMessage(text), counts, section, daNhan };
}

const ACTION_LABEL = { moi: "gửi thẻ mới", sua: "sửa tại chỗ", "khong-doi": "số chưa đổi", chuyen: "chuyển xuống cuối nhóm", in: "in thử" };

/** Gửi / sửa / đổi mục / chuyển thẻ ngày của nước m — xem bốn mode ở đầu file. Trả { action, view, page, pages, ghiChu, chuaDu }. */
function sendDayCard(m, { mode = "auto", slot = "", view: wantView = "tong", page: wantPage = 0 } = {}) {
    const group = groupOf(m);
    if (!group) return Promise.reject(new Error(`chưa có nhóm Telegram cho ${m} — chọn ở /admin → Khoá kết nối → Telegram`));
    return enqueue(async () => {
        const data = await loadData(m, { fresh: mode !== "view" });
        const today = data.today, yesterday = data.yesterday;
        const saved = cardOf(m);
        const sameChat = saved && String(saved.chat) === String(group.id);
        const current = sameChat && saved.ngay === today ? saved : null;
        // Mục + trang: mốc tự sửa và nút Cập nhật GIỮ chỗ người ta đang xem; thẻ mới và /baocao về Tổng quan.
        const keep = !!current && mode !== "move";
        const view = mode === "view" ? wantView : keep ? current.xem || "tong" : "tong";
        let page = mode === "view" ? Number(wantPage) || 0 : keep ? Number(current.trang) || 0 : 0;

        // Số chụp tại các mốc đã qua hôm nay. Mốc tối so với CẢ NGÀY hôm qua; mốc trưa / chiều so với số bot đã chụp CÙNG
        // MỐC hôm qua (state.soMoc) — so 13:00 với cả ngày hôm qua thì chữ nào cũng ▼ nửa, đọc thành báo động giả.
        const snaps = current ? { ...(current.moc || {}) } : {};
        let newSnap = null;
        if (mode === "auto" && slot && data.t.r && !data.t.r.chuaCoSoHomNay) {
            const evening = slotKind(slot) === "toi";
            const sameSlot = (loadState().soMoc || {})[slotNumbersKey(m, slot)];
            newSnap = { moc: slot, so: data.t.r.so, nhan: evening ? "cả ngày hôm qua" : "cùng mốc hôm qua",
                truoc: evening ? (data.y.r ? headline(data.y.r.team) : null) : (sameSlot && sameSlot.ngay === yesterday ? sameSlot.so : null) };
            snaps[slot] = newSnap;
        }
        const shown = await renderView(m, data, view, snaps);
        page = Math.min(Math.max(0, page), shown.pages.length - 1);
        const text = shown.pages[page];
        const buttons = cardButtons(m, { view: shown.view, page, pages: shown.pages.length, ...shown.counts });
        const chuaDu = !!((data.t.r && data.t.r.chuaDu) || (data.y.r && data.y.r.chuaDu));
        const where = shown.view === "tong" ? "" : ` · mục ${CARD_VIEWS[shown.view]}${shown.pages.length > 1 ? ` ${page + 1}/${shown.pages.length}` : ""}`;
        if (DRY) { await sendCard(text, group, { buttons }); return { action: "in", view: shown.view, page, pages: shown.pages.length, ghiChu: `thẻ ngày ${m} (in thử${where})` }; }

        let id = current ? current.id : null, action = "";
        if (current && mode !== "move") {
            try { action = (await editCard(group, current.id, text, { buttons })).unchanged ? "khong-doi" : "sua"; }
            catch (e) { if (!tg.isMessageGone(e)) throw e; id = null; }          // thẻ bị xoá tay → gửi thẻ mới
        }
        if (!id || mode === "move") {
            const newId = await sendCard(text, group, { buttons });
            if (current && id) await deleteCard(group, current.id);                // /baocao: thẻ đổi chỗ, không thành tin thứ hai
            else if (sameChat && !current && saved.id) await clearCardButtons(group, saved.id);   // thẻ ngày cũ: gỡ nút
            action = current && id ? "chuyen" : "moi";
            id = newId;
        }
        markState((s) => {
            (s[CARD_KEY] = s[CARD_KEY] || {})[m] = { ngay: today, id, chat: String(group.id), luc: new Date().toISOString(), chuaDu, moc: snaps, xem: shown.view, trang: page };
            // Nhớ số đã chụp ở mốc trưa / chiều để mai cùng giờ so ▲▼. Số chưa đủ thì không nhớ — so với số thiếu là ▲ giả.
            if (newSnap && !chuaDu && slotKind(slot) !== "toi") (s.soMoc = s.soMoc || {})[slotNumbersKey(m, slot)] = { ngay: today, so: newSnap.so };
            // Thẻ ĐẦU ngày: nhớ khách cần gọi / nhắn lúc sáng để chiều tối thẻ chấm "sáng nay cần gọi N: đã lấy chưa".
            if (shown.section && !(s.vanDonSang && s.vanDonSang[m] && s.vanDonSang[m].ngay === today)) (s.vanDonSang = s.vanDonSang || {})[m] = { ngay: today, ...shown.section.ds };
            // Sổ nhắc khách: mục 📞 được mở LẦN ĐẦU trong ngày = câu nhắn soạn sẵn đã tới tay người gọi → khách tính thêm một lần nhắn.
            if (shown.daNhan && (s.vanDonDaGui || {})[m] !== today) {
                (s.vanDonDaGui = s.vanDonDaGui || {})[m] = today;
                (s.vanDonNhac = s.vanDonNhac || {})[m] = recordNudges((s.vanDonNhac || {})[m], shown.daNhan, today);
            }
        });
        return { action, id, chuaDu, view: shown.view, page, pages: shown.pages.length, ghiChu: `thẻ ngày ${m} (${ACTION_LABEL[action] || action}${where})` };
    });
}

// ─── Nút dưới thẻ: "the:capnhat" · "the:xem:<mục>" · "the:trang:<số>" ───
// Quyết định NGAY (trước mọi await) câu báo cho người bấm, việc lấy số chạy sau — Telegram đòi trả lời nút trong vài giây.
const REFRESH_GAP_MS = 20_000;
const lastRefresh = new Map();      // nước → { at, time }

/** @returns { answer: chữ hiện cho người bấm ("" = không hiện gì), done: Promise việc sửa thẻ (đã bắt lỗi) } */
function requestCardAction(m, pressedMessageId, sender = "?", data = "the:capnhat") {
    const card = cardOf(m), today = vnDateStr();
    const run = (opts, what) => sendDayCard(m, opts).then((r) => { log(`${what} ${r.ghiChu} — ${sender} bấm nút.`); }, (e) => { log(`Thẻ ${m} lỗi (${what.toLowerCase()}):`, e.message); });
    if (!(card && card.ngay === today)) return { answer: "Thẻ này của ngày cũ — thẻ hôm nay đang được gửi xuống cuối nhóm ⬇️", done: run({ mode: "auto" }, "Gửi") };
    const oldMessage = String(card.id) !== String(pressedMessageId);
    const toView = /^the:xem:([a-z]+)$/.exec(data), toPage = /^the:trang:(\d+)$/.exec(data);
    if (toView || toPage) {
        const view = toView ? toView[1] : card.xem || "tong", page = toPage ? Number(toPage[1]) : 0;
        if (!cardViews(m).includes(view)) return { answer: "Nhóm này không có mục đó.", done: Promise.resolve() };
        if (!oldMessage && view === (card.xem || "tong") && page === (Number(card.trang) || 0)) return { answer: "Đang ở đúng chỗ này — bấm 🔄 để lấy số mới nhất.", done: Promise.resolve() };
        return { answer: oldMessage ? "Thẻ này đã cũ — thẻ hôm nay ở phía dưới ⬇️" : "", done: run({ mode: "view", view, page }, "Đổi mục") };
    }
    const last = lastRefresh.get(m);
    if (last && Date.now() - last.at < REFRESH_GAP_MS) return { answer: `Vừa cập nhật lúc ${last.time} — vài giây nữa bấm lại nhé.`, done: Promise.resolve() };
    lastRefresh.set(m, { at: Date.now(), time: new Date(Date.now() + 7 * 3600000).toISOString().slice(11, 19) });
    return { answer: oldMessage ? "Thẻ này đã cũ — thẻ hôm nay ở phía dưới, đang cập nhật ⬇️" : "⏳ Đang lấy số mới nhất — thẻ đổi sau vài giây.", done: run({ mode: "refresh" }, "Cập nhật") };
}

/** Nước đang có thẻ hôm nay mang cờ "số chưa đủ" — vòng rà dựng lại, sync đủ thì thẻ tự sạch cảnh báo. */
const cardNeedsHeal = (m) => { const c = cardOf(m); return !!c && c.ngay === vnDateStr() && !!c.chuaDu; };

module.exports = { loadData, renderView, sendDayCard, requestCardAction, cardNeedsHeal, cardOf, CARD_KEY };
