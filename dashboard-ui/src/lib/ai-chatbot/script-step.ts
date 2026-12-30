// Chatbot Sỹ Anh — chat theo KỊCH BẢN PANCAKE của page (29/12/2026, Sỹ Anh: "tao muốn mày dựa vào pancake và trả lời khách").
// Page tải file "Trả lời nhanh" (kb-quick-replies.ts) mà KHÔNG chọn sản phẩm chính:
//   • khách mới → gửi nguyên câu CHÀO HÀNG của kịch bản + ảnh của câu đó (không gọi AI), như Botcake vẫn làm;
//   • AI trả lời bằng câu nào của kịch bản có ảnh (GIÁ, FEEDBACK, CHẤT LIỆU…) → gửi kèm ảnh của câu đó, mỗi câu MỘT lần / hội thoại.
// Ảnh của kịch bản là link (metadata.photos) → tải về rồi đẩy lên Pancake như ảnh sản phẩm.
import type { ImageFile, KbEntry, TraceStep } from "./types";
import type { RouterDeps, RouterOutcome } from "./router";
import type { ImageStepCtx } from "./image-step";
import type { Greeted } from "./focus-step";
import { sendExtra } from "./focus-step";
import { errText, saveState } from "./router-support";
import { canSendLive } from "./settings";
import { MESSAGE_BREAK } from "./generator";
import { ldpProductKey } from "./ldp";

const plain = (s: unknown) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase();
const OPENING_MARK = /chao ?hang|chao ?khach|loi ?chao|opening|welcome|gioi ?thieu/;
const PHOTO_MAX_BYTES = 5 * 1024 * 1024;
const MESSAGE_MAX_CHARS = 1900;

export const isScriptEntry = (e: KbEntry) => (e.metadata as { origin?: string })?.origin === "pancake_quick_reply";
/** Mục kiến thức đọc từ landing page của page (ldp.ts) — gắn sản phẩm thì đi theo kịch bản của sản phẩm đó. */
/** Câu kịch bản AI tự soạn từ landing page của page (ldp.ts) — dùng như kịch bản Pancake khi page chưa tải kịch bản thật. */
export const isGeneratedScript = (e: KbEntry) => (e.metadata as { generated?: string })?.generated === "landing_page";
export const isLdpEntry = (e: KbEntry) => (e.metadata as { origin?: string })?.origin === "landing_page";
export const scriptPhotos = (e: KbEntry): string[] => {
    const p = (e.metadata as { photos?: unknown })?.photos;
    return Array.isArray(p) ? p.map(String).filter((u) => /^https:\/\//i.test(u)).slice(0, 10) : [];
};

/** Mẫu xin thông tin / xác nhận đơn của kịch bản ("ask" | "confirm"), không phải mẫu → "". */
export const scriptFormOf = (e: KbEntry): "ask" | "confirm" | "" => {
    const f = isScriptEntry(e) ? (e.metadata as { form?: unknown }).form : "";
    return f === "ask" || f === "confirm" ? f : "";
};
const isPhotoOnly = (e: KbEntry) => isScriptEntry(e) && (e.metadata as { photo_only?: unknown }).photo_only === true;
/** Page KHÔNG chạy lối kịch bản: bỏ mẫu điền thông tin và câu chỉ có ảnh — hai loại này trước 29/12/2026 không được nhập, page đó chạy y như cũ. */
export const withoutScriptExtras = (entries: KbEntry[]): KbEntry[] => entries.filter((e) => !scriptFormOf(e) && !isPhotoOnly(e));

/** Page đã tải kịch bản Pancake (có ít nhất một câu của đúng page này). */
export const hasScript = (entries: KbEntry[], pageId: string): boolean => entries.some((e) => isScriptEntry(e) && e.scope === "page" && e.pageId === pageId);

/**
 * Chatbot Sỹ Anh ĐỘC LẬP với AI Chatbot (29/12/2026 — Sỹ Anh: "tao có gắn kho cho mày đâu… làm nó độc lập với AI chat bot"; page Lunessa:
 * kịch bản ghi 1 set ¥9,999 mà bot báo ¥7,499 lấy từ hồ sơ sản phẩm trong kho của nước đó, kèm ảnh của hồ sơ). Page chạy lối Sỹ Anh mà
 * không chọn sản phẩm chính chỉ đọc kiến thức CỦA RIÊNG PAGE: kịch bản Pancake, landing page, mục nhập tay cho page. Bỏ hết:
 *   • kiến thức chung / theo nước của AI Chatbot (sản phẩm đồng bộ từ kho POS, chính sách, FAQ của nước);
 *   • mục máy tự học từ tin nhắn cũ của page (origin "pancake_chat") — thường là món page bán TRƯỚC khi có kịch bản.
 * Luật chat chung và luật riêng của page không nằm ở đây (router đưa riêng).
 */
export const scriptOnlyKnowledge = (entries: KbEntry[], pageId: string): KbEntry[] =>
    entries.filter((e) => e.scope === "page" && e.pageId === pageId && (e.metadata as { origin?: string })?.origin !== "pancake_chat");

/**
 * Mẫu của kịch bản đưa cho AI ở lượt khách CHỐT MUA — ghi rõ cách dùng vào tiêu đề để AI gửi đúng mẫu của page thay vì tự soạn câu xin
 * thông tin (Sỹ Anh: "form xin thông tin khách hàng… không bám sát với pancake").
 */
export function scriptForms(entries: KbEntry[], pageId: string): KbEntry[] {
    return entries.filter((e) => e.scope === "page" && e.pageId === pageId && scriptFormOf(e)).map((e) => ({
        ...e,
        title: scriptFormOf(e) === "confirm"
            ? `[ORDER CONFIRMATION TEMPLATE of this page — use ONLY after the customer has sent every delivery detail: copy it and fill each blank with exactly what the customer wrote; never send it with empty blanks, never invent a detail] ${e.title}`
            : `[INFO FORM of this page — when the customer wants to buy / is asked for these details, send this text WORD FOR WORD (same lines, same emoji, same fields); do not write your own list of fields] ${e.title}`,
    }));
}

const isOpeningEntry = (e: KbEntry) => { const m = e.metadata as { topic?: string; shortcut?: string }; return OPENING_MARK.test(plain(m.topic)) || OPENING_MARK.test(plain(m.shortcut)); };

/**
 * Câu CHÀO HÀNG trong kịch bản của ĐÚNG page này (chủ đề / phím tắt có "chào hàng"). Không có → null.
 * Page nhiều kịch bản: câu của kịch bản theo sản phẩm đứng trước câu của kịch bản chung.
 */
export function scriptOpening(entries: KbEntry[], pageId: string): KbEntry | null {
    return entries.filter((e) => isScriptEntry(e) && e.scope === "page" && e.pageId === pageId).filter(isOpeningEntry)
        .sort((a, b) => Number(!scriptKeyOf(a)) - Number(!scriptKeyOf(b)) || a.id - b.id)[0] || null;
}

// ─── Một page NHIỀU kịch bản, mỗi kịch bản một sản phẩm (29/12/2026) ───────────────
// Sỹ Anh: "1 page chat tư vấn cho nhiều sản phẩm", "đọc quảng cáo của tao để lấy ad id và gắn kịch bản phù hợp".
// Kịch bản của hội thoại: quảng cáo khách bấm → camp → ô sản phẩm của tên camp trùng tên kịch bản (hoặc tên đã gắn tay) → kịch bản đã
// dùng ở lượt trước → khách gọi tên món. Không ra → AI hỏi khách quan tâm món nào (router.ts), không báo giá lẫn món.

export type ScriptSet = { key: string; name: string; campNames: string[] };
/** Camp của quảng cáo khách bấm + tên gọi trong camp đã gắn tay cho từng kịch bản của page (cổng `deps.scriptCamp`). */
export type ScriptCamp = { campaignName: string; productText: string | null; campNames: Record<string, string[]> };

export const scriptKeyOf = (e: KbEntry): string => String((e.metadata as { script_key?: unknown })?.script_key || "");
const scriptNameOf = (e: KbEntry): string => String((e.metadata as { script_name?: unknown })?.script_name || "") || scriptKeyOf(e);
/** Khoá so tên: bỏ dấu, hoa thường, mọi ký tự không phải chữ số ("VÒNG TRÁI TYM 2" → "vongtraitym2"). */
export const campKey = (s: unknown) => plain(s).replace(/[^a-z0-9]+/g, "");

/**
 * Page có TỪ HAI landing page không gắn kịch bản nào (29/12/2026, Sỹ Anh: page chạy 4 LDP cho 4 sản phẩm) → mỗi LDP là MỘT sản phẩm riêng:
 * các ý của nó mang khoá sản phẩm `ldp-<hash link>` + tên trang, rồi đi cùng đường với kịch bản theo sản phẩm (nhận món theo quảng cáo /
 * khách gọi tên, chưa rõ thì AI hỏi khách, rõ rồi chỉ chat bằng trang của món đó). Trước đó ý của mọi trang nằm chung một kho, khách hỏi
 * "giá bao nhiêu" có thể nhận giá của món khác. Page chỉ có MỘT landing page chưa gắn: giữ là kiến thức chung như cũ.
 * Page đã có kịch bản Pancake theo sản phẩm: landing page chưa gắn mà TIÊU ĐỀ TRANG chứa trọn tên của đúng một kịch bản ("Snake Heart" ↔
 * "Snake Heart Necklace | 18K Saudi Gold") thì đi theo kịch bản đó — người dùng dán LDP trước, tải kịch bản theo món sau thì khỏi dán lại;
 * không khớp món nào thì là "Dùng cho mọi sản phẩm" → kiến thức chung.
 */
export function ldpProducts(entries: KbEntry[], pageId: string): KbEntry[] {
    const urlOf = (e: KbEntry) => String((e.metadata as { url?: unknown })?.url || "");
    const loose = (e: KbEntry) => isLdpEntry(e) && e.scope === "page" && e.pageId === pageId && !scriptKeyOf(e) && !!urlOf(e);
    // Kịch bản TỰ SINH từ landing page (ldp.ts → ldpScriptEntries). Page đã tải kịch bản Pancake thật → bỏ bộ tự sinh (Pancake là nguồn chính).
    const mine = (e: KbEntry) => isScriptEntry(e) && e.scope === "page" && e.pageId === pageId;
    if (entries.some((e) => mine(e) && !isGeneratedScript(e))) entries = entries.filter((e) => !(mine(e) && isGeneratedScript(e)));
    const made = new Map<string, { key: string; name: string }>();
    for (const e of entries) if (mine(e) && isGeneratedScript(e) && scriptKeyOf(e) && urlOf(e)) made.set(urlOf(e), { key: scriptKeyOf(e), name: scriptNameOf(e) });
    if (made.size) {
        // Ý của trang đi theo kịch bản tự sinh của chính trang đó. Trang chưa có kịch bản tự sinh (AI soạn hỏng) mà page có món khác → vẫn là món riêng.
        const urls = new Set([...made.keys(), ...entries.filter(loose).map(urlOf)]);
        return entries.map((e) => {
            if (!loose(e)) return e;
            const m = made.get(urlOf(e)) || (urls.size >= 2 ? { key: ldpProductKey(urlOf(e)), name: String((e.metadata as { page_title?: unknown })?.page_title || urlOf(e)).slice(0, 80) } : null);
            return m ? { ...e, metadata: { ...e.metadata, script_key: m.key, script_name: m.name } } : e;
        });
    }
    const named = new Map<string, string>();
    for (const e of entries) if (mine(e) && scriptKeyOf(e)) named.set(scriptKeyOf(e), scriptNameOf(e));
    if (named.size) {
        return entries.map((e) => {
            if (!loose(e)) return e;
            const title = campKey((e.metadata as { page_title?: unknown })?.page_title);
            const hit = [...named].filter(([, name]) => campKey(name).length >= 4 && title.includes(campKey(name)));
            return hit.length === 1 ? { ...e, metadata: { ...e.metadata, script_key: hit[0][0], script_name: hit[0][1] } } : e;
        });
    }
    if (new Set(entries.filter(loose).map(urlOf)).size < 2) return entries;
    return entries.map((e) => {
        if (!loose(e)) return e;
        const title = String((e.metadata as { page_title?: unknown })?.page_title || "").replace(/\s+/g, " ").trim();
        let host = ""; try { host = new URL(urlOf(e)).pathname.replace(/^\/+|\/+$/g, "") || new URL(urlOf(e)).hostname; } catch { host = urlOf(e); }
        return { ...e, metadata: { ...e.metadata, script_key: ldpProductKey(urlOf(e)), script_name: (title || host).slice(0, 80) } };
    });
}

/** Các kịch bản THEO SẢN PHẨM của page (không kể kịch bản chung), theo thứ tự tải lên. Landing page là sản phẩm riêng (ldpProducts) cũng tính. */
export function scriptSets(entries: KbEntry[], pageId: string): ScriptSet[] {
    const out = new Map<string, ScriptSet>();
    // Câu của kịch bản Pancake đứng trước ý của landing page: tên sản phẩm lấy theo kịch bản khi cả hai cùng khoá.
    for (const e of [...entries].sort((a, b) => Number(isLdpEntry(a)) - Number(isLdpEntry(b)) || a.id - b.id)) {
        const key = scriptKeyOf(e);
        if (!key || !(isScriptEntry(e) || isLdpEntry(e)) || e.scope !== "page" || e.pageId !== pageId || out.has(key)) continue;
        out.set(key, { key, name: scriptNameOf(e), campNames: [] });
    }
    return [...out.values()];
}

/**
 * Ô sản phẩm của tên camp → kịch bản. Trùng hẳn tên kịch bản / tên đã gắn tay; không thì bỏ số thứ tự ở cuối ("THÁNH GIÁ 2" → "Thánh giá").
 * Ra hai kịch bản trở lên = không nhận (thà hỏi khách còn hơn chào nhầm món).
 */
export function matchScript(productText: string | null | undefined, sets: ScriptSet[]): string | null {
    const want = campKey(productText);
    if (!want) return null;
    const names = (s: ScriptSet) => [s.name, s.key, ...s.campNames].map(campKey).filter(Boolean);
    const exact = sets.filter((s) => names(s).includes(want));
    if (exact.length) return exact.length === 1 ? exact[0].key : null;
    const bare = (k: string) => k.replace(/\d+$/, "");
    const loose = bare(want).length >= 3 ? sets.filter((s) => names(s).some((n) => bare(n) === bare(want))) : [];
    if (loose.length) return loose.length === 1 ? loose[0].key : null;
    // Tên sản phẩm lấy từ tiêu đề landing page thường dài hơn ô sản phẩm của camp ("SNAKE HEART" ↔ "Snake Heart Necklace | 18K Saudi Gold"):
    // ô sản phẩm (bỏ số cuối, từ 5 ký tự) nằm trọn trong tên của ĐÚNG MỘT sản phẩm thì nhận.
    const inside = bare(want).length >= 5 ? sets.filter((s) => names(s).some((n) => n.includes(bare(want)))) : [];
    return inside.length === 1 ? inside[0].key : null;
}

/** Khách gõ đúng tên một kịch bản (tên từ 4 ký tự) trong tin → kịch bản đó. */
export function mentionedScript(text: string, sets: ScriptSet[]): string | null {
    const t = campKey(text);
    const hits = sets.filter((s) => campKey(s.name).length >= 4 && t.includes(campKey(s.name)));
    return hits.length === 1 ? hits[0].key : null;
}

/** Kiến thức của MỘT kịch bản: bỏ câu của kịch bản món khác; kịch bản chung + kiến thức khác của page giữ nguyên. */
export const scopeToScript = (entries: KbEntry[], key: string): KbEntry[] =>
    entries.filter((e) => !(isScriptEntry(e) || isLdpEntry(e)) || !scriptKeyOf(e) || scriptKeyOf(e) === key);

/** Chưa rõ món: ghi tên sản phẩm vào đầu tiêu đề từng câu để AI không trộn giá hai món. */
export const labelScripts = (entries: KbEntry[]): KbEntry[] =>
    entries.map((e) => ((isScriptEntry(e) || isLdpEntry(e)) && scriptKeyOf(e) ? { ...e, title: `[Product: ${scriptNameOf(e)}] ${e.title}` } : e));

/** Câu chào hàng của từng kịch bản — kiến thức cho lượt hỏi khách chọn món. */
export const scriptOpenings = (entries: KbEntry[], sets: ScriptSet[]): KbEntry[] =>
    sets.flatMap((s) => {
        const own = entries.filter((x) => scriptKeyOf(x) === s.key).sort((a, b) => a.id - b.id);
        // Sản phẩm chỉ có landing page (không có câu chào hàng): ý đầu của trang — thường là phần giới thiệu món — để AI gọi được tên món.
        const e = own.filter(isOpeningEntry)[0] || own.filter(isLdpEntry)[0];
        return e ? [e] : [];
    });

/** Kịch bản mà câu trả lời vừa dùng — mọi câu kịch bản AI dẫn đều của MỘT món thì nhớ món đó cho hội thoại. */
export function usedScript(entries: KbEntry[]): string | null {
    const keys = [...new Set(entries.filter((e) => isScriptEntry(e) || isLdpEntry(e)).map(scriptKeyOf).filter(Boolean))];
    return keys.length === 1 ? keys[0] : null;
}


/** Thay biến của Pancake: #{FULL_NAME} → tên khách (không có tên thì bỏ, không để lộ "#{…}"). */
export function fillScript(text: string, customerName: string | null): string {
    const name = String(customerName || "").trim();
    return text.replace(/[ \t]*#\{\s*(FULL_NAME|FIRST_NAME|LAST_NAME|NAME)\s*\}/gi, name ? ` ${name}` : "")
        .replace(/[ \t]*#\{[^}\n]{0,40}\}/g, "").replace(/^[ \t]+/gm, "").trim();
}

/** Tách câu dài thành các tin ≤ 1900 ký tự theo đoạn (Messenger chặn 2000). */
export function scriptMessages(text: string): string[] {
    const out: string[] = [];
    let cur = "";
    for (const para of text.split(/\n{2,}/)) {
        for (let p = para.trim(); p; p = p.slice(MESSAGE_MAX_CHARS)) {
            const piece = p.slice(0, MESSAGE_MAX_CHARS);
            if (cur && cur.length + 2 + piece.length > MESSAGE_MAX_CHARS) { out.push(cur); cur = ""; }
            cur = cur ? `${cur}\n\n${piece}` : piece;
        }
    }
    if (cur) out.push(cur);
    return out;
}

const MIME_EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" };

/** Tải một ảnh theo link https (≤ 5 MB, đúng là ảnh). Lỗi → null. */
export async function fetchPhoto(url: string): Promise<{ mime: string; bytes: Uint8Array } | null> {
    if (!/^https:\/\//i.test(url)) return null;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 10_000);
    try {
        const r = await fetch(url, { signal: ctl.signal, redirect: "follow" });
        const mime = String(r.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
        if (!r.ok || !MIME_EXT[mime]) return null;
        const bytes = new Uint8Array(await r.arrayBuffer());
        return bytes.length && bytes.length <= PHOTO_MAX_BYTES ? { mime, bytes } : null;
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Gửi ảnh của MỘT câu kịch bản. Khoá outbox "qr<id>#img" theo hội thoại → mỗi câu chỉ gửi ảnh một lần cho một khách.
 * Trả số ảnh đã gửi (0 = đã gửi trước đó / tải lỗi / Pancake lỗi — không làm hỏng lượt).
 */
export async function sendScriptPhotos(deps: RouterDeps, pageId: string, conversationId: string, entry: KbEntry, trace: TraceStep[], max: number): Promise<number> {
    const urls = scriptPhotos(entry).slice(0, Math.max(0, max));
    if (!urls.length) return 0;
    const key = `qr${entry.id}#img`;
    try {
        if (!(await deps.store.reserveOutbox(pageId, conversationId, key, `[ảnh kịch bản #${entry.id}: ${urls.length}]`))) return 0;
        const got = await Promise.all(urls.map((u) => (deps.fetchPhoto || fetchPhoto)(u).catch(() => null)));
        const files: ImageFile[] = got.flatMap((g, i) => g ? [{ id: -(entry.id * 100 + i), mime: g.mime, bytes: g.bytes, filename: `kich-ban-${entry.id}-${i + 1}.${MIME_EXT[g.mime] || "jpg"}` }] : []);
        if (!files.length) {
            await deps.store.finishOutbox(pageId, conversationId, key, "failed", null, "không tải được ảnh của kịch bản");
            trace.push({ step: "script_photos", ok: false, detail: `#${entry.id}: không tải được ảnh (link hỏng / hết hạn)` });
            return 0;
        }
        const r = await deps.chat.sendImages(pageId, conversationId, files);
        await deps.store.finishOutbox(pageId, conversationId, key, r.ok ? "sent" : r.ambiguous ? "unknown" : "failed", r.messageId || null, r.error || null);
        trace.push({ step: "script_photos", ok: r.ok, detail: r.ok ? `#${entry.id}: ${files.length} ảnh của kịch bản` : r.error });
        return r.ok ? files.length : 0;
    } catch (e) {
        trace.push({ step: "script_photos", ok: false, detail: errText(e) });
        return 0;
    }
}

/** Tin chào hàng của kịch bản ở tin ĐẦU của khách: gửi nguyên văn + ảnh, không gọi AI. Khuôn như runGreeting (focus-step.ts). */
export async function runScriptOpening(c: Omit<ImageStepCtx, "classification" | "questions"> & { entry: KbEntry; customerName: string | null }):
Promise<{ stop: RouterOutcome } | { greeted: Greeted } | null> {
    const { deps, pageId, conversationId, turnId, trace, entry } = c;
    const texts = scriptMessages(fillScript(entry.content, c.customerName));
    if (!texts.length) return null;
    const photos = c.S.images.enabled ? scriptPhotos(entry) : [];
    const all = texts.join(MESSAGE_BREAK);
    trace.push({ step: "opening", ok: true, detail: `khách mới — tin chào hàng của kịch bản Pancake (#${entry.id}): ${texts.length} tin + ${photos.length} ảnh` });

    const pre = await c.preSend(all, null, []);
    if ("stop" in pre) return { stop: pre.stop };
    const { S2, page2 } = pre;
    const remember = (replied: boolean) => saveState(deps, pageId, conversationId, c.state,
        { language: c.state?.language || S2.voice.language.split("-")[0] || "", products: [], intent: "greeting", replied });
    if (!canSendLive(S2, conversationId)) {
        await remember(false);
        return { greeted: { text: all, imageIds: [], sentMessageId: null, shadow: true } };
    }
    if (!page2.canSend) return { stop: await c.escalate("no_page_token", { draft: all }) };
    const paced = await c.pace(S2);
    if (paced) return { stop: paced };

    const delivered = await c.send(texts[0], []);
    if ("stop" in delivered) return { stop: delivered.stop };
    for (let i = 1; i < texts.length; i++) if (!(await sendExtra(c, `${turnId}#g${i}`, texts[i], trace, `tin chào ${i + 1}`))) break;
    if (photos.length) await sendScriptPhotos(deps, pageId, conversationId, entry, trace, 10);
    await remember(true);
    return { greeted: { text: all, imageIds: [], sentMessageId: delivered.sent.messageId || null, shadow: false } };
}

// ─── Danh sách sản phẩm để khách chọn (30/12/2026) ───────────────
// Sỹ Anh: "làm thành list sp kèm … hình ảnh để khách chọn luôn chứ không phải để khách hỏi". Pancake không gửi được nút bấm → mỗi món một
// ảnh (cùng thứ tự) rồi một tin đánh số; khách gõ số thì gửi bảng giá của đúng món đó. Không gọi AI.

const MENU_MAX = 9;
const KEYCAP = "\uFE0F\u20E3";
const MENU_TEXT: Record<string, [string, string]> = {
    en: ["Which one do you like? 💛", "Just reply with the number 😊"],
    tl: ["Alin po ang gusto ninyo? 💛", "I-reply lang po ang number 😊"],
    ar: ["أي قطعة أعجبتك؟ 💛", "أرسل رقم القطعة فقط 😊"],
    vi: ["Bạn thích mẫu nào ạ? 💛", "Bạn nhắn số giúp shop nhé 😊"],
};
const PRICE_IN_TEXT = /(?:AED|SAR|SGD|NT\$|NTD|TWD|¥|₱|\$)\s?\d[\d.,]*\d|\d[\d.,]*\d\s?(?:AED|SAR|SGD|TWD|NTD|円|₫|đ)/i;
/** Câu khách hỏi shop bán những gì — mọi ngôn ngữ hay gặp ở các page. */
export const ASKS_CATALOG_RE = /(what|which).{0,30}(product|item|sell|design|model|available|choice|option)|(products?|items?) (do|are) you|ano.{0,25}(binebenta|tinda|available|product)|catalog|catalogue/i;

const ownOf = (entries: KbEntry[], key: string) => entries.filter((e) => scriptKeyOf(e) === key && isScriptEntry(e)).sort((a, b) => a.id - b.id);
const topicOf = (e: KbEntry) => plain((e.metadata as { topic?: string; shortcut?: string }).topic) + " " + plain((e.metadata as { shortcut?: string }).shortcut);

/** Khách nhắc một chữ CHỈ CÓ trong tên của một món ("halo", "damascus") → đã nói món nào, không gửi danh sách. */
export function hintsProduct(text: string, sets: ScriptSet[]): boolean {
    const words = (s: string) => new Set(plain(s).split(/[^a-z0-9]+/).filter((w) => w.length >= 4));
    const all = sets.map((s) => words(s.name));
    const said = words(text);
    return all.some((own, i) => [...own].some((w) => said.has(w) && !all.some((o, j) => j !== i && o.has(w))));
}

/** Câu gửi khi khách đã chọn món: bảng giá của món đó, không có thì câu chào hàng. */
export function chosenEntry(entries: KbEntry[], key: string): KbEntry | null {
    const own = ownOf(entries, key);
    return own.find((e) => /\bgia\b|price/.test(topicOf(e))) || own.find(isOpeningEntry) || null;
}

/** Giá mua 1 món: dòng "1 necklace / 1 set / 1 pc", rồi "Now: …", rồi giá đầu tiên không phải giá gốc. */
export function startPrice(content: string): string {
    const lines = String(content || "").split("\n");
    const priceOf = (l?: string) => l?.match(PRICE_IN_TEXT)?.[0] || "";
    const one = lines.find((l) => /(^|[^\d.,])1\s*(necklace|set|pc|piece|item|bracelet|ring|pair|box)s?\b/i.test(l) && priceOf(l));
    const now = String(content || "").match(/\bnow\b[^\d¥$₱]{0,12}((?:AED|SAR|SGD|NT\$|¥|₱|\$)?\s?\d[\d.,]*(?:\s?(?:AED|SAR|SGD|TWD|NTD|円|₫|đ))?)/i)?.[1] || "";
    return priceOf(one) || priceOf(now) || priceOf(lines.find((l) => !/original|was\b|regular/i.test(l) && priceOf(l)));
}

/** Tin danh sách + ảnh đại diện từng món. `photos` rỗng khi có món thiếu ảnh — gửi thiếu một ảnh là lệch số thứ tự. */
export function productMenu(entries: KbEntry[], sets: ScriptSet[], language: string | null | undefined): { text: string; photos: string[] } {
    const [head, foot] = MENU_TEXT[String(language || "").slice(0, 2).toLowerCase()] || MENU_TEXT.en;
    const list = sets.slice(0, MENU_MAX);
    const lines = list.map((s, i) => {
        const e = chosenEntry(entries, s.key);
        const price = e ? startPrice(e.content) : "";
        return `${i + 1}${KEYCAP} ${s.name}${price ? ` – ${price}` : ""}`;
    });
    const photos = list.map((s) => ownOf(entries, s.key).flatMap(scriptPhotos)[0] || "");
    return { text: `${head}\n\n${lines.join("\n")}\n\n${foot}`, photos: photos.every(Boolean) ? photos : [] };
}

const MENU_LINE = new RegExp(`^\\s*([1-9])${KEYCAP.replace("\uFE0F", "\\uFE0F?")}\\s*(.+?)\\s*(?:–.*)?$`, "gmu");

/** Tin danh sách → món theo số ([số, khoá món]). Tin không phải danh sách của page → rỗng. */
function menuLines(text: string, sets: ScriptSet[]): Map<number, string> {
    const out = new Map<number, string>();
    for (const m of String(text || "").matchAll(MENU_LINE)) {
        const hit = sets.find((s) => campKey(s.name) === campKey(m[2]));
        if (hit) out.set(Number(m[1]), hit.key);
    }
    return out;
}

export const menuWasSent = (shopTexts: string[], sets: ScriptSet[]): boolean => shopTexts.some((t) => menuLines(t, sets).size >= 2);

/**
 * Khách trả lời CHỈ một con số ngay sau tin danh sách → món đó. Chỉ xét tin shop GẦN NHẤT: sau khi đã chọn món, "2" là số lượng chứ
 * không phải đổi món.
 */
export function menuChoice(customerText: string, lastShopText: string, sets: ScriptSet[]): string | null {
    const m = String(customerText || "").trim().match(/^(?:no\.?|number|num|#)?\s*([1-9])\uFE0F?\u20E3?\s*(?:po|please|pls)?\s*[.!]*$/i);
    return m ? menuLines(lastShopText, sets).get(Number(m[1])) || null : null;
}

/** Gửi ảnh từng món (một lượt, đúng thứ tự) trước tin danh sách. Lỗi ảnh không làm hỏng lượt — vẫn gửi danh sách chữ. */
export async function sendMenuPhotos(deps: RouterDeps, pageId: string, conversationId: string, turnId: string, urls: string[], trace: TraceStep[]): Promise<void> {
    if (!urls.length) return;
    const key = `${turnId}#menu`;
    try {
        if (!(await deps.store.reserveOutbox(pageId, conversationId, key, `[ảnh danh sách sản phẩm: ${urls.length}]`))) return;
        const got = await Promise.all(urls.map((u) => (deps.fetchPhoto || fetchPhoto)(u).catch(() => null)));
        const files: ImageFile[] = got.flatMap((g, i) => g ? [{ id: -(900_000 + i), mime: g.mime, bytes: g.bytes, filename: `san-pham-${i + 1}.${MIME_EXT[g.mime] || "jpg"}` }] : []);
        if (files.length !== urls.length) {
            await deps.store.finishOutbox(pageId, conversationId, key, "failed", null, "không tải đủ ảnh sản phẩm");
            trace.push({ step: "product_menu", ok: false, detail: "không tải đủ ảnh — chỉ gửi danh sách chữ" });
            return;
        }
        const r = await deps.chat.sendImages(pageId, conversationId, files);
        await deps.store.finishOutbox(pageId, conversationId, key, r.ok ? "sent" : r.ambiguous ? "unknown" : "failed", r.messageId || null, r.error || null);
        trace.push({ step: "product_menu", ok: r.ok, detail: r.ok ? `${files.length} ảnh sản phẩm` : r.error });
    } catch (e) {
        trace.push({ step: "product_menu", ok: false, detail: errText(e) });
    }
}
