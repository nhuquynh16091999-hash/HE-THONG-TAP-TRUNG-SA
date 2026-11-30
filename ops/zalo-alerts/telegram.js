// Gửi / nghe qua Telegram Bot API — đường CHÍNH THỨC của Telegram (30/11/2026, thay zalo.js + zca-js).
//
// Khác hẳn bản Zalo (nick phụ giả làm Zalo Web): không quét QR, không có "phiên" để bị đá, không trái điều khoản.
// Bot chỉ cần MỘT thứ: Bot Token do @BotFather cấp — nhập ở /admin → Khoá kết nối → Telegram (bảng api_credentials,
// mã hoá), bot đọc qua bot_store.js. Token là KHOÁ: không bao giờ in ra log (lỗi mạng của fetch có thể kèm URL).
//
// Bot KHÔNG hỏi được Telegram "tôi đang ở nhóm nào" — nó chỉ biết một nhóm khi nhóm đó có việc tới tay nó (được
// thêm vào nhóm, có người gõ lệnh). bot_session.js ghi các nhóm đã gặp vào trạng thái bot; getChat() ở đây soát lại
// từng nhóm còn vào được không.
const { toHtml, plainText, splitMessage } = require("./tg_text");

// TELEGRAM_API_BASE: chỉ để chạy thử với máy chủ Telegram giả, hoặc khi tự dựng Bot API server riêng. Bỏ trống = Telegram thật.
const API = String(process.env.TELEGRAM_API_BASE || "https://api.telegram.org").replace(/\/+$/, "");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class TelegramError extends Error {
    constructor(message, extra = {}) { super(message); Object.assign(this, extra); }
}

/** Gọi một method của Bot API. Lỗi → TelegramError {code, retryAfter, migrateTo, network, timeout, aborted}. */
async function callApi(token, method, params = {}, { timeoutMs = 20_000, fetchFn = fetch, signal = null } = {}) {
    if (!token) throw new TelegramError("chưa có Bot Token Telegram — nhập ở /admin → Khoá kết nối → Telegram", { code: 0, noToken: true });
    // Hạn chờ + dừng từ ngoài (startPolling.stop) chung một bộ ngắt.
    const ctrl = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; ctrl.abort(); }, timeoutMs);
    const onAbort = () => ctrl.abort();
    if (signal) { if (signal.aborted) ctrl.abort(); else signal.addEventListener("abort", onAbort, { once: true }); }
    let res, body;
    try {
        res = await fetchFn(`${API}/bot${token}/${method}`, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify(params), signal: ctrl.signal,
        });
        body = await res.json().catch(() => null);
    } catch (e) {
        const message = String((e && e.message) || e).split(token).join("***");
        if (timedOut) throw new TelegramError("Telegram không trả lời", { timeout: true });
        if (signal && signal.aborted) throw new TelegramError("đã dừng", { aborted: true });
        // Kèm mã lỗi tầng dưới (ECONNRESET, UND_ERR_SOCKET…) — "fetch failed" trơn không nói được đứt ở đâu.
        const cause = e && e.cause && (e.cause.code || e.cause.name) ? ` · ${e.cause.code || e.cause.name}` : "";
        throw new TelegramError(`lỗi mạng tới Telegram (${message}${cause})`, { network: true });
    } finally {
        clearTimeout(timer);
        if (signal) signal.removeEventListener("abort", onAbort);
    }
    if (res.ok && body && body.ok) return body.result;
    const p = (body && body.parameters) || {};
    throw new TelegramError(`Telegram từ chối ${method}: ${(body && body.description) || `HTTP ${res.status}`}`, {
        code: (body && body.error_code) || res.status,
        description: (body && body.description) || "",
        retryAfter: p.retry_after ? Number(p.retry_after) : null,
        migrateTo: p.migrate_to_chat_id != null ? String(p.migrate_to_chat_id) : null,
    });
}

/** Token sai / bị thu hồi — phải nhập token khác, thử lại cũng vô ích. */
const isAuthError = (e) => !!e && (e.code === 401 || e.code === 404 || e.noToken);
/** Bot không còn vào được nhóm này (bị xoá khỏi nhóm, nhóm bị xoá, mã nhóm không phải của Telegram). */
const isChatGone = (e) => !!e && (e.code === 403 || (e.code === 400 && /chat not found|group chat was deactivated|PEER_ID_INVALID/i.test(e.description || "")));

async function getMe(token, opts) {
    const me = await callApi(token, "getMe", {}, opts);
    return { id: String(me.id), username: me.username || "", name: me.first_name || me.username || "bot" };
}

/** Thông tin một nhóm bot đang ở: {id, name, type, members}. Bot không vào được → ném TelegramError (isChatGone). */
async function getChat(token, chatId, opts) {
    const c = await callApi(token, "getChat", { chat_id: chatId }, opts);
    let members = null;
    try { members = await callApi(token, "getChatMemberCount", { chat_id: chatId }, opts); } catch { /* không bắt buộc */ }
    return { id: String(c.id), name: c.title || c.username || [c.first_name, c.last_name].filter(Boolean).join(" ") || "(không tên)", type: c.type, members };
}

/** Hàng nút bấm dưới tin: [[{text, data}]] → inline_keyboard. data = lệnh bot sẽ chạy khi bấm (≤ 64 byte). */
const keyboard = (rows) => (rows && rows.length
    ? { inline_keyboard: rows.map((row) => row.map((b) => (b.url ? { text: b.text, url: b.url } : { text: b.text, callback_data: String(b.data).slice(0, 64) }))) }
    : undefined);

/**
 * Gửi MỘT tin (đã vừa khung). Bị giới hạn tốc độ (429) thì đợi đúng số giây Telegram bảo rồi gửi lại; lỗi mạng
 * (chưa nối được) thử lại 2 lần — hết giờ chờ thì KHÔNG thử lại (có thể Telegram đã nhận, gửi lại là trùng tin).
 * HTML bị từ chối (không nên xảy ra — toHtml luôn cân thẻ) thì gửi chữ trơn: mất định dạng còn hơn mất tin.
 */
async function sendOnePart(token, chatId, text, { buttons, opts, wait = sleep } = {}) {
    const base = { chat_id: chatId, link_preview_options: { is_disabled: true }, reply_markup: keyboard(buttons) };
    const rich = { ...base, text: toHtml(text), parse_mode: "HTML" };
    for (let attempt = 0; ; attempt++) {
        try { return await callApi(token, "sendMessage", rich, opts); }
        catch (e) {
            if (e.code === 400 && /can't parse entities/i.test(e.description || "")) {
                return callApi(token, "sendMessage", { ...base, text: plainText(text) }, opts);
            }
            if (e.code === 429 && attempt < 3) { await wait(Math.min(Number(e.retryAfter) || 5, 60) * 1000 + 500); continue; }
            if (e.network && attempt < 2) { await wait(attempt === 0 ? 1500 : 4000); continue; }
            throw e;
        }
    }
}

/**
 * Gửi một bản tin vào nhóm: dài quá thì chia nhiều tin, nút bấm gắn ở tin CUỐI. Trả số tin đã gửi.
 * Nhóm vừa được Telegram nâng thành "siêu nhóm" (mã nhóm đổi) → gọi onMigrate(mã mới) rồi gửi tiếp vào mã mới.
 */
async function sendToGroup(token, groupId, text, { maxChars, sendGapMs = 1500, buttons, onMigrate, opts, wait = sleep } = {}) {
    const parts = splitMessage(text, maxChars ? { maxChars } : undefined);
    let chatId = groupId;
    for (let i = 0; i < parts.length; i++) {
        const partOpts = { buttons: i === parts.length - 1 ? buttons : undefined, opts, wait };
        try { await sendOnePart(token, chatId, parts[i], partOpts); }
        catch (e) {
            if (!e.migrateTo) throw e;
            chatId = e.migrateTo;
            if (onMigrate) await onMigrate(chatId);
            await sendOnePart(token, chatId, parts[i], partOpts);
        }
        if (i < parts.length - 1) await wait(sendGapMs);
    }
    return parts.length;
}

// ─── Thẻ ngày: MỘT tin mỗi nhóm mỗi ngày, sửa tại chỗ (Sỹ Anh yêu cầu 30/11/2026) ───
/** Tin đã bị xoá khỏi nhóm / không còn sửa được — bên gọi gửi thẻ mới thay vì sửa. */
const isMessageGone = (e) => !!e && e.code === 400 && /message to edit not found|message can't be edited|MESSAGE_ID_INVALID|message to delete not found/i.test(e.description || "");

/**
 * Sửa tại chỗ một tin bot đã gửi (chữ + nút). Sửa tin KHÔNG làm điện thoại trong nhóm báo chuông.
 * Trả { unchanged: true } khi nội dung y như cũ (Telegram báo "message is not modified" — không phải lỗi).
 * text phải vừa MỘT tin (bên gọi tự lo) — dài quá thì cắt ở phần đầu.
 */
async function editMessage(token, chatId, messageId, text, { buttons, opts, wait = sleep } = {}) {
    const [first] = splitMessage(text);
    const base = { chat_id: chatId, message_id: Number(messageId), link_preview_options: { is_disabled: true }, reply_markup: keyboard(buttons) || { inline_keyboard: [] } };
    for (let attempt = 0; ; attempt++) {
        try { await callApi(token, "editMessageText", { ...base, text: toHtml(first), parse_mode: "HTML" }, opts); return { unchanged: false }; }
        catch (e) {
            if (e.code === 400 && /message is not modified/i.test(e.description || "")) return { unchanged: true };
            if (e.code === 400 && /can't parse entities/i.test(e.description || "")) { await callApi(token, "editMessageText", { ...base, text: plainText(first) }, opts); return { unchanged: false }; }
            if (e.code === 429 && attempt < 3) { await wait(Math.min(Number(e.retryAfter) || 5, 60) * 1000 + 500); continue; }
            if (e.network && attempt < 2) { await wait(attempt === 0 ? 1500 : 4000); continue; }
            throw e;
        }
    }
}

/** Xoá một tin của bot (Telegram chỉ cho xoá trong 48 giờ). Không xoá được thì thôi — trả false. */
const deleteMessage = (token, chatId, messageId, opts) => callApi(token, "deleteMessage", { chat_id: chatId, message_id: Number(messageId) }, opts).then(() => true, () => false);

/** Gỡ hàng nút dưới một tin cũ (thẻ của ngày đã qua) — lỗi thì thôi. */
const clearButtons = (token, chatId, messageId, opts) => callApi(token, "editMessageReplyMarkup",
    { chat_id: chatId, message_id: Number(messageId), reply_markup: { inline_keyboard: [] } }, opts).then(() => true, () => false);

/** Tắt vòng xoay trên nút vừa bấm, kèm một dòng báo nhỏ. Lỗi thì thôi (nút quá 48 giờ Telegram không nhận nữa). */
const answerCallback = (token, id, text = "") => callApi(token, "answerCallbackQuery", { callback_query_id: id, text: text.slice(0, 190) }).catch(() => {});

// Danh sách lệnh hiện ra khi gõ "/" — đặt RIÊNG cho từng nhóm (scope "chat"), không đặt chung cho cả bot: bot báo cáo dùng
// chung bot với bot báo Sale của AI Chatbot (Sỹ Anh chốt 30/11/2026), đặt chung thì nhóm Sale cũng hiện /baocao mà gõ
// không ai trả lời. Mã nhóm trong scope phải là SỐ (kho giữ dạng chuỗi).
const chatScope = (chatId) => ({ type: "chat", chat_id: /^-?\d+$/.test(String(chatId)) ? Number(chatId) : chatId });
const setCommands = (token, commands, chatId, opts) => callApi(token, "setMyCommands", {
    commands: commands.map(([command, description]) => ({ command, description })),
    ...(chatId != null ? { scope: chatScope(chatId) } : {}),
}, opts);
/** Bỏ danh sách lệnh riêng của một nhóm (nhóm vừa thôi nhận tin). */
const clearCommands = (token, chatId, opts) => callApi(token, "deleteMyCommands", { scope: chatScope(chatId) }, opts);

/**
 * Nghe việc tới bot bằng long polling (getUpdates) — không cần mở cổng / tên miền như webhook.
 * onUpdate(update) cho từng việc; hỏng một việc không dừng vòng. Token bị thu hồi → onAuthLost(e) rồi DỪNG.
 * Mỗi token chỉ MỘT nơi được nghe: nơi khác cũng đang getUpdates (hoặc token đã gắn webhook) thì Telegram trả 409
 * — ghi log, đợi rồi thử lại. Lệnh chạy tay (node bot.js --report …) chỉ gửi, không nghe, nên không giành với dịch vụ.
 */
// 30/11/2026 trên máy chủ: cứ sau mỗi lượt chờ dài (50 giây, Telegram trả rỗng) thì lượt hỏi KẾ TIẾP đứt ngay "fetch
// failed" — kết nối giữ sẵn (keep-alive) đã bị phía Telegram đóng, mà POST thì fetch không tự gửi lại. Bot nghỉ 5 giây và
// ghi một dòng log mỗi 56 giây; ai bấm nút đúng 5 giây đó thì bị trả lời chậm. Nay: lỗi mạng đứt NGAY (< 3 giây) thì hỏi
// lại liền bằng kết nối mới, không nghỉ, không ghi log — tối đa 2 lần liên tiếp; quá nữa mới coi là mất mạng thật → lùi
// dần như cũ, và lỗi lặp lại chỉ ghi log lần đầu cho tới khi nghe lại được.
function startPolling({ token, onUpdate, onAuthLost = () => {}, log = () => {}, pollSeconds = 50, idleGapMs = 1000, opts }) {
    let stopped = false, offset = 0, delay = 5000, conflictLogged = false, networkLogged = false, quickFails = 0;
    const controller = new AbortController();
    (async () => {
        while (!stopped) {
            const askedAt = Date.now();
            try {
                const updates = await callApi(token, "getUpdates",
                    { offset, timeout: pollSeconds, allowed_updates: ["message", "callback_query", "my_chat_member"] },
                    { timeoutMs: (pollSeconds + 15) * 1000, signal: controller.signal, ...opts });
                if (stopped) break;
                delay = 5000; conflictLogged = false; networkLogged = false; quickFails = 0;
                // Trả về rỗng NGAY (đáng lẽ Telegram giữ kết nối tới pollSeconds) → nghỉ một nhịp, không quay vòng không nghỉ.
                if (!(updates || []).length && Date.now() - askedAt < 500) await sleep(idleGapMs);
                for (const u of updates || []) {
                    offset = Math.max(offset, Number(u.update_id) + 1);
                    try { await onUpdate(u); } catch (e) { log("Xử lý việc Telegram lỗi:", e.message); }
                }
            } catch (e) {
                if (stopped) break;
                if (isAuthError(e)) { log("Bot Token Telegram không dùng được — ngừng nghe lệnh:", e.message); onAuthLost(e); break; }
                if (e.network && Date.now() - askedAt < 3000 && quickFails < 2) { quickFails++; continue; }
                if (e.code === 409) {
                    if (!conflictLogged) log("Nơi khác đang nghe bằng cùng Bot Token (hoặc token gắn webhook) — bot này chưa nhận được lệnh, thử lại sau:", e.message);
                    conflictLogged = true;
                } else if (!e.timeout && !networkLogged) {
                    log("Nghe lệnh Telegram lỗi — thử lại (lặp lại thì không ghi thêm cho tới khi nghe được):", e.message);
                    networkLogged = true;
                }
                await sleep(e.code === 409 ? 30_000 : delay);
                delay = Math.min(delay * 2, 60_000);
            }
        }
    })();
    return { stop() { stopped = true; controller.abort(); } };
}

module.exports = {
    TelegramError, callApi, isAuthError, isChatGone, getMe, getChat, keyboard,
    sendOnePart, sendToGroup, editMessage, deleteMessage, clearButtons, isMessageGone, answerCallback, setCommands, clearCommands, startPolling,
};
