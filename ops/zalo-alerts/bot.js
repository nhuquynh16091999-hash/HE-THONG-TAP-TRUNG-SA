// ═══════════════════════════════════════════════════════════════════
// TALPHA — Bot báo cáo ADS + VẬN ĐƠN vào nhóm TELEGRAM — MỘT NHÓM CHUNG cho mọi thị trường
// 30/11/2026 (Sỹ Anh): chuyển từ Zalo (nick phụ, zca-js) sang Telegram Bot API + khuôn tin mới — README.md.
// 01/12/2026 (Sỹ Anh: "gộp lại thành 1 nhóm chung cho tất cả các thị trường, thêm nút chọn thị trường"): một nhóm nhận số
// của mọi nước. Cùng ngày: "mỗi ngày nó gửi 1 lần và nó chỉ cập nhật theo giờ" · "làm báo cáo ads tổng, vận đơn tổng và các
// nút về các thị trường riêng (trong thị trường riêng lại có các nút nhỏ…)" → mỗi nhóm mỗi ngày MỘT tin, gửi 08:30, sửa tại
// chỗ mỗi giờ lúc HH:30; bấm nút thì chính tin đó đổi màn: 📊 Ads tổng · 📦 Vận đơn tổng · từng thị trường → nút nhỏ
// (bot_card.js, daily_form.js, bot_slots.js).
// 10/12/2026 (Sỹ Anh: "tạo 1 nhóm mới để làm nơi gửi báo cáo vào, tách riêng với nhóm cũ" · "tự động gửi mỗi ngày 3 tin là 8h sáng,
// 13h30 chiều và 22h đêm"): thêm NHÓM THỨ HAI — tin theo mốc, mỗi mốc một tin MỚI kèm nút từng thị trường (bot_digest.js; nhóm chung không đổi).
// Các dòng dưới đây tả thời "mỗi nước một nhóm, nhiều tin một ngày"
// (08/10 → 30/11/2026) — còn đúng cho các lệnh chạy tay gửi tin rời; bot vẫn hiểu nhóm riêng của một nước nhưng trang không còn chọn.
// ───────────────────────────────────────────────────────────────────
// 08/10/2026 (Sỹ Anh chốt): mỗi nước một nhóm "ADS + VẬN ĐƠN <nước>" — TAIWAN · SGP · UAE ·
// JAPAN. Tin ads của nước đó và tin vận đơn của nước đó chung một nhóm. BỎ HẲN nhóm cũ: BÁO CÁO
// ADS (gộp mọi nước) và VẬN ĐƠN TW / SGP / UAE — bot không đọc file nhóm cũ nữa.
// - Ads 08:30 (kết quả hôm qua) + 13:00 · 18:00 · 22:00 (số đang chạy hôm nay), giờ như cũ.
//   13:00/18:00 so ▲▼ với CÙNG MỐC hôm qua của chính nước đó, 22:00 so với cả ngày hôm qua.
// - Vận đơn 08:30 + 22:00 (Đài, Singapore, UAE, Nhật). Nhật từ 13/10/2026: bảng đối tác
//   "BS UP DATA JAPAN" + 17TRACK hãng Japan Post (21/10; 13/10 khai Sagawa bị từ chối), câu nhắn khách nói Japan Post / phiếu báo vắng nhà.
// - Lệnh gõ trong nhóm (commands.js): /baocao [homqua | dd/mm] [tên | team] · /canhbao · /vandon
//   · /bot — luôn trả số của NƯỚC CỦA NHÓM, không bao giờ số nước khác.
// - Sync đang đứng thì tin vẫn gửi ĐÚNG KHUNG GIỜ (mang dòng "SỐ CHƯA ĐỦ") và bot NHỚ số đã
//   báo; vòng sync nào lấy đủ số thì tự gửi thêm MỘT tin ĐÍNH CHÍNH vào đúng nhóm nước đó
//   (Sỹ Anh chốt 22/09/2026). Lịch chờ nằm trong trạng thái bot (bảng zalo_bot_state) → restart không mất.
// - Tin rời (trả lời lệnh gõ) có một nút "📊 Báo cáo hôm nay ⬇️" = gõ /baocao. Nút của tin ngày chỉ đổi màn của chính tin đó.
// Nguồn số: bảng market_monthly_reports qua /api/talpha/market-report (format_all.py ghi cùng lúc file TỔNG TEAM),
// realtime = Meta + POS live (chi tiết camp), tracking = vận đơn, sync-health = tuổi số. Gửi
// bằng bot Telegram (Bot Token nhập ở /admin → Khoá kết nối → Telegram) — xem README.md.
//
// MỖI NGÀY MỘT TIN, NHIỀU MÀN (01/12/2026): mỗi nhóm một tin gộp ads + vận đơn của mọi nước, gửi 08:30, mỗi giờ bot sửa tại
// chỗ; phần dài (chi tiết camp, danh sách khách + câu nhắn soạn sẵn) là các màn của chính tin đó, mở bằng nút — bot_card.js ·
// daily_form.js · shipment_card.js. Các lệnh --report · --moc · --vandon · --gio dưới đây gửi tin RỜI kiểu cũ.
//
// Chạy: node bot.js                                (dịch vụ — pm2 talpha-zalo-alerts)
//       node bot.js --the [--nuoc TW] [--xem vandon]   (gửi / sửa ngay tin ngày, mở màn đó; --dry-run: chỉ in ra màn hình)
//       node bot.js --tinmoc [13:30]                    (gửi ngay MỘT tin vào nhóm tin theo mốc — nhóm thứ hai, 10/12/2026; kèm mốc: tiêu đề + ▲▼ của mốc đó)
//       node bot.js --lenh "/baocao homqua" --nuoc TW   (làm như có người gõ lệnh đó trong nhóm TW)
//       node bot.js --report [YYYY-MM-DD] [--nuoc TW]   (gửi ngay báo cáo ngày đó — mặc định hôm qua, mọi nước)
//       node bot.js --vandon [sang|toi] [--nuoc SG]     (gửi ngay tin vận đơn)
//       node bot.js --moc 13:00 [--nuoc AE]             (gửi ngay tin một mốc giữa ngày)
//       node bot.js --dinh-chinh [--nuoc SG]            (gửi ngay tin ĐÍNH CHÍNH đang chờ — kể cả 23h–7h)
//       thêm --dry-run: IN tin ra màn hình, không kết nối, không gửi (thêm --html: in cả HTML gửi Telegram).
//
// Tách 16/11/2026 — file này chỉ còn điểm chạy: nạp luật phủ thị trường rồi gọi bot_main.js (runService, main):
//   bot_config.js   — hằng từ config.json / talpha_rules.json, cờ dòng lệnh, trạng thái bot, giờ VN, mốc
//   bot_store.js    — Bot Token, nhóm nhận tin (nhóm chung), trạng thái bot trong database (qua dashboard)
//   bot_sources.js  — hỏi dashboard: sync-health, market-report, realtime, pancake-messages
//   bot_session.js  — kết nối Telegram, hàng gửi tin, nhóm chung + bảng (nhóm → các nước), bộ nhận lệnh + nút bấm
//   telegram.js     — gọi Telegram Bot API (gửi, nghe)   ·   tg_text.js — định dạng tin, chia tin dài
//   bot_reports.js  — dựng + gửi tin ads, tin mỗi giờ, tin vận đơn, tin đính chính
//   bot_commands.js — chạy lệnh gõ trong nhóm
//   bot_slots.js    — vòng rà mốc tự gửi
// ═══════════════════════════════════════════════════════════════════
// Nạp luật phủ thị trường (hỏi dashboard, BẤT ĐỒNG BỘ) TRƯỚC khi nạp bất kỳ module nào đọc luật:
// rules.js đọc luật đồng bộ lúc được require. config.js nạp trước để lượt hỏi mang chìa nội bộ.
require("./config");
require("./market_config").primeMarketOverrides()
    .then(() => require("./bot_main").start());
