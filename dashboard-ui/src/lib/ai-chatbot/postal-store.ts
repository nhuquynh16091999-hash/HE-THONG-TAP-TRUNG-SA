// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — KHO mã bưu chính (bảng postal_codes, migration 0014) + cổng tra cho luồng lên đơn. Phần thuần (đọc file, khớp địa
// chỉ) ở postal.ts. 29/11/2026.
//
//   • Nạp: tải file chính thức của bưu điện nước đó (talpha_rules.json → ai_chatbot.postal_sources — Nhật: KEN_ALL_ROME của Japan
//     Post, zip + Shift_JIS), đọc + SOÁT XONG (đủ số dòng tối thiểu) rồi mới thay cả bộ của nước đó trong MỘT transaction — tải /
//     đọc hỏng thì bộ cũ còn nguyên. Worker tự nạp khi chưa có / quá `refresh_days`; trang Cài đặt chung có nút nạp lại.
//   • Tra: các dòng của MỘT tỉnh giữ trong bộ nhớ 6 giờ (≤ 8 nghìn dòng / tỉnh) → khớp trong vài mili giây, không gọi mạng.
//   • Chưa có dữ liệu → `available: false`: luồng lên đơn hỏi mã bưu chính của khách như trước.
//   • Đài Loan (31/12/2026, format "tw_county"): danh sách 368 quận / huyện chính thức của bưu điện Đài (mã 3 số + tên chữ Hán + tên
//     tiếng Anh; cột *_ja giữ chữ Hán, town_* trống) — để KIỂM TRA địa chỉ khách gõ không cần mạng (tw-address.ts, createListLookup).
// ═══════════════════════════════════════════════════════════════════
import { query, withTransaction } from "@/lib/db";
import type { PostalPort } from "./types";
import type { CountryRule, OrderAddress } from "./order-rules";
import { advisePostal, parseJpRome, prefKey, unzipFirst, type PostalRow } from "./postal";
import { parseTwCounty, twKey, twLookup, type TwDistrict } from "./tw-address";
import { lookupQueries, type AddressLookupPort } from "./address-lookup";

export type PostalSource = { url: string; format: "jp_rome" | "tw_county"; refresh_days: number; min_rows: number };
export type PostalStatus = { country: string; rows: number; loaded_at: string | null; checked_at: string | null; error: string | null; loading: boolean; source: string | null };

const CACHE_MS = 6 * 3600_000;
const DOWNLOAD_TIMEOUT_MS = 90_000;
const MAX_ZIP_BYTES = 30 * 1024 * 1024;
const CHUNK = 4000;
/** Một tiến trình đang nạp quá chừng này mà chưa xong = đã chết — tiến trình khác được nạp. */
const LOAD_STUCK_MINUTES = 15;

const prefCache = new Map<string, { at: number; rows: PostalRow[] }>();
const hasCache = new Map<string, { at: number; has: boolean }>();
const loading = new Map<string, Promise<number>>();

const SELECT = `SELECT post_code AS code, pref_ja AS "prefJa", city_ja AS "cityJa", town_ja AS "townJa", pref_en AS "prefEn", city_en AS "cityEn", town_en AS "townEn" FROM postal_codes`;

async function hasData(country: string): Promise<boolean> {
    const hit = hasCache.get(country);
    if (hit && Date.now() - hit.at < (hit.has ? CACHE_MS : 60_000)) return hit.has;
    const [r] = await query(`SELECT 1 FROM postal_codes WHERE country = @country LIMIT 1`, { country });
    hasCache.set(country, { at: Date.now(), has: !!r });
    return !!r;
}

async function prefRows(country: string, address: OrderAddress): Promise<PostalRow[]> {
    const key = prefKey(address.province_en || address.province || "");
    const ja = String(address.province || "").trim();
    if (!key && !ja) return [];
    const id = `${country}|${key}|${ja}`;
    const hit = prefCache.get(id);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.rows;
    const rows = await query<PostalRow>(`${SELECT} WHERE country = @country AND (pref_key = @key OR pref_ja = @ja)`, { country, key, ja });
    if (prefCache.size > 120) prefCache.clear();
    prefCache.set(id, { at: Date.now(), rows });
    return rows;
}

/** Cổng tra mã bưu chính cho luồng lên đơn (router gọi mỗi lượt có địa chỉ — chỉ đọc kho, không gọi mạng). */
export function createPostalPort(countries: () => Record<string, CountryRule>): PostalPort {
    return {
        async advise(market, address) {
            if (!countries()[market]?.postal_lookup || !(await hasData(market))) return { available: false };
            const typed = String(address.post_code || "").replace(/\D/g, "");
            const [rows, codeRows] = await Promise.all([
                prefRows(market, address),
                typed ? query<PostalRow>(`${SELECT} WHERE country = @country AND post_code = @code`, { country: market, code: typed }) : Promise.resolve(null),
            ]);
            return advisePostal(address, rows, codeRows);
        },
    };
}

export async function postalStatus(sources: Record<string, PostalSource>): Promise<PostalStatus[]> {
    const rows = await query<{ country: string; loaded_at: Date | null; checked_at: Date | null; row_count: number; error: string | null; started_at: Date | null; source: string | null }>(
        `SELECT country, loaded_at, checked_at, row_count, error, started_at, source FROM postal_code_loads`);
    const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);
    return Object.keys(sources).map((country) => {
        const r = rows.find((x) => x.country === country);
        return { country, rows: r?.row_count || 0, loaded_at: iso(r?.loaded_at || null), checked_at: iso(r?.checked_at || null), error: r?.error || null,
            loading: loading.has(country) || (!!r?.started_at && Date.now() - new Date(r.started_at).getTime() < LOAD_STUCK_MINUTES * 60_000), source: r?.source || null };
    });
}

/** Nước nào cần nạp: chưa nạp lần nào, hoặc bộ đang có cũ hơn `refresh_days`; lần thử lỗi gần nhất chưa quá 6 giờ thì chưa thử lại. */
export async function postalDue(sources: Record<string, PostalSource>): Promise<string[]> {
    const st = await postalStatus(sources);
    const now = Date.now();
    return st.filter((s) => {
        if (s.loading) return false;
        if (s.error && s.checked_at && now - Date.parse(s.checked_at) < 6 * 3600_000) return false;
        return !s.loaded_at || now - Date.parse(s.loaded_at) > sources[s.country].refresh_days * 86_400_000;
    }).map((s) => s.country);
}

/** Nạp lại mã bưu chính của một nước. Đang nạp thì trả lượt đang chạy. Trả số dòng. */
export function loadPostalCodes(country: string, src: PostalSource, actor: string): Promise<number> {
    const running = loading.get(country);
    if (running) return running;
    const p = doLoad(country, src, actor).finally(() => loading.delete(country));
    loading.set(country, p);
    return p;
}

async function doLoad(country: string, src: PostalSource, actor: string): Promise<number> {
    // Giữ chỗ giữa các tiến trình: tiến trình khác vừa bắt đầu nạp thì thôi.
    const claim = await query(
        `INSERT INTO postal_code_loads (country, started_at, checked_at) VALUES (@country, now(), now())
         ON CONFLICT (country) DO UPDATE SET started_at = now(), checked_at = now()
         WHERE postal_code_loads.started_at IS NULL OR postal_code_loads.started_at < now() - make_interval(mins => @stuck::int)
         RETURNING country`, { country, stuck: LOAD_STUCK_MINUTES });
    if (!claim.length) throw new Error("tiến trình khác đang nạp mã bưu chính — thử lại sau ít phút");
    try {
        if (!/^https:\/\//.test(src.url)) throw new Error("đường dẫn nguồn phải là https");
        const r = await fetch(src.url, { cache: "no-store", signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS), headers: { "User-Agent": "Mozilla/5.0" } });
        if (!r.ok) throw new Error(`tải file lỗi: HTTP ${r.status} (bưu điện có thể đã đổi đường dẫn — sửa ở talpha_rules.json → ai_chatbot.postal_sources)`);
        const file = new Uint8Array(await r.arrayBuffer());
        if (file.length > MAX_ZIP_BYTES) throw new Error("file quá lớn");
        // Nhật: zip + Shift_JIS; Đài: XML UTF-8 (tỉnh / quận chữ Hán vào cột *_ja, khoá tỉnh = tên tiếng Anh đã chuẩn hoá).
        const rows: PostalRow[] = src.format === "tw_county"
            ? parseTwCounty(new TextDecoder("utf-8").decode(file)).map((d) => ({ code: d.zip, prefJa: d.city, cityJa: d.district, townJa: "", prefEn: d.cityEn, cityEn: d.districtEn, townEn: "" }))
            : parseJpRome(new TextDecoder("shift_jis").decode(unzipFirst(file)));
        const keyOf = (x: PostalRow) => (src.format === "tw_county" ? twKey(x.prefEn) : prefKey(x.prefEn));
        // Soát trước khi đụng tới bộ đang dùng: file trang lỗi / bị cắt sẽ ra ít dòng.
        if (rows.length < src.min_rows) throw new Error(`file chỉ có ${rows.length} dòng (cần ≥ ${src.min_rows}) — không thay bộ đang dùng`);
        await withTransaction(async (q) => {
            await q(`DELETE FROM postal_codes WHERE country = @country`, { country });
            for (let i = 0; i < rows.length; i += CHUNK) {
                const part = rows.slice(i, i + CHUNK);
                await q(`INSERT INTO postal_codes (country, post_code, pref_key, pref_ja, city_ja, town_ja, pref_en, city_en, town_en)
                         SELECT @country, * FROM unnest(@code::text[], @key::text[], @prefJa::text[], @cityJa::text[], @townJa::text[], @prefEn::text[], @cityEn::text[], @townEn::text[])`,
                { country, code: part.map((x) => x.code), key: part.map(keyOf), prefJa: part.map((x) => x.prefJa), cityJa: part.map((x) => x.cityJa),
                    townJa: part.map((x) => x.townJa), prefEn: part.map((x) => x.prefEn), cityEn: part.map((x) => x.cityEn), townEn: part.map((x) => x.townEn) });
            }
            await q(`UPDATE postal_code_loads SET loaded_at = now(), checked_at = now(), row_count = @n, source = @source, error = NULL, started_at = NULL WHERE country = @country`,
                { country, n: rows.length, source: src.url });
        });
        prefCache.clear(); hasCache.delete(country); listCache.delete(country);
        console.log(`[ai-chatbot] mã bưu chính ${country}: nạp ${rows.length} dòng (${actor})`);
        return rows.length;
    } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        await query(`UPDATE postal_code_loads SET error = @msg, checked_at = now(), started_at = NULL WHERE country = @country`, { country, msg: msg.slice(0, 300) }).catch(() => {});
        console.error(`[ai-chatbot] nạp mã bưu chính ${country} lỗi (${actor}): ${msg}`);
        throw e;
    }
}

// ─── Kiểm tra địa chỉ bằng danh sách hành chính trong kho (Đài Loan) ───

const listCache = new Map<string, { at: number; rows: TwDistrict[] }>();

/** Cả danh sách quận / huyện của một nước (Đài: ~370 dòng) — giữ trong bộ nhớ 6 giờ; nạp lại thì xoá. */
async function districtList(country: string): Promise<TwDistrict[]> {
    const hit = listCache.get(country);
    if (hit && Date.now() - hit.at < (hit.rows.length ? CACHE_MS : 60_000)) return hit.rows;
    const rows = await query<{ zip: string; city: string; district: string; city_en: string; district_en: string }>(
        `SELECT post_code AS zip, pref_ja AS city, city_ja AS district, pref_en AS city_en, city_en AS district_en FROM postal_codes WHERE country = @country`, { country });
    const list = rows.map((r) => ({ zip: r.zip, city: r.city, district: r.district, cityEn: r.city_en, districtEn: r.district_en }));
    listCache.set(country, { at: Date.now(), rows: list });
    return list;
}

/**
 * Cổng tra địa danh bằng danh sách đã tải về kho (address_lookup.offline_countries) — cùng khuôn với tra bản đồ, không gọi mạng. Nước
 * chưa có bộ khớp riêng / chưa nạp danh sách → kết quả "không tra được" (AI hỏi khách phần còn thiếu như khi bản đồ lỗi).
 */
export function createListLookup(): AddressLookupPort {
    return {
        async search(country, queries, context) {
            const qs = lookupQueries(queries, 5);
            if (!qs.length) return [];
            if (country.toLowerCase() !== "tw") return [{ query: qs.join(" · "), hits: [], error: `chưa có danh sách địa chỉ cho nước ${country}` }];
            try {
                return twLookup(qs, await districtList("TW"), context || "");
            } catch (e) {
                return [{ query: qs.join(" · "), hits: [], error: (e instanceof Error ? e.message : String(e)).slice(0, 120) }];
            }
        },
    };
}
