// ═══════════════════════════════════════════════════════════════════
// NỐI CAMP → SẢN PHẨM cho AI Chatbot (21/12/2026). Mỗi camp chạy MỘT sản phẩm: khách vào từ camp nào thì AI chỉ chat món đó.
// Thứ tự: chọn tay ở màn "Camp → Sản phẩm" (bảng ai_camp_products) → mã 3 số trong ô sản phẩm của tên camp → tên món của
// shop nước đó → "Tên gọi trong camp" của hồ sơ sản phẩm (info.camp_names) → không nhận ra. Khớp từ hai món trở lên = không
// nhận ra (thà để người chọn còn hơn chat nhầm món).
// Hàm thuần (chỉ đọc RULES) — để test được.
// ═══════════════════════════════════════════════════════════════════
import { campPageText, campProductKey, campProductText } from "./camp-product";
import { campaignMarket, parseCampaign, RULES } from "./rules";
import { parseProductCode } from "./rules-product-code";
import { CODE_IN_NAME_BY_SHOP } from "./product-key";
import { countryOf, productKey } from "./product-profile";

/** Một món chọn được cho camp: khoá productKey(), tên hiện, nước đang bán, các tên gọi trong camp đã nhớ. */
export type CampProductOption = { key: string; name: string; countries: string[]; campNames: string[] };

export type CampMatchHow = "manual" | "code" | "shop_name" | "camp_name" | "none";
export type CampMatch = { key: string | null; how: CampMatchHow };

type MarketRule = { shop_label?: string; display?: string; flag?: string };
const MARKETS = RULES.markets as unknown as Record<string, MarketRule>;
const ALIASES: Record<string, string> = Object.fromEntries(
    Object.entries((RULES as unknown as { camp_product_aliases?: Record<string, string> }).camp_product_aliases || {})
        .filter(([k]) => !k.startsWith("_")).map(([k, v]) => [campProductKey(k), v]));

/** "SET 9, Birthstone; set9" → ["SET 9", "Birthstone", "set9"]. */
export function splitCampNames(s?: string | null): string[] {
    return String(s || "").split(/[,;\n]/).map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean);
}

/** Nước của camp theo tên: khoá nước ("UAE LDP"), mã shop ("AEL"), mã nước của hồ sơ ("AE"). */
export function campPlace(campaignName?: string | null): { market: string | null; shop: string | null; country: string | null } {
    const market = campaignMarket(campaignName).market;
    const shop = market ? String(MARKETS[market]?.shop_label || "").toUpperCase() || null : null;
    return { market, shop, country: shop ? countryOf(shop) : null };
}

/** Khoá so khớp của chữ ở ô sản phẩm, đã qua bảng tên gọi khác (camp_product_aliases). */
const textKey = (text: string) => { const k = campProductKey(text); return campProductKey(ALIASES[k] || text); };

/**
 * Camp → món. manualKey: món chọn tay (thắng mọi cách tự nhận). options: các món chọn được (mọi nước) — chỉ xét món bán ở
 * nước của camp; camp không đọc ra nước thì xét hết.
 */
export function matchCamp(campaignName: string, options: CampProductOption[], manualKey?: string | null): CampMatch {
    if (manualKey && options.some((o) => o.key === manualKey)) return { key: manualKey, how: "manual" };
    const text = campProductText(campaignName);
    if (!text || /^TEST\b/i.test(text)) return { key: null, how: "none" };
    const { shop, country } = campPlace(campaignName);
    const pool = country ? options.filter((o) => o.countries.includes(country)) : options;
    const has = (k: string) => pool.find((o) => o.key === k);

    const code = shop && CODE_IN_NAME_BY_SHOP[shop] === false ? null : parseProductCode(text);
    if (code && has(code)) return { key: code, how: "code" };
    const byShop = shop ? productKey(shop, text) : "";
    if (byShop && has(byShop)) return { key: byShop, how: "shop_name" };

    const want = textKey(text);
    if (!want) return { key: null, how: "none" };
    const hits = pool.filter((o) => [...o.campNames, o.name].some((n) => n && textKey(n) === want));
    return hits.length === 1 ? { key: hits[0].key, how: "camp_name" } : { key: null, how: "none" };
}

/** Khoá so tên page: bỏ dấu, hoa thường, ký tự lạ ("Marikit Gold UAE" ≈ "marikit gold  uae"). */
const pageKey = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/**
 * Camp này chạy về page `pageName` không — so ô trang của tên camp với tên page trên Pancake (21/12/2026: màn Camp → Sản phẩm và
 * tab "Sản phẩm & camp" của page chỉ hiện camp của page dùng AI). Trùng nguyên tên, hoặc tên này chứa tên kia (≥ 5 ký tự —
 * "Velmora Jewels" ↔ "Velmora Jewels SGP" không được nhầm sang page khác cùng tên gốc nên ưu tiên trùng nguyên ở chỗ gọi).
 */
export function campOnPage(campaignName: string, pageName: string): "exact" | "partial" | null {
    const c = pageKey(campPageText(campaignName) || ""), p = pageKey(pageName || "");
    if (!c || !p) return null;
    if (c === p) return "exact";
    const short = c.length < p.length ? c : p;
    return short.length >= 5 && (c.includes(p) || p.includes(c)) ? "partial" : null;
}

/** Camp → page trong danh sách: trùng nguyên tên thắng; chỉ khớp một phần thì phải duy nhất. null = không thuộc page nào. */
export function pageOfCamp<T extends { page_id: string; name: string }>(campaignName: string, pages: T[]): T | null {
    const exact = pages.filter((p) => campOnPage(campaignName, p.name) === "exact");
    if (exact.length) return exact.length === 1 ? exact[0] : null;
    const partial = pages.filter((p) => campOnPage(campaignName, p.name) === "partial");
    return partial.length === 1 ? partial[0] : null;
}

/**
 * Camp chạy về landing page — ô đầu có LDP / LADI ("UAE LDP", "UAELDP", "SING LDP", "LADI/SAUDI/…"): khách đặt trên web, không
 * chat với page, nên không cần nối món cho AI Chatbot (docs/CAMPAIGN_NAMING.md).
 */
export function campIsLanding(campaignName?: string | null): boolean {
    const first = String(campaignName || "").split("/")[0] || "";
    return /LDP|LADI/.test(first.toUpperCase().replace(/[^A-Z]/g, ""));
}

/**
 * Camp nhắn tin cùng nước mà tên không chỉ ra page nào trên Pancake (ô trang ghi sai / thiếu) — hiện ở tab "Sản phẩm & camp" của
 * page dùng AI cùng nước để vẫn chọn được món (21/12/2026, thay màn Camp → Sản phẩm). Camp khớp một page (kể cả page không dùng
 * AI) là đã biết chủ — không hiện.
 */
export function campUnmatched(campaignName: string, shop: string | null | undefined, pages: { name: string }[]): boolean {
    if (!shop || campIsLanding(campaignName) || campPlace(campaignName).shop !== shop.toUpperCase()) return false;
    return !pages.some((p) => campOnPage(campaignName, p.name) !== null);
}

/** Món này đã nhớ tên gọi đó chưa (để khỏi hỏi "nhớ cho camp sau" lần nữa). */
export function knowsCampName(option: CampProductOption | undefined, text: string | null): boolean {
    if (!option || !text) return true;
    const want = textKey(text);
    return [...option.campNames, option.name].some((n) => textKey(n) === want);
}

/** Thêm tên gọi trong camp vào chuỗi đã có (giữ nguyên thứ tự, bỏ trùng theo khoá so khớp). */
export function addCampName(current: string | null | undefined, text: string): string {
    const names = splitCampNames(current);
    if (!names.some((n) => textKey(n) === textKey(text))) names.push(text.trim());
    return names.join(", ");
}

// ─── Ai thấy camp nào ───────────────────────────────────────────────

type MarketerRule = { display?: string; full?: string; aliases?: string[] };
const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase().replace(/\s+/g, " ").trim();

/** Tên người đăng nhập → khoá marketer (talpha_rules.json → marketers: display / full / aliases). Không khớp → null. */
export function marketerOfUser(name?: string | null): string | null {
    const n = fold(String(name || ""));
    if (!n) return null;
    const ms = (RULES as unknown as { marketers?: Record<string, MarketerRule> }).marketers || {};
    for (const [k, m] of Object.entries(ms)) {
        if (k.startsWith("_") || !m) continue;
        if ([m.full, m.display, ...(m.aliases || [])].some((x) => x && fold(x) === n)) return k;
    }
    return null;
}

/** Marketer và nước của camp theo tên. */
export function campOwner(campaignName: string): { market: string | null; marketer: string | null } {
    const [market, marketer] = parseCampaign(campaignName);
    return { market, marketer };
}

/**
 * Giám đốc thấy hết · marketer chỉ camp mang tên mình (trong nước được xem) · vai khác (leader) camp của nước được xem.
 */
export function campVisible(a: { full: boolean; role: string; markets: string[]; name: string }, campaignName: string): boolean {
    if (a.full) return true;
    const { market, marketer } = campOwner(campaignName);
    if (!market || !a.markets.includes(market)) return false;
    if (a.role !== "marketer") return true;
    const me = marketerOfUser(a.name);
    return !!me && me === marketer;
}

/** Tên hiện của marketer. */
export function marketerName(key?: string | null): string | null {
    if (!key) return null;
    const ms = (RULES as unknown as { marketers?: Record<string, MarketerRule> }).marketers || {};
    return ms[key]?.display || key;
}
