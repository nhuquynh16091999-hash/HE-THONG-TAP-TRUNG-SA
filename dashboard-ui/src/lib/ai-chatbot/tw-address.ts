// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — KIỂM TRA ĐỊA CHỈ ĐÀI LOAN bằng danh sách hành chính chính thức, KHÔNG gọi mạng (31/12/2026 — Tuân: "muốn thêm chức năng
// check địa chỉ như bên UAE" · "mình có thể tải toàn bộ dữ liệu hành chính về db rồi check mà" · "chứ cần gì phải check onl").
//
// Nguồn: file 縣市鄉鎮中英對照 của bưu điện Đài Loan (Chunghwa Post, County_h_10906.xml — 368 quận / huyện / thị: mã bưu chính 3 số +
// tên chữ Hán + tên tiếng Anh chính thức). postal-store.ts tải về bảng postal_codes (country TW); file này THUẦN (có test): đọc file, khớp
// địa chỉ khách gõ (chữ Hán phồn / giản thể, tiếng Anh pinyin, phiên âm kiểu cũ "Wantan Shiang Pingtung Hsien") với quận / huyện → kết quả
// cùng khuôn với tra bản đồ (address-lookup.ts → LookupResult): router đưa AI đọc lại địa chỉ và HỎI KHÁCH xác nhận như UAE.
//
// Khớp:
//   • Chữ Hán: tên đủ ("中壢區", "新竹縣") ở bất kỳ đâu; tên bỏ đuôi ("中壢", "桃園") chỉ khi đứng trước chữ không phải Hán — "中正路" không
//     phải "中正區". Tên nằm TRONG một tên dài hơn đã khớp thì bỏ ("南區" trong "安南區").
//   • Chữ Latin: một đến ba từ liền nhau ghép lại = tên ("Lu Zhu" = "Luzhu", "Chang Hua" = "Changhua"); từ đứng sau cho biết loại (Dist. /
//     Township / City / County / Hsien…); tên đứng trước Rd / St / Lane… là tên đường, không tính. Không khớp đúng thì khớp lỏng phiên âm kiểu
//     cũ (Wade-Giles: t ≈ d, k ≈ g, p ≈ b, hs ≈ x, ch ≈ zh / j / q, ung ≈ ong) — chỉ để HỎI khách xác nhận, không tự điền.
//   • Một quận trùng tên nhiều nơi ("信義區" — Đài Bắc / Cơ Long) → lọc theo thành phố khách ghi, rồi theo mã bưu chính 3 số khách ghi; còn
//     nhiều nơi thì liệt kê để AI hỏi khách chọn. Chỉ có thành phố → báo thiếu quận / huyện.
// ═══════════════════════════════════════════════════════════════════
import type { LookupHit, LookupResult } from "./address-lookup";

export type TwDistrict = { zip: string; city: string; district: string; cityEn: string; districtEn: string };

/** File County_h_10906.xml: mỗi dòng <欄位1>mã 3 số</欄位1><欄位2>縣市鄉鎮</欄位2><欄位3>District, City</欄位3>. Dòng sai dạng (đảo xa) bỏ. */
export function parseTwCounty(xml: string): TwDistrict[] {
    const out: TwDistrict[] = [];
    const re = /<欄位1>\s*(\d{3})\s*<\/欄位1>\s*<欄位2>([^<]+)<\/欄位2>\s*<欄位3>([^<]+)<\/欄位3>/g;
    for (const m of String(xml || "").matchAll(re)) {
        const zh = m[2].trim().replace(/台/g, "臺"), en = m[3].trim().split(",").map((x) => x.trim());
        const city = zh.slice(0, 3), district = zh.slice(3);
        if (en.length !== 2 || !/[市縣]$/.test(city) || !/^\p{Script=Han}{2,4}$/u.test(district) || !/[區鄉鎮市]$/.test(district)) continue;
        out.push({ zip: m[1], city, district, cityEn: en[1], districtEn: en[0] });
    }
    return out;
}

// ─── Chuẩn hoá ─────────────────────────────────────────────────────

/** Chữ giản thể hay gặp trong tên tỉnh / quận Đài → phồn thể; "台" → "臺" (cách viết chính thức trong file bưu điện). */
const SIMPLIFIED: Record<string, string> = {
    台: "臺", 区: "區", 县: "縣", 乡: "鄉", 镇: "鎮", 园: "園", 东: "東", 义: "義", 兰: "蘭", 莲: "蓮", 云: "雲", 门: "門", 连: "連",
    湾: "灣", 丰: "豐", 杨: "楊", 罗: "羅", 万: "萬", 龙: "龍", 凤: "鳳", 树: "樹", 庄: "莊", 头: "頭", 桥: "橋", 芦: "蘆", 坜: "壢",
    线: "線", 汤: "湯", 宁: "寧", 关: "關", 将: "將", 阳: "陽", 钓: "釣", 鱼: "魚", 乌: "烏", 岛: "島",
};
export function hanFold(s: string): string {
    return String(s || "").normalize("NFKC").replace(/\p{Script=Han}/gu, (c) => SIMPLIFIED[c] || c);
}

/** Chữ Latin → các từ: bỏ dấu, hạ thường, bỏ nháy ("Da’an" = "Daan"), mọi ký tự khác thành dấu cách. */
export function latinTokens(s: string): string[] {
    return String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
        .replace(/[’'`ʼ]/g, "").replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
}

/** Khoá tên tiếng Anh: "Zhongzheng Dist." → "zhongzheng", "New Taipei City" → "newtaipei", "Da’an Dist." → "daan". */
export function twKey(en: string): string {
    return latinTokens(en).filter((w) => !SUFFIX_WORDS.has(w)).join("");
}

/**
 * Khớp lỏng các lối phiên âm (Wade-Giles / bưu chính cũ / Tongyong) với pinyin chính thức: "Wantan" ≈ "Wandan", "Kaohsiung" ≈ "Gaoxiong",
 * "Panchiao" ≈ "Banciao" ≈ "Banqiao", "Jhongli" ≈ "Zhongli", "Sinjhuang" ≈ "Xinzhuang".
 */
export function looseKey(k: string): string {
    return k.replace(/jh|zh|ch|tz|ts/g, "z").replace(/hs|sh/g, "s").replace(/[jqc]/g, "z").replace(/x/g, "s")
        .replace(/k/g, "g").replace(/t/g, "d").replace(/p/g, "b").replace(/ung/g, "ong").replace(/ieh/g, "ie").replace(/ien/g, "ian")
        .replace(/h(?![aeiou])/g, "");
}

const DIST_WORDS = new Set(["dist", "district", "qu", "chu", "chiu"]);
const TOWNSHIP_WORDS = new Set(["township", "town", "shiang", "hsiang", "xiang", "siang", "zhen", "chen", "jhen"]);
const CITY_WORDS = new Set(["city", "shi", "shih"]);
const COUNTY_WORDS = new Set(["county", "hsien", "xian", "sian", "country"]);
const SUFFIX_WORDS = new Set([...DIST_WORDS, ...TOWNSHIP_WORDS, ...CITY_WORDS, ...COUNTY_WORDS, "ship"]);
/** Từ đứng sau tên ĐƯỜNG (tên trùng quận: "Zhongzheng Rd." không phải quận Zhongzheng). */
const ROAD_WORDS = new Set(["rd", "road", "st", "street", "ave", "avenue", "blvd", "boulevard", "ln", "lane", "aly", "alley", "sec", "section",
    "lu", "jie", "expressway", "hwy", "highway", "village", "vil", "li", "tsun", "cun", "market", "station", "park", "bridge", "school"]);
/** Tên quận là từ chỉ hướng ("East Dist." 東區…) — chỉ tính khi có chữ "Dist." đi sau. */
const DIRECTION = new Set(["east", "west", "south", "north", "central"]);
/** Tên thành phố / huyện khách hay viết khác tên chính thức. */
const CITY_ALIASES: Record<string, string[]> = {
    keelung: ["jilong", "chilung"], taipei: ["taibei"], newtaipei: ["xinbei", "hsinpei"], kaohsiung: ["gaoxiong"], taichung: ["taizhong"],
    hsinchu: ["xinzhu"], chiayi: ["jiayi"], changhua: ["zhanghua"], pingtung: ["pingdong"], hualien: ["hualian"], taitung: ["taidong"],
    yilan: ["ilan"], lienchiang: ["lianjiang", "matsu"], kinmen: ["jinmen", "quemoy"], yunlin: [], nantou: [], miaoli: [], penghu: [],
    tainan: [], taoyuan: [],
};

// ─── Khớp ──────────────────────────────────────────────────────────

type Hit = { district?: TwDistrict[]; cities?: string[]; start: number; end: number; loose: boolean; han: boolean };

/** Chọn bỏ các khớp nằm GỌN trong một khớp dài hơn (cùng loại chữ). */
function dropContained(hits: Hit[]): Hit[] {
    const sorted = [...hits].sort((a, b) => (b.end - b.start) - (a.end - a.start));
    const kept: Hit[] = [];
    for (const h of sorted) {
        if (kept.some((k) => k.han === h.han && k.start <= h.start && h.end <= k.end && (k.end - k.start) > (h.end - h.start))) continue;
        kept.push(h);
    }
    return kept;
}

function hanHits(text: string, rows: TwDistrict[]): Hit[] {
    const t = hanFold(text);
    const hits: Hit[] = [];
    const isHan = (c: string | undefined) => !!c && /\p{Script=Han}/u.test(c);
    /** Tên đủ ở bất kỳ đâu; tên bỏ đuôi khi đứng trước chữ không phải Hán, hoặc khi `stemOk(vị trí)` (ghép với tên kề bên). */
    const find = (name: string, stemOk: (at: number, end: number) => boolean, push: (start: number, end: number) => void) => {
        for (let i = t.indexOf(name); i >= 0; i = t.indexOf(name, i + 1)) push(i, i + name.length);
        const stem = name.slice(0, -1);
        if (stem.length < 2) return;
        for (let i = t.indexOf(stem); i >= 0; i = t.indexOf(stem, i + 1)) {
            const end = i + stem.length;
            if (t[end] === name[name.length - 1]) continue;                      // tên đủ — đã tính ở trên
            if (!isHan(t[end]) || stemOk(i, end)) push(i, end);
        }
    };
    const byCity = new Map<string, TwDistrict[]>();
    for (const r of rows) byCity.set(r.city, [...(byCity.get(r.city) || []), r]);
    // "桃園中壢…": tên quận bỏ đuôi đứng ngay sau tên thành phố của nó vẫn tính.
    for (const r of rows) {
        find(r.district, (at) => t.slice(0, at).endsWith(r.city) || t.slice(0, at).endsWith(r.city.slice(0, -1)),
            (start, end) => hits.push({ district: [r], start, end, loose: false, han: true }));
    }
    // "台北信義區…": tên thành phố bỏ đuôi đứng ngay trước một quận của nó vẫn tính.
    for (const [city, ds] of byCity) {
        find(city, (_at, end) => ds.some((d) => t.startsWith(d.district, end) || t.startsWith(d.district.slice(0, -1), end)),
            (start, end) => hits.push({ cities: [city], start, end, loose: false, han: true }));
    }
    return hits;
}

type LatinIndex = { districts: Map<string, TwDistrict[]>; cities: Map<string, string[]>; looseDistricts: Map<string, TwDistrict[]>; looseCities: Map<string, string[]> };
const indexCache = new WeakMap<TwDistrict[], LatinIndex>();

function latinIndex(rows: TwDistrict[]): LatinIndex {
    const hit = indexCache.get(rows);
    if (hit) return hit;
    const add = <T>(m: Map<string, T[]>, k: string, v: T) => { if (!k) return; const a = m.get(k) || []; if (!a.includes(v)) a.push(v); m.set(k, a); };
    const ix: LatinIndex = { districts: new Map(), cities: new Map(), looseDistricts: new Map(), looseCities: new Map() };
    for (const r of rows) {
        const dk = twKey(r.districtEn), ck = twKey(r.cityEn);
        add(ix.districts, dk, r); add(ix.looseDistricts, looseKey(dk), r);
        for (const k of [ck, ...(CITY_ALIASES[ck] || [])]) { add(ix.cities, k, r.city); add(ix.looseCities, looseKey(k), r.city); }
    }
    indexCache.set(rows, ix);
    return ix;
}

function latinHits(text: string, rows: TwDistrict[]): Hit[] {
    const toks = latinTokens(text);
    const ix = latinIndex(rows);
    const byCity = new Map(rows.map((r) => [r.city, r.cityEn]));
    const hits: Hit[] = [];
    for (let i = 0; i < toks.length; i++) {
        if (/^\d/.test(toks[i])) continue;
        for (let n = Math.min(3, toks.length - i); n >= 1; n--) {
            const run = toks.slice(i, i + n);
            // Từ chỉ loại chỉ được nằm GIỮA tên viết rời theo âm tiết ("Chu Pei" = Zhubei), không đứng cuối / một mình.
            if (run.some((w) => /^\d/.test(w) || ROAD_WORDS.has(w)) || SUFFIX_WORDS.has(run[n - 1])) continue;
            const key = run.join("");
            if (key.length < 3) continue;
            const next = toks[i + n] || "";
            if (ROAD_WORDS.has(next)) continue;
            const after = next === "town" && toks[i + n + 1] === "ship" ? "township" : next;
            let loose = false;
            let ds = ix.districts.get(key) || [];
            let cs = ix.cities.get(key) || [];
            if (!ds.length && !cs.length && key.length >= 5) {
                const lk = looseKey(key);
                ds = ix.looseDistricts.get(lk) || [];
                cs = ix.looseCities.get(lk) || [];
                loose = ds.length + cs.length > 0;
            }
            if (DIRECTION.has(key) && !DIST_WORDS.has(after)) ds = [];
            // Từ đứng sau cho biết loại: Dist. / Township → quận; County / Hsien → huyện (cấp tỉnh); City → thành phố hoặc thị trực thuộc huyện.
            if (DIST_WORDS.has(after)) { ds = ds.filter((r) => /Dist\.$/.test(r.districtEn)); cs = []; }
            else if (TOWNSHIP_WORDS.has(after) || after === "township") { ds = ds.filter((r) => /Township$/.test(r.districtEn)); cs = []; }
            else if (COUNTY_WORDS.has(after)) { cs = cs.filter((c) => /County$/.test(byCity.get(c) || "")); ds = []; }
            else if (CITY_WORDS.has(after)) { cs = cs.filter((c) => /City$/.test(byCity.get(c) || "")); ds = ds.filter((r) => /City$/.test(r.districtEn)); }
            // Tên trần trùng cả thành phố lẫn quận ("Taoyuan", "Taitung") → hiểu là thành phố (khách hay ghi tên thành phố); quận còn thiếu.
            else if (cs.length && ds.length) ds = [];
            if (!ds.length && !cs.length) continue;
            if (ds.length) hits.push({ district: ds, start: i, end: i + n, loose, han: false });
            if (cs.length) hits.push({ cities: cs, start: i, end: i + n, loose, han: false });
            break;
        }
    }
    return hits;
}

/** Mã bưu chính 3 số khách ghi (đứng riêng, hoặc đầu mã 5 / 6 số) — để chọn giữa các quận trùng tên. */
function zipTokens(text: string): Set<string> {
    const out = new Set<string>();
    for (const m of String(text || "").normalize("NFKC").matchAll(/(?<!\d)(\d{3})(?:\d{2,3})?(?!\d)/g)) out.add(m[1]);
    return out;
}

export type TwMatch = { kind: "district"; rows: TwDistrict[]; loose: boolean } | { kind: "city"; cities: string[]; loose: boolean } | { kind: "none" };

/**
 * Khớp một đoạn chữ (tên AI xin tra, hoặc cả địa chỉ khách gõ) với danh sách quận / huyện. `context` = chữ khách đã gửi trong hội thoại —
 * chỉ dùng để chọn giữa các quận trùng tên (thành phố / mã bưu chính khách có ghi).
 */
export function matchTwAddress(text: string, rows: TwDistrict[], context = ""): TwMatch {
    const han = dropContained(hanHits(text, rows));
    // "桃園" trần: cùng chỗ khớp cả thành phố (桃園市) lẫn quận (桃園區) → hiểu là thành phố, như chữ Latin.
    const citySpans = new Set(han.filter((h) => h.cities).map((h) => `${h.start}-${h.end}`));
    const hits = [...han.filter((h) => !(h.district && citySpans.has(`${h.start}-${h.end}`))), ...dropContained(latinHits(text, rows))];
    const exactD = hits.filter((h) => h.district && !h.loose), looseD = hits.filter((h) => h.district && h.loose);
    const exactC = hits.filter((h) => h.cities && !h.loose), looseC = hits.filter((h) => h.cities && h.loose);
    const dHits = exactD.length ? exactD : looseD;
    const cHits = exactC.length ? exactC : looseC;
    const cities = new Set(cHits.flatMap((h) => h.cities || []));
    let ds = [...new Map(dHits.flatMap((h) => h.district || []).map((r) => [`${r.city}${r.district}`, r])).values()];
    if (ds.length) {
        const narrow = (keep: (r: TwDistrict) => boolean) => { const x = ds.filter(keep); if (x.length) ds = x; };
        if (cities.size) narrow((r) => cities.has(r.city));
        if (ds.length > 1 && context) {
            const ctx = matchTwCities(context, rows);
            if (ctx.size) narrow((r) => ctx.has(r.city));
        }
        if (ds.length > 1) {
            const zips = zipTokens(`${text}\n${context}`);
            if (zips.size) narrow((r) => zips.has(r.zip));
        }
        return { kind: "district", rows: ds, loose: !exactD.length };
    }
    if (cities.size) return { kind: "city", cities: [...cities], loose: !exactC.length };
    return { kind: "none" };
}

/** Các thành phố / huyện (tên chữ Hán) khớp ĐÚNG trong một đoạn chữ. */
function matchTwCities(text: string, rows: TwDistrict[]): Set<string> {
    const hits = [...dropContained(hanHits(text, rows)), ...dropContained(latinHits(text, rows))].filter((h) => !h.loose);
    return new Set([...hits.flatMap((h) => h.cities || []), ...hits.flatMap((h) => (h.district && h.district.length === 1 ? [h.district[0].city] : []))]);
}

/** Một quận → dòng kết quả cùng khuôn tra bản đồ: "Zhongli Dist., Taoyuan City 320 (桃園市中壢區)". */
export function twHit(r: TwDistrict): LookupHit {
    return { name: r.districtEn, place: `${r.districtEn}, ${r.cityEn} ${r.zip} (${r.city}${r.district})`, region: r.cityEn, kind: "district" };
}

/**
 * Tra các tên AI xin (gộp làm một đoạn — tên quận + tên thành phố khách ghi rời vẫn lọc được nhau) → MỘT kết quả cho router
 * (address-lookup.ts → renderLookup). Chỉ có thành phố → một dòng thành phố kèm "district not given". Khớp lỏng ghi rõ để AI hỏi lại khách.
 */
export function twLookup(queries: string[], rows: TwDistrict[], context = ""): LookupResult[] {
    const q = queries.map((x) => String(x || "").trim()).filter(Boolean);
    if (!q.length) return [];
    const query = q.join(" · ");
    if (!rows.length) return [{ query, hits: [], error: "chưa nạp danh sách quận / huyện Đài Loan" }];
    const m = matchTwAddress(q.join(" , "), rows, context);
    const by = new Map(rows.map((r) => [r.city, r.cityEn]));
    const note = m.kind !== "none" && m.loose ? " — spelled differently by the customer, ask them to confirm" : "";
    if (m.kind === "district") return [{ query, hits: m.rows.map((r) => { const h = twHit(r); return { ...h, place: h.place + note }; }) }];
    if (m.kind === "city") {
        return [{ query, hits: m.cities.map((c) => ({ name: by.get(c) || c, place: `${by.get(c) || c} (${c}) — city / county only, the district / township is not given${note}`, region: by.get(c) || c, kind: "city" })) }];
    }
    return [{ query, hits: [] }];
}
