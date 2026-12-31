// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — TRA ĐỊA DANH trên bản đồ (25/12/2026 — Tuân, sau đơn #776: khách gõ "Camila 1 house 170", không ghi emirate:
// "tôi cần chatbot tra được địa chỉ như thế, nếu đoán thì confirm lại với khách xem đúng chưa").
//
// Vì sao phải TRA chứ không để AI tự nhớ: đo 25/12/2026 trên model của bot (DeepSeek) — "Camila 1" → "Camelia 1, Damac Hills 2" (SAI khu);
// bản đồ OpenStreetMap trả đúng "Camelia 1, Arabian Ranches 2, Wadi Al Safa 7, Dubai". AI chỉ đưa TÊN KHU cần tra (kèm cách viết đúng nó
// đoán — khách gõ theo tai), máy hỏi bản đồ, AI đọc lại địa chỉ đầy đủ theo kết quả và HỎI KHÁCH xác nhận (generator.ts → addressRules).
//
// Chỉ gửi ra ngoài TÊN ĐỊA DANH (đã bỏ SĐT, email, link, số nhà / phòng) — không tên khách, không nội dung chat. Dịch vụ + giới hạn khai ở
// talpha_rules.json → ai_chatbot.address_lookup; nước nào được tra: order_countries[*].lookup_country (mã ISO 2 chữ). Lỗi / hết giờ /
// không có kết quả → AI hỏi khách phần còn thiếu như trước (không đoán).
// File THUẦN về phụ thuộc (fetch tiêm vào được — có test).
// ═══════════════════════════════════════════════════════════════════
import type { FetchLike } from "./providers";

export type AddressLookupSettings = {
    enabled: boolean;
    /** Địa chỉ dịch vụ tìm địa danh kiểu Nominatim (tham số q, countrycodes, format=jsonv2, addressdetails, limit). */
    url: string;
    timeout_seconds: number;
    /** Mỗi lượt khách tra tối đa bấy nhiêu tên. */
    max_queries: number;
    /** Mỗi tên lấy tối đa bấy nhiêu nơi. */
    max_results: number;
    /** Nhớ kết quả chừng này giờ (tên khu không đổi — khỏi hỏi lại dịch vụ). */
    cache_hours: number;
    /** Giãn cách giữa hai lần gọi dịch vụ (Nominatim công cộng: tối đa 1 lượt / giây). */
    min_gap_ms: number;
    /**
     * Nước (mã ISO 2 chữ như `lookup_country`) tra trong DANH SÁCH HÀNH CHÍNH đã tải về kho (bảng postal_codes) thay cho bản đồ — không gọi
     * mạng, chạy cả khi tắt tra bản đồ (31/12/2026, Đài Loan: tw-address.ts). Chưa nạp danh sách thì báo "không tra được" như bản đồ lỗi.
     */
    offline_countries: string[];
};

export const DEFAULT_ADDRESS_LOOKUP: AddressLookupSettings = {
    enabled: false, url: "", timeout_seconds: 6, max_queries: 3, max_results: 4, cache_hours: 168, min_gap_ms: 1100, offline_countries: [],
};

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const NUMS: Record<string, [number, number]> = { timeout_seconds: [1, 30], max_queries: [1, 5], max_results: [1, 8], cache_hours: [1, 8760], min_gap_ms: [0, 10_000] };

/** Đọc khối `address_lookup`. Giá trị lạ → `fallback`; url phải là https. Thiếu url thì coi như tắt. */
export function parseAddressLookup(v: unknown, fallback: AddressLookupSettings = DEFAULT_ADDRESS_LOOKUP, errors?: string[]): AddressLookupSettings {
    if (!isObj(v)) return fallback;
    const out: AddressLookupSettings = { ...fallback };
    if (typeof v.enabled === "boolean") out.enabled = v.enabled;
    if (v.url !== undefined) {
        if (typeof v.url === "string" && /^https:\/\/[\w.-]+\/[\w./-]*$/.test(v.url)) out.url = v.url;
        else errors?.push("address_lookup.url: địa chỉ https");
    }
    for (const [k, [lo, hi]] of Object.entries(NUMS)) {
        if (v[k] === undefined || v[k] === null || v[k] === "") continue;
        const n = Number(v[k]);
        if (Number.isInteger(n) && n >= lo && n <= hi) (out as Record<string, unknown>)[k] = n;
        else errors?.push(`address_lookup.${k}: số nguyên ${lo}–${hi}`);
    }
    if (Array.isArray(v.offline_countries)) {
        out.offline_countries = [...new Set(v.offline_countries.map((c) => String(c ?? "").trim().toLowerCase()).filter((c) => /^[a-z]{2}$/.test(c)))];
    }
    if (!out.url) out.enabled = false;
    return out;
}

/** Nước này tra được không (bản đồ đang bật, hoặc nước tra bằng danh sách đã tải về). */
export function lookupAvailable(S: AddressLookupSettings, country: string | undefined | null): boolean {
    return !!country && (S.offline_countries.includes(country.toLowerCase()) || (S.enabled && !!S.url));
}

/** Một nơi bản đồ tìm được. `place` = dòng đầy đủ nhỏ → lớn, đã bỏ tên nước ("Camelia 1, Arabian Ranches 2, Wadi Al Safa 7, Dubai Emirate"). */
export type LookupHit = { name: string; place: string; region: string | null; kind: string };
export type LookupResult = { query: string; hits: LookupHit[]; error?: string };

/** Cổng tra địa danh (runtime.ts ráp bản thật; test + nơi không có mạng: bản giả / không có). */
export interface AddressLookupPort {
    /** `context` = chữ khách đã gửi (gõ + máy đọc từ ảnh) — CHỈ bản tra danh sách trong kho dùng để chọn giữa các nơi trùng tên; không gửi ra ngoài. */
    search(country: string, queries: string[], context?: string): Promise<LookupResult[]>;
}

const HOUSE_WORDS = "house|villa|flat|room|apt|apartment|unit|floor|bldg|building|block|shop|office|bed ?space|partition|no|number|nmbr|nr";

/**
 * Tên địa danh AI xin tra → chuỗi được phép gửi ra ngoài, hoặc null (bỏ). Bỏ: chỗ đã che ([sđt]…), email, link, dãy số dài (SĐT), cụm
 * số nhà / phòng ("house 170", "flat 2104", "#12"; địa chỉ Đài: "100號", "5樓", "3之1號", "No. 12" — 31/12/2026). Giữ số ngắn là một phần
 * tên khu ("Camelia 1", "Al Barsha 3", "JVC District 12"). Tên chữ Hán 2 chữ là đủ ("桃中", "板橋").
 */
export function cleanLookupQuery(q: unknown): string | null {
    let s = String(q ?? "").normalize("NFKC")
        .replace(/\[[^\]]{0,20}\]/g, " ")
        .replace(/\S+@\S+/g, " ")
        .replace(/\b(?:https?:\/\/|www\.)\S+/gi, " ")
        .replace(/\+?\d[\d\s().-]{6,}\d/g, " ")
        .replace(new RegExp(`\\b(?:${HOUSE_WORDS})\\b\\.?\\s*[#:.-]?\\s*\\d+[a-z]?\\b`, "gi"), " ")
        .replace(/#\s*\d+/g, " ")
        .replace(/\d+(?:\s*之\s*\d+)?\s*[號号樓楼室]/g, " ")
        .replace(/\b\d{1,3}\s*F\b/g, " ")
        .replace(/\bNo\.?\s*\d+[a-z]?\b/gi, " ")
        .replace(/[^\p{L}\p{N}\s,.'’/-]/gu, " ")
        .replace(/\s+/g, " ").replace(/^[\s,./-]+|[\s,./-]+$/g, "").trim();
    if (s.length > 60) s = s.slice(0, 60).replace(/\s+\S*$/, "").trim();
    return (s.match(/\p{L}/gu) || []).length >= 3 || (s.match(/\p{Script=Han}/gu) || []).length >= 2 ? s : null;
}

/** Các tên cần tra của một lượt: làm sạch, bỏ trùng (không phân biệt hoa thường), tối đa `max`. */
export function lookupQueries(raw: unknown, max: number): string[] {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const q of Array.isArray(raw) ? raw : []) {
        const c = cleanLookupQuery(q);
        const k = c?.toLowerCase();
        if (!c || !k || seen.has(k)) continue;
        seen.add(k);
        out.push(c);
        if (out.length >= Math.max(1, max)) break;
    }
    return out;
}

export function lookupUrl(base: string, query: string, country: string, limit: number): string {
    const qs = new URLSearchParams({ q: query, countrycodes: country.toLowerCase(), format: "jsonv2", addressdetails: "1", limit: String(limit), "accept-language": "en" });
    return `${base}?${qs}`;
}

/** Đọc câu trả lời kiểu Nominatim (mảng nơi tìm được). Dòng thiếu tên / trùng nhau bỏ; tên nước ở cuối bỏ. */
export function parseLookupHits(json: unknown, limit: number): LookupHit[] {
    const out: LookupHit[] = [];
    const seen = new Set<string>();
    for (const r of Array.isArray(json) ? json : []) {
        if (!isObj(r) || typeof r.display_name !== "string") continue;
        const a = isObj(r.address) ? r.address : {};
        const country = typeof a.country === "string" ? a.country : "";
        const parts = r.display_name.split(",").map((x) => x.trim()).filter(Boolean);
        if (country && parts.length > 1 && parts[parts.length - 1].toLowerCase() === country.toLowerCase()) parts.pop();
        // Mã bưu chính lẫn trong dòng (chỉ chữ số) không phải địa danh.
        const place = parts.filter((p) => !/^\d+$/.test(p)).join(", ").slice(0, 200);
        const key = place.toLowerCase();
        if (!place || seen.has(key)) continue;
        seen.add(key);
        out.push({
            name: String(r.name || parts[0] || "").slice(0, 80), place,
            region: typeof a.state === "string" && a.state.trim() ? a.state.trim().slice(0, 60) : null,
            kind: String(r.addresstype || r.type || "").slice(0, 30),
        });
        if (out.length >= Math.max(1, limit)) break;
    }
    return out;
}

const low = (x: string) => x.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Các NƠI KHÁC NHAU trong kết quả tra (máy đếm — không để AI tự quyết, 25/12/2026: chạy thử "Camila 1 house 170" có lần AI tự chọn "Camila
 * Street" bỏ "Camelia 1, Arabian Ranches 2" dù bản đồ thấy cả hai).
 *   • Mốc của một kết quả = đoạn trong dòng của nó TRÙNG đúng tên đã tra (bản đồ hay trả cửa hàng / trường học NẰM TRONG khu: "Children's House
 *     Nursery, Khalifa City A, …" → mốc "Khalifa City A"); không đoạn nào trùng thì mốc là tên nơi đó ("Camila 1" → "Camila Street").
 *   • Cùng mốc + cùng tỉnh = một nơi (đoạn đường cắt khúc, nhiều điểm trong một khu).
 *   • Mốc này nằm trong dòng của nơi kia, cùng tỉnh = một nơi ("Khalifa City" trong "Khalifa City A, …, Khalifa City, Abu Dhabi"); giữ dòng sâu hơn.
 * Dòng trả về bắt đầu từ mốc (bỏ tên cửa hàng đứng trước).
 */
export function distinctPlaces(results: LookupResult[]): LookupHit[] {
    type G = { hit: LookupHit; anchor: string; region: string; parts: string[] };
    const groups: G[] = [];
    // Tên đầy đủ khớp ĐÚNG một nơi thì bỏ kết quả của tên cắt ngắn hơn nó (khách gõ "Camelia 1", AI tra thêm "Camelia" → bản đồ ra Camelia 2,
    // Camelia I… — không phải nơi khách nói; chạy thử 25/12/2026).
    const exact = new Set(results.filter((r) => !r.error && r.hits.some((h) => h.place.split(",").some((x) => low(x) === low(r.query)))).map((r) => low(r.query)));
    const shorter = (q: string) => [...exact].some((e) => e !== q && e.startsWith(`${q} `));
    for (const r of results) {
        if (r.error) continue;
        const q = low(r.query);
        if (shorter(q)) continue;
        for (const h of r.hits) {
            const all = h.place.split(",").map((x) => x.trim()).filter(Boolean);
            let at = all.findIndex((x) => low(x) === q);
            // không đoạn nào trùng hẳn: đoạn là phần đầu nguyên chữ của tên đã tra hoặc ngược lại ("Khalifa City" ↔ "Khalifa City A"), dài nhất
            if (at < 0) {
                const pre = (a: string, b: string) => a.length >= 4 && b.startsWith(a) && (b.length === a.length || b[a.length] === " ");
                let best = -1;
                all.forEach((x, i) => { const v = low(x); if ((pre(v, q) || pre(q, v)) && (best < 0 || v.length > low(all[best]).length)) best = i; });
                at = best;
            }
            if (at < 0) at = Math.max(0, all.findIndex((x) => low(x) === low(h.name)));
            const chain = all.slice(at);
            const g: G = { hit: { ...h, name: chain[0] || h.name, place: chain.join(", ") || h.place }, anchor: low(chain[0] || h.name), region: low(h.region || ""), parts: chain.map(low) };
            const i = groups.findIndex((x) => (!x.region || !g.region || x.region === g.region)
                && (x.anchor === g.anchor || x.parts.includes(g.anchor) || g.parts.includes(x.anchor)));
            if (i < 0) groups.push(g);
            else if (g.parts.includes(groups[i].anchor) && g.anchor !== groups[i].anchor) groups[i] = g;
        }
    }
    return groups.map((g) => g.hit);
}

/** Khối <address_lookup> cho lời nhắc AI: mỗi tên đã tra + các nơi bản đồ tìm được (hoặc "không thấy" / "tra không được"), rồi máy kết luận MỘT nơi / NHIỀU nơi. */
export function renderLookup(results: LookupResult[]): string {
    if (!results.length) return "(nothing was looked up)\n→ The map could not be checked.";
    const lines = results.map((r) => {
        const head = `Looked up "${r.query}":`;
        if (r.error) return `${head} the map could not be reached — treat as no result.`;
        if (!r.hits.length) return `${head} no place with this name.`;
        return `${head}\n${r.hits.map((h, i) => `  ${i + 1}. ${h.place}${h.kind ? ` (${h.kind})` : ""}`).join("\n")}`;
    });
    const places = distinctPlaces(results);
    if (places.length === 1) lines.push(`→ All results are ONE place: ${places[0].place}.`);
    else if (places.length > 1 && places.length <= 3) {
        lines.push(`→ These are ${places.length} DIFFERENT places:\n${places.map((h, i) => `  ${String.fromCharCode(65 + i)}. ${h.place}`).join("\n")}\n`
            + "You cannot know which one the customer means: name each of them shortly and ask which one it is. Do not pick one yourself, do not write \"address_guess\".");
    } else if (places.length > 3) {
        lines.push(`→ ${places.length} DIFFERENT places have these names — too many to list: ask the customer for the area and city / emirate, do not guess. Do not write "address_guess".`);
    } else if (results.some((r) => r.error)) {
        lines.push("→ The map could not be checked.");
    } else {
        lines.push("→ Nothing found: the map knows none of these names.");
    }
    return lines.join("\n");
}

/** Tóm tắt cho nhật ký lượt (tiếng Việt). */
export function lookupSummary(results: LookupResult[]): string {
    return results.map((r) => `"${r.query}" → ${r.error ? `lỗi: ${r.error}` : r.hits.length ? r.hits.map((h) => h.place).join(" · ") : "không thấy"}`).join(" | ") || "không tra tên nào";
}

const MAX_CACHE = 500;

/**
 * Cổng tra thật: gọi lần lượt, giãn `min_gap_ms` giữa hai lần gọi (chung cả tiến trình), nhớ kết quả `cache_hours`. Không bao giờ ném lỗi —
 * lỗi mạng / dịch vụ từ chối thành `error` của tên đó (không nhớ lỗi). `userAgent`: tên chung của ứng dụng, không kèm thông tin riêng.
 */
export function createAddressLookup(o: {
    fetch: FetchLike; settings: () => AddressLookupSettings; userAgent: string;
    now?: () => number; sleep?: (ms: number) => Promise<void>;
}): AddressLookupPort {
    const now = o.now || Date.now;
    const sleep = o.sleep || ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    const cache = new Map<string, { at: number; hits: LookupHit[] }>();
    let lastCall = 0;
    let chain: Promise<unknown> = Promise.resolve();

    async function one(S: AddressLookupSettings, country: string, query: string): Promise<LookupResult> {
        const key = `${country.toLowerCase()}|${query.toLowerCase()}`;
        const hit = cache.get(key);
        if (hit && now() - hit.at < S.cache_hours * 3600_000) return { query, hits: hit.hits };
        const wait = lastCall + S.min_gap_ms - now();
        if (wait > 0) await sleep(wait);
        lastCall = now();
        try {
            const res = await o.fetch(lookupUrl(S.url, query, country, S.max_results), {
                headers: { "User-Agent": o.userAgent, Accept: "application/json" },
                signal: AbortSignal.timeout(S.timeout_seconds * 1000), cache: "no-store",
            } as RequestInit);
            if (!res.ok) return { query, hits: [], error: `HTTP ${res.status}` };
            const hits = parseLookupHits(await res.json().catch(() => null), S.max_results);
            if (cache.size >= MAX_CACHE) cache.clear();
            cache.set(key, { at: now(), hits });
            return { query, hits };
        } catch (e) {
            return { query, hits: [], error: (e instanceof Error ? e.message : String(e)).slice(0, 120) };
        }
    }

    return {
        search(country, queries) {
            const S = o.settings();
            const list = S.enabled && S.url && /^[a-z]{2}$/i.test(country) ? lookupQueries(queries, S.max_queries) : [];
            // Xếp hàng chung: hai hội thoại cùng tra không gọi dịch vụ dồn dập.
            const run = chain.then(async () => {
                const out: LookupResult[] = [];
                for (const q of list) out.push(await one(S, country, q));
                return out;
            });
            chain = run.catch(() => undefined);
            return run;
        },
    };
}
