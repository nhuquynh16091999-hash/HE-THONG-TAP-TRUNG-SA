import { NextRequest } from "next/server";
import { query } from "@/lib/db";
import { getAccess, unauthorized } from "@/lib/talpha/access";
import { getPageSettings, savePageSettings } from "@/lib/ai-chatbot/admin-pages";
import { applyPageSettings, normalizePageSettings } from "@/lib/ai-chatbot/page-settings";
import { canSendLive } from "@/lib/ai-chatbot/settings";
import { KIND_LABELS, STAGE_LABELS, sendAt, worthNurturing, type Stage } from "@/lib/ai-chatbot/nurture";
import { setManualStop } from "@/lib/ai-chatbot/nurture-run";
import { mapNurture, deleteNurture } from "@/lib/ai-chatbot/store-nurture";
import { loadSettings, runtime } from "@/lib/ai-chatbot/runtime";
import { bad, canSeePage, ok, readJson, scopeOf, serverError } from "@/lib/ai-chatbot/route-helpers";

export const dynamic = "force-dynamic";

// 🧠 AI Chatbot → Chăm khách (tab ai-nurture, 22/12/2026 — Tuân: "lập thêm danh sách tỷ lệ chốt đơn cao để chăm lại…"). Bảng ai_nurture
// (migration 0023), worker ghi (nurture-run.ts). Cắt theo nước của người xem.
//   GET                                         → { rows, pages, settings, can_manage, pancake_url_template }
//   POST { action: "delete", page_id, conversation_id } → xoá HẲN khách khỏi danh sách (ai thấy page đó)
//   POST {action: "page", page_id, enabled, mode} → bật / tắt chăm ở page + chế độ (shadow = chỉ soạn · live = gửi thật) — CHỈ giám đốc
//   POST {action: "stop" | "resume", page_id, conversation_id} → Sale dừng / chăm lại một khách
//   POST {action: "draft", page_id, conversation_id} → AI soạn một tin gửi ngay (không chào theo buổi) cho Sale xem, KHÔNG gửi
//   POST {action: "send", page_id, conversation_id, text} → gửi đúng chữ Sale đã xem (ai thấy page đó)
//   POST {action: "scan"}                       → quét ngay một vòng (giám đốc) — không chờ lịch 10 phút
const PAGE_ID = /^[\w.:-]{1,80}$/;
const CONV_ID = /^[\w.:-]{1,120}$/;
const SCOPE = "(@full OR market = ANY(@codes))";

export async function GET(req: NextRequest) {
    const a = await getAccess(req);
    if (!a) return unauthorized();
    const s = scopeOf(a);
    try {
        const S = await loadSettings();
        const rows = await query(`SELECT * FROM ai_nurture WHERE ${SCOPE} AND updated_at > now() - interval '8 days'
            AND (customer_turns >= @minTurns OR jsonb_array_length(plan) > 0)
            ORDER BY score DESC NULLS LAST, updated_at DESC LIMIT 800`, { full: s.full, codes: s.codes, minTurns: S.nurture.min_customer_turns });
        const pages = (await runtime().pg.queue.selectedPages()).filter((p) => s.full || (!!p.market && s.codes.includes(p.market))).map((p) => {
            const PS = applyPageSettings(S, p.settings);
            return { page_id: p.pageId, name: p.name, market: p.market, ai_enabled: p.enabled, nurture_enabled: PS.nurture.enabled,
                nurture_mode: PS.nurture.mode, page_live: PS.mode === "live" && canSendLive(PS, "") && p.hasPageToken };
        });
        const out = rows.map((r) => {
            const n = mapNurture(r);
            const quietFrom = (n.anchorAt ?? 0) + S.nurture.quiet_minutes * 60_000;
            const done = new Set(n.steps.map((x) => x.step));
            const next = n.status === "active" && !n.manualStop ? n.plan.find((p) => !done.has(p.step)) : undefined;
            return {
                page_id: n.pageId, conversation_id: n.conversationId, market: n.market, page_name: n.pageName, customer_name: n.customerName,
                score: n.score, stage: n.stage, stage_label: n.stage ? STAGE_LABELS[n.stage as Stage] || n.stage : null, reason: n.reason, missing: n.missing,
                product: n.product, language: n.language, from_ad: n.fromAd, worth: (n.score !== null && !!n.stage && worthNurturing({ score: n.score, stage: n.stage }, S.nurture.min_score)) || n.plan.length > 0,
                last_customer_at: n.lastCustomerAt ? new Date(n.lastCustomerAt).toISOString() : null,
                status: n.manualStop ? "stopped" : n.status, stop_reason: n.stopReason, manual_stop: n.manualStop,
                steps: n.steps.map((x) => ({ ...x, label: KIND_LABELS[x.kind], at: new Date(x.at).toISOString() })),
                next: next ? { step: next.step, kind: next.kind, label: KIND_LABELS[next.kind], at: new Date(sendAt(next, quietFrom)).toISOString() } : null,
                scored_at: n.scoredAt ? new Date(n.scoredAt).toISOString() : null, updated_at: r.updated_at,
            };
        });
        return ok({
            rows: out, pages, can_manage: s.full && a.kind === "user", pancake_url_template: S.pancake_url_template || null,
            settings: { min_score: S.nurture.min_score, night_at: S.nurture.night_at, morning_at: S.nurture.morning_at, quiet_minutes: S.nurture.quiet_minutes,
                max_per_week: S.nurture.max_per_week, min_customer_turns: S.nurture.min_customer_turns, chase_minutes: S.nurture.chase_minutes, chase_after_customer_minutes: S.nurture.chase_after_customer_minutes, chase_min_score: S.nurture.chase_min_score, ai_enabled: S.enabled },
        });
    } catch (e) {
        if (/relation .*ai_nurture.* does not exist/i.test(String(e))) return bad("Chưa chạy migration 0023_ai_nurture.sql", 503);
        if (/column .*customer_turns.* does not exist/i.test(String(e))) return bad("Chưa chạy migration 0024_ai_nurture_turns.sql", 503);
        return serverError(e, "nurture GET");
    }
}

export async function POST(req: NextRequest) {
    const a = await getAccess(req);
    if (!a) return unauthorized();
    const s = scopeOf(a);
    try {
        const b = await readJson(req);
        const action = String(b?.action || "");
        if (action === "page" || action === "scan") {
            if (!s.full || a.kind !== "user") return bad("Chỉ giám đốc bật / tắt chăm khách", 403);
            if (action === "scan") {
                const { nurtureScanNow } = await import("@/lib/ai-chatbot/nurture-pg");
                const r = await nurtureScanNow();
                console.log(`[ai-chatbot] ${s.actor} quét chăm khách ngay: chấm ${r.scored} · gửi ${r.sent} · soạn thử ${r.shadow}`);
                return ok({ ok: true, result: r });
            }
            const pageId = String(b?.page_id || "");
            if (!PAGE_ID.test(pageId)) return bad("page_id không hợp lệ");
            const mode = b?.mode === "live" ? "live" : "shadow";
            const next: Record<string, unknown> = { ...(await getPageSettings(query, pageId)), nurture: { enabled: b?.enabled === true, mode } };
            const n = normalizePageSettings(next);
            if (n.errors.length) return bad(n.errors);
            if (!(await savePageSettings(query, s, pageId, n.value as Record<string, unknown>))) return bad("Page chưa được chọn", 404);
            console.log(`[ai-chatbot] ${s.actor} chăm khách page ${pageId}: ${b?.enabled === true ? (mode === "live" ? "GỬI THẬT" : "thử") : "tắt"}`);
            return ok({ ok: true });
        }
        if (action === "stop" || action === "resume") {
            const pageId = String(b?.page_id || ""), conversationId = String(b?.conversation_id || "");
            if (!PAGE_ID.test(pageId) || !CONV_ID.test(conversationId)) return bad("Hội thoại không hợp lệ");
            if (!(await canSeePage(s, pageId))) return bad("Page không thuộc nước của bạn", 403);
            const [r] = await query(`SELECT * FROM ai_nurture WHERE page_id = @pageId AND conversation_id = @conversationId`, { pageId, conversationId });
            if (!r) return bad("Không có khách này trong danh sách", 404);
            const row = setManualStop(mapNurture(r), action === "stop", s.actor);
            // Ghi thẳng 3 cột (không qua save(): save giữ "Dừng chăm" khi vòng quét ghi đè cùng lúc).
            await query(`UPDATE ai_nurture SET manual_stop = @stop, status = @status, stop_reason = @reason, updated_at = now()
                WHERE page_id = @pageId AND conversation_id = @conversationId`,
            { pageId, conversationId, stop: row.manualStop, status: row.status, reason: row.stopReason });
            console.log(`[ai-chatbot] ${s.actor} ${action === "stop" ? "dừng" : "chăm lại"} khách ${pageId}/${conversationId}`);
            return ok({ ok: true, status: row.status });
        }
        if (action === "draft" || action === "send") {
            const pageId = String(b?.page_id || ""), conversationId = String(b?.conversation_id || "");
            if (!PAGE_ID.test(pageId) || !CONV_ID.test(conversationId)) return bad("Hội thoại không hợp lệ");
            if (!(await canSeePage(s, pageId))) return bad("Page không thuộc nước của bạn", 403);
            const { nurtureDraft, nurtureSend } = await import("@/lib/ai-chatbot/nurture-pg");
            const r = action === "draft" ? await nurtureDraft(pageId, conversationId) : await nurtureSend(pageId, conversationId, String(b?.text || ""), s.actor);
            if (action === "send") console.log(`[ai-chatbot] ${s.actor} gửi tay tin chăm ${pageId}/${conversationId}: ${r.ok ? "đã gửi" : "không gửi"}`);
            return "error" in r ? bad(r.error, 409) : ok({ ok: true, text: r.text, note: r.note || null });
        }
        if (action === "delete") {
            // Tuân 22/12/2026: "có thêm nút xoá nhé, xoá thì xoá sạch khỏi db luôn".
            const pageId = String(b?.page_id || ""), conversationId = String(b?.conversation_id || "");
            if (!PAGE_ID.test(pageId) || !CONV_ID.test(conversationId)) return bad("Hội thoại không hợp lệ");
            if (!(await canSeePage(s, pageId))) return bad("Page không thuộc nước của bạn", 403);
            if (!(await deleteNurture(query, pageId, conversationId))) return bad("Không có khách này trong danh sách", 404);
            console.log(`[ai-chatbot] ${s.actor} xoá khách ${pageId}/${conversationId} khỏi Chăm khách`);
            return ok({ ok: true });
        }
        return bad("Thao tác không hợp lệ");
    } catch (e) {
        const st = (e as { status?: number }).status;
        if (st) return bad((e as Error).message, st);
        return serverError(e, "nurture POST");
    }
}
