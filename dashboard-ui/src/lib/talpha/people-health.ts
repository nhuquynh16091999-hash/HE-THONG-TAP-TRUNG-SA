// ═══════════════════════════════════════════════════════════════════
// SOÁT "NGƯỜI" TRONG SỐ LIỆU (23/12/2026) — phần THUẦN. Trả lời ba câu mà trước đây không màn nào hỏi:
//   • camp nào đang tiêu tiền mà ô người chạy trên tên camp KHÔNG phải mã của ai → vòng báo cáo bỏ cả camp
//     (13/12/2026: 4,27 triệu của ba người mới không vào TỔNG TEAM);
//   • tag người chạy trên đơn POS nào không phải của ai → đơn không có mã quảng cáo rơi "(không gán)";
//   • tài khoản POS nào đang lên đơn mà chưa có trong danh bạ → chưa tính được việc của sale;
// cộng hai chuyện làm tiền ads THIẾU mà sync-health vẫn xanh:
//   • TKQC đang tiêu tiền bỗng không token nào thấy nữa (15/12/2026: UAE - 05 / 06 mất dấu 8 ngày không ai báo);
//   • ads TikTok (đọc màn hình) quá nửa ngày không có lượt ghi mới.
// Hàm ở đây nhận DÒNG đã đọc từ kho + luật MỚI NHẤT (gốc + thị trường + danh bạ trong kho — có thể mới hơn luật
// đang chạy) nên vừa lưu ở /admin → Nhân sự là danh sách tên lạ đổi ngay. Đọc kho ở people-health-sources.ts.
// Có test: tests/staff-directory.test.cjs.
// ═══════════════════════════════════════════════════════════════════
import { posAccountOwner, posTagMarketer, type RulesWithPeople } from "./staff-directory";

export type HealthRules = RulesWithPeople & {
    camp_market_tokens_first_segment?: string[]; primary_market?: string | null;
    /** Người NGOÀI team chạy chung TKQC / shop: vòng báo cáo cố ý loại, không cảnh báo (≡ norm_nv_external). */
    camp_external_tokens?: Record<string, string>;
    pos_external_rules?: { contains: string; key: string }[];
};

const isPlainObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const own = <T>(o: Record<string, T> | undefined | null, k: string): T | undefined =>
    o && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined;

/** Ô tên camp → mã người đang tra trong luật (≡ norm_nv / normCampMarketer: NFC, HOA, bỏ chấm + khoảng trắng). */
const runnerToken = (s: string) => s.normalize("NFC").trim().toUpperCase().replace(/\./g, "").replace(/ /g, "");

/**
 * Tên camp → nước + người chạy theo `rules` truyền vào — ≡ parse_camp của vòng báo cáo (report_data.py): có ô
 * nước thì người chạy là ô NGAY SAU; không có ô nước (tên kiểu cũ) thì người chạy là ô đầu hoặc ô hai.
 * `segment` = ô lẽ ra là người chạy (để báo "mã lạ"); null khi tên camp không có ô đó.
 */
export function campRunner(name: string | null | undefined, rules: HealthRules): {
    market: string | null; key: string | null; segment: string | null;
    /** Tên camp có ô mã nước — tức đặt đúng quy ước "Nước / Người chạy / …". Không có thì ô đầu chưa chắc là tên người. */
    named: boolean;
} {
    const p = String(name || "").split("/").map((x) => x.trim());
    const aliases = rules.market_aliases || {};
    const marketTokens = new Set((rules.camp_market_tokens || []).map((t) => String(t).toUpperCase()));
    const firstOnly = new Set((rules.camp_market_tokens_first_segment || []).map((t) => String(t).toUpperCase()));
    const person = (s: string | undefined) => (s ? own(rules.camp_marketer_tokens, runnerToken(s)) ?? null : null);
    const mi = p.findIndex((s, i) => { const u = s.toUpperCase(); return marketTokens.has(u) && (i === 0 || !firstOnly.has(u)); });
    if (mi >= 0) {
        const segment = mi + 1 < p.length && p[mi + 1] ? p[mi + 1] : null;
        return { market: own(aliases, p[mi].toUpperCase()) ?? null, key: person(segment ?? undefined), segment, named: true };
    }
    const hit = p.slice(0, 2).find((s) => person(s));
    return { market: rules.primary_market ?? null, key: hit ? person(hit) : null, segment: hit ?? (p[0] || null), named: false };
}

export type CampSpendRow = { campaign_name: string | null; spend: number | string | null; last_day: string | null };
export type UnknownRunner = {
    /** Mã đã chuẩn hoá. "" = tên camp KHÔNG theo quy ước (thiếu mã nước hoặc thiếu ô người chạy) — không phải mã của ai, phải sửa tên camp. */
    token: string;
    /** Ô gốc như đang ghi trên tên camp. */
    label: string;
    spend_vnd: number;
    campaigns: number;
    markets: string[];
    example: string;
    last_day: string;
};

/**
 * Camp có tiêu tiền mà vòng báo cáo không tìm ra người chạy — gom theo ô người chạy, nhiều tiền đứng trước.
 * Camp không có mã nước trong tên ("Hoa hồng leo - 21/11") gom chung MỘT dòng mã "": ô đầu của nó là tên sản phẩm,
 * đem hỏi "mã này của ai" là hỏi sai (đo trên số thật 23/12/2026: 13 "mã lạ" toàn tên hạt giống kèm ngày).
 */
export function unknownCampRunners(rows: CampSpendRow[], rules: HealthRules): UnknownRunner[] {
    const byToken = new Map<string, UnknownRunner>();
    for (const r of rows) {
        const spend = Number(r.spend) || 0;
        if (spend <= 0) continue;
        const name = String(r.campaign_name || "");
        const parsed = campRunner(name, rules);
        if (parsed.key) continue;
        const token = parsed.named && parsed.segment ? runnerToken(parsed.segment) : "";
        if (token && own(rules.camp_external_tokens, token)) continue;   // người ngoài team: cố ý loại
        const u = byToken.get(token) || { token, label: token ? parsed.segment || "" : "", spend_vnd: 0, campaigns: 0, markets: [], example: name, last_day: "" };
        u.spend_vnd += spend;
        u.campaigns += 1;
        if (parsed.named && parsed.market && !u.markets.includes(parsed.market)) u.markets.push(parsed.market);
        const day = String(r.last_day || "");
        if (day > u.last_day) { u.last_day = day; u.example = name; }
        byToken.set(token, u);
    }
    return [...byToken.values()].map((u) => ({ ...u, spend_vnd: Math.round(u.spend_vnd) })).sort((a, b) => b.spend_vnd - a.spend_vnd);
}

/**
 * Camp đã tiêu tiền đang tính cho `key` mà sau khi đổi luật (bỏ người đó khỏi danh bạ, gỡ một mã camp) thì KHÔNG còn
 * là của họ — vòng báo cáo sẽ bỏ cả camp. Trang Nhân sự hỏi trước khi cho xoá một người.
 */
export function orphanedCamps(rows: CampSpendRow[], before: HealthRules, after: HealthRules, key: string): { campaigns: number; spend_vnd: number; example: string } {
    let campaigns = 0, spend = 0, example = "", best = 0;
    for (const r of rows) {
        const amount = Number(r.spend) || 0;
        const name = String(r.campaign_name || "");
        if (amount <= 0 || campRunner(name, before).key !== key || campRunner(name, after).key === key) continue;
        campaigns += 1;
        spend += amount;
        if (amount > best) { best = amount; example = name; }
    }
    return { campaigns, spend_vnd: Math.round(spend), example };
}

export type NameRow = { name: string | null; orders: number | string | null; last_day: string | null; shops: string | null };
export type UnknownName = { name: string; orders: number; last_day: string; shops: string[] };

const toUnknown = (r: NameRow): UnknownName => ({
    name: String(r.name || "").trim(), orders: Number(r.orders) || 0, last_day: String(r.last_day || ""),
    shops: String(r.shops || "").split(",").map((x) => x.trim()).filter(Boolean),
});
/** Gom các dòng cùng tên (kho có thể trả "Tô Lâm" và "Tô  Lâm" thành hai dòng), nhiều đơn đứng trước. */
function mergeNames(rows: UnknownName[]): UnknownName[] {
    const byName = new Map<string, UnknownName>();
    for (const r of rows) {
        const key = r.name.normalize("NFC").replace(/\s+/g, " ").toUpperCase();
        const u = byName.get(key);
        if (!u) { byName.set(key, { ...r, shops: [...r.shops] }); continue; }
        u.orders += r.orders;
        if (r.last_day > u.last_day) u.last_day = r.last_day;
        for (const s of r.shops) if (!u.shops.includes(s)) u.shops.push(s);
    }
    return [...byName.values()].sort((a, b) => b.orders - a.orders || a.name.localeCompare(b.name));
}

/** Tên POS của người NGOÀI team (pos_external_rules) — vòng báo cáo cố ý tách riêng, không phải tên lạ. */
const isExternalPosName = (name: string, rules: HealthRules) =>
    (rules.pos_external_rules || []).some((r) => r && typeof r.contains === "string" && name.toUpperCase().includes(r.contains));

/** Tag người chạy trên đơn POS không phải của ai: không ra marketer VÀ không phải tài khoản đã khai trong danh bạ. */
export function unknownPosTags(rows: NameRow[], rules: HealthRules): UnknownName[] {
    return mergeNames(rows.map(toUnknown).filter((r) => r.name && r.name !== "unknown" && r.name !== "None"
        && posTagMarketer(r.name, rules) === null && posAccountOwner(r.name, rules) === null && !isExternalPosName(r.name, rules)));
}

const stripAccents = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toUpperCase().trim();

/** Tên người bán trên POS → khoá trong `sales` theo `rules` truyền vào (≡ saleFromSeller của rules.ts); null = chưa khai. */
export function saleOfSeller(seller: string | null | undefined, rules: HealthRules): string | null {
    const u = stripAccents(String(seller || ""));
    if (!u) return null;
    for (const [key, v] of Object.entries(rules.sales || {})) {
        if (key.startsWith("_") || !isPlainObject(v)) continue;
        const aliases = [key, v.display, v.full, ...(Array.isArray(v.aliases) ? v.aliases : [])]
            .filter((x): x is string => typeof x === "string" && stripAccents(x).length >= 3);
        if (aliases.some((x) => u === stripAccents(x) || u.includes(stripAccents(x)))) return key;
    }
    return null;
}

/** Tài khoản POS đang lên đơn (người bán) mà chưa có trong danh bạ: không phải sale đã khai, không phải marketer. */
export function unknownSellers(rows: NameRow[], rules: HealthRules): UnknownName[] {
    return mergeNames(rows.map(toUnknown).filter((r) => r.name && saleOfSeller(r.name, rules) === null
        && posTagMarketer(r.name, rules) === null && posAccountOwner(r.name, rules) === null && !isExternalPosName(r.name, rules)));
}

export type AdAccountSeenRow = {
    account_id: string; name: string | null; last_seen_at: string | null;
    hours_unseen: number | string | null; spend_before_vnd: number | string | null; last_spend_day: string | null;
};
export type SilentAdAccount = {
    account_id: string; name: string; last_seen_at: string; hours_unseen: number;
    /** Tiền TK này tiêu trong 7 ngày trước khi mất dấu. */
    spend_before_vnd: number;
    last_spend_day: string | null;
    /** Còn tiêu tiền tới sát lúc mất dấu (ngày tiêu cuối cách lần thấy cuối không quá 2 ngày). TK đã tự ngừng tiêu từ trước thì không thiếu số. */
    still_spending: boolean;
    /** ƯỚC TÍNH tiền ads đang thiếu trong báo cáo = mức tiêu mỗi ngày trước đó × số ngày đã mất dấu (0 nếu TK đã ngừng tiêu từ trước). */
    missing_estimate_vnd: number;
};

const DAY_MS = 86_400_000;
/** Số ngày giữa ngày tiêu tiền cuối và lần cuối token còn thấy TK (null = không tính được). */
function idleDaysBeforeUnseen(lastSpendDay: string | null, lastSeenAt: string): number | null {
    const spent = Date.parse(`${String(lastSpendDay || "").slice(0, 10)}T00:00:00Z`);
    const seen = Date.parse(`${String(lastSeenAt || "").slice(0, 10)}T00:00:00Z`);
    return Number.isFinite(spent) && Number.isFinite(seen) ? Math.round((seen - spent) / DAY_MS) : null;
}

/** TKQC không token nào thấy nữa mà ngay trước đó còn tiêu tiền (từ `minSpendVnd` trong 7 ngày) — nhiều tiền đứng trước. */
export function silentAdAccounts(rows: AdAccountSeenRow[], opts: { minHours: number; minSpendVnd: number }): SilentAdAccount[] {
    return rows
        .map((r) => {
            const hours = Number(r.hours_unseen) || 0;
            const spend = Math.round(Number(r.spend_before_vnd) || 0);
            const idle = idleDaysBeforeUnseen(r.last_spend_day, String(r.last_seen_at || ""));
            const stillSpending = spend > 0 && idle !== null && idle <= 2;
            return {
                account_id: String(r.account_id), name: String(r.name || r.account_id), last_seen_at: String(r.last_seen_at || ""),
                hours_unseen: Math.round(hours * 10) / 10, spend_before_vnd: spend, last_spend_day: r.last_spend_day || null,
                still_spending: stillSpending,
                missing_estimate_vnd: stillSpending ? Math.round((spend / 7) * (hours / 24)) : 0,
            };
        })
        .filter((a) => a.hours_unseen >= opts.minHours && a.spend_before_vnd >= opts.minSpendVnd)
        .sort((a, b) => b.spend_before_vnd - a.spend_before_vnd);
}

export type PeopleHealth = {
    /** Khoảng ngày đã soát (tên lạ). */
    days: number;
    unknown_runners: UnknownRunner[];
    unknown_pos_tags: UnknownName[];
    unknown_sellers: UnknownName[];
    silent_ad_accounts: SilentAdAccount[];
    tiktok: { last_write_at: string | null; hours_since: number | null; spend_7d_vnd: number };
};
