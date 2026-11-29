// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — TRA MÃ BƯU CHÍNH TỪ ĐỊA CHỈ (THUẦN, có test). 29/11/2026, user: "có địa chỉ thì tự tra mã bưu chính chứ người mua
// nhiều khi không biết mã bưu chính bao nhiêu". Dữ liệu: file chính thức của Japan Post (KEN_ALL_ROME: mã · tỉnh / thành phố / khu
// bằng chữ Nhật + chữ Latin). File này: đọc file (zip một tệp, CSV), chuẩn hoá chữ Latin kiểu Nhật, KHỚP địa chỉ khách gõ với một
// dòng (khu) → mã, và lời khuyên cho luồng lên đơn (điền mã / hỏi lại khách đúng chỗ). Phần chạy (tải, kho) ở postal-store.ts.
//
// Khớp (trong một tỉnh):
//   • Thành phố / quận / thị trấn: khớp theo từ chữ Latin (bỏ shi / ku / gun / cho…; "Chuo" = "CHUUOU", "Gunma" = "GUMMA") hoặc
//     theo chuỗi chữ Nhật. Khu (町名): từ / cụm từ liền nhau của khách ghép lại ("Nishi Shinjuku" = "NISHISHINJUKU").
//   • Một từ khách gõ không được dùng HAI lần: "Shinjuku-ku 1-2-3" (không nói khu) không tự thành khu "Shinjuku" → hỏi lại.
//   • Gõ sai nhẹ ("Kuwabata" ≈ "KUWAHATA") → đề xuất tên đúng + mã, hỏi khách xác nhận.
//   • Nhiều khu / nhiều mã cùng khớp → liệt kê cho khách chọn. Không thấy khu → hỏi tên khu (không bắt khách nhớ mã).
// ═══════════════════════════════════════════════════════════════════
import { inflateRawSync } from "zlib";
import type { OrderAddress } from "./order-rules";

export type PostalRow = { code: string; prefJa: string; cityJa: string; townJa: string; prefEn: string; cityEn: string; townEn: string };

// ─── Đọc file ──────────────────────────────────────────────────────

/** Giải nén tệp ĐẦU TIÊN của một file zip (deflate / không nén) — đủ cho file dữ liệu bưu chính, không cần thư viện. */
export function unzipFirst(buf: Uint8Array): Uint8Array {
    const b = Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
    let eocd = -1;
    for (let i = b.length - 22; i >= Math.max(0, b.length - 66_000); i--) if (b.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error("không phải file zip");
    const cd = b.readUInt32LE(eocd + 16);
    if (cd + 46 > b.length || b.readUInt32LE(cd) !== 0x02014b50) throw new Error("file zip hỏng (mục lục)");
    const method = b.readUInt16LE(cd + 10), compressed = b.readUInt32LE(cd + 20), size = b.readUInt32LE(cd + 24), local = b.readUInt32LE(cd + 42);
    if (local + 30 > b.length || b.readUInt32LE(local) !== 0x04034b50) throw new Error("file zip hỏng (tệp)");
    const start = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28);
    const data = b.subarray(start, start + compressed);
    if (data.length !== compressed) throw new Error("file zip bị cắt");
    if (method === 0) return data;
    if (method !== 8) throw new Error(`kiểu nén zip ${method} chưa hỗ trợ`);
    const out = inflateRawSync(data, { maxOutputLength: 200 * 1024 * 1024 });
    if (size && out.length !== size) throw new Error("giải nén ra sai kích thước");
    return out;
}

/** File KEN_ALL_ROME của Japan Post (đã giải mã chữ): "mã","tỉnh","thành phố","khu","TỈNH","THÀNH PHỐ","KHU". Dòng sai dạng bị bỏ. */
export function parseJpRome(text: string): PostalRow[] {
    const out: PostalRow[] = [];
    for (const line of text.split(/\r?\n/)) {
        const t = line.trim();
        if (!t.startsWith('"') || !t.endsWith('"')) continue;
        const f = t.slice(1, -1).split('","');
        if (f.length !== 7 || !/^\d{7}$/.test(f[0])) continue;
        out.push({ code: f[0], prefJa: f[1].trim(), cityJa: f[2].trim(), townJa: f[3].trim(), prefEn: f[4].trim(), cityEn: f[5].trim(), townEn: f[6].trim() });
    }
    return out;
}

// ─── Chuẩn hoá ─────────────────────────────────────────────────────

/** Chữ Latin kiểu Nhật → khoá so: hạ thường, bỏ dấu (ō → o), nguyên âm dài gộp ("CHUUOU" = "Chuo", "OO" = "O"), "m" trước b / p / m = "n". */
export function romajiFold(s: string): string {
    return String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
        .replace(/[^a-z0-9]+/g, " ").trim()
        .replace(/m(?=[bpm])/g, "n").replace(/ou|oo|oh(?![aiueoy])/g, "o").replace(/uu/g, "u");
}

/** Từ chỉ loại đơn vị / từ đệm — không phải tên riêng. */
const ADMIN = new Set(["ken", "fu", "to", "shi", "ku", "gun", "cho", "machi", "mura", "son", "chome", "banchi", "ban", "go", "city", "ward", "town",
    "village", "prefecture", "pref", "district", "county", "japan", "nihon", "nippon", "nhat"]);
/** Đuôi loại đơn vị khách hay viết DÍNH vào tên: "Totsukawamura", "Shibuyaku", "Matsumotoshi". */
const GLUED = ["shi", "ku", "gun", "cho", "machi", "mura", "son"];

/** Khoá tỉnh: "NARA KEN" / "Nara Prefecture" / "nara-ken" → "nara"; "HOKKAIDO" → "hokkaido"; "GUMMA KEN" = "Gunma". */
export function prefKey(s: string): string {
    const t = romajiFold(s).split(" ").filter((w) => w && !ADMIN.has(w));
    const k = t[0] || "";
    return k.length > 4 && /(ken|fu)$/.test(k) && !["hokkaido"].includes(k) ? k.replace(/(ken|fu)$/, "") : k;
}

const hasCjk = (s: string) => /[぀-ヿ㐀-鿿]/.test(s);
const title = (s: string) => s.toLowerCase().replace(/(^|[\s(-])([a-z])/g, (_, a, c) => a + c.toUpperCase());
/** Tên khu chữ Nhật để so: bỏ phần trong ngoặc ("（１～１９丁目）", "（次のビルを除く）") và dấu cách toàn chiều rộng. */
const jaKey = (s: string) => s.replace(/[（(].*$/, "").replace(/[\s　]+/g, "");
/** Dòng "mặc định" của thành phố, không phải một khu: "以下に掲載がない場合", "…の次に番地がくる場合", "…一円". */
const isDefaultRow = (r: PostalRow) => /以下に掲載がない場合|の次に番地がくる場合|一円$/.test(r.townJa);
export const formatPostCode = (code: string) => (/^\d{7}$/.test(code) ? `${code.slice(0, 3)}-${code.slice(3)}` : code);

function distance(a: string, b: string, max: number): number {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
        const cur = [i];
        let best = i;
        for (let j = 1; j <= b.length; j++) {
            cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
            if (cur[j] < best) best = cur[j];
        }
        if (best > max) return max + 1;
        prev = cur;
    }
    return prev[b.length];
}

/** Từ khách gõ (chữ Latin) → danh sách từ tên riêng theo thứ tự: bỏ số, bỏ từ đệm đứng riêng ("ku", "shi", "chome"…). */
const customerTokens = (text: string): string[] => romajiFold(text).split(" ").filter((w) => w && !/^\d/.test(w) && !ADMIN.has(w));
/** Từ tên riêng của tên thành phố trong dữ liệu: "YOSHINO GUN TOTSUKAWA MURA" → [yoshino, totsukawa]. */
const cityTokens = (cityEn: string) => romajiFold(cityEn).split(" ").filter((w) => w && !ADMIN.has(w));
/** Khoá khu trong dữ liệu: "NISHISHINJUKU (TSUGINOBIRUONOZOKU)" → "nishishinjuku"; "SAGA ASAHICHOU" → "sagaasahicho". */
const townKey = (townEn: string) => romajiFold(townEn.replace(/\(.*$/, "")).split(" ").filter((w) => w && !/^\d+$/.test(w)).join("");
const dropSuffix = (k: string) => (k.length > 5 ? k.replace(/(cho|machi)$/, "") : k);

/** Cụm 1–4 từ liền nhau ghép lại. */
function ngrams(tokens: string[]): Set<string> {
    const out = new Set<string>();
    for (let i = 0; i < tokens.length; i++) for (let n = 1; n <= 4 && i + n <= tokens.length; n++) out.add(tokens.slice(i, i + n).join(""));
    return out;
}
/** Từ khách gõ `a` có phải tên `b` trong dữ liệu không: trùng, trùng khi bỏ đuôi viết dính ("shibuyaku" = "shibuya"), hoặc sai một ký tự (tên ≥ 6 chữ). */
const sameToken = (a: string, b: string) => a === b || GLUED.some((g) => a === b + g) || (a.length >= 6 && b.length >= 6 && distance(a, b, 1) <= 1);

export type PostalMatch =
    | { status: "exact" | "confirm"; row: PostalRow }
    | { status: "fuzzy"; row: PostalRow; typed: string }
    | { status: "ambiguous"; rows: PostalRow[] }
    | { status: "no_town"; city: PostalRow }
    | { status: "no_city" };

/**
 * Khớp địa chỉ khách (đã biết tỉnh — `rows` là các dòng của tỉnh đó) với một khu. `text` = các phần địa chỉ khách gõ, KHÔNG gồm tên
 * tỉnh và mã bưu chính.
 */
export function matchPostal(text: string, rows: PostalRow[]): PostalMatch {
    const tokens = customerTokens(text);
    const kanji = hasCjk(text) ? text.replace(/[\s　]+/g, "") : "";
    type Hit = { row: PostalRow; city: number; reuse: boolean; len: number };
    const exact: Hit[] = [];
    const cityRows: { row: PostalRow; city: number; rest: string[] }[] = [];
    for (const row of rows) {
        // ── thành phố ──
        const ct = cityTokens(row.cityEn);
        const used: number[] = [];
        for (const c of ct) { const i = tokens.findIndex((t, j) => !used.includes(j) && sameToken(t, c)); if (i >= 0) used.push(i); }
        let city = ct.length && used.length ? (used.length === ct.length ? 2 : 1) : 0;
        let kanjiRest = kanji;
        if (kanji) {
            const parts = row.cityJa.split(/[\s　]+/).filter(Boolean);
            const last = parts[parts.length - 1] || "";
            if (last && kanji.includes(last)) {
                city = Math.max(city, parts.every((p) => kanji.includes(p)) ? 2 : 1);
                for (const p of parts) kanjiRest = kanjiRest.replace(p, "");
            }
        }
        if (!city) continue;
        if (isDefaultRow(row)) { cityRows.push({ row, city, rest: [] }); continue; }
        // ── khu: không dùng lại từ đã tính cho thành phố ──
        const rest = tokens.filter((_, j) => !used.includes(j));
        cityRows.push({ row, city, rest });
        const key = townKey(row.townEn), ja = jaKey(row.townJa);
        const hitLatin = (set: Set<string>) => !!key && key.length >= 2 && (set.has(key) || set.has(dropSuffix(key)) || [...set].some((g) => dropSuffix(g) === key && g !== key && g.length > 5));
        const inRest = hitLatin(ngrams(rest)) || (!!ja && !!kanjiRest && kanjiRest.includes(ja));
        const inAll = inRest || hitLatin(ngrams(tokens)) || (!!ja && !!kanji && kanji.includes(ja));
        if (inAll) exact.push({ row, city, reuse: !inRest, len: Math.max(key.length, ja.length * 3) });
    }
    if (exact.length) {
        // Ưu tiên: không dùng lại từ của thành phố → khớp đủ tên thành phố → tên khu dài nhất ("Nishi-Shinjuku" hơn "Shinjuku").
        const rank = (h: Hit) => (h.reuse ? 0 : 1000) + h.city * 100 + Math.min(h.len, 99);
        const top = Math.max(...exact.map(rank));
        const best = exact.filter((h) => rank(h) === top);
        const codes = [...new Set(best.map((h) => h.row.code))];
        if (codes.length === 1) return { status: best[0].reuse ? "confirm" : "exact", row: best[0].row };
        return { status: "ambiguous", rows: uniqueRows(best.map((h) => h.row)).slice(0, 6) };
    }
    if (!cityRows.length) return { status: "no_city" };
    // ── gõ sai nhẹ tên khu: chỉ trong thành phố khớp tốt nhất ──
    const topCity = Math.max(...cityRows.map((c) => c.city));
    let bestD = 99;
    let fuzzy: { row: PostalRow; typed: string }[] = [];
    for (const c of cityRows) {
        if (c.city !== topCity || isDefaultRow(c.row)) continue;
        const key = townKey(c.row.townEn);
        if (key.length < 5) continue;
        const max = key.length >= 8 ? 2 : 1;
        for (const g of ngrams(c.rest)) {
            if (g.length < 4) continue;
            const d = distance(g, key, max);
            if (d > max) continue;
            if (d < bestD) { bestD = d; fuzzy = []; }
            if (d === bestD) fuzzy.push({ row: c.row, typed: g });
        }
    }
    if (fuzzy.length && new Set(fuzzy.map((f) => townKey(f.row.townEn))).size === 1 && new Set(fuzzy.map((f) => f.row.code)).size === 1) {
        return { status: "fuzzy", row: fuzzy[0].row, typed: fuzzy[0].typed };
    }
    if (fuzzy.length) return { status: "ambiguous", rows: uniqueRows(fuzzy.map((f) => f.row)).slice(0, 6) };
    return { status: "no_town", city: cityRows.find((c) => c.city === topCity)!.row };
}

function uniqueRows(rows: PostalRow[]): PostalRow[] {
    return [...new Map(rows.map((r) => [`${r.code}|${r.townJa}`, r])).values()];
}

// ─── Lời khuyên cho luồng lên đơn ──────────────────────────────────

export type PostalAdvice = {
    /** Có dữ liệu bưu chính của nước này — false thì luồng lên đơn hỏi mã bưu chính như cũ. */
    available: boolean;
    /** Mã tra được từ địa chỉ (đã định dạng) — đặt vào đơn khi khách chưa đưa mã. */
    code?: string;
    /** Điều cần hỏi lại khách (tiếng Anh — AI hỏi bằng ngôn ngữ khách) + khoá để mỗi điều chỉ hỏi MỘT lần. */
    question?: { key: string; text: string };
    /** Tỉnh / thành phố suy từ mã bưu chính khách đưa (khi khách chưa nói). */
    fill?: Partial<OrderAddress>;
};

const prefName = (r: PostalRow) => title(r.prefEn.replace(/\s+(KEN|FU|TO)$/, ""));
const townName = (r: PostalRow) => title(r.townEn.replace(/\s*\(.*$/, ""));
const cityJaName = (r: PostalRow) => r.cityJa.replace(/[\s\u3000]+/g, "");
const place = (r: PostalRow, town = true) => `${title(r.cityEn)}${town && !isDefaultRow(r) ? `, ${townName(r)}` : ""} (${cityJaName(r)}${town && !isDefaultRow(r) ? jaKey(r.townJa) : ""})`;

/**
 * `address`: địa chỉ trong đơn nháp. `prefRows`: các dòng của tỉnh khách nói (rỗng = chưa biết tỉnh). `codeRows`: các dòng có mã bưu
 * chính khách ĐƯA (null = khách không đưa mã). Mã do máy tra lần trước phải bỏ khỏi `address.post_code` trước khi gọi.
 */
export function advisePostal(address: OrderAddress, prefRows: PostalRow[], codeRows: PostalRow[] | null): PostalAdvice {
    const typed = String(address.post_code || "").replace(/\D/g, "");
    const text = [address.city, address.district, address.ward, address.street, address.building].filter(Boolean).join(" ");
    const pref = prefKey(address.province_en || address.province || "");
    // ── khách đưa mã: soát mã có thật không, có đúng tỉnh / thành phố không; thiếu tỉnh / thành phố thì điền từ mã ──
    if (typed && codeRows) {
        if (!codeRows.length) {
            const m = prefRows.length && text ? matchPostal(text, prefRows) : null;
            const hint = m && (m.status === "exact" || m.status === "confirm" || m.status === "fuzzy") ? ` From the address it looks like ${place(m.row)}, postal code ${formatPostCode(m.row.code)} — ask if that is right.` : "";
            return { available: true, question: { key: `code_unknown:${typed}`,
                text: `the postal code ${formatPostCode(typed)} is not in the post office's list — ask the customer to re-check it (if they are not sure, they can leave it out).${hint}` } };
        }
        const first = codeRows[0];
        const samePref = !pref || codeRows.some((r) => prefKey(r.prefEn) === pref || r.prefJa === address.province);
        const cityGiven = !!(address.city || address.district || address.ward);
        const m = cityGiven ? matchPostal(text, codeRows) : null;
        if (!samePref || (m && m.status === "no_city")) {
            return { available: true, question: { key: `code_mismatch:${typed}`,
                text: `the postal code ${formatPostCode(typed)} belongs to ${prefName(first)} — ${place(first)}, but the address says "${[address.province, address.city].filter(Boolean).join(", ")}" — ask which one is right` } };
        }
        const fill: Partial<OrderAddress> = {};
        const oneCity = new Set(codeRows.map((r) => `${r.prefJa}|${r.cityJa}`)).size === 1;
        if (oneCity) {
            const ja = hasCjk([address.province, address.city, address.street].filter(Boolean).join(""));
            if (!address.province) { fill.province = ja ? first.prefJa : prefName(first); fill.province_en = prefName(first); }
            if (!address.city) fill.city = ja ? cityJaName(first) : title(first.cityEn);
            // Mã chỉ thuộc MỘT khu mà khách chưa nói thành phố / khu nào → điền luôn tên khu.
            if (codeRows.length === 1 && !isDefaultRow(first) && !address.city && !address.ward && !address.district) {
                fill.ward = ja ? jaKey(first.townJa) : townName(first);
            }
        }
        return { available: true, ...(Object.keys(fill).length ? { fill } : {}) };
    }
    // ── khách chưa đưa mã: tra từ địa chỉ ──
    if (!pref && !address.province) return { available: true };
    if (!prefRows.length || !text) return { available: true };
    const m = matchPostal(text, prefRows);
    if (m.status === "exact") return { available: true, code: formatPostCode(m.row.code) };
    // Tên khu trùng tên thành phố khách gõ ("Shibuya-ku" → khu "Shibuya"?) — chưa chắc: hỏi, CHƯA điền mã.
    if (m.status === "confirm") {
        return { available: true, question: { key: `confirm:${m.row.code}`,
            text: `the town / area name is not clear — ask if the address is in ${place(m.row)}, postal code ${formatPostCode(m.row.code)}; if not, ask for the town / area name` } };
    }
    if (m.status === "fuzzy") {
        return { available: true, code: formatPostCode(m.row.code), question: { key: `fuzzy:${m.row.code}`,
            text: `the area "${m.typed}" is not in the post office's list for ${title(m.row.cityEn)}; the closest official name is ${place(m.row)}, postal code ${formatPostCode(m.row.code)} — ask if that is what they mean` } };
    }
    if (m.status === "ambiguous") {
        return { available: true, question: { key: `ambiguous:${m.rows.map((r) => r.code).sort().join(",")}`,
            text: `several areas match the address: ${m.rows.map((r) => `${place(r)}${r.townJa.match(/[（(].*$/)?.[0] || ""} = ${formatPostCode(r.code)}`).join("; ")} — ask which one is theirs` } };
    }
    if (m.status === "no_town") {
        return { available: true, question: { key: `no_town:${prefKey(m.city.prefEn)}:${romajiFold(m.city.cityEn)}`,
            text: `could not find the town / area name inside ${place(m.city, false)} from what the customer wrote — ask for the town / area name (町名), or the postal code if they happen to know it` } };
    }
    return { available: true, question: { key: `no_city:${pref}`,
        text: `could not find that city / ward / town in ${prefName(prefRows[0])} — ask the customer to re-check the city / ward / town name (or give the postal code if they happen to know it)` } };
}
