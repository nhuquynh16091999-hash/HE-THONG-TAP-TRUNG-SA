// ═══════════════════════════════════════════════════════════════════
// Thân bot (runService, main) — bot.js nạp luật phủ thị trường xong mới require file này. Gửi qua Telegram (30/11/2026).
// Cách chạy, cờ dòng lệnh: xem đầu bot.js.
// ═══════════════════════════════════════════════════════════════════
const CFG = require("./config");
const { dayBefore } = require("./commands");
const { MARKETS } = require("./rules");
const { fetchOverridesFingerprint, getLoadedFingerprint } = require("./market_config");
const {
    ARGS, DRY, MARKET_CODES, SHIPMENT_MARKETS, HOURLY_MARKETS, log, argAfter, vnDateStr,
    DAILY_AT, SHIPMENT_AT, SHIPMENT_EVENING_AT, INTRADAY_SLOTS, slotLabel, slotKind, refreshNote, ALL_MARKETS, DIGEST_SLOTS,
} = require("./bot_config");
const {
    enableServiceMode, isLoggedIn, getMarketGroups, getDigestGroup,
    connect, groupOf, boards, keepSessionAlive, introduceNewGroups, loadGroups, autoAssignGroups, waitOrWake, pruneStaleGroups,
} = require("./bot_session");
const { startControl } = require("./bot_control");
const { getStore } = require("./bot_store");
const { sendReport, sendHourly, sendShipmentDigest, checkCorrections } = require("./bot_reports");
const { runCommand } = require("./bot_commands");
const { checkSlots } = require("./bot_slots");
const { sendDayCard, sendBoardCard, requestCardAction } = require("./bot_card");
const { sendSlotDigest, requestDigestAction } = require("./bot_digest");

/** Thoát sau khi ghi xong hàng đợi lên kho (mốc đã gửi mà chưa ghi là lần chạy sau gửi lặp). */
async function exitAfterFlush(code) {
    const ok = await getStore().flush(10_000);
    if (!ok) log(`Thoát khi còn ${getStore().pending()} thao tác chưa ghi được lên database.`);
    process.exit(code);
}

async function runService() {
    enableServiceMode(runCommand, requestCardAction, requestDigestAction);    // từ đây mỗi lần kết nối đều bật bộ nhận lệnh + nút của tin ngày + nút của tin theo mốc
    log(`Dashboard base: ${CFG.dashboardBaseUrl}${process.env.TALPHA_DASHBOARD_URL ? " (env TALPHA_DASHBOARD_URL)" : ""}`);
    // Bot Token, nhóm từng nước, trạng thái nằm trong database (bot_store.js, 16/11/2026) — nạp TRƯỚC mọi
    // việc và ĐỢI tới khi dashboard trả lời: đoán state (mốc nào đã gửi) mà sai là bắn lặp tin vào nhóm.
    await getStore().prime({ retryForever: true });
    for (const sig of ["SIGTERM", "SIGINT"]) process.once(sig, () => { exitAfterFlush(0); });
    // Nạp nhóm từng nước TRƯỚC khi ghi trạng thái lên trang — không thì lượt ghi đầu báo "chưa có nhóm" tới nhịp tim sau.
    loadGroups();
    // Trang /admin → Khoá kết nối → Telegram điều khiển bot (nhập Bot Token, chọn nhóm, gửi thử) — bật NGAY, kể cả
    // khi chưa có token: đó chính là lúc cần nhập từ trang (bot_control.js).
    startControl();
    // Chưa có token / token hỏng: KHÔNG thoát — pm2 sẽ khởi động lại liên tục và che mất lỗi thật. Đứng chờ, 10'
    // thử lại một lần — nhập token / chọn nhóm trên trang, hay bot được thêm vào nhóm, thì thử lại ngay.
    for (;;) {
        loadGroups();
        try { await connect(); await pruneStaleGroups(); await autoAssignGroups(); }
        catch (e) { log("Kết nối Telegram lỗi:", e.message); }
        if (isLoggedIn() && (Object.keys(getMarketGroups()).length || getDigestGroup())) break;
        if (isLoggedIn()) log("Chưa chọn nhóm nhận báo cáo — thêm bot vào nhóm rồi chọn ở /admin → Khoá kết nối → Telegram.");
        await waitOrWake(10 * 60 * 1000);
    }
    // Mỗi BẢNG (một nhóm + các nước nhận tin ở đó) một thẻ ngày — nhóm chung thì cả sáu nước chung một thẻ.
    for (const b of boards()) {
        log(`Nhóm "${b.group.name}" (${b.group.id}) · ${b.markets.length > 1 ? `nhóm chung ${b.markets.length} thị trường` : "thị trường"} ${b.markets.join(", ")}`
            + ` · tin ngày gửi ${DAILY_AT}, tự cập nhật ${refreshNote() || "(tắt)"} · vận đơn: ${b.markets.filter((m) => SHIPMENT_MARKETS.includes(m)).join(", ") || "(chưa có)"} · nghe lệnh.`);
    }
    for (const m of MARKET_CODES) if (!getMarketGroups()[m]) log(`Chưa có nhóm ${m} — không gửi gì cho ${m}.`);
    // Nhóm thứ hai (10/12/2026): mỗi mốc một tin MỚI — bot_slots.js đọc lại nhóm mỗi vòng rà, chọn / đổi trên trang là có tác dụng ngay.
    const digestGroup = getDigestGroup();
    log(digestGroup ? `Nhóm tin theo mốc "${digestGroup.name}" (${digestGroup.id}) · mỗi ngày ${DIGEST_SLOTS.length} tin mới: ${DIGEST_SLOTS.join(" · ") || "(chưa khai mốc)"}.`
        : "Chưa chọn nhóm tin theo mốc — không gửi tin theo mốc (chọn ở /admin → Khoá kết nối → Telegram).");

    try { await introduceNewGroups(); } catch (e) { log("Tin giới thiệu lỗi:", e.message); }

    let scanning = false;                 // không để hai vòng rà chồng nhau khi một vòng gửi lâu
    const tick = async () => {
        if (scanning) return;
        scanning = true;
        try {
            // Đọc lại kho: lệnh chạy tay (node bot.js --report …) có thể vừa ghi mốc; trang có thể vừa chọn nhóm.
            await getStore().refresh().then(loadGroups, (e) => log("Đọc lại kho bot lỗi — dùng bản đang giữ:", e.message));
            // Nhóm nào còn thiếu thì mỗi vòng thử tự nhận lại (khi nhóm không do trang quản lý).
            if (MARKET_CODES.some((m) => !getMarketGroups()[m])) { await autoAssignGroups(); await introduceNewGroups(); }
            await checkSlots(); await checkCorrections();
        }
        catch (e) { log("Vòng rà lỗi:", e.message); }
        finally { scanning = false; }
    };
    await tick();
    setInterval(tick, 5 * 60 * 1000);
    setInterval(keepSessionAlive, 60 * 60 * 1000);

    // Thị trường nhập ở /admin → Thị trường đổi (thêm, sửa, tắt nước): luật nạp lúc khởi động đã cũ.
    // Thoát lúc KHÔNG đang gửi để pm2 dựng lại bot với luật mới (04/11/2026, xem market_config.js).
    const marketFingerprint = getLoadedFingerprint();
    setInterval(async () => {
        if (scanning) return;
        const latest = await fetchOverridesFingerprint();
        if (latest === null || latest === marketFingerprint) return;
        log("Thị trường nhập trên trang đã đổi — khởi động lại để nạp luật mới.");
        await exitAfterFlush(0);
    }, 60 * 1000);
}

async function main() {
    const command = argAfter("--lenh");
    if (command || ["--the", "--tinmoc", "--report", "--vandon", "--moc", "--gio", "--dinh-chinh"].some((a) => ARGS.includes(a))) {
        await getStore().prime();          // chạy tay: dashboard không trả lời ~75 giây thì báo lỗi, không đoán state
        if (!DRY) loadGroups();
        const markets = argAfter("--nuoc") ? [argAfter("--nuoc").toUpperCase()] : null;
        if (markets && !MARKETS[markets[0]]) throw new Error(`--nuoc lạ: ${markets[0]} (có: ${MARKET_CODES.join(", ")})`);
        if (ARGS.includes("--the")) {
            // --the: gửi / sửa ngay TIN NGÀY của từng nhóm (hôm nay chưa có thì gửi mới, có rồi thì sửa tại chỗ, giữ màn đang mở).
            // --the --xem vandon: mở màn tổng đó (ads · vandon). --the --nuoc TW [--xem vandon]: mở thị trường đó, kèm màn nhỏ
            // (tong · vandon · camp · dottien · homqua · page). Dùng với --dry-run để in thử từng màn + hàng nút.
            const view = argAfter("--xem");
            if (markets) {
                if (!groupOf(markets[0])) log(`Bỏ ${markets[0]}: chưa có nhóm.`);
                else log(`${DRY ? "In thử" : "Xong"} ${(await sendDayCard(markets[0], { mode: "view", market: markets[0], view: view || "tong" })).ghiChu}.`);
            } else for (const b of boards()) log(`${DRY ? "In thử" : "Xong"} ${(await sendBoardCard(b, view ? { mode: "view", market: ALL_MARKETS, view } : { mode: "auto" })).ghiChu}.`);
        } else if (ARGS.includes("--tinmoc")) {
            // --tinmoc [13:30]: gửi ngay MỘT tin vào nhóm tin theo mốc (nhóm thứ hai). Kèm mốc: tiêu đề + ▲▼ của mốc đó, KHÔNG chụp số
            // (chạy tay ngoài giờ không được đè số của mốc thật). --dry-run: in thử, không cần nhóm.
            const slot = /^\d{1,2}:\d{2}$/.test(argAfter("--tinmoc") || "") ? argAfter("--tinmoc").padStart(5, "0") : "";
            const group = getDigestGroup() || (DRY ? { id: "", name: "NHÓM TIN THEO MỐC (in thử)" } : null);
            if (!group) log("Chưa chọn nhóm tin theo mốc — chọn ở /admin → Khoá kết nối → Telegram.");
            else log(`${DRY ? "In thử" : "Đã gửi"} ${(await sendSlotDigest(group, { slot, record: false })).ghiChu}.`);
        } else if (ARGS.includes("--dinh-chinh")) {
            // --dinh-chinh [--nuoc SG]: gửi ngay các tin đính chính đang chờ (trạng thái bot), bỏ qua giờ yên.
            await checkCorrections({ goiTay: true, chiNuoc: markets ? markets[0] : null });
        } else if (ARGS.includes("--gio")) {
            // --gio [--nuoc JP]: gửi ngay tin mỗi giờ (không ghi mốc "lần trước").
            for (const m of (markets || HOURLY_MARKETS)) {
                if (!groupOf(m)) { log(`Bỏ ${m}: chưa có nhóm.`); continue; }
                const r = await sendHourly(m, false);
                log(`${DRY ? "In thử" : "Đã gửi"} ${r.ghiChu}.`);
            }
        } else if (ARGS.includes("--vandon")) {
            // --vandon [sang|toi] [--nuoc SG]: gửi ngay (mặc định: khuôn sáng, mọi nước có vận đơn).
            const kind = ["sang", "toi"].includes(argAfter("--vandon")) ? argAfter("--vandon") : "sang";
            for (const m of (markets || SHIPMENT_MARKETS)) {
                if (!SHIPMENT_MARKETS.includes(m)) { log(`Bỏ ${m}: chưa theo dõi vận đơn.`); continue; }
                if (!groupOf(m)) { log(`Bỏ ${m}: chưa có nhóm.`); continue; }
                await sendShipmentDigest(m, kind);
                log(`${DRY ? "In thử" : "Đã gửi"} tin vận đơn ${m} (${kind}).`);
            }
        } else if (ARGS.includes("--moc")) {
            // --moc 13:00: gửi ngay tin của một mốc giữa ngày (khuôn trưa/chiều/tối), số hôm nay.
            const slotTime = /^\d{1,2}:\d{2}$/.test(argAfter("--moc")) ? argAfter("--moc") : (INTRADAY_SLOTS[0] || "13:00");
            const todayStr = vnDateStr();
            for (const m of (markets || MARKET_CODES)) {
                if (!groupOf(m)) { log(`Bỏ ${m}: chưa có nhóm.`); continue; }
                const r = await sendReport(m, todayStr, { homNay: true, label: slotLabel(slotTime), theoDoi: `${slotTime}:${m}:${todayStr}`, kieu: slotKind(slotTime), moc: slotTime, nho: false });
                log(`${DRY ? "In thử" : "Đã gửi"} mốc ${slotTime}: ${r.ghiChu}.`);
            }
        } else if (command) {
            if (!(await runCommand(command, "dòng lệnh", null))) log(`"${command}" không phải lệnh của bot.`);
        } else {
            const date = /^\d{4}-\d{2}-\d{2}$/.test(argAfter("--report")) ? argAfter("--report") : dayBefore(vnDateStr());
            for (const m of (markets || MARKET_CODES)) {
                if (!groupOf(m)) { log(`Bỏ ${m}: chưa có nhóm.`); continue; }
                const r = await sendReport(m, date, { theoDoi: `report:${m}:${date}` });
                log(`${DRY ? "In thử" : "Đã gửi"} báo cáo ${m} ngày ${date}: ${r.ghiChu}.`
                    + (r.chuaDu ? " SỐ CHƯA ĐỦ — bot dịch vụ sẽ tự gửi tin đính chính khi sync đủ số." : ""));
            }
        }
        return true;
    }
    await runService();
    return false;
}

function start() {
    return main()
        .then((oneShot) => { if (oneShot) return exitAfterFlush(0); })
        .catch((e) => { log("LỖI:", e.message); process.exit(1); });
}

module.exports = { start };
