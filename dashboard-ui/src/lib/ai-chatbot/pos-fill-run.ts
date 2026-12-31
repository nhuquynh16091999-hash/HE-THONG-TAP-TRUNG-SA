// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — ĐIỀN ĐƠN POS tạo từ chat, phần chạy (22/12/2026; pos-fill.ts là phần thuần). Worker gọi `runPosFillScan` mỗi
// `pos_fill.scan_minutes` (pos-fill-pg.ts ráp cổng thật). File THUẦN về phụ thuộc như nurture-run.ts — test dùng bản giả.
//
// Mỗi page đã chọn + đang chạy + bật "Điền đơn POS": đơn "Mới" của shop nước page, có mã hội thoại của page, chưa có hàng / địa chỉ →
//   1. Đọc hội thoại (tối đa max_reads_per_scan mỗi vòng; khách chưa nhắn thêm từ lần trước thì không gọi AI lại).
//   2. AI tách tên + địa chỉ (lời nhắc của AI lên đơn). Thiếu phần bắt buộc / AI còn nghi / không khớp tỉnh → "chờ", vòng sau xét lại.
//   3. Tra mã vùng POS, dựng dòng địa chỉ như Sale ghi, chọn marketer theo camp. Chế độ thử: ghi nhật ký. Ghi thật: đọc lại đơn ngay
//      trước khi ghi (vẫn Mới, chưa ai sửa từ lúc liệt kê) → PUT → đọc lại, lệch thì báo "lỗi" cho Sale.
// KHÔNG đụng sản phẩm, tiền, trạng thái. Ghi xong / lỗi thì không ghi lại lần nữa (Sale lo).
// ═══════════════════════════════════════════════════════════════════
import type { AiPort, ChatPort, PageConfig } from "./types";
import { applyPageSettings } from "./page-settings";
import type { AiSettings } from "./settings";
import { buildExtractPrompt, orderLines, parseExtraction } from "./order-prompts";
import { newDraft } from "./order-rules";
import { truncate } from "./text";
import { addressFromPhoto, hasUnreadImage } from "./image-read";
import {
    addressDoubts, addressLine, fillBody, fillMismatches, fillSkip, geoLabel, missingParts, newRecipient, pickMarketer, recentMarketers, resolveFillGeo,
    posUsers, toFillOrder, laterNote, weekendNote, withProvinceGuess, type LaterWish, type GeoLoader, type PosUser,
} from "./pos-fill";

type Raw = Record<string, any>;
const DAY = 86_400_000;
const MIN = 60_000;

export type FillStatus = "waiting" | "shadow" | "filled" | "skipped" | "failed";
export type FillRow = {
    market: string; orderId: string; pageId: string; conversationId: string | null; customerName: string | null;
    status: FillStatus; detail: string | null; address: string | null; recipient: string | null; geo: string | null; marketer: string | null;
    /** Tin cuối của khách lúc đọc lần trước — chưa có tin mới thì không gọi AI lại. */
    seenMessageId: string | null; tries: number; checkedAt: number | null;
};

export interface PosFillPort {
    /** Đơn của shop nước đó: `onlyNew` = chỉ trạng thái "Mới" (100 đơn mới nhất), không thì 100 đơn gần nhất mọi trạng thái. */
    listOrders(market: string, onlyNew: boolean): Promise<Raw[]>;
    getOrder(market: string, orderId: string): Promise<Raw>;
    updateOrder(market: string, orderId: string, body: Raw): Promise<{ ok: boolean; error?: string }>;
    /** Người dùng của shop (GET /shops/{SHOP}/users) — để biết tài khoản POS của marketer camp. Không có = chỉ học từ đơn gần đây. */
    listUsers?(market: string): Promise<Raw[]>;
    geo: GeoLoader;
}
export interface PosFillStore {
    get(market: string, orderId: string): Promise<FillRow | null>;
    save(row: FillRow): Promise<void>;
}
export type PosFillDeps = {
    settings: () => Promise<AiSettings>;
    pages: () => Promise<(Pick<PageConfig, "pageId" | "name" | "market"> & { enabled: boolean; settings: unknown })[]>;
    pos: PosFillPort;
    chat: Pick<ChatPort, "fetchConversation">;
    ai: (pageId: string) => AiPort;
    store: PosFillStore;
    /** Khoá marketer theo tên camp của quảng cáo (kho số fb_ads_all → camp-match.ts). Không có = không chọn theo camp. */
    marketerOfAd?: (adId: string) => Promise<string | null>;
    /** Tên người dùng POS → khoá marketer (talpha_rules.json → pos_marketer_rules / marketers). */
    keyOfPosName?: (name: string) => string | null;
    /** Ngày khách hẹn nhận (tab Khách hẹn). Không có = không ghi chú ngày hẹn. */
    laterOf?: (pageId: string, conversationId: string) => Promise<LaterWish | null>;
    now: () => number;
    log?: (m: string) => void;
};
export type FillScanResult = { pages: number; checked: number; filled: number; shadow: number; waiting: number; errors: string[] };

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function runPosFillScan(deps: PosFillDeps): Promise<FillScanResult> {
    const res: FillScanResult = { pages: 0, checked: 0, filled: 0, shadow: 0, waiting: 0, errors: [] };
    const S0 = await deps.settings();
    if (!S0.enabled) return res;
    const budget = { reads: S0.pos_fill.max_reads_per_scan };
    // Một shop có thể nối nhiều page: liệt kê đơn MỘT lần mỗi nước mỗi vòng.
    const lists = new Map<string, Promise<Raw[]>>();
    const listed = (market: string, onlyNew: boolean) => {
        const k = `${market}|${onlyNew}`;
        if (!lists.has(k)) lists.set(k, deps.pos.listOrders(market, onlyNew));
        return lists.get(k)!;
    };
    // Người dùng shop: đọc MỘT lần mỗi nước mỗi vòng, chỉ khi cần chọn marketer; lỗi → null (học từ đơn gần đây như cũ).
    const users = new Map<string, Promise<PosUser[] | null>>();
    const usersOf = (market: string) => {
        if (!users.has(market)) {
            users.set(market, deps.pos.listUsers ? deps.pos.listUsers(market).then(posUsers).then((u) => (u.length ? u : null)).catch(() => null) : Promise.resolve(null));
        }
        return users.get(market)!;
    };
    for (const page of await deps.pages()) {
        const S = applyPageSettings(S0, page.settings, page.market);
        if (!page.enabled || !S.pos_fill.enabled) continue;
        const market = page.market || "";
        const rule = S.order_countries[market];
        if (!market || !rule) { res.errors.push(`${page.pageId}: nước ${market || "(chưa gán)"} chưa có luật địa chỉ (order_countries)`); continue; }
        res.pages++;
        let orders: Raw[];
        try { orders = await listed(market, true); } catch (e) { res.errors.push(`${page.pageId}: ${errText(e)}`); continue; }
        for (const raw of orders) {
            try {
                await handleOrder(deps, S, page, market, raw, res, budget, () => listed(market, false), () => usersOf(market));
            } catch (e) {
                res.errors.push(`${page.pageId}/#${raw?.id}: ${errText(e)}`);
            }
        }
    }
    if (res.filled || res.shadow || res.errors.length) {
        deps.log?.(`[ai-chatbot] điền đơn POS: ${res.pages} page · đọc ${res.checked} · ghi ${res.filled} · thử ${res.shadow} · chờ ${res.waiting}`
            + `${res.errors.length ? ` · lỗi: ${res.errors.slice(0, 3).join("; ")}` : ""}`);
    }
    return res;
}

async function handleOrder(deps: PosFillDeps, S: AiSettings, page: Pick<PageConfig, "pageId" | "name" | "market">, market: string, raw: Raw,
    res: FillScanResult, budget: { reads: number }, recentOrders: () => Promise<Raw[]>, shopUsers: () => Promise<PosUser[] | null>) {
    const F = S.pos_fill;
    const rule = S.order_countries[market];
    const now = deps.now();
    const o = toFillOrder(raw);
    const skip = fillSkip(o, page.pageId, now, F.max_age_hours);
    if (skip === "") return;                                      // đơn page khác / không từ chat
    const prev = await deps.store.get(market, o.id);
    const live = F.mode === "live";
    if (prev && (prev.status === "filled" || prev.status === "failed" || prev.status === "skipped" || (prev.status === "shadow" && !live))) return;
    const base: FillRow = prev || {
        market, orderId: o.id, pageId: page.pageId, conversationId: o.conversationId, customerName: o.billName || null, status: "waiting", detail: null,
        address: null, recipient: null, geo: null, marketer: null, seenMessageId: null, tries: 0, checkedAt: null,
    };
    // Sale đã tự điền / đổi trạng thái / đơn quá cũ: dòng đang chờ thì đóng lại, chưa có dòng thì thôi.
    if (skip !== null) {
        if (prev) await deps.store.save({ ...prev, status: "skipped", detail: skip, checkedAt: now });
        return;
    }
    if (prev?.checkedAt && now - prev.checkedAt < F.recheck_minutes * MIN && prev.status === "waiting") return;
    if (budget.reads <= 0) return;
    budget.reads--;
    res.checked++;
    const wait = async (detail: string, seen: string | null = base.seenMessageId) => {
        res.waiting++;
        await deps.store.save({ ...base, status: "waiting", detail, seenMessageId: seen, tries: base.tries + 1, checkedAt: now });
    };

    // Khách gửi ẢNH địa chỉ / hoá đơn cửa hàng nhận hàng thay vì gõ → đọc ảnh luôn (image-read.ts, 31/12/2026).
    const snap = await deps.chat.fetchConversation(page.pageId, o.conversationId!, { sinceMs: (o.insertedAt || now) - 2 * DAY, images: "read" });
    const msgs = snap.messages.filter((m) => m.kind !== "system");
    const lastCustomer = [...msgs].reverse().find((m) => m.kind === "customer");
    if (!lastCustomer) return wait("hội thoại chưa có tin của khách");
    // Còn ảnh khách gửi chưa đọc được (lỗi / chưa tới lượt thử lại): xét tiếp nhưng KHÔNG chốt "đã xem tới tin này" — đọc được ảnh thì xét lại.
    const seenId = hasUnreadImage(msgs, now, S.vision) ? null : lastCustomer.id;
    // Khách chưa nhắn thêm từ lần trước (lần đó thiếu địa chỉ) → khỏi gọi AI lại.
    if (prev?.status === "waiting" && prev.seenMessageId === lastCustomer.id) {
        await deps.store.save({ ...base, checkedAt: now });
        return;
    }

    // ── AI tách tên + địa chỉ (cả hội thoại — SĐT đã che, không cần) ──
    const p = buildExtractPrompt({
        pageName: page.name, market, catalog: [], draft: newDraft(page.pageId, o.conversationId!, market), fresh: true,
        history: orderLines(msgs.slice(0, -8), rule, 30), turn: orderLines(msgs.slice(-8), rule, 8), addressHelp: rule.address_help,
        inferProvince: !!rule.infer_province,
        // Nước được tra địa danh: AI chat đọc lại địa chỉ đầy đủ rồi hỏi khách — khách xác nhận thì phần shop bổ sung tính là khách đã đưa.
        shopConfirm: !!rule.lookup_country,
    });
    const ai = deps.ai(page.pageId);
    let ex = null;
    try {
        const r = await ai.chat({ purpose: "classify", system: p.system, messages: [{ role: "user", content: p.user }], json: true, temperature: 0, maxTokens: 700 });
        ex = parseExtraction(r.text);
    } catch (e) {
        return wait(`AI lỗi: ${truncate(errText(e), 120)}`, null);
    }
    if (!ex) return wait("AI trả sai khuôn", null);
    if (ex.cancel) {
        await deps.store.save({ ...base, status: "skipped", detail: "khách không đặt nữa — để Sale", seenMessageId: lastCustomer.id, tries: base.tries + 1, checkedAt: now });
        return;
    }
    // Khách không ghi tỉnh mà khu chỉ thuộc một tỉnh (nước bật infer_province) → dùng tỉnh AI suy, nhật ký ghi rõ để Sale soát.
    const { address: addr, guessed } = withProvinceGuess(ex.address, ex.province_guess, rule);
    const missing = missingParts(addr, rule);
    if (missing.length) return wait(`khách chưa gửi đủ địa chỉ: thiếu ${missing.map((k) => rule.labels?.[`address.${k}`] || k).join(", ")}`, seenId);
    const doubts = addressDoubts(ex.address_issues);
    if (doubts.length) return wait(`AI còn nghi địa chỉ: ${truncate(doubts.join("; "), 200)}`, seenId);
    const geo = await resolveFillGeo(addr!, rule.country_code, deps.pos.geo);
    if (!geo) return wait(`không khớp tỉnh / tiểu vương quốc "${addr?.province || addr?.province_en || ""}" với danh mục POS`, seenId);
    const address = addressLine(addr!, geo.province.name, F.country_names[market] || null);
    const guessNote = guessed ? `${rule.labels?.["address.province"] || "tỉnh"} máy suy từ khu: ${geo.province.name} (khách không ghi) — Sale soát lại`
        // Shop đọc lại địa chỉ đầy đủ, khách đã xác nhận (25/12/2026) — ghi rõ để Sale biết phần khu / emirate không phải chữ khách gõ.
        : ex.address_confirmed ? "địa chỉ shop đọc lại, khách đã xác nhận" : null;
    // Không đọc được ngày hẹn thì chờ lượt sau: điền đơn thiếu ngày là Sale gửi sớm.
    let later: LaterWish | null = null;
    try { later = (await deps.laterOf?.(page.pageId, o.conversationId!)) || null; } catch (e) { return wait(`không đọc được ngày khách hẹn: ${truncate(errText(e), 120)}`, null); }
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: rule.timezone || "UTC" }).format(now);
    const late = laterNote(later, today), weekend = weekendNote(msgs);
    // Phần địa chỉ chỉ có trong ẢNH khách gửi (máy đọc, khách không gõ) → ghi chú trên đơn POS để Sale soát trước khi gửi (31/12/2026).
    const photo = addressFromPhoto([addr?.street, addr?.building, addr?.ward, addr?.district, addr?.city, addr?.province, addr?.post_code], msgs)
        ? "Địa chỉ máy đọc từ ẢNH khách gửi — Sale soát lại trước khi gửi" : null;
    const wish = [late, weekend, photo].filter(Boolean).join("\n") || null;
    const wishLabel = [late && "ngày hẹn", weekend && "giao cuối tuần", photo && "địa chỉ từ ảnh"].filter(Boolean).join(" + ");
    const recipient = newRecipient(ex.name, String(o.shipping.full_name || o.billName || ""));

    // ── Marketer theo camp của quảng cáo khách bấm (chỉ khi đơn chưa có) ──
    let marketer: { id: string; name: string } | null = null;
    if (!raw.pke_mkter && !raw.marketer && deps.keyOfPosName) {
        const adId = raw.ad_id ? String(raw.ad_id) : null;
        const campaignKey = adId && deps.marketerOfAd ? await deps.marketerOfAd(adId).catch(() => null) : null;
        if (adId || campaignKey) {
            marketer = pickMarketer({ adId, campaignKey, recent: recentMarketers(await recentOrders().catch(() => [])),
                users: campaignKey ? await shopUsers() : null, keyOf: deps.keyOfPosName });
        }
    }
    const found = { address, recipient, geo: geoLabel(geo), marketer: marketer?.name || null, seenMessageId: lastCustomer.id };

    if (!live) {
        res.shadow++;
        await deps.store.save({ ...base, ...found, status: "shadow",
            detail: [`chế độ thử — chưa ghi vào POS${wish ? ` (sẽ ghi chú ${wishLabel})` : ""}`, guessNote].filter(Boolean).join(" · "), tries: base.tries + 1, checkedAt: now });
        return;
    }
    // ── Ghi thật: đơn phải còn y như lúc liệt kê ──
    const fresh = toFillOrder(await deps.pos.getOrder(market, o.id));
    const still = fillSkip(fresh, page.pageId, now, F.max_age_hours);
    if (still !== null || fresh.updatedAt !== o.updatedAt) {
        await deps.store.save({ ...base, ...found, status: "skipped", detail: still || "đơn vừa đổi trên POS (Sale đang làm) — không ghi", checkedAt: now });
        return;
    }
    const body: Raw = { ...fillBody(fresh, { address, geo, recipient, countryCode: rule.country_code, wish }), ...(marketer ? { pke_mkter: marketer.id } : {}) };
    const put = await deps.pos.updateOrder(market, o.id, body).catch((e) => ({ ok: false, error: errText(e) }));
    const saved = await deps.pos.getOrder(market, o.id).catch(() => null);
    const bad = saved ? fillMismatches(body, saved) : ["không đọc lại được đơn"];
    if (saved && marketer && String(saved.pke_mkter || "") !== marketer.id) bad.push("marketer");
    if (saved && wish && !String(saved.note || "").includes(wish)) bad.push(`ghi chú ${wishLabel}`);
    if (!put.ok || bad.length) {
        await deps.store.save({ ...base, ...found, status: "failed",
            detail: truncate(`${put.ok ? "" : `POS từ chối: ${put.error || ""} · `}${bad.length ? `POS lưu lệch: ${bad.join(", ")}` : ""}`, 300), tries: base.tries + 1, checkedAt: now });
        return;
    }
    res.filled++;
    await deps.store.save({ ...base, ...found, status: "filled",
        detail: [wish ? `đã ghi chú ${wishLabel}` : null, guessNote].filter(Boolean).join(" · ") || null, tries: base.tries + 1, checkedAt: now });
}
