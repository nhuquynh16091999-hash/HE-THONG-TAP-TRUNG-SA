// ═══════════════════════════════════════════════════════════════════
// Danh bạ Nhân sự nhập ở /admin → Nhân sự (23/12/2026) — phủ lên config/talpha_rules.json, SAU phần phủ thị trường.
//
// Người chạy quảng cáo / sale vào, nghỉ, đổi mã ghi trên tên camp là chuyện hằng tuần; nay khai trên trang (kho
// `staff_directory` của app_documents) thay vì sửa talpha_rules.json rồi deploy. Bot cần nó để tin báo cáo gọi đúng
// tên người mới và nhận mã người chạy trên tên camp. Bản này cho bot; bản dashboard ở
// dashboard-ui/src/lib/talpha/staff-directory.ts, bản Python ở sync/core/staff_directory.py. Ba bản phải ra CÙNG kết
// quả — bộ dữ liệu chung tests/fixtures/staff_directory.json (staff_directory.test.js). Ý nghĩa từng ô: đầu file Python.
//
// Bot không nối Postgres: danh bạ về cùng lượt hỏi phần phủ thị trường (GET /api/talpha/market-config?overrides=1 →
// `staff`), market_config.js giữ lại; dấu vân tay của route gồm cả danh bạ nên lưu trên trang là bot tự khởi động lại.
// TALPHA_STAFF_DIRECTORY_FILE (chỉ test) trỏ vào một FILE danh bạ; đang test với TALPHA_MARKET_OVERRIDES_FILE mà không
// đặt biến này = không có danh bạ.
// ═══════════════════════════════════════════════════════════════════
const fs = require("fs");

const KEY_RE = /^[A-Za-z][A-Za-z0-9]{1,23}$/;
const TOKEN_RE = /^[\p{L}\p{N}]{2,24}$/u;      // chữ / số (kể cả có dấu), không ký tự khác
const ASCII_TOKEN_RE = /^[A-Z0-9]+$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_NAME = 80;
const BLOCKS = ["marketers", "sales", "camp_marketer_tokens", "camp_scan_rules", "pos_account_names"];

const isPlainObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const own = (o, k) => (o && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
const isDate = (v) => typeof v === "string" && DATE_RE.test(v);
const isEmpty = (v) => (Array.isArray(v) ? v.length === 0 : isPlainObject(v) ? Object.keys(v).length === 0 : !v);

/** Tên người gõ / tên tài khoản POS: chuẩn Unicode NFC, gộp khoảng trắng, bỏ đầu cuối. Giữ hoa thường. */
function cleanName(s) {
    if (typeof s !== "string") return "";
    return Array.from(s.normalize("NFC").replace(/\s+/gu, " ").trim()).slice(0, MAX_NAME).join("").trim();
}
/** Tên tài khoản POS để SO KHỚP nguyên tên: cleanName rồi viết hoa. */
const normPosName = (s) => cleanName(s).toUpperCase();
/** Ô người chạy trên tên camp → mã chuẩn: NFC, viết HOA, bỏ dấu chấm và khoảng trắng (≡ normCampMarketer). */
function normCampToken(s) {
    if (typeof s !== "string") return "";
    return s.normalize("NFC").trim().toUpperCase().replace(/\./g, "").replace(/ /g, "");
}

/**
 * Phủ danh bạ nhân sự lên luật (đã phủ thị trường). Không sửa `rules` truyền vào. Người xét theo THỨ TỰ KHOÁ (jsonb
 * không giữ thứ tự nhập) — hai người cùng khai một mã / một tên tài khoản thì người đứng trước giữ.
 */
function applyStaffDirectory(rules, directory) {
    const out = JSON.parse(JSON.stringify(rules));
    const people = isPlainObject(directory) ? directory.people : null;
    if (!isPlainObject(people) || !Object.keys(people).length) return out;
    // Khối luật chưa có trong bản gốc mà phủ xong vẫn trống thì không để lại (luật không có danh bạ = luật gốc).
    const absent = BLOCKS.filter((b) => !(b in out));
    const marketers = (out.marketers = out.marketers || {});
    const sales = (out.sales = out.sales || {});
    const campTokens = (out.camp_marketer_tokens = out.camp_marketer_tokens || {});
    const scanRules = (out.camp_scan_rules = out.camp_scan_rules || []);
    const posAccounts = (out.pos_account_names = out.pos_account_names || {});
    // Mã nước (so sau khi chuẩn hoá như mã người: "JAPAN LDP" ≡ "JAPANLDP") — không ai được lấy làm mã người.
    const marketTokens = new Set([
        ...Object.keys(out.market_aliases || {}).filter((t) => !t.startsWith("_")).map(normCampToken),
        ...(Array.isArray(out.camp_market_tokens) ? out.camp_market_tokens : []).filter((t) => typeof t === "string").map(normCampToken),
    ]);

    // Thứ tự khoá theo MÃ KÝ TỰ (≡ sorted() của Python) — không dùng localeCompare.
    for (const key of Object.keys(people).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
        const entry = people[key];
        if (key.startsWith("_") || !isPlainObject(entry) || !KEY_RE.test(key)) continue;
        const baseMarketer = isPlainObject(own(marketers, key));
        const baseSale = isPlainObject(own(sales, key));
        const roles = Array.isArray(entry.roles) ? entry.roles : null;
        const isMarketer = baseMarketer || (roles !== null && roles.includes("mkt"));
        const isSale = roles !== null ? roles.includes("sale") : (baseSale || !!(baseMarketer && marketers[key].also_sale));
        const display = cleanName(entry.display);
        const full = cleanName(entry.full);
        if (!baseMarketer && !baseSale && !display) continue;            // người mới mà thiếu tên
        if (!isMarketer && !isSale && !baseSale) continue;               // người mới không có vai nào
        // Tên tài khoản POS người này GIỮ ĐƯỢC (tên đã có người khác khai trước thì không giành).
        const names = [];
        for (const raw of Array.isArray(entry.pos_names) ? entry.pos_names : []) {
            const name = cleanName(raw);
            if (!name || names.includes(name)) continue;
            const upper = name.toUpperCase();
            if (own(posAccounts, upper) === undefined) posAccounts[upper] = key;
            if (posAccounts[upper] === key) names.push(name);
        }

        if (isMarketer) {
            const m = baseMarketer ? { ...marketers[key] } : {};
            if (display) m.display = display;
            if (full) m.full = full;
            else if (!("full" in m)) m.full = m.display || "";
            for (const field of ["inactive_from", "joined"]) {
                if (!(field in entry)) continue;
                if (isDate(entry[field])) m[field] = entry[field];
                else delete m[field];
            }
            if (roles !== null) {
                if (isSale) m.also_sale = true;
                else delete m.also_sale;
            }
            marketers[key] = m;
        }

        if (isSale) {
            const s = baseSale ? { ...sales[key] } : {};
            if (display) s.display = display;
            else if (!("display" in s)) s.display = isMarketer ? marketers[key].display : key;
            if (full) s.full = full;
            else if (!("full" in s)) s.full = isMarketer ? (marketers[key].full || "") : "";
            const aliases = Array.isArray(s.aliases) ? [...s.aliases] : [];
            for (const name of names) if (!aliases.includes(name)) aliases.push(name);
            if (aliases.length) s.aliases = aliases;
            if (isMarketer) s.also_marketer = true;
            else {
                delete s.also_marketer;
                if ("joined" in entry) {
                    if (isDate(entry.joined)) s.joined = entry.joined;
                    else delete s.joined;
                }
            }
            sales[key] = s;
        } else if (roles !== null && baseSale) {
            delete sales[key];
        }

        if (isMarketer) {
            const added = [];
            for (const raw of Array.isArray(entry.camp_tokens) ? entry.camp_tokens : []) {
                const token = normCampToken(raw);
                if (!TOKEN_RE.test(token) || marketTokens.has(token) || token.startsWith("_")) continue;
                if (own(campTokens, token)) continue;    // mã đã có chủ (người khác: không giành · chính người này: không cần thêm)
                campTokens[token] = key;
                added.push(token);
            }
            if (added.length) {
                let rule = scanRules.find((r) => isPlainObject(r) && r.key === key);
                if (!rule) { rule = { key }; scanRules.push(rule); }
                for (const token of added) {
                    if (Array.from(token).length < 3) continue;   // mã 2 chữ chỉ khớp nguyên ô — quét cả tên camp dễ vơ nhầm
                    const field = ASCII_TOKEN_RE.test(token) ? "word_tokens" : "substrings";
                    if (!Array.isArray(rule[field])) rule[field] = [];
                    if (!rule[field].includes(token)) rule[field].push(token);
                }
            }
        }
    }
    for (const block of absent) if (isEmpty(out[block])) delete out[block];
    return out;
}

/** Tag người chạy trên đơn POS → khoá marketer theo `rules` (null = không ai). Tên tài khoản đã khai tra TRƯỚC luật chữ. */
function posTagMarketer(name, rules) {
    if (!name) return null;
    const account = own(rules.pos_account_names, normPosName(name));
    if (account !== undefined) return isPlainObject(own(rules.marketers, account)) ? account : null;
    const u = String(name).toUpperCase();
    for (const r of rules.pos_marketer_rules || []) if (u.includes(r.contains)) return r.key;
    return null;
}

function readFile(p) {
    if (!fs.existsSync(p)) return null;
    try {
        return JSON.parse(fs.readFileSync(p, "utf8"));
    } catch (e) {
        console.error(`staff_directory: ${p} hỏng định dạng (${e.message}) — bỏ qua danh bạ nhân sự nhập trên trang`);
        return null;
    }
}

/** Danh bạ cho bot, hoặc null nếu chưa ai nhập. `primed` = danh bạ market_config.js đã hỏi được từ dashboard. */
function loadStaffDirectory(primed) {
    if (process.env.TALPHA_STAFF_DIRECTORY_FILE) return readFile(process.env.TALPHA_STAFF_DIRECTORY_FILE);
    if (process.env.TALPHA_MARKET_OVERRIDES_FILE) return null;
    return isPlainObject(primed) && isPlainObject(primed.people) && Object.keys(primed.people).length ? primed : null;
}

module.exports = { applyStaffDirectory, posTagMarketer, loadStaffDirectory, cleanName, normPosName, normCampToken };
