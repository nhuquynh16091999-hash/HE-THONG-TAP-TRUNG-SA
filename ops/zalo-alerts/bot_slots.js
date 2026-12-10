// Mốc tự gửi của bot.js (tách 16/11/2026): vòng rà 5' xem mốc nào tới hạn, mốc nào đã gửi.
const { slotAction } = require("./schedule");
const {
    DR, REFRESH_CFG, log,
    loadState, markState, vnDateStr, vnHHMM, inQuietHours, DAILY_AT, refreshSlots, DIGEST_CFG, DIGEST_SLOTS,
} = require("./bot_config");
const { boards, getDigestGroup } = require("./bot_session");
const { sendBoardCard, cardNeedsHeal, hasCardToday } = require("./bot_card");
const { sendSlotDigest } = require("./bot_digest");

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

// MỘT TIN MỖI NGÀY (Sỹ Anh 30/11/2026: gộp vận đơn vào báo cáo ads, các tin trong ngày thành một tin; 01/12/2026: "cập nhật 1h
// 1 lần" · "mỗi ngày nó gửi 1 lần và nó chỉ cập nhật theo giờ"). Lịch của một nhóm chỉ còn:
//   08:30 (DAILY_AT)          GỬI tin ngày ở màn đầu (nhóm chung: 📊 Ads tổng) — lần duy nhất trong ngày nhóm nghe chuông
//   mỗi giờ HH:30 (mọi nhóm)  SỬA tin tại chỗ, GIỮ màn người ta đang mở — kể cả 23:30 (sửa tin không đánh thức ai nên giờ yên
//                             không chặn); hôm nay chưa có tin thì bỏ lượt (lượt mỗi giờ không bao giờ tự gửi tin).
//                             bot_config.js → refreshSlots
// Mỗi lượt đều kèm mốc giờ của nó → bot_card.js chụp số từng nước tại mốc đó, mai cùng giờ in ▲▼. Ba mốc 13:00 · 18:00 ·
// 22:00 của bản trước (sửa + chụp số) đã bỏ: lượt mỗi giờ làm cả hai việc. Ngoài lịch này tin chỉ đổi khi có người bấm nút
// đổi màn (bot_card.js → requestCardAction) — không có nút "Cập nhật".
// Mốc đi theo BẢNG (một nhóm + mọi nước nhận tin ở nhóm đó — bot_session.js → boards), không theo nước: nhóm chung nhận
// đúng MỘT tin. Khoá mốc "the:<mã nhóm>:<mốc>" — khoá cũ (the:<nước>:…, ads:…, vandon:…, gio:…) không còn ai đọc.
// Tin đang mang cờ "số chưa đủ" thì mỗi vòng rà dựng lại: sync chạy xong là tin tự sạch cảnh báo, không gửi tin đính chính.
//
// NHÓM THỨ HAI — TIN THEO MỐC (Sỹ Anh 10/12/2026: "tạo 1 nhóm mới để làm nơi gửi báo cáo vào, tách riêng với nhóm cũ" · "tự động
// gửi mỗi ngày 3 tin là 8h sáng, 13h30 chiều và 22h đêm"): nhóm chọn riêng trên trang (bot_session.js → getDigestGroup), tới mỗi
// mốc của config.json → tinTheoMoc.at bot GỬI MỘT TIN MỚI (bot_digest.js) — không tự sửa theo giờ; nút dưới tin đổi màn của chính tin đó. Khoá mốc "moc:<mã nhóm>:<mốc>".
// Rà SAU các lượt của tin ngày: mốc trùng giờ sửa tin ngày (13:30) dùng lại số vừa lấy. Mốc do chính Sỹ Anh đặt nên giờ yên
// không chặn; bot tắt / dashboard hỏng quá tinTheoMoc.catchUpMinutes thì bỏ mốc đó — không gửi muộn. Lịch nhóm chung ở trên không đổi.
async function checkSlots() {
    const all = boards();
    for (const b of all) {
        await runSlot(`the:${b.key}:sang`, DAILY_AT, Number(DR.atCatchUpMinutes || 210), () => sendBoardCard(b, { mode: "auto", slot: DAILY_AT }));
    }
    for (const slotTime of refreshSlots()) {
        for (const b of all) {
            await runSlot(`the:${b.key}:gio:${slotTime}`, slotTime, Number(REFRESH_CFG.catchUpMinutes || 25),
                async () => (hasCardToday(b) ? sendBoardCard(b, { mode: "auto", slot: slotTime }) : { ghiChu: "chưa có tin hôm nay — mốc mỗi giờ không tự gửi tin" }), { quaGioYen: true });
        }
    }
    for (const b of all.filter(cardNeedsHeal)) {
        try {
            const r = await sendBoardCard(b, { mode: "auto" });
            if (!r.chuaDu) log(`Tin ngày "${b.group.name}": sync đã đủ số — tin hết cảnh báo "số chưa đủ".`);
        } catch (e) { log(`Dựng lại tin "${b.group.name}" (số chưa đủ) lỗi — vòng sau thử lại:`, e.message); }
    }
    const digestGroup = getDigestGroup();
    if (digestGroup) {
        for (const slotTime of DIGEST_SLOTS) {
            await runSlot(`moc:${digestGroup.id}:${slotTime}`, slotTime, Number(DIGEST_CFG.catchUpMinutes || 60),
                () => sendSlotDigest(digestGroup, { slot: slotTime }), { quaGioYen: true });
        }
    }
}

module.exports = { runSlot, checkSlots };
