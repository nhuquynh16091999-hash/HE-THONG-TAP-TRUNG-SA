// TIN THEO MỐC — NHÓM THỨ HAI của bot.js (10/12/2026).
// Sỹ Anh: "tạo 1 nhóm mới để làm nơi gửi báo cáo vào, tách riêng với nhóm cũ" · "tự động gửi mỗi ngày 3 tin là 8h sáng, 13h30
// chiều và 22h đêm". Nhóm chọn ở /admin → Khoá kết nối → Telegram (dòng DIGEST_GROUP của kho — bot_session.js → getDigestGroup).
//
// Khác tin ngày của nhóm chung (bot_card.js: một tin, sửa tại chỗ mỗi giờ):
//   · tới mỗi mốc (config.json → tinTheoMoc.at, rà ở bot_slots.js) bot GỬI MỘT TIN MỚI — nhóm nghe chuông, tin cũ ở lại làm lịch sử;
//     bot không tự sửa tin này theo giờ
//   · tin in luôn số TỪNG thị trường (daily_form.js → buildSlotDigest) — đây là màn BÁO CÁO của tin
//   · nhóm này không phải nhóm của nước nào: không có tin ngày, bot không nghe lệnh GÕ ở đó
// NÚT BẤM như tin ngày (Sỹ Anh 10/12/2026, xem bản in thử: "ở chỗ này làm thêm các nút như giao diện cũ"): dưới tin mỗi thị trường
// một nút. Bấm thì CHÍNH tin đó đổi sang màn của thị trường ấy — đúng các màn + nút nhỏ của tin ngày (bot_card.js → renderMarket:
// 📊 Tổng quan · 📦 Vận đơn · 📋 Camp · 🔥 Đốt tiền · 📅 Hôm qua · ⏰ Theo page), số lấy LÚC BẤM. "⬅️ Tổng" đưa tin về ĐÚNG bản báo cáo
// của mốc: chữ đã lưu, không lấy số lại — báo cáo 08:00 mãi là số của 08:00. Không có hàng [Ads tổng] [Vận đơn tổng]: báo cáo in
// sẵn cả hai. Chỉ tin MỚI NHẤT có nút: tin mốc sau tới thì tin trước được trả về bản báo cáo + gỡ nút. Nút không sinh tin thứ hai.
// Trạng thái: state.theMoc[<mã nhóm>] = { ngay, moc, id (mã tin Telegram), chat, luc, goc (chữ bản báo cáo), nuoc (ALL_MARKETS =
// màn báo cáo | mã nước), xem (màn), trang }.
// Số lấy bằng đúng bộ của tin ngày (bot_card.js → loadMany, rowOf) — hai nhóm không bao giờ lệch số nhau. ▲▼ của bản báo cáo so với số
// bot đã chụp ở CHÍNH MỐC NÀY hôm qua: state.soMoc["<nước>|moc:<mốc>"] — khoá riêng, không đụng số chụp mỗi giờ của tin ngày.
const { buildSlotDigest } = require("./daily_form");
const { skippedAccountsNote, systemHealthNotes } = require("./daily_report_stale");
const { dayBefore } = require("./commands");
const { MARKETS } = require("./rules");
const tg = require("./telegram");
const {
    DRY, MARKET_CODES, log, loadState, markState, vnDateStr, vnHHMM, slotNumbersKey, nextDigestSlot,
    cardButtons, digestButtons, cardViews, CARD_VIEWS, ALL_MARKETS,
} = require("./bot_config");
const { enqueue, sendCard, editCard, clearCardButtons } = require("./bot_session");
const { loadMany, rowOf, incomplete, syncTimeOf, isWarm, renderMarket, cardOf, noteNudges } = require("./bot_card");

const snapKey = (m, slot) => slotNumbersKey(m, `moc:${slot}`);
const DIGEST_KEY = "theMoc";
const HOME = { nuoc: ALL_MARKETS, xem: "moc", trang: 0 };       // màn báo cáo
const digestCardOf = (group) => (loadState()[DIGEST_KEY] || {})[String(group.id)] || null;
const isCurrent = (card, messageId) => !!card && String(card.id) === String(messageId);

/** Tin mốc trước ở lại làm lịch sử: đang mở màn của một thị trường thì trả về bản báo cáo của nó; gỡ nút. Hỏng thì ghi log — tin mới đã đi. */
async function retire(group, prev) {
    if (!prev || !prev.id) return;
    try {
        if (prev.goc && prev.nuoc && prev.nuoc !== ALL_MARKETS) await editCard(group, prev.id, prev.goc);        // sửa tin không kèm nút = gỡ nút
        else await clearCardButtons(group, prev.id);
    } catch (e) { if (!tg.isMessageGone(e)) log(`Tin theo mốc "${group.name}": chưa trả được tin trước về bản báo cáo (${e.message}).`); }
}

/**
 * Gửi MỘT tin báo cáo MỚI vào nhóm tin theo mốc, kèm nút từng thị trường; tin trước đó thôi mang nút.
 * slot "13:30": mốc tự chạy — tiêu đề ghi mốc, ▲▼ so với mốc này hôm qua, chụp số hôm nay cho ngày mai (record = false: không chụp,
 *               dùng khi chạy tay một mốc ngoài giờ của nó). slot "": gửi tay (nút "Gửi thử" trên trang, dòng lệnh) — tiêu đề ghi giờ gửi, không ▲▼.
 * Hỏng số của MỌI nước → ném lỗi (mốc chưa đánh dấu, vòng rà sau thử lại). Trả { ghiChu, chuaDu, id }.
 */
function sendSlotDigest(group, { slot = "", record = !!slot } = {}) {
    return enqueue(async () => {
        const today = vnDateStr(), yesterday = dayBefore(today), markets = MARKET_CODES;
        // fresh: false — mốc trùng giờ sửa tin ngày (13:30) dùng lại số tin ngày vừa lấy (≤ 90 giây), không hỏi dashboard lần hai.
        const datas = await loadMany(markets, { fresh: false, today });
        const failed = markets.filter((m) => datas[m].loi);
        if (failed.length === markets.length) throw new Error(datas[markets[0]].loi);
        for (const m of failed) log(`Tin theo mốc "${group.name}": ${m} ${datas[m].loi} — tin vẫn đi, ghi rõ nước này chưa có số.`);

        const compare = { moc: slot, truoc: {} }, snaps = {};
        if (slot) {
            for (const m of markets) {
                const before = (loadState().soMoc || {})[snapKey(m, slot)];
                if (before && before.ngay === yesterday) compare.truoc[m] = before.so;
                const d = datas[m];
                // Số chưa đủ thì không nhớ — mai so với số thiếu là ▲ giả (cùng luật với tin ngày).
                if (record && d && !d.loi && d.t.r && !d.t.r.chuaCoSoHomNay && !incomplete(d)) snaps[m] = d.t.r.so;
            }
        }
        const rows = markets.map((m) => rowOf(m, datas[m], today, compare).row);
        const good = markets.map((m) => datas[m]).filter((d) => !d.loi);
        const stale = good[0].stale, nowTime = vnHHMM();
        const text = buildSlotDigest({
            today, yesterday, nowTime, syncTime: syncTimeOf(stale), moc: slot, ke: nextDigestSlot(slot || nowTime),
            soSanh: Object.keys(compare.truoc).length ? `${slot} hôm qua` : "", rows,
            ghiChu: [...good.map((d) => (d.t.r && d.t.r.canhBaoSo) || ""), skippedAccountsNote(stale), ...markets.map((m) => systemHealthNotes(stale, MARKETS[m].ma))],
        });
        const prev = digestCardOf(group);
        const id = await sendCard(text, group, { buttons: digestButtons(markets) });            // đúng MỘT tin (khuôn luôn vừa khung)
        if (!DRY) {
            await retire(group, prev);
            markState((s) => {
                // Mỗi lúc MỘT tin có nút: ghi đè cả mục (nhóm tin theo mốc cũ, nếu vừa đổi nhóm trên trang, không còn ai nghe).
                s[DIGEST_KEY] = { [String(group.id)]: { ngay: today, moc: slot, id, chat: String(group.id), luc: new Date().toISOString(), goc: text, ...HOME } };
                for (const [m, so] of Object.entries(snaps)) (s.soMoc = s.soMoc || {})[snapKey(m, slot)] = { ngay: today, so };
            });
        }
        const chuaDu = good.some(incomplete);
        return { chuaDu, id, ghiChu: `tin theo mốc${slot ? ` ${slot}` : " (gửi tay)"} → "${group.name}"${DRY ? " (in thử)" : ""}${chuaDu ? " · số chưa đủ, tin có dòng cảnh báo" : ""}` };
    });
}

// ─── Nút dưới tin: cùng chữ nút với tin ngày — "the:nuoc:<mã>" · "the:xem:<màn>:<mã>" · "the:trang:<số>:<mã>:<màn>" · "the:tong:…" (⬅️ Tổng) ───

/** Về màn BÁO CÁO: đúng chữ đã gửi lúc mốc — không lấy số lại. */
async function showReport(group, messageId) {
    const card = digestCardOf(group);
    if (!isCurrent(card, messageId)) return "";              // tin mốc mới vừa tới — tin này đã được trả về báo cáo, hết nút
    if (!card.goc) throw new Error("không còn giữ bản báo cáo của tin này");
    await editCard(group, card.id, card.goc, { buttons: digestButtons(MARKET_CODES) });
    markState((s) => { const c = (s[DIGEST_KEY] || {})[String(group.id)]; if (c && isCurrent(c, messageId)) Object.assign(c, HOME); });
    return `"${group.name}" về màn báo cáo${card.moc ? ` ${card.moc}` : ""}`;
}

/** Đổi CHÍNH tin đó sang một màn của thị trường m — số vừa lấy (≤ 90 giây), quá thì lấy số mới. */
async function showMarket(group, messageId, m, wantView, wantPage) {
    const card = digestCardOf(group);
    if (!isCurrent(card, messageId)) return "";
    const today = vnDateStr();
    const d = (await loadMany([m], { fresh: false, today }))[m];
    if (d.loi) throw new Error(d.loi);
    // ▲▼ ở màn của một thị trường: mượn mốc so của tin ngày đang chạy ở nhóm chung (số chụp mỗi giờ) — hai nhóm in cùng một ▲▼.
    // Số chụp của mốc báo cáo không dùng ở đây: bấm lúc 12:00 mà so với 08:00 hôm qua thì chữ nào cũng ▲, đọc thành tin vui giả.
    const dayCard = cardOf(m);
    const compare = dayCard && dayCard.ngay === today && dayCard.soSanh ? dayCard.soSanh : { moc: "", truoc: {} };
    const rendered = await renderMarket(m, d, wantView, today, compare, { ghiGio: "số lấy lúc bấm nút", thuLai: "bấm lại nút này để thử lại" });
    const page = Math.min(Math.max(0, Number(wantPage) || 0), rendered.pages.length - 1);
    const buttons = cardButtons(m, { view: rendered.view, page, pages: rendered.pages.length, ...rendered.counts, markets: MARKET_CODES, back: true });
    const edited = await editCard(group, card.id, rendered.pages[page], { buttons });
    markState((s) => {
        const c = (s[DIGEST_KEY] || {})[String(group.id)];
        if (c && isCurrent(c, messageId)) Object.assign(c, { nuoc: m, xem: rendered.view, trang: page });
        noteNudges(s, m, rendered.daNhan, today);
    });
    return `"${group.name}" · màn ${m} ${CARD_VIEWS[rendered.view]}${rendered.pages.length > 1 ? ` ${page + 1}/${rendered.pages.length}` : ""}${edited && edited.unchanged ? " (số chưa đổi)" : ""}`;
}

/**
 * Có người bấm nút dưới một tin của nhóm tin theo mốc. Quyết định NGAY (trước mọi await) câu báo cho người bấm — Telegram đòi trả
 * lời nút trong vài giây — việc sửa tin chạy sau.
 * @returns { answer: chữ hiện cho người bấm ("" = không hiện gì), done: Promise việc sửa tin (đã bắt lỗi) }
 */
function requestDigestAction(group, pressedMessageId, sender = "?", data = "") {
    const idle = (answer) => ({ answer, done: Promise.resolve() });
    const card = digestCardOf(group), today = vnDateStr();
    // Chỉ tin MỚI NHẤT có nút. Nút còn sót trên tin cũ hơn (lần gỡ hụt vì mạng) → nhắc người bấm + gỡ nốt.
    if (!isCurrent(card, pressedMessageId)) {
        return { answer: "Tin này đã cũ — bấm nút dưới tin báo cáo mới nhất ⬇️", done: Promise.resolve().then(() => clearCardButtons(group, pressedMessageId)).catch(() => {}) };
    }
    const toTop = /^the:tong:[a-z]+$/.test(data), toMarket = /^the:nuoc:([A-Z]+)$/.exec(data);
    const toView = /^the:xem:([a-z]+):([A-Z]+)$/.exec(data), toPage = /^the:trang:(\d+):([A-Z]+):([a-z]+)$/.exec(data);
    if (!(toTop || toMarket || toView || toPage)) return idle("Nút này của bản cũ — dùng các nút dưới tin báo cáo mới nhất.");
    const run = (job, what) => enqueue(job).then((note) => { if (note) log(`Tin theo mốc ${note} — ${sender} bấm nút.`); }, (e) => { log(`Tin theo mốc "${group.name}" lỗi (${what}):`, e.message); });
    const atReport = !card.nuoc || card.nuoc === ALL_MARKETS;
    if (toTop) return atReport ? idle("Đang ở màn báo cáo.") : { answer: "", done: run(() => showReport(group, pressedMessageId), "về báo cáo") };

    const market = (toMarket || toView || toPage)[toMarket ? 1 : 2];
    if (!MARKET_CODES.includes(market)) return idle("Thị trường này không còn trong báo cáo.");
    const view = toMarket ? "tong" : toView ? toView[1] : toPage[3];
    if (!cardViews(market).includes(view)) return idle("Thị trường này không có mục đó.");
    const page = toPage ? Number(toPage[1]) : 0;
    const warm = isWarm(market, today);
    // Tin này không tự cập nhật theo giờ: bấm lại đúng màn đang mở = lấy số mới (số vừa lấy trong 90 giây thì thôi).
    if (!atReport && market === card.nuoc && view === card.xem && page === (Number(card.trang) || 0) && warm) return idle("Đang ở đúng màn này — số vừa lấy xong.");
    return { answer: warm ? "" : "⏳ Đang lấy số — tin đổi sau vài giây.", done: run(() => showMarket(group, pressedMessageId, market, view, page), "đổi màn") };
}

module.exports = { sendSlotDigest, requestDigestAction, snapKey, DIGEST_KEY };
