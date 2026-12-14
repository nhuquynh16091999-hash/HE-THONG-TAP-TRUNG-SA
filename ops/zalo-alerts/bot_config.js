// Cấu hình chạy của bot.js (tách 16/11/2026): hằng lấy từ config.json + talpha_rules.json, cờ dòng
// lệnh, trạng thái bot (bảng zalo_bot_state — bot_store.js), giờ Việt Nam, các mốc gửi, tin giới thiệu / trợ giúp.
// Chỉ khai hằng và hàm — require module này không đăng nhập, không gửi, không hẹn giờ gì.
const CFG = require("./config");
const { getStore } = require("./bot_store");
const { marketHelpMessage, sharedHelpMessage } = require("./commands");
const { toMin } = require("./schedule");
const { MARKETERS, DISPLAY, MARKETS, WESHIP_MARKETS } = require("./rules");

const ARGS = process.argv.slice(2);
const DRY = ARGS.includes("--dry-run");
const DR = CFG.dailyReport || {};
const SHIPMENT_CFG = CFG.vanDon || {};
const CORRECTION_DEADLINE_HOURS = Number(DR.dinhChinhHanGio) > 0 ? Number(DR.dinhChinhHanGio) : 24;   // hạn chờ đính chính
const MARKETER_LIST = Object.keys(MARKETERS).map((key) => ({ key, ten: DISPLAY[key] }));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString(), ...a);
const ddmm = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(String(d)) ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : String(d || ""));

// Nước còn chạy: nước đã tắt (talpha_rules.json → status "disabled", 04/11/2026) bị lọc khỏi MỌI lịch
// gửi dưới đây, kể cả khi config.json còn ghi tên nó — tắt nước chỉ cần sửa một chỗ.
const isActiveMarket = (m) => !!MARKETS[m] && !MARKETS[m].daTat;
// Nước có nhóm "ADS + VẬN ĐƠN" — thứ tự gửi trong một mốc.
const MARKET_CODES = ((CFG.nhomNuoc || {}).markets || Object.keys(MARKETS)).map((x) => String(x).toUpperCase()).filter(isActiveMarket);
// Nước có theo dõi vận đơn (Nhật chưa có).
const SHIPMENT_MARKETS = (Array.isArray(SHIPMENT_CFG.markets) && SHIPMENT_CFG.markets.length ? SHIPMENT_CFG.markets : ["TW"]).map((x) => String(x).toUpperCase()).filter(isActiveMarket);
// Nước Meta không báo số tin nhắn (Nhật): bản tin ads lấy mess từ Pancake (09/10/2026).
const MESS_PANCAKE = (((CFG.nhomNuoc || {}).messPancake) || []).map((x) => String(x).toUpperCase());
// Số THEO PAGE (ads + tin nhắn Pancake + đơn theo page) — Sỹ Anh yêu cầu 09/10/2026 cho Nhật: nước ở đây có mục ⏰ Page trong
// thẻ và lệnh /gio. (Lịch gửi mỗi giờ của nó đã bỏ: thẻ của mọi nhóm tự cập nhật mỗi giờ — refreshSlots bên dưới.)
const HOURLY_CFG = CFG.moiGio || {};
const HOURLY_MARKETS = (HOURLY_CFG.markets || []).map((x) => String(x).toUpperCase()).filter(isActiveMarket);
// UAE (UAE LDP — 27/11/2026, Saudi — 14/12/2026) không qua 17TRACK: đơn POS + tra thẳng trang WeShip (Sỹ Anh chốt 28/09/2026).
const SHIPMENT_SOURCES = Object.fromEntries([...WESHIP_MARKETS].map((m) => [m, "đơn POS + tra trang WeShip"]));

function argAfter(flag) {
    const i = ARGS.indexOf(flag);
    const v = i >= 0 ? ARGS[i + 1] : "";
    return v && !v.startsWith("--") ? v : "";
}

// ─── State: trạng thái bot (mốc đã gửi, số đã báo, tin đính chính chờ…) — bảng zalo_bot_state (16/11/2026,
// trước là state.json). Đọc từ bộ nhớ (bản sao — sửa bản đọc ra không đổi gì); ghi qua markState: sửa MỘT
// thay đổi nhỏ trên bản đang giữ rồi xếp hàng ghi đúng các mục đổi. Các vòng rà ôm state qua nhiều await
// mạng — ai ghi sau mà dùng bản cũ là xoá khoá của vòng kia, mốc đã gửi bị quên, vòng sau bắn lại tin thứ hai.
const loadState = () => getStore().loadState();
const markState = (mut) => getStore().markState(mut);

// ─── Giờ Việt Nam. hourCycle h23 BẮT BUỘC: hour12:false trả "24" lúc nửa đêm, báo cáo 8h
// của bot WhatsApp từng bắn lúc 0h05 vì đúng chuyện này. ───
const vnDateStr = () => new Date().toLocaleDateString("sv-SE", { timeZone: CFG.timezone });   // YYYY-MM-DD
const vnHHMM = () => new Date().toLocaleString("en-US", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: CFG.timezone });
function inQuietHours() {
    const h = toMin(vnHHMM()) / 60;
    const { quietStartHour: a, quietEndHour: b } = CFG;
    if (a == null || b == null || a === b) return false;
    return a < b ? (h >= a && h < b) : (h >= a || h < b);   // qua nửa đêm
}

const DAILY_AT = /^\d{1,2}:\d{2}$/.test(String(DR.at || "")) ? DR.at : "08:30";
const SHIPMENT_AT = /^\d{1,2}:\d{2}$/.test(String(SHIPMENT_CFG.at || "")) ? SHIPMENT_CFG.at : "";   // trống = không tự gửi tin vận đơn sáng
const SHIPMENT_EVENING_AT = /^\d{1,2}:\d{2}$/.test(String(SHIPMENT_CFG.toiAt || "")) ? SHIPMENT_CFG.toiAt : "";   // trống = không gửi tin tối
const formatHHMM = (ts) => new Date(ts).toLocaleString("en-US", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: CFG.timezone });
const INTRADAY_SLOTS = (DR.intradaySlots || []).map((x) => String(x).trim()).filter((x) => /^\d{1,2}:\d{2}$/.test(x));
const slotLabel = (hhmm) => { const t = vnDateStr(); return `HÔM NAY ${t.slice(8, 10)}/${t.slice(5, 7)} · ${hhmm}`; };

// Mốc giữa ngày → kiểu tin: trước 16h là TRƯA, trước 20h là CHIỀU, còn lại TỐI.
const slotKind = (hhmm) => (toMin(hhmm) < 16 * 60 ? "trua" : toMin(hhmm) < 20 * 60 ? "chieu" : "toi");
// Khoá số đã báo của một mốc một nước (state.soMoc) — để mai cùng giờ so ▲▼.
const slotNumbersKey = (m, slotTime) => `${m}|${slotTime}`;

// THẺ TỰ CẬP NHẬT MỖI GIỜ (01/12/2026 — Sỹ Anh: "vậy nó cập nhật 1h 1 lần được không"): MỌI nhóm, không riêng nước có
// moiGio. config.json → dailyReport.capNhatMoiGio {phut, tu, den, catchUpMinutes}. Phút 30 vì số theo nước được ghi mỗi giờ
// lúc :20 (talpha-report.timer: trễ ngẫu nhiên tới 3 phút + chạy ~2 phút, soát trên máy chủ 01/12/2026) — sửa thẻ lúc :30
// là in số vừa ghi. Bản trước chỉ nhóm có Nhật được sửa mỗi giờ, lúc :05 (lịch "tin mỗi giờ" cũ) — tức in lại số của 45 phút trước.
const REFRESH_CFG = DR.capNhatMoiGio || {};
const REFRESH_MINUTE = String(Number.isFinite(Number(REFRESH_CFG.phut)) ? Number(REFRESH_CFG.phut) : 30).padStart(2, "0");
/** Các mốc tự cập nhật thẻ của một ngày: HH:<phut> từ giờ `tu` tới giờ `den`. Trống = tắt (tu > den). */
function refreshSlots() {
    const out = [];
    for (let h = Number(REFRESH_CFG.tu ?? 9); h <= Number(REFRESH_CFG.den ?? 23); h++) out.push(`${String(h).padStart(2, "0")}:${REFRESH_MINUTE}`);
    return out;
}
/** Chữ cho tin hướng dẫn: "mỗi giờ (phút 30, 09:30 → 23:30)"; "" khi tắt. */
const refreshNote = () => { const xs = refreshSlots(); return xs.length ? `mỗi giờ (phút ${REFRESH_MINUTE}, ${xs[0]} → ${xs[xs.length - 1]})` : ""; };

// TIN THEO MỐC — NHÓM THỨ HAI (10/12/2026 — Sỹ Anh: "tạo 1 nhóm mới để làm nơi gửi báo cáo vào, tách riêng với nhóm cũ" · "tự
// động gửi mỗi ngày 3 tin là 8h sáng, 13h30 chiều và 22h đêm"). Nhóm này KHÔNG phải nhóm của nước nào: không có tin ngày, không
// nghe lệnh gõ — tới mỗi mốc của config.json → tinTheoMoc.at bot gửi MỘT tin mới (bot_digest.js), dưới tin có nút từng thị
// trường như tin ngày ("ở chỗ này làm thêm các nút như giao diện cũ" — digestButtons bên dưới). Nhóm chung (SHARED_GROUP bên
// dưới: tin ngày 08:30, sửa tại chỗ mỗi giờ) không đổi gì.
const DIGEST_GROUP = "MOC";      // dòng "nhóm tin theo mốc" trong bảng zalo_market_groups (2–3 chữ hoa như mã nước — không trùng mã nước nào)
const DIGEST_CFG = CFG.tinTheoMoc || {};
const DIGEST_SLOTS = [...new Set((DIGEST_CFG.at || []).map((x) => String(x).trim()).filter((x) => /^\d{1,2}:\d{2}$/.test(x)).map((x) => x.padStart(5, "0")))]
    .sort((a, b) => toMin(a) - toMin(b));
/** Mốc kế tiếp sau giờ hhmm: "22:00"; qua mốc cuối ngày thì "08:00 ngày mai"; "" khi không khai mốc nào. */
function nextDigestSlot(hhmm) {
    if (!DIGEST_SLOTS.length) return "";
    return DIGEST_SLOTS.find((x) => toMin(x) > toMin(hhmm)) || `${DIGEST_SLOTS[0]} ngày mai`;
}

// ─── Nút bấm + danh sách lệnh ───
// TIN NGÀY là MỘT tin có nhiều MÀN, bấm nút thì CHÍNH tin đó đổi màn — không bao giờ sinh tin thứ hai (Sỹ Anh 01/12/2026: "làm
// báo cáo ads tổng, vận đơn tổng và các nút về các thị trường riêng (trong thị trường riêng lại có các nút nhỏ như vận đơn,
// chi tiết camp…)"). Hai tầng:
//   tầng TỔNG (nhóm chung)   [📊 Ads tổng] [📦 Vận đơn tổng] + mỗi thị trường một nút
//   tầng MỘT THỊ TRƯỜNG      [⬅️ Tổng] + các nút nhỏ của thị trường đó (CARD_VIEWS) + hàng lật trang khi màn dài hơn một tin
// Không có nút "Cập nhật": tin tự cập nhật mỗi giờ ("nó chỉ cập nhật theo giờ"); đổi màn thì bot lấy số lúc bấm.
// NHÓM CHUNG (01/12/2026 — "gộp lại thành 1 nhóm chung cho tất cả các thị trường"): một nhóm nhận số của mọi nước, MỘT tin.
const SHARED_GROUP = "ALL";      // dòng "nhóm chung" trong bảng zalo_market_groups: nước nào chưa có nhóm riêng thì dùng nhóm này
const ALL_MARKETS = "tat";       // "nước đang mở" của tin = tầng TỔNG (chữ thường — không trùng mã nước nào)
const TOP_VIEWS = { ads: "📊 Ads tổng", vandon: "📦 Vận đơn tổng" };
const CARD_VIEWS = { tong: "📊 Tổng quan", vandon: "📦 Vận đơn", camp: "📋 Camp", dottien: "🔥 Đốt tiền", homqua: "📅 Hôm qua", page: "⏰ Theo page" };
/** Các nút nhỏ của thị trường m: nước chưa theo dõi vận đơn không có 📦; ⏰ Theo page chỉ nước có moiGio (Nhật). */
const cardViews = (m) => ["tong", ...(SHIPMENT_MARKETS.includes(m) ? ["vandon"] : []), "camp", "dottien", "homqua", ...(HOURLY_MARKETS.includes(m) ? ["page"] : [])];
/**
 * Nút dưới tin ngày (● = màn đang mở). m: ALL_MARKETS (tầng tổng) | mã nước. markets: các nước của nhóm (từ hai nước = nhóm chung).
 * goi: {<nước>: số khách cần gọi, nhắn} — chỉ dùng ở màn Vận đơn tổng.
 * Chữ của nút: "the:tong:<ads|vandon>" · "the:nuoc:<mã>" · "the:xem:<màn>:<mã>" · "the:trang:<số>:<mã>:<màn>" — nút của một thị
 * trường mang sẵn mã nước + màn, nên hai người bấm sát nhau thì ai bấm ở đâu ra đúng chỗ đó.
 * back: có nút "⬅️ Tổng" ở màn của một thị trường — mặc định khi nhóm có từ hai nước; tin theo mốc luôn bật (phải có đường về báo cáo).
 */
function cardButtons(m, { view = "tong", page = 0, pages = 1, soCamp = 0, viec = 0, dotTien = 0, markets = [], goi = {}, back = markets.length > 1 } = {}) {
    const chunk = (xs, size = 3) => { const rows = []; for (let i = 0; i < xs.length; i += size) rows.push(xs.slice(i, i + size)); return rows; };
    if (m === ALL_MARKETS) {
        return [Object.entries(TOP_VIEWS).map(([v, text]) => ({ text: `${v === view ? "● " : ""}${text}`, data: `the:tong:${v}` })),
            // Màn tổng không in khối từng thị trường — ở màn Vận đơn tổng, số khách cần gọi của mỗi thị trường nằm ngay trên nút của nó.
            ...chunk(markets.map((x) => ({ text: `${MARKETS[x].flag} ${MARKETS[x].ten}${view === "vandon" && goi[x] ? ` · ${goi[x]}` : ""}`, data: `the:nuoc:${x}` })))];
    }
    const count = { vandon: viec, camp: soCamp, dottien: dotTien };
    const tabs = cardViews(m).map((v) => ({ text: `${v === view ? "● " : ""}${CARD_VIEWS[v]}${count[v] ? ` · ${count[v]}` : ""}`, data: `the:xem:${v}:${m}` }));
    if (back) tabs.unshift({ text: "⬅️ Tổng", data: "the:tong:ads" });
    const rows = [];
    if (pages > 1) {
        const to = (n) => `the:trang:${n}:${m}:${view}`;
        rows.push([{ text: "◀ Trước", data: to(Math.max(0, page - 1)) }, { text: `Trang ${page + 1}/${pages}`, data: to(page) }, { text: "Sau ▶", data: to(Math.min(pages - 1, page + 1)) }]);
    }
    return [...rows, ...chunk(tabs)];
}
/** Nút dưới TIN THEO MỐC (nhóm thứ hai) ở màn báo cáo: mỗi thị trường một nút. Không có hàng [Ads tổng] [Vận đơn tổng] — tin
 *  theo mốc in sẵn cả hai khối tổng. Bấm vào một thị trường thì ra đúng bộ nút nhỏ của tin ngày (cardButtons), "⬅️ Tổng" quay về báo cáo. */
const digestButtons = (markets) => cardButtons(ALL_MARKETS, { view: "", markets }).slice(1);
// Nút của tin RỜI (chỉ khi có người GÕ lệnh /vandon, /baocao homqua…): một nút đưa tin ngày xuống cuối nhóm. Bấm = gõ /baocao
// (bot_session.js → handleCallback): cùng luật bỏ lệnh lặp trong 60 giây.
const buttonsFor = () => [[{ text: "📊 Báo cáo hôm nay ⬇️", data: "/baocao" }]];
// Hiện ra khi gõ "/" trong nhóm. Tên lệnh Telegram chỉ nhận chữ thường không dấu.
const BOT_COMMANDS = [
    ["baocao", "Đưa báo cáo hôm nay xuống cuối nhóm · kèm tên nước: số riêng nước đó thành tin riêng (tw · tw homqua · tw 14/09 · tw Lộc)"],
    ["vandon", "Khách cần gọi, nhắn + câu nhắn soạn sẵn thành tin riêng — thêm tên nước, vd /vandon tw"],
    ["canhbao", "Camp đốt tiền không ra tin nhắn — thêm tên nước, vd /canhbao sg"],
    ["gio", "Số theo page (nước có bật), vd /gio jp"],
    ["phutrach", "Nhận nhắc tên ở phần vận đơn của một nước, vd /phutrach tw"],
    ["bot", "Cách dùng"],
];

// Người được nhắc tên (@) trong tin vận đơn của một nước: ai gõ /phutrach trong nhóm nước đó (state.phuTrach,
// kèm mã người dùng Telegram nên điện thoại người đó báo); chưa ai gõ thì tên ở config.json, chỉ là chữ.
const ownerOf = (m) => (loadState().phuTrach || {})[m] || (SHIPMENT_CFG.phuTrach && SHIPMENT_CFG.phuTrach.ten ? { ten: SHIPMENT_CFG.phuTrach.ten } : null);

// Tin trợ giúp của nhóm một nước — lệnh /bot và tin giới thiệu khi bot mới vào nhóm.
const helpMessage = (m) => marketHelpMessage({
    nuoc: MARKETS[m], at: DAILY_AT, nguoi: MARKETER_LIST,
    coPage: HOURLY_MARKETS.includes(m), capNhat: refreshNote(),
    vanDon: SHIPMENT_MARKETS.includes(m) ? { at: SHIPMENT_AT, toi: SHIPMENT_EVENING_AT, nguon: SHIPMENT_SOURCES[m] } : null,
});
// Tin trợ giúp của NHÓM CHUNG (nhiều nước một nhóm).
const sharedHelp = (markets) => sharedHelpMessage({
    cacNuoc: markets.map((m) => MARKETS[m]), at: DAILY_AT, capNhat: refreshNote(), nguoi: MARKETER_LIST,
    coVanDon: markets.some((m) => SHIPMENT_MARKETS.includes(m)), coMoiGio: markets.some((m) => HOURLY_MARKETS.includes(m)),
});

module.exports = {
    ARGS, DRY, DR, SHIPMENT_CFG, CORRECTION_DEADLINE_HOURS, MARKETER_LIST, sleep, log, ddmm,
    MARKET_CODES, SHIPMENT_MARKETS, MESS_PANCAKE, HOURLY_CFG, HOURLY_MARKETS, argAfter,
    loadState, markState, vnDateStr, vnHHMM, inQuietHours,
    DAILY_AT, SHIPMENT_AT, SHIPMENT_EVENING_AT, formatHHMM, INTRADAY_SLOTS, slotLabel, slotKind, slotNumbersKey, REFRESH_CFG, refreshSlots, refreshNote,
    DIGEST_GROUP, DIGEST_CFG, DIGEST_SLOTS, nextDigestSlot,
    helpMessage, sharedHelp, buttonsFor, cardButtons, digestButtons, cardViews, CARD_VIEWS, TOP_VIEWS, SHARED_GROUP, ALL_MARKETS, BOT_COMMANDS, ownerOf,
};
