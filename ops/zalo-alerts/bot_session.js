// Kết nối Telegram của bot.js (30/11/2026 — trước là phiên Zalo): kết nối bằng Bot Token, hàng gửi tin, nhóm từng
// nước, các nhóm bot đang ở, bộ nhận lệnh gõ + nút bấm. Biến kết nối chỉ nằm ở đây; module khác đọc qua
// isLoggedIn() / getMarketGroups(). Lệnh chạy bằng runCommand của bot_commands.js — bot_main.js đưa vào qua
// enableServiceMode(): bot_commands.js require module này, require ngược lại là vòng.
const crypto = require("crypto");
const CFG = require("./config");
const tg = require("./telegram");
const { B, C, M, plainText, splitMessage } = require("./tg_text");
const { MARKETS, pickGroupsByName } = require("./rules");
const { getStore } = require("./bot_store");
const { splitMarket } = require("./commands");
const { DRY, ARGS, MARKET_CODES, SHARED_GROUP, DIGEST_GROUP, sleep, log, loadState, markState, helpMessage, BOT_COMMANDS } = require("./bot_config");

// ─── Kết nối ───
// Telegram không có "phiên": mỗi lượt gọi mang Bot Token. "Đã kết nối" = token đang giữ đã gọi getMe được.
let token = "";            // token của lần kết nối gần nhất (được hay hỏng) — để biết trang đã đổi token chưa
let me = null;             // {id, username, name} của bot; null = chưa kết nối / token hỏng
let marketGroups = {};     // mã nước → nhóm nhận tin; thiếu = không gửi gì cho nước đó
let sharedGroup = null;    // nhóm CHUNG (01/12/2026) — nước nào không có nhóm riêng thì nhận tin ở đây
let digestGroup = null;    // nhóm TIN THEO MỐC (10/12/2026) — nhóm thứ hai, mỗi ngày vài tin mới (bot_digest.js); không phải nhóm của nước nào
let serviceMode = false;   // chạy dịch vụ thì mỗi lần kết nối đều bật bộ nhận lệnh
let runCommand = null;     // runCommand của bot_commands.js — có khi bật dịch vụ
let refreshCard = null;    // requestCardAction của bot_card.js — nút dưới tin ngày (đổi màn, lật trang)
let refreshDigest = null;  // requestDigestAction của bot_digest.js — nút dưới tin theo mốc của nhóm thứ hai
let poller = null;

function enableServiceMode(commandRunner, cardRefresher = null, digestRefresher = null) { serviceMode = true; runCommand = commandRunner; refreshCard = cardRefresher; refreshDigest = digestRefresher; }
const isLoggedIn = () => !!me;
const botName = () => (me ? `@${me.username}` : null);
const getMarketGroups = () => marketGroups;     // đọc lại mỗi lần: loadGroups() thay cả object
const getSharedGroup = () => sharedGroup;
const getDigestGroup = () => digestGroup;
/** Dấu vân tay của token (không lộ token) — trang gửi dấu của token đang lưu, khác là bot kết nối lại. */
const fingerprint = (t) => (t ? crypto.createHash("sha256").update(String(t)).digest("hex").slice(0, 12) : "");
const tokenFingerprint = () => fingerprint(token);

// ─── Mất kết nối — trang hiện băng đỏ ───
// Token bị thu hồi / chưa nhập thì chính bot không nhắn được vào Telegram để báo: bot_control.js đẩy cái này lên
// zalo_bot_status (logged_in = false + last_error), dashboard hiện băng đỏ đầu trang.
let loginProblem = null;        // null = kết nối được / chưa thử; { error, since, needsToken }
function markLoginLost(message, needsToken) {
    loginProblem = { error: message, since: loginProblem ? loginProblem.since : new Date().toISOString(), needsToken };
}
const getLoginProblem = () => loginProblem;

async function connect() {
    if (me) return me;
    const latest = await getStore().refreshToken();
    try {
        const info = await tg.getMe(latest);
        token = latest; me = info; loginProblem = null;
        log(`Đã kết nối bot Telegram @${info.username}.`);
        if (serviceMode) {
            startListener();
            syncCommands();
            seedSaleChat().catch((e) => log("Chưa soát được nhóm Sale của AI Chatbot:", e.message));
        }
    } catch (e) {
        token = latest;
        if (serviceMode) markLoginLost(e.message, tg.isAuthError(e));
        throw e;
    }
    return me;
}

/** Bỏ kết nối trong bộ nhớ (trang vừa đổi / bỏ token): tắt bộ nhận lệnh, lần sau connect() đọc lại token. */
function resetSession() {
    if (poller) { poller.stop(); poller = null; }
    me = null;
    commandChats = new Set();
}

// Giữ kết nối: mỗi giờ gọi getMe — token bị thu hồi thì trang phải biết sớm, không đợi tới mốc gửi kế tiếp.
async function keepSessionAlive() {
    if (!me) return connect().catch((e) => log("Kết nối Telegram lỗi:", e.message));
    try { await tg.getMe(token); }
    catch (e) {
        if (!tg.isAuthError(e)) return;                 // rớt mạng thoáng qua — lần gửi tới tự thử
        log("Bot Token Telegram không còn dùng được:", e.message);
        resetSession();
        markLoginLost(e.message, true);
    }
}

// ─── Gửi ───
function printDry(text, group, buttons) {
    const parts = splitMessage(text, CFG.maxChars ? { maxChars: CFG.maxChars } : undefined);
    parts.forEach((p, i) => {
        const plain = plainText(p);
        console.log(`\n──── tin${group ? ` → "${group.name}"` : ""}${parts.length > 1 ? ` (phần ${i + 1}/${parts.length})` : ""} · ${plain.length} ký tự ────\n${plain}`);
        if (ARGS.includes("--html")) console.log(`   [HTML gửi Telegram]\n${require("./tg_text").toHtml(p)}`);
    });
    if (buttons && buttons.length) console.log(`   [nút bấm: ${buttons.map((row) => row.map((b) => b.text).join(" | ")).join("  /  ")}]`);
    return parts.length;
}

/** Gửi một bản tin vào nhóm (dài thì tự chia). buttons: hàng nút bấm dưới tin cuối. Trả số tin đã gửi. */
async function sendOne(text, group, { buttons } = {}) {
    if (DRY) return printDry(text, group, buttons);
    if (!group) throw new Error("chưa có nhóm nhận tin — chọn nhóm ở /admin → Khoá kết nối → Telegram");
    await connect();
    try {
        return await tg.sendToGroup(token, group.id, text, {
            maxChars: CFG.maxChars, sendGapMs: CFG.sendGapMs, buttons, onMigrate: (newId) => migrateGroup(group.id, newId),
        });
    } catch (e) {
        if (tg.isAuthError(e)) { resetSession(); if (serviceMode) markLoginLost(e.message, true); }
        throw e;
    }
}

// ─── Tin ngày: một tin nhiều màn, sửa tại chỗ (bot_card.js) ───
/** Token hỏng lúc gọi Telegram → bỏ kết nối + ghi lỗi cho trang, rồi ném lại. */
async function guarded(fn) {
    await connect();
    try { return await fn(); }
    catch (e) {
        if (tg.isAuthError(e)) { resetSession(); if (serviceMode) markLoginLost(e.message, true); }
        throw e;
    }
}
/** Gửi thẻ thành ĐÚNG MỘT tin (thẻ luôn dựng vừa khung; lỡ dài thì cắt phần đầu). Trả mã tin để lần sau sửa tại chỗ. */
async function sendCard(text, group, { buttons } = {}) {
    if (DRY) { printDry(text, group, buttons); return null; }
    if (!group) throw new Error("chưa có nhóm nhận tin — chọn nhóm ở /admin → Khoá kết nối → Telegram");
    const [first] = splitMessage(text);
    const post = (chatId) => tg.sendOnePart(token, chatId, first, { buttons });
    const msg = await guarded(() => post(group.id).catch((e) => {
        if (!e.migrateTo) throw e;
        migrateGroup(group.id, e.migrateTo);              // nhóm vừa thành siêu nhóm: chuyển mã rồi gửi vào mã mới
        return post(e.migrateTo);
    }));
    return msg && msg.message_id;
}
const editCard = (group, messageId, text, { buttons } = {}) => guarded(() => tg.editMessage(token, group.id, messageId, text, { buttons }));
const deleteCard = (group, messageId) => tg.deleteMessage(token, group.id, messageId);
const clearCardButtons = (group, messageId) => tg.clearButtons(token, group.id, messageId);

// Mọi lần gửi xếp MỘT hàng: hai người gõ lệnh cùng lúc, hay lệnh rơi đúng lúc tin 8h30 đang gửi, thì loạt sau
// đợi loạt trước — không xen tin của hai loạt vào nhau.
let sendQueue = Promise.resolve();
function enqueue(fn) {
    const p = sendQueue.then(fn);
    sendQueue = p.catch(() => {});
    return p;
}

/** Gửi lần lượt; nút bấm gắn ở tin cuối. Trả số tin đã gửi được; hỏng giữa chừng thì dừng và ném lỗi kèm số đó. */
async function sendBatch(texts, group, { buttons } = {}) {
    const list = texts.filter(Boolean);
    let sentCount = 0;
    for (const [i, t] of list.entries()) {
        if (sentCount > 0 && !DRY) await sleep(CFG.sendGapMs || 1500);
        try { await sendOne(t, group, { buttons: i === list.length - 1 ? buttons : undefined }); }
        catch (e) { e.daGui = sentCount; throw e; }
        sentCount++;
    }
    return sentCount;
}

// Nhóm của nước m; dry-run không cần nhóm thật (chỉ in) — mọi nước in chung một nhóm giả.
const DRY_GROUP = { id: "", name: "BÁO CÁO CHUNG (in thử)" };
const groupOf = (m) => marketGroups[m] || (DRY ? DRY_GROUP : null);
/** Các nước nhận tin ở nhóm này, đúng thứ tự config.json — từ hai nước trở lên là NHÓM CHUNG. */
const marketsOfChat = (chatId) => MARKET_CODES.filter((x) => marketGroups[x] && String(marketGroups[x].id) === String(chatId));
const marketOfChat = (chatId) => marketsOfChat(chatId)[0] || null;
/** "Bảng" của nước m = nhóm nhận tin + MỌI nước cùng nhóm đó. Mỗi bảng MỘT thẻ ngày (bot_card.js), khoá = mã nhóm. */
function boardOf(m) {
    const group = groupOf(m);
    if (!group) return null;
    const markets = marketGroups[m] ? marketsOfChat(group.id) : MARKET_CODES.filter((x) => !marketGroups[x]);
    return { key: String(group.id) || "in-thu", group, markets };
}
/** Mọi bảng đang có nhóm — vòng rà mốc giờ đi theo bảng, không theo nước (nhóm chung chỉ nhận MỘT thẻ). */
function boards() {
    const seen = new Set(), out = [];
    for (const m of MARKET_CODES) {
        const b = boardOf(m);
        if (b && !seen.has(b.key)) { seen.add(b.key); out.push(b); }
    }
    return out;
}

// ─── Các nhóm bot đang ở ───
// Telegram không cho bot hỏi "tôi ở nhóm nào": bot ghi lại nhóm mỗi khi được thêm vào / có tin tới (state.tgNhom),
// trang /admin lấy danh sách này để chọn nhóm cho từng nước. listGroups() soát lại từng nhóm còn vào được không.
const KNOWN_KEY = "tgNhom";
function rememberChat(chat) {
    if (!chat || chat.type === "private" || chat.id == null) return;
    const id = String(chat.id), name = chat.title || "(không tên)";
    const known = (loadState()[KNOWN_KEY] || {})[id];
    if (known && known.name === name) return;
    markState((s) => { (s[KNOWN_KEY] = s[KNOWN_KEY] || {})[id] = { name, type: chat.type, at: new Date().toISOString() }; });
}
function forgetChat(chatId) {
    if (!(loadState()[KNOWN_KEY] || {})[String(chatId)]) return;
    markState((s) => { if (s[KNOWN_KEY]) delete s[KNOWN_KEY][String(chatId)]; });
}

/** Dấu của danh sách nhóm đã gặp — bot_control.js so để biết lúc nào cần báo lại danh sách nhóm về trang. */
const knownChatsSignature = () => JSON.stringify(Object.entries(loadState()[KNOWN_KEY] || {}).map(([id, c]) => [id, c.name]).sort());

/** Nhóm bot đang ở: [{id, name, members}] — soát từng nhóm với Telegram, nhóm bot không còn vào được thì quên. */
async function listGroups() {
    await connect();
    const known = loadState()[KNOWN_KEY] || {};
    // Nhóm đã chọn cho một nước cũng soát (kể cả khi chưa nằm trong danh sách đã gặp — mã nhóm Zalo cũ sẽ rơi ở đây).
    const ids = new Set([...Object.keys(known), ...Object.values(marketGroups).map((g) => String(g.id)), ...[sharedGroup, digestGroup].filter(Boolean).map((g) => String(g.id))]);
    const out = [];
    for (const id of ids) {
        try {
            const g = await tg.getChat(token, id);
            out.push({ id: g.id, name: g.name, members: g.members });
            if (!known[id] || known[id].name !== g.name) rememberChat({ id: g.id, title: g.name, type: g.type });
        } catch (e) {
            if (tg.isChatGone(e)) forgetChat(id);
            else if (known[id]) out.push({ id, name: known[id].name, members: null });     // Telegram chập chờn — giữ tên đã biết
        }
    }
    return out.sort((a, b) => a.name.localeCompare(b.name, "vi"));
}

/** Telegram nâng nhóm thành "siêu nhóm" thì mã nhóm đổi — chuyển nhóm đã chọn + danh sách đã gặp sang mã mới. */
function migrateGroup(oldId, newId) {
    const store = getStore();
    for (const m of STORE_GROUP_KEYS()) {          // theo từng dòng của kho — nhóm chung chỉ có MỘT dòng
        const g = store.readGroup(m);
        if (g && String(g.id) === String(oldId)) { store.saveGroup(m, { id: String(newId), name: g.name }, g.method || "trang"); log(`Nhóm ${groupLabel(m)} "${g.name}" đổi mã ${oldId} → ${newId} (Telegram nâng thành siêu nhóm).`); }
    }
    const known = (loadState()[KNOWN_KEY] || {})[String(oldId)];
    markState((s) => {
        const all = (s[KNOWN_KEY] = s[KNOWN_KEY] || {});
        delete all[String(oldId)];
        all[String(newId)] = { name: (known && known.name) || "", type: "supergroup", at: new Date().toISOString() };
    });
    loadGroups();
}

// ─── Nhận lệnh: chữ gõ trong nhóm + nút bấm dưới tin ───
// Chỉ nghe ĐÚNG các nhóm đã chọn nhận báo cáo: gõ /baocao ở nhóm khác bot im, không lộ số ra ngoài. Nhóm chưa chọn
// chỉ được trả lời /start, /id (tên + mã nhóm, để chọn trên trang) — không kèm con số nào.
// NHÓM CHUNG (nhiều nước một nhóm): lệnh cần biết nước thì người gõ ghi tên nước sau lệnh ("/vandon tw" — commands.js →
// splitMarket) — runCommand nhận cờ `rieng`; không ghi thì nhận cờ `chung` và nhắc cách gõ, riêng /baocao trần vẫn đưa tin ngày xuống cuối nhóm.
const senderName = (from) => (from ? [from.first_name, from.last_name].filter(Boolean).join(" ") || from.username || String(from.id) : "?");

/** "/baocao@TenBot homqua" → "/baocao homqua". Gọi đích danh bot KHÁC → null (không phải việc của mình). */
function normalizeCommand(text) {
    const s = String(text || "").trim();
    const m = s.match(/^(\/[^\s@]+)@(\S+)(.*)$/s);
    if (!m) return s;
    return me && m[2].toLowerCase() === me.username.toLowerCase() ? m[1] + m[3] : null;
}

/** /phutrach — người gõ nhận nhắc tên (@) trong tin vận đơn của nước đó; "/phutrach bo" thôi nhắc. */
async function setOwner(m, from, text, group) {
    if (/\b(bo|bỏ|xoa|xoá|xóa)\b/i.test(text)) {
        markState((s) => { if (s.phuTrach) delete s.phuTrach[m]; });
        return sendOne(`✅ Tin vận đơn ${MARKETS[m].flag} ${MARKETS[m].ten} thôi nhắc tên riêng ai.`, group);
    }
    const name = (from.first_name || from.username || "bạn").trim();
    markState((s) => { (s.phuTrach = s.phuTrach || {})[m] = { ten: name, uid: String(from.id) }; });
    return sendOne(`✅ Từ giờ tin vận đơn ${MARKETS[m].flag} ${B(MARKETS[m].ten)} nhắc tên ${M(name, from.id)}.\nGõ /phutrach bo để thôi.`, group);
}

async function handleMessage(msg) {
    if (!msg || !msg.chat) return;
    if (msg.chat.type !== "private") rememberChat(msg.chat);
    if (msg.migrate_to_chat_id) { migrateGroup(msg.chat.id, msg.migrate_to_chat_id); return; }
    const text = normalizeCommand(typeof msg.text === "string" ? msg.text : "");
    if (!text || !text.startsWith("/")) return;
    // Lệnh gõ lúc bot tắt, bật lại mới tới tay: không trả lời muộn (người gõ đã thôi chờ, số đã khác).
    if (Date.now() / 1000 - Number(msg.date || 0) > 120) return;
    const markets = marketsOfChat(msg.chat.id);
    if (!markets.length) {
        if (!/^\/(start|id)\b/i.test(text)) return;
        const where = msg.chat.type === "private" ? "Thêm bot vào nhóm nhận báo cáo" : `Nhóm ${B(msg.chat.title || "này")} (mã ${C(String(msg.chat.id))}) chưa được chọn nhận báo cáo`;
        await enqueue(() => sendOne(`🤖 ${B("Bot báo cáo TALPHA")}\n${where} — vào Quản trị → Khoá kết nối → Telegram, bấm "Tải lại danh sách nhóm" rồi chọn nhóm nhận báo cáo.`, { id: msg.chat.id, name: msg.chat.title || "riêng" }));
        return;
    }
    const { market, command, opts } = routeCommand(text, markets);
    if (/^\/phutrach\b/i.test(command)) {
        const group = marketGroups[markets[0]];
        await enqueue(() => (opts.chung ? sendOne(marketHint(markets, "/phutrach"), group) : setOwner(market, msg.from || {}, command, group)));
        return;
    }
    await runCommand(command, senderName(msg.from), market, opts);
}

/** Lệnh gõ / bấm trong nhóm → nước nào chạy. Nhóm một nước: nước đó. Nhóm chung: tên nước ghi sau lệnh (cờ `rieng`); không ghi → cờ `chung`. */
function routeCommand(text, markets) {
    if (markets.length < 2) return { market: markets[0], command: text, opts: {} };
    const { nuoc, text: command } = splitMarket(text, markets);
    // /bot luôn trả hướng dẫn của NHÓM CHUNG, kể cả khi gõ kèm tên nước (hướng dẫn nhóm một nước ghi "mỗi nước một nhóm").
    return nuoc && !/^\/(bot|lenh|help)\b/i.test(command) ? { market: nuoc, command, opts: { rieng: true } } : { market: markets[0], command: nuoc ? command : text, opts: { chung: markets } };
}
/** Nhóm chung, lệnh cần biết nước mà người gõ không ghi: nhắc cách gõ. */
const marketHint = (markets, command) => `ℹ️ Nhóm này có ${markets.length} thị trường — thêm tên thị trường sau lệnh, ví dụ ${C(`${command} ${markets[0].toLowerCase()}`)}.\n`
    + `Mã: ${markets.map((x) => `${MARKETS[x].flag} ${x.toLowerCase()}`).join(" · ")}`;

async function handleCallback(q) {
    const chat = q.message && q.message.chat;
    const data = String(q.data || "");
    // Nhóm TIN THEO MỐC: chỉ có nút dưới tin báo cáo (CHÍNH tin đó đổi màn — bot_digest.js). Không lệnh nào chạy ở nhóm này.
    if (chat && digestGroup && String(chat.id) === String(digestGroup.id)) {
        if (!(data.startsWith("the:") && refreshDigest)) { await tg.answerCallback(token, q.id); return; }
        const { answer, done } = refreshDigest(digestGroup, q.message.message_id, senderName(q.from), data);
        await tg.answerCallback(token, q.id, answer);
        await done;
        return;
    }
    const markets = chat ? marketsOfChat(chat.id) : [];
    if (!markets.length) { await tg.answerCallback(token, q.id, "Nhóm này chưa được chọn nhận báo cáo."); return; }
    if (data.startsWith("the:") && refreshCard) {         // nút của tin ngày: CHÍNH tin đó đổi màn, không gửi tin mới
        const { answer, done } = refreshCard(markets[0], q.message.message_id, senderName(q.from), data);
        await tg.answerCallback(token, q.id, answer);
        await done;
        return;
    }
    if (!data.startsWith("/")) { await tg.answerCallback(token, q.id); return; }
    let duplicate = false;
    const { market, command, opts } = routeCommand(data, markets);
    const done = runCommand(command, `${senderName(q.from)} (bấm nút)`, market, { ...opts, onDuplicate: () => { duplicate = true; } });
    await tg.answerCallback(token, q.id, duplicate ? "Vừa có người bấm lệnh này — xem tin ngay bên dưới ⬇️" : "⏳ Đang lấy số…");
    await done;
}

async function handleUpdate(u) {
    if (u.my_chat_member) {
        const { chat, new_chat_member: member } = u.my_chat_member;
        if (!chat || chat.type === "private") return;
        if (["left", "kicked"].includes(member && member.status)) { forgetChat(chat.id); log(`Bot bị gỡ khỏi nhóm "${chat.title}" (${chat.id}).`); }
        else { rememberChat(chat); log(`Bot đang ở nhóm "${chat.title}" (${chat.id}).`); wakeUp(); }
        return;
    }
    if (u.callback_query) return handleCallback(u.callback_query);
    return handleMessage(u.message);
}

function startListener() {
    if (poller) poller.stop();
    poller = tg.startPolling({
        token, log, onUpdate: handleUpdate,
        onAuthLost: (e) => { resetSession(); markLoginLost(e.message, true); },
    });
}

// Vòng chờ lúc khởi động (bot_main.js) đợi tới 10' mỗi lượt — nhập token / chọn nhóm trên trang thì đánh thức ngay.
let wake = null;
function waitOrWake(ms) {
    return new Promise((resolve) => {
        const timer = setTimeout(() => { wake = null; resolve(); }, ms);
        wake = () => { clearTimeout(timer); wake = null; resolve(); };
    });
}
function wakeUp() { if (wake) wake(); }

// ─── Nhóm từng nước ───
// Nhóm do trang /admin → Khoá kết nối → Telegram quản lý (cờ nhomTuTrang, ghi khi chọn nhóm trên trang): bot KHÔNG
// tự nhận nhóm theo tên, KHÔNG tự gửi tin giới thiệu — chỉ gửi vào nhóm người chọn (16/11/2026, bản Zalo: bot tự
// nhận 4 nhóm thật của team và nhắn giới thiệu vào cả 4 ngay lúc ghép).
const PAGE_MANAGED_KEY = "nhomTuTrang";
const pageManaged = () => !!loadState()[PAGE_MANAGED_KEY];
function markPageManaged() { markState((s) => { s[PAGE_MANAGED_KEY] = new Date().toISOString(); }); }

// NHÓM CHUNG (01/12/2026 — Sỹ Anh: "gộp lại thành 1 nhóm chung cho tất cả các thị trường"): trang chỉ chọn MỘT nhóm, lưu ở
// dòng SHARED_GROUP của kho. Nước nào không có dòng riêng thì nhận tin ở nhóm chung — nước mới thêm ở /admin → Thị trường
// vào nhóm chung ngay, không phải chọn lại.
// NHÓM TIN THEO MỐC (10/12/2026 — Sỹ Anh: "tạo 1 nhóm mới để làm nơi gửi báo cáo vào, tách riêng với nhóm cũ"): dòng DIGEST_GROUP
// của kho. KHÔNG vào marketGroups — nhóm này không có tin ngày, không menu lệnh, bot không nghe lệnh GÕ ở đó (marketsOfChat trống);
// nút dưới tin báo cáo thì có (handleCallback → bot_digest.js).
const groupLabel = (m) => (m === SHARED_GROUP ? "chung" : m === DIGEST_GROUP ? "tin theo mốc" : m);
/** Mọi dòng nhóm của kho: nhóm chung, nhóm tin theo mốc, rồi nhóm riêng từng nước. */
const STORE_GROUP_KEYS = () => [SHARED_GROUP, DIGEST_GROUP, ...MARKET_CODES];
function loadGroups() {
    sharedGroup = getStore().readGroup(SHARED_GROUP);
    digestGroup = getStore().readGroup(DIGEST_GROUP);
    marketGroups = Object.fromEntries(MARKET_CODES.map((m) => [m, getStore().readGroup(m) || sharedGroup]).filter(([, g]) => g));
    syncCommands();
}

// ─── Danh sách lệnh "/" — riêng từng nhóm đã gán nước ───
// Bot dùng chung với bot báo Sale của AI Chatbot (Sỹ Anh chốt 30/11/2026: "dùng cái Tele của bot báo Sale luôn"): nhóm Sale
// và mọi nhóm chưa gán nước KHÔNG hiện menu /baocao… vì ở đó bot không trả lời các lệnh ấy. Lỗi thì ghi một dòng rồi thôi
// (menu chỉ là tiện ích) — lần kết nối sau đặt lại.
let commandChats = new Set();      // mã nhóm đã đặt danh sách lệnh trong lần kết nối này
function syncCommands() {
    if (!serviceMode || !me) return;
    const want = new Set(Object.values(marketGroups).map((g) => String(g.id)));
    for (const id of want) {
        if (commandChats.has(id)) continue;
        commandChats.add(id);
        tg.setCommands(token, BOT_COMMANDS, id).catch((e) => log(`Chưa đặt được danh sách lệnh cho nhóm ${id}:`, e.message));
    }
    for (const id of [...commandChats]) {
        if (want.has(id)) continue;
        commandChats.delete(id);
        tg.clearCommands(token, id).catch(() => {});
    }
}

/** Nhóm Sale của AI Chatbot: bot dùng chung nên đã ở sẵn trong nhóm đó, mà Telegram không tự báo những nhóm bot ở từ trước —
 *  trang đưa mã nhóm (kho → sale_chat_id), bot soát rồi ghi vào danh sách để chọn được ngay ở /admin. KHÔNG tự gán nước. */
async function seedSaleChat() {
    const store = getStore();
    const id = store.getSaleChat ? String(store.getSaleChat() || "") : "";
    if (!id || (loadState()[KNOWN_KEY] || {})[id]) return;
    const g = await tg.getChat(token, id);
    if (g.type !== "group" && g.type !== "supergroup") return;
    rememberChat({ id: g.id, title: g.name, type: g.type });
    log(`Bot đang ở nhóm "${g.name}" (${g.id}) — nhóm Sale của AI Chatbot.`);
    wakeUp();
}

/** Bỏ nhóm mà bot KHÔNG còn ở trong (bị gỡ khỏi nhóm; mã nhóm Zalo còn lại từ bản cũ). Trả mã các nước vừa bỏ (nhóm chung: "tất cả thị trường" · nhóm thứ hai: "tin theo mốc"). */
function pruneGroups(groups) {
    const ids = new Set((groups || []).map((g) => String(g.id)));
    const dropped = [];
    for (const m of STORE_GROUP_KEYS()) {
        const g = getStore().readGroup(m);
        if (g && !ids.has(String(g.id))) {
            getStore().removeGroup(m);
            dropped.push(m === SHARED_GROUP ? "tất cả thị trường" : m === DIGEST_GROUP ? "tin theo mốc" : m);
            log(`Bỏ nhóm ${groupLabel(m)} "${g.name}" — bot Telegram không ở nhóm này.`);
        }
    }
    if (dropped.length) loadGroups();
    return dropped;
}
const pruneStaleGroups = async () => pruneGroups(await listGroups());

/** Nhóm chọn trên trang: đánh dấu đã giới thiệu để bot không tự nhắn gì — người chọn bấm "Gửi thử" khi muốn. */
function markIntroduced(groupId) {
    markState((s) => { (s.gioiThieu = s.gioiThieu || {})[groupId] = new Date().toISOString(); });
}

async function introduceNewGroups() {
    if (pageManaged()) return;
    for (const m of MARKET_CODES) {
        const group = marketGroups[m];
        if (!group || (loadState().gioiThieu || {})[group.id]) continue;
        await enqueue(() => sendOne(helpMessage(m), group));
        markIntroduced(group.id);
        log(`Đã gửi tin giới thiệu vào nhóm "${group.name}".`);
    }
}

// Nước chưa có nhóm → tìm trong các nhóm bot đang ở, theo đúng mẫu tên "ADS + VẬN ĐƠN <nước>". Một nước khớp hai
// nhóm trở lên thì KHÔNG đoán.
async function autoAssignGroups() {
    if (pageManaged()) return;
    const missing = MARKET_CODES.filter((m) => !marketGroups[m]);
    if (!missing.length) return;
    let allGroups;
    try { allGroups = await listGroups(); }
    catch (e) { log("Không đọc được danh sách nhóm để tự nhận:", e.message); return; }
    const { chon: picked, trung: ambiguous, thieu: stillMissing } = pickGroupsByName(allGroups, missing);
    for (const [m, g] of Object.entries(picked)) {
        getStore().saveGroup(m, g, "tu-nhan");
        log(`Tự nhận nhóm ${m}: "${g.name}" (${g.id}).`);
    }
    for (const [m, xs] of Object.entries(ambiguous)) log(`${m}: ${xs.length} nhóm cùng mẫu tên — không tự chọn (${xs.map((g) => g.id).join(", ")}). Chọn ở /admin → Khoá kết nối → Telegram.`);
    for (const m of stillMissing) log(`${m}: bot chưa ở nhóm "ADS + VẬN ĐƠN ${MARKETS[m].ten.toUpperCase()}" — chưa gửi gì cho ${m}.`);
    loadGroups();
}

module.exports = {
    enableServiceMode, isLoggedIn, botName, getMarketGroups, getSharedGroup, getDigestGroup, getLoginProblem, tokenFingerprint, fingerprint,
    connect, sendOne, sendCard, editCard, deleteCard, clearCardButtons, enqueue, sendBatch, groupOf, marketsOfChat, boardOf, boards, keepSessionAlive, introduceNewGroups, loadGroups, autoAssignGroups,
    resetSession, waitOrWake, wakeUp, pageManaged, markPageManaged, pruneGroups, pruneStaleGroups, markIntroduced,
    listGroups, knownChatsSignature, rememberChat, forgetChat, migrateGroup, normalizeCommand, handleUpdate, marketOfChat, marketHint,
};
