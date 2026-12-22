import { NextRequest } from "next/server";
import { query } from "@/lib/db";
import { getAccess, unauthorized } from "@/lib/talpha/access";
import { createPosFillStore } from "@/lib/ai-chatbot/store-pos-fill";
import { MARKET_CODE } from "@/lib/talpha/access-rules";
import { getCredential, saveCredential } from "@/lib/talpha/credentials";
import { maskCredential } from "@/lib/talpha/credential-utils";
import { requestInboxSync } from "@/lib/talpha/inbox-sync";
import { setPageMode } from "@/lib/ai-chatbot/admin-store";
import {
    candidatePages, copyPage, getPageSettings, pageSummaries, savePageSettings, selectPage, unselectPage,
} from "@/lib/ai-chatbot/admin-pages";
import { normalizePageSettings, PAGE_SETTING_KEYS } from "@/lib/ai-chatbot/page-settings";
import { PAGE_STATUS_LABELS } from "@/lib/ai-chatbot/page-policy";
import { PANCAKE_PUBLIC_V1 } from "@/lib/ai-chatbot/pancake-client";
import { loadSettings, pageTokenVar, runtime, syncPageTokens } from "@/lib/ai-chatbot/runtime";
import { bad, canSeePage, ok, readJson, scopeOf, serverError } from "@/lib/ai-chatbot/route-helpers";
import { productOptions } from "@/lib/talpha/camp-products-store";
import { countryOf } from "@/lib/talpha/product-profile";
import { allProfiles } from "@/lib/talpha/product-profile-store";

export const dynamic = "force-dynamic";

// 🧠 AI Chatbot → Cài đặt theo page (29/11/2026, migration 0011). Chỉ page ĐÃ CHỌN mới hiện + mới được AI xét — hộp thư Pancake có
// nhiều page rác.
//   GET                          → page đã chọn: trạng thái, công tắc, token (bản che), số kiến thức / trả lời nhanh / lượt AI 7 ngày
//   GET ?candidates=1&q=         → page CHƯA chọn để thêm (tìm không dấu)
//   GET ?settings=<page_id>      → cài đặt riêng của page + giá trị chung đang dùng (trang hiện "theo chung: …")
//   POST {action: "select", page_id}          → chọn (page mới chọn mặc định TẮT)
//   POST {action: "remove", page_id}          → "xoá" = bỏ chọn (kiến thức, nhật ký, token giữ nguyên)
//   POST {action: "set_mode", page_id, mode}  → bật / tắt AI (on / off)
//   POST {action: "set_market", page_id, market} → nước chọn tay (mã shop: TW, JP…; rỗng = theo tên camp quảng cáo) — migration 0015
//   POST {action: "reload"}                   → hỏi Pancake: thêm page mới nối vào hộp thư + đọc token page (syncPageTokens)
//   POST {action: "reveal_token", page_id}    → token page thật (ghi log ai xem)
//   POST {action: "save_token", page_id, token} → dán tay token page (thử với Pancake trước khi lưu)
//   POST {action: "save_settings", page_id, settings} → lưu cài đặt riêng (thay cả phần riêng; khoá bỏ = theo chung). Không gửi
//        khoá `product` thì GIỮ món đang có (món lưu ở tab "Sản phẩm & camp" — save_product, 21/12/2026); `nurture` cũng vậy (tab Chăm khách).
//   POST {action: "save_product", page_id, product: {key, greeting}} → CHỈ đổi món mặc định + chào hàng của page, phần khác giữ nguyên
//   POST {action: "copy_from", page_id, from_page_id, what: {settings, kb, images, tests}} → chép từ page khác
// Xem: người có tab (page thuộc nước của mình); thao tác: CHỈ giám đốc ĐĂNG NHẬP (không chìa nội bộ / chế độ công khai — có token).
const PAGE_ID = /^[\w.:-]{1,80}$/;

export async function GET(req: NextRequest) {
    const a = await getAccess(req);
    if (!a) return unauthorized();
    const scope = scopeOf(a);
    const sp = req.nextUrl.searchParams;
    try {
        const settingsFor = sp.get("settings");
        if (settingsFor) {
            if (!PAGE_ID.test(settingsFor)) return bad("page không hợp lệ");
            if (!(await canSeePage(scope, settingsFor))) return bad("Page không thuộc nước của bạn", 403);
            const S = await loadSettings(true);
            const general = Object.fromEntries(PAGE_SETTING_KEYS.map((k) => [k, (S as unknown as Record<string, unknown>)[k]]));
            if (!scope.full) general.live_test_conversations = [];
            general.handoff_messages = S.handoff_messages;     // câu chờ mặc định theo ngôn ngữ — trang hiện cho người dùng xem
            general.handoff_messages_order = S.handoff_messages_order;
            general.order_markets = Object.keys(S.order_countries);                 // nước đã có luật SĐT / địa chỉ cho AI lên đơn
            // Nước máy TỰ TRA mã bưu chính từ địa chỉ · Telegram báo Sale có bật không (đơn lỗi / không rõ chỉ tới Sale qua Telegram).
            general.postal_markets = Object.entries(S.order_countries).filter(([, r]) => r.postal_lookup).map(([k]) => k);
            general.telegram_on = !!S.telegram.enabled && !!S.telegram.chat_id;
            // Món chọn làm món mặc định của page (chat theo sản phẩm, 21/12/2026): món bán ở nước của page, kèm hồ sơ đã duyệt chưa.
            const [pm] = await query<{ market: string | null }>("SELECT market FROM pancake_pages WHERE page_id = @p", { p: settingsFor });
            const country = pm?.market ? countryOf(pm.market) : null;
            const profiles = await allProfiles();
            const products = (await productOptions()).filter((o) => !country || o.countries.includes(country))
                .map((o) => ({ key: o.key, name: o.name, approved: profiles.get(o.key)?.status === "approved" }));
            // Điền đơn POS (22/12/2026): 30 lần xét đơn gần nhất của page — hiện dưới mục "Điền đơn POS tạo từ chat".
            const posFills = await createPosFillStore(query).recent(settingsFor, 30).catch(() => []);
            return ok({ settings: await getPageSettings(query, settingsFor), general, products, pos_fills: posFills });
        }
        if (sp.get("candidates") === "1") {
            const search = (sp.get("q") || "").trim().slice(0, 100) || null;
            return ok({ pages: await candidatePages(query, scope, search, 60) });
        }
        const rows = (await runtime().pg.queue.selectedPages())
            .filter((p) => scope.full || (p.market && scope.codes.includes(p.market)));
        const sums = await pageSummaries(query, rows.map((p) => p.pageId));
        const manual = await manualMarkets(rows.map((p) => p.pageId));
        const pages = rows.map((p) => ({
            page_id: p.pageId, name: p.name, market: p.market, platform: p.platform, market_manual: manual.has(p.pageId),
            on: p.mode !== "off", enabled: p.enabled, status: p.status, status_label: PAGE_STATUS_LABELS[p.status],
            health_detail: p.health === "error" ? p.healthDetail : null,
            has_page_token: p.hasPageToken,
            // Bản che (••••b699) — token thật chỉ ra qua nút con mắt (reveal_token, ghi log).
            page_token_masked: p.hasPageToken ? maskCredential(getCredential(pageTokenVar(p.pageId))) : null,
            last_poll_at: p.lastPollAt ? new Date(p.lastPollAt).toISOString() : null,
            selected_at: p.selectedAt ? new Date(p.selectedAt).toISOString() : null, selected_by: p.selectedBy,
            ...sums.get(p.pageId),
        }));
        return ok({ pages, can_manage: scope.full, can_token: a.kind === "user" && scope.full, market_codes: marketChoices() });
    } catch (e) {
        return serverError(e, "pages GET");
    }
}

/** Nước chọn được cho page: mã shop của mọi nước trong luật (TW, SG, AE, JP, VN, AEL…) kèm tên khoá nước. */
function marketChoices(): { code: string; name: string }[] {
    return Object.entries(MARKET_CODE).map(([name, code]) => ({ code, name }));
}

/** Page nào đang chọn nước TAY. Máy chủ chưa chạy migration 0015 → coi như chưa page nào (trang vẫn mở). */
async function manualMarkets(ids: string[]): Promise<Set<string>> {
    if (!ids.length) return new Set();
    try {
        const rows = await query<{ page_id: string }>(
            `SELECT page_id FROM pancake_pages WHERE page_id = ANY(@ids) AND market_override IS NOT NULL`, { ids });
        return new Set(rows.map((r) => r.page_id));
    } catch {
        return new Set();
    }
}

async function verifyPageToken(pageId: string, token: string): Promise<string | null> {
    try {
        const r = await fetch(`${PANCAKE_PUBLIC_V1}/pages/${encodeURIComponent(pageId)}/tags?page_access_token=${encodeURIComponent(token)}`,
            { cache: "no-store", signal: AbortSignal.timeout(20_000) });
        const j = await r.json().catch(() => null);
        if (!r.ok || !j || j.success === false) return `Pancake từ chối token: ${j?.message || `HTTP ${r.status}`}`;
        return null;
    } catch {
        return "Không gọi được Pancake để thử token";
    }
}

export async function POST(req: NextRequest) {
    const a = await getAccess(req);
    if (!a) return unauthorized();
    if (!a.full) return bad("Chỉ giám đốc chọn / xoá / bật tắt page", 403);
    const scope = scopeOf(a);
    try {
        const b = await readJson(req);
        const action = String(b?.action || "");
        if (a.kind !== "user") {
            return bad("Thao tác này chỉ người dùng đăng nhập làm được", 403);
        }
        const pageId = String(b?.page_id || "");
        if (action !== "reload" && !PAGE_ID.test(pageId)) return bad("page_id không hợp lệ");

        if (action === "select") {
            if (!(await selectPage(query, scope, pageId))) return bad("Page không có trong hộp thư Pancake — bấm Tải lại từ Pancake", 404);
            console.log(`[ai-chatbot] ${scope.actor} chọn page ${pageId}`);
            return ok({ ok: true });
        }
        if (action === "remove") {
            if (!(await unselectPage(query, scope, pageId))) return bad("Page không có trong danh sách", 404);
            console.log(`[ai-chatbot] ${scope.actor} bỏ chọn page ${pageId}`);
            return ok({ ok: true });
        }
        if (action === "set_mode") {
            const mode = String(b.mode || "");
            if (mode !== "on" && mode !== "off") return bad("Công tắc phải là on / off");
            const [p] = await query<{ selected: boolean }>(`SELECT selected FROM ai_bot_pages WHERE page_id = @pageId`, { pageId });
            if (!p?.selected) return bad("Page chưa được chọn — thêm page trước", 404);
            await setPageMode(query, scope, pageId, mode);
            return ok({ ok: true });
        }
        if (action === "set_market") {
            // Nước chọn tay thắng luật tự gán theo tên camp (vòng kéo hộp thư giữ nguyên — save_page). Đổi nước = đổi sản phẩm POS,
            // luật SĐT / địa chỉ lên đơn, giờ địa phương của AI và leader nào thấy page (tab Tin nhắn, AI Chatbot).
            const code = b.market == null ? "" : String(b.market).trim().toUpperCase();
            const codes = Object.values(MARKET_CODE);
            if (code && !codes.includes(code)) return bad(`Nước không hợp lệ — chọn một trong ${codes.join(", ")}`);
            const rows = await query<{ page_id: string }>(code
                ? `UPDATE pancake_pages SET market_override = @code, market = @code, updated_at = now() WHERE page_id = @pageId RETURNING page_id`
                : `UPDATE pancake_pages SET market_override = NULL, updated_at = now() WHERE page_id = @pageId RETURNING page_id`,
            { pageId, code });
            if (!rows.length) return bad("Page không có trong hộp thư Pancake — bấm Tải lại từ Pancake", 404);
            // Bỏ chọn tay: nước tự gán (luật ở bản Python) lấy lại ở lượt kéo hộp thư — xếp ngay một lượt (máy chủ ≤ 1 phút).
            const inbox = code ? { queued: false } : await requestInboxSync(scope.actor);
            console.log(`[ai-chatbot] ${scope.actor} đặt nước page ${pageId}: ${code || "theo tên camp"}`);
            return ok({ ok: true, market: code || null, inbox_sync_queued: inbox.queued });
        }
        if (action === "reload") {
            // Hỏi Pancake ngay các tài khoản đang nối page nào → thêm page mới vào hộp thư + đọc token page. Page mới chưa có nước
            // (luật gán nước theo tên camp nằm ở bản Python) → xếp một lượt kéo hộp thư để gán nước + kéo tin (máy chủ ≤ 1 phút;
            // Docker cần service scheduler đang chạy).
            const r = await syncPageTokens(scope.actor, 0, { addNewPages: true });
            const inbox = r.added.length ? await requestInboxSync(scope.actor) : { queued: false };
            return ok({ ok: true, ...r, inbox_sync_queued: inbox.queued });
        }
        if (action === "reveal_token") {
            const token = getCredential(pageTokenVar(pageId));
            console.log(`[ai-chatbot] ${scope.actor} xem token page ${pageId}`);
            return ok({ ok: true, page_id: pageId, token: token || "" });
        }
        if (action === "save_token") {
            const token = String(b.token || "").trim();
            if (token.length < 10 || token.length > 1000) return bad("Token không hợp lệ");
            const err = await verifyPageToken(pageId, token);
            if (err) return bad(err);
            await saveCredential(pageTokenVar(pageId), token, `token page ${pageId}`, scope.actor);
            return ok({ ok: true });
        }
        if (action === "save_settings") {
            const incoming: Record<string, unknown> = b.settings && typeof b.settings === "object" ? { ...b.settings } : {};
            // Món (tab "Sản phẩm & camp") và Chăm khách (tab Chăm khách) lưu ở chỗ khác — form không gửi thì giữ nguyên.
            if (!("product" in incoming) || !("nurture" in incoming)) {
                const cur = await getPageSettings(query, pageId);
                if (!("product" in incoming) && cur.product !== undefined) incoming.product = cur.product;
                if (!("nurture" in incoming) && cur.nurture !== undefined) incoming.nurture = cur.nurture;
            }
            const n = normalizePageSettings(incoming);
            if (n.errors.length) return bad(n.errors);
            if (!(await savePageSettings(query, scope, pageId, n.value as Record<string, unknown>))) return bad("Page chưa được chọn", 404);
            console.log(`[ai-chatbot] ${scope.actor} lưu cài đặt riêng page ${pageId}: ${Object.keys(n.value).join(", ") || "(về theo chung)"}`);
            return ok({ ok: true, settings: n.value });
        }
        if (action === "save_product") {
            const key = String(b.product?.key || "").trim().slice(0, 120);
            const greeting = b.product?.greeting === true;
            const next: Record<string, unknown> = { ...(await getPageSettings(query, pageId)) };
            if (key || greeting) next.product = { key, greeting }; else delete next.product;
            const n = normalizePageSettings(next);
            if (n.errors.length) return bad(n.errors);
            if (!(await savePageSettings(query, scope, pageId, n.value as Record<string, unknown>))) return bad("Page chưa được chọn", 404);
            console.log(`[ai-chatbot] ${scope.actor} đổi món page ${pageId}: ${key || "(không có)"}${greeting ? " · AI chào hàng" : ""}`);
            return ok({ ok: true, product: (n.value as Record<string, unknown>).product ?? null });
        }
        if (action === "copy_from") {
            const from = String(b.from_page_id || "");
            if (!PAGE_ID.test(from) || from === pageId) return bad("Chọn page nguồn khác page này");
            const w = b.what && typeof b.what === "object" ? b.what : {};
            const what = { settings: w.settings !== false, kb: w.kb !== false, images: w.images !== false, tests: w.tests !== false };
            const [t] = await query<{ selected: boolean }>(`SELECT selected FROM ai_bot_pages WHERE page_id = @pageId`, { pageId });
            if (!t?.selected) return bad("Page đích chưa được chọn — thêm page trước", 404);
            const r = await copyPage(query, scope, from, pageId, what);
            runtime().pg.invalidateKb();
            console.log(`[ai-chatbot] ${scope.actor} chép page ${from} → ${pageId}: ${JSON.stringify(r)}`);
            return ok({ ok: true, ...r });
        }
        return bad("action không hợp lệ");
    } catch (e: any) {
        if (e?.status) return bad(e.message, e.status);
        return serverError(e, "pages POST");
    }
}
