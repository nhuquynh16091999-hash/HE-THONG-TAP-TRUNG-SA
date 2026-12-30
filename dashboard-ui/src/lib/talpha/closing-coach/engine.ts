// MỘT LƯỢT CỦA AGENT CHỐT ĐƠN: đọc lịch sử chat của bot (load.ts) → chấm từng hội thoại + đếm phễu (analyze.ts) → AI chuyên gia
// đọc các hội thoại MỚI / ĐỔI và ghi chú (report.ts, 2 lô một lúc) → AI gom thành bản đề xuất, hỏng thì bản dựng bằng luật →
// ghi sổ. Agent CHỈ ĐỌC hội thoại và đơn; không nhắn khách, không sửa kịch bản / luật chat của bot.
import { RULES } from "@/lib/talpha/rules";
import { parseJsonLoose } from "@/lib/talpha/advisor/brief";
import { askAdvisorModel } from "@/lib/talpha/advisor/llm";
import { reasonLabel } from "@/lib/ai-chatbot/reasons";
import { buildMetrics, viewConversation, type ConvView } from "./analyze";
import { resolveCoachConfig } from "./config";
import { loadConversations } from "./load";
import { NOTE_SYSTEM_PROMPT, REPORT_SYSTEM_PROMPT, acceptNotes, acceptReport, batchConvs, metricsText, needsAi, noteUserPrompt, reportUserPrompt, ruleNote, ruleReport, type ConvNote } from "./report";
import { readCoach, saveRun, type CoachRun } from "./store";

let inFlight: Promise<CoachRun> | null = null;
let progress = "";
export const coachStatus = () => ({ running: !!inFlight, progress });
export const coachConfig = () => resolveCoachConfig((RULES as unknown as { closing_coach?: unknown }).closing_coach);

/** Đang có lượt chạy thì trả chung kết quả lượt đó. */
export function runCoach(by: string): Promise<CoachRun> {
    if (inFlight) return inFlight;
    inFlight = coach(by).finally(() => { inFlight = null; progress = ""; });
    return inFlight;
}

export async function loadViews(): Promise<ConvView[]> {
    const cfg = coachConfig(), now = Date.now();
    return (await loadConversations(cfg)).map((c) => viewConversation(c, cfg, now)).filter((v) => v.customer_msgs + v.bot_msgs + v.page_msgs > 0);
}

async function coach(by: string): Promise<CoachRun> {
    const t0 = Date.now(), cfg = coachConfig();
    progress = "Đang đọc lịch sử chat";
    const views = await loadViews();
    const metrics = buildMetrics(views, reasonLabel);
    const store = await readCoach();
    const issues: string[] = [];

    // Bước 1 — ghi chú từng hội thoại. Hội thoại không đổi kể từ lượt trước (cùng mã băm) dùng lại ghi chú cũ.
    const notes: Record<string, ConvNote> = {};
    const todo: ConvView[] = [];
    for (const v of views) {
        const old = store.notes[v.code];
        if (old?.hash === v.hash && (old.source === "ai" || !needsAi(v))) notes[v.code] = old;
        else if (!needsAi(v)) notes[v.code] = ruleNote(v);
        else todo.push(v);
    }
    const batches = batchConvs(todo, cfg.batch_chars);
    let done = 0, failed = 0, lastError = "";
    const queue = [...batches];
    const worker = async () => {
        for (let b = queue.shift(); b; b = queue.shift()) {
            progress = `AI đang đọc hội thoại: lô ${done + 1}/${batches.length}`;
            const ai = await askAdvisorModel(NOTE_SYSTEM_PROMPT, noteUserPrompt(b), { fast: true });
            if (ai.ok) Object.assign(notes, acceptNotes(parseJsonLoose(ai.text), b));
            else { failed++; lastError = ai.error; }
            done++;
        }
    };
    await Promise.all([worker(), worker()]);
    const unread = todo.filter((v) => !notes[v.code]).length;
    if (unread) issues.push(`AI chưa đọc được ${unread} hội thoại${failed ? ` (${failed} lô lỗi: ${lastError})` : ""}, lượt sau đọc tiếp.`);

    // Bước 2 — bản đề xuất.
    const lines = metricsText(metrics);
    let report = ruleReport(views, metrics);
    const aiNotes = Object.values(notes).filter((n) => n.source === "ai").length;
    if (aiNotes) {
        progress = "AI đang viết bản đề xuất";
        const applied = Object.values(store.applied).map((a) => ({ title: a.title, at: a.at }));
        const ai = await askAdvisorModel(REPORT_SYSTEM_PROMPT, reportUserPrompt(views, notes, lines, applied, cfg.max_suggestions));
        const accepted = ai.ok ? acceptReport(parseJsonLoose(ai.text), new Map(views.map((v) => [v.code, v.transcript])), lines, cfg.max_suggestions) : null;
        if (accepted) report = accepted;
        else issues.push(ai.ok ? "Bản AI viết không có đề xuất nào kèm hội thoại dẫn chứng thật nên đã bỏ, dưới đây là bản máy tự dựng từ số đếm." : `AI không viết được bản đề xuất: ${ai.error} Dưới đây là bản máy tự dựng từ số đếm.`);
    } else if (views.length) issues.push(`AI chưa đọc được hội thoại nào${lastError ? `: ${lastError}` : ""}. Dưới đây là bản máy tự dựng từ số đếm.`);

    const run: CoachRun = {
        at: new Date().toISOString(), by, ms: Date.now() - t0, note: issues.join(" "), metrics, lines, report, ai_read: todo.length - unread,
        convs: views.map((v) => ({ code: v.code, page_name: v.page_name, market: v.market, outcome: v.outcome, drop: v.drop, order: v.order, last_at: v.last_at, customer_msgs: v.customer_msgs })),
    };
    await saveRun(run, notes);
    return run;
}
