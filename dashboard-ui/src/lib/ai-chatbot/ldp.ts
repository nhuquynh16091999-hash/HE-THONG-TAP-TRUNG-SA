// ═══════════════════════════════════════════════════════════════════
// Chatbot Sỹ Anh — KIẾN THỨC TỪ LANDING PAGE (29/12/2026 — Sỹ Anh: "tao muốn gửi mày 1 số link LDP để mày lấy thêm thông tin sale…
// dùng cho các page chạy LDP"). Phần THUẦN (không mạng, không DB): chuẩn hoá link, HTML → chữ, lời nhắc cho AI rút ý bán hàng,
// đọc kết quả, dựng mục kiến thức phạm vi PAGE (source_ref "ldp:<page>:<hash link>:<số thứ tự>"). Phần mạng + DB: ldp-import.ts.
// Kịch bản Pancake vẫn là nguồn chính; mục từ LDP ghi rõ "kịch bản thắng khi lệch nhau".
// ═══════════════════════════════════════════════════════════════════
import { simpleHash } from "./kb-pos";

export const LDP_REF_PREFIX = "ldp:";
export const LDP_ORIGIN = "landing_page";
/** Chữ của một trang đưa cho AI đọc — LDP dài hơn thì cắt (phần đầu trang là phần bán hàng chính). */
export const LDP_TEXT_MAX = 24_000;
export const LDP_MAX_PER_PAGE = 10;
const NOTE = "(Source: the shop's landing page. If this conflicts with the shop's chat script, the chat script wins.)";

/** Link người dùng dán → link sạch (bỏ #, bỏ tham số quảng cáo). null = không phải link web dùng được. */
export function normalizeLdpUrl(raw: unknown): string | null {
    const s = String(raw ?? "").trim();
    if (!s || s.length > 600) return null;
    let u: URL;
    try { u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`); } catch { return null; }
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    if (u.username || u.password || (u.port && u.port !== "443" && u.port !== "80")) return null;
    if (!u.hostname.includes(".") || /^[\d.]+$/.test(u.hostname) || u.hostname.includes(":")) return null;     // phải là tên miền, không nhận địa chỉ IP
    u.hash = "";
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid$|gclid$|ttclid$|mc_|ref$)/i.test(k)) u.searchParams.delete(k);
    return u.toString();
}

/** Địa chỉ nội bộ / riêng — máy chủ không được tải (chặn dán link trỏ vào mạng trong). */
export function isPrivateAddress(ip: string): boolean {
    const v = ip.toLowerCase().replace(/^\[|\]$/g, "");
    const m4 = /^(?:::ffff:)?(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(v);
    if (m4) {
        const [a, b] = [Number(m4[1]), Number(m4[2])];
        return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254)
            || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19));
    }
    if (!v.includes(":")) return true;                                    // không đọc được → coi như cấm
    return v === "::" || v === "::1" || /^f[cd]/.test(v) || /^fe[89ab]/.test(v) || v.startsWith("ff") || v.startsWith("64:ff9b") || v.startsWith("2001:db8");
}

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", copy: "©", reg: "®", trade: "™" };
const decode = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, k: string) => {
    if (k[0] !== "#") return ENT[k.toLowerCase()] ?? all;
    const n = k[1].toLowerCase() === "x" ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
    return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : "";
});

/** HTML của landing page → tên trang + chữ người xem đọc được (kèm chữ thay thế của ảnh, mô tả trang). Bỏ mã, kiểu, biểu mẫu ẩn. */
export function htmlToText(html: string): { title: string; text: string } {
    const src = String(html || "");
    const meta = (name: string) => {
        const m = new RegExp(`<meta[^>]+(?:name|property)=["']${name}["'][^>]*>`, "i").exec(src);
        return m ? decode((/content=["']([^"']*)["']/i.exec(m[0])?.[1] || "").trim()) : "";
    };
    const title = decode((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(src)?.[1] || "").replace(/\s+/g, " ").trim()) || meta("og:title");
    const body = /<body[\s\S]*$/i.exec(src)?.[0] || src;
    const text = decode(body
        .replace(/<!--[\s\S]*?-->/g, " ")
        .replace(/<(script|style|noscript|svg|template|iframe|select|head)\b[\s\S]*?<\/\1>/gi, " ")
        .replace(/<img\b[^>]*\balt=["']([^"']{4,200})["'][^>]*>/gi, "\n$1\n")
        .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article|\/button|\/a|\/td|\/th|\/label)\b[^>]*>/gi, "\n")
        .replace(/<[^>]+>/g, " "));
    const lines: string[] = [];
    const seen = new Set<string>();
    for (const raw of [meta("description") || meta("og:description"), ...text.split("\n")]) {
        const line = raw.replace(/[ \t\u00a0\u200b]+/g, " ").trim();
        if (line.length < 2 || seen.has(line)) continue;                   // nút "Đặt hàng" lặp chục lần → giữ một
        seen.add(line);
        lines.push(line);
    }
    return { title: title.slice(0, 200), text: lines.join("\n").slice(0, LDP_TEXT_MAX) };
}

export type LdpSection = { title: string; content: string; keywords: string[] };

/** AI đọc chữ của trang → các ý bán hàng. Chỉ chép điều trang CÓ ghi; con số giữ nguyên. */
export function buildLdpPrompt(pageName: string, url: string, text: string): { system: string; user: string } {
    return {
        system: `You turn the text of an online shop's landing page into knowledge notes for the shop's chat assistant (Facebook page "${pageName}").
Rules:
- Use ONLY what the page text says. Never add, guess or compute anything. Copy every price, pack / combo, quantity, gift, deadline, phone number and delivery time EXACTLY as written, with its currency.
- Write each note in the SAME language as the page text.
- Skip navigation, buttons, form labels, countdown timers, cookie notices, fake "someone just bought" popups and repeated slogans.
- One note per topic that exists on the page, from: product (what it is, key benefits), prices and packs, gifts / promotion, how to order and payment, delivery, returns / warranty, ingredients / material / specifications, how to use / size, customer questions answered on the page, shop contact. Skip a topic the page does not cover.
- Each note: "title" (short topic name), "content" (plain text, short lines, at most 900 characters), "keywords" (5-10 words or short phrases a customer would type when asking about it, in the page's language and in English).
- If the text has no sales information at all (login wall, error page, empty page), return {"notes": []}.
Reply with JSON only: {"notes": [{"title": "...", "content": "...", "keywords": ["..."]}]}`,
        user: `Landing page: ${url}\n<page_text>\n${text}\n</page_text>`,
    };
}

export function parseLdpResult(raw: string): LdpSection[] | null {
    let j: unknown;
    try { j = JSON.parse(String(raw || "").replace(/^[^{[]*/, "").replace(/[^}\]]*$/, "")); } catch { return null; }
    const list = Array.isArray(j) ? j : (j as { notes?: unknown })?.notes;
    if (!Array.isArray(list)) return null;
    const out: LdpSection[] = [];
    for (const x of list as Record<string, unknown>[]) {
        const title = String(x?.title ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
        const content = String(x?.content ?? "").trim().slice(0, 1500);
        if (!title || content.length < 10) continue;
        const keywords = (Array.isArray(x.keywords) ? x.keywords : []).map((k) => String(k).replace(/\s+/g, " ").trim().toLowerCase()).filter((k) => k && k.length <= 40);
        out.push({ title, content, keywords: [...new Set(keywords)].slice(0, 12) });
    }
    return out.slice(0, 14);
}

/** Không có AI (chưa có khoá / AI lỗi): cắt chữ của trang thành từng đoạn — vẫn tìm được, chỉ kém gọn. */
export function chunkLdpText(text: string, size = 1200, max = 8): LdpSection[] {
    const out: LdpSection[] = [];
    let cur = "";
    for (const line of text.split("\n")) {
        if (cur && cur.length + line.length + 1 > size) { out.push({ title: `Phần ${out.length + 1}`, content: cur, keywords: [] }); cur = ""; if (out.length >= max) return out; }
        cur = cur ? `${cur}\n${line.slice(0, size)}` : line.slice(0, size);
    }
    if (cur.trim().length >= 10 && out.length < max) out.push({ title: `Phần ${out.length + 1}`, content: cur, keywords: [] });
    return out;
}

export type LdpEntry = {
    ref: string; kind: "faq"; title: string; content: string; keywords: string[];
    metadata: { origin: typeof LDP_ORIGIN; url: string; page_title: string; by_ai: boolean; script_key?: string; script_name?: string };
};

export const ldpUrlKey = (pageId: string, url: string) => `${LDP_REF_PREFIX}${pageId}:${simpleHash(url)}:`;

/** Các ý của một landing page → mục kiến thức của page. `script`: LDP của riêng một sản phẩm (page nhiều kịch bản). */
export function ldpEntries(pageId: string, url: string, pageTitle: string, sections: LdpSection[], byAi: boolean,
    script?: { key: string; name: string } | null): LdpEntry[] {
    const name = (script?.name || pageTitle || new URL(url).hostname).slice(0, 80);
    return sections.map((s, i) => ({
        ref: `${ldpUrlKey(pageId, url)}${i + 1}`, kind: "faq" as const, title: `Landing page ${name}: ${s.title}`.slice(0, 200),
        content: `${NOTE}\n${s.content}`, keywords: s.keywords,
        metadata: { origin: LDP_ORIGIN, url, page_title: pageTitle, by_ai: byAi, ...(script?.key ? { script_key: script.key, script_name: script.name } : {}) },
    }));
}
