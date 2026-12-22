// ═══════════════════════════════════════════════════════════════════
// Hỏi AI bằng DeepSeek (03/12/2026) — trang /talpha/ask-ai, route /api/talpha/ceo-ask.
//
// Sỹ Anh dán khoá DeepSeek riêng cho trang Hỏi AI (khoá Gemini free tier hay hết lượt). Khoá nằm ở
// Quản trị → Khoá kết nối → tab Hỏi AI, tên ASK_AI_DEEPSEEK_API_KEY — TÁCH khỏi khoá DeepSeek của AI Chatbot
// (AI_DEEPSEEK_API_KEY) để hai việc không chung số dư / hạn mức. Có khoá này thì Hỏi AI hỏi DeepSeek trước,
// khoá Gemini mặc định thành dự phòng khi DeepSeek lỗi; khoá Gemini RIÊNG dán trên trình duyệt vẫn thắng cả hai.
//
// DeepSeek nói chuẩn OpenAI /chat/completions + tool calling. Đo 03/12/2026 (khoá thật):
//   • /models chỉ còn "deepseek-flash" (V4.1-Flash) và "deepseek-v4-pro"; "deepseek-chat" vẫn gọi được nhưng là
//     tên cũ trỏ sang deepseek-flash chế độ không suy nghĩ. Không gõ cứng tên model: hỏi /models rồi xếp flash lên đầu.
//   • Model đời mới mặc định SUY NGHĨ: lượt gọi tool trả kèm `reasoning_content`, và lượt sau PHẢI gửi lại nguyên
//     tin đó (thiếu là 400 "The `reasoning_content` in the thinking mode must be passed back to the API").
//
// File thuần (không import gì của máy chủ, `fetch` và `runSql` tiêm vào) — test giả lập được (tests/ceo-ask-deepseek.test.cjs).
// ═══════════════════════════════════════════════════════════════════

/** Tên khoá trong api_credentials. */
export const ASK_AI_DEEPSEEK_KEY_VAR = "ASK_AI_DEEPSEEK_API_KEY";

export const DEEPSEEK_BASE = "https://api.deepseek.com";

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

/** Lỗi DeepSeek đã phân loại — route đọc `kind` để báo đúng lý do và quyết định đổi model / sang Gemini. */
export class DeepseekError extends Error {
    constructor(
        public kind: "khoa_sai" | "het_tien" | "qua_tai" | "het_gio" | "model" | "mang" | "khac",
        message: string,
    ) {
        super(message);
        this.name = "DeepseekError";
    }
}

/** Lỗi này đổi sang model DeepSeek khác có thể khỏi (model bị gỡ / treo / quá tải). Khoá sai, hết tiền thì không. */
export const tryNextModel = (e: unknown) =>
    e instanceof DeepseekError && (e.kind === "model" || e.kind === "het_gio" || e.kind === "qua_tai");

/** Câu báo lỗi cho người hỏi, theo loại lỗi. */
export function deepseekErrorMessage(e: unknown): string {
    if (!(e instanceof DeepseekError)) return `DeepSeek lỗi: ${e instanceof Error ? e.message : String(e)}`;
    switch (e.kind) {
        case "khoa_sai": return "Khoá DeepSeek của Hỏi AI bị từ chối (sai hoặc đã thu hồi) — nhập khoá mới ở Quản trị → Khoá kết nối → tab Hỏi AI.";
        case "het_tien": return "Tài khoản DeepSeek của Hỏi AI đã hết tiền — nạp thêm ở platform.deepseek.com → Top up.";
        case "qua_tai": return "DeepSeek đang quá tải / chạm giới hạn lượt — thử hỏi lại sau ít phút.";
        case "het_gio": return "DeepSeek không trả lời kịp — thử hỏi lại.";
        case "model": return `Model DeepSeek không dùng được: ${e.message}`;
        case "mang": return `Không kết nối được DeepSeek: ${e.message}`;
        default: return `DeepSeek lỗi: ${e.message}`;
    }
}

/** Một lượt gọi API DeepSeek, lỗi đã phân loại. Quân sư (lib/talpha/advisor/llm.ts) dùng chung. */
export async function callDeepseek(fetchFn: FetchLike, apiKey: string, path: string, body: unknown | null, timeoutMs: number): Promise<any> {
    let res: Response;
    try {
        res = await fetchFn(`${DEEPSEEK_BASE}${path}`, {
            method: body === null ? "GET" : "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
            ...(body === null ? {} : { body: JSON.stringify(body) }),
            signal: AbortSignal.timeout(timeoutMs),
        });
    } catch (e) {
        const msg = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
        if (/timeout|abort/i.test(msg)) throw new DeepseekError("het_gio", `không trả lời sau ${Math.round(timeoutMs / 1000)} giây`);
        throw new DeepseekError("mang", msg);
    }
    const raw = await res.text().catch(() => "");
    let j: any = null;
    try { j = raw ? JSON.parse(raw) : null; } catch { j = null; }
    const why = String(j?.error?.message || j?.message || raw || `HTTP ${res.status}`).slice(0, 300);
    if (res.status === 401 || res.status === 403) throw new DeepseekError("khoa_sai", why);
    if (res.status === 402) throw new DeepseekError("het_tien", why);
    if (res.status === 429 || res.status >= 500) throw new DeepseekError("qua_tai", `HTTP ${res.status}: ${why}`);
    if (!res.ok) {
        // 400 / 404 vì tên model (bị gỡ, đổi tên) → thử model kế; 400 khác là lỗi thật của câu gửi.
        if (/model/i.test(why)) throw new DeepseekError("model", why);
        throw new DeepseekError("khac", `HTTP ${res.status}: ${why}`);
    }
    if (j === null) throw new DeepseekError("khac", "trả phản hồi không phải JSON");
    return j;
}

/** Model DeepSeek trả lời chữ của khoá này, "flash" (nhanh, rẻ) lên đầu. Nhớ 1 giờ theo khoá (trong tiến trình). */
const modelCache = new Map<string, { at: number; models: string[] }>();
const MODEL_CACHE_MS = 60 * 60_000;

export async function deepseekModelOrder(fetchFn: FetchLike, apiKey: string, cacheKey: string, timeoutMs = 15_000): Promise<string[]> {
    const hit = modelCache.get(cacheKey);
    if (hit && Date.now() - hit.at < MODEL_CACHE_MS) return hit.models;
    const j = await callDeepseek(fetchFn, apiKey, "/models", null, timeoutMs);
    const ids = ((j?.data || []) as { id?: string; output_modalities?: string[] }[])
        .filter((m) => m?.id && (!m.output_modalities || m.output_modalities.includes("text")))
        .map((m) => String(m.id));
    const rank = (id: string) => (/flash/i.test(id) ? 0 : /chat/i.test(id) ? 1 : 2);
    const models = [...new Set(ids)].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
    // /models rỗng (hiếm) thì vẫn thử tên quen — chat/completions báo lỗi model rõ ràng nếu tên không còn.
    const out = models.length ? models : ["deepseek-flash", "deepseek-chat"];
    modelCache.set(cacheKey, { at: Date.now(), models: out });
    return out;
}

const TOOLS = [{
    type: "function",
    function: {
        name: "run_sql",
        description: "Chạy 1 câu truy vấn Postgres (chỉ SELECT/WITH) trên kho số TALPHA và trả về tối đa 200 dòng kết quả dạng JSON. Dùng để lấy số liệu trả lời câu hỏi.",
        parameters: {
            type: "object",
            properties: {
                sql: { type: "string", description: "Một câu SELECT Postgres hợp lệ, tên bảng / view viết trần (vd vw_orders_std), không dấu ;." },
            },
            required: ["sql"],
        },
    },
}];

export type DeepseekAgentInput = {
    fetch: FetchLike;
    apiKey: string;
    model: string;
    system: string;
    question: string;
    /** Chạy câu SQL (route soát + chạy bằng vai chỉ đọc). Trả chuỗi đưa lại cho model. */
    runSql: (sql: string) => Promise<string>;
    /** Làm sạch câu SQL model viết trước khi ghi lại / chạy (cleanSql của route). */
    cleanSql?: (sql: string) => string;
    maxSqlCalls: number;
    callTimeoutMs: number;
};

/** Agent text-to-SQL: model gọi run_sql (tối đa maxSqlCalls lượt), đọc kết quả rồi trả lời. */
export async function runDeepseekAgent(i: DeepseekAgentInput): Promise<{ answer: string; queries: string[] }> {
    const clean = i.cleanSql || ((s: string) => s.trim());
    const messages: any[] = [{ role: "system", content: i.system }, { role: "user", content: i.question }];
    const queriesRun: string[] = [];
    let answer = "";

    for (let turn = 0; turn < i.maxSqlCalls + 1; turn++) {
        const j = await callDeepseek(i.fetch, i.apiKey, "/chat/completions", {
            model: i.model,
            messages,
            tools: TOOLS,
            // Lượt đầu ÉP truy vấn (như bản Gemini, mode ANY) để model không hỏi lại mà lấy số ngay.
            tool_choice: turn === 0 ? "required" : "auto",
            temperature: 0,
            max_tokens: 8192,
        }, i.callTimeoutMs);
        const msg = j?.choices?.[0]?.message;
        if (!msg) throw new DeepseekError("khac", "không trả nội dung (choices rỗng)");
        const calls: any[] = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
        if (!calls.length) {
            answer = String(msg.content || "").trim();
            break;
        }
        // Gửi lại NGUYÊN tin của model, kể cả reasoning_content (chế độ suy nghĩ bắt buộc).
        messages.push({
            role: "assistant",
            content: msg.content ?? "",
            ...(msg.reasoning_content ? { reasoning_content: msg.reasoning_content } : {}),
            tool_calls: calls,
        });
        for (const call of calls) {
            let sql = "";
            try { sql = clean(String(JSON.parse(call?.function?.arguments || "{}")?.sql || "")); } catch { sql = ""; }
            let result: string;
            if (!sql) result = "Lỗi: thiếu tham số sql (JSON {\"sql\": \"SELECT …\"}).";
            else {
                queriesRun.push(sql);
                result = queriesRun.length > i.maxSqlCalls
                    ? "Đã đạt giới hạn số truy vấn. Hãy trả lời với dữ liệu đã có."
                    : await i.runSql(sql);
            }
            messages.push({ role: "tool", tool_call_id: String(call?.id || ""), content: result });
        }
    }

    // Model vẫn đòi truy vấn khi đã hết lượt → một lượt KHÔNG cho gọi tool để tổng hợp từ số đã có.
    if (!answer) {
        const j = await callDeepseek(i.fetch, i.apiKey, "/chat/completions", {
            model: i.model, messages, tools: TOOLS, tool_choice: "none", temperature: 0, max_tokens: 8192,
        }, i.callTimeoutMs);
        answer = String(j?.choices?.[0]?.message?.content || "").trim();
    }
    return { answer, queries: queriesRun };
}
