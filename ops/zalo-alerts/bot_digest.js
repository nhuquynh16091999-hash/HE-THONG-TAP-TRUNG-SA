// TIN THEO MỐC — NHÓM THỨ HAI của bot.js (10/12/2026).
// Sỹ Anh: "tạo 1 nhóm mới để làm nơi gửi báo cáo vào, tách riêng với nhóm cũ" · "tự động gửi mỗi ngày 3 tin là 8h sáng, 13h30
// chiều và 22h đêm". Nhóm chọn ở /admin → Khoá kết nối → Telegram (dòng DIGEST_GROUP của kho — bot_session.js → getDigestGroup).
//
// Khác tin ngày của nhóm chung (bot_card.js: một tin, sửa tại chỗ mỗi giờ, đổi màn bằng nút):
//   · tới mỗi mốc (config.json → tinTheoMoc.at, rà ở bot_slots.js) bot GỬI MỘT TIN MỚI — nhóm nghe chuông, tin cũ ở lại làm lịch sử
//   · không nút bấm, gửi rồi không sửa → tin in luôn số TỪNG thị trường (daily_form.js → buildSlotDigest)
//   · nhóm này không phải nhóm của nước nào: không có tin ngày, bot không nghe lệnh ở đó
// Số lấy bằng đúng bộ của tin ngày (bot_card.js → loadMany, rowOf) — hai nhóm không bao giờ lệch số nhau. ▲▼ so với số bot đã chụp
// ở CHÍNH MỐC NÀY hôm qua: state.soMoc["<nước>|moc:<mốc>"] — khoá riêng, không đụng số chụp mỗi giờ của tin ngày.
const { buildSlotDigest } = require("./daily_form");
const { skippedAccountsNote, systemHealthNotes } = require("./daily_report_stale");
const { dayBefore } = require("./commands");
const { MARKETS } = require("./rules");
const { DRY, MARKET_CODES, log, loadState, markState, vnDateStr, vnHHMM, slotNumbersKey, nextDigestSlot } = require("./bot_config");
const { enqueue, sendCard } = require("./bot_session");
const { loadMany, rowOf, incomplete, syncTimeOf } = require("./bot_card");

const snapKey = (m, slot) => slotNumbersKey(m, `moc:${slot}`);

/**
 * Gửi MỘT tin báo cáo vào nhóm tin theo mốc.
 * slot "13:30": mốc tự chạy — tiêu đề ghi mốc, ▲▼ so với mốc này hôm qua, chụp số hôm nay cho ngày mai (record = false: không chụp,
 *               dùng khi chạy tay một mốc ngoài giờ của nó). slot "": gửi tay (nút "Gửi thử" trên trang, dòng lệnh) — tiêu đề ghi giờ gửi, không ▲▼.
 * Hỏng số của MỌI nước → ném lỗi (mốc chưa đánh dấu, vòng rà sau thử lại). Trả { ghiChu, chuaDu }.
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
        await sendCard(text, group);            // đúng MỘT tin (khuôn luôn vừa khung), không nút
        if (!DRY && Object.keys(snaps).length) {
            markState((s) => { for (const [m, so] of Object.entries(snaps)) (s.soMoc = s.soMoc || {})[snapKey(m, slot)] = { ngay: today, so }; });
        }
        const chuaDu = good.some(incomplete);
        return { chuaDu, ghiChu: `tin theo mốc${slot ? ` ${slot}` : " (gửi tay)"} → "${group.name}"${DRY ? " (in thử)" : ""}${chuaDu ? " · số chưa đủ, tin có dòng cảnh báo" : ""}` };
    });
}

module.exports = { sendSlotDigest, snapKey };
