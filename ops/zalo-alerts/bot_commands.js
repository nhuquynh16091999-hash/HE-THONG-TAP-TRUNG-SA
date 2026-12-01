// Chạy lệnh gõ trong nhóm của bot.js (tách 16/11/2026). Đọc lệnh: commands.js → parseCommand.
const CFG = require("./config");
const { buildMarketAlert } = require("./daily_report");
const { parseCommand } = require("./commands");
const { MARKETS } = require("./rules");
const {
    MARKET_CODES, SHIPMENT_MARKETS, HOURLY_MARKETS, MARKETER_LIST, log, ddmm, argAfter, vnDateStr, helpMessage, sharedHelp, buttonsFor,
} = require("./bot_config");
const { getRealtime } = require("./bot_sources");
const { sendOne, sendBatch, enqueue, groupOf, marketHint } = require("./bot_session");
const { buildReport, buildHourly, sendShipmentList } = require("./bot_reports");
const { sendDayCard } = require("./bot_card");

// ─── Lệnh trong nhóm ───
const lastCommandAt = new Map();     // chữ lệnh → lúc nhận; cùng lệnh trong 60 giây thì bỏ (bấm gửi hai lần)

// m: nước của nhóm lệnh được gõ (null = dòng lệnh, dùng --nuoc hoặc mọi nước). Mọi lệnh chỉ
// trả số của ĐÚNG nước đó: nhóm Nhật không thấy số Đài, nhóm UAE không thấy SĐT khách Singapore.
// onDuplicate: gọi NGAY (trước mọi await) khi lệnh bị bỏ vì vừa có người gõ / bấm y hệt — nút bấm dùng để báo người bấm.
// chung: lệnh gõ ở NHÓM CHUNG (nhiều nước một nhóm) mà KHÔNG ghi tên nước — mảng các nước của nhóm, m là nước đầu. Khi đó
//   /baocao trần đưa TIN NGÀY xuống cuối nhóm, /bot trả hướng dẫn nhóm chung, lệnh khác nhắc ghi tên nước ("/vandon tw").
// rieng: lệnh gõ ở nhóm chung CÓ ghi tên nước (bot_session.js đã tách tên nước ra, m là nước đó) — "/baocao tw" trả số riêng
//   của Đài thành một tin (bản đủ kèm camp), không đụng tin ngày.
async function runCommand(text, sender = "dòng lệnh", m = null, { onDuplicate, chung: sharedMarkets = null, rieng: namedMarket = false } = {}) {
    const command = parseCommand(text, { today: vnDateStr(), nguoi: MARKETER_LIST });
    if (!command) return false;
    const markets = m ? [m] : (argAfter("--nuoc") ? [argAfter("--nuoc").toUpperCase()] : MARKET_CODES);
    const entryKey = `${sharedMarkets ? "chung" : m || "cli"}${namedMarket ? "*" : ""}:${String(text).trim().toLowerCase()}`;
    if (Date.now() - (lastCommandAt.get(entryKey) || 0) < 60000) { log(`Bỏ lệnh lặp "${entryKey}" từ ${sender}.`); if (onDuplicate) onDuplicate(); return true; }
    lastCommandAt.set(entryKey, Date.now());
    log(`Lệnh "${String(text).trim()}" từ ${sender}${sharedMarkets ? " (nhóm chung, không ghi tên nước)" : m ? ` (nhóm ${m})` : ""}.`);

    for (const x of markets) {
        if (!MARKETS[x]) { log(`Bỏ nước lạ ${x}.`); continue; }
        const group = groupOf(x);
        if (!group) { log(`Bỏ ${x}: chưa có nhóm.`); continue; }
        // /baocao trần (hôm nay, không lọc) = TIN NGÀY: gửi tin mới xuống cuối nhóm rồi xoá tin cũ — vẫn một tin mỗi
        // ngày, chỉ đổi chỗ (30/11/2026). /vandon = danh sách khách đủ + câu nhắn soạn sẵn. Hai việc này tự xếp hàng gửi.
        const failed = (e) => enqueue(() => sendOne(command.lenh === "vandon"
            ? `⚠️ Chưa lấy được danh sách vận đơn lúc này (${e.message}). Lát nữa gõ lại.`
            : `⚠️ Chưa lấy được số lúc này (${e.message}). Lát nữa gõ lại.`, group)).catch((e2) => log("Không gửi được tin báo lỗi:", e2.message));
        const bareReport = !command.loi && command.lenh === "baocao" && command.homNay && !command.loc && !namedMarket;
        if (sharedMarkets && !bareReport) {
            const head = String(text).trim().split(/\s+/)[0];
            const reply = command.loi ? `⚠️ ${command.loi}` : command.lenh === "trogiup" ? sharedHelp(sharedMarkets) : marketHint(sharedMarkets, head);
            await enqueue(() => sendOne(reply, group)).catch((e) => log("Không gửi được tin trả lời:", e.message));
            continue;
        }
        if (bareReport) {
            try { log(`Đã trả lệnh ở ${x}: ${(await sendDayCard(x, { mode: "move" })).ghiChu}.`); }
            catch (e) { log(`Lệnh lỗi (${x}):`, e.message); await failed(e); }
            continue;
        }
        if (!command.loi && command.lenh === "vandon" && SHIPMENT_MARKETS.includes(x)) {
            try { log(`Đã trả lệnh ở ${x}: ${(await sendShipmentList(x, { buttons: buttonsFor("vandon", x) })).ghiChu}.`); }
            catch (e) { log(`Lệnh lỗi (${x}):`, e.message); if (!(e.daGui > 0)) await failed(e); }
            continue;
        }
        await enqueue(async () => {
            try {
                if (command.loi) { await sendOne(`⚠️ ${command.loi}`, group); return; }
                if (command.lenh === "trogiup") { await sendOne(helpMessage(x), group); return; }
                if (command.lenh === "gio") {
                    if (!HOURLY_MARKETS.includes(x)) { await sendOne(`ℹ️ ${MARKETS[x].ten} chưa bật tin mỗi giờ — gõ /baocao để xem số hôm nay.`, group); return; }
                    // Gõ tay không ghi "lần trước": giữ mốc (+N) của tin tự gửi đúng giờ.
                    await sendBatch([(await buildHourly(x)).text], group, { buttons: buttonsFor("gio", x) });
                    return;
                }
                if (command.lenh === "vandon") {
                    await sendOne(`ℹ️ ${MARKETS[x].ten} chưa theo dõi vận đơn — làm khi có đơn và biết hãng giao.`, group);
                    return;
                }
                if (command.lenh === "canhbao") {
                    const todayStr = vnDateStr();
                    await sendOne(buildMarketAlert((await getRealtime(todayStr)).campaigns, CFG, x, todayStr), group, { buttons: buttonsFor("ads", x) });
                    return;
                }
                const r = await buildReport(x, command.ngay, command.homNay);
                // "chitiet" và ngày đã qua: bản đủ kèm chi tiết camp; "team": chỉ số đầu tin; tên người: camp của người đó.
                const reply = command.loc === "team" ? r.teamMessage : command.loc && command.loc !== "chitiet" ? r.tinNguoi(command.loc) : r.tinGop;
                log(`Đã trả lệnh ở ${x}: ${await sendBatch([reply], group, { buttons: buttonsFor("ads", x) })} tin.`);
            } catch (e) {
                log(`Lệnh lỗi (${x}):`, e.message);
                if (e.daGui > 0) return;                   // gửi được một phần rồi — không chen tin lỗi vào giữa
                const errorReply = command.lenh === "vandon" ? `⚠️ Chưa lấy được danh sách vận đơn lúc này (${e.message}). Lát nữa gõ lại.`
                    : /Sheet chưa có dòng/.test(e.message)
                        ? `⚠️ Sheet chưa có số ngày ${ddmm(command.ngay)} — vòng ghi Sheet chạy mỗi giờ phút 20, lát nữa gõ lại.`
                        : `⚠️ Chưa lấy được số lúc này (${e.message}). Lát nữa gõ lại.`;
                try { await sendOne(errorReply, group); } catch (e2) { log("Không gửi được tin báo lỗi:", e2.message); }
            }
        });
    }
    return true;
}

module.exports = { runCommand };
