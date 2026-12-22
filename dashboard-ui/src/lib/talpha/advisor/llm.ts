// Gọi AI lập bản tham mưu: DeepSeek bằng khoá của trang Hỏi AI (ASK_AI_DEEPSEEK_API_KEY — Quản trị → Khoá kết nối → tab
// Hỏi AI). Một lượt gọi, không tool: bản tóm số đã nằm sẵn trong câu hỏi. Thử model "pro" trước (việc này cần suy luận,
// mỗi ngày chỉ gọi một hai lần), model lỗi / treo thì sang model kế.
import { getCredential } from "@/lib/talpha/credentials";
import { ASK_AI_DEEPSEEK_KEY_VAR, callDeepseek, deepseekErrorMessage, deepseekModelOrder, tryNextModel } from "@/lib/talpha/ceo-ask-deepseek";

const CALL_TIMEOUT_MS = 240_000;

export type LlmResult = { ok: true; text: string; model: string } | { ok: false; error: string };

export async function askAdvisorModel(system: string, user: string): Promise<LlmResult> {
    const apiKey = getCredential(ASK_AI_DEEPSEEK_KEY_VAR);
    if (!apiKey) return { ok: false, error: "Chưa có khoá DeepSeek của Hỏi AI (Quản trị → Khoá kết nối → tab Hỏi AI)." };
    let models: string[];
    try {
        models = await deepseekModelOrder(fetch, apiKey, "advisor");
    } catch (e) {
        return { ok: false, error: deepseekErrorMessage(e) };
    }
    const rank = (id: string) => (/pro/i.test(id) ? 0 : /flash/i.test(id) ? 1 : 2);
    const order = [...models].sort((a, b) => rank(a) - rank(b)).slice(0, 3);
    let last = "DeepSeek không có model nào dùng được.";
    for (const model of order) {
        try {
            const j = await callDeepseek(fetch, apiKey, "/chat/completions", {
                model, stream: false, max_tokens: 8000, response_format: { type: "json_object" },
                messages: [{ role: "system", content: system }, { role: "user", content: user }],
            }, CALL_TIMEOUT_MS);
            const text = String(j?.choices?.[0]?.message?.content || "").trim();
            if (text) return { ok: true, text, model };
            last = `Model ${model} trả lời rỗng.`;
        } catch (e) {
            last = deepseekErrorMessage(e);
            if (!tryNextModel(e)) break;
        }
    }
    return { ok: false, error: last };
}
