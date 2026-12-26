// MỘT LƯỢT LẬP BẢN THAM MƯU: đọc số các màn (cùng đường bộ cảnh báo rủi ro đọc, 2 route một lúc) + cảnh báo đang mở →
// bản tóm (digest.ts) → AI (llm.ts) → làm sạch (brief.ts) → ghi sổ. AI không dùng được thì ghi bản dự phòng dựng bằng luật,
// kèm lý do — màn Quân sư không bao giờ trống.
import { todayVn } from "@/lib/talpha/order-ledger";
import { activeMarkets, loadSources } from "@/lib/talpha/risk/engine";
import { listAlerts } from "@/lib/talpha/risk/store";
import { buildDigest, digestSourceKeys } from "./digest";
import { ADVISOR_SYSTEM_PROMPT, advisorUserPrompt, normalizeBrief, parseJsonLoose, ruleBrief, spellOutMarkets } from "./brief";
import { askAdvisorModel } from "./llm";
import { insertBrief, type BriefRow } from "./store";

let inFlight: Promise<BriefRow> | null = null;
export const isGenerating = () => !!inFlight;

/** Lập một bản. Đang có lượt chạy trong tiến trình này thì trả chung kết quả lượt đó (không gọi AI hai lần). */
export function generateBrief(triggeredBy: string): Promise<BriefRow> {
    if (inFlight) return inFlight;
    inFlight = generate(triggeredBy).finally(() => { inFlight = null; });
    return inFlight;
}

async function generate(triggeredBy: string): Promise<BriefRow> {
    const today = todayVn();
    const markets = activeMarkets();
    const [sources, alerts] = await Promise.all([
        loadSources(today, markets, digestSourceKeys(markets)),
        listAlerts(0).then((rows) => rows.filter((a) => a.status === "open")),
    ]);
    const digest = buildDigest(sources, alerts, today, markets);
    const notes: string[] = [];
    if (digest.nguon_thieu.length) notes.push(`Không đọc được ${digest.nguon_thieu.length} nguồn số: ${digest.nguon_thieu.join(", ")}.`);

    const ai = await askAdvisorModel(ADVISOR_SYSTEM_PROMPT, advisorUserPrompt(digest));
    const brief = ai.ok ? normalizeBrief(parseJsonLoose(ai.text), markets.map((m) => m.code)) : null;
    if (ai.ok && !brief) notes.unshift("AI trả lời không đúng khuôn — đây là bản dự phòng dựng bằng luật.");
    if (!ai.ok) notes.unshift(`${ai.error} Đây là bản dự phòng dựng bằng luật.`);
    return insertBrief({
        date: today, by: triggeredBy, source: brief ? "ai" : "rule", model: brief && ai.ok ? ai.model : null,
        note: notes.join(" "), content: spellOutMarkets(brief || ruleBrief(digest), markets), digest,
    });
}
