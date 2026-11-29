import crypto from "crypto";
import { NextRequest } from "next/server";
import { query } from "@/lib/db";
import { getAccess, unauthorized } from "@/lib/talpha/access";
import { getCredential, saveCredential } from "@/lib/talpha/credentials";
import { maskCredential } from "@/lib/talpha/credential-utils";
import { PANCAKE_TOKEN_VARS } from "@/lib/talpha/pancake";
import { getSettingsOverride, saveSettingsOverride } from "@/lib/ai-chatbot/admin-store";
import { PAGE_STATUS_LABELS } from "@/lib/ai-chatbot/page-policy";
import { normalizeSettings, pickEditable, PROVIDERS, type ProviderName } from "@/lib/ai-chatbot/settings";
import { DRIVERS, PROVIDER_LABELS } from "@/lib/ai-chatbot/providers";
import { sendTelegram, telegramGetMe } from "@/lib/ai-chatbot/telegram";
import {
    aiPort, baseSettings, invalidateSettings, loadSettings, providerKey, runtime, TELEGRAM_TOKEN_VAR, WEBHOOK_SECRET_VAR,
} from "@/lib/ai-chatbot/runtime";
import { tickOnce, workerStatus } from "@/lib/ai-chatbot/worker";
import { bad, ok, readJson, scopeOf, serverError } from "@/lib/ai-chatbot/route-helpers";
import { loadPostalCodes, postalStatus } from "@/lib/ai-chatbot/postal-store";

export const dynamic = "force-dynamic";

// AI Chatbot → Cài đặt (CHỈ giám đốc — API_RULES). GET = cài đặt đang chạy + phần sửa + page + luật POS + có khoá hay chưa
// + worker. PUT = lưu phần sửa (kiểm lỗi, sai → 400, không lưu gì). POST {action} = các nút trên trang.
// Khoá AI + Bot Token Telegram (28/11/2026): nhập ở Quản trị → Khoá kết nối → AI Chatbot (lib/talpha/credentials.ts) — trang này
// không nhận khoá và chỉ trả CÓ / CHƯA, không trả khoá đã che. Chìa webhook vẫn lưu ở đây (api_credentials, MÃ HOÁ).
// Page (chọn / xoá / bật tắt / token page / tải lại page) chuyển sang "Cài đặt theo page" — /api/talpha/ai-chatbot/pages (29/11/2026).
// Sổ luật POS bỏ khỏi trang 29/11/2026 (migration 0011 tắt mọi luật).
const SECRET_ACTIONS = new Set(["rotate_webhook_secret", "reveal_webhook_url"]);

const KEYS_PAGE = "Quản trị → Khoá kết nối → AI Chatbot";

/** URL webhook. `reveal` = false → chìa bị che (GET trả bản che; bản đầy đủ chỉ qua nút "Hiện URL" của người đăng nhập). */
function webhookUrl(reveal = false): string | null {
    const secret = getCredential(WEBHOOK_SECRET_VAR);
    if (!secret) return null;
    const host = (process.env.DASHBOARD_HTTPS_HOST || "").trim();
    return `${host ? `https://${host}` : "https://<địa chỉ dashboard>"}/api/webhooks/pancake?key=${reveal ? secret : maskCredential(secret)}`;
}

export async function GET(req: NextRequest) {
    const a = await getAccess(req);
    if (!a) return unauthorized();
    const scope = scopeOf(a);
    try {
        const S = await loadSettings(true);
        const [override, allPages, queue, kb] = await Promise.all([
            getSettingsOverride(query), runtime().pg.queue.selectedPages(),
            query(`SELECT status, count(*)::int AS n FROM ai_bot_jobs WHERE status IN ('pending', 'running') GROUP BY 1`),
            query(`SELECT count(*) FILTER (WHERE source = 'pos_sync')::int AS products, count(*) FILTER (WHERE source <> 'pos_sync')::int AS other
                FROM ai_kb_entries WHERE enabled AND deleted_at IS NULL`),
        ]);
        const pages = allPages.filter((p) => scope.full || (p.market && scope.codes.includes(p.market)));
        const running = pages.filter((p) => p.enabled).length;
        const liveOverride = pages.filter((p) => p.settings?.mode === "live").length;
        const accountTokens = PANCAKE_TOKEN_VARS.filter((v) => !!getCredential(v)).length;
        const usedProviders = [...new Set([S.classifier.provider, S.generator.provider])];
        // Việc cần làm — tính sẵn để trang hiện một danh sách ngắn thay vì bắt người dùng tự dò từng mục.
        const checklist = [
            { key: "ai_key", ok: usedProviders.every((p) => !!providerKey(p)), label: `Khoá AI ${usedProviders.map((p) => PROVIDER_LABELS[p]).join(" + ")} (${KEYS_PAGE})` },
            { key: "pancake", ok: accountTokens > 0, label: "Token tài khoản Pancake (Quản trị → Khoá kết nối) — token page tự đọc từ đây" },
            { key: "pages", ok: running > 0, label: `Page đang chạy: ${running}/${pages.length} page đã chọn (chọn + bật ở "Cài đặt theo page")` },
            { key: "kb", ok: (kb[0]?.products || 0) + (kb[0]?.other || 0) > 0, label: `Kiến thức: ${kb[0]?.products || 0} sản phẩm POS + ${kb[0]?.other || 0} mục khác` },
            { key: "telegram", ok: !!S.telegram.enabled && !!S.telegram.chat_id && !!getCredential(TELEGRAM_TOKEN_VAR), label: `Telegram báo Sale (tuỳ chọn) — Bot Token ở ${KEYS_PAGE}, Chat ID ở dưới` },
            { key: "enabled", ok: S.enabled, label: S.enabled
                ? `AI đang bật (mặc định ${S.mode === "live" ? "gửi thật" : "thử — chưa gửi"}${liveOverride ? ` · ${liveOverride} page đặt riêng gửi thật` : ""})`
                : "Bật công tắc tổng" },
        ];
        return ok({
            settings: S,
            override,
            base: normalizeSettings(baseSettings(), {}).settings,
            checklist,
            // Page đã chọn — cho ô "page" của sổ luật POS (bảng page đầy đủ ở "Cài đặt theo page").
            pages: pages.map((p) => ({ page_id: p.pageId, name: p.name, market: p.market, enabled: p.enabled, status_label: PAGE_STATUS_LABELS[p.status] })),
            providers: PROVIDERS.map((p) => ({ id: p, label: PROVIDER_LABELS[p] })),
            // Chỉ có / chưa — khoá (kể cả bản che) không rời trang Quản trị.
            keys: {
                deepseek: !!providerKey("deepseek"),
                openai: !!providerKey("openai"),
                gemini: !!providerKey("gemini"),
                telegram: !!getCredential(TELEGRAM_TOKEN_VAR),
            },
            account_tokens: accountTokens,
            webhook_url: webhookUrl(),
            worker: workerStatus(),
            queue: Object.fromEntries(queue.map((r) => [r.status, r.n])),
            // Dữ liệu mã bưu chính (AI lên đơn tự tra mã từ địa chỉ) — nước nào đã nạp, bao nhiêu dòng, lúc nào.
            postal: await postalStatus(S.postal_sources).catch(() => []),
        });
    } catch (e) {
        return serverError(e, "settings GET");
    }
}

export async function PUT(req: NextRequest) {
    const a = await getAccess(req);
    if (!a) return unauthorized();
    // Chìa nội bộ (data/.internal_token) không được bật AI / chuyển live — chỉ người đăng nhập (cùng luật cài đặt chấm công).
    if (!a.full || a.kind === "internal") return bad("Chỉ giám đốc (đăng nhập) sửa cài đặt AI", 403);
    const scope = scopeOf(a);
    try {
        const b = await readJson(req);
        const patch = pickEditable(b?.settings ?? b);
        const cur = (await getSettingsOverride(query)).settings as Record<string, unknown>;
        const merged = { ...cur, ...patch };
        const { settings, errors } = normalizeSettings(baseSettings(), merged);
        if (errors.length) return bad(errors);
        await saveSettingsOverride(query, scope, merged);
        invalidateSettings();
        await loadSettings(true);
        console.log(`[ai-chatbot] ${scope.actor} lưu cài đặt: ${Object.keys(patch).join(", ")} → enabled=${settings.enabled} mode=${settings.mode}`);
        return ok({ ok: true, settings });
    } catch (e: any) {
        if (e?.status) return bad(e.message, e.status);
        return serverError(e, "settings PUT");
    }
}

export async function POST(req: NextRequest) {
    const a = await getAccess(req);
    if (!a) return unauthorized();
    if (!a.full) return bad("Chỉ giám đốc thao tác cài đặt AI", 403);
    const scope = scopeOf(a);
    try {
        const b = await readJson(req);
        const action = String(b?.action || "");
        // Khoá / token / chìa webhook: chỉ NGƯỜI đăng nhập — không chìa nội bộ, không chế độ public (cùng luật credentials/reveal).
        if (a.kind !== "user" && SECRET_ACTIONS.has(action)) return bad("Thao tác với khoá chỉ người dùng đăng nhập làm được", 403);
        if (action === "save_key" || action === "delete_key") {
            return bad(`Khoá AI / Bot Token Telegram nhập ở ${KEYS_PAGE}`, 410);
        }
        if (action === "reload_postal") {
            // Tải lại file mã bưu chính của bưu điện (chạy nền — ~125 nghìn dòng mất chừng một phút); xong thì trạng thái trên trang đổi.
            const S = await loadSettings(true);
            const country = String(b.country || "");
            const src = S.postal_sources[country];
            if (!src) return bad("Nước này chưa khai nguồn mã bưu chính (talpha_rules.json → ai_chatbot.postal_sources)");
            void loadPostalCodes(country, src, scope.actor).catch(() => {});
            return ok({ ok: true, started: true });
        }
        if (action === "list_models") {
            const p = String(b.provider) as ProviderName;
            if (!PROVIDERS.includes(p)) return bad("provider không hợp lệ");
            const key = providerKey(p);
            if (!key) return bad(`Chưa có khoá ${PROVIDER_LABELS[p]}`);
            return ok({ models: await DRIVERS[p].listModels(key, (u, i) => fetch(u, i), 20_000) });
        }
        if (action === "test_provider") {
            const target = b.target === "classifier" ? "classify" : "generate";
            const S = await loadSettings(true);
            const t0 = Date.now();
            const r = await aiPort(() => S, { purposeOverride: "test" }).chat({
                purpose: target, json: true, temperature: 0, maxTokens: 60,
                system: "You are a connection test. Reply with ONLY this JSON: {\"ok\": true, \"lang\": \"vi\"}",
                messages: [{ role: "user", content: "Kiểm tra kết nối. Trả JSON." }],
            });
            return ok({ ok: true, provider: r.provider, model: r.model, latency_ms: Date.now() - t0, tokens: r.inputTokens + r.outputTokens,
                cost_usd: r.costUsd, sample: r.text.slice(0, 200) });
        }
        if (action === "test_telegram") {
            const S = await loadSettings(true);
            const token = getCredential(TELEGRAM_TOKEN_VAR);
            const chatId = String(b.chat_id || S.telegram.chat_id || "");
            const me = await telegramGetMe((u, i) => fetch(u, i), token);
            if (!me.ok) return bad(me.detail);
            const r = await sendTelegram((u, i) => fetch(u, i), token, chatId, `✅ <b>Thử kết nối AI Chatbot</b>\n${me.detail} gửi được vào nhóm này.`);
            return r.ok ? ok({ ok: true, detail: `${me.detail} → đã gửi tin thử` }) : bad(r.error || "Telegram từ chối");
        }
        if (action === "rotate_webhook_secret") {
            await saveCredential(WEBHOOK_SECRET_VAR, crypto.randomBytes(24).toString("hex"), "chìa webhook Pancake", scope.actor);
            return ok({ ok: true, webhook_url: webhookUrl(true) });
        }
        if (action === "reveal_webhook_url") {
            return ok({ ok: true, webhook_url: webhookUrl(true) });
        }
        if (action === "run_now") {
            return ok({ ok: true, ...(await tickOnce()) });
        }
        if (action === "sync_status") {
            return ok({ worker: workerStatus(), runtime: !!runtime() });
        }
        return bad("action không hợp lệ");
    } catch (e: any) {
        if (e?.status) return bad(e.message, e.status);
        if (e?.name === "AiError") return bad(e.message, 502);
        return serverError(e, "settings POST");
    }
}
