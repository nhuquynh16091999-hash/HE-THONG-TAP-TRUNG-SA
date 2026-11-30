// Định dạng tin cho Telegram (30/11/2026 — thay zalo_text.js khi bot chuyển từ Zalo sang Telegram).
//
// Bản tin vẫn dựng bằng chữ trơn + CỜ: mỗi hàm dưới đây bọc chữ bằng ký tự vùng Unicode dùng riêng (không bàn
// phím nào gõ ra), tới lúc gửi toHtml() mới đổi thành thẻ HTML của Telegram. KHÔNG dùng * và _ làm cờ: tên
// campaign, tên trang có dấu gạch dưới là cả đoạn phía sau nghiêng loạn; cũng không viết thẳng <b>…</b> trong
// bản tin: tên khách / tên camp có dấu < hay & là Telegram từ chối cả tin.
//
//   B("…")  chữ đậm                    I("…")  chữ nghiêng
//   C("…")  chữ đơn cách — trên Telegram CHẠM LÀ CHÉP: SĐT, mã vận đơn, tên camp, câu nhắn khách soạn sẵn
//   Q("…")  khối trích dẫn             X("…")  khối trích dẫn THU GỌN (chạm để mở) — chi tiết camp, bản dịch
//   M(tên, id)  nhắc tên thật: điện thoại người đó báo (id = mã người dùng Telegram; thiếu id thì chỉ là chữ)
//
// Telegram giới hạn 4096 ký tự và 100 thẻ định dạng mỗi tin (thẻ thứ 101 trở đi mất định dạng, không báo lỗi) —
// splitMessage() chia theo cả hai, ưu tiên cắt ở dòng trống, khối đang mở thì đóng lại rồi mở tiếp ở tin sau.
// Giữ luôn cả chuỗi HTML gửi đi (chữ + thẻ) dưới 4096: tài liệu Telegram tính 4096 SAU khi đọc thẻ, nhưng giữ cả
// hai thì cách tính nào cũng lọt.

const BO = "\uE000", BC = "\uE001", IO = "\uE002", IC = "\uE003";
const MO = "\uE004", MS = "\uE005", MC = "\uE006";
const CO = "\uE007", CC = "\uE008", QO = "\uE009", QC = "\uE00A", XO = "\uE00B", XC = "\uE00C";
const MARKER_RE = /[\uE000-\uE00C]/g;

const TAGS = {
    [BO]: { close: BC, open: "<b>", end: "</b>" },
    [IO]: { close: IC, open: "<i>", end: "</i>" },
    [CO]: { close: CC, open: "<code>", end: "</code>" },
    [QO]: { close: QC, open: "<blockquote>", end: "</blockquote>", quote: true },
    [XO]: { close: XC, open: "<blockquote expandable>", end: "</blockquote>", quote: true },
};
const OPENER_OF = Object.fromEntries(Object.entries(TAGS).map(([open, t]) => [t.close, open]));

const clean = (s) => String(s ?? "").replace(MARKER_RE, "");
const B = (s) => BO + clean(s) + BC;
const I = (s) => IO + clean(s) + IC;
/** Chạm là chép. Trong khối này không lồng được định dạng khác (luật của Telegram) nên cờ bên trong bị bỏ. */
const C = (s) => { const x = clean(s); return x ? CO + x + CC : ""; };
// Khối trích dẫn giữ được chữ đậm / nghiêng / chạm-là-chép bên trong; khối lồng khối thì không (bỏ cờ khối trong).
const stripQuotes = (s) => String(s ?? "").replace(/[\uE009-\uE00C]/g, "");
const Q = (s) => { const x = stripQuotes(s); return x ? QO + x + QC : ""; };
const X = (s) => { const x = stripQuotes(s); return x ? XO + x + XC : ""; };
/** Nhắc tên người trong nhóm. id phải là mã người dùng Telegram (toàn số) — không có thì chỉ là chữ "@tên". */
const M = (name, uid) => {
    const label = "@" + clean(name).replace(/^@/, "");
    const id = String(uid ?? "").replace(/\D/g, "");
    return id ? MO + id + MS + label + MC : label;
};

/** Một trường của tin — khuôn "một dòng một ý": biểu tượng · NHÃN đậm · giá trị (F("💰", "Tiền ads", "2.400.000đ")). */
const F = (icon, label, value) => `${icon} ${B(`${label}:`)} ${value}`;
/** Hạng trong bảng xếp hạng: 🥇 🥈 🥉 rồi "4." "5."… */
const medal = (i) => ["🥇", "🥈", "🥉"][i] || `${i + 1}.`;

/** Mở sẵn mọi khối thu gọn của một bản tin (bỏ cờ X + câu "chạm khối dưới để mở") — người ta đã bấm vào mục đó để đọc. */
const unfold = (s) => String(s ?? "").replace(/ ?\uE002— chạm khối dưới để mở\uE003/g, "").replace(/[\uE00B\uE00C]/g, "");

/** Chữ trơn, bỏ hết cờ (nhắc tên còn lại "@tên") — để đếm độ dài, in thử, và cho test. */
function plainText(text) {
    return String(text ?? "").replace(/\uE004[^\uE005]*\uE005/g, "").replace(MARKER_RE, "");
}

const escapeHtml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Chuỗi có cờ → HTML của Telegram (parse_mode HTML). Luôn ra HTML hợp lệ: thẻ mở thiếu đóng thì tự đóng, cờ đóng
 * lạc thì bỏ, thẻ đan chéo thì đóng / mở lại cho lồng đúng — Telegram từ chối cả tin nếu HTML hỏng.
 */
function toHtml(text) {
    let out = "";
    const stack = [];                                   // cờ mở đang hiệu lực
    const src = String(text ?? "");
    for (let i = 0; i < src.length; i++) {
        const ch = src[i];
        if (ch === MO) {                                // nhắc tên: MO id MS chữ MC
            const sep = src.indexOf(MS, i), end = src.indexOf(MC, i);
            if (sep > i && end > sep) {
                const label = escapeHtml(clean(src.slice(sep + 1, end)));
                const id = src.slice(i + 1, sep).replace(/\D/g, "");
                out += id && !stack.includes(CO) ? `<a href="tg://user?id=${id}">${label}</a>` : label;
                i = end;
            }
            continue;
        }
        if (ch === MS || ch === MC) continue;
        if (TAGS[ch]) {
            const inCode = stack.includes(CO);
            const inQuote = stack.some((o) => TAGS[o].quote);
            if (inCode || (TAGS[ch].quote && inQuote) || stack.includes(ch)) continue;   // không lồng được → bỏ cờ
            stack.push(ch);
            out += TAGS[ch].open;
            continue;
        }
        if (OPENER_OF[ch]) {
            const at = stack.lastIndexOf(OPENER_OF[ch]);
            if (at < 0) continue;                       // cờ đóng lạc
            const reopen = stack.splice(at + 1);
            for (const o of [...reopen].reverse()) out += TAGS[o].end;
            out += TAGS[stack.pop()].end;
            for (const o of reopen) { stack.push(o); out += TAGS[o].open; }
            continue;
        }
        out += ch === "&" ? "&amp;" : ch === "<" ? "&lt;" : ch === ">" ? "&gt;" : ch;
    }
    while (stack.length) out += TAGS[stack.pop()].end;
    return out;
}

// ─── Chia tin dài ───
const MAX_CHARS = 3900, MAX_ENTITIES = 90, MAX_HTML = 4000;
const BLOCK_MARGIN = 60;           // thẻ của khối đang mở ở chỗ cắt (đóng ở tin trước + mở lại ở tin sau)

/** Một dòng: độ dài chữ trơn, số thẻ định dạng, chồng cờ còn mở sau dòng. */
function scanLine(line, stackBefore) {
    const stack = [...stackBefore];
    let entities = 0, inMention = false;
    for (const ch of line) {
        if (ch === MO) { inMention = true; entities++; continue; }
        if (ch === MC) { inMention = false; continue; }
        if (inMention) continue;
        if (TAGS[ch]) { stack.push(ch); entities++; }
        else if (OPENER_OF[ch]) { const at = stack.lastIndexOf(OPENER_OF[ch]); if (at >= 0) stack.splice(at, 1); }
    }
    return { len: plainText(line).length, html: toHtml(line).length, entities, stackAfter: stack };
}

/** Dòng dài hơn cả một tin (hiếm): bẻ ở khoảng trắng, không bẻ giữa một lần nhắc tên / một cặp emoji. */
function breakLongLine(line, max) {
    const parts = [];
    let cur = "", len = 0, lastSpace = -1, inMention = false;
    for (const ch of line) {
        cur += ch;
        if (ch === MO) inMention = true;
        else if (ch === MC) inMention = false;
        if (MARKER_RE.test(ch)) { MARKER_RE.lastIndex = 0; continue; }
        MARKER_RE.lastIndex = 0;
        if (inMention && ch !== MC) { if (cur.lastIndexOf(MS) > cur.lastIndexOf(MO)) len += ch.length; continue; }
        len += ch.length;
        if (ch === " " && !inMention) lastSpace = cur.length;
        if (len >= max && !inMention) {
            const cut = lastSpace > cur.length / 2 ? lastSpace : cur.length;
            parts.push(cur.slice(0, cut).replace(/\s+$/, ""));
            cur = cur.slice(cut);
            len = plainText(cur).length;
            lastSpace = -1;
        }
    }
    if (cur) parts.push(cur);
    return parts;
}

const isBlank = (line) => line.replace(MARKER_RE, "").trim() === "" && !MARKER_RE.test(line) && ((MARKER_RE.lastIndex = 0), true);

/**
 * Chuỗi có cờ → nhiều chuỗi có cờ, mỗi chuỗi vừa một tin Telegram (cờ luôn cân: khối đang mở ở chỗ cắt được
 * đóng lại và mở tiếp ở tin sau). Ngắn thì trả đúng một phần tử.
 */
function splitMessage(text, { maxChars = MAX_CHARS, maxEntities = MAX_ENTITIES, maxHtml = MAX_HTML } = {}) {
    const lines = [];
    for (const raw of String(text ?? "").split("\n")) {
        if (plainText(raw).length > maxChars || toHtml(raw).length > maxHtml - BLOCK_MARGIN) lines.push(...breakLongLine(raw, Math.min(maxChars, Math.floor((maxHtml - BLOCK_MARGIN) / 5))));
        else lines.push(raw);
    }
    const info = [];
    let stack = [];
    for (const line of lines) {
        const before = stack;
        const s = scanLine(line, before);
        info.push({ ...s, stackBefore: before, blank: isBlank(line) });
        stack = s.stackAfter;
    }

    const parts = [];
    const emit = (from, to) => {                         // dòng [from, to)
        while (to > from && info[to - 1].blank) to--;
        while (from < to && info[from].blank) from++;
        if (to <= from) return;
        const open = info[from].stackBefore.join("");
        const close = [...info[to - 1].stackAfter].reverse().map((o) => TAGS[o].close).join("");
        parts.push(open + lines.slice(from, to).join("\n") + close);
    };

    let start = 0, len = 0, entities = 0, html = BLOCK_MARGIN;
    for (let i = 0; i < lines.length; i++) {
        const cost = info[i].len + 1;
        const base = i === start ? info[i].stackBefore.length : 0;      // khối mở lại ở đầu tin cũng tính là thẻ
        if (i > start && (len + cost > maxChars || entities + info[i].entities > maxEntities || html + info[i].html + 1 > maxHtml)) {
            // Chọn chỗ cắt: dòng trống ngoài mọi khối > dòng trống trong khối > ranh giới ngoài khối > ngay đây.
            // Chỗ cắt phải để lại ít nhất ~1/3 tin, không thì tin đầu cụt lủn.
            let lenUpTo = 0;
            const sizeAt = [];
            for (let j = start; j <= i; j++) { sizeAt[j] = lenUpTo; lenUpTo += info[j] ? info[j].len + 1 : 0; }
            const enough = (j) => sizeAt[j] >= Math.min(len, maxChars) / 3;
            const pick = (ok) => { for (let j = i; j > start; j--) if (enough(j) && ok(j)) return j; return -1; };
            let cut = pick((j) => info[j].blank && info[j].stackBefore.length === 0);
            if (cut < 0) cut = pick((j) => info[j].blank);
            if (cut < 0) cut = pick((j) => info[j].stackBefore.length === 0);
            if (cut < 0) cut = i;
            emit(start, cut);
            start = cut;
            while (start < lines.length && info[start].blank) start++;
            len = 0; html = BLOCK_MARGIN; entities = start < lines.length ? info[start].stackBefore.length : 0;
            for (let j = start; j < i; j++) { len += info[j].len + 1; html += info[j].html + 1; entities += info[j].entities; }
            if (i < start) continue;
        } else if (base) entities += base;
        len += cost;
        html += info[i].html + 1;
        entities += info[i].entities;
    }
    emit(start, lines.length);
    return parts.length ? parts : [""];
}

module.exports = { B, I, C, Q, X, M, F, medal, unfold, clean, plainText, escapeHtml, toHtml, splitMessage, MAX_CHARS, MAX_ENTITIES, MAX_HTML };
