// ═══════════════════════════════════════════════════════════════════
// Điều khiển bot từ trang /admin → Khoá kết nối → Telegram (16/11/2026 bản Zalo; 30/11/2026 chuyển sang Telegram).
//
// Trang ghi YÊU CẦU vào bảng zalo_requests; ở đây bot nhặt từng cái (GET /api/talpha/zalo/bot?claim=1, chìa nội bộ),
// làm, rồi ghi kết quả + TRẠNG THÁI (POST /api/talpha/zalo/bot) — như nút "Cập nhật ngay" với lịch việc nền:
//   pair            kết nối lại bằng Bot Token đang lưu trên trang (vừa nhập / vừa đổi token), đọc lại nhóm
//   refresh_groups  soát lại danh sách nhóm bot đang ở
//   set_group       chọn nhóm nhận tin (bảng zalo_market_groups). market = "ALL" (01/12/2026 — Sỹ Anh: "gộp lại thành 1 nhóm
//                   chung cho tất cả các thị trường"): NHÓM CHUNG của mọi nước — trang chỉ còn chọn nhóm này; chọn thì các
//                   dòng nhóm riêng từng nước bị bỏ. market = mã nước: nhóm riêng của nước đó (trang không còn dùng).
//                   market = "MOC" (10/12/2026 — Sỹ Anh: "tạo 1 nhóm mới để làm nơi gửi báo cáo vào, tách riêng với nhóm cũ"): NHÓM
//                   TIN THEO MỐC — nhóm thứ hai, mỗi ngày vài tin mới (08:00 · 13:30 · 22:00). Chọn / bỏ nhóm này không đụng nhóm
//                   chung và ngược lại; một nhóm Telegram không được làm cả hai vai (đã tách thì tách hẳn).
//   send_test       gửi một tin thử vào nhóm chung (market "ALL") / nhóm của một nước; market "MOC": gửi luôn MỘT tin báo cáo thật
//                   vào nhóm tin theo mốc — xem đúng cái nhóm sẽ nhận mỗi mốc
// Bot Token nhập ở cùng tab đó (bảng api_credentials) — không đi qua yêu cầu. Mỗi lượt nhặt, trang gửi kèm dấu vân
// tay của token đang lưu: khác token bot đang dùng thì bot tự kết nối lại (đổi token không phải bấm gì thêm).
// Nhóm / trạng thái nằm trong database qua bot_store.js — việc nào đổi chúng thì ĐỢI ghi xong mới báo "xong".
// Nhịp tim mỗi 30 giây — trang biết bot còn chạy không.
//
// createControl() nhận phụ thuộc từ ngoài (kết nối, kho, http) để thử được mà không gọi Telegram — bot_control.test.js.
// ═══════════════════════════════════════════════════════════════════
const { B } = require("./tg_text");

const CONTROL_PATH = "/api/talpha/zalo/bot";
const POLL_MS = 3000, HEARTBEAT_MS = 30_000;

const SHARED_GROUP = "ALL";       // ≡ bot_config.js → SHARED_GROUP (file này không require bot_config để thử được bằng bản giả)
const DIGEST_GROUP = "MOC";       // ≡ bot_config.js → DIGEST_GROUP: nhóm tin theo mốc (nhóm thứ hai)
const toGroupMap = (groups) => Object.fromEntries(Object.entries(groups || {})
    .filter(([, g]) => g && g.id).map(([m, g]) => [m, { id: String(g.id), name: g.name || "" }]));

/** info: {flag, ten} của một nước; nhóm chung thì ten = "của N thị trường: …". */
function testMessage(market, info, at) {
    const vn = new Date(at.getTime() + 7 * 3600000).toISOString();           // giờ VN: "HH:MM dd/mm"
    const when = `${vn.slice(11, 16)} ${vn.slice(8, 10)}/${vn.slice(5, 7)}`;
    const name = info ? `${info.flag ? info.flag + " " : ""}${info.ten || market}` : market;
    return `✅ ${B("TIN THỬ — bot báo cáo ANTALO")}\n📍 ${B("Nhóm này nhận:")} báo cáo ads + vận đơn ${name}\n🕐 ${B("Gửi thử lúc:")} ${when} (từ trang Quản trị)`;
}

/**
 * session — bot_session.js (connect, listGroups, getMarketGroups, getSharedGroup, getDigestGroup, loadGroups, enqueue, sendOne,
 *           isLoggedIn, botName, resetSession, wakeUp, markPageManaged, pruneGroups, markIntroduced, getLoginProblem, tokenFingerprint)
 * store   — bot_store.js (flush, saveGroup, removeGroup): đợi nhóm vừa đổi ghi xong vào database
 * http    — {get(path), post(path, body)} → JSON
 * digestSlots — các mốc gửi của nhóm tin theo mốc (["08:00", "13:30", "22:00"]) · sendDigest(group) — gửi ngay một tin báo cáo vào nhóm đó
 *           (bot_digest.js); không truyền thì "Gửi thử" của nhóm này chỉ gửi tin thử ngắn.
 *
 * Nhóm do TRANG quản lý: chọn nhóm ở đây thì bot thôi tự nhận nhóm theo tên và thôi tự gửi tin giới thiệu — chỉ
 * gửi vào nhóm người chọn, tin thử chỉ khi bấm "Gửi thử".
 */
function createControl({ session, http, log, markets, marketInfo = {}, now = () => new Date(), store = { flush: async () => true, saveGroup() {}, removeGroup() {} }, digestSlots = [], sendDigest = null }) {
    /** Đợi thay đổi nhóm ghi xong vào database — chưa ghi được thì báo lỗi chứ không báo "xong". */
    async function persisted(what) {
        if (!(await store.flush())) throw new Error(`chưa lưu được ${what} vào database (dashboard không trả lời) — bot vẫn thử ghi lại`);
    }
    // Mất kết nối (chưa nhập token, token bị thu hồi — bot_session.js): logged_in = false + last_error để trang hiện
    // băng đỏ. Kết nối lại được thì xoá đúng dòng lỗi mình đã ghi (lỗi khác của last_error giữ nguyên).
    // Bắt đầu = true: lần chạy TRƯỚC của bot có thể đã ghi dòng lỗi — 30/11/2026 bot khởi động lại, nối được ngay mà trang
    // vẫn hiện "Lỗi gần nhất: chưa có Bot Token" của lần chạy cũ. Lần đầu nối được thì xoá.
    let reportedLoginProblem = true;
    function loginStatus() {
        const problem = session.getLoginProblem ? session.getLoginProblem() : null;
        if (problem) {
            reportedLoginProblem = true;
            const vn = new Date(Date.parse(problem.since) + 7 * 3600000).toISOString();      // giờ VN, "HH:MM dd/mm"
            const since = `${vn.slice(11, 16)} ${vn.slice(8, 10)}/${vn.slice(5, 7)}`;
            return { logged_in: false, last_error: `Bot Telegram chưa kết nối được từ ${since}: ${problem.error}`
                + (problem.needsToken ? " — cần nhập lại Bot Token" : " — bot đang tự thử lại") };
        }
        const status = { logged_in: session.isLoggedIn() };
        if (reportedLoginProblem && status.logged_in) { reportedLoginProblem = false; status.last_error = null; }
        return status;
    }
    const sharedGroup = () => (session.getSharedGroup ? session.getSharedGroup() : null);
    const digestGroup = () => (session.getDigestGroup ? session.getDigestGroup() : null);
    const digestNote = () => (digestSlots.length ? `mỗi ngày ${digestSlots.length} tin mới lúc ${digestSlots.join(" · ")}` : "tin mới theo mốc giờ (config.json chưa khai mốc nào)");
    const sharedInfo = () => ({ ten: `của ${markets.length} thị trường: ${markets.map((m) => { const n = marketInfo[m] || {}; return `${n.flag ? n.flag + " " : ""}${n.ten || m}`; }).join(" · ")}` });
    async function pushStatus(patch = {}) {
        await http.post(CONTROL_PATH, { status: {
            ...loginStatus(),
            account_name: session.botName(),
            markets,
            // Khoá "ALL" = nhóm chung, "MOC" = nhóm tin theo mốc (trang đọc để hiện nhóm đang chọn); các khoá mã nước = nhóm từng nước đang nhận tin.
            market_groups: toGroupMap({ ...session.getMarketGroups(), ...(sharedGroup() ? { [SHARED_GROUP]: sharedGroup() } : {}), ...(digestGroup() ? { [DIGEST_GROUP]: digestGroup() } : {}) }),
            ...patch,
        } });
    }

    // Danh sách nhóm bot đang ở tự về trang: lúc bot vừa khởi động xong, và mỗi khi bot gặp nhóm mới (vừa được thêm
    // vào nhóm, có người gõ /start) — nhịp tim 30 giây thấy danh sách đã gặp đổi thì soát lại với Telegram rồi báo.
    // Không có bước này thì trang giữ danh sách cũ (kể cả nhóm Zalo của bản trước) tới khi có người bấm "Tải lại".
    let pushedGroupsSig = null;
    const groupsSig = () => (session.knownChatsSignature ? session.knownChatsSignature() : "");
    async function heartbeat() {
        const patch = {};
        if (session.isLoggedIn() && groupsSig() !== pushedGroupsSig) {
            try { patch.groups = await session.listGroups(); pushedGroupsSig = groupsSig(); }
            catch (e) { log("Chưa đọc được danh sách nhóm để báo về trang:", e.message); }
        }
        await pushStatus(patch);
    }

    /** Kết nối lại bằng token đang lưu trên trang, đọc lại nhóm, bỏ nhóm bot không còn ở. */
    async function reconnect() {
        session.resetSession();
        await session.connect();
        const groups = await session.listGroups();
        pushedGroupsSig = groupsSig();
        const dropped = session.pruneGroups(groups);
        await persisted("nhóm");
        const note = dropped.length ? ` · bỏ nhóm của ${dropped.join(", ")} (bot không ở trong)` : "";
        const message = `Đã kết nối bot ${session.botName()} · bot đang ở ${groups.length} nhóm${note}`;
        await pushStatus({ groups, last_error: null, pairing: { stage: "done", message: `${message}. Chọn nhóm nhận báo cáo ở dưới.`, qr_png: null, at: now().toISOString() } });
        session.wakeUp();
        return message;
    }

    const handlers = {
        pair: reconnect,

        async refresh_groups() {
            const groups = await session.listGroups();
            const dropped = session.pruneGroups(groups);
            await pushStatus({ groups });
            return `Bot đang ở ${groups.length} nhóm${dropped.length ? ` · bỏ nhóm của ${dropped.join(", ")} (bot không còn ở trong)` : ""}`;
        },

        async set_group({ market, group_id: groupId }) {
            const shared = market === SHARED_GROUP, digest = market === DIGEST_GROUP;
            if (!shared && !digest && !markets.includes(market)) throw new Error(`bot không phục vụ nước ${market}`);
            session.markPageManaged();
            const what = shared ? "nhóm nhận báo cáo" : digest ? "nhóm tin theo mốc" : `nhóm ${market}`;
            // Nhóm chung thay MỌI nhóm riêng từng nước: cả sáu thị trường về đúng một nhóm (bỏ nhóm chung thì không gửi gì nữa).
            const dropOwnGroups = () => { if (shared) for (const m of markets) store.removeGroup(m); };
            if (!groupId) {                       // chọn "chưa có nhóm" → thôi nhận tin
                dropOwnGroups();
                store.removeGroup(market);
                await persisted(what);
                session.loadGroups();
                await pushStatus();
                return shared ? (digestGroup() ? `Bỏ nhóm nhận báo cáo — bot thôi gửi tin ngày (nhóm tin theo mốc "${digestGroup().name}" vẫn nhận tin)` : "Bỏ nhóm nhận báo cáo — bot không gửi gì nữa")
                    : digest ? "Bỏ nhóm tin theo mốc — bot thôi gửi tin theo mốc (nhóm nhận tin ngày không đổi)" : `Bỏ nhóm ${market} — không gửi gì cho ${market}`;
            }
            const groups = await session.listGroups();
            const group = groups.find((g) => String(g.id) === String(groupId));
            if (!group) throw new Error("bot không ở nhóm này — thêm bot vào nhóm (hoặc gõ /start trong nhóm) rồi tải lại danh sách");
            // Hai vai tách hẳn (Sỹ Anh: "tách riêng với nhóm cũ"): một nhóm Telegram không vừa nhận tin ngày vừa nhận tin theo mốc.
            const sameId = (g) => !!g && String(g.id) === String(group.id);
            if (digest && (sameId(sharedGroup()) || Object.values(session.getMarketGroups()).some(sameId))) {
                throw new Error(`"${group.name}" đang là nhóm nhận tin ngày — nhóm tin theo mốc phải là một nhóm KHÁC (tạo nhóm Telegram mới, thêm bot vào rồi chọn ở đây)`);
            }
            if (!digest && sameId(digestGroup())) throw new Error(`"${group.name}" đang là nhóm tin theo mốc — chọn nhóm khác, hoặc bỏ nó ở ô nhóm tin theo mốc trước`);
            dropOwnGroups();
            store.saveGroup(market, group, "trang");
            session.markIntroduced(group.id);     // không tự nhắn giới thiệu — muốn thì bấm "Gửi thử"
            await persisted(what);
            session.loadGroups();
            await pushStatus({ groups });
            session.wakeUp();
            return shared ? `Nhóm nhận báo cáo: "${group.name}" — mỗi ngày một tin gộp ${markets.length} thị trường (ads + vận đơn), từ mốc giờ kế tiếp`
                : digest ? `Nhóm tin theo mốc: "${group.name}" — ${digestNote()}, từ mốc kế tiếp`
                : `Nhóm ${market}: "${group.name}" — nhận tin ngày (ads + vận đơn) từ mốc giờ kế tiếp`;
        },

        async send_test({ market }) {
            if (market === DIGEST_GROUP) {
                const group = digestGroup();
                if (!group) throw new Error("chưa chọn nhóm tin theo mốc");
                // Tin thử của nhóm này = MỘT tin báo cáo thật (số lúc bấm) — đúng cái nhóm sẽ nhận ở mỗi mốc.
                if (sendDigest) { await sendDigest(group); return `Đã gửi một tin báo cáo vào "${group.name}"`; }
                await session.enqueue(() => session.sendOne(testMessage(market, { ten: `${sharedInfo().ten} — ${digestNote()}` }, now()), group));
                return `Đã gửi tin thử vào "${group.name}"`;
            }
            const shared = market === SHARED_GROUP;
            const group = shared ? sharedGroup() : session.getMarketGroups()[market];
            if (!group) throw new Error(shared ? "chưa chọn nhóm nhận báo cáo" : `chưa chọn nhóm cho ${market}`);
            await session.enqueue(() => session.sendOne(testMessage(market, shared ? sharedInfo() : marketInfo[market], now()), group));
            return `Đã gửi tin thử vào "${group.name}"`;
        },
    };

    let busy = false;
    /** Một lượt: nhặt MỘT yêu cầu, làm, ghi kết quả. Đang làm dở (ghép nick chờ quét) thì lượt sau bỏ qua. */
    async function pollOnce() {
        if (busy) return null;
        busy = true;
        try {
            const { request, token_fp: tokenFp } = await http.get(`${CONTROL_PATH}?claim=1`);
            // Token trên trang khác token bot đang dùng (vừa nhập / đổi / bỏ) → kết nối lại ngay, không đợi ai bấm.
            if (typeof tokenFp === "string" && tokenFp !== session.tokenFingerprint()) {
                try { log(`Bot Token trên trang đã đổi — ${await reconnect()}.`); }
                catch (e) { log("Kết nối bằng Bot Token mới lỗi:", e.message); await pushStatus({ groups: [] }).catch(() => {}); }
            }
            if (!request) return null;
            const handler = handlers[request.action];
            let ok = false, result;
            try {
                if (!handler) throw new Error(`việc lạ: ${request.action}`);
                result = await handler(request.payload || {});
                ok = true;
            } catch (e) {
                result = e.message;
                const patch = { last_error: `${request.action}: ${e.message}` };
                if (request.action === "pair") patch.pairing = { stage: "failed", message: `Chưa kết nối được: ${e.message}`, qr_png: null, at: now().toISOString() };
                await pushStatus(patch).catch(() => {});
            }
            await http.post(CONTROL_PATH, { finish: { id: request.id, ok, result } });
            log(`Trang yêu cầu ${request.action}${request.payload && request.payload.market ? " " + request.payload.market : ""}: ${ok ? "xong" : "lỗi"} — ${result}`);
            return { ok, result };
        } catch (e) {
            log("Điều khiển từ trang lỗi:", e.message);
            return null;
        } finally {
            busy = false;
        }
    }

    function start() {
        heartbeat().catch((e) => log("Ghi trạng thái lên trang lỗi:", e.message));
        setInterval(() => { pollOnce(); }, POLL_MS);
        setInterval(() => { heartbeat().catch((e) => log("Ghi trạng thái lên trang lỗi:", e.message)); }, HEARTBEAT_MS);
    }

    return { pollOnce, pushStatus, heartbeat, start, handlers };
}

/** Bot dịch vụ (bot_main.js) gọi: nối phụ thuộc thật rồi chạy vòng nhặt yêu cầu + nhịp tim. */
function startControl() {
    const session = require("./bot_session");
    const { log, MARKET_CODES, DIGEST_SLOTS } = require("./bot_config");
    const { MARKETS } = require("./rules");
    const { dashboardHttp, getStore } = require("./bot_store");
    const { sendSlotDigest } = require("./bot_digest");
    const control = createControl({ session, http: dashboardHttp(), log, markets: MARKET_CODES, marketInfo: MARKETS, store: getStore(),
        digestSlots: DIGEST_SLOTS, sendDigest: (group) => sendSlotDigest(group) });
    control.start();
    return control;
}

module.exports = { createControl, startControl, testMessage, CONTROL_PATH, SHARED_GROUP, DIGEST_GROUP };
