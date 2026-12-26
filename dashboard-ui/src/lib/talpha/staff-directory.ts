// ═══════════════════════════════════════════════════════════════════
// Danh bạ Nhân sự nhập ở /admin → Nhân sự (23/12/2026) — phần THUẦN: phủ lên talpha_rules.json, soát khối
// nhập vào, dựng bảng cho trang. Phần đụng kho ở lib/talpha/staff-store.ts. Có test: tests/staff-directory.test.cjs.
//
// Người chạy quảng cáo / sale vào, nghỉ, đổi tên tài khoản POS, đổi mã ghi trên tên camp là chuyện hằng tuần;
// trước đây mỗi lần như vậy phải sửa talpha_rules.json rồi deploy, quên là camp của người mới rơi khỏi báo cáo
// (13/12/2026: 4,27 triệu tiền ads của ba người mới không vào TỔNG TEAM). Nay khai trên trang, lưu ở kho
// `staff_directory` của bảng app_documents (deploy không đè), và mọi nơi đọc luật phủ nó lên bản gốc, SAU phần
// phủ thị trường:
//   • dashboard: lib/talpha/rules.ts (bản này)
//   • sync, view Postgres, vòng ghi báo cáo: sync/core/staff_directory.py
//   • bot: ops/zalo-alerts/staff_directory.js
// Ba bản phải ra CÙNG kết quả — bộ dữ liệu chung tests/fixtures/staff_directory.json. Ý nghĩa từng ô của một
// người: xem đầu file sync/core/staff_directory.py.
// ═══════════════════════════════════════════════════════════════════

export type StaffRole = "mkt" | "sale";
/** Một người trong danh bạ: chỉ những ô KHÁC bản gốc (người có sẵn) hoặc đủ ô (người thêm trên trang). */
export type StaffEntry = {
    display?: string;
    full?: string;
    roles?: StaffRole[];
    /** Mã ghi ở ô người chạy trên tên camp — THÊM vào camp_marketer_tokens. */
    camp_tokens?: string[];
    /** Tên tài khoản POS — khớp NGUYÊN tên (pos_account_names), tra trước luật chữ. */
    pos_names?: string[];
    /** Ngày vào ("YYYY-MM-DD") — chỉ để ghi nhớ. */
    joined?: string | null;
    /** Ngày ngừng chạy: từ ngày đó số mang tên người này về người cầm nước. null = xoá ngày ngừng của config. */
    inactive_from?: string | null;
};
export type StaffDoc = { people?: Record<string, StaffEntry | unknown>; updated_at?: string | null; updated_by?: string | null };

export const STAFF_STORE = "staff_directory";
const KEY_RE = /^[A-Za-z][A-Za-z0-9]{1,23}$/;
const TOKEN_RE = /^[\p{L}\p{N}]{2,24}$/u;          // chữ / số (kể cả có dấu), không ký tự khác
const ASCII_TOKEN_RE = /^[A-Z0-9]+$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_NAME = 80;
const PEOPLE_BLOCKS = ["marketers", "sales", "camp_marketer_tokens", "camp_scan_rules", "pos_account_names"] as const;

const isPlainObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
/** Ô của chính đối tượng (không lấy nhầm toString / constructor của Object khi khoá do người dùng gõ). */
const own = <T>(o: Record<string, T> | undefined | null, k: string): T | undefined =>
    o && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined;
const isDate = (v: unknown): v is string => typeof v === "string" && DATE_RE.test(v);

/** Tên người gõ / tên tài khoản POS: chuẩn Unicode NFC, gộp khoảng trắng, bỏ đầu cuối. Giữ hoa thường. */
export function cleanName(s: unknown): string {
    if (typeof s !== "string") return "";
    return Array.from(s.normalize("NFC").replace(/\s+/g, " ").trim()).slice(0, MAX_NAME).join("").trim();
}

/** Tên tài khoản POS để SO KHỚP nguyên tên: cleanName rồi viết hoa. ≡ norm_pos_name (Python). */
export function normPosName(s: unknown): string {
    return cleanName(s).toUpperCase();
}

/** Ô người chạy trên tên camp → mã chuẩn: NFC, viết HOA, bỏ dấu chấm và khoảng trắng (≡ normCampMarketer). */
export function normCampToken(s: unknown): string {
    if (typeof s !== "string") return "";
    return s.normalize("NFC").trim().toUpperCase().replace(/\./g, "").replace(/ /g, "");
}

export type RulesWithPeople = {
    marketers?: Record<string, unknown>;
    sales?: Record<string, unknown>;
    camp_marketer_tokens?: Record<string, string>;
    camp_scan_rules?: unknown[];
    pos_account_names?: Record<string, string>;
    pos_marketer_rules?: { contains: string; key: string }[];
    market_aliases?: Record<string, string>;
    camp_market_tokens?: string[];
    markets?: Record<string, unknown>;
    audiences?: Record<string, unknown>;
    unassigned_label?: string;
};

/** Mã nước sau khi chuẩn hoá như mã người ("JAPAN LDP" ≡ "JAPANLDP") — không ai được lấy làm mã người. */
function marketTokenSet(rules: RulesWithPeople): Set<string> {
    const out = new Set<string>();
    for (const t of Object.keys(rules.market_aliases || {})) if (!t.startsWith("_")) out.add(normCampToken(t));
    for (const t of rules.camp_market_tokens || []) if (typeof t === "string") out.add(normCampToken(t));
    return out;
}

/**
 * Phủ danh bạ nhân sự lên luật (đã phủ thị trường). Không sửa `rules` truyền vào.
 * Người xét theo THỨ TỰ KHOÁ (jsonb không giữ thứ tự nhập) — hai người cùng khai một mã / một tên tài khoản
 * thì người đứng trước giữ. ≡ apply_staff_directory (sync/core/staff_directory.py).
 */
export function applyStaffDirectory<T extends RulesWithPeople>(rules: T, directory: StaffDoc | null | undefined): T {
    const out = JSON.parse(JSON.stringify(rules)) as T & RulesWithPeople;
    const people = isPlainObject(directory) ? directory.people : null;
    if (!isPlainObject(people) || !Object.keys(people).length) return out;
    // Khối luật chưa có trong bản gốc mà phủ xong vẫn trống thì không để lại (luật không có danh bạ = luật gốc).
    const absent = PEOPLE_BLOCKS.filter((b) => !(b in out));
    const marketers = (out.marketers ??= {}) as Record<string, Record<string, unknown>>;
    const sales = (out.sales ??= {}) as Record<string, Record<string, unknown>>;
    const campTokens = (out.camp_marketer_tokens ??= {});
    const scanRules = (out.camp_scan_rules ??= []) as unknown[];
    const posAccounts = (out.pos_account_names ??= {});
    const marketTokens = marketTokenSet(out);

    for (const key of Object.keys(people).sort()) {
        const entry = people[key];
        if (key.startsWith("_") || !isPlainObject(entry) || !KEY_RE.test(key)) continue;
        const baseMarketer = isPlainObject(own(marketers, key));
        const baseSale = isPlainObject(own(sales, key));
        const roles = Array.isArray(entry.roles) ? (entry.roles as unknown[]) : null;
        const isMarketer = baseMarketer || (roles !== null && roles.includes("mkt"));
        const isSale = roles !== null ? roles.includes("sale") : baseSale || (baseMarketer && !!marketers[key].also_sale);
        const display = cleanName(entry.display);
        const full = cleanName(entry.full);
        if (!baseMarketer && !baseSale && !display) continue;            // người mới mà thiếu tên
        if (!isMarketer && !isSale && !baseSale) continue;               // người mới không có vai nào
        // Tên tài khoản POS người này GIỮ ĐƯỢC (tên đã có người khác khai trước thì không giành).
        const names: string[] = [];
        for (const raw of Array.isArray(entry.pos_names) ? entry.pos_names : []) {
            const name = cleanName(raw);
            if (!name || names.includes(name)) continue;
            const account = name.toUpperCase();
            if (own(posAccounts, account) === undefined) posAccounts[account] = key;
            if (posAccounts[account] === key) names.push(name);
        }

        if (isMarketer) {
            const m: Record<string, unknown> = baseMarketer ? { ...marketers[key] } : {};
            if (display) m.display = display;
            if (full) m.full = full;
            else if (!("full" in m)) m.full = m.display ?? "";
            for (const field of ["inactive_from", "joined"] as const) {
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
            const s: Record<string, unknown> = baseSale ? { ...sales[key] } : {};
            if (display) s.display = display;
            else if (!("display" in s)) s.display = isMarketer ? marketers[key].display : key;
            if (full) s.full = full;
            else if (!("full" in s)) s.full = isMarketer ? (marketers[key].full ?? "") : "";
            const aliases: unknown[] = Array.isArray(s.aliases) ? [...s.aliases] : [];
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
            const added: string[] = [];
            for (const raw of Array.isArray(entry.camp_tokens) ? entry.camp_tokens : []) {
                const token = normCampToken(raw);
                if (!TOKEN_RE.test(token) || marketTokens.has(token) || token.startsWith("_")) continue;
                if (own(campTokens, token)) continue;   // mã đã có chủ (người khác: không giành · chính người này: không cần thêm)
                campTokens[token] = key;
                added.push(token);
            }
            if (added.length) {
                let rule = scanRules.find((r) => isPlainObject(r) && r.key === key) as Record<string, unknown> | undefined;
                if (!rule) {
                    rule = { key };
                    scanRules.push(rule);
                }
                for (const token of added) {
                    if (Array.from(token).length < 3) continue;   // mã 2 chữ chỉ khớp nguyên ô — quét cả tên camp dễ vơ nhầm
                    const field = ASCII_TOKEN_RE.test(token) ? "word_tokens" : "substrings";
                    const values = (rule[field] ??= []) as string[];
                    if (!values.includes(token)) values.push(token);
                }
            }
        }
    }
    for (const block of absent) {
        const v = out[block];
        if (v && !Object.keys(v).length) delete out[block];
    }
    return out;
}

/**
 * Tag người chạy trên đơn POS → khoá marketer theo `rules` truyền vào (null = không tính cho ai ở bậc tag). Tên
 * tài khoản đã khai (pos_account_names) tra TRƯỚC: của marketer → người đó, của người chỉ làm sale → null; trượt
 * mới tới luật chữ pos_marketer_rules. ≡ pos_tag_marketer (Python) · normPosMarketer (rules.ts, luật đang chạy).
 */
export function posTagMarketer(name: unknown, rules: RulesWithPeople): string | null {
    if (!name) return null;
    const account = own(rules.pos_account_names, normPosName(String(name)));
    if (account !== undefined) return isPlainObject(own(rules.marketers, account)) ? account : null;
    const u = String(name).toUpperCase();
    for (const r of rules.pos_marketer_rules || []) if (u.includes(r.contains)) return r.key;
    return null;
}

/** Tên tài khoản POS → khoá người trong danh bạ (marketer HOẶC sale), null = chưa ai khai tên này. */
export function posAccountOwner(name: unknown, rules: RulesWithPeople): string | null {
    return own(rules.pos_account_names, normPosName(typeof name === "string" ? name : String(name ?? ""))) ?? null;
}

/** JSON với khoá xếp theo thứ tự — so hai bản danh bạ không phụ thuộc thứ tự khoá. */
function stableStringify(v: unknown): string {
    if (Array.isArray(v)) return `[${v.map(stableStringify).join(",")}]`;
    if (v && typeof v === "object") {
        return `{${Object.keys(v as object).sort()
            .map((k) => `${JSON.stringify(k)}:${stableStringify((v as Record<string, unknown>)[k])}`).join(",")}}`;
    }
    return JSON.stringify(v ?? null);
}

/** Dấu vân tay của danh bạ — "" khi chưa ai nhập (để vân tay chung của luật phủ không đổi so với trước khi có danh bạ). */
export function staffFingerprint(doc: StaffDoc | null | undefined): string {
    const people = isPlainObject(doc) && isPlainObject(doc.people) ? doc.people : {};
    return Object.keys(people).length ? stableStringify(people) : "";
}

// ─── Bảng cho trang /admin → Nhân sự ────────────────────────────────

/** Một người trên trang: số ĐÃ phủ, kèm phần nào là của config (không gỡ được trên trang). */
export type StaffRow = {
    key: string;
    display: string;
    full: string;
    roles: StaffRole[];
    /** Mã trên tên camp khai trong config — chỉ xem. */
    base_tokens: string[];
    /** Mã thêm trên trang. */
    tokens: string[];
    /** Luật nhận tên POS của config ("LÂM", "CHUN HO" — khớp theo mẩu chữ) — chỉ xem. */
    base_pos_rules: string[];
    /** Tên tài khoản POS khai trên trang (khớp nguyên tên). */
    pos_names: string[];
    joined: string | null;
    inactive_from: string | null;
    source: "config" | "sua_tren_trang" | "them_tren_trang";
    /** Marketer có trong config: không bỏ vai MKT được (dừng tính số = nhập ngày ngừng chạy). */
    locked_marketer: boolean;
};

const text = (v: unknown): string => (typeof v === "string" ? v : "");

/** Danh sách người (config + danh bạ) cho trang. `baseRules` = luật CHƯA phủ danh bạ. */
export function staffRows(baseRules: RulesWithPeople, doc: StaffDoc | null | undefined): StaffRow[] {
    const merged = applyStaffDirectory(baseRules, doc);
    const people = isPlainObject(doc) && isPlainObject(doc.people) ? doc.people : {};
    const baseMarketers = baseRules.marketers || {};
    const baseSales = baseRules.sales || {};
    const marketers = (merged.marketers || {}) as Record<string, Record<string, unknown>>;
    const sales = (merged.sales || {}) as Record<string, Record<string, unknown>>;
    const baseTokens = baseRules.camp_marketer_tokens || {};
    const keys: string[] = [];
    for (const k of [...Object.keys(marketers), ...Object.keys(sales)]) {
        if (k.startsWith("_") || keys.includes(k)) continue;
        if (!isPlainObject(marketers[k]) && !isPlainObject(sales[k])) continue;
        // Ghế trống khai sẵn trong config ("Sale 2" — chưa có người): không phải nhân sự.
        if (!isPlainObject(marketers[k]) && isPlainObject(sales[k]) && "_todo" in sales[k] && !isPlainObject(own(people, k))) continue;
        keys.push(k);
    }
    return keys.map((key) => {
        const m = isPlainObject(marketers[key]) ? marketers[key] : null;
        const s = isPlainObject(sales[key]) ? sales[key] : null;
        const entry = own(people, key);
        const inBase = isPlainObject(own(baseMarketers, key)) || isPlainObject(own(baseSales, key));
        const declared = isPlainObject(entry) && Array.isArray(entry.pos_names) ? entry.pos_names.map(cleanName) : [];
        return {
            key,
            display: text(m?.display) || text(s?.display) || key,
            full: text(m?.full) || text(s?.full),
            roles: [...(m ? ["mkt" as const] : []), ...(s ? ["sale" as const] : [])],
            base_tokens: Object.entries(baseTokens).filter(([t, k]) => !t.startsWith("_") && k === key).map(([t]) => t),
            tokens: Object.entries(merged.camp_marketer_tokens || {})
                .filter(([t, k]) => !t.startsWith("_") && k === key && own(baseTokens, t) !== key).map(([t]) => t),
            base_pos_rules: [
                ...Object.entries(baseRules.pos_account_names || {}).filter(([t, k]) => !t.startsWith("_") && k === key).map(([t]) => `= ${t}`),
                ...(baseRules.pos_marketer_rules || []).filter((r) => r.key === key).map((r) => r.contains),
            ],
            pos_names: declared.filter((name, i) => name && declared.indexOf(name) === i
                && own(merged.pos_account_names, name.toUpperCase()) === key),
            joined: isDate(m?.joined) ? m.joined : isDate(s?.joined) ? s.joined : null,
            inactive_from: isDate(m?.inactive_from) ? m.inactive_from : null,
            source: inBase ? (isPlainObject(entry) ? "sua_tren_trang" : "config") : "them_tren_trang",
            locked_marketer: isPlainObject(own(baseMarketers, key)),
        };
    });
}

// ─── Soát khối nhập từ form ─────────────────────────────────────────

/** Một người như form gửi lên. `camp_tokens`, `pos_names` = CHỈ phần thêm trên trang (phần của config không gửi). */
export type StaffInput = {
    key: string;
    display: string;
    full: string;
    roles: StaffRole[];
    camp_tokens: string[];
    pos_names: string[];
    joined: string | null;
    inactive_from: string | null;
};

/** Ô nhiều giá trị của form ("HƯỜNG, HUONG" hoặc mỗi dòng một tên) → danh sách. Tên tài khoản POS có thể chứa
 *  dấu phẩy nên ô đó tách theo DÒNG (`byLine`). */
export function parseListInput(v: unknown, byLine = false): string[] {
    const parts = Array.isArray(v) ? v.map((x) => String(x ?? "")) : String(v ?? "").split(byLine ? /[\r\n]+/ : /[,;\r\n]+/);
    return parts.map((x) => x.trim()).filter(Boolean);
}

const stripAccents = (s: string) => s.normalize("NFD").replace(/\p{M}+/gu, "").replace(/đ/g, "d").replace(/Đ/g, "D");

/** Tên hiển thị → khoá người không dấu ("Xuyến" → "Xuyen", "Minh B" → "MinhB"); trùng khoá đang có thì thêm số. */
export function keyFromDisplay(display: string, taken: Iterable<string>): string {
    const words = stripAccents(cleanName(display)).split(/[^A-Za-z0-9]+/).filter(Boolean);
    let key = words.map((w) => w[0].toUpperCase() + w.slice(1)).join("");
    if (!/^[A-Za-z]/.test(key)) key = `N${key}`;
    key = key.slice(0, 22);
    if (key.length < 2) key = `${key}Nv`.slice(0, 22);
    const used = new Set([...taken].map((k) => k.toLowerCase()));
    if (!used.has(key.toLowerCase())) return key;
    for (let i = 2; ; i++) if (!used.has(`${key}${i}`.toLowerCase())) return `${key}${i}`;
}

function isRealDate(v: unknown): v is string {
    if (!isDate(v)) return false;
    const t = Date.parse(`${v}T00:00:00Z`);
    return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === v;
}

/** Mã đã có nghĩa khác trên tên camp: mã tệp khách (PHI, VN, INDO…). */
function audienceTokenSet(rules: RulesWithPeople): Set<string> {
    const out = new Set<string>();
    for (const [k, a] of Object.entries(rules.audiences || {})) {
        if (k.startsWith("_") || !isPlainObject(a)) continue;
        out.add(normCampToken(k));
        for (const t of Array.isArray(a.tokens) ? a.tokens : []) if (typeof t === "string") out.add(normCampToken(t));
    }
    return out;
}

/**
 * Lỗi của khối nhập (tiếng Việt, mỗi lỗi một dòng); [] = lưu được. `baseRules` = luật CHƯA phủ danh bạ,
 * `doc` = danh bạ đang lưu. Soát trên luật ĐANG CÓ HIỆU LỰC (gốc + cả danh bạ): mã / tên mà máy đang hiểu là
 * của người KHÁC thì báo rõ của ai, không lặng lẽ bỏ qua như bước phủ. (Không soát trên "danh bạ bỏ người này
 * đi": hai người cùng ghi một tên thì bước phủ đã chọn một chủ — bỏ chủ đi là tên nhảy sang người kia, sửa
 * chính chủ lại bị báo trùng.)
 */
export function staffInputErrors(n: StaffInput, baseRules: RulesWithPeople, doc: StaffDoc | null | undefined, isNew: boolean): string[] {
    const errors: string[] = [];
    const others = applyStaffDirectory(baseRules, doc);
    const marketers = (others.marketers || {}) as Record<string, Record<string, unknown>>;
    const sales = (others.sales || {}) as Record<string, Record<string, unknown>>;
    const nameOf = (k: string) => text(own(marketers, k)?.display) || text(own(sales, k)?.display) || k;
    const baseMarketer = isPlainObject(own(baseRules.marketers, n.key));
    const baseSale = isPlainObject(own(baseRules.sales, n.key));
    const inDirectory = isPlainObject(doc) && isPlainObject(doc.people) && isPlainObject(own(doc.people, n.key));

    if (!KEY_RE.test(n.key)) {
        // Mã do máy tự đặt từ tên hiển thị: form còn trống tên thì chỉ báo "Thiếu tên hiển thị", đừng báo thêm lỗi mã người chưa hề gõ.
        if (n.key || n.display) errors.push("Mã người chỉ gồm chữ không dấu và số, bắt đầu bằng chữ, 2–24 ký tự");
    } else if (isNew) {
        const lower = n.key.toLowerCase();
        const taken = [...Object.keys(marketers), ...Object.keys(sales), ...Object.keys(baseRules.markets || {})];
        if (taken.some((k) => k.toLowerCase() === lower)) errors.push(`Mã người "${n.key}" đã có — đổi tên hiển thị hoặc mã khác`);
    } else if (!baseMarketer && !baseSale && !inDirectory) {
        errors.push(`Không có người mang mã "${n.key}"`);
    }

    const display = cleanName(n.display);
    if (!display) errors.push("Thiếu tên hiển thị");
    else {
        if (Array.from(display).length > 40) errors.push("Tên hiển thị dài quá 40 ký tự");
        if (/[\/\\\[\]:*?]/.test(display) || display.startsWith("(")) errors.push("Tên hiển thị không chứa / \\ [ ] : * ? và không mở đầu bằng dấu ngoặc (tên này thành tên tab báo cáo)");
        const lower = display.toLowerCase();
        const reserved = ["tổng", "tong", String(baseRules.unassigned_label || "(không gán)").toLowerCase()];
        for (const [k, m] of Object.entries(baseRules.markets || {})) {
            if (k.startsWith("_")) continue;
            reserved.push(k.toLowerCase());
            if (isPlainObject(m) && typeof m.display === "string") reserved.push(m.display.toLowerCase());
        }
        if (reserved.includes(lower)) errors.push(`Tên hiển thị "${display}" trùng tên một thị trường / dòng tổng của báo cáo`);
        const clash = [...Object.keys(marketers), ...Object.keys(sales)]
            .find((k) => !k.startsWith("_") && k !== n.key && nameOf(k).toLowerCase() === lower);
        if (clash) errors.push(`Tên hiển thị "${display}" đang là của người khác (mã ${clash}) — thêm họ hoặc ký hiệu để phân biệt`);
    }

    const roles = Array.isArray(n.roles) ? n.roles : [];
    if (roles.some((r) => r !== "mkt" && r !== "sale")) errors.push("Vai chỉ nhận MKT hoặc Sale");
    if (!roles.includes("mkt") && !roles.includes("sale")) errors.push("Chọn ít nhất một vai: MKT hoặc Sale");
    if (baseMarketer && !roles.includes("mkt")) {
        errors.push(`${nameOf(n.key)} là người chạy quảng cáo có sẵn trong cấu hình — không bỏ vai MKT được (camp cũ của họ sẽ mất chủ). Muốn dừng tính số cho người này thì nhập "Ngừng chạy từ".`);
    }
    const isMarketer = baseMarketer || roles.includes("mkt");

    const marketTokens = marketTokenSet(others);
    const audienceTokens = audienceTokenSet(others);
    const tokens = Array.isArray(n.camp_tokens) ? n.camp_tokens : [];
    if (tokens.length && !isMarketer) errors.push("Người chỉ làm Sale không có mã trên tên camp — bỏ trống ô mã camp hoặc tích thêm vai MKT");
    for (const raw of isMarketer ? tokens : []) {
        const token = normCampToken(raw);
        if (!TOKEN_RE.test(token)) errors.push(`Mã camp "${raw}": chỉ gồm chữ và số, 2–24 ký tự (dấu chấm và khoảng trắng được bỏ đi)`);
        else if (marketTokens.has(token)) errors.push(`Mã camp "${token}" là mã thị trường — không dùng làm mã người`);
        else if (audienceTokens.has(token)) errors.push(`Mã camp "${token}" là mã tệp khách — không dùng làm mã người`);
        else {
            const owner = own(others.camp_marketer_tokens, token);
            if (owner && owner !== n.key) errors.push(`Mã camp "${token}" đang là của ${nameOf(owner)}`);
        }
    }

    for (const raw of Array.isArray(n.pos_names) ? n.pos_names : []) {
        if (typeof raw === "string" && Array.from(raw.trim()).length > MAX_NAME) {
            errors.push(`Tên tài khoản POS "${raw.trim().slice(0, 30)}…" dài quá ${MAX_NAME} ký tự`);
            continue;
        }
        const name = cleanName(raw);
        if (!name) continue;
        const owner = own(others.pos_account_names, name.toUpperCase());
        if (owner && owner !== n.key) errors.push(`Tên tài khoản POS "${name}" đã khai cho ${nameOf(owner)}`);
    }

    if (n.joined !== null && !isRealDate(n.joined)) errors.push("Ngày vào phải là ngày có thật, dạng năm-tháng-ngày");
    if (n.inactive_from !== null) {
        if (!isRealDate(n.inactive_from)) errors.push("Ngày ngừng chạy phải là ngày có thật, dạng năm-tháng-ngày");
        else if (!isMarketer) errors.push("Ngày ngừng chạy chỉ áp cho người chạy quảng cáo (vai MKT)");
        else if (isRealDate(n.joined) && n.inactive_from < n.joined) errors.push("Ngày ngừng chạy đang trước ngày vào");
    }
    return errors;
}

/**
 * Khối lưu vào danh bạ cho một người: CHỈ những ô khác config (người có sẵn) — null = không khác gì, bỏ khỏi
 * danh bạ. Gọi sau khi staffInputErrors trả []. `baseRules` = luật CHƯA phủ danh bạ.
 */
export function entryFromInput(n: StaffInput, baseRules: RulesWithPeople): StaffEntry | null {
    const bm = own(baseRules.marketers, n.key);
    const bs = own(baseRules.sales, n.key);
    const baseMarketer = isPlainObject(bm) ? bm : null;
    const baseSale = isPlainObject(bs) ? bs : null;
    const entry: StaffEntry = {};

    const display = cleanName(n.display);
    if (display && display !== text(baseMarketer?.display ?? baseSale?.display)) entry.display = display;
    const full = cleanName(n.full);
    if (full && full !== text(baseMarketer?.full ?? baseSale?.full)) entry.full = full;

    const baseRoles: StaffRole[] = [...(baseMarketer ? ["mkt" as const] : []), ...(baseSale || baseMarketer?.also_sale ? ["sale" as const] : [])];
    const roles: StaffRole[] = (["mkt", "sale"] as const).filter((r) => n.roles.includes(r) || (r === "mkt" && !!baseMarketer));
    if (roles.join() !== baseRoles.join()) entry.roles = roles;
    const isMarketer = roles.includes("mkt");

    if (isMarketer) {
        const tokens: string[] = [];
        for (const raw of n.camp_tokens || []) {
            const token = normCampToken(raw);
            if (TOKEN_RE.test(token) && !tokens.includes(token) && own(baseRules.camp_marketer_tokens, token) !== n.key) tokens.push(token);
        }
        if (tokens.length) entry.camp_tokens = tokens;
    }
    const names: string[] = [];
    for (const raw of n.pos_names || []) {
        const name = cleanName(raw);
        if (name && !names.some((x) => x.toUpperCase() === name.toUpperCase())) names.push(name);
    }
    if (names.length) entry.pos_names = names;

    if (isDate(n.joined)) entry.joined = n.joined;
    const baseInactive = isDate(baseMarketer?.inactive_from) ? baseMarketer.inactive_from : null;
    if (isMarketer && isDate(n.inactive_from)) {
        if (n.inactive_from !== baseInactive) entry.inactive_from = n.inactive_from;
    } else if (baseInactive) {
        entry.inactive_from = null;
    }
    return Object.keys(entry).length ? entry : null;
}
