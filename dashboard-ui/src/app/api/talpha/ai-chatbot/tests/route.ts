import { NextRequest } from "next/server";
import { query } from "@/lib/db";
import { getAccess, unauthorized } from "@/lib/talpha/access";
import { canWriteKbScope } from "@/lib/ai-chatbot/admin-store";
import { addTestCase, deleteTestCase, listTestCases, saveTestResult } from "@/lib/ai-chatbot/admin-pages";
import { runSandbox } from "@/lib/ai-chatbot/sandbox-run";
import { loadSettings, runtime } from "@/lib/ai-chatbot/runtime";
import { vnDayStart } from "@/lib/ai-chatbot/router";
import { bad, canSeePage, ok, readJson, scopeOf, serverError } from "@/lib/ai-chatbot/route-helpers";

export const dynamic = "force-dynamic";

// 🧠 AI Chatbot → Cài đặt theo page → Chạy thử → "Bộ câu hỏi mẫu" (29/11/2026, migration 0011). Lưu câu khách hay hỏi; sửa
// kiến thức xong bấm "Chạy cả bộ" — mỗi câu chạy như Chạy thử (lib/ai-chatbot/sandbox-run.ts, AI thật, không gửi khách), lưu kết
// quả + đánh dấu câu trả lời KHÁC lần trước.
//   GET ?page_id=                         → câu hỏi + kết quả lần chạy gần nhất + đang chạy?
//   POST {action: "add", page_id, question, note?}
//   POST {action: "delete", page_id, id}
//   POST {action: "run", page_id}         → chạy NỀN cả bộ (vài phút — quá giờ chờ nginx); GET trả running tới khi xong
// Quyền: như sửa kiến thức của page, chỉ NGƯỜI đăng nhập. Mỗi lượt chạy tối đa 30 câu; mỗi page một lượt một lúc; mỗi người tối
// đa 3 lượt / 30 phút. Chạy thử tính chung trần chi phí AI với bot thật → chi phí hôm nay chạm 50 % trần ngày thì dừng (bot thật
// không bị đẩy vào "hết trần").
const PAGE_ID = /^[\w.:-]{1,80}$/;
const MAX_CASES_PER_RUN = 30;
const RUNS_PER_ACTOR = 3;
const RUN_WINDOW_MS = 30 * 60_000;
const BUDGET_SHARE = 0.5;
const running = new Map<string, { startedAt: number; done: number; total: number; stopped?: string }>();
const actorRuns = new Map<string, number[]>();
/** Lượt gần nhất dừng giữa chừng (chạm trần chi phí) — trang hiện lý do. */
const lastStops = new Map<string, string>();

export async function GET(req: NextRequest) {
    const a = await getAccess(req);
    if (!a) return unauthorized();
    const scope = scopeOf(a);
    try {
        const pageId = req.nextUrl.searchParams.get("page_id") || "";
        if (!PAGE_ID.test(pageId)) return bad("page không hợp lệ");
        if (!(await canSeePage(scope, pageId))) return bad("Page không thuộc nước của bạn", 403);
        return ok({ cases: await listTestCases(query, pageId), running: running.get(pageId) || null, stopped: lastStops.get(pageId) || null });
    } catch (e) {
        return serverError(e, "tests GET");
    }
}

type Row = { name: string; market: string | null };

/** Chạy nền cả bộ. `state` đã được đặt vào `running` TRƯỚC khi gọi (bấm đúp không chạy hai lượt). */
async function runAll(pageId: string, page: Row, state: { startedAt: number; done: number; total: number; stopped?: string }) {
    try {
        const cases = (await listTestCases(query, pageId)).slice(0, MAX_CASES_PER_RUN);
        state.total = cases.length;
        const S = await loadSettings(true);
        for (const c of cases) {
            const spent = await runtime().pg.store.costSince(vnDayStart(Date.now()));
            if (spent >= BUDGET_SHARE * S.daily_cost_limit_usd) {
                state.stopped = `dừng: chi phí AI hôm nay $${spent.toFixed(2)} đã chạm ${Math.round(BUDGET_SHARE * 100)}% trần ngày ($${S.daily_cost_limit_usd})`;
                console.log(`[ai-chatbot] bộ câu hỏi mẫu page ${pageId} ${state.stopped}`);
                break;
            }
            const prev = (c.last_result || null) as { answer?: string | null; decision?: string | null } | null;
            try {
                const r = await runSandbox({ pageId, market: page.market, pageName: page.name || pageId, messages: [{ from: "customer", text: c.question }] });
                await saveTestResult(query, c.id, {
                    decision: r.decision, reason: r.reason, answer: r.answer, confidence: r.confidence, images: r.images,
                    retrieved: r.retrieved.slice(0, 5), cost_usd: r.cost_usd,
                    changed: !!prev && ((prev.answer || null) !== (r.answer || null) || (prev.decision || null) !== (r.decision || null)),
                    prev_answer: prev?.answer ?? null, prev_decision: prev?.decision ?? null,
                });
            } catch (e) {
                await saveTestResult(query, c.id, { error: e instanceof Error ? e.message : String(e), prev_answer: prev?.answer ?? null });
            }
            state.done++;
        }
    } finally {
        if (state.stopped) lastStops.set(pageId, state.stopped); else lastStops.delete(pageId);
        running.delete(pageId);
    }
}

export async function POST(req: NextRequest) {
    const a = await getAccess(req);
    if (!a) return unauthorized();
    if (a.kind !== "user") return bad("Chỉ người dùng đăng nhập", 403);
    const scope = scopeOf(a);
    try {
        const b = await readJson(req);
        const pageId = String(b?.page_id || "");
        if (!PAGE_ID.test(pageId)) return bad("page không hợp lệ");
        if (!(await canWriteKbScope(query, scope, { scope: "page", market: null, page_id: pageId }))) return bad("Không được sửa page này", 403);
        if (b.action === "add") {
            const question = String(b.question || "").trim();
            if (question.length < 2 || question.length > 1000) return bad("Câu hỏi 2–1000 ký tự");
            return ok({ ok: true, id: await addTestCase(query, scope, pageId, question, b.note ? String(b.note).trim() : null) });
        }
        if (b.action === "delete") {
            const id = Number(b.id);
            if (!Number.isInteger(id) || !(await deleteTestCase(query, pageId, id))) return bad("Không có câu này", 404);
            return ok({ ok: true });
        }
        if (b.action === "run") {
            if (running.has(pageId)) return ok({ ok: true, started: false, running: running.get(pageId) });
            const t = Date.now();
            const hits = (actorRuns.get(scope.actor) || []).filter((x) => t - x < RUN_WINDOW_MS);
            if (hits.length >= RUNS_PER_ACTOR) return bad(`Chạy cả bộ tối đa ${RUNS_PER_ACTOR} lượt / 30 phút — thử lại sau`, 429);
            // Giữ chỗ NGAY (trước mọi await) — bấm đúp không chạy hai lượt.
            const state = { startedAt: t, done: 0, total: 0 };
            running.set(pageId, state);
            hits.push(t);
            actorRuns.set(scope.actor, hits);
            const [page] = await query<Row>(`SELECT name, market FROM pancake_pages WHERE page_id = @pageId`, { pageId });
            if (!page) { running.delete(pageId); return bad("Page không có trong hộp thư Pancake", 404); }
            void runAll(pageId, page, state).catch((e) => console.error("[ai-chatbot] chạy bộ câu hỏi mẫu lỗi:", e));
            console.log(`[ai-chatbot] ${scope.actor} chạy bộ câu hỏi mẫu page ${pageId}`);
            return ok({ ok: true, started: true });
        }
        return bad("action không hợp lệ");
    } catch (e) {
        return serverError(e, "tests POST");
    }
}
