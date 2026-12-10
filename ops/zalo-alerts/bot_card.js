// TIN NGÀY của bot.js — mỗi nhóm mỗi ngày MỘT tin, gửi một lần, bot tự sửa mỗi giờ; bấm nút thì CHÍNH tin đó đổi MÀN.
// Sỹ Anh, lần lượt: 30/11/2026 "gộp vận đơn vào báo cáo ads, các tin trong một ngày làm thành một tin" · "làm thành 1 tin đi, nó vẫn
// đang là 2 tin" · 01/12/2026 "gộp lại thành 1 nhóm chung cho tất cả các thị trường" · "cập nhật 1h 1 lần" · "mỗi ngày nó gửi 1
// lần và nó chỉ cập nhật theo giờ" · rồi chốt cách bày: "làm báo cáo ads tổng, vận đơn tổng và các nút về các thị trường riêng
// (trong thị trường riêng lại có các nút nhỏ như vận đơn, chi tiết camp…)".
//
// Tin đi theo BẢNG (bot_session.js → boardOf: một nhóm + mọi nước nhận tin ở nhóm đó), không theo nước. Hai tầng màn:
//   tầng TỔNG (nhóm chung)  📊 Ads tổng (màn mở mỗi sáng) · 📦 Vận đơn tổng — CHỈ số tổng, không lặp khối từng nước (daily_form.js)
//   một THỊ TRƯỜNG          📊 Tổng quan (daily_form.js) · 📦 Vận đơn (danh sách khách + câu nhắn soạn sẵn) · 📋 Camp · 🔥 Đốt tiền ·
//                           📅 Hôm qua · ⏰ Theo page (nước có moiGio) — khuôn tin rời sẵn có; màn dài hơn một tin thì lật TRANG
// Nút bấm (bot_config.js → cardButtons) không bao giờ sinh tin thứ hai, và không có nút "Cập nhật": số tự cập nhật theo giờ.
// Trạng thái bot: state.the[<mã nhóm>] = { ngay, id (mã tin Telegram), chat, luc, chuaDu, nuoc (ALL_MARKETS | mã nước), xem (màn),
// trang, soSanh: { moc, truoc: {<nước>: số cùng giờ hôm qua} } }.
//
//   mode "auto"  mốc tự chạy (08:30 gửi; HH:30 sửa — bot_slots.js): hôm nay CHƯA có tin → gửi tin mới ở màn đầu (lần duy nhất
//                trong ngày nhóm nghe chuông); đã có → sửa tại chỗ, GIỮ màn người ta đang xem. Kèm `slot` thì chụp số từng
//                nước tại mốc đó (state.soMoc) để mai cùng giờ in ▲▼, và lấy số cùng mốc hôm qua làm mốc so của tin.
//   mode "view"  bấm nút: CHÍNH tin đó đổi sang màn / trang ấy — dùng số vừa lấy (≤ 90 giây), quá thì lấy số mới.
//   mode "move"  gõ /baocao: gửi tin mới xuống cuối nhóm rồi xoá tin cũ — vẫn một tin, về màn đầu.
// Tin bị ai đó xoá tay thì lần cập nhật kế tiếp gửi tin mới. Sang ngày mới: tin hôm qua ở lại làm lịch sử, bị gỡ nút.
const CFG = require("./config");
const { buildAdsTotal, buildShipmentTotal, buildMarketOverview } = require("./daily_form");
const { buildShipmentBrief } = require("./shipment_card");
const { fetchShipments, buildShipmentMorning, recordNudges } = require("./shipment_alerts");
const { buildMarketAlert, burningCamps } = require("./daily_report_market");
const { skippedAccountsNote, systemHealthNotes } = require("./daily_report_stale");
const { dayBefore } = require("./commands");
const { MARKETS } = require("./rules");
const tg = require("./telegram");
const { B, I, unfold, splitMessage } = require("./tg_text");
const {
    DRY, SHIPMENT_CFG, SHIPMENT_MARKETS, log, ddmm, loadState, markState, vnDateStr, vnHHMM, formatHHMM, slotNumbersKey,
    cardButtons, cardViews, CARD_VIEWS, TOP_VIEWS, ALL_MARKETS, ownerOf,
} = require("./bot_config");
const { fetchStale, getRealtime } = require("./bot_sources");
const { enqueue, boardOf, sendCard, editCard, deleteCard, clearCardButtons } = require("./bot_session");
const { buildReport, buildHourly } = require("./bot_reports");

const CARD_KEY = "the";
const cardByKey = (key) => (loadState()[CARD_KEY] || {})[key] || null;
/** Tin của bảng có nước m (nhóm chung: mọi nước của nhóm trả cùng một tin). */
const cardOf = (m) => { const b = boardOf(m); return b ? cardByKey(b.key) : null; };
const settle = (p) => p.then((r) => ({ r }), (e) => ({ loi: e.message }));

// ─── Số của một nước lúc này ───
// Đổi màn / lật trang dùng lại số vừa lấy (90 giây) — bấm qua lại giữa các màn không hỏi Meta + POS live mỗi lần.
const DATA_TTL_MS = 90_000;
const dataCache = new Map();
const isWarm = (m, today = vnDateStr()) => { const hit = dataCache.get(m); return !!hit && hit.today === today && Date.now() - hit.at < DATA_TTL_MS; };
async function loadData(m, { fresh = true, today = vnDateStr(), getStale = fetchStale } = {}) {
    if (!fresh && isWarm(m, today)) return dataCache.get(m);
    const yesterday = dayBefore(today);
    const stale = await getStale();
    const [t, y] = await Promise.all([
        settle(buildReport(m, today, true, undefined, stale)),
        settle(buildReport(m, yesterday, false, undefined, stale, "", "", { khongCamp: true })),
    ]);
    // Không lấy được cả hôm nay lẫn hôm qua → không có gì để in cho nước này.
    if (!t.r && !y.r) throw new Error(`chưa lấy được số ads (${t.loi})`);
    let shipData = null, shipError = "";
    if (SHIPMENT_MARKETS.includes(m)) {
        try { shipData = await fetchShipments(SHIPMENT_CFG, today, fetch, m); }
        catch (e) { log(`Vận đơn ${m} lỗi — tin vẫn đi, thiếu phần vận đơn:`, e.message); shipError = e.message; }
    }
    // Camp Meta trực tiếp của hôm nay (một lượt gọi dùng chung cho mọi nước — bot_sources.js giữ 3 phút) → dòng / màn 🔥 đốt tiền,
    // cùng nguồn + cùng luật với lệnh /canhbao.
    const camps = await getRealtime(today).then((x) => x.campaigns || [], () => null);
    const data = { at: Date.now(), today, yesterday, stale, t, y, shipData, shipError, camps, yFull: null };
    dataCache.set(m, data);
    return data;
}
/** Số của nhiều nước, LẦN LƯỢT (máy chủ một nhân — không dồn sáu nước vào dashboard cùng lúc); tuổi sync hỏi một lần. Nước lỗi → { loi }. */
async function loadMany(markets, opts) {
    let stale;
    const getStale = () => (stale = stale || fetchStale());
    const out = {};
    for (const m of markets) out[m] = await loadData(m, { ...opts, getStale }).catch((e) => ({ loi: e.message }));
    return out;
}

const incomplete = (d) => !!(d && !d.loi && ((d.t.r && d.t.r.chuaDu) || (d.y.r && d.y.r.chuaDu)));
const syncTimeOf = (stale) => (stale && stale.lastOkTs ? formatHHMM(stale.lastOkTs) : "");

/** Dòng của một nước cho các màn của daily_form.js + phần vận đơn rút gọn (null = chưa theo dõi / chưa lấy được). */
function rowOf(m, d, today, compare) {
    const n = MARKETS[m];
    if (!d || d.loi) return { brief: null, row: { n, homNay: null, homQua: null, loi: d ? d.loi : "" } };
    const morning = (loadState().vanDonSang || {})[m];
    const brief = d.shipData ? buildShipmentBrief(d.shipData, { today, soNhac: (loadState().vanDonNhac || {})[m] || {}, phuTrach: ownerOf(m), quotaWarn: SHIPMENT_CFG.quotaWarn,
        sangNay: morning && morning.ngay === today ? morning : null, maxTen: SHIPMENT_CFG.maxTenTinNgay }) : null;
    const t = d.t.r;
    const burning = d.camps ? burningCamps(d.camps, CFG, m).burning : null;
    return { brief, row: {
        n, homNay: t ? t.team : null, chuaCoSo: !!(t && t.chuaCoSoHomNay), homQua: d.y.r ? d.y.r.team : null, loi: d.t.loi || d.y.loi || "",
        truoc: (compare.truoc || {})[m] || null, nguoi: t && !t.chuaCoSoHomNay ? t.rows || [] : [], khongGan: t ? t.khongGan : null,
        vanDon: brief || (SHIPMENT_MARKETS.includes(m) ? { loi: d.shipError || "dashboard không trả lời" } : null),
        dotTien: burning ? { so: burning.length, tien: burning.reduce((s, c) => s + (c.spend_vnd || 0), 0) } : null,
    } };
}

/** Màn tầng TỔNG ("ads" | "vandon"). datas: { <nước>: số | { loi } }. → { view, pages: [một tin], counts, briefs, daNhan }. */
function renderTop(wantView, markets, datas, today, compare) {
    const briefs = {};
    const rows = markets.map((m) => { const x = rowOf(m, datas[m], today, compare); if (x.brief) briefs[m] = x.brief; return x.row; });
    const good = markets.map((m) => datas[m]).filter((d) => d && !d.loi);
    const stale = good.length ? good[0].stale : null;
    const view = TOP_VIEWS[wantView] ? wantView : "ads";
    const o = { today, yesterday: dayBefore(today), nowTime: vnHHMM(), syncTime: syncTimeOf(stale), soSanh: compare.moc ? `${compare.moc} hôm qua` : "", rows };
    const text = view === "vandon" ? buildShipmentTotal({ ...o, ghiChu: [] })
        : buildAdsTotal({ ...o, ghiChu: [...good.map((d) => (d.t.r && d.t.r.canhBaoSo) || ""), skippedAccountsNote(stale), ...markets.map((m) => systemHealthNotes(stale, MARKETS[m].ma))] });
    const calls = Object.fromEntries(Object.entries(briefs).map(([m, b]) => [m, b.dem.viec]));
    return { view, pages: [splitMessage(text)[0]], counts: { goi: calls }, briefs, daNhan: null };
}

/** Một màn của MỘT thị trường từ số đã lấy → { view, pages: [mỗi cái vừa một tin], counts, briefs, daNhan }.
 *  opts (tin theo mốc của nhóm thứ hai — tin đó không tự cập nhật theo giờ): ghiGio = chữ cuối dòng giờ của màn Tổng quan, thuLai = lời hẹn khi thiếu số. */
async function renderMarket(m, d, wantView, today, compare, { ghiGio = "", thuLai = "bot thử lại ở lượt cập nhật kế tiếp" } = {}) {
    const n = MARKETS[m];
    const { row, brief } = rowOf(m, d, today, compare);
    const counts = { soCamp: d.t.r ? d.t.r.camps.length : 0, viec: brief ? brief.dem.viec : 0, dotTien: row.dotTien ? row.dotTien.so : 0 };
    const view = cardViews(m).includes(wantView) ? wantView : "tong";
    const missing = (what, why) => `${B(`${CARD_VIEWS[view]} · ${n.flag} ${n.ten.toUpperCase()} · ${ddmm(today)}`)}\n${I(`⚠️ chưa lấy được ${what} (${why || "dashboard không trả lời"}) — ${thuLai}`)}`;
    let text, daNhan = null;
    if (view === "camp") text = d.t.r ? unfold(d.t.r.tinGop) : missing("số hôm nay", d.t.loi);
    else if (view === "vandon") {
        if (!d.shipData) text = missing("danh sách vận đơn", d.shipError);
        else {
            const r = buildShipmentMorning(d.shipData, { today, soNhac: (loadState().vanDonNhac || {})[m] || {}, phuTrach: ownerOf(m), quotaWarn: SHIPMENT_CFG.quotaWarn,
                maxGoi: SHIPMENT_CFG.maxGap, maxMoiToi: SHIPMENT_CFG.maxMoiToi, tieuDe: `📦 ${n.flag} VẬN ĐƠN ${n.ten.toUpperCase()} · ${vnHHMM()} ${ddmm(today)}` });
            text = r.text; daNhan = r.daNhan;
        }
    } else if (view === "homqua") {
        // Bản đủ của hôm qua cần camp của hôm qua (Meta + POS live) — chỉ hỏi khi có người mở màn này.
        if (!d.yFull) d.yFull = await settle(buildReport(m, d.yesterday, false, undefined, d.stale));
        text = d.yFull.r ? unfold(d.yFull.r.tinGop) : missing("số hôm qua", d.yFull.loi);
    } else if (view === "dottien") text = d.camps ? buildMarketAlert(d.camps, CFG, m, today) : missing("camp từ Meta", "realtime không trả lời");
    else if (view === "page") {
        try { text = (await buildHourly(m)).text; } catch (e) { text = missing("số theo page", e.message); }
    } else {
        text = buildMarketOverview({ today, yesterday: dayBefore(today), nowTime: vnHHMM(), syncTime: syncTimeOf(d.stale), soSanh: compare.moc ? `${compare.moc} hôm qua` : "", row, ghiGio,
            ghiChu: [(d.t.r && d.t.r.canhBaoSo) || "", skippedAccountsNote(d.stale), systemHealthNotes(d.stale, n.ma)] });
    }
    return { view, pages: splitMessage(text), counts, briefs: brief ? { [m]: brief } : {}, daNhan };
}

/** Sổ nhắc khách (gọi trong markState): màn 📦 Vận đơn của một nước được mở LẦN ĐẦU trong ngày = câu nhắn soạn sẵn đã tới tay
 *  người gọi → khách tính thêm một lần nhắn. Mở ở nhóm nào cũng tính, cả ngày một lần (tin ngày + tin theo mốc dùng chung). */
function noteNudges(s, m, daNhan, today) {
    if (!daNhan || (s.vanDonDaGui || {})[m] === today) return;
    (s.vanDonDaGui = s.vanDonDaGui || {})[m] = today;
    (s.vanDonNhac = s.vanDonNhac || {})[m] = recordNudges((s.vanDonNhac || {})[m], daNhan, today);
}

const ACTION_LABEL = { moi: "gửi tin mới", sua: "sửa tại chỗ", "khong-doi": "số chưa đổi", chuyen: "chuyển xuống cuối nhóm", in: "in thử" };

/**
 * Gửi / sửa / đổi màn / chuyển tin ngày của một BẢNG — xem ba mode ở đầu file.
 * market + view: màn muốn mở (market = ALL_MARKETS là tầng tổng: view "ads" | "vandon"); không truyền → giữ màn đang mở, tin mới về màn đầu.
 * Trả { action, id, nuoc, view, page, pages, ghiChu, chuaDu }.
 */
function sendBoardCard(board, { mode = "auto", slot = "", market: wantMarket = "", view: wantView = "", page: wantPage = 0 } = {}) {
    const { group, markets, key } = board;
    const shared = markets.length > 1;
    const home = shared ? { nuoc: ALL_MARKETS, xem: "ads" } : { nuoc: markets[0], xem: "tong" };
    const allowed = (x) => (x === ALL_MARKETS ? shared : markets.includes(x));
    return enqueue(async () => {
        const today = vnDateStr(), yesterday = dayBefore(today);
        const saved = cardByKey(key);
        const current = saved && saved.ngay === today ? saved : null;
        // Màn + trang: lượt tự cập nhật GIỮ chỗ người ta đang xem; tin mới và /baocao về màn đầu.
        const keep = !!current && mode !== "move";
        let shown = home.nuoc, view = home.xem, page = 0;
        if (mode === "view") {
            shown = wantMarket && allowed(wantMarket) ? wantMarket : keep && allowed(current.nuoc) ? current.nuoc : home.nuoc;
            view = wantView || (shown === ALL_MARKETS ? "ads" : "tong");
            page = Number(wantPage) || 0;
        } else if (keep && allowed(current.nuoc)) { shown = current.nuoc; view = current.xem || home.xem; page = Number(current.trang) || 0; }

        // Số: lượt có mốc chụp MỌI nước của bảng; còn lại chỉ cần số của màn đang mở (tầng tổng = mọi nước).
        const snapping = mode === "auto" && !!slot;
        const need = shown === ALL_MARKETS || snapping ? markets : [shown];
        const datas = await loadMany(need, { fresh: mode !== "view", today });
        const failed = need.filter((m) => datas[m].loi);
        // Hỏng số của MỌI nước cần cho màn này → không có gì để gửi: ném lỗi cho mốc thử lại vòng sau.
        if (shown === ALL_MARKETS ? failed.length === need.length : !!datas[shown].loi) throw new Error(datas[shown === ALL_MARKETS ? need[0] : shown].loi);
        for (const m of failed) log(`Tin ngày "${group.name}": ${m} ${datas[m].loi} — bỏ qua nước này lượt này.`);

        // ▲▼ so với số bot đã chụp CÙNG GIỜ hôm qua (state.soMoc) — so số 13:30 với cả ngày hôm qua thì chữ nào cũng ▼ nửa, đọc
        // thành báo động giả. Lượt có mốc lấy mốc mới + chụp số hôm nay; lượt không mốc (bấm nút, /baocao, dựng lại) giữ mốc đang so.
        let compare = current && current.soSanh ? current.soSanh : { moc: "", truoc: {} };
        const snaps = {};
        if (snapping) {
            compare = { moc: slot, truoc: {} };
            for (const m of markets) {
                const before = (loadState().soMoc || {})[slotNumbersKey(m, slot)];
                if (before && before.ngay === yesterday) compare.truoc[m] = before.so;
                const d = datas[m];
                // Số chưa đủ thì không nhớ — mai so với số thiếu là ▲ giả.
                if (d && !d.loi && d.t.r && !d.t.r.chuaCoSoHomNay && !incomplete(d)) snaps[m] = d.t.r.so;
            }
        }
        const rendered = shown === ALL_MARKETS ? renderTop(view, markets, datas, today, compare) : await renderMarket(shown, datas[shown], view, today, compare);
        page = Math.min(Math.max(0, page), rendered.pages.length - 1);
        const text = rendered.pages[page];
        const buttons = cardButtons(shown, { view: rendered.view, page, pages: rendered.pages.length, ...rendered.counts, markets });
        const chuaDu = (shown === ALL_MARKETS ? markets : [shown]).some((m) => incomplete(datas[m]));
        const screen = shown === ALL_MARKETS ? TOP_VIEWS[rendered.view] : `${shown} ${CARD_VIEWS[rendered.view]}${rendered.pages.length > 1 ? ` ${page + 1}/${rendered.pages.length}` : ""}`;
        const label = `${shared ? "nhóm chung" : markets[0]} · màn ${screen}`;
        const result = { nuoc: shown, view: rendered.view, page, pages: rendered.pages.length, chuaDu };
        if (DRY) { await sendCard(text, group, { buttons }); return { ...result, action: "in", ghiChu: `tin ngày ${label} (in thử)` }; }

        let id = current ? current.id : null, action = "";
        if (current && mode !== "move") {
            try { action = (await editCard(group, current.id, text, { buttons })).unchanged ? "khong-doi" : "sua"; }
            catch (e) { if (!tg.isMessageGone(e)) throw e; id = null; }          // tin bị xoá tay → gửi tin mới
        }
        if (!id || mode === "move") {
            const newId = await sendCard(text, group, { buttons });
            if (current && id) await deleteCard(group, current.id);                // /baocao: tin đổi chỗ, không thành tin thứ hai
            else if (saved && !current && saved.id) await clearCardButtons(group, saved.id);   // tin của ngày cũ: gỡ nút
            action = current && id ? "chuyen" : "moi";
            id = newId;
        }
        markState((s) => {
            (s[CARD_KEY] = s[CARD_KEY] || {})[key] = { ngay: today, id, chat: String(group.id), luc: new Date().toISOString(), chuaDu, nuoc: shown, xem: rendered.view, trang: page, soSanh: compare };
            for (const [m, so] of Object.entries(snaps)) (s.soMoc = s.soMoc || {})[slotNumbersKey(m, slot)] = { ngay: today, so };
            // Tin ĐẦU ngày: nhớ khách cần gọi / nhắn lúc sáng để chiều tối tin chấm "sáng nay cần gọi N: đã lấy chưa".
            for (const [m, brief] of Object.entries(rendered.briefs)) {
                if (!(s.vanDonSang && s.vanDonSang[m] && s.vanDonSang[m].ngay === today)) (s.vanDonSang = s.vanDonSang || {})[m] = { ngay: today, ...brief.ds };
            }
            noteNudges(s, shown, rendered.daNhan, today);
        });
        return { ...result, action, id, ghiChu: `tin ngày ${label} (${ACTION_LABEL[action] || action})` };
    });
}

/** Tin của bảng có nước m. */
function sendDayCard(m, opts = {}) {
    const board = boardOf(m);
    if (!board) return Promise.reject(new Error(`chưa có nhóm Telegram cho ${m} — chọn ở /admin → Khoá kết nối → Telegram`));
    return sendBoardCard(board, opts);
}

// ─── Nút dưới tin: "the:tong:<ads|vandon>" · "the:nuoc:<mã>" · "the:xem:<màn>:<mã>" · "the:trang:<số>:<mã>:<màn>" ───
// Quyết định NGAY (trước mọi await) câu báo cho người bấm, việc lấy số chạy sau — Telegram đòi trả lời nút trong vài giây.
/** m: một nước bất kỳ của nhóm có nút bị bấm. @returns { answer: chữ hiện cho người bấm ("" = không hiện gì), done: Promise việc sửa tin (đã bắt lỗi) } */
function requestCardAction(m, pressedMessageId, sender = "?", data = "") {
    const board = boardOf(m);
    if (!board) return { answer: "Nhóm này chưa được chọn nhận báo cáo.", done: Promise.resolve() };
    const card = cardByKey(board.key), today = vnDateStr(), shared = board.markets.length > 1;
    const run = (opts, what) => sendBoardCard(board, opts).then((r) => { log(`${what} ${r.ghiChu} — ${sender} bấm nút.`); }, (e) => { log(`Tin ngày "${board.group.name}" lỗi (${what.toLowerCase()}):`, e.message); });
    if (!(card && card.ngay === today)) return { answer: "Tin này của ngày cũ — tin hôm nay đang được gửi xuống cuối nhóm ⬇️", done: run({ mode: "auto" }, "Gửi") };
    const toTop = /^the:tong:([a-z]+)$/.exec(data), toMarket = /^the:nuoc:([A-Z]+)$/.exec(data);
    const toView = /^the:xem:([a-z]+):([A-Z]+)$/.exec(data), toPage = /^the:trang:(\d+):([A-Z]+):([a-z]+)$/.exec(data);
    if (!(toTop || toMarket || toView || toPage)) return { answer: "Nút này của bản cũ — dùng các nút dưới tin hôm nay.", done: Promise.resolve() };
    const market = toTop ? ALL_MARKETS : (toMarket || toView || toPage)[toMarket ? 1 : 2];
    if (market === ALL_MARKETS ? !shared : !board.markets.includes(market)) return { answer: "Nhóm này không có thị trường đó.", done: Promise.resolve() };
    const view = toTop ? (TOP_VIEWS[toTop[1]] ? toTop[1] : "ads") : toMarket ? "tong" : toView ? toView[1] : toPage[3];
    const page = toPage ? Number(toPage[1]) : 0;
    if (market !== ALL_MARKETS && !cardViews(market).includes(view)) return { answer: "Thị trường này không có mục đó.", done: Promise.resolve() };
    const oldMessage = String(card.id) !== String(pressedMessageId);
    const openMarket = card.nuoc || (shared ? ALL_MARKETS : board.markets[0]), openView = card.xem || (openMarket === ALL_MARKETS ? "ads" : "tong");
    if (!oldMessage && market === openMarket && view === openView && page === (Number(card.trang) || 0)) return { answer: "Đang ở đúng màn này — số tự cập nhật mỗi giờ.", done: Promise.resolve() };
    const ready = (market === ALL_MARKETS ? board.markets : [market]).every((x) => isWarm(x, today));
    return { answer: oldMessage ? "Tin này đã cũ — tin hôm nay ở phía dưới ⬇️" : ready ? "" : "⏳ Đang lấy số — tin đổi sau vài giây.", done: run({ mode: "view", market, view, page }, "Đổi màn") };
}

/** Bảng đã có tin của hôm nay chưa. Mốc tự cập nhật mỗi giờ chỉ SỬA tin: lượt rơi trước giờ gửi (08:30) không được tự gửi tin đầu
 *  ngày — không thì cả nhóm nghe chuông sớm hơn giờ đã hẹn. */
const hasCardToday = (board) => { const c = cardByKey(board.key); return !!c && c.ngay === vnDateStr(); };

/** Bảng (hoặc bảng của nước m) đang có tin hôm nay mang cờ "số chưa đủ" — vòng rà dựng lại, sync đủ thì tin tự sạch cảnh báo. */
function cardNeedsHeal(target) {
    const board = typeof target === "string" ? boardOf(target) : target;
    const c = board ? cardByKey(board.key) : null;
    return !!c && c.ngay === vnDateStr() && !!c.chuaDu;
}

module.exports = {
    loadData, renderTop, renderMarket, sendBoardCard, sendDayCard, requestCardAction, cardNeedsHeal, hasCardToday, cardOf, CARD_KEY,
    loadMany, rowOf, incomplete, syncTimeOf, isWarm, noteNudges,          // bot_digest.js (tin theo mốc của nhóm thứ hai) dựng từ cùng bộ số + cùng các màn
};
