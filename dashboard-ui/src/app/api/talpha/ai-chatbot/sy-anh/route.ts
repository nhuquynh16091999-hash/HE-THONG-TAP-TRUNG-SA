import { NextRequest } from "next/server";
import { query } from "@/lib/db";
import { getAccess, unauthorized } from "@/lib/talpha/access";
import { getCredential } from "@/lib/talpha/credentials";
import { maskCredential } from "@/lib/talpha/credential-utils";
import { PANCAKE_TOKEN_VARS } from "@/lib/talpha/pancake";
import { allProfiles, canSeeProduct, imageCounts, productShops } from "@/lib/talpha/product-profile-store";
import {
    oldBotTurns, pageScripts, pageScriptSets, pageToday, parseTakeoverPatch, readyProducts, savePageTakeover, todayStats, waitingFollowups, type PageLevel,
} from "@/lib/ai-chatbot/admin-takeover";
import { assignCampName, nameGeneralScript, pageCamps, removeScript, scriptCampNames } from "@/lib/ai-chatbot/script-camp-pg";
import { pageLdps } from "@/lib/ai-chatbot/ldp-import";
import { PAGE_STATUS_LABELS } from "@/lib/ai-chatbot/page-policy";
import { applyPageSettings, normalizePageSettings } from "@/lib/ai-chatbot/page-settings";
import { PROVIDER_LABELS } from "@/lib/ai-chatbot/providers";
import { bad, ok, readJson, scopeOf, serverError } from "@/lib/ai-chatbot/route-helpers";
import { invalidatePageSlots, loadSettings, pageTokenVar, providerKey, runtime, syncPageTokens } from "@/lib/ai-chatbot/runtime";
import { countSaleQueue } from "@/lib/ai-chatbot/store-sale-queue";
import { workerStatus } from "@/lib/ai-chatbot/worker";

export const dynamic = "force-dynamic";

// Nhóm mục "Chatbot Sỹ Anh" (22/12/2026; gọn còn 2 tab 28/12/2026) — Tổng quan (có quản lý page) và Cài đặt chung cùng đọc một chỗ.
//   GET  → công tắc tổng, các bước còn thiếu, số hôm nay, mọi page đã chọn (chế độ, sản phẩm chính, chào / nhắc / bình luận), sản phẩm chọn được
//   POST {action: "save", page_ids: [...], level?, takeover?: {opening, followup, comments, product_key}, house_rules?} → lưu cho một / nhiều page
// Luật chat chung + công tắc tổng lưu qua PUT /api/talpha/ai-chatbot/settings. Sửa: chỉ giám đốc đăng nhập.
const PAGE_ID = /^[\w.:-]{1,80}$/;
/** Phần "Các page" nằm ngay trong Tổng quan — bước nào cần sửa page thì cuộn tới đó. */
const PAGES_ANCHOR = "#cac-page";

export async function GET(req: NextRequest) {
    const a = await getAccess(req);
    if (!a) return unauthorized();
    const scope = scopeOf(a);
    try {
        const S = await loadSettings(true);
        const rows = (await runtime().pg.queue.selectedPages()).filter((p) => scope.full || (p.market && scope.codes.includes(p.market)));
        const ids = rows.map((p) => p.pageId);
        const [today, queue, oldBots, waiting, ready, shops, profiles, images, scripts, perPage] = await Promise.all([
            todayStats(query, scope), countSaleQueue(query, scope), oldBotTurns(query, ids), waitingFollowups(query, ids),
            readyProducts(query), productShops(), allProfiles(), imageCounts(), pageScripts(query, ids), pageToday(query, ids),
        ]);
        // Một page nhiều kịch bản (29/12/2026): từng kịch bản theo sản phẩm + camp đang chạy về page và kịch bản máy nhận ra cho camp đó.
        const scriptSets = await pageScriptSets(query, ids);
        const ldps = await pageLdps(query, ids);
        // Sản phẩm của page để gắn camp: kịch bản theo sản phẩm + landing page là sản phẩm riêng (page có từ hai LDP không gắn kịch bản).
        const campSets = new Map<string, { key: string; name: string; campNames: string[] }[]>();
        for (const id of ids) {
            // Page đã có kịch bản theo sản phẩm: landing page không gắn món nào là kiến thức chung, không phải sản phẩm riêng.
            if ((scriptSets.get(id) || []).some((x) => x.key)) for (const x of ldps.get(id) || []) x.product_key = null;
            const own = (ldps.get(id) || []).filter((x) => x.product_key);
            const names = own.length ? await scriptCampNames(id).catch(() => ({} as Record<string, string[]>)) : {};
            const list = [...(scriptSets.get(id) || []).filter((x) => x.key).map((x) => ({ key: x.key, name: x.name, campNames: x.camp_names })),
                ...own.map((x) => ({ key: x.product_key!, name: x.title || x.url, campNames: names[x.product_key!] || [] }))];
            if (list.length) campSets.set(id, list);
        }
        const camps = await pageCamps(rows.map((p) => ({ page_id: p.pageId, name: p.name })), campSets)
            .catch((e) => { console.error("[ai-chatbot] đọc camp của page lỗi:", e instanceof Error ? e.message : e); return new Map(); });
        const products = [...shops.entries()].filter(([k]) => scope.full || canSeeProduct(shops, k, scope.codes)).map(([key, list]) => {
            const p = profiles.get(key);
            return { key, name: p?.info.name || list[0].name, shops: [...new Set(list.map((x) => x.shop))], status: p?.status || "empty",
                ready: ready.get(key) || [], images: images.get(key) || 0 };
        }).sort((x, y) => x.name.localeCompare(y.name, "vi"));
        const byKey = new Map(products.map((p) => [p.key, p]));
        const pages = rows.map((p) => {
            const eff = applyPageSettings(S, p.settings);
            const raw = normalizePageSettings(p.settings).value;
            const product = eff.takeover.product_key ? byKey.get(eff.takeover.product_key) || null : null;
            const level: PageLevel = p.mode === "off" ? "off" : eff.mode;
            return {
                page_id: p.pageId, name: p.name, market: p.market, level, enabled: p.enabled, status: p.status, status_label: PAGE_STATUS_LABELS[p.status],
                health_detail: p.health === "error" ? p.healthDetail : null, has_page_token: p.hasPageToken,
                // Bản che (••••b699) cho ô Token page ở Cài đặt page — chỉ giám đốc thấy; token thật không ra khỏi máy chủ ở đường này.
                page_token_masked: scope.full && p.hasPageToken ? maskCredential(getCredential(pageTokenVar(p.pageId))) : null,
                opening: eff.takeover.opening, followup: eff.takeover.followup, comments: eff.takeover.comments, product_key: eff.takeover.product_key,
                deepseek_key_slot: raw.deepseek_key_slot || 1,
                // AI chào hàng bằng hồ sơ ĐÃ DUYỆT và đã vào kiến thức của đúng nước page này bán.
                product_ready: !!product && !!p.market && product.ready.includes(p.market),
                // Kịch bản Pancake (file Trả lời nhanh) đã tải cho page — nguồn chữ để bot trả lời khi page không chọn sản phẩm chính.
                script: scripts.get(p.pageId) || { count: 0, uploaded_at: null, file: null },
                scripts: scriptSets.get(p.pageId) || [], camps: camps.get(p.pageId) || [], ldps: ldps.get(p.pageId) || [],
                house_rules: scope.full ? normalizePageSettings(p.settings).value.house_rules || "" : null,
                live_test: eff.mode === "live" ? eff.live_test_conversations.length : 0,
                old_bot_turns: oldBots.get(p.pageId) || 0, waiting_followups: waiting.get(p.pageId) || 0,
                today: perPage.get(p.pageId) || { handled: 0, sent: 0, waiting_sale: 0, orders: 0, comments: 0, cost_usd: 0, errors: 0 },
            };
        });
        const on = pages.filter((p) => p.level !== "off");
        const live = pages.filter((p) => p.level === "live");
        const usedProviders = [...new Set([S.classifier.provider, S.generator.provider])];
        // Trạng thái khoá DeepSeek 2 (30/12/2026) — UI báo "ô 2 đang trống" khi page chọn 2 mà máy chủ chưa có khoá.
        const has_deepseek_key_2 = !!getCredential("AI_DEEPSEEK_API_KEY_2");
        const approved = products.filter((p) => p.status === "approved").length;
        const oldBotPages = pages.filter((p) => p.old_bot_turns > 0);
        const names = (xs: { name: string }[]) => xs.slice(0, 3).map((x) => x.name).join(", ") + (xs.length > 3 ? ` và ${xs.length - 3} page nữa` : "");
        // Các bước tới lúc chạy thật, theo đúng thứ tự làm. `optional`: thiếu vẫn chạy được.
        // 28/12/2026 (Sỹ Anh) bỏ hai bước: "Chọn sản phẩm chính cho từng page" — mỗi page tải kịch bản Pancake lên, bot lấy chữ ở đó
        // (sản phẩm chính thành tuỳ chọn); "Báo sale qua Telegram" — bot không trả lời được thì hội thoại nằm CHƯA ĐỌC trên Pancake
        // (router-support.ts → markUnreadForSale), sale xử lý ở đó.
        const steps = [
            { key: "keys", ok: usedProviders.every((p) => !!providerKey(p)) && PANCAKE_TOKEN_VARS.some((v) => !!getCredential(v)),
                label: "Nối AI và Pancake", detail: `Khoá ${usedProviders.map((p) => PROVIDER_LABELS[p]).join(" + ")} và token Pancake`, href: "/admin" },
            { key: "rules", ok: !!S.house_rules.trim(), label: "Dán luật chat chung", detail: S.house_rules.trim() ? `${S.house_rules.trim().length.toLocaleString("vi-VN")} ký tự` : "Chưa có luật nào", href: "/talpha/chatbot-settings?muc=luat" },
            { key: "profiles", ok: approved > 0, label: "Duyệt hồ sơ sản phẩm", detail: `${approved} trên ${products.length} sản phẩm đã duyệt. AI chỉ đọc hồ sơ đã duyệt`, tab: "products" },
            { key: "pages", ok: pages.length > 0, label: "Thêm page", detail: pages.length ? `${pages.length} page, ${on.length} đang bật` : "Chưa thêm page nào", href: PAGES_ANCHOR },
            { key: "oldbot", ok: on.length > 0 && !oldBotPages.length, label: "Tắt kịch bản cũ bên Botcake và Pancake",
                detail: oldBotPages.length ? `Hôm qua tới nay còn thấy tin tự động cũ ở ${names(oldBotPages)}. AI đang nhường những khách đó`
                    : !on.length ? "Bật page trước, bot mới soi được page nào còn tin tự động cũ" : "24 giờ qua chưa thấy tin tự động cũ nào. Bot cũ và AI cùng bật thì khách nhận hai tin", href: PAGES_ANCHOR },
            { key: "live", ok: S.enabled && live.length > 0, label: "Bật bot và chuyển page sang Gửi thật",
                detail: !S.enabled ? "Bot đang tắt toàn bộ" : live.length ? `${live.length} page đang gửi thật` : `${on.length} page đang nghe thử, chưa gửi khách`, href: PAGES_ANCHOR },
        ];
        return ok({
            enabled: S.enabled, can_manage: scope.full && a.kind === "user", steps, today, queue, pages, products,
            house_rules: scope.full ? S.house_rules : null, followup_hours: S.takeover.followup_hours,
            quiet: { start: S.takeover.quiet_start, end: S.takeover.quiet_end }, daily_cost_limit: S.daily_cost_limit_usd ?? null, worker: workerStatus(),
            has_deepseek_key_2,
        });
    } catch (e) {
        return serverError(e, "sy-anh GET");
    }
}

export async function POST(req: NextRequest) {
    const a = await getAccess(req);
    if (!a) return unauthorized();
    if (!a.full || a.kind !== "user") return bad("Chỉ giám đốc đăng nhập mới đổi được", 403);
    const scope = scopeOf(a);
    try {
        const b = await readJson(req);
        // Kịch bản theo sản phẩm của một page: gắn camp ↔ kịch bản, đặt tên cho kịch bản chung, gỡ một kịch bản.
        if (b?.action === "script_camp" || b?.action === "script_name" || b?.action === "script_remove") {
            const pageId = String(b.page_id || "");
            const key = String(b.script_key || "");
            if (!PAGE_ID.test(pageId) || !/^[a-z0-9-]{0,40}$/.test(key)) return bad("Thiếu page hoặc kịch bản");
            if (b.action === "script_camp") {
                if (!String(b.camp_text || "").trim()) return bad("Thiếu tên trong camp");
                await assignCampName(pageId, key, String(b.camp_text), scope.actor);
                return ok({ ok: true });
            }
            if (b.action === "script_name") {
                const r = await nameGeneralScript(pageId, String(b.name || "").replace(/\s+/g, " ").trim().slice(0, 80), scope.actor);
                console.log(`[ai-chatbot] ${scope.actor} đặt tên kịch bản chung của page ${pageId} → ${r.key} (${r.moved} câu)`);
                return ok({ ok: true, ...r });
            }
            if (!key) return bad("Chọn kịch bản cần gỡ");
            const n = await removeScript(pageId, key, scope.actor);
            console.log(`[ai-chatbot] ${scope.actor} gỡ kịch bản ${key} của page ${pageId}: tắt ${n} câu`);
            return ok({ ok: true, disabled: n });
        }
        if (b?.action !== "save") return bad("action không hợp lệ");
        const ids = [...new Set((Array.isArray(b.page_ids) ? b.page_ids : []).map(String))] as string[];
        if (!ids.length || ids.length > 200 || ids.some((x) => !PAGE_ID.test(x))) return bad("Chọn ít nhất một page");
        const { value, errors } = parseTakeoverPatch(b);
        if (errors.length) return bad(errors);
        const key = value.takeover?.product_key;
        if (key && !(await productShops()).has(key)) return bad("Không có sản phẩm này trong Sản phẩm & Kho");
        const saved = await savePageTakeover(query, scope, ids, value);
        if (!saved.length) return bad("Page chưa được thêm vào chatbot", 404);
        if (value.deepseek_key_slot) invalidatePageSlots();
        // Bật page mà chưa có token page → đọc token có sẵn bên Pancake ngay (chỉ đọc, không sinh mới), khỏi chờ worker.
        if (value.level && value.level !== "off" && saved.some((id) => !getCredential(pageTokenVar(id)))) {
            await Promise.race([syncPageTokens(scope.actor, 30_000), new Promise((r) => setTimeout(r, 8_000))])
                .catch((e) => console.error("[ai-chatbot] đọc token page lỗi:", e instanceof Error ? e.message : e));
        }
        console.log(`[ai-chatbot] ${scope.actor} lưu Chatbot Sỹ Anh ${saved.length} page (${saved.slice(0, 5).join(", ")}): `
            + JSON.stringify({ level: value.level, ...value.takeover, ...(value.house_rules !== undefined ? { house_rules: `${value.house_rules.length} ký tự` } : {}) }));
        return ok({ ok: true, saved: saved.length });
    } catch (e: any) {
        if (e?.status) return bad(e.message, e.status);
        return serverError(e, "sy-anh POST");
    }
}
