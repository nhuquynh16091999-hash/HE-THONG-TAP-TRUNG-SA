// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — ĐIỀN ĐỊA CHỈ vào đơn POS tạo từ chat (22/12/2026 — Tuân: "khi có sđt thì pos tự tạo đơn mới luôn nhưng chưa đủ thông tin,
// AI có thể update đủ thông tin k (không cần sản phẩm nhé)" → "làm luôn tự động"). File THUẦN (có test); phần chạy: pos-fill-run.ts.
//
// Khách gõ SĐT trong chat → POS tự tạo đơn "Mới" chỉ có tên Facebook + SĐT (địa chỉ trống, chưa có hàng, COD 0). Vòng quét đọc hội thoại
// của đơn, AI tách địa chỉ (cùng lời nhắc với AI lên đơn — order-prompts.ts), máy tra mã vùng POS, ghi vào đơn: người nhận + địa chỉ +
// tỉnh / quận / khu + ghi chú (khuôn Sale vẫn ghi: "Villa 33, Street 29, Manazef, Al Ain, Abu Dhabi, United Arab Emirates").
// KHÔNG đụng sản phẩm, tiền, trạng thái. Chỉ đơn còn "Mới", chưa có hàng, chưa có địa chỉ, có mã hội thoại của page đang bật.
// Thiếu phần bắt buộc / AI còn nghi / không khớp tỉnh → để nguyên cho Sale, vòng sau xét lại khi khách nhắn thêm.
// ═══════════════════════════════════════════════════════════════════
import type { OrderAddress, CountryRule } from "./order-rules";
import { normalizeText, redactPii, truncate } from "./text";

type Raw = Record<string, any>;
const HOUR = 3_600_000;

export type PosFillSettings = {
    /** Bật ở page này + chế độ: shadow = chỉ ghi nhật ký điều sẽ ghi; live = ghi vào đơn POS. Đặt THEO PAGE (Cài đặt theo page). */
    enabled: boolean;
    mode: "shadow" | "live";
    /** Mỗi bấy nhiêu phút quét đơn "Mới" của các page đang bật. */
    scan_minutes: number;
    /** Đơn tạo quá chừng này giờ mà chưa điền được → thôi (Sale đã bỏ / tự làm). */
    max_age_hours: number;
    /** Đơn chưa điền được (thiếu địa chỉ): đọc lại hội thoại sau chừng này phút. */
    recheck_minutes: number;
    /** Mỗi vòng đọc tối đa bấy nhiêu hội thoại (Pancake 429 khi đọc dồn — job trả lời khách dùng chung giới hạn). */
    max_reads_per_scan: number;
    /** Tên nước viết cuối dòng địa chỉ như Sale ghi ("United Arab Emirates"), theo mã shop. Không khai = không thêm. */
    country_names: Record<string, string>;
};

export const DEFAULT_POS_FILL: PosFillSettings = {
    enabled: false, mode: "shadow", scan_minutes: 3, max_age_hours: 48, recheck_minutes: 10, max_reads_per_scan: 20, country_names: {},
};

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const NUMS: Record<string, [number, number]> = { scan_minutes: [1, 60], max_age_hours: [1, 168], recheck_minutes: [2, 240], max_reads_per_scan: [1, 200] };

/** Đọc khối `pos_fill` (config / phần riêng page). Giá trị lạ → `fallback`; `errors` chỉ ghi khi truyền vào. */
export function parsePosFill(v: unknown, fallback: PosFillSettings = DEFAULT_POS_FILL, errors?: string[]): PosFillSettings {
    if (!isObj(v)) return fallback;
    const out: PosFillSettings = { ...fallback };
    if (typeof v.enabled === "boolean") out.enabled = v.enabled;
    if (v.mode !== undefined) {
        if (v.mode === "shadow" || v.mode === "live") out.mode = v.mode; else errors?.push("pos_fill.mode: shadow hoặc live");
    }
    for (const [k, [lo, hi]] of Object.entries(NUMS)) {
        if (v[k] === undefined || v[k] === null || v[k] === "") continue;
        const n = Number(v[k]);
        if (Number.isInteger(n) && n >= lo && n <= hi) (out as Record<string, unknown>)[k] = n;
        else errors?.push(`pos_fill.${k}: số nguyên ${lo}–${hi}`);
    }
    if (isObj(v.country_names)) {
        out.country_names = Object.fromEntries(Object.entries(v.country_names)
            .filter(([k, x]) => !k.startsWith("_") && typeof x === "string" && x.trim() && x.length <= 60).map(([k, x]) => [k, String(x).trim()]));
    }
    return out;
}

// ─── Đơn nào điền được ─────────────────────────────────────────────

/** Đơn POS → phần vòng quét cần (đọc một chỗ, không rải `raw.x` khắp nơi). */
export type FillOrder = {
    id: string; status: number; pageId: string | null; conversationId: string | null; insertedAt: number; updatedAt: string;
    items: number; address: string; provinceId: string | null; note: string; shipping: Raw; billName: string;
};

/** Giờ POS (UTC, không ghi múi: "2026-12-22T11:04:53.392980") → epoch ms. */
export function posTime(s: unknown): number {
    const t = String(s || "");
    if (!t) return 0;
    const ms = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(t) ? t : `${t.replace(/(\.\d{3})\d+/, "$1")}Z`);
    return Number.isFinite(ms) ? ms : 0;
}

export function toFillOrder(o: Raw): FillOrder {
    const sa = isObj(o?.shipping_address) ? o.shipping_address as Raw : {};
    return {
        id: String(o?.id ?? ""), status: Number(o?.status), pageId: o?.page_id ? String(o.page_id) : null,
        conversationId: o?.conversation_id ? String(o.conversation_id) : null, insertedAt: posTime(o?.inserted_at), updatedAt: String(o?.updated_at || ""),
        items: Array.isArray(o?.items) ? o.items.length : 0, address: String(sa.address || "").trim(), provinceId: sa.province_id ? String(sa.province_id) : null,
        note: String(o?.note || "").trim(), shipping: sa, billName: String(o?.bill_full_name || ""),
    };
}

/** Lý do KHÔNG điền đơn này (null = điền được). Đơn của page khác / không có mã hội thoại thì trả "" (không phải việc của vòng này, không ghi sổ). */
export function fillSkip(o: FillOrder, pageId: string, now: number, maxAgeHours: number): string | null {
    if (o.pageId !== pageId || !o.conversationId) return "";
    if (o.status !== 0) return "đơn không còn ở trạng thái Mới";
    if (o.items > 0 || o.address || o.provinceId) return "Sale đã điền đơn này";
    if (!o.insertedAt || now - o.insertedAt > maxAgeHours * HOUR) return `đơn tạo quá ${maxAgeHours} giờ`;
    return null;
}

// ─── Địa chỉ ───────────────────────────────────────────────────────

/** Phần bắt buộc của nước còn thiếu (theo `order_countries[*].required`, bỏ mã bưu chính — nước tra được thì máy tra). */
export function missingParts(a: OrderAddress | null, rule: CountryRule): string[] {
    const has = (x: unknown) => !!String(x || "").trim();
    // Tỉnh: chữ khách ghi, hoặc tên tiếng Anh (tỉnh máy suy — withProvinceGuess).
    return rule.required.filter((k) => k !== "post_code" && !has(a?.[k]) && !(k === "province" && has(a?.province_en)));
}

/**
 * Khách KHÔNG ghi tỉnh mà AI suy được tỉnh từ khu (nước bật `order_countries[*].infer_province` — 24/12/2026, đơn #774 "Mudon Al Ramin 6/villa
 * 288" → Dubai) → địa chỉ thêm `province_en` = tỉnh suy để tra mã vùng POS + dựng dòng địa chỉ; `province` vẫn trống (đó là chữ khách).
 * Trả tỉnh đã suy để nhật ký ghi cho Sale soát. Khách đã ghi tỉnh / nước không bật / AI không chắc → giữ nguyên, `guessed` null.
 */
export function withProvinceGuess(a: OrderAddress | null, guess: string | null | undefined, rule: CountryRule): { address: OrderAddress | null; guessed: string | null } {
    const g = String(guess || "").trim();
    if (!rule.infer_province || !g || !a || String(a.province || "").trim() || String(a.province_en || "").trim()) return { address: a, guessed: null };
    return { address: { ...a, province_en: g }, guessed: g };
}

/**
 * Điều AI còn nghi về ĐỊA CHỈ — bỏ ý về SĐT / liên lạc: lời nhắc che SĐT ("[sđt]") nên AI hay ghi "No contact phone number for the driver"
 * (đơn #751, 22/12/2026), mà POS đã có SĐT của đơn.
 */
export function addressDoubts(issues: string[]): string[] {
    return issues.filter((x) => !/\b(phone|contact|whats ?app|mobile|viber|sđt|số điện thoại)\b/i.test(x));
}

/** Dòng địa chỉ như Sale ghi: phần nhỏ → lớn, thêm tỉnh tiếng Anh nếu khách chỉ ghi thành phố ("Al Ain" → "…, Al Ain, Abu Dhabi"), tên nước cuối. */
export function addressLine(a: OrderAddress, provinceName: string | null, countryName: string | null): string {
    const parts = [a.building, a.street, a.ward, a.district, a.city, a.province].map((x) => String(x || "").trim()).filter(Boolean);
    const has = (x: string) => parts.some((p) => normalizeText(p).includes(normalizeText(x)));
    if (provinceName && !has(provinceName)) parts.push(provinceName);
    if (a.post_code) parts.push(String(a.post_code).trim());
    if (countryName && !has(countryName)) parts.push(countryName);
    // Bỏ phần lặp liền nhau (khách ghi "Dubai" ở cả thành phố lẫn tỉnh).
    return parts.filter((p, i) => i === 0 || normalizeText(p) !== normalizeText(parts[i - 1])).join(", ");
}

/** Tên người nhận khách gõ, viết hoa đầu từ khi khách gõ toàn chữ thường ("angela erna jamlani" → "Angela Erna Jamlani"). */
export function tidyName(name: string | null | undefined): string {
    const n = String(name || "").replace(/\s+/g, " ").trim();
    if (!n || n !== n.toLowerCase()) return n;
    return n.replace(/(^|[\s\-'])(\p{L})/gu, (_, sep: string, ch: string) => sep + ch.toUpperCase());
}

/** Tên khách gõ khác tên đang ghi trên đơn (bỏ qua hoa thường, dấu, gạch nối: "Ann-ann Pacaldo" = "Ann Ann Pacaldo") → tên mới; giống → null. */
export function newRecipient(typed: string | null | undefined, current: string): string | null {
    const t = tidyName(typed);
    if (t.length < 2 || t.length > 80) return null;
    const k = (s: string) => normalizeText(s).replace(/[^a-z0-9\p{L}]+/gu, "");
    return k(t) && k(t) !== k(current) ? t : null;
}

// ─── Mã vùng POS ───────────────────────────────────────────────────

/** Tên địa danh để so: bỏ dấu, hoa thường, bỏ chữ loại đơn vị (tỉnh / thành phố / 県 / city / prefecture…). */
export function geoKey(s: string): string {
    return normalizeText(String(s || "").replace(/[都道府県市區区鄉鎮縣]/g, " "))
        .replace(/\b(tinh|thanh pho|tp|quan|huyen|thi xa|thi tran|phuong|xa|prefecture|province|city|county|district|emirate|ken|fu|to)\b/g, " ")
        .replace(/\s+/g, " ").trim();
}

export type GeoRow = { id: string; name: string; name_en?: string | null };
/** Khớp tên trong danh mục: trùng khoá, hoặc một bên chứa bên kia (≥ 4 ký tự) VÀ chỉ một nơi khớp như vậy. */
export function matchGeo(rows: GeoRow[], ...names: (string | undefined | null)[]): GeoRow | null {
    const keys = names.map((n) => geoKey(n || "")).filter(Boolean);
    if (!keys.length) return null;
    const index = rows.map((r) => ({ r, ks: [geoKey(r.name), geoKey(r.name_en || "")].filter(Boolean) }));
    for (const k of keys) { const hit = index.find((x) => x.ks.includes(k)); if (hit) return hit.r; }
    // Khớp chuỗi con chỉ nhận khi ra ĐÚNG MỘT nơi ("Quang" khớp nhiều tỉnh "Quảng …" → không đoán).
    for (const k of keys) {
        if (k.length < 4) continue;
        const hits = index.filter((x) => x.ks.some((y) => y.length >= 4 && (y.includes(k) || k.includes(y))));
        if (hits.length === 1) return hits[0].r;
    }
    return null;
}

/** Danh mục địa lý POS (GET /geo/provinces · districts · communes) — cổng để test dùng bản giả. */
export type GeoLoader = {
    provinces(countryCode: string): Promise<GeoRow[]>;
    districts(provinceId: string): Promise<GeoRow[]>;
    communes(provinceId: string, districtId: string): Promise<GeoRow[]>;
};
export type FillGeo = { province: GeoRow; district: GeoRow | null; commune: GeoRow | null };

/**
 * Địa chỉ AI tách → tỉnh / quận / khu của POS. Tỉnh: tên tiếng Anh AI phiên (province_en) hoặc chữ khách (khách hay ghi thành phố
 * "Al Ain" thay cho tiểu vương quốc). Quận: khớp tên với các phần nhỏ của địa chỉ; tỉnh chỉ có một quận thì lấy quận đó. Khu: khớp
 * trong quận đã chọn, chưa có quận thì tìm khắp các quận của tỉnh — chỉ nhận khi ra đúng một nơi. Không khớp tỉnh → null.
 */
export async function resolveFillGeo(a: OrderAddress, countryCode: string, geo: GeoLoader): Promise<FillGeo | null> {
    const small = [a.ward, a.district, a.city, a.street];
    const province = matchGeo(await geo.provinces(countryCode), a.province_en, a.province, a.city, a.district);
    if (!province) return null;
    const districts = await geo.districts(province.id);
    let district = matchGeo(districts, a.district, a.city, a.ward, a.province) || (districts.length === 1 ? districts[0] : null);
    let commune: GeoRow | null = null;
    if (district) {
        commune = matchGeo(await geo.communes(province.id, district.id), ...small);
    } else {
        const found: { d: GeoRow; c: GeoRow }[] = [];
        for (const d of districts) {
            const c = matchGeo(await geo.communes(province.id, d.id), ...small);
            if (c) found.push({ d, c });
        }
        if (found.length === 1) { district = found[0].d; commune = found[0].c; }
    }
    return { province, district, commune };
}

// ─── Ghi đơn ───────────────────────────────────────────────────────

/**
 * Khách muốn nhận cuối tuần (Tuân 23/12/2026: "lúc lên đơn nếu có yc giao cuối tuần thì note đơn luôn"). Lấy câu MỚI NHẤT của khách có nhắc
 * cuối tuần / thứ 7 / Chủ nhật, chép nguyên lời (che SĐT) — khách nói "đừng giao Chủ nhật" thì Sale đọc là hiểu. Không nhắc → null.
 * "linggo" đứng một mình không tính: tiếng Tagalog còn nghĩa là "tuần".
 */
const WEEKEND_RE = /\b(?:weekends?|week-ends?|saturdays?|sundays?|sabado|araw ng linggo|akhir pekan|hari (?:sabtu|minggu))\b|週末|周末|(?:週|周|星期|禮拜)[六日天]|cuối tuần|chủ nhật|thứ (?:7|bảy)/i;
export function weekendNote(messages: { kind: string; text?: string | null }[]): string | null {
    const m = [...messages].reverse().find((x) => x.kind === "customer" && !!x.text && WEEKEND_RE.test(x.text));
    if (!m) return null;
    // Khách hay gộp cả địa chỉ vào một tin: chỉ lấy dòng / câu có nhắc ngày.
    const line = String(m.text).split(/\n|(?<=[.!?])\s+/).find((x) => WEEKEND_RE.test(x)) || String(m.text);
    return `⚠ WEEKEND DELIVERY / giao cuối tuần — khách nhắn: "${truncate(redactPii(line.replace(/\s+/g, " ").trim()), 120)}"`;
}

/**
 * Khách hẹn mua sau (Tuân 23/12/2026: xin đủ thông tin, tới ngày khách bận không trả lời thì vẫn đi đơn) → ngày hẹn vào ghi chú đơn, để Sale
 * không gửi sớm. Ngày đã qua / không có gì → null.
 */
export type LaterWish = { orderDate: string | null; wanted: string | null };
export function laterNote(l: LaterWish | null | undefined, today: string): string | null {
    if (l?.orderDate) return l.orderDate > today ? `⚠ HẸN NHẬN ${l.orderDate.split("-").reverse().join("/")} — đừng gửi sớm; tới ngày khách không trả lời vẫn đi đơn` : null;
    const w = redactPii(String(l?.wanted || "").replace(/\s+/g, " ").trim());
    return w ? `⚠ KHÁCH HẸN MUA SAU, chưa rõ ngày — khách nói: "${truncate(w, 80)}"` : null;
}

export type FillPlan = { address: string; geo: FillGeo; recipient: string | null; countryCode: string; wish?: string | null };

/** Thân PUT: CHỈ người nhận + địa chỉ + mã vùng (giữ nguyên mọi trường khác của địa chỉ giao), ghi chú = dòng địa chỉ khi đơn chưa có ghi chú. */
export function fillBody(o: FillOrder, p: FillPlan): Raw {
    const cc = /^\d+$/.test(p.countryCode) ? Number(p.countryCode) : p.countryCode;
    return {
        shipping_address: {
            ...o.shipping, ...(p.recipient ? { full_name: p.recipient } : {}), address: p.address, country_code: cc,
            province_id: p.geo.province.id, district_id: p.geo.district?.id ?? null, commune_id: p.geo.commune?.id ?? null,
        },
        // Yêu cầu cuối tuần đứng đầu ghi chú; đơn đã có ghi chú của Sale thì giữ nguyên chữ Sale, chỉ nối thêm yêu cầu.
        ...(!o.note ? { note: [p.wish, p.address].filter(Boolean).join("\n") }
            : p.wish && !o.note.includes(p.wish) ? { note: `${p.wish}\n${o.note}` } : {}),
    };
}

/** Đọc lại đơn sau khi ghi: trường nào POS lưu khác điều đã gửi. */
export function fillMismatches(body: Raw, saved: Raw): string[] {
    const a = isObj(saved?.shipping_address) ? saved.shipping_address as Raw : {};
    const b = body.shipping_address as Raw;
    const keys = ["address", "province_id", "district_id", "commune_id", ...(b.full_name !== undefined ? ["full_name"] : [])];
    const bad = keys.filter((k) => String(a[k] ?? "") !== String(b[k] ?? "")).map((k) => `shipping_address.${k}`);
    if (Number(saved?.status) !== 0) bad.push("status");
    if (Array.isArray(saved?.items) && saved.items.length) bad.push("items");
    return bad;
}

/** Nhãn vùng cho nhật ký: "Abu Dhabi / Al Ain / —". */
export const geoLabel = (g: FillGeo) => [g.province.name, g.district?.name || "—", g.commune?.name || "—"].join(" / ");

// ─── Marketer ──────────────────────────────────────────────────────

/** Một đơn gần đây của shop — để biết mã người dùng POS của từng marketer (POS không có danh bạ người dùng qua API chính thức). */
export type RecentMarketer = { adId: string | null; marketerId: string; marketerName: string };

export function recentMarketers(orders: Raw[]): RecentMarketer[] {
    return orders.map((o) => {
        const m = isObj(o?.marketer) ? o.marketer as Raw : null;
        const id = String(o?.pke_mkter || m?.id || "");
        return id ? { adId: o?.ad_id ? String(o.ad_id) : null, marketerId: id, marketerName: String(m?.name || "") } : null;
    }).filter((x): x is RecentMarketer => !!x);
}

/** Người dùng của shop POS (GET /shops/{SHOP}/users) — CHỈ giữ mã + tên (dòng gốc có cả api_key riêng từng người: bỏ ngay, không ghi đâu cả). */
export type PosUser = { id: string; name: string };

export function posUsers(rows: Raw[]): PosUser[] {
    const seen = new Set<string>();
    const out: PosUser[] = [];
    for (const r of rows) {
        const u = isObj(r?.user) ? r.user as Raw : {};
        const id = String(u.id || r?.user_id || "");
        const name = String(u.name || "").trim();
        if (id && name && !seen.has(id)) { seen.add(id); out.push({ id, name }); }
    }
    return out;
}

/**
 * Marketer cho đơn (22/12/2026 — Tuân: "chọn Marketer luôn nhé" · "camp của ng khác thì Marketer làm sao lấy đc"): khoá marketer theo tên
 * camp của quảng cáo khách bấm (`campaignKey`) → người dùng POS của shop có tên ứng với khoá đó (`users` — danh sách người dùng shop):
 *   • đúng một người → người đó;
 *   • nhiều tài khoản cùng người (shop UAE có hai "Tô Lâm", ba tài khoản Thái) → tài khoản đang mang ở đơn gần đây cùng quảng cáo, rồi đơn
 *     gần đây bất kỳ; hoà / chưa ai dùng → không đoán;
 *   • không ai (marketer chưa có tài khoản ở shop này) → để trống.
 * Không đọc được danh sách người dùng (`users` null) → như trước: người đơn gần đây cùng quảng cáo / cùng khoá đang mang.
 * Không biết camp → người đa số ở đơn cùng quảng cáo. Không chắc → null (để trống cho Sale).
 */
export function pickMarketer(o: { adId: string | null; campaignKey: string | null; recent: RecentMarketer[]; users?: PosUser[] | null;
    keyOf: (posName: string) => string | null }): { id: string; name: string } | null {
    const vote = (rows: RecentMarketer[]) => {
        const n = new Map<string, { r: RecentMarketer; c: number }>();
        for (const r of rows) { const x = n.get(r.marketerId); n.set(r.marketerId, { r, c: (x?.c || 0) + 1 }); }
        const best = [...n.values()].sort((a, b) => b.c - a.c);
        // Hoà phiếu giữa hai người → không đoán.
        return best.length && (best.length === 1 || best[0].c > best[1].c) ? { id: best[0].r.marketerId, name: best[0].r.marketerName } : null;
    };
    const sameAd = o.adId ? o.recent.filter((r) => r.adId === o.adId) : [];
    if (!o.campaignKey) return vote(sameAd);
    if (o.users) {
        const mine = o.users.filter((u) => o.keyOf(u.name) === o.campaignKey);
        if (mine.length <= 1) return mine[0] ? { id: mine[0].id, name: mine[0].name } : null;
        const ids = new Set(mine.map((u) => u.id));
        const pick = vote(sameAd.filter((r) => ids.has(r.marketerId))) || vote(o.recent.filter((r) => ids.has(r.marketerId)));
        return pick ? { id: pick.id, name: mine.find((u) => u.id === pick.id)!.name } : null;
    }
    const byKey = (rows: RecentMarketer[]) => rows.filter((r) => o.keyOf(r.marketerName) === o.campaignKey);
    return vote(byKey(sameAd)) || vote(byKey(o.recent));
}
