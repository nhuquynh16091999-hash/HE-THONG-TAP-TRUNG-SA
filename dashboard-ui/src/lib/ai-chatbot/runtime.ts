// ═══════════════════════════════════════════════════════════════════
// AI Chatbot — ráp các cổng THẬT cho Router ở máy chủ: Postgres (lib/db.ts), Pancake (token page trong Khoá kết nối),
// AI provider (khoá trong Khoá kết nối, trần chi phí, ghi từng lượt gọi), Telegram. Chỉ chạy trong tiến trình Next
// (worker + route) — không import vào trình duyệt.
// ═══════════════════════════════════════════════════════════════════
import { query } from "@/lib/db";
import { getCredential, saveCredential } from "@/lib/talpha/credentials";
import { RULES } from "@/lib/talpha/rules";
import { PANCAKE_TOKEN_VARS } from "@/lib/talpha/pancake";
import { costUsd, normalizeSettings, type AiSettings, type ProviderName } from "./settings";
import { createPgStore, type PgStore } from "./store-pg";
import { createPancakeClient, readAccountPages, type PancakeClient } from "./pancake-client";
import { callModel, DEEPSEEK_SLOT_VARS, PROVIDER_KEY_VARS, RateLimiter } from "./providers";
import { formatEscalation, sendTelegram, TELEGRAM_TOKEN_VAR } from "./telegram";
import { AiError, type AiChatRequest, type AiChatResult, type AiPort, type NotifierPort, type PosPort, type PostalPort } from "./types";
import { createPosPort } from "./pos-orders";
import { createListLookup, createPostalPort } from "./postal-store";
import { createAddressLookup, type AddressLookupPort } from "./address-lookup";
import { createPgFocus } from "./focus-pg";
import { scriptCampOfAd } from "./script-camp-pg";
import { createImageReader, type ImageReadStore } from "./image-read-run";
import { vnDayStart, vnMonthStart, type RouterDeps } from "./router";

/** Khối gốc ở talpha_rules.json → ai_chatbot. */
export function baseSettings(): unknown {
    return (RULES as unknown as { ai_chatbot?: unknown }).ai_chatbot || {};
}

const SETTINGS_TTL = 10_000;
let settingsCache: { at: number; settings: AiSettings; override: Record<string, unknown> } | null = null;

/** Đọc phần sửa trên trang (bảng ai_bot_settings) + gốc → cài đặt. Bảng chưa có (chưa migrate) → gốc (an toàn). */
export async function loadSettings(force = false): Promise<AiSettings> {
    if (!force && settingsCache && Date.now() - settingsCache.at < SETTINGS_TTL) return settingsCache.settings;
    let override: Record<string, unknown> = {};
    try {
        const [r] = await query<{ settings: Record<string, unknown> }>("SELECT settings FROM ai_bot_settings WHERE id = 1");
        override = r?.settings || {};
    } catch (e) {
        console.error("[ai-chatbot] không đọc được ai_bot_settings (chưa migrate 0009?) — dùng cài đặt gốc:", (e as Error).message);
    }
    const { settings } = normalizeSettings(baseSettings(), override);
    settingsCache = { at: Date.now(), settings, override };
    return settings;
}
export function cachedSettings(): AiSettings {
    return settingsCache?.settings || normalizeSettings(baseSettings(), {}).settings;
}
export function invalidateSettings() { settingsCache = null; }

/** Tên khoá token page trong api_credentials (mã hoá). */
export function pageTokenVar(pageId: string): string {
    return `AI_PANCAKE_PAGE_TOKEN_${String(pageId).replace(/[^\w]/g, "_")}`;
}
export { TELEGRAM_TOKEN_VAR };
export const WEBHOOK_SECRET_VAR = "AI_PANCAKE_WEBHOOK_SECRET";

export function providerKey(p: ProviderName, opts?: { deepseekSlot?: 1 | 2 }): string {
    // DeepSeek có 2 ô khoá (30/12/2026). Mỗi page Chatbot Sỹ Anh chọn ô mình dùng — tách số dư / hạn mức. Ô 2 trống thì rơi về ô 1.
    if (p === "deepseek" && opts?.deepseekSlot === 2) {
        const k = getCredential(DEEPSEEK_SLOT_VARS[2]);
        if (k) return k;
    }
    for (const v of PROVIDER_KEY_VARS[p]) {
        const k = getCredential(v);
        if (k) return k;
    }
    return "";
}

// Ô khoá DeepSeek từng page CHỌN (ai_bot_pages.settings.deepseek_key_slot). Nhẹ: TTL 60 giây, đọc nền một lần lúc đầu ca.
let pageSlotCache: { at: number; map: Map<string, 1 | 2> } | null = null;
let pageSlotFetch: Promise<void> | null = null;
async function refreshPageSlots(): Promise<void> {
    try {
        const rows = await query<{ page_id: string; slot: number | null }>(
            "SELECT page_id, (settings->>'deepseek_key_slot')::int AS slot FROM ai_bot_pages WHERE selected",
        );
        pageSlotCache = { at: Date.now(), map: new Map(rows.filter((r) => r.slot === 2).map((r) => [String(r.page_id), 2])) };
    } catch {
        pageSlotCache = { at: Date.now(), map: new Map() };
    }
}
/** Ô khoá DeepSeek của page này (1 hay 2) — đọc từ cache; chưa có thì kéo nền và tạm dùng ô 1. */
export function pageDeepseekSlot(pageId: string | null | undefined): 1 | 2 {
    if (!pageId) return 1;
    if (!pageSlotCache || Date.now() - pageSlotCache.at > 60_000) {
        if (!pageSlotFetch) pageSlotFetch = refreshPageSlots().finally(() => { pageSlotFetch = null; });
    }
    return pageSlotCache?.map.get(String(pageId)) === 2 ? 2 : 1;
}
/** Gọi sau khi page lưu ô khoá mới — để lượt gọi tiếp theo đọc đúng ô. */
export function invalidatePageSlots(): void { pageSlotCache = null; }

// Token tài khoản đọc được page nào (pancake_pages.token_var) — đọc dự phòng ở chế độ shadow.
let tokenVarCache: { at: number; map: Map<string, string> } | null = null;
async function accountTokenVar(pageId: string): Promise<string | null> {
    if (!tokenVarCache || Date.now() - tokenVarCache.at > 60_000) {
        const rows = await query<{ page_id: string; token_var: string | null }>("SELECT page_id, token_var FROM pancake_pages").catch(() => []);
        tokenVarCache = { at: Date.now(), map: new Map(rows.filter((r) => r.token_var).map((r) => [r.page_id, String(r.token_var)])) };
    }
    const v = tokenVarCache.map.get(pageId);
    return v && PANCAKE_TOKEN_VARS.includes(v) ? v : null;
}

type Runtime = { pg: PgStore; pancake: PancakeClient; limiters: Map<string, RateLimiter> };

/** Kho chữ đọc từ ảnh (bảng ai_image_reads, migration 0028) — mỗi tin một dòng. */
const imageReadStore: ImageReadStore = {
    async known(pageId, messageIds) {
        const rows = await query<{ message_id: string; text: string }>(
            "SELECT message_id, text FROM ai_image_reads WHERE page_id = @pageId AND message_id = ANY(@ids::text[])", { pageId, ids: messageIds });
        return new Map(rows.map((r): [string, string] => [String(r.message_id), String(r.text || "")]));
    },
    async save(r) {
        await query(`INSERT INTO ai_image_reads (page_id, conversation_id, message_id, urls, text, provider, model)
                     VALUES (@pageId, @conversationId, @messageId, @urls::text[], @text, @provider, @model)
                     ON CONFLICT (page_id, message_id) DO UPDATE SET urls = EXCLUDED.urls, text = EXCLUDED.text, provider = EXCLUDED.provider,
                         model = EXCLUDED.model, read_at = now()`,
            { pageId: r.pageId, conversationId: r.conversationId, messageId: r.messageId, urls: r.urls, text: r.text, provider: r.provider, model: r.model });
    },
};
const SLOT = Symbol.for("talpha.aiChatbotRuntime");
type Holder = { [SLOT]?: Runtime };

/** Một bộ cổng cho cả tiến trình (giữ trên globalThis — dev hot-reload không đẻ thêm bản). */
export function runtime(): Runtime {
    const g = globalThis as Holder;
    if (g[SLOT]) return g[SLOT]!;
    const pg = createPgStore(query, {
        hasPageToken: (pageId) => !!getCredential(pageTokenVar(pageId)),
        hasAccountToken: (v) => !!v && PANCAKE_TOKEN_VARS.includes(v) && !!getCredential(v),
        // Luật page (page-policy.ts) theo cài đặt hiện tại.
        policy: () => {
            const S = cachedSettings();
            return { live: S.mode === "live", otherBotQuietMs: S.other_bot_quiet_hours * 3600_000,
                errorBackoffMs: S.page_error_backoff_minutes * 60_000 };
        },
    });
    const ownIdsStore = pg.store;
    const pancake = createPancakeClient({
        fetch: (u, i) => fetch(u, i),
        timeoutMs: 20_000,
        auth: async (pageId) => {
            const pageToken = getCredential(pageTokenVar(pageId)) || null;
            const v = pageToken ? null : await accountTokenVar(pageId);
            return { pageToken, accountToken: v ? getCredential(v) || null : null };
        },
        senderContext: async (pageId, conversationId) => ({
            ownSenderNames: cachedSettings().own_sender_names,
            ownMessageIds: await ownIdsStore.ownSentMessageIds(pageId, conversationId),
            ownTexts: await ownIdsStore.ownSentTexts(pageId, conversationId),
        }),
        // Đọc ảnh khách gửi (31/12/2026): chữ đọc được nhớ ở ai_image_reads (migration 0028).
        readImages: createImageReader({
            store: imageReadStore,
            ai: (pageId) => aiPort(() => cachedSettings(), { pageId }),
            fetch: (u, i) => fetch(u, i),
            settings: () => cachedSettings(),
            log: (m) => console.error(m),
        }),
    });
    g[SLOT] = { pg, pancake, limiters: new Map() };
    return g[SLOT]!;
}

/**
 * AI port thật: chọn provider / model theo mục đích (classify → model nhẹ, generate → model chính), soát trần chi phí
 * TRƯỚC khi gọi, ghi mọi lượt gọi (cả lỗi) vào ai_bot_provider_calls.
 */
export function aiPort(settings: () => AiSettings, ctx: { pageId?: string | null; purposeOverride?: AiChatRequest["purpose"] } = {}): AiPort {
    const rt = runtime();
    const port: AiPort & { callWith(req: AiChatRequest, choice: { provider: ProviderName; model: string }): Promise<AiChatResult> } = {
        async chat(req: AiChatRequest): Promise<AiChatResult> {
            const S = settings();
            // Đọc ảnh khách gửi (image-read-run.ts): model nhìn ảnh riêng ở `vision` — không thử model khác (model chữ không xem được ảnh).
            const primary = req.purpose === "classify" ? S.classifier : req.purpose === "vision" ? { provider: S.vision.provider, model: S.vision.model } : S.generator;
            try {
                return await port.callWith(req, primary);
            } catch (e) {
                // Model phân loại (nhẹ) quá tải / lỗi tạm (đo 26/11/2026: gemini-flash-lite-latest 503 "high demand") → thử
                // MỘT lần bằng model trả lời, khỏi rơi xuống bộ phân loại dự phòng rồi chuyển Sale oan.
                const fallback = S.generator;
                const transient = e instanceof AiError && e.retryable && e.code !== "budget";
                if (req.purpose !== "classify" || !transient || (fallback.provider === primary.provider && fallback.model === primary.model)) throw e;
                return await port.callWith(req, fallback);
            }
        },
        async callWith(req: AiChatRequest, choice: { provider: ProviderName; model: string }): Promise<AiChatResult> {
            const S = settings();
            const now = Date.now();
            const [day, month] = await Promise.all([rt.pg.store.costSince(vnDayStart(now)), rt.pg.store.costSince(vnMonthStart(now))]);
            if (day >= S.daily_cost_limit_usd || month >= S.monthly_cost_limit_usd) {
                throw new AiError("budget", `Đã chạm trần chi phí AI (hôm nay $${day.toFixed(4)}, tháng $${month.toFixed(4)})`, false);
            }
            let limiter = rt.limiters.get(choice.provider);
            if (!limiter) { limiter = new RateLimiter(S.provider_rpm); rt.limiters.set(choice.provider, limiter); }
            limiter.setRpm(S.provider_rpm);
            const purpose = ctx.purposeOverride || req.purpose;
            try {
                // DeepSeek: lấy khoá đúng ô page này đã chọn (1 hay 2). Provider khác bỏ qua tham số.
                const deepseekSlot = choice.provider === "deepseek" ? pageDeepseekSlot(ctx.pageId) : undefined;
                const r = await callModel({
                    provider: choice.provider, model: choice.model, apiKey: providerKey(choice.provider, { deepseekSlot }), pricing: S.pricing,
                    // Đọc ảnh nằm trên đường trả lời khách: hạn ngắn, KHÔNG thử lại (lỗi thì tin vẫn là "[ảnh/tệp]", lượt sau đọc lại).
                    maxRetries: req.purpose === "vision" ? 0 : S.max_retries,
                    timeoutMs: (req.purpose === "vision" ? S.vision.timeout_seconds : S.timeout_seconds) * 1000, fetch: (u, i) => fetch(u, i), limiter,
                }, { system: req.system, messages: req.messages, json: req.json, temperature: req.temperature, maxTokens: req.maxTokens, thinking: req.thinking });
                await rt.pg.queue.recordProviderCall({
                    purpose, provider: r.provider, model: r.model, inputTokens: r.inputTokens, outputTokens: r.outputTokens,
                    costUsd: r.costUsd, latencyMs: r.latencyMs, ok: true, pageId: ctx.pageId,
                }).catch((e) => console.error("[ai-chatbot] ghi provider_calls lỗi:", e));
                return r;
            } catch (e) {
                // Lượt lỗi mà hãng vẫn tính tiền (Gemini MAX_TOKENS…) → ghi đúng token + tiền cho trần chi phí.
                const u = e instanceof AiError && e.usage ? e.usage : { inputTokens: 0, outputTokens: 0 };
                await rt.pg.queue.recordProviderCall({
                    purpose, provider: choice.provider, model: choice.model, inputTokens: u.inputTokens, outputTokens: u.outputTokens,
                    costUsd: costUsd(S.pricing, choice.provider, choice.model, u.inputTokens, u.outputTokens),
                    latencyMs: null, ok: false, error: e instanceof Error ? e.message : String(e), pageId: ctx.pageId,
                }).catch(() => {});
                throw e;
            }
        },
    };
    return port;
}

export function telegramNotifier(settings: () => AiSettings): NotifierPort {
    return {
        async notify(p) {
            const S = settings();
            const r = await sendTelegram((u, i) => fetch(u, i), getCredential(TELEGRAM_TOKEN_VAR), S.telegram.chat_id, formatEscalation(p));
            return { ok: r.ok, error: r.error };
        },
    };
}

// ─── Token page TỰ ĐỘNG ───────────────────────────────────────────────
export type PageTokenSyncResult = {
    /** Page (trong danh sách) đọc được token. */
    found: number;
    /** Token mới / đổi đã lưu. */
    saved: number;
    errors: string[];
    /** Số page các tài khoản Pancake đang nối. */
    seen: number;
    /** Page mới thêm vào danh sách (chỉ khi `addNewPages`). */
    added: { page_id: string; name: string }[];
};
let tokenSync: Promise<PageTokenSyncResult> | null = null;
let lastTokenSyncAt = 0;

/**
 * Đọc token page CÓ SẴN của mọi page bằng các token tài khoản Pancake (OFFICIAL: GET /pages?fields=activated{id,name,platform,
 * settings{page_access_token}} — chỉ ĐỌC, KHÔNG sinh mới: sinh mới làm chết token đang dùng ở bot AI Sale cũ / tích hợp
 * khác). Lưu (mã hoá) khi page chưa có token hoặc token đã đổi. Page mới nối Pancake tự có token — không cấu hình tay.
 * Đang chạy thì trả lượt đang chạy; `minGapMs` = không chạy lại nếu vừa chạy.
 *
 * `addNewPages` (nút "Tải lại page" ở Cài đặt AI, 29/11/2026): page tài khoản đang nối mà danh sách (`pancake_pages`) chưa
 * có thì THÊM ngay (tên, nền tảng, token tài khoản đọc được) — khỏi chờ lượt kéo hộp thư. Chỉ thêm dòng mới, không sửa dòng
 * có sẵn: chủ bảng vẫn là `sync/talpha/pancake_inbox_sync.py` (lượt kéo sau tự gán nước + kéo tin cho page mới).
 */
export async function syncPageTokens(actor = "tự đồng bộ", minGapMs = 0, opts: { addNewPages?: boolean } = {}): Promise<PageTokenSyncResult> {
    if (tokenSync && !opts.addNewPages) return tokenSync;
    // Nút bấm cần thêm page — lượt tự động đang chạy không làm việc đó, nên chờ nó xong rồi chạy lượt riêng.
    while (tokenSync) await tokenSync.catch(() => null);
    if (!opts.addNewPages && minGapMs && Date.now() - lastTokenSyncAt < minGapMs) return { found: 0, saved: 0, errors: [], seen: 0, added: [] };
    lastTokenSyncAt = Date.now();
    const run = (async (): Promise<PageTokenSyncResult> => {
        const known = new Set((await query<{ page_id: string }>("SELECT page_id FROM pancake_pages")).map((r) => r.page_id));
        const seen = new Set<string>();
        const withToken = new Set<string>();
        const added: { page_id: string; name: string }[] = [];
        let saved = 0;
        const errors: string[] = [];
        for (const v of PANCAKE_TOKEN_VARS) {
            const acct = getCredential(v);
            if (!acct) continue;
            try {
                for (const p of await readAccountPages((u, i) => fetch(u, i), acct)) {
                    seen.add(p.id);
                    if (!known.has(p.id)) {
                        if (!opts.addNewPages) continue;
                        // Token tài khoản ĐẦU TIÊN thấy page ghi vào token_var — cùng luật bản Python.
                        const rows = await query<{ page_id: string }>(
                            `INSERT INTO pancake_pages (page_id, name, platform, token_var) VALUES (@id, @name, @platform, @tokenVar)
                             ON CONFLICT (page_id) DO NOTHING RETURNING page_id`,
                            { id: p.id, name: p.name, platform: p.platform, tokenVar: v });
                        known.add(p.id);
                        if (rows.length) added.push({ page_id: p.id, name: p.name });
                    }
                    // Hai tài khoản cùng thấy một page: tài khoản đầu có token thắng (khỏi lưu qua lưu lại mỗi lượt).
                    if (!p.pageToken || withToken.has(p.id)) continue;
                    withToken.add(p.id);
                    if (getCredential(pageTokenVar(p.id)) === p.pageToken) continue;
                    await saveCredential(pageTokenVar(p.id), p.pageToken, `tự đọc từ tài khoản Pancake (${v})`, actor);
                    saved++;
                }
            } catch (e) {
                errors.push(`${v}: ${e instanceof Error ? e.message : String(e)}`);
            }
        }
        const found = withToken.size;
        if (saved || added.length || errors.length) {
            console.log(`[ai-chatbot] token page: thấy ${found}, lưu mới ${saved}${added.length ? ` · thêm page: ${added.map((a) => `${a.name} (${a.page_id})`).join(", ")}` : ""}`
                + `${errors.length ? ` · lỗi: ${errors.join("; ")}` : ""}`);
        }
        return { found, saved, errors, seen: seen.size, added };
    })();
    // Lượt mới chỉ bắt đầu khi tokenSync rỗng (vòng while ở trên, không có await xen giữa) → finally luôn nhả đúng lượt của nó.
    tokenSync = run.finally(() => { tokenSync = null; });
    return tokenSync;
}

/** Báo người vận hành qua Telegram (page lỗi, token hết hạn…) — không phải báo Sale theo hội thoại. Lỗi Telegram bỏ qua. */
export async function sendOpsAlert(text: string): Promise<boolean> {
    const S = cachedSettings();
    const token = getCredential(TELEGRAM_TOKEN_VAR);
    if (!S.telegram.enabled || !S.telegram.chat_id || !token) return false;
    const r = await sendTelegram((u, i) => fetch(u, i), token, S.telegram.chat_id, text).catch(() => ({ ok: false }));
    return r.ok;
}

/** Link trong tin Telegram: nhật ký AI của hội thoại trên dashboard + (tuỳ chọn) link Pancake theo mẫu. */
export function conversationLinks(S: AiSettings, pageId: string, conversationId: string) {
    const host = (process.env.DASHBOARD_HTTPS_HOST || "").trim();
    const dashboardUrl = host ? `https://${host}/talpha/ai-logs?conversation_id=${encodeURIComponent(conversationId)}` : null;
    const pancakeUrl = S.pancake_url_template
        ? S.pancake_url_template.replace("{page_id}", encodeURIComponent(pageId)).replace("{conversation_id}", encodeURIComponent(conversationId))
        : null;
    return { dashboardUrl, pancakeUrl };
}

/** Bộ phụ thuộc đầy đủ cho Router (worker dùng) — một bộ cho mỗi job (ghi page vào bảng chi phí). */
export function routerDeps(pageId: string | null = null): RouterDeps {
    const rt = runtime();
    const settings = () => cachedSettings();
    return {
        store: rt.pg.store,
        chat: rt.pancake,
        ai: aiPort(settings, { pageId }),
        notifier: telegramNotifier(settings),
        now: () => Date.now(),
        settings,
        refreshSettings: () => loadSettings(true),
        links: (p, c) => conversationLinks(cachedSettings(), p, c),
        log: (m) => console.log(m),
        pos: posPort(),
        postal: postalPort(),
        focus: createPgFocus(),
        scriptCamp: scriptCampOfAd,
        addressLookup: addressLookupPort(),
    };
}

let addressLookupCache: AddressLookupPort | null = null;
/**
 * Cổng tra địa danh — một bản cho cả tiến trình (giữ bộ đệm + giãn cách gọi). Nước trong address_lookup.offline_countries (Đài Loan) tra
 * danh sách hành chính đã tải về kho (postal-store.ts → createListLookup, không gọi mạng); nước khác hỏi bản đồ (talpha_rules.json →
 * ai_chatbot.address_lookup — chỉ gửi tên địa danh, User-Agent là tên chung, không kèm thông tin của shop / người dùng).
 */
export function addressLookupPort(): AddressLookupPort {
    if (!addressLookupCache) {
        const map = createAddressLookup({ fetch: (u, i) => fetch(u, i), settings: () => cachedSettings().address_lookup, userAgent: "shop-address-lookup/1.0" });
        const list = createListLookup();
        addressLookupCache = {
            search: (country, queries, context) => cachedSettings().address_lookup.offline_countries.includes(country.toLowerCase())
                ? list.search(country, queries, context) : map.search(country, queries),
        };
    }
    return addressLookupCache;
}

let postalPortCache: PostalPort | null = null;
/** Cổng tra mã bưu chính từ địa chỉ (kho postal_codes) — một bản cho cả tiến trình (giữ bộ đệm theo tỉnh). */
export function postalPort(): PostalPort {
    if (!postalPortCache) postalPortCache = createPostalPort(() => cachedSettings().order_countries);
    return postalPortCache;
}

let posPortCache: PosPort | null = null;
/** Cổng POS cho AI lên đơn (tạo đơn + danh mục địa lý) — một bản cho cả tiến trình (giữ bộ đệm kho / tỉnh). */
export function posPort(): PosPort {
    if (!posPortCache) posPortCache = createPosPort(() => cachedSettings().order_countries);
    return posPortCache;
}
