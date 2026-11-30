// Mốc tự gửi của bot.js (tách 16/11/2026): vòng rà 5' xem mốc nào tới hạn, mốc nào đã gửi.
const { slotAction } = require("./schedule");
const {
    DR, HOURLY_CFG, MARKET_CODES, HOURLY_MARKETS, log,
    loadState, markState, vnDateStr, vnHHMM, inQuietHours, DAILY_AT, INTRADAY_SLOTS, hourlySlots,
} = require("./bot_config");
const { getMarketGroups } = require("./bot_session");
const { sendDayCard, cardNeedsHeal } = require("./bot_card");

// ─── Mốc tự gửi ───
// Rà theo vòng 5' chứ không hẹn giờ: pm2 restart lúc 08:29 là mất sạch timer. Đổi lại vòng
// rà tự lo hai việc: chống bắn lại (state ghi TỪNG mốc, TỪNG nước) và chống bắn MUỘN (cửa sổ
// bù). Dựng tin hỏng (Sheet chưa có dòng, dashboard lỗi) → CHƯA đánh dấu, vòng sau thử lại
// trong cửa sổ. Gửi được ít nhất một tin rồi mới hỏng → vẫn đánh dấu, để không gửi lặp.
// quaGioYen: mốc mà chính lịch đã đặt trong giờ yên (tin mỗi giờ tới 23:05) — gửi luôn, không chờ.
async function runSlot(entryKey, slotTime, windowMin, job, { quaGioYen: ignoreQuietHours = false } = {}) {
    const today = vnDateStr();
    const act = slotAction(slotTime, vnHHMM(), (loadState().moc || {})[entryKey], today, windowMin);
    if (!act) return;
    const markDone = () => markState((s) => { (s.moc = s.moc || {})[entryKey] = today; });
    if (act === "skip") { markDone(); log(`Bỏ mốc ${entryKey} hôm nay (quá cửa sổ ${windowMin}', bây giờ ${vnHHMM()}).`); return; }
    if (!ignoreQuietHours && inQuietHours()) return;
    try {
        const r = await job();
        markDone();
        log(`Đã gửi mốc ${entryKey}: ${r.ghiChu}.`);
    } catch (e) {
        if (e.daGui > 0) markDone();
        log(`Mốc ${entryKey} lỗi${e.daGui > 0 ? ` sau ${e.daGui} tin — không gửi lại` : " — vòng sau thử lại"}:`, e.message);
    }
}

// MỘT THẺ MỖI NGÀY (30/11/2026 — Sỹ Anh: gộp vận đơn vào báo cáo ads, các tin trong ngày thành một tin). Mọi mốc đều gọi
// sendDayCard(mode "auto"): hôm nay chưa có thẻ thì GỬI (lần duy nhất trong ngày nhóm nghe chuông — thường là 08:30), có
// rồi thì SỬA TẠI CHỖ, không ai bị báo. Trước đó mỗi nhóm nhận 6 tin một ngày, nhóm Nhật thêm 14 tin mỗi giờ.
//   08:30                     thẻ đầu ngày: ads hôm qua (đã chốt) + ads hôm nay + vận đơn (khách cần gọi / nhắn)
//   13:00 · 18:00 · 22:00     sửa thẻ + CHỤP số tại mốc để in ▲▼ (trưa / chiều so cùng mốc hôm qua, tối so cả ngày hôm qua)
//   mỗi giờ (nước có moiGio)  sửa thẻ, không chụp — kể cả 23:05 (sửa tin không đánh thức ai nên giờ yên không chặn)
// Khoá mốc mới "the:<nước>:<mốc>" — khoá cũ (ads:…, vandon:…, gio:…) của bản 6 tin một ngày không còn ai đọc.
// Thẻ đang mang cờ "số chưa đủ" thì mỗi vòng rà dựng lại: sync chạy xong là thẻ tự sạch cảnh báo, không gửi tin đính chính.
async function checkSlots() {
    const marketsWithGroup = MARKET_CODES.filter((m) => getMarketGroups()[m]);
    for (const m of marketsWithGroup) {
        await runSlot(`the:${m}:sang`, DAILY_AT, Number(DR.atCatchUpMinutes || 210), () => sendDayCard(m, { mode: "auto" }));
    }
    for (const slot of INTRADAY_SLOTS) {
        for (const m of marketsWithGroup) {
            await runSlot(`the:${m}:${slot}`, slot, Number(DR.intradayCatchUpMinutes || 60), () => sendDayCard(m, { mode: "auto", slot }));
        }
    }
    for (const m of HOURLY_MARKETS.filter((x) => getMarketGroups()[x])) {
        for (const slotTime of hourlySlots()) {
            await runSlot(`the:${m}:gio:${slotTime}`, slotTime, Number(HOURLY_CFG.catchUpMinutes || 40), () => sendDayCard(m, { mode: "auto" }), { quaGioYen: true });
        }
    }
    for (const m of marketsWithGroup.filter(cardNeedsHeal)) {
        try {
            const r = await sendDayCard(m, { mode: "auto" });
            if (!r.chuaDu) log(`Thẻ ngày ${m}: sync đã đủ số — thẻ hết cảnh báo "số chưa đủ".`);
        } catch (e) { log(`Dựng lại thẻ ${m} (số chưa đủ) lỗi — vòng sau thử lại:`, e.message); }
    }
}

module.exports = { runSlot, checkSlots };
